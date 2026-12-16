(() => {
  "use strict";
  const { mergeData, norm, normChar, isCorrect, pickWords, dayKey, parseKey, computeStreaks, lcsMarks, closestAlt, shuffle } = window.BeeLogic;

  const SESSION_SIZE = 20;
  const LEVELS = ["1B", "2B", "3B"];
  const LEVEL_NAMES = { "1B": "One Bee", "2B": "Two Bee", "3B": "Three Bee" };
  const STORE_KEY = "beeprep.v1";

  // ------------------------------------------------------------------ storage
  const defaults = () => ({
    v: 1, owner: null, days: {}, sessions: [], words: {},
    settings: { voice: "", rate: 0.85, sound: true, retype: true, pick: "cover" }
  });
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaults();
      const d = JSON.parse(raw), base = defaults();
      return { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
    } catch (e) { return defaults(); }
  }
  const state = { data: load(), authMode: "in", tab: "practice", level: "1B", mode: "type", wLevel: "1B", wFilter: "all", wQuery: "", cal: null };
  let S = null; // the active practice session, if any
  function saveLocal() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state.data)); } catch (e) { /* private mode */ } }
  function save() { saveLocal(); if (window.BeeSync) BeeSync.schedule(); }

  // ------------------------------------------------------------------ helpers
  const app = document.getElementById("app");
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const wkey = (level, w) => level + ":" + w;
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const DOW = ["S", "M", "T", "W", "T", "F", "S"];
  const mwLink = w => "https://www.merriam-webster.com/dictionary/" + encodeURIComponent(w);

  function levelStats(level) {
    const list = WORDS[level];
    let seen = 0, ok = 0, missed = 0;
    for (const e of list) {
      const s = state.data.words[wkey(level, e.w)];
      if (!s) continue;
      seen++;
      if (s.ok === true) ok++;
      if (s.ok === false) missed++;
    }
    return { total: list.length, seen, ok, missed };
  }
  function missedEntries(level) {
    return WORDS[level].filter(e => (state.data.words[wkey(level, e.w)] || {}).ok === false);
  }
  const practicedToday = () => !!state.data.days[dayKey()];

  // ------------------------------------------------------------------ audio
  let voices = [];
  function loadVoices() {
    if (!("speechSynthesis" in window)) return;
    voices = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
    if (state.tab === "settings" && !S) render();
  }
  if ("speechSynthesis" in window) {
    loadVoices();
    speechSynthesis.addEventListener && speechSynthesis.addEventListener("voiceschanged", loadVoices);
  }
  function pickVoice() {
    const want = state.data.settings.voice;
    return voices.find(v => v.name === want)
      || voices.find(v => /en[-_]US/i.test(v.lang) && /google|samantha|aaron|nicky|zira|jenny|natural/i.test(v.name))
      || voices.find(v => /en[-_]US/i.test(v.lang))
      || voices[0];
  }
  function speak(text, rate) {
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = "en-US"; }
    u.rate = rate || state.data.settings.rate;
    speechSynthesis.cancel();
    setTimeout(() => speechSynthesis.speak(u), 40);
  }
  function speakSpelled(word) {
    const parts = [...word].map(c => c === " " ? "space" : c === "-" ? "hyphen" : c.toUpperCase());
    speak(parts.join(", "), 0.7);
  }
  let actx = null;
  function tone(freqs, dur) {
    if (!state.data.settings.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      let t = actx.currentTime;
      for (const f of freqs) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(actx.destination);
        o.start(t); o.stop(t + dur + 0.02);
        t += dur * 0.8;
      }
    } catch (e) { /* audio not available */ }
  }
  const soundOk = () => tone([660, 880], 0.14);
  const soundBad = () => tone([240, 190], 0.2);

  // ------------------------------------------------------------------ dictionary (definitions / sentences / real voice)
  const dictCache = new Map();
  function lookup(word) {
    const key = word.toLowerCase();
    if (dictCache.has(key)) return dictCache.get(key);
    const p = (async () => {
      try {
        const r = await fetch("https://api.dictionaryapi.dev/api/v2/entries/en/" + encodeURIComponent(key));
        if (!r.ok) return null;
        const j = await r.json();
        return Array.isArray(j) ? j : null;
      } catch (e) { return null; }
    })();
    dictCache.set(key, p);
    p.then(v => { if (!v) dictCache.delete(key); });
    return p;
  }
  function maskWord(text, entry) {
    let out = String(text);
    for (const f of entry.alts) {
      const re = new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      out = out.replace(re, "_____");
    }
    return out;
  }

  // ------------------------------------------------------------------ session
  function startSession(level, mode, opts) {
    opts = opts || {};
    const words = opts.words ||
      pickWords(level, WORDS[level], SESSION_SIZE, state.data.settings.pick, state.data.words);
    S = { level, mode, words, i: 0, score: 0, results: [], phase: "ask", retry: !!opts.retry, focus: !!opts.focus, justCorrect: null, given: "" };
    document.body.classList.add("in-session");
    showWord(true);
  }

  function showWord(speakNow) {
    S.phase = "ask";
    S.given = "";
    renderSession();
    if (speakNow) speak(S.words[S.i].w);
    const inp = $("#ans");
    if (inp) inp.focus();
  }

  function record(entry, ok, given) {
    S.results.push({ w: entry.w, ok, given });
    if (ok) S.score++;
    const k = wkey(S.level, entry.w);
    const st = state.data.words[k] || { s: 0, c: 0, m: 0, last: 0, ok: null };
    st.s++;
    if (ok) st.c++; else st.m++;
    st.ok = ok;
    st.last = Date.now();
    state.data.words[k] = st;
    save();
  }

  function finishSession() {
    const total = S.results.length;
    const key = dayKey();
    const day = state.data.days[key] || { sessions: 0, words: 0, correct: 0 };
    day.sessions++; day.words += total; day.correct += S.score;
    state.data.days[key] = day;
    state.data.sessions.push({
      t: Date.now(), level: S.level, mode: S.mode, score: S.score, total,
      retry: S.retry || S.focus, missed: S.results.filter(r => !r.ok).map(r => r.w)
    });
    if (state.data.sessions.length > 300) state.data.sessions = state.data.sessions.slice(-300);
    save();
    S.phase = "done";
    renderResults();
  }

  function advance() {
    S.i++;
    if (S.i >= S.words.length) finishSession(); else showWord(true);
  }

  function letterRow(w) {
    return w.split(" ").map(p => [...p].join("-")).join("  /  ");
  }

  function diffViews(entry, given) {
    if (!given) return { you: "", word: esc(entry.w) };
    const target = closestAlt(entry, given);
    const g = [...given], t = [...target];
    const { aKeep, bKeep } = lcsMarks(g.map(normChar), t.map(normChar));
    const you = g.map((c, i) => aKeep[i] ? esc(c) : `<span class="x">${c === " " ? "␣" : esc(c)}</span>`).join("");
    const word = t.map((c, i) => bKeep[i] ? esc(c) : `<span class="miss">${c === " " ? "&nbsp;" : esc(c)}</span>`).join("");
    return { you, word };
  }

  function sessionTop() {
    const pct = Math.round((S.i / S.words.length) * 100);
    return `
      <div class="sess-top">
        <button class="ghost" data-act="quit">✕ Quit</button>
        <div class="prog"><div class="bar" style="width:${pct}%"></div></div>
        <div class="score">⭐ ${S.score}</div>
      </div>
      <div class="count">Word ${S.i + 1} of ${S.words.length}${S.retry ? " · retry round" : S.focus ? " · missed words" : ""}</div>`;
  }

  function renderSession() {
    const e = S.words[S.i];
    let h = `<section class="card">${sessionTop()}`;
    if (S.justCorrect) {
      h += `<div class="toast-ok">✓ ${esc(S.justCorrect)}</div>`;
      S.justCorrect = null;
    }

    if (S.phase === "ask" || S.phase === "reveal") {
      h += `<button class="speaker" data-act="say" aria-label="Say the word">🔊</button>
        <div class="helpers">
          <button class="secondary" data-act="slow">🐢 Slow</button>
          <button class="secondary" data-act="def">📖 Definition</button>
          <button class="secondary" data-act="sent">💬 Sentence</button>
          <button class="secondary" data-act="real">🎙️ Real voice</button>
        </div>
        <div class="hint" id="hint" hidden></div>`;
    }

    if (S.phase === "ask" && S.mode === "type") {
      h += `<form class="ans-form" data-form="answer" autocomplete="off">
          <input id="ans" type="text" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" placeholder="Type the spelling" aria-label="Type the spelling">
          <button class="primary" type="submit">Check</button>
        </form>
        <div class="row center"><button class="link small" data-act="dontknow">I don't know this one</button></div>`;
    } else if (S.phase === "ask") {
      h += `<p class="muted center" style="text-align:center">Spell it out loud, then tap below to check.</p>
        <div class="row center"><button class="primary" data-act="reveal">Show me the spelling</button></div>`;
    } else if (S.phase === "reveal") {
      h += `<div class="fb good" style="background:#fff5cf">
          <div class="letters">${esc(e.w)}</div>
          <div class="letters spaced">${esc(letterRow(e.w))}</div>
          ${e.alts.length > 1 ? `<p class="small muted">Also accepted: ${esc(e.alts.slice(1).join(", "))}</p>` : ""}
          <p><b>Did you spell it correctly?</b></p>
          <div class="row center">
            <button class="primary" data-act="oralYes">✓ Yes, got it</button>
            <button class="secondary" data-act="oralNo">✗ Missed it</button>
          </div>
        </div>`;
    } else if (S.phase === "fix" || S.phase === "review") {
      const dv = diffViews(e, S.given);
      h += `<div class="fb bad">
          <h3>Not quite — the word is</h3>
          <div class="letters">${dv.word}</div>
          <div class="letters spaced">${esc(letterRow(e.w))}</div>
          ${e.alts.length > 1 ? `<p class="small muted">Also accepted: ${esc(e.alts.slice(1).join(", "))}</p>` : ""}
          ${S.given ? `<div class="you">You typed: ${dv.you}</div>` : ""}
          <div class="row center" style="margin-top:8px">
            <button class="secondary" data-act="hear">🔊 Hear it</button>
            <button class="secondary" data-act="hearSpelled">🔤 Hear it spelled</button>
            <a class="secondary" style="text-decoration:none;display:inline-block" href="${mwLink(e.w)}" target="_blank" rel="noopener">📖 Merriam-Webster</a>
          </div>
        </div>`;
      if (S.phase === "fix") {
        h += `<form class="fix-form" data-form="fix" autocomplete="off">
            <input id="fix" type="text" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" placeholder="Type it correctly" aria-label="Type the correct spelling">
            <button class="primary" type="submit">Next →</button>
          </form>
          <p id="fixmsg" class="small muted" style="text-align:center">Typing the right spelling once helps it stick.</p>`;
      } else {
        h += `<div class="row center" style="margin-top:12px"><button class="primary" data-act="next" id="nextBtn">Next →</button></div>`;
      }
    }
    h += `</section>`;
    app.innerHTML = h;
    if (S.phase === "fix") { const f = $("#fix"); f && f.focus(); }
    if (S.phase === "review") { const b = $("#nextBtn"); b && b.focus(); }
  }

  function showHint(html) {
    const el = $("#hint");
    if (!el) return;
    el.hidden = false;
    el.innerHTML = html;
  }

  async function giveDefinition(kind) {
    const e = S.words[S.i], idx = S.i;
    showHint("Looking it up…");
    const data = await lookup(e.w);
    if (!S || S.i !== idx) return;
    if (!data) {
      showHint(`Couldn't find that one in the free dictionary (or you're offline). Ask a grown-up to read the entry in <a href="${mwLink(e.w)}" target="_blank" rel="noopener">Merriam-Webster</a> — but don't peek at the spelling!`);
      return;
    }
    if (kind === "def") {
      const parts = [];
      for (const entry of data) for (const m of entry.meanings || []) {
        const d = (m.definitions || [])[0];
        if (d && parts.length < 3) parts.push(`<b>${esc(m.partOfSpeech || "")}</b> — ${esc(maskWord(d.definition, e))}`);
      }
      const origin = (data.find(x => x.origin) || {}).origin;
      showHint(parts.join("<br>") + (origin ? `<br><b>origin</b> — ${esc(maskWord(origin, e))}` : ""));
    } else {
      let sent = null;
      for (const entry of data) for (const m of entry.meanings || []) for (const d of m.definitions || []) {
        if (!sent && d.example) sent = d.example;
      }
      showHint(sent
        ? `<b>sentence</b> — ${esc(maskWord(sent, e))}`
        : "This dictionary has no example sentence for this word. Try “Definition” instead.");
    }
  }

  async function playRealVoice() {
    const e = S.words[S.i], idx = S.i;
    showHint("Looking for a recording…");
    const data = await lookup(e.w);
    if (!S || S.i !== idx) return;
    let url = null;
    if (data) for (const entry of data) for (const p of entry.phonetics || []) {
      if (!url && p.audio) url = p.audio;
    }
    if (!url) {
      showHint("No recording found for this word. Tap the big 🔊 button, or use the official Word Club app for Scripps audio.");
      return;
    }
    if (url.startsWith("//")) url = "https:" + url;
    $("#hint").hidden = true;
    speechSynthesis && speechSynthesis.cancel();
    new Audio(url).play().catch(() => showHint("Couldn't play the recording on this device."));
  }

  function submitAnswer(given) {
    const e = S.words[S.i];
    if (isCorrect(e, given)) {
      record(e, true, given);
      soundOk();
      S.i++;
      if (S.i >= S.words.length) { finishSession(); return; }
      S.justCorrect = e.w;
      showWord(true);
    } else {
      record(e, false, given);
      soundBad();
      S.given = given.trim();
      S.phase = state.data.settings.retype ? "fix" : "review";
      renderSession();
      speak(e.w, 0.7);
    }
  }

  function renderResults() {
    document.body.classList.remove("in-session");
    const total = S.results.length;
    const pct = total ? S.score / total : 0;
    const missed = S.results.filter(r => !r.ok);
    const stars = Math.round(pct * 5);
    const msg = pct === 1 ? "Perfect round! 🏆" : pct >= 0.9 ? "Champion-level spelling!" : pct >= 0.75 ? "Great job!" : pct >= 0.5 ? "Good practice — keep going!" : "Every miss is a word you now know. Try those again!";
    const prior = state.data.sessions.filter(s => s.level === S.level && !s.retry).slice(0, -1);
    const best = prior.reduce((m, s) => Math.max(m, s.score), 0);
    let h = `<section class="card">
        <h2 style="text-align:center">${S.retry ? "Retry round done" : "Session complete"} · ${S.level}</h2>
        <div class="big-score">${S.score}<small> / ${total}</small></div>
        <div class="stars">${"⭐".repeat(stars)}${"☆".repeat(5 - stars)}</div>
        <p style="text-align:center;font-weight:800">${msg}</p>
        ${!S.retry && !S.focus && prior.length ? `<p class="small muted" style="text-align:center">${S.score > best ? "🎉 New personal best for " + S.level + "!" : "Best on " + S.level + ": " + best + " / " + SESSION_SIZE}</p>` : ""}
        <p style="text-align:center">✅ Today's practice is checked off!</p>
      </section>`;
    if (missed.length) {
      h += `<section class="card"><h3 style="margin-top:0">Words to look at again (${missed.length})</h3><ul class="missed-list">`;
      for (const r of missed) {
        h += `<li><button class="mini" data-act="speakWord" data-w="${esc(r.w)}" aria-label="Hear ${esc(r.w)}">🔊</button>
          <div><span class="w">${esc(r.w)}</span>${r.given ? ` <span class="g">${esc(r.given)}</span>` : ""}</div></li>`;
      }
      h += `</ul><div class="row"><button class="primary grow" data-act="retryMissed">Try the missed words again</button></div></section>`;
    }
    h += `<div class="row center" style="margin-bottom:20px">
        <button class="primary" data-act="newSession">Start another ${SESSION_SIZE}</button>
        <button class="secondary" data-act="home">Home</button>
      </div>`;
    app.innerHTML = h;
    window.scrollTo(0, 0);
    if (pct >= 0.8) confetti();
  }

  function confetti() {
    const bits = ["🐝", "⭐", "🍯", "✨"];
    for (let i = 0; i < 22; i++) {
      const s = document.createElement("span");
      s.className = "confetti";
      s.textContent = bits[i % bits.length];
      s.style.left = Math.random() * 100 + "vw";
      s.style.animationDelay = Math.random() * 1.2 + "s";
      document.body.appendChild(s);
      setTimeout(() => s.remove(), 5000);
    }
  }

  // ------------------------------------------------------------------ views
  function weekStrip() {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay(), 12);
    let h = `<div class="week">`;
    let count = 0;
    for (let i = 0; i < 7; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12);
      const k = dayKey(d);
      const done = !!state.data.days[k];
      if (done) count++;
      h += `<div class="d ${done ? "done" : ""} ${k === dayKey(now) ? "today" : ""}">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][i]}<div class="dot">${done ? "✓" : ""}</div></div>`;
    }
    return { html: h + `</div>`, count };
  }

  function renderHome() {
    const st = computeStreaks(state.data.days);
    const wk = weekStrip();
    const miss = missedEntries(state.level).length;
    const speechOk = "speechSynthesis" in window;
    let h = `<h2>Ready to practice? 🐝</h2>`;
    if (!speechOk) h += `<div class="note" style="margin-bottom:12px">⚠️ This browser can't speak the words out loud. Try Chrome, Safari or Edge.</div>`;
    h += `<section class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:6px">
          <b>This week · ${wk.count} day${wk.count === 1 ? "" : "s"}</b>
          <span class="pill">${st.current > 0 ? "🔥 " + st.current + "-day streak" : "No streak yet"}</span>
        </div>
        ${wk.html}
        <p class="small muted" style="margin-bottom:0">${practicedToday() ? "✅ You've practiced today. Nice work!" : "Finish one 20-word session to check off today."}</p>
      </section>
      <section class="card">
        <b>1. Pick a list</b>
        <div class="level-grid" style="margin:8px 0 14px">`;
    for (const L of LEVELS) {
      const ls = levelStats(L);
      h += `<button class="level ${L === state.level ? "sel" : ""}" data-act="pickLevel" data-l="${L}">
          <span class="big">${L}</span><span class="nm">${LEVEL_NAMES[L]}</span>
          <div class="meter"><i style="width:${Math.round(ls.ok / ls.total * 100)}%"></i></div>
          <span class="st">${ls.seen}/${ls.total} tried</span></button>`;
    }
    h += `</div>
        <b>2. How will you answer?</b>
        <div class="seg" style="margin:8px 0 6px">
          <button class="${state.mode === "type" ? "on" : ""}" data-act="pickMode" data-m="type">⌨️ Type it</button>
          <button class="${state.mode === "oral" ? "on" : ""}" data-act="pickMode" data-m="oral">🗣️ Say it aloud</button>
        </div>
        <p class="small muted">${state.mode === "type" ? "The word is spoken, then you type it." : "Like a real bee: spell out loud while a grown-up (or you) taps whether it was right."}</p>
        <button class="primary" style="width:100%;margin-top:6px" data-act="start">Start ${SESSION_SIZE} words · ${state.level}</button>
        ${miss ? `<button class="secondary" style="width:100%;margin-top:10px" data-act="startMissed">Practice my missed ${state.level} words (${miss})</button>` : ""}
      </section>
      <p class="small muted" style="text-align:center">Tip: turn your volume up. Tap 🔊 any time to hear a word again.</p>
      ${window.BeeSync && BeeSync.available && !BeeSync.user ? `<p class="small" style="text-align:center"><button class="link" data-act="openAcct">☁️ Log in to keep progress on every device</button></p>` : ""}`;
    app.innerHTML = h;
  }

  function renderCalendar() {
    const now = new Date();
    if (!state.cal) state.cal = { y: now.getFullYear(), m: now.getMonth() };
    const { y, m } = state.cal;
    const first = new Date(y, m, 1), dim = new Date(y, m + 1, 0).getDate();
    const todayKey = dayKey(now);
    let h = `<div class="cal-head">
        <button class="secondary" data-act="calPrev">‹</button><b>${MONTHS[m]} ${y}</b>
        <button class="secondary" data-act="calNext" ${y === now.getFullYear() && m === now.getMonth() ? "disabled" : ""}>›</button>
      </div><div class="cal">`;
    for (const d of DOW) h += `<div class="dow">${d}</div>`;
    for (let i = 0; i < first.getDay(); i++) h += `<div class="c empty"></div>`;
    for (let d = 1; d <= dim; d++) {
      const k = dayKey(new Date(y, m, d, 12));
      const cls = ["c"];
      if (state.data.days[k]) cls.push("done");
      if (k === todayKey) cls.push("today");
      if (k > todayKey) cls.push("future");
      h += `<div class="${cls.join(" ")}">${d}</div>`;
    }
    return h + `</div>`;
  }

  function renderProgress() {
    const days = state.data.days;
    const st = computeStreaks(days);
    const real = state.data.sessions.filter(s => !s.retry);
    const totalDays = Object.keys(days).length;
    const avg = real.length ? Math.round(real.reduce((s, x) => s + x.score / x.total, 0) / real.length * 100) : null;
    let h = `<h2>My progress 📅</h2>
      <section class="card"><div class="stats">
        <div class="stat"><b>🔥 ${st.current}</b><span>day streak</span></div>
        <div class="stat"><b>${st.longest}</b><span>longest streak</span></div>
        <div class="stat"><b>${totalDays}</b><span>days practiced</span></div>
        <div class="stat"><b>${avg === null ? "–" : avg + "%"}</b><span>average score</span></div>
      </div></section>
      <section class="card"><h3 style="margin-top:0">Practice days</h3>${renderCalendar()}
        <p class="small muted" style="margin-bottom:0">A ✓ means at least one finished session that day.</p></section>`;
    const recent = real.slice(-10).reverse();
    h += `<section class="card"><h3 style="margin-top:0">Recent sessions</h3>`;
    if (!recent.length) h += `<p class="muted">No sessions yet — your scores will show up here.</p>`;
    else {
      h += `<div class="bars">`;
      for (const s of recent) {
        const d = new Date(s.t);
        h += `<div class="b"><span class="lab">${d.getMonth() + 1}/${d.getDate()} · ${s.level}</span><div class="track"><i style="width:${Math.round(s.score / s.total * 100)}%"></i></div><span class="val">${s.score}/${s.total}</span></div>`;
      }
      h += `</div>`;
    }
    h += `</section><section class="card"><h3 style="margin-top:0">Words I've mastered</h3><div class="bars">`;
    for (const L of LEVELS) {
      const ls = levelStats(L);
      h += `<div class="b"><span class="lab">${L} · ${LEVEL_NAMES[L]}</span><div class="track"><i style="width:${Math.round(ls.ok / ls.total * 100)}%;background:var(--good)"></i></div><span class="val">${ls.ok}</span></div>`;
    }
    h += `</div><p class="small muted">Counts words spelled right the <i>last</i> time they came up, out of 150 per list.</p></section>`;

    const tricky = Object.entries(state.data.words)
      .filter(([, s]) => s.m > 0)
      .sort((a, b) => (b[1].ok === false) - (a[1].ok === false) || b[1].m - a[1].m)
      .slice(0, 12);
    h += `<section class="card"><h3 style="margin-top:0">Tricky words</h3>`;
    if (!tricky.length) h += `<p class="muted">Nothing here yet — missed words will collect here.</p>`;
    else {
      h += `<ul class="missed-list">`;
      for (const [k, s] of tricky) {
        const [lvl, ...rest] = k.split(":"); const w = rest.join(":");
        h += `<li><button class="mini" data-act="speakWord" data-w="${esc(w)}">🔊</button><div class="grow"><span class="w">${esc(w)}</span> <span class="pill">${lvl}</span></div>
          <span class="badge ${s.ok ? "ok" : "no"}">${s.ok ? "got it last time" : "missed " + s.m + "×"}</span></li>`;
      }
      h += `</ul>`;
    }
    h += `</section>`;
    app.innerHTML = h;
  }

  function wordsListHTML() {
    const list = WORDS[state.wLevel];
    const q = norm(state.wQuery);
    const rows = list.filter(e => {
      const s = state.data.words[wkey(state.wLevel, e.w)];
      if (state.wFilter === "missed" && !(s && s.ok === false)) return false;
      if (state.wFilter === "new" && s) return false;
      if (q && !norm(e.w).includes(q)) return false;
      return true;
    });
    if (!rows.length) return `<li class="muted">No words match.</li>`;
    return rows.map(e => {
      const s = state.data.words[wkey(state.wLevel, e.w)];
      const badge = !s ? `<span class="badge new">new</span>` : s.ok ? `<span class="badge ok">✓</span>` : `<span class="badge no">missed</span>`;
      return `<li><button class="mini" data-act="speakWord" data-w="${esc(e.w)}" aria-label="Hear ${esc(e.w)}">🔊</button>
        <span class="w">${esc(e.w)}${e.alts.length > 1 ? ` <span class="muted small">(or ${esc(e.alts.slice(1).join(", "))})</span>` : ""}</span>${badge}</li>`;
    }).join("");
  }

  function renderWords() {
    let h = `<h2>Word list 📚</h2>
      <div class="chips">${LEVELS.map(L => `<button class="chip ${L === state.wLevel ? "on" : ""}" data-act="wLevel" data-l="${L}">${L}</button>`).join("")}</div>
      <input class="search" id="wsearch" type="search" placeholder="Search words…" value="${esc(state.wQuery)}" autocomplete="off" autocapitalize="none" spellcheck="false">
      <div class="chips">${[["all", "All"], ["missed", "Missed"], ["new", "Not tried yet"]].map(([k, n]) => `<button class="chip ${state.wFilter === k ? "on" : ""}" data-act="wFilter" data-f="${k}">${n}</button>`).join("")}</div>
      <p class="small muted">Tap 🔊 to hear a word. Study the list, then go practice!</p>
      <ul class="wlist" id="wlist">${wordsListHTML()}</ul>`;
    app.innerHTML = h;
  }

  function renderSettings() {
    const s = state.data.settings;
    const vopts = voices.map(v => `<option value="${esc(v.name)}" ${v.name === s.voice ? "selected" : ""}>${esc(v.name)} (${esc(v.lang)})</option>`).join("");
    app.innerHTML = `<h2>Settings ⚙️</h2>
      <p class="small muted">Account and cross-device sync: use the <b>☁️ button</b> at the top right.</p>
      <section class="card">
        <div class="field"><label for="voiceSel">Voice</label>
          <select id="voiceSel" data-set="voice"><option value="">Automatic (best US English voice)</option>${vopts}</select>
          ${voices.length ? "" : `<p class="small muted">No voices found yet. Some browsers load them after a moment.</p>`}
        </div>
        <div class="field"><label for="rate">Speaking speed: <span id="rateVal">${s.rate.toFixed(2)}</span>×</label>
          <input id="rate" type="range" min="0.5" max="1.1" step="0.05" value="${s.rate}" data-set="rate"></div>
        <button class="secondary" data-act="testVoice">🔊 Test the voice</button>
      </section>
      <section class="card">
        <label class="check"><input type="checkbox" data-set="sound" ${s.sound ? "checked" : ""}><span><b>Sound effects</b><br><span class="small muted">Little chime for right answers, soft buzz for misses.</span></span></label>
        <label class="check"><input type="checkbox" data-set="retype" ${s.retype ? "checked" : ""}><span><b>Retype misses</b><br><span class="small muted">After a miss, type the correct spelling once before moving on. Writing the right version helps it stick.</span></span></label>
      </section>
      <section class="card"><b>Which words come up?</b>
        <label class="radio"><input type="radio" name="pick" value="cover" data-set="pick" ${s.pick === "cover" ? "checked" : ""}><span><b>Cover the whole list</b> (recommended)<br><span class="small muted">New words first, then the ones practiced longest ago.</span></span></label>
        <label class="radio"><input type="radio" name="pick" value="tricky" data-set="pick" ${s.pick === "tricky" ? "checked" : ""}><span><b>Focus on tricky words</b><br><span class="small muted">Missed words show up more, words he's nailing show up less.</span></span></label>
        <label class="radio"><input type="radio" name="pick" value="random" data-set="pick" ${s.pick === "random" ? "checked" : ""}><span><b>Totally random</b></span></label>
      </section>
      <section class="card"><b>Backup</b>
        <p class="small muted">Progress is saved in this browser on this device only. Export a backup to move it to another device or keep it safe.</p>
        <div class="row">
          <button class="secondary" data-act="exportData">⬇️ Export backup</button>
          <button class="secondary" data-act="importData">⬆️ Import backup</button>
          <button class="danger" data-act="resetData">Reset everything</button>
        </div>
        <input type="file" id="importFile" accept="application/json,.json" hidden>
      </section>`;
  }

  // ------------------------------------------------------------------ account / sync
  function syncText() {
    const B = window.BeeSync;
    if (B.status === "syncing") return "⏳ Syncing…";
    if (B.status === "error") return "⚠️ " + esc(B.error);
    if (B.lastSync) return "☁️ Synced at " + B.lastSync.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return "☁️ Signed in";
  }
  function accountHTML() {
    const B = window.BeeSync;
    if (!B || !B.available) return `<b>☁️ Sync across devices</b><p class="small muted" style="margin-bottom:0">Not available right now (you may be offline). Progress is still saved on this device.</p>`;
    if (B.user) {
      return `<b>☁️ Signed in as ${esc(B.username())}</b>
        <p class="small muted">${syncText()}</p>
        <div class="row"><button class="secondary" data-act="syncNow">Sync now</button><button class="secondary" data-act="logout">Log out</button></div>`;
    }
    const up = state.authMode === "up";
    return `<b>☁️ Log in to sync across devices</b>
      <p class="small muted">Use the same username and PIN on every device. Progress already on this device is kept and merged in.</p>
      <div class="seg" style="margin:8px 0">
        <button class="${up ? "" : "on"}" data-act="authMode" data-m="in">Log in</button>
        <button class="${up ? "on" : ""}" data-act="authMode" data-m="up">Create account</button>
      </div>
      <form data-form="auth" autocomplete="on">
        <div class="field"><label for="authUser">Username</label>
          <input class="search" id="authUser" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="e.g. sam_the_speller"></div>
        <div class="field"><label for="authPin">PIN (6+ characters)</label>
          <input class="search" id="authPin" name="password" type="password" inputmode="numeric" autocomplete="${up ? "new-password" : "current-password"}" placeholder="••••••"></div>
        <button class="primary" type="submit" style="width:100%">${up ? "Create account" : "Log in"}</button>
        <p id="authmsg" class="small" style="color:var(--bad);margin-bottom:0"></p>
      </form>
      <p class="small muted" style="margin-bottom:0">No email or real name needed. Only practice progress is stored.</p>`;
  }
  function refreshAccount() {
    const B = window.BeeSync;
    const who = $("#who");
    if (who) {
      who.hidden = !(B && B.available);
      who.textContent = B && B.user ? "☁️ " + B.username() + (B.status === "error" ? " ⚠️" : "") : "☁️ Log in";
    }
    const el = $("#acct"), modal = $("#acctModal");
    if (el && modal && !modal.hidden) {
      // don't wipe a form the person is typing in
      if (!(document.activeElement && el.contains(document.activeElement) && !(B && B.user))) el.innerHTML = accountHTML();
    }
  }
  function openAcct() {
    $("#acct").innerHTML = accountHTML();
    $("#acctModal").hidden = false;
    const f = $("#authUser"); if (f) f.focus();
  }
  function closeAcct() { $("#acctModal").hidden = true; }
  $("#acctModal").addEventListener("click", e => { if (e.target.id === "acctModal") closeAcct(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeAcct(); });

  function renderTips() {
    app.innerHTML = `<div class="tips">
      <h2>How to get great at bees 💡</h2>
      <section class="card">
        <h3 style="margin-top:0">Practice like the real thing</h3>
        <p>In an oral bee, the speller can usually ask for the word to be repeated, a definition, a sentence, the part of speech, other pronunciations and (in school bees) the language of origin. They can't ask for the spelling. Using those requests every time makes them automatic on stage.</p>
        <ul>
          <li>Use the <b>📖 Definition</b>, <b>💬 Sentence</b> and <b>🐢 Slow</b> buttons before answering. A definition rules out sound-alike words.</li>
          <li>Try <b>🗣️ Say it aloud</b> mode with a grown-up. Say the word, spell it letter by letter, then say the word again.</li>
          <li>Practice in front of family so the stage feels normal.</li>
        </ul>
      </section>
      <section class="card">
        <h3 style="margin-top:0">What champions do</h3>
        <ul>
          <li><b>Learn word origins and roots.</b> Knowing the language a word comes from (Greek, Latin, French, German…) predicts its letters far better than sounding it out.</li>
          <li><b>Make smart guesses.</b> No one can memorize a whole dictionary, so top spellers use patterns to figure out words they've never seen.</li>
          <li><b>Memorize too.</b> Some coaches point out that the hardest words often don't follow a neat rule. Flashcards and lists still matter.</li>
          <li><b>Get official help.</b> Scripps publishes the study list used here and the free Word Club app with audio pronunciations.</li>
        </ul>
      </section>
      <section class="card">
        <h3 style="margin-top:0">Smart study habits</h3>
        <ul>
          <li><b>Quiz, don't just reread.</b> Trying to recall a spelling builds memory better than looking at it again.</li>
          <li><b>Little and often.</b> One 20-word session a day beats a two-hour cram. Four or five days a week is a great target.</li>
          <li><b>Fix every miss.</b> Look closely at the letters he missed, say them out loud, then type the right spelling.</li>
          <li><b>Spot the tricky part.</b> Circle the one hard bit in each word (the silent letter, the double letter, the odd vowel).</li>
          <li><b>Chunk big words.</b> Break words into syllables or roots: <i>dis-ap-point-ment</i>, <i>bio-lumin-escence</i>.</li>
          <li><b>End on a win.</b> Finish with the Retry round so the last thing he spells is right.</li>
          <li><b>Handle nerves.</b> Take a slow breath, ask for the definition and sentence, and say the word again before spelling.</li>
        </ul>
      </section>
      <section class="card">
        <h3 style="margin-top:0">A simple weekly plan</h3>
        <ul>
          <li><b>Mon–Fri:</b> one 20-word session (about 5–8 minutes) + the retry round for misses.</li>
          <li><b>Saturday:</b> an oral round with a grown-up in <b>Say it aloud</b> mode.</li>
          <li><b>Sunday:</b> rest, or browse the Word list and read the tricky ones aloud.</li>
        </ul>
        <div class="note">The computer voice is good but not perfect, especially on names and foreign words. If a pronunciation sounds off, check the entry in Merriam-Webster (the bee's official dictionary) or the Word Club app.</div>
      </section>
      <section class="card">
        <h3 style="margin-top:0">Learn more</h3>
        <ul class="small">
          <li><a href="https://spellingbee.com/node/2188" target="_blank" rel="noopener">Scripps: tips for classroom and school bees</a></li>
          <li><a href="https://fivethirtyeight.com/features/where-do-spelling-bee-words-come-from" target="_blank" rel="noopener">FiveThirtyEight: where bee words come from (language of origin)</a></li>
          <li><a href="https://www.pbs.org/newshour/education/many-spelling-bee-contenders-pursue-mastery-for-a-few-its-more-about-memorization" target="_blank" rel="noopener">PBS NewsHour: roots vs. memorization</a></li>
          <li><a href="https://www.csmonitor.com/Arts-Culture/In-a-Word/2023/0529/Why-spelling-well-is-a-multilingual-task" target="_blank" rel="noopener">Christian Science Monitor: why spelling is a multilingual task</a></li>
          <li><a href="https://www.merriam-webster.com/word-matters-podcast/episode-90-an-interview-with-jacques-bailly" target="_blank" rel="noopener">Merriam-Webster podcast: interview with the bee's pronouncer</a></li>
        </ul>
      </section></div>`;
  }

  // ------------------------------------------------------------------ router
  function render() {
    document.body.classList.toggle("in-session", !!S && S.phase !== "done");
    if (S) { S.phase === "done" ? renderResults() : renderSession(); return; }
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === state.tab));
    ({ practice: renderHome, progress: renderProgress, words: renderWords, tips: renderTips, settings: renderSettings }[state.tab])();
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ events
  const actions = {
    pickLevel: b => { state.level = b.dataset.l; renderHome(); },
    pickMode: b => { state.mode = b.dataset.m; renderHome(); },
    start: () => startSession(state.level, state.mode),
    startMissed: () => {
      const words = shuffle(missedEntries(state.level)).slice(0, SESSION_SIZE);
      startSession(state.level, state.mode, { words, focus: true });
    },
    say: () => speak(S.words[S.i].w),
    slow: () => speak(S.words[S.i].w, Math.max(0.4, state.data.settings.rate * 0.6)),
    def: () => giveDefinition("def"),
    sent: () => giveDefinition("sent"),
    real: () => playRealVoice(),
    quit: () => { if (confirm("Quit this session? Your answers so far are saved, but it won't count as a finished session.")) { S = null; state.tab = "practice"; render(); } },
    dontknow: () => submitAnswer(""),
    reveal: () => { S.phase = "reveal"; renderSession(); speak(S.words[S.i].w); },
    oralYes: () => { record(S.words[S.i], true, ""); soundOk(); S.i++; if (S.i >= S.words.length) finishSession(); else { S.justCorrect = S.words[S.i - 1].w; showWord(true); } },
    oralNo: () => { record(S.words[S.i], false, ""); soundBad(); S.given = ""; S.phase = "review"; renderSession(); },
    next: () => advance(),
    hear: () => speak(S.words[S.i].w, 0.7),
    hearSpelled: () => speakSpelled(S.words[S.i].w),
    speakWord: b => speak(b.dataset.w),
    retryMissed: () => {
      const words = S.results.filter(r => !r.ok).map(r => WORDS[S.level].find(e => e.w === r.w)).filter(Boolean);
      startSession(S.level, S.mode, { words: shuffle(words), retry: true });
    },
    newSession: () => startSession(S.level, S.mode),
    home: () => { S = null; state.tab = "practice"; render(); },
    calPrev: () => { state.cal.m--; if (state.cal.m < 0) { state.cal.m = 11; state.cal.y--; } renderProgress(); },
    calNext: () => { state.cal.m++; if (state.cal.m > 11) { state.cal.m = 0; state.cal.y++; } renderProgress(); },
    wLevel: b => { state.wLevel = b.dataset.l; renderWords(); },
    wFilter: b => { state.wFilter = b.dataset.f; renderWords(); },
    testVoice: () => speak("Spelling bee. Your word is, remarkable."),
    exportData: () => {
      const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "bee-prep-backup-" + dayKey() + ".json";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
    importData: () => $("#importFile").click(),
    resetData: () => {
      const cloud = window.BeeSync && BeeSync.user;
      if (confirm(cloud ? "Erase all practice days, scores and word history on this device AND in the cloud account? This can't be undone." : "Erase all practice days, scores and word history on this device? This can't be undone.")) {
        const keep = state.data.settings;
        state.data = { ...defaults(), settings: keep }; saveLocal();
        if (cloud) BeeSync.overwrite(state.data);
        state.cal = null; render();
      }
    },
    authMode: b => { state.authMode = b.dataset.m; refreshAccount(); },
    syncNow: () => BeeSync.syncNow(),
    logout: () => {
      if (confirm("Log out on this device? Progress stays saved in your account, and this device will be cleared."))
        BeeSync.signOut().catch(err => alert(err.message));
    },
    goSettings: () => { state.tab = "settings"; render(); },
    openAcct: () => openAcct(),
    closeAcct: () => closeAcct()
  };

  document.addEventListener("click", e => {
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const fn = actions[b.dataset.act];
    if (fn) fn(b, e);
  });

  document.addEventListener("submit", e => {
    const f = e.target.closest("[data-form]");
    if (!f) return;
    e.preventDefault();
    if (f.dataset.form === "auth") {
      const msg = $("#authmsg");
      msg.style.color = "var(--ink-soft)"; msg.textContent = "Working…";
      const u = $("#authUser").value, p = $("#authPin").value;
      (state.authMode === "up" ? BeeSync.signUp(u, p) : BeeSync.signIn(u, p)).catch(err => {
        msg.style.color = "var(--bad)"; msg.textContent = err.message;
      });
      return;
    }
    if (!S) return;
    const entry = S.words[S.i];
    if (f.dataset.form === "answer") {
      const val = $("#ans").value;
      if (!val.trim()) { speak(entry.w); return; }   // Enter on empty box = hear it again
      submitAnswer(val);
    } else if (f.dataset.form === "fix") {
      const val = $("#fix").value;
      if (isCorrect(entry, val)) { soundOk(); advance(); }
      else {
        const m = $("#fixmsg");
        m.textContent = "Not yet — look at the letters above and try again.";
        m.style.color = "var(--bad)";
        $("#fix").select();
      }
    }
  });

  app.addEventListener("input", e => {
    if (e.target.id === "wsearch") {
      state.wQuery = e.target.value;
      $("#wlist").innerHTML = wordsListHTML();
    } else if (e.target.dataset && e.target.dataset.set === "rate") {
      state.data.settings.rate = parseFloat(e.target.value);
      $("#rateVal").textContent = state.data.settings.rate.toFixed(2);
      save();
    }
  });

  app.addEventListener("change", e => {
    const t = e.target;
    if (t.id === "importFile") {
      const file = t.files && t.files[0];
      if (!file) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const d = JSON.parse(rd.result);
          if (!d || typeof d !== "object" || !d.days || !d.words) throw new Error("bad file");
          if (!confirm("Replace the progress on this device with the backup file?")) return;
          const base = defaults();
          state.data = { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
          save(); state.cal = null; alert("Backup restored!"); render();
        } catch (err) { alert("That doesn't look like a Bee Prep backup file."); }
      };
      rd.readAsText(file);
      return;
    }
    const k = t.dataset && t.dataset.set;
    if (!k) return;
    const s = state.data.settings;
    if (k === "voice") s.voice = t.value;
    else if (k === "sound" || k === "retype") s[k] = t.checked;
    else if (k === "pick") s.pick = t.value;
    save();
  });

  document.getElementById("tabs").addEventListener("click", e => {
    const b = e.target.closest("button[data-tab]");
    if (!b) return;
    if (S && S.phase !== "done") return;
    S = null;
    state.tab = b.dataset.tab;
    render();
  });

  if (window.BeeSync) {
    BeeSync.init({
      getData: () => state.data,
      merge: mergeData,
      getOwner: () => state.data.owner || null,
      wipeLocal: () => {
        state.data = { ...defaults(), settings: state.data.settings };
        saveLocal(); state.cal = null;
        if (!S) render();
      },
      setData: (merged, owner) => {
        const before = JSON.stringify([state.data.days, state.data.words, state.data.sessions.length]);
        state.data = { ...state.data, ...merged, owner: owner || state.data.owner || null, settings: state.data.settings };
        saveLocal();
        if (!S && before !== JSON.stringify([state.data.days, state.data.words, state.data.sessions.length]) && state.tab !== "settings") render();
      },
      onAuth: () => { const was = !$("#acctModal").hidden; if (BeeSync.user && was) closeAcct(); refreshAccount(); if (!S && state.tab === "practice") render(); },
      onStatus: refreshAccount
    });
  }

  refreshAccount();
  render();
})();
