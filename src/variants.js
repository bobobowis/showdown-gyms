// Monster sprite variants (pure: no DOM, no globals). Shared by the game, the team editor frame, the admin, the sim
// worker and the content compiler.
//
// A set carries its variant in Showdown export text:
//   Shiny: Yes          upstream field: the renderer asks the asset provider for the shiny sprite
//   Variant: Shadow     ours: a recolour from content/variants.json (a CSS filter over the provider sprite), or
//   Variant: Custom     the custom sprite content/sprites/<species id>.png|gif (optional <species id>-back.png|gif)
// Upstream parsers (sim and client) ignore unknown lines, so the text still imports anywhere; their exports drop the
// line, so every export of ours puts it back with carryVariants(). Shiny and a recolour combine (filter over the shiny
// sprite); a custom sprite replaces the provider sprite, and a recolour still applies over it.

export const CUSTOM_VARIANT = 'Custom';
const RESERVED = ['custom', 'shiny', 'none', 'normal'];
export const RECOLOUR_LIMITS = { hue: [-180, 180], saturation: [0, 300], brightness: [0, 300] };
export const RECOLOUR_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
/** Longest side a custom sprite is drawn at in the battle renderer (larger files are scaled down). */
export const SPRITE_MAX_SIDE = 192;
/** Marker appended to a sprite URL (a fragment: the request is unchanged) that the recolour stylesheet matches. */
export const MARK = '#mgc-v=';

export const toID = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const VARIANT_LINE = /^\s*Variant:\s*(.*?)\s*$/i;
const SHINY_LINE = /^\s*Shiny(:\s*Yes)?\s*$/i;
// Lines that come after the header fields in a Showdown export: a Variant line goes before the first of them.
const BODY_LINE = /^\s*(EVs:|IVs:|[A-Za-z]+ Nature|[-~])/;

/** Nickname and species of a set's first line ("Nick (Species) (F) @ Item" → { name: 'Nick', species: 'Species' }). */
export function lineNames(line) {
  let s = String(line).split(' @ ')[0].trim();
  s = s.replace(/ \((M|F)\)$/, '');
  const m = /^(.*)\(([^()]+)\)$/.exec(s);
  return m ? { name: m[1].trim(), species: m[2].trim() } : { name: '', species: s.trim() };
}
export const lineSpecies = line => lineNames(line).species;

// Splits export text into sets the way the upstream sim's Teams.import does: a blank or "---" line ends a set, a
// "=== team ===" header line is skipped.
function parse(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const sets = [];
  let cur = null;
  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t || t === '---') { cur = null; return; }
    if (t.startsWith('===')) return;
    if (!cur) { cur = { first: i, lines: [i], ...lineNames(line) }; sets.push(cur); return; }
    cur.lines.push(i);
  });
  return { lines, sets };
}

/**
 * Variants of a team text, in set order: [{ species, name, id, shiny, variant }]; name = nickname or ''; id = species id (the key: Species Clause
 * makes it unique within a team, and it survives reordering sets in the editor); variant = the Variant line as written,
 * or null.
 */
export function readVariants(text) {
  const { lines, sets } = parse(text);
  return sets.map(s => {
    let variant = null, shiny = false;
    for (const i of s.lines.slice(1)) {
      const v = VARIANT_LINE.exec(lines[i]);
      if (v) variant = v[1] || null;
      if (SHINY_LINE.test(lines[i])) shiny = true;
    }
    return { species: s.species, name: s.name, id: toID(s.species), shiny, variant };
  });
}

/**
 * Rewrites the Variant (and, with `shiny`, the Shiny) lines of a team text.
 * changes: { [speciesId]: { variant?: string|null, shiny?: boolean } }; sets not named keep their lines.
 */
export function writeVariants(text, changes) {
  const { lines, sets } = parse(text);
  const drop = new Set(), insert = new Map();
  for (const s of sets) {
    const c = changes[toID(s.species)];
    if (!c) continue;
    const body = s.lines.slice(1);
    const add = [];
    if ('variant' in c) {
      body.filter(i => VARIANT_LINE.test(lines[i])).forEach(i => drop.add(i));
      if (c.variant) add.push(`Variant: ${String(c.variant).replace(/[\r\n]/g, '').trim()}`);
    }
    if ('shiny' in c) {
      const had = body.filter(i => SHINY_LINE.test(lines[i]));
      if (!c.shiny) had.forEach(i => drop.add(i));
      else if (!had.length) add.unshift('Shiny: Yes');
    }
    if (!add.length) continue;
    const at = body.find(i => BODY_LINE.test(lines[i]) && !drop.has(i)) ?? (s.lines[s.lines.length - 1] + 0.5);
    insert.set(at, [...(insert.get(at) || []), ...add]);
  }
  const out = [];
  const flush = k => { if (insert.has(k)) out.push(...insert.get(k)); };
  lines.forEach((line, i) => {
    flush(i);
    if (!drop.has(i)) out.push(line);
    flush(i + 0.5);
  });
  return out.join('\n');
}

/** Puts the Variant lines of `from` back into `to` (an upstream re-export of the same team), matched by species. */
export function carryVariants(from, to) {
  const changes = {};
  for (const v of readVariants(from)) if (v.variant) changes[v.id] = { variant: v.variant };
  const present = new Set(readVariants(to).map(v => v.id));
  return Object.keys(changes).some(id => present.has(id)) ? writeVariants(to, changes) : to;
}

// ---------- catalog ----------
// Compiled from content/ (scripts/content-lib.mjs): { recolours: { id: { name, hue, saturation, brightness } },
// sprites: { speciesId: { front, back, w, h, bw, bh } } } with front/back = custom media paths ("sprites/x.png").
export const emptyCatalog = () => ({ recolours: {}, sprites: {} });

/** Problems of content/variants.json's parsed value; [] when fine. */
export function checkRecolours(data) {
  if (data === undefined) return [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['must be an object of recolours by id'];
  const out = [], names = new Set();
  const ids = new Set(Object.keys(data).map(toID));
  for (const [id, r] of Object.entries(data)) {
    const w = `"${id}"`;
    if (!RECOLOUR_ID.test(id)) out.push(`${w}: id must match [a-z0-9-] (up to 32 characters)`);
    if (!r || typeof r !== 'object') { out.push(`${w}: must be an object`); continue; }
    if (typeof r.name !== 'string' || !r.name.trim() || r.name.length > 24 || /[\r\n]/.test(r.name)) out.push(`${w}: "name" must be a one-line string of 1-24 characters`);
    const key = toID(r.name);
    if (RESERVED.includes(key) || RESERVED.includes(id)) out.push(`${w}: "${r.name}" is reserved (${RESERVED.join(', ')})`);
    if (names.has(key)) out.push(`${w}: name "${r.name}" is used twice`);
    else if (key !== toID(id) && ids.has(key)) out.push(`${w}: name "${r.name}" is another recolour's id`);
    names.add(key);
    for (const [k, [lo, hi]] of Object.entries(RECOLOUR_LIMITS)) {
      if (r[k] === undefined) continue;
      if (typeof r[k] !== 'number' || !Number.isFinite(r[k]) || r[k] < lo || r[k] > hi) out.push(`${w}: "${k}" must be a number ${lo} to ${hi}`);
    }
    for (const k of Object.keys(r)) if (k !== 'name' && !(k in RECOLOUR_LIMITS)) out.push(`${w}: unknown field "${k}"`);
  }
  return out;
}

/** CSS filter of a recolour (numbers only, so never raw CSS from content or a pasted team). */
export function recolourFilter(r) {
  const n = (k, d) => { const [lo, hi] = RECOLOUR_LIMITS[k]; const v = Number(r?.[k] ?? d); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  return `hue-rotate(${n('hue', 0)}deg) saturate(${n('saturation', 100)}%) brightness(${n('brightness', 100)}%)`;
}

/**
 * What a Variant value means in a catalog: { kind: 'recolour', id, recolour } | { kind: 'custom' } | null (none) |
 * { kind: 'unknown' }. Matches the recolour id or its name, case and punctuation ignored.
 */
export function resolveVariant(value, catalog = emptyCatalog()) {
  if (!value) return null;
  const key = toID(value);
  if (key === 'custom') return { kind: 'custom' };
  if (key === 'none' || key === 'normal') return null;
  for (const [id, r] of Object.entries(catalog.recolours || {})) {
    if (toID(id) === key || toID(r.name) === key) return { kind: 'recolour', id, recolour: r };
  }
  return { kind: 'unknown' };
}

/**
 * Custom sprite entry: the file of the forme shown (`id`, e.g. a Mega), else the file of the set's own species (`setId`).
 * A set's `Variant: Custom` needs the file of its own species.
 */
export const customSprite = (catalog, id, setId) => catalog?.sprites?.[id] || (setId && catalog?.sprites?.[setId]) || null;

/** Problems of a team's Variant lines against a catalog; [] when fine. */
export function variantProblems(text, catalog = emptyCatalog()) {
  const out = [];
  for (const v of readVariants(text)) {
    if (!v.variant) continue;
    const r = resolveVariant(v.variant, catalog);
    const known = [...Object.values(catalog.recolours || {}).map(x => x.name), CUSTOM_VARIANT].join(', ');
    if (r?.kind === 'unknown') out.push(`${v.species}: unknown sprite variant "${v.variant}" (known: ${known})`);
    else if (r?.kind === 'custom' && !customSprite(catalog, v.id)) out.push(`${v.species}: "Variant: Custom" needs content/sprites/${v.id}.png or .gif`);
  }
  return out;
}

/** Stylesheet for the battle renderer: one rule per recolour, matching the marker on sprite URLs. */
export function rendererCss(catalog = emptyCatalog()) {
  return Object.entries(catalog.recolours || {}).filter(([id]) => RECOLOUR_ID.test(id))
    .map(([id, r]) => `img[src$="${MARK}${id}"]{filter:${recolourFilter(r)}}`).join('\n');
}

/** Battle display size of a custom sprite: natural size, longest side capped at SPRITE_MAX_SIDE. */
export function spriteBox(w, h) {
  const k = Math.min(1, SPRITE_MAX_SIDE / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/**
 * Applies a set's variant to upstream sprite data (Dex.getSpriteData's result): a custom sprite swaps url and size,
 * a recolour adds the marker the stylesheet filters. customUrl(rel) → URL of a custom media path.
 */
export function applyToSpriteData(sd, info, isFront, catalog, customUrl) {
  if (!info?.variant || !sd?.url) return sd;
  const out = { ...sd };
  const r = resolveVariant(info.variant, catalog);
  if (r?.kind === 'custom') {
    const s = customSprite(catalog, info.id, info.setId);
    if (s) {
      const back = !isFront && s.back;
      const box = spriteBox(back ? s.bw : s.w, back ? s.bh : s.h);
      Object.assign(out, { url: customUrl(back ? s.back : s.front), w: box.w, h: box.h, y: 0, pixelated: false });
    }
  } else if (r?.kind === 'recolour') {
    out.url = out.url.split('#')[0] + MARK + r.id;
  }
  return out;
}

/** Longest side of a custom sprite in the teambuilder (upstream draws its sprites in a 96 px box). */
const TB_SIDE = 96;

/**
 * Applies a set's variant to the teambuilder sprite style (Dex.getTeambuilderSprite's result, a background-image on
 * the whole set form). A recolour cannot filter that element (it would recolour the form), so the image moves to
 * --mgc-bg and TEAMBUILDER_CSS draws it in a filtered ::before layer; a custom sprite replaces the image URL.
 */
export function applyToTeambuilderStyle(style, info, catalog, customUrl) {
  if (!info?.variant || !style) return style;
  const r = resolveVariant(info.variant, catalog);
  let out = style;
  if (r?.kind === 'custom') {
    const s = customSprite(catalog, info.id, info.setId);
    if (!s) return style;
    const k = Math.min(1, TB_SIDE / Math.max(s.w, s.h, 1));
    out = out.replace(/background-image:url\([^)]*\)/, `background-image:url(${customUrl(s.front)})`)
      .replace(/background-size:[^;]*;?/, '') + `;background-size:${Math.round(s.w * k)}px ${Math.round(s.h * k)}px`;
  }
  if (r?.kind === 'recolour') {
    out = out.replace(/background-image:(url\([^)]*\))/, `--mgc-bg:$1;--mgc-filter:${recolourFilter(r.recolour)};background-image:none`);
  }
  return out;
}

/** Stylesheet for the teambuilder frame: the filtered sprite layer of applyToTeambuilderStyle(). */
export const TEAMBUILDER_CSS = `[style*="--mgc-bg"]{isolation:isolate}
[style*="--mgc-bg"]:not([style*="position:absolute"]){position:relative}
[style*="--mgc-bg"]::before{content:"";position:absolute;inset:0;background-image:var(--mgc-bg);background-position:inherit;background-repeat:no-repeat;background-size:inherit;filter:var(--mgc-filter);pointer-events:none;z-index:-1}`;

/**
 * The set a battle Pokémon came from, among one side's readVariants(): by name (nickname, or the base species the sim
 * names an un-nicknamed set; Nickname Clause keeps it unique), then by species: the forme shown, the forme it changes
 * from (Tera, Zen, Bond: battleOnly / changesFrom), its base species, or the only set of that base species (team
 * preview's wildcard formes such as "Urshifu-*"). species(name) → { name, baseSpecies, battleOnly, changesFrom }.
 */
export function findSet(sets, pokemonName, formeName, species) {
  if (!sets?.length) return null;
  const nameOf = v => v.name || species(v.species).baseSpecies || v.species;
  const byName = pokemonName && sets.find(v => toID(nameOf(v)) === toID(pokemonName));
  if (byName) return byName;
  const f = species(String(formeName || '').replace(/-\*$/, ''));
  const from = [].concat(f.battleOnly || [], f.changesFrom || []).map(toID);
  const same = sets.filter(v => toID(species(v.species).baseSpecies) === toID(f.baseSpecies));
  return sets.find(v => v.id === toID(f.name)) || sets.find(v => from.includes(v.id))
    || sets.find(v => v.id === toID(f.baseSpecies)) || (same.length === 1 ? same[0] : null);
}
