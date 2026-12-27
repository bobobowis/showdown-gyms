# Multiverse Gym Challenge

Single-player PvE mode on [Pokémon Showdown](https://github.com/smogon/pokemon-showdown): build or import a team,
pick a region themed on another fictional universe, beat its gym leaders' AI teams, collect badges that unlock more
regions. Battles run on the upstream simulator and are drawn by the upstream client's battle renderer.

Architecture and decisions: [docs/ARCHITECTURE-AUDIT.md](docs/ARCHITECTURE-AUDIT.md).

```mermaid
flowchart LR
  UI[src/main.js<br/>regions, gyms, teambuilder,<br/>battle controls, save] -->|choices| W[build/sim/worker.js<br/>upstream sim + gym AI]
  W -->|protocol lines| R[ps/js/battle.js<br/>upstream renderer]
  C[content/ → build/content.json] --> UI
  UI --> LS[(localStorage)]
```

## Run

```sh
npm install
npm run upstream     # clone + build the pinned upstream server and client into vendor/ (~2 min first time)
npm run build        # validate content, bundle the sim worker and app, copy the renderer into public/ps/
npm run serve        # http://127.0.0.1:4802
npm test             # unit tests (Node) + browser e2e (needs the server running and Google Chrome)
```

`npm run test:e2e` checks the browser worker against the Node sim on 1,535 validations, then plays the whole flow
and writes screenshots to `artifacts/` (a reference set is in `docs/screenshots/`). Override with `URL=`, `SEED=`,
`CHROME=`.

## Upstream

`upstream.json` pins one server commit and one client commit. The client's data files are generated from that same
server checkout, so the names the renderer shows match the engine. To upgrade: change both SHAs, run
`npm run upstream -- --force && npm run build && npm test`. `build.mjs` fails loudly if an upstream file it adapts for
the browser changed shape.

## Content

- `content/regions/<id>.json`: region (`name`, `inspiredBy`, `blurb`, `color`, `backdrop` = an upstream `fx/` image,
  `requires.badges`) and its gyms (`leader`, `title`, `badge`, `level`, `intro`/`win`/`lose` lines, `requires` = earlier
  gym ids, `boss`, `team` = path to a team file).
- `content/teams/<region>/<gym>.txt`: the leader's team in Showdown export format (paste from Showdown's
  teambuilder). Each set fights at the gym level unless it has its own `Level:` line.
- `content/starter-team.txt`: the team a new save starts with.

`npm run content` checks every file and validates every team with the upstream `TeamValidator` in the game format
(`[Gen 9] Multiverse Gym` = upstream `Standard NatDex` rules, `src/sim/custom-formats.cjs`). The player's team is
capped at each gym's level.

## Assets

No Pokémon sprites or audio ship with this repo. `public/config.json` picks a provider (`?assets=<provider>` overrides it
for one visit):

| `assets.provider` | Sprites and audio from | Notes |
|---|---|---|
| `none` (default) | nowhere | Species names show in the renderer's HP bars, log and team panels |
| `local` | `public/<localPath>` (default `public/assets/`, gitignored) | Upstream layout: `sprites/gen5/pikachu.png`, `sprites/ani/…`, `sprites/gen6bgs/…`, `audio/…`. Put only files you are authorised to use |
| `showdown-cdn` | `https://play.pokemonshowdown.com/` | Remote; check their terms before relying on it |

Move animations and battle backdrops (`fx/`) always come from the upstream client build in `public/ps/fx/`.

## Licence

AGPL-3.0-only (`LICENSE`), because the bundled battle renderer is AGPL-3.0. The simulator is MIT. See
`public/NOTICE.txt`. Upstream offers to relicense client files to MIT on request (see the client README).
