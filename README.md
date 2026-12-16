# 🐝 Bee Prep — Spelling Bee Practice

A tiny website (no build step, no server) that helps practice the **2026–2027 Scripps School Spelling Bee Study List**
(One Bee, Two Bee and Three Bee — 150 words each).

**What it does**
- Says a word out loud (browser text-to-speech), then you type it — 20 words per session, scored out of 20
- Hints like a real bee: slow repeat, definition, example sentence, "real voice" recording (free dictionary API)
- Missed words: see the right spelling with the wrong letters highlighted, hear it spelled, retype it, then a retry round
- "Say it aloud" mode for oral practice with a grown-up
- Practice-day calendar with ✓ marks, weekly strip and streaks
- Word list browser, tricky-word tracking, tips page, export/import backup
- Progress is stored in the browser (localStorage) — nothing is uploaded anywhere

## Put it on GitHub Pages
1. Create a new repository on GitHub (e.g. `bee-prep`), public or private.
2. Upload every file in this folder (`index.html`, `style.css`, `app.js`, `logic.js`, `words.js`, `README.md`) to the repo root.
3. In the repo: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
4. After a minute the site is live at `https://<your-username>.github.io/<repo-name>/`.

Progress lives in each browser, so use the same device/browser each time (or use Settings → Export/Import backup).

## Editing the word list
All words are in `words.js`, one row per line. Alternate accepted spellings use `|` (e.g. `fertilizer|fertiliser`);
use `_` for spaces inside a word (e.g. `Sierra_Leone`).

## Run locally
Just open `index.html` in a browser, or run `python3 -m http.server` in this folder.
