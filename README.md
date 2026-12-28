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
npm test             # unit tests (Node) + browser e2e (needs Google Chrome; they start their own server)
                     # All tests run on tests/fixtures/content, not the live content/, so they pass with any content/, even none.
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
  gym ids, `boss`, `team` = path to a team file, and the optional media below).
- `content/teams/<region>/<gym>.txt`: the leader's team in Showdown export format (build it in the admin's
  teambuilder, or paste from Showdown). Each set fights at the gym level unless it has its own `Level:` line. The
  teambuilder drops an explicit `Level: 100` (Showdown's default), so give such a gym level 100 instead.
- `content/starter-team.txt`: the team a new save starts with.
- `content/trainers/`, `content/badges/`, `content/music/`: custom gym media (see Gym media).
- `content/variants.json`, `content/sprites/`: sprite recolours and custom monster sprites (see Sprite variants).

Regions are shown in `order` (when set), then by `requires.badges`, then id. `npm run content` checks every file and validates every team with the upstream `TeamValidator` in the game format
(`[Gen 9] Multiverse Gym` = upstream `Standard NatDex` rules plus Mega Malamar and Malamarite, which upstream marks as a later generation; `src/sim/custom-formats.cjs`). The player's team is
capped at each gym's level.

## Gym media

Each gym can name a trainer sprite, a badge image and battle music. All three are optional:

| Gym field | Value | Without it |
|---|---|---|
| `trainer` | an upstream Showdown trainer sprite name (`cynthia`, one of the client's `BattleAvatarNumbers`), or a custom image `trainers/<name>.png\|jpg\|webp` (≤512 KB) | the leader's initials on the region colour |
| `badgeImage` | a custom image `badges/<name>.png\|jpg\|webp` (≤512 KB) | a generated badge: an original shape in the region colour (`badgeShape` picks one of `circle`, `hexagon`, `star`, `diamond`, `shield`, `octagon`, `triangle`, `drop`, `bolt`, `crescent`; else derived from the gym id) |
| `music` | an upstream Showdown battle track (`bw-trainer`, one of the renderer's `setBgm` tracks, looped at upstream's loop points), or a custom file `music/<name>.mp3\|ogg` (≤8 MB, looped whole) | the renderer's random upstream track (provider audio only) |

```json
{ "id": "prankster", "leader": "Riku", "trainer": "trainers/riku.png", "badgeImage": "badges/spiral.png", "music": "bw-trainer", "…": "…" }
```

- Custom files live in `content/` and `npm run build` (`npm run content`) copies them into `public/custom/`. They load with every
  asset provider, `none` included.
- Upstream names load through the asset provider. With provider `none` an upstream sprite shows as initials and an
  upstream track is silent; with `local` they come from `public/assets/sprites/trainers/` and `public/assets/audio/`.
- Shown on the gym cards, the pre-battle screen (Challenge → "Battle!"), the battle renderer (trainer sprites in its side
  bars, music through its `BattleSound`) and the badge case. Players pick their own trainer sprite on the home screen
  (any upstream name or custom trainer file; kept in the save in `localStorage`).
- `npm run content` refuses an unknown upstream name, a missing file, a file over its limit or whose bytes are not the
  type its extension says.

![Pre-battle](docs/screenshots/media-04-prebattle.png)
![Battle with a custom leader sprite](docs/screenshots/media-05-battle.png)
![Badge case](docs/screenshots/media-06-badge-case.png)

## Sprite variants

Any set, a leader's or the player's, can carry a sprite variant in its Showdown text:

| Line | Variant | Sprite |
|---|---|---|
| `Shiny: Yes` | Showdown's own shiny | the asset provider's shiny sprite (`sprites/*-shiny/…`) |
| `Variant: Shadow` | a recolour defined in `content/variants.json` | the provider's sprite under a CSS filter (hue, saturation, brightness) |
| `Variant: Custom` | a custom sprite | `content/sprites/<species id>.png` or `.gif` (≤512 KB; optional `<species id>-back.png` for the back view, else the front is used) |

```
Garchomp @ Life Orb
Ability: Rough Skin
Shiny: Yes
Variant: Shadow
EVs: 252 Atk / 4 SpD / 252 Spe
Jolly Nature
- Earthquake
```

```json
{ "shadow": { "name": "Shadow", "hue": -60, "saturation": 60, "brightness": 70 } }
```

- `content/variants.json`: recolours by id (`[a-z0-9-]`): `name` (what `Variant:` names, case ignored), `hue` in degrees
  (-180 to 180), `saturation` and `brightness` in % (0 to 300, 100 = unchanged). `Custom`, `Shiny`, `None` and `Normal`
  are reserved. Shiny and a recolour combine; a recolour also applies over a custom sprite.
- Custom sprite files are named after the upstream species id of the set (`rotomwash.png`, not `rotom.png`); a forme it
  changes into in battle (`charizardmegax.gif`) is used when present, else the set's file. A new upload replaces the
  species' file, in either format. `npm run content` refuses an unknown species name, a back without a front,
  a bad file, and any team naming an unknown variant or `Custom` without a file.
- The `Variant:` line is ours: Showdown ignores it on import (so the text still works there) and drops it on export.
  The game and the admin put it back after every validation and teambuilder edit, so it stays with the team: in the
  save (`localStorage`), in the Showdown text box and in `content/teams/*.txt`.
- Where it shows: the battle renderer (team preview, the battle sprites front and back, through switches, Mega
  Evolution and move animations) and the teambuilder's sprite. The strip under the teambuilder (game `#/team` and every
  team editor in the admin) sets Shiny and the variant per set. Pokémon icons (small chips) stay as they are.
- Admin, **Sprite variants**: add, edit and remove recolours with a preview (saved to `content/variants.json`, refused
  while a team uses a recolour you remove), and upload custom sprites by species (png/gif ≤512 KB; a new upload for the
  same species replaces the file and applies at once).
- Shiny Pokémon look normal in team preview: the upstream sim hides Shiny there, as in Showdown.

![Admin: sprite variants](docs/screenshots/variants-01-admin-variants.png)
![Admin: leader team with Shiny + Shadow and a custom sprite](docs/screenshots/variants-02-admin-teambuilder.png)
![Game teambuilder: player variants](docs/screenshots/variants-03-game-teambuilder.png)
![Team preview with variants](docs/screenshots/variants-04-team-preview.png)
![Battle: custom back sprite vs shiny + Shadow](docs/screenshots/variants-05-battle.png)

The screenshots use drawn test sprites served as the `local` provider (`tests/variants-e2e.mjs`), not game art.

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
| Gym media: trainer sprite, badge image (or generated badge shape), battle music; pick an upstream name or a custom file, with preview, or upload one (png/jpg/webp ≤512 KB, mp3/ogg ≤8 MB) | uploads: `content/trainers/`, `content/badges/`, `content/music/` at once; the pick: the region file on save |

Every save checks the whole content like `npm run content` (schema, unlock rules, every team with the upstream
`TeamValidator`). With any problem nothing is written and the problems show next to the field or team; otherwise the
changed files are written and `public/build/content.json` is rebuilt, so reloading the game shows the change.
Removing a gym or region deletes its files: git is the undo. Ids are fixed once saved (saves and team files use them).
An upload is checked (type from its bytes, size) and written right away under a name derived from the file name; the
gym uses it once the region is saved, which checks every picked file again. A save also refreshes `public/custom/`, so
the static game (`npm run serve`) shows the files after a reload. Uploaded files nobody uses are kept.

![Admin: gym media pickers](docs/screenshots/media-01-admin-pickers.png)

![Admin: region editor](docs/screenshots/admin-01-region.png)
![Admin: illegal team refused](docs/screenshots/admin-02-team-invalid.png)
![Admin: leader team in the teambuilder](docs/screenshots/admin-04-teambuilder.png)
![Game after the edit](docs/screenshots/admin-05-game-shows-edit.png)

Tests: `tests/unit/admin.test.mjs` (save and validation on a temp copy of `tests/fixtures/content/`, HTTP guards, no admin in the
build) and `npm run test:admin` (headless Chrome: edit a gym, build a leader team in the teambuilder, see it in the game, reorder, create and remove a region,
starter team; screenshots `artifacts/admin-*.png`), `tests/unit/media.test.mjs` and `npm run test:media` (upload a
sprite, badge and track in the admin, refuse bad uploads, then see them on cards, pre-battle, renderer and badge case and
check the music request; screenshots `artifacts/media-*.png`), `tests/unit/variants.test.mjs` and `npm run test:variants`
(recolour and sprite in the admin, a leader with Shiny + recolour + custom sprite, player variants saved with the team,
the renderer's filtered and shiny sprites; screenshots `artifacts/variants-*.png`). None of them touches the repo's `content/`.

## Assets

No Pokémon sprites or audio ship with this repo. `public/config.json` picks a provider (`?assets=<provider>` overrides it
for one visit):

| `assets.provider` | Sprites and audio from | Notes |
|---|---|---|
| `none` (default) | nowhere | Species names show in the renderer's HP bars, log and team panels |
| `local` | `public/<localPath>` (default `public/assets/`, gitignored) | Upstream layout: `sprites/gen5/pikachu.png`, `sprites/ani/…`, `sprites/gen6bgs/…`, `audio/…`. Put only files you are authorised to use |
| `showdown-cdn` | `https://play.pokemonshowdown.com/` | Remote; check their terms before relying on it |

Move animations and battle backdrops (`fx/`) always come from the upstream client build in `public/ps/fx/`.

### Licensing of media

No Nintendo, Game Freak or Creatures art or music ships with this repo: no Pokémon or trainer sprites, no badges, no
battle music. Recolours are CSS filters over whatever sprite the provider serves; custom monster sprites in
`content/sprites/` are yours to supply. The generated badges and initials are drawn in code (`src/media.js`); the test fixtures are drawn by the
tests. Upstream trainer sprites and tracks are only referenced by name and fetched through the provider you configure.
Put files in `content/trainers/`, `content/badges/`, `content/music/`, `content/sprites/` or `public/assets/` only if you own them or are
licensed to use them; they are published with the static site.

## Licence

AGPL-3.0-only (`LICENSE`), because the bundled battle renderer is AGPL-3.0. The simulator is MIT. See
`public/NOTICE.txt`. Upstream offers to relicense client files to MIT on request (see the client README).
