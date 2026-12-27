# Multiverse Gym Challenge

Single-player PvE mode on [Pokémon Showdown](https://github.com/smogon/pokemon-showdown): build or import a team,
pick a region themed on another fictional universe, beat its gym leaders' AI teams, collect badges that unlock more
regions. Battles run on the upstream simulator and are drawn by the upstream client's battle renderer.

Architecture and decisions: [docs/ARCHITECTURE-AUDIT.md](docs/ARCHITECTURE-AUDIT.md).

Teams are built in Pokémon Showdown's own teambuilder: the client's team editor, unmodified, embedded from the pinned
build (`public/teambuilder.html`, §7 of the audit). It is used for your team (`#/team`) and in the admin for leader
and starter teams. Showdown text import/export stays available next to it.

![Teambuilder](docs/screenshots/03-teambuilder.png)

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
(including a team edited by search and click in the teambuilder)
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
- `content/teams/<region>/<gym>.txt`: the leader's team in Showdown export format (build it in the admin's
  teambuilder, or paste from Showdown). Each set fights at the gym level unless it has its own `Level:` line. The
  teambuilder drops an explicit `Level: 100` (Showdown's default), so give such a gym level 100 instead.
- `content/starter-team.txt`: the team a new save starts with.

Regions are shown in `order` (when set), then by `requires.badges`, then id. `npm run content` checks every file and validates every team with the upstream `TeamValidator` in the game format
(`[Gen 9] Multiverse Gym` = upstream `Standard NatDex` rules plus Mega Malamar and Malamarite, which upstream marks as a later generation; `src/sim/custom-formats.cjs`). The player's team is
capped at each gym's level.

## Admin (local content editor)

```sh
npm run build        # once, so the game can load
npm run admin        # http://127.0.0.1:4813/admin   (PORT= to change; the game is served at / on the same port)
```

A local-only editor for `content/`. It binds to `127.0.0.1`, refuses requests whose Host or Origin is not that
address, and is not part of the static site: its UI lives in `admin/` and `npm run build` never copies it into
`public/`.

| Edit | Writes |
|---|---|
| Regions: create, edit (name, theme, colour, backdrop, badge requirement, blurb), reorder, remove | `content/regions/<id>.json` (reorder sets `order`) |
| Gyms: leader, title, badge, level, unlock rules (earlier gyms), intro/win/lose lines, boss, add/reorder/remove | the region file |
| Leader teams, in the Showdown teambuilder ("Edit in teambuilder") or as export text | `content/teams/<region>/<gym>.txt` |
| Starter team | `content/starter-team.txt` |

Every save checks the whole content like `npm run content` (schema, unlock rules, every team with the upstream
`TeamValidator`). With any problem nothing is written and the problems show next to the field or team; otherwise the
changed files are written and `public/build/content.json` is rebuilt, so reloading the game shows the change.
Removing a gym or region deletes its files: git is the undo. Ids are fixed once saved (saves and team files use them).

![Admin: region editor](docs/screenshots/admin-01-region.png)
![Admin: illegal team refused](docs/screenshots/admin-02-team-invalid.png)
![Admin: leader team in the teambuilder](docs/screenshots/admin-04-teambuilder.png)
![Game after the edit](docs/screenshots/admin-05-game-shows-edit.png)

Tests: `tests/unit/admin.test.mjs` (save and validation on a temp copy of `content/`, HTTP guards, no admin in the
build) and `npm run test:admin` (headless Chrome: edit a gym, build a leader team in the teambuilder, see it in the game, reorder, create and remove a region,
starter team; screenshots `artifacts/admin-*.png`). Neither touches the repo's `content/`.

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
