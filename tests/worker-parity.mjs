// The app validates teams in the bundled, browser-patched sim (build/sim/worker.js). This checks it agrees with the
// unpatched upstream sim in Node on every content team and on one generated set per species, so a browser patch
// that drops data (a mod, a text file, a shim) shows up as a mismatch or an engine error.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { Dex, core } from '../scripts/sim-node.mjs';
import { FIXTURE_CONTENT, fixtureCopy, startAdmin } from './fixtures.mjs';

const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const fx = process.env.URL ? null : fixtureCopy('mgc-parity-');
const started = fx && await startAdmin(fx);
const BASE = process.env.URL || started.base;
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const cases = [{ name: 'starter', text: fs.readFileSync(`${FIXTURE_CONTENT}/starter-team.txt`, 'utf8') }];
for (const dir of fs.readdirSync(`${FIXTURE_CONTENT}/teams`)) {
  for (const f of fs.readdirSync(`${FIXTURE_CONTENT}/teams/${dir}`)) cases.push({ name: `${dir}/${f}`, text: fs.readFileSync(path.join(FIXTURE_CONTENT, 'teams', dir, f), 'utf8') });
}
for (const s of Dex.species.all()) {
  const moves = Object.keys(Dex.species.getLearnsetData(s.id)?.learnset || Dex.species.getLearnsetData(toId(s.baseSpecies))?.learnset || {}).slice(0, 4);
  cases.push({ name: s.name, text: `${s.name}\nAbility: ${Object.values(s.abilities)[0] || 'No Ability'}\nEVs: 4 HP\n${moves.map(m => `- ${Dex.moves.get(m).name}`).join('\n')}` });
}
function toId(t) { return String(t).toLowerCase().replace(/[^a-z0-9]/g, ''); }

const expected = cases.map(c => { const r = core.importTeam(c.text); return { ok: r.ok, problems: r.problems }; });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
await page.goto(`${BASE}ps/UPSTREAM.json`);
const actual = await page.evaluate(async texts => {
  const w = new Worker('/build/sim/worker.js', { type: 'module' });
  const out = [];
  for (let i = 0; i < texts.length; i++) {
    out.push(await new Promise(res => { w.onmessage = e => res(e.data); w.postMessage({ type: 'validate', id: i, text: texts[i] }); }));
  }
  return out.map(d => (d.type === 'error' ? { error: d.message } : { ok: d.ok, problems: d.problems }));
}, cases.map(c => c.text));
await browser.close();
started?.server.kill();
if (fx) fs.rmSync(fx.tmp, { recursive: true, force: true });

const bad = [];
cases.forEach((c, i) => {
  const a = actual[i], e = expected[i];
  if (a.error) bad.push(`${c.name}: browser engine error: ${a.error}`);
  else if (a.ok !== e.ok || JSON.stringify(a.problems) !== JSON.stringify(e.problems)) bad.push(`${c.name}: browser ${JSON.stringify(a)} vs node ${JSON.stringify(e)}`);
});
console.log(`worker parity: ${cases.length - bad.length}/${cases.length} cases match (${cases.filter((_, i) => expected[i].ok).length} legal)`);
if (bad.length) { console.error(bad.slice(0, 20).join('\n')); process.exit(1); }
