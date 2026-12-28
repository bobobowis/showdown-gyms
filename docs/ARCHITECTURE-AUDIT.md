# Multiverse Gym Challenge: architectural audit

Date: 2026-12-27. Scope: this repo (`showdown-gyms`, branch `main` = "Ashvale" MVP), upstream
[pokemon-showdown](https://github.com/smogon/pokemon-showdown) (server/sim) and
[pokemon-showdown-client](https://github.com/smogon/pokemon-showdown-client) (client).

## 1. Result

```mermaid
flowchart LR
  subgraph Browser
    UI[App shell<br/>region / gym / teambuilder<br/>our code] -->|choices| W
    W[Web Worker<br/>upstream sim BattleStream<br/>+ gym AI] -->|protocol lines| R
    R[Upstream Battle renderer<br/>battle.js + animations<br/>from client build] --> UI
    UI --> LS[(localStorage<br/>team, badges)]
  end
  C[content/regions/*.json<br/>regions, trainers, teams] --> UI
  A[Asset provider<br/>none / local / showdown-cdn] -.sprites, audio.-> R
```

Pick: **embed the upstream battle renderer** (the exact script set that replay.pokemonshowdown.com loads) and
**run the upstream simulator in a Web Worker**, both built from pinned upstream commits. Do not fork the client.

| Option | Reuse | Maintenance | Verdict |
|---|---|---|---|
| Fork the client | Highest on paper | Very high: ~70k lines of rooms, login, chat, ladder, sockets to strip and keep rebasing | No |
| Embed the battle renderer | Battle scene, animations, log text, tooltips, sound, dex data: everything battle-facing | Low: pin SHA, run upstream `node build`, copy outputs | **Yes** |
| Sim as standalone dependency | All mechanics, dex, validator, team import/export | Low: bundle `dist/` in a worker | **Yes**, combined with the above |

## 2. Evidence

### Existing project (`main`)
- Sim from npm `pokemon-showdown@0.11.11`, bundled into a Web Worker by `build.mjs` (esbuild plus 4 string
  patches that make Node-only data loading static; the build fails loudly if a patch stops matching).
- `src/engine.js` **replaces the Pokédex** with 20 invented creatures and blanks Learnsets/FormatsData. This
  conflicts with the new requirements and goes away.
- Hand-written battle UI (text log, CSS gradient "art"). It does not use the upstream renderer and goes away.
- Reusable as is: worker protocol pump, heuristic AI (`src/ai.js`), localStorage save, headless-Chrome e2e harness.

### Upstream client (`ff6bfb9`, 2026-12-23)
- `Battle` (`play.pokemonshowdown.com/src/battle.ts`) runs standalone: `new Battle({$frame, $logFrame})`, then
  `add(line)`, `play()`, `subscribe(state)`. Replays already use it this way, without the client app.
- **Spike, verified:** built the client with `node build full` against the server checkout, loaded the replay
  script set in a bare page and fed it a real sim log line by line. Turns advanced one at a time with
  animations and text. Missing sprite, background and audio files did not stall the queue.
- Asset roots can be set from outside without editing upstream: `Dex.resourcePrefix`, `Dex.fxPrefix` (plain
  properties) and `window.Config.routes`. `BattleSound.getSound` hardcodes `https://${Config.routes.client}/`,
  so we replace that method at runtime.
- The repo ships `fx/` (move animation images, backgrounds) but **no Pokémon sprites and no audio**: those are
  served from play.pokemonshowdown.com.
- Client data files (`data/pokedex.js`, `moves.js`, …) are generated from a server checkout
  (`build-tools/build-indexes`). Client master needs server master (it imports `tools/tl-calls.mts`, which is not
  in npm 0.11.11).
- The new teambuilder (`battle-team-editor.tsx`) needs `teambuilder-tables.js` (15 MB). *Corrected 2026-12-27, see §7:*
  it is not coupled to the full app. Its header says it was "extracted from the rest of the Preact client so that it
  can be used in isolation", it guards `window.PS`, and teams.pokemonshowdown.com already embeds it. It needs only a
  few small globals (`PSIcon`, `PSView`, `PSModel`, `PSLoginServer`).

### Upstream server/sim (`3d8b6ce`, 2026-12-26)
- MIT. `Teams.import`/`Teams.export` (Showdown text format), `TeamValidator`, `BattleStream`, full gen 1-9 dex.
- npm's latest is 0.11.11 (2026-07): five months behind master. We pin **one server commit** for both the
  worker's sim and the client's generated data, so the names and IDs the renderer shows match the engine.

## 3. Decisions

1. **Upstream pinning.** `upstream.json` holds both SHAs. `npm run upstream` clones them into `vendor/`
   (gitignored), builds the server and runs the client's own build. `npm run build` copies the renderer outputs
   into `public/ps/` and bundles the sim from `vendor/pokemon-showdown/dist`. Upgrading = bump SHAs and rebuild.
2. **Mechanics and data.** Stock sim and stock dex: no Pokédex override, no custom moves. Battles use one format,
   `[Gen 9] Multiverse Gym` = upstream `Standard NatDex` (includes Team Preview, Species/Sleep/OHKO/Evasion
   clauses), registered through the sim's own `config/custom-formats` hook. The worker bundles the stock data plus the
   generation and side-game mods the National Dex validator reads (gen1-8, BDSP, Legends, Let's Go).
3. **Renderer.** Upstream `Battle` draws the field, sprites, HP bars, animations and battle text. Our UI owns
   only the controls (move/switch buttons from the sim `|request|`), enabled once the renderer reaches the queue
   end. That keeps events sequential.
4. **Teambuilder.** Showdown text import/export through the sim's `Teams` and validation with `TeamValidator` in
   the worker. *Revised 2026-12-27 (§7):* the form is the upstream TeamEditor, unmodified, in place of our own
   per-slot form.
5. **Content is data.** `content/regions/<id>.json` validated against a schema at build time: regions, gyms,
   leaders, badges, unlock rules, and leader teams in Showdown export format. The UI only renders what it loads.
6. **Assets.** `public/config.json` picks a provider:
   - `none` (default): no sprites or audio. Species are named in HP bars, log and team panels.
   - `local`: files under `public/assets/` (gitignored) in the upstream layout (`sprites/gen5/…`, `audio/…`).
   - `showdown-cdn`: play.pokemonshowdown.com. Opt-in, remote.
   Upstream `fx/` is always served locally from the client build.
7. **Licence.** The client is AGPL-3.0, so this combined app is **AGPL-3.0**: `LICENSE`, `NOTICE` (both
   upstreams and their SHAs) and a "Source" link in the UI. The sim stays MIT. Alternative: upstream offers to
   relicense client files to MIT on request (`staff@pokemonshowdown.com`). That is Boris's call, not done here.

## 4. Blockers and limits (stated, not substituted)

| Item | Status | Why | What ships instead |
|---|---|---|---|
| Pokémon sprites and cries in the repo | Not bundled | Nintendo/Game Freak artwork; not in either upstream repo | Provider config; `local` takes authorised files |
| Character names, portraits and dialogue from Naruto, Dragon Ball, Marvel, One Piece, DC | Not authored by the agent | Third-party trademarks and characters | Five regions themed on those universes (`inspiredBy` is the only franchise reference) with original leaders and descriptive titles ("The Mimic Ninja", "The Storm King"). Text only, all in `content/`, so a local pack can change them |
| Trainer names, titles, region names, lines | Original | Names, epithets, place names and catchphrases from those works were replaced with original wording | `content/` can be changed locally |
| Upstream TeamEditor | Done 2026-12-27 | The first audit was wrong about coupling (see §2, §7) | n/a |
| Trainer avatars, badges, battle music | Done 2026-12-27 (§8) | Upstream sprites and tracks are referenced by name, never bundled | Custom files from `content/`, generated badges and initials |

## 5. Verification plan

| Gate | Test |
|---|---|
| Import a valid Showdown team | Unit: import → validate → export round trip; e2e: paste a team into the importer |
| Challenge a predefined trainer | e2e: pick a region and gym, start a battle |
| Battles use the upstream sim | Unit: the worker bundle's `Dex` is the stock dex (species count, a known learnset) |
| Species and moves displayed | e2e: renderer shows the species names from the imported team; move buttons show the set's moves |
| Events render sequentially | e2e: the renderer turn counter and log length grow across samples, never all at once |
| Win → persistent badge | e2e with a fixed battle seed: win, reload, badge still shown |
| Screenshots | e2e writes region, teambuilder, battle, result and after-reload PNGs to `artifacts/` |

## 6. Implementation notes (2026-12-27)

- Verified gates: `npm run test:unit` (stock dex, import/export round trip, validator errors, content legality,
  level rules, all 15 gym battles played to the end on the sim), `tests/worker-parity.mjs` (the browser worker and the
  Node sim agree on 1,535 validations: every content team plus one set per species) and `tests/e2e.mjs` (import,
  invalid import, slot editor, challenge, renderer species/moves, sequential rendering, win, badge after reload, next
  gym unlocked, `local` asset provider requests, phone layout). Screenshots: `docs/screenshots/`.
- Browser adaptation of the sim is in `build.mjs`: static data tables in place of dynamic `require`, a small
  `path` shim, `util.isDeepStrictEqual`, and `__dirname`. Each patch must match or the build stops.
- Gym level: the player's sets are capped at the gym level; leader sets use their own `Level:` line, else the gym level.
- The sim sends `|request|` before the log of the turn it belongs to, so the controls appear only once the renderer
  reaches the end of its queue.
- Not done: Z-moves and Dynamax buttons (mega and Tera are supported), double battles. Move and switch buttons use
  the renderer's upstream tooltips (added 2026-12-27) and show a type "energy" orb drawn here, not card artwork.

## 7. Upstream teambuilder (2026-12-27)

- `public/teambuilder.html` loads the client's `battle-team-editor.js` from the pinned build, unmodified. It also
  loads what editing needs: `battle-dex-search.js`, `battle-searchresults.js`, `miniedit.js`, `search-index.js`,
  `teambuilder-tables.js` (learnsets and tiers, 15 MB, loaded only on this page), `text/en.js` (stat and type names)
  and the teambuilder stylesheets. `src/teambuilder/ps-shim.js` provides the few client globals the editor uses
  without `window.PS`: `PSIcon` (ported from teams.pokemonshowdown.com), `PSView` helpers, `PSModel` and a
  `PSLoginServer` that always fails.
- The page runs in an iframe (`src/teambuilder/embed.js`), so the client's global CSS stays out of the game and the
  admin. The two sides exchange Showdown export text over `postMessage` (same origin only).
- Game `#/team` and the admin (gym and starter teams) use the same embed. The worker's `TeamValidator` still decides
  what is legal and what is saved. The editor gets the format id `gen9nationaldex`, so its search offers National
  Dex species and megas like our format does.
- Network: sample sets (`/data/sets/`) and pokepast.es imports fail without a request. The pinned build ships no
  sample sets, and the app makes no outside calls with asset provider `none` (asserted in e2e).
- Limits:
  - An explicit `Level: 100` line is dropped when the editor rewrites a team, because 100 is Showdown's default. In a
    gym below level 100 that set then fights at the gym level. Other `Level:` lines are kept (asserted in admin e2e).
  - With provider `none` there are no Pokémon icons or type images; the editor shows type names as text instead.
  - On a phone the frame spans the full screen width, which upstream's narrow layout needs: below about 380 px its
    headings overlap. Long names are truncated in the fields, as on Showdown itself (asserted in e2e).

## 8. Gym media (2026-12-27)

- Gym fields `trainer`, `badgeImage`, `badgeShape`, `music` (all optional). A value with a dot is a custom file under
  `content/`; without one it is an upstream name. Catalogs come from the pinned client: trainer names from
  `BattleAvatarNumbers` (`battledata.js`), tracks and their loop points from `BattleScene.setBgm` (`battle-animations.js`),
  parsed by `scripts/media-lib.mjs`; the parse fails the build if it finds almost nothing.
- One resolver (`src/media.js`, shared by game, admin and the Node checks): custom → `custom/<kind>/<file>` (the build's
  copy, or the admin server reading `content/` directly); upstream → provider root; provider `none` → initials SVG.
  URLs are percent-encoded or base64 data URIs, because the renderer puts them unescaped into `url(…)`.
- Renderer hooks, no upstream file changed: the worker names the sides' avatars `mgc-player`/`mgc-leader` in `>player`,
  and `Dex.resolveAvatar` maps those tokens to the resolved URLs. The battle's `scene.rollBgm` loads the gym track with
  `BattleSound.loadBgm`. `BattleSound.getSound` serves `custom/` files with any provider and loops them with the audio
  element (their `loopend` is one hour, so `BattleBGM`'s loop timer stays idle). Leaving a battle now destroys it, which
  stops its music.
- The near-side trainer sprite is mirrored by upstream CSS; `style.css` keeps initials unmirrored.
- Admin uploads go as base64 JSON (the JSON-only rule is the admin's CSRF guard) with a body cap sized for 8 MB audio.
  The server derives the file name and checks the type from the bytes and the size; `compile()` checks every picked file
  again on save and on `npm run content`.

## 9. Monster sprite variants (2026-12-28)

- A set carries its variant in Showdown text: upstream `Shiny: Yes`, plus our `Variant: <name>` line (a recolour from
  `content/variants.json`, or `Custom` = `content/sprites/<species id>.png|gif`, optional `-back`). Both upstream
  parsers (sim `Teams.import`, client `Teams.import`) ignore unknown lines, so the text still imports in Showdown;
  their exports drop it, so `src/variants.js` `carryVariants()` puts it back after each export (the sim worker's
  `importTeam`, the teambuilder frame's `tb:change`). Variants are keyed by species id (Species Clause makes it unique
  in a team; it survives reordering in the editor). Sets split like the sim's import: a blank or `---` line.
- Recolours are numbers only (hue -180..180, saturation and brightness 0..300 %); the filter string is built in code,
  so no CSS comes from content or pasted text. An unknown variant, or `Custom` without a file, is a validation problem
  in the game, the admin and `npm run content`.
- Battle renderer, no upstream file changed: `Dex.getSpriteData` is wrapped (as `resolveAvatar` is). For a `Pokemon`
  it finds the set by side (`findSet`): by name (nickname, or the base species the sim names an un-nicknamed set), then
  by the forme shown, the forme it changes from (Tera, Zen, Bond), its base species, or the only set of that base
  species (team preview wildcards like `Urshifu-*`). Transform uses the target's set. A custom sprite swaps `url`, `w`, `h` (size read from the PNG/GIF header, longest side capped at
  192 px); a recolour appends a fragment `#mgc-v=<id>` to the URL and a generated stylesheet matches
  `img[src$="#mgc-v=<id>"]`. Every `<img>` upstream builds for a Pokémon (team preview, switch-in, `reset`,
  `animTransform`, `removeTransform`) gets its `src` from that sprite data, so the filter follows through animations and
  forme changes. The fragment does not change the request: the provider sees the plain sprite URL.
- Shiny is upstream end to end: sim details `, shiny` → `pokemon.shiny` → the provider's `*-shiny/` folder. The sim
  hides Shiny in team preview (`details.replace(', shiny', '')`), so a shiny set looks normal there until it switches in.
- Teambuilder (unmodified upstream editor): the frame wraps `Dex.getTeambuilderSprite`. That style is a background
  image on the whole set form, so a filter there would recolour the form; instead the image moves to a CSS variable and
  a `::before` layer behind the form's content draws it filtered. A strip under the editor (`src/teambuilder/embed.js`,
  shared by the game and the admin) edits Shiny and Variant per set.
- Not covered: the small Pokémon icons (team preview chips, the HP bar's icon sheet) stay unrecoloured.
