// Compiles content/ into public/build/content.json: checks every region against the schema below and every
// leader team (and the starter team) with the upstream TeamValidator in the game format. Exits 1 on any problem.
import fs from 'node:fs';
import path from 'node:path';
import { core } from './sim-node.mjs';

const root = path.resolve(import.meta.dirname, '..');
const dir = `${root}/content`;
const problems = [];
const fail = (where, msg) => problems.push(`${where}: ${msg}`);
const str = (o, k, where) => { if (typeof o[k] !== 'string' || !o[k].trim()) fail(where, `"${k}" must be a non-empty string`); };
const ID = /^[a-z0-9-]+$/;

function checkTeam(text, where, level) {
  const r = core.importTeam(text);
  if (!r.ok) r.problems.forEach(p => fail(where, p));
  if (level && !(Number.isInteger(level) && level >= 1 && level <= 100)) fail(where, 'level must be 1-100');
  return r;
}

const regions = [];
const gymIds = new Set();
for (const file of fs.readdirSync(`${dir}/regions`).filter(f => f.endsWith('.json')).sort()) {
  const where = `regions/${file}`;
  let r;
  try { r = JSON.parse(fs.readFileSync(`${dir}/regions/${file}`, 'utf8')); } catch (e) { fail(where, e.message); continue; }
  ['id', 'name', 'inspiredBy', 'blurb', 'color', 'backdrop'].forEach(k => str(r, k, where));
  if (!ID.test(r.id || '')) fail(where, 'id must match [a-z0-9-]+');
  if (r.backdrop && !fs.existsSync(`${root}/vendor/pokemon-showdown-client/play.pokemonshowdown.com/fx/${r.backdrop}`)) fail(where, `backdrop ${r.backdrop} is not an upstream fx background`);
  if (!Number.isInteger(r.requires?.badges) || r.requires.badges < 0) fail(where, 'requires.badges must be an integer >= 0');
  if (!Array.isArray(r.gyms) || !r.gyms.length) { fail(where, 'gyms must be a non-empty array'); continue; }
  const local = new Set();
  const gyms = r.gyms.map((g, i) => {
    const gw = `${where} gyms[${i}] ${g.id || ''}`;
    ['id', 'leader', 'title', 'badge', 'intro', 'win', 'lose', 'team'].forEach(k => str(g, k, gw));
    if (!ID.test(g.id || '')) fail(gw, 'id must match [a-z0-9-]+');
    if (gymIds.has(g.id)) fail(gw, 'gym id must be unique across regions');
    gymIds.add(g.id);
    if (!Array.isArray(g.requires)) fail(gw, 'requires must be an array of gym ids');
    for (const req of g.requires || []) if (!local.has(req)) fail(gw, `requires "${req}", which is not an earlier gym of this region`);
    local.add(g.id);
    const teamPath = path.join(dir, g.team || '');
    if (!teamPath.startsWith(dir + path.sep) || !fs.existsSync(teamPath)) { fail(gw, `team file ${g.team} not found`); return null; }
    const teamText = fs.readFileSync(teamPath, 'utf8');
    const t = checkTeam(teamText, `${gw} (${g.team})`, g.level);
    return { ...g, boss: !!g.boss, teamText: t.exported || teamText, species: t.species || [] };
  });
  regions.push({ ...r, gyms: gyms.filter(Boolean) });
}
regions.sort((a, b) => a.requires.badges - b.requires.badges || a.id.localeCompare(b.id));
const starterTeam = fs.readFileSync(`${dir}/starter-team.txt`, 'utf8');
checkTeam(starterTeam, 'starter-team.txt');

if (problems.length) {
  console.error(`content: ${problems.length} problem(s)\n  ` + problems.join('\n  '));
  process.exit(1);
}
fs.mkdirSync(`${root}/public/build`, { recursive: true });
fs.writeFileSync(`${root}/public/build/content.json`, JSON.stringify({ format: core.format.name, regions, starterTeam }, null, 1));
console.log(`content ok: ${regions.length} regions, ${gymIds.size} gyms`);
