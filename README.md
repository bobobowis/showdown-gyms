# Ashvale Gym Circuit

Browser monster-battler on the [Pokémon Showdown](https://github.com/smogon/pokemon-showdown) battle engine (MIT).
All creatures, trainers, gyms and badges are original; no franchise art.

- Build a team (Showdown-style: moves, item, lead) from your box, challenge gyms, earn badges, recruit the gym's creatures.
- Battles run fully in the browser: the simulator is bundled into a Web Worker (`build.mjs` patches its Node-only data loading).
- Save lives in `localStorage`.

```sh
npm install
npm run build        # data check + move info + bundle into public/build
npm run serve        # http://127.0.0.1:4801  (or any static server on public/)
npm test             # headless Chrome: build a team, beat gym 1, reload, badge persists
```

## Content
- `src/data/creatures.js`: roster (types, stats, ability, default set, movepool). Moves, abilities and items use the engine's generic mechanics.
- `src/data/region.js`: region, gyms, leaders, badges, level, team, unlocks.
- `src/ai.js`: gym leader AI (best expected damage, status/setup heuristics, switch on bad matchups).

Deploy: `public/` is a static site (Cloudflare Pages / Vercel / GitHub Pages) after `npm run build`.
