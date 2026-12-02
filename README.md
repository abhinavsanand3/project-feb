# Project Feb 🏁

A playful daily tracker counting down to **19 February 2027**. It's plain HTML, CSS and JavaScript with no build step and no dependencies, so it loads fast on GitHub Pages.

## What it tracks

| Habit | Goal |
|---|---|
| 🔥 Calories | 1,850 kcal. Thursday 1,050, Sunday 3,050 (counts as hit within ±100) |
| 🏋️ Workout | Done / not done, with a Push, Pull or Legs split. Thursday and Sunday are rest days |
| 👟 Steps | 12k–15k. Sunday 7k–10k |
| 💧 Water | 4–5 litres |
| 📵 Cheap dopamine | Avoid it. Allowed on Sunday |

Hit all five and the day earns a ⭐ perfect-day medal. There are 18 badges to unlock along the way.

Change any goal in `assets/js/config.js`.

## Publish on GitHub Pages

1. Create a repo (e.g. `project-feb`) and push this folder to the `main` branch.
2. In the repo, go to **Settings → Pages** and set **Source: Deploy from a branch**, **Branch: main / (root)**.
3. Open `https://<your-username>.github.io/project-feb/`.

## How your data is stored

- **`data/progress.json`** is the permanent copy. The site reads it on every visit.
- **Your browser** keeps every entry the moment you type it (localStorage), so the site works offline and instantly.
- **Sync to GitHub** writes your entries back into `data/progress.json` with a commit, so they show up on your phone, laptop, anywhere.

Entries carry a timestamp, so merging always keeps the newest version of each day.

### Turn on sync (once per browser)

1. On GitHub, go to **Settings → Developer settings → Fine-grained tokens → Generate new token**.
2. **Repository access:** only this repo. **Permissions:** *Contents → Read and write*. Nothing else.
3. On the site, open **Your data → Connect GitHub**, fill in owner/repo (pre-filled on github.io) and paste the token.

The token stays in that browser's localStorage and is only sent to `api.github.com`. After a sync, GitHub Pages takes about a minute to redeploy. Your own browser already shows the data right away.

### No token? Back up by hand

Use **Download progress.json** and commit it over `data/progress.json`. **Import file** merges a JSON file into what's in the browser.

## Files

```
index.html               page structure + inline SVG art
assets/css/style.css     styles and animations
assets/js/config.js      goals, dates, rest days
assets/js/store.js       data loading, merging, GitHub sync
assets/js/charts.js      dependency-free SVG charts
assets/js/fx.js          confetti, sounds, toasts, medals
assets/js/app.js         the app
data/progress.json       your committed progress
sw.js                    offline cache (data is always fetched fresh first)
```

When you change the code, bump `CACHE` in `sw.js` (e.g. `pf-v2`) so returning visitors get the new files straight away.

Run locally with `python3 -m http.server` and open http://localhost:8000 (opening the file directly works too, but it can't read `data/progress.json`).
