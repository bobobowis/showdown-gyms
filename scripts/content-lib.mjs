// Content model shared by `npm run content` and the local admin server (scripts/admin.mjs).
// readContent() loads content/ into memory, compile() checks it (schema + upstream TeamValidator) and returns the
// game's content.json, writeContent() writes a checked state back to content/. Nothing is written when a check fails.
import fs from 'node:fs';
import path from 'node:path';
import { core, Dex } from './sim-node.mjs';
import { BADGE_SHAPES, isCustom } from '../src/media.js';
import { catalogs, checkMediaFile, readMedia, imageSize } from './media-lib.mjs';
import { checkRecolours, emptyCatalog } from '../src/variants.js';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const CONTENT_DIR = `${ROOT}/content`;
export const OUT_FILE = `${ROOT}/public/build/content.json`;
export const FX_DIR = `${ROOT}/vendor/pokemon-showdown-client/play.pokemonshowdown.com/fx`;
export const ID = /^[a-z0-9-]+$/;
export const REGION_KEYS = ['id', 'name', 'inspiredBy', 'blurb', 'color', 'backdrop'];
export const GYM_KEYS = ['id', 'leader', 'title', 'badge', 'intro', 'win', 'lose', 'team'];
const COLOR = /^#[0-9a-f]{6}$/i;

/** Upstream battle backdrops a region can use (fx/bg-*.png|jpg). */
export const backdrops = (fxDir = FX_DIR) => fs.existsSync(fxDir)
  ? fs.readdirSync(fxDir).filter(f => /^bg-.*\.(png|jpe?g)$/.test(f)).sort() : [];

/** Team file of a gym, derived from ids (never from user input). */
export const teamPath = (regionId, gymId) => `teams/${regionId}/${gymId}.txt`;

/** Game order: explicit `order` first (set by the admin's reorder), then badge requirement, then id. */
export function sortRegions(regions) {
  const o = r => (Number.isInteger(r.order) ? r.order : Infinity);
  return [...regions].sort((a, b) => o(a) - o(b) || (a.requires?.badges ?? 0) - (b.requires?.badges ?? 0)
    || String(a.id).localeCompare(String(b.id)));
}

/** Optional gym media fields (src/media.js): upstream name or custom file, see checkGymMedia(). */
export const GYM_MEDIA_KEYS = ['trainer', 'badgeImage', 'badgeShape', 'music'];

/**
 * Loads content/ into { regions: [{ file, data }], teams: { 'teams/x/y.txt': text }, starterTeam, media, parseErrors };
 * media lists content/{trainers,badges,music,sprites}/ files with their size and first bytes; variants is the parsed
 * content/variants.json (sprite recolours), undefined when the file is absent.
 */
export function readContent(dir = CONTENT_DIR) {
  const regions = [], parseErrors = [], teams = {};
  for (const file of fs.readdirSync(`${dir}/regions`).filter(f => f.endsWith('.json')).sort()) {
    try { regions.push({ file, data: JSON.parse(fs.readFileSync(`${dir}/regions/${file}`, 'utf8')) }); }
    catch (e) { parseErrors.push(`regions/${file}: ${e.message}`); }
  }
  const walk = rel => {
    for (const e of fs.readdirSync(`${dir}/${rel}`, { withFileTypes: true })) {
      const p = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.txt')) teams[p] = fs.readFileSync(`${dir}/${p}`, 'utf8');
    }
  };
  if (fs.existsSync(`${dir}/teams`)) walk('teams');
  let variants;
  if (fs.existsSync(`${dir}/variants.json`)) {
    try { variants = JSON.parse(fs.readFileSync(`${dir}/variants.json`, 'utf8')); }
    catch (e) { parseErrors.push(`variants.json: ${e.message}`); }
  }
  return { regions, teams, starterTeam: fs.readFileSync(`${dir}/starter-team.txt`, 'utf8'), media: readMedia(dir), variants, parseErrors };
}

/**
 * Sprite variant catalog of a content state (src/variants.js): recolours from variants.json, custom sprites from
 * content/sprites/. Returns { catalog, problems }. A sprite file is named after an upstream species id (`pikachu.png`,
 * `charizardmegax.gif`), with `-back` for its optional back sprite; png wins over gif when both exist.
 */
export function variantCatalog(state) {
  const problems = checkRecolours(state.variants).map(p => `variants.json ${p}`);
  const catalog = emptyCatalog();
  if (!problems.length && state.variants) catalog.recolours = state.variants;
  const files = Object.keys(state.media || {}).filter(rel => rel.startsWith('sprites/')).sort((a, b) => (a.endsWith('.png') ? -1 : 1) - (b.endsWith('.png') ? -1 : 1) || a.localeCompare(b));
  const sides = {};
  for (const rel of files) {
    const bad = checkMediaFile(rel, 'sprites', state.media[rel]);
    if (bad.length) { problems.push(...bad); continue; }
    const [, stem, back] = /^sprites\/([a-z0-9]+?)(-back)?\.[a-z]+$/.exec(rel) || [];
    const sp = stem && Dex.species.get(stem);
    if (!sp?.exists || sp.id !== stem) { problems.push(`${rel}: name must be an upstream species id (e.g. pikachu.png, pikachu-back.png)`); continue; }
    const side = (sides[stem] ??= {});
    const k = back ? 'back' : 'front';
    if (side[k]) continue;
    side[k] = { rel, ...imageSize(state.media[rel].head) };
  }
  for (const [id, { front, back }] of Object.entries(sides)) {
    if (!front) { problems.push(`${back.rel}: back sprite without sprites/${id}.png or .gif`); continue; }
    catalog.sprites[id] = { front: front.rel, back: back?.rel || null, w: front.w, h: front.h, bw: back?.w || null, bh: back?.h || null };
  }
  return { catalog, problems };
}

/** Validates a team with the upstream TeamValidator in the game format (and its sprite variants against `variants`). */
export function checkTeam(text, variants = emptyCatalog()) {
  const r = core.importTeam(text, { variants });
  return { ok: r.ok, problems: r.problems, species: r.species || [] };
}

/** Problems of a gym's optional media fields against the content's files and the upstream catalogs. */
export function checkGymMedia(g, media = {}, cat = catalogs()) {
  const out = [];
  const file = (value, kind, key) => {
    if (!value.startsWith(`${kind}/`)) return out.push(`"${key}" custom file must be in ${kind}/ (got ${value})`);
    if (!media[value]) return out.push(`"${key}" file content/${value} not found`);
    out.push(...checkMediaFile(value, kind, media[value]).map(p => `"${key}" ${p}`));
  };
  const opt = (key, check) => {
    if (g[key] === undefined) return;
    if (typeof g[key] !== 'string' || !g[key].trim()) return out.push(`"${key}" must be a non-empty string when set`);
    check(g[key]);
  };
  opt('trainer', v => (isCustom(v) ? file(v, 'trainers', 'trainer')
    : !cat.trainers.includes(v) && out.push(`"trainer" ${v} is not an upstream Showdown trainer sprite name`)));
  opt('badgeImage', v => file(v, 'badges', 'badgeImage'));
  opt('badgeShape', v => !BADGE_SHAPES.includes(v) && out.push(`"badgeShape" must be one of ${BADGE_SHAPES.join(', ')}`));
  opt('music', v => (isCustom(v) ? file(v, 'music', 'music')
    : !cat.tracks[v] && out.push(`"music" ${v} is not an upstream Showdown battle track`)));
  return out;
}

/** Valid custom files by kind, for the game's avatar picker and the admin's pickers. */
export const validMedia = (media = {}) => {
  const out = { trainers: [], badges: [], music: [], sprites: [] };
  for (const [rel, info] of Object.entries(media)) {
    const kind = rel.split('/')[0];
    if (out[kind] && !checkMediaFile(rel, kind, info).length) out[kind].push(rel);
  }
  for (const k of Object.keys(out)) out[k].sort();
  return out;
};

/** Checks a content state; returns { problems, content } where content is what the game loads. */
export function compile(state, { fxDir = FX_DIR } = {}) {
  const problems = [...(state.parseErrors || [])];
  const cat = catalogs();
  const vc = variantCatalog(state);
  problems.push(...vc.problems);
  const fail = (where, msg) => problems.push(`${where}: ${msg}`);
  const str = (o, k, where) => { if (typeof o[k] !== 'string' || !o[k].trim()) fail(where, `"${k}" must be a non-empty string`); };
  const regions = [];
  const gymIds = new Set(), regionIds = new Set();
  for (const { file, data: r } of state.regions) {
    const where = `regions/${file}`;
    if (!r || typeof r !== 'object') { fail(where, 'must be an object'); continue; }
    REGION_KEYS.forEach(k => str(r, k, where));
    if (!ID.test(r.id || '')) fail(where, 'id must match [a-z0-9-]+');
    else if (file !== `${r.id}.json`) fail(where, `file name must be ${r.id}.json`);
    if (regionIds.has(r.id)) fail(where, 'region id must be unique');
    regionIds.add(r.id);
    if (r.color && !COLOR.test(r.color)) fail(where, 'color must be #rrggbb');
    if (r.order !== undefined && !Number.isInteger(r.order)) fail(where, 'order must be an integer');
    if (r.backdrop && !fs.existsSync(`${fxDir}/${path.basename(r.backdrop)}`)) fail(where, `backdrop ${r.backdrop} is not an upstream fx background`);
    if (!Number.isInteger(r.requires?.badges) || r.requires.badges < 0) fail(where, 'requires.badges must be an integer >= 0');
    if (!Array.isArray(r.gyms) || !r.gyms.length) { fail(where, 'gyms must be a non-empty array'); continue; }
    const local = new Set();
    const gyms = r.gyms.map((g, i) => {
      const gw = `${where} gyms[${i}] ${g?.id || ''}`;
      if (!g || typeof g !== 'object') { fail(gw, 'must be an object'); return null; }
      GYM_KEYS.forEach(k => str(g, k, gw));
      if (!ID.test(g.id || '')) fail(gw, 'id must match [a-z0-9-]+');
      if (gymIds.has(g.id)) fail(gw, 'gym id must be unique across regions');
      gymIds.add(g.id);
      if (!(Number.isInteger(g.level) && g.level >= 1 && g.level <= 100)) fail(gw, 'level must be an integer 1-100');
      checkGymMedia(g, state.media, cat).forEach(p => fail(gw, p));
      if (!Array.isArray(g.requires)) fail(gw, 'requires must be an array of gym ids');
      for (const req of g.requires || []) if (!local.has(req)) fail(gw, `requires "${req}", which is not an earlier gym of this region`);
      local.add(g.id);
      const teamText = state.teams[path.posix.normalize(g.team || '')];
      if (!/^teams\//.test(g.team || '') || typeof teamText !== 'string') { fail(gw, `team file ${g.team} not found`); return null; }
      const t = checkTeam(teamText, vc.catalog);
      t.problems.forEach(p => fail(`${gw} (${g.team})`, p));
      return { ...g, boss: !!g.boss, teamText, species: t.species };
    });
    regions.push({ ...r, gyms: gyms.filter(Boolean) });
  }
  checkTeam(state.starterTeam, vc.catalog).problems.forEach(p => fail('starter-team.txt', p));
  const media = { upstreamTrainers: cat.trainers, tracks: cat.tracks, custom: validMedia(state.media), variants: vc.catalog };
  return { problems, content: { format: core.format.name, regions: sortRegions(regions), starterTeam: state.starterTeam, media } };
}

const writeAtomic = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
};

export const regionJson = data => JSON.stringify(data, null, 2) + '\n';

/** Writes a compiled content.json. */
export function writeBuild(content, outFile = OUT_FILE) {
  writeAtomic(outFile, JSON.stringify(content, null, 1));
}

/**
 * Writes `next` to content/ as a diff against what is on disk: changed region files and team files are written,
 * removed regions and the team files of removed gyms are deleted; unreferenced team files nobody used are kept. Call only after compile(next) had no problems.
 */
export function writeContent(next, dir = CONTENT_DIR) {
  const prev = readContent(dir);
  const changed = [];
  const keepRegions = new Set(next.regions.map(r => r.file));
  for (const { file, data } of next.regions) {
    const text = regionJson(data);
    const p = `${dir}/regions/${file}`;
    if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== text) { writeAtomic(p, text); changed.push(`regions/${file}`); }
  }
  for (const { file } of prev.regions) if (!keepRegions.has(file)) { fs.rmSync(`${dir}/regions/${file}`); changed.push(`-regions/${file}`); }
  const used = new Set(next.regions.flatMap(r => r.data.gyms.map(g => path.posix.normalize(g.team))));
  for (const [rel, text] of Object.entries(next.teams)) {
    if (!used.has(rel)) continue;
    if (prev.teams[rel] !== text) { writeAtomic(`${dir}/${rel}`, text); changed.push(rel); }
  }
  // Delete only team files that a region used to reference (removed gyms/regions); hand-made orphans stay.
  const prevUsed = new Set(prev.regions.flatMap(r => (r.data.gyms || []).map(g => path.posix.normalize(g.team || ''))));
  for (const rel of Object.keys(prev.teams)) {
    if (used.has(rel) || !prevUsed.has(rel)) continue;
    fs.rmSync(`${dir}/${rel}`);
    changed.push(`-${rel}`);
    const d = path.dirname(`${dir}/${rel}`);
    if (fs.existsSync(d) && !fs.readdirSync(d).length) fs.rmdirSync(d);
  }
  if (prev.starterTeam !== next.starterTeam) { writeAtomic(`${dir}/starter-team.txt`, next.starterTeam); changed.push('starter-team.txt'); }
  if (next.variants !== undefined && JSON.stringify(prev.variants) !== JSON.stringify(next.variants)) {
    writeAtomic(`${dir}/variants.json`, JSON.stringify(next.variants, null, 2) + '\n');
    changed.push('variants.json');
  }
  return changed;
}
