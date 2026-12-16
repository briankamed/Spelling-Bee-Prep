// Pure helper functions (no DOM) so they can be unit-tested in Node.
(function (root) {
  "use strict";

  function normChar(c) {
    return c.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  // Case-insensitive, accent-insensitive; spaces and hyphens still matter.
  function norm(s) {
    return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/\s+/g, " ").trim();
  }
  function isCorrect(entry, answer) {
    const a = norm(answer);
    if (!a) return false;
    return entry.alts.some(f => norm(f) === a);
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function weightedSample(items, weights, n) {
    const pool = items.map((it, i) => ({ it, w: weights[i] }));
    const out = [];
    while (out.length < n && pool.length) {
      const total = pool.reduce((s, p) => s + p.w, 0);
      let r = Math.random() * total;
      let idx = 0;
      for (; idx < pool.length; idx++) {
        r -= pool[idx].w;
        if (r <= 0) break;
      }
      if (idx >= pool.length) idx = pool.length - 1;
      out.push(pool[idx].it);
      pool.splice(idx, 1);
    }
    return out;
  }

  // list: [{w, alts}], stats: { "1B:word": {s,c,m,last,ok} }
  function pickWords(level, list, n, mode, stats) {
    const key = e => level + ":" + e.w;
    const st = e => stats[key(e)];
    const all = list.slice();
    if (mode === "random") return shuffle(all).slice(0, n);
    if (mode === "tricky") {
      const weights = all.map(e => {
        const s = st(e);
        if (!s) return 2;
        if (s.ok === false) return 4 + (s.m || 0);
        return 1;
      });
      return shuffle(weightedSample(all, weights, n));
    }
    // "cover": never-seen words first, then whichever were practiced longest ago
    const unseen = shuffle(all.filter(e => !st(e)));
    const seen = shuffle(all.filter(e => st(e))).sort((a, b) => (st(a).last || 0) - (st(b).last || 0));
    return shuffle(unseen.concat(seen).slice(0, n));
  }

  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function parseKey(k) {
    const [y, m, d] = k.split("-").map(Number);
    return new Date(y, m - 1, d, 12);
  }

  function computeStreaks(days, today) {
    today = today || new Date();
    const keys = Object.keys(days).sort();
    let longest = 0, run = 0, prev = null;
    for (const k of keys) {
      const d = parseKey(k);
      if (prev && Math.round((d - prev) / 86400000) === 1) run++; else run = 1;
      if (run > longest) longest = run;
      prev = d;
    }
    let cur = 0;
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
    if (!days[dayKey(d)]) d.setDate(d.getDate() - 1);
    while (days[dayKey(d)]) { cur++; d.setDate(d.getDate() - 1); }
    return { current: cur, longest };
  }

  // Longest-common-subsequence marks so we can highlight what differs.
  function lcsMarks(a, b) {
    const n = a.length, m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const aKeep = new Array(n).fill(false), bKeep = new Array(m).fill(false);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { aKeep[i] = bKeep[j] = true; i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
      else j++;
    }
    return { aKeep, bKeep, len: dp[0][0] };
  }

  // Which accepted spelling is the typed answer closest to?
  function closestAlt(entry, given) {
    const g = [...given].map(normChar);
    let best = entry.alts[0], bestLen = -1;
    for (const alt of entry.alts) {
      const len = lcsMarks(g, [...alt].map(normChar)).len;
      if (len > bestLen) { bestLen = len; best = alt; }
    }
    return best;
  }

  // Merge two progress objects without losing anything (a = local, b = cloud).
  function mergeData(a, b) {
    const out = { ...a };
    out.days = { ...(b.days || {}) };
    for (const [k, v] of Object.entries(a.days || {})) {
      const o = out.days[k];
      if (!o || (v.sessions || 0) > (o.sessions || 0)) out.days[k] = v;
    }
    const seen = new Map();
    for (const s of [...(b.sessions || []), ...(a.sessions || [])]) seen.set(s.t + "|" + s.level, s);
    out.sessions = [...seen.values()].sort((x, y) => x.t - y.t).slice(-300);
    out.words = { ...(b.words || {}) };
    for (const [k, v] of Object.entries(a.words || {})) {
      const o = out.words[k];
      if (!o || (v.last || 0) > (o.last || 0)) out.words[k] = v;
    }
    return out;
  }

  const api = { mergeData, norm, normChar, isCorrect, shuffle, pickWords, dayKey, parseKey, computeStreaks, lcsMarks, closestAlt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BeeLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
