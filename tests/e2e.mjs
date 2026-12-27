// End-to-end in headless Chrome against a running server (npm run serve):
// import a Showdown team, challenge a gym with a fixed battle seed, check the upstream renderer shows the species
// and moves and plays events in sequence, win, reload, and check the badge persisted. Screenshots: artifacts/.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const BASE = process.env.URL || 'http://127.0.0.1:4802/';
const SEED = process.env.SEED || '1,2,3,4';
const OUT = process.env.SHOTS || 'artifacts';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
fs.mkdirSync(OUT, { recursive: true });

const TEAM = `Kyogre @ Choice Specs
Ability: Drizzle
EVs: 252 SpA / 4 SpD / 252 Spe
Timid Nature
- Origin Pulse
- Thunder
- Ice Beam
- Water Spout

Mewtwo @ Life Orb
Ability: Pressure
EVs: 252 SpA / 4 SpD / 252 Spe
Timid Nature
- Psystrike
- Aura Sphere
- Fire Blast
- Recover

Garchomp @ Life Orb
Ability: Rough Skin
EVs: 252 Atk / 4 SpD / 252 Spe
Jolly Nature
- Earthquake
- Dragon Claw
- Stone Edge
- Fire Fang

Togekiss @ Leftovers
Ability: Serene Grace
EVs: 252 HP / 4 SpA / 252 Spe
Timid Nature
- Dazzling Gleam
- Air Slash
- Thunder Wave
- Roost`;
const TEAM_MOVES = { Kyogre: ['Origin Pulse', 'Thunder', 'Ice Beam', 'Water Spout'] };

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1100, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
const shot = name => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
const step = msg => console.log(`· ${msg}`);

try {
  await page.goto(`${BASE}?seed=${SEED}`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('[data-region="shinobi"]');
  await shot('01-home');
  step('home loaded with regions');

  // Team import: an illegal team is refused with the upstream validator's message, a valid one is saved.
  await page.click('[data-nav="#/team"]');
  await page.waitForSelector('[data-testid="team-text"]');
  const setText = async text => page.$eval('[data-testid="team-text"]', (el, t) => { el.value = t; }, text);
  await setText('Pikachu @ Light Ball\nAbility: Static\nEVs: 252 Atk\n- Spore');
  await page.click('[data-testid="import"]');
  await page.waitForSelector('[data-testid="problems"]');
  const problems = await page.$eval('[data-testid="problems"]', el => el.textContent);
  assert.match(problems, /can't learn Spore/);
  await shot('02-team-invalid');
  await setText(TEAM);
  await page.click('[data-testid="import"]');
  await page.waitForSelector('[data-testid="saved"]');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('multiverse-gym-save-v1')));
  assert.deepEqual(saved.species, ['Kyogre', 'Mewtwo', 'Garchomp', 'Togekiss']);
  const slots = await page.$$eval('.slot [data-f="species"]', els => els.map(e => e.value));
  assert.deepEqual(slots, ['Kyogre', 'Mewtwo', 'Garchomp', 'Togekiss']);
  await shot('03-teambuilder');
  step('team imported and validated');

  await page.goto(`${BASE}?seed=${SEED}#/region/shinobi`);
  await page.waitForSelector('[data-gym="prankster"]');
  assert.equal(await page.$eval('[data-gym="avenger"]', b => b.disabled), true, 'second gym locked before first badge');
  await shot('04-region');
  await page.click('[data-gym="prankster"]');
  await page.waitForSelector('[data-lead]');
  await shot('05-team-preview');
  await page.click('[data-lead="Kyogre"]');
  step('challenged The Prankster of the Leaf');

  // Play: pick the strongest move by base power x type effectiveness against the foe the renderer shows.
  const samples = [];
  let checkedDisplay = false, result = null, midShot = false;
  const deadline = Date.now() + 6 * 60_000;
  while (!result && Date.now() < deadline) {
    samples.push(await page.evaluate(() => ({ turn: __battle.turn, log: document.querySelectorAll('.battle-log .battle-history').length })));
    result = await page.evaluate(() => document.querySelector('[data-testid="result"]')?.dataset.result || null);
    if (result) break;
    const ready = await page.$('[data-choice]:not([disabled])');
    if (!ready) { await new Promise(r => setTimeout(r, 250)); continue; }
    if (!checkedDisplay && await page.$('.mv')) {
      const shown = await page.evaluate(() => ({
        statbars: [...document.querySelectorAll('.battle .statbar strong')].map(e => e.textContent.trim()),
        moves: [...document.querySelectorAll('.mv')].map(b => b.dataset.move),
        foe: __battle.farSide.active[0]?.speciesForme,
      }));
      assert.ok(shown.statbars.some(s => s.startsWith('Kyogre')), `renderer shows Kyogre: ${shown.statbars}`);
      assert.ok(shown.statbars.some(s => s.startsWith(shown.foe)), `renderer shows the foe ${shown.foe}`);
      assert.deepEqual(shown.moves, TEAM_MOVES.Kyogre);
      checkedDisplay = true;
      step(`renderer shows ${shown.statbars.join(' vs ')}; moves ${shown.moves.join(', ')}`);
    }
    if (!midShot && samples.at(-1).turn >= 2) { await shot('06-battle'); midShot = true; }
    await page.evaluate(() => {
      const foe = __battle.farSide.active[0];
      const defTypes = foe ? Dex.species.get(foe.speciesForme).types : [];
      const eff = type => defTypes.reduce((m, d) => m * [1, 2, 0.5, 0][BattleTypeChart[toID(d)]?.damageTaken?.[type] ?? 0], 1);
      const btns = [...document.querySelectorAll('[data-choice]:not([disabled])')];
      const moves = btns.filter(b => b.dataset.move).map(b => ({ b, score: +b.dataset.bp * eff(b.dataset.type) }));
      const best = moves.sort((a, b) => b.score - a.score)[0];
      (best && best.score > 0 ? best.b : btns[0]).click();
    });
    await new Promise(r => setTimeout(r, 250));
  }
  await shot('07-result');
  assert.equal(result, 'win', `battle result: ${result}`);
  assert.ok(checkedDisplay, 'species and moves checked');

  // Sequential rendering: the renderer's turn counter climbs one step at a time while the log grows gradually.
  const turns = samples.map(s => s.turn);
  for (let i = 1; i < turns.length; i++) assert.ok(turns[i] - turns[i - 1] <= 1 && turns[i] >= turns[i - 1], `turn jumped ${turns[i - 1]} -> ${turns[i]}`);
  const logs = [...new Set(samples.map(s => s.log))];
  const maxJump = Math.max(...samples.slice(1).map((s, i) => s.log - samples[i].log));
  assert.ok(logs.length >= 8, `log grew in ${logs.length} distinct steps`);
  assert.ok(maxJump < samples.at(-1).log / 2, `largest log jump ${maxJump} of ${samples.at(-1).log}`);
  step(`won in ${turns.at(-1)} turns; ${logs.length} distinct log states, largest jump ${maxJump} lines`);

  // Badge persists across a reload and unlocks the next gym.
  await page.goto(`${BASE}#/`);
  await page.reload();
  await page.waitForSelector('[data-badge="prankster"]');
  assert.equal(await page.$eval('[data-badge="prankster"]', el => el.classList.contains('won')), true);
  assert.equal(await page.$eval('[data-testid="badge-count"]', el => el.textContent), '1');
  await shot('08-after-reload');
  await page.goto(`${BASE}#/region/shinobi`);
  await page.waitForSelector('[data-gym="avenger"]');
  assert.equal(await page.$eval('[data-gym="avenger"]', b => b.disabled), false, 'second gym unlocked by the badge');
  step('badge persisted after reload and unlocked the next gym');

  // Responsive: phone-sized viewport.
  await page.setViewport({ width: 390, height: 844, isMobile: true });
  await page.goto(`${BASE}#/`);
  await page.waitForSelector('[data-region="shinobi"]');
  await shot('09-mobile-home');
  await page.goto(`${BASE}?seed=${SEED}#/region/shinobi`);
  await page.waitForSelector('[data-gym="prankster"]');
  await page.click('[data-gym="prankster"]');
  await page.waitForSelector('[data-lead]');
  const fit = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth, right: document.querySelector('.battle').getBoundingClientRect().right }));
  assert.ok(fit.scroll <= fit.vw && fit.right <= fit.vw + 1, `battle field fits a phone screen: ${JSON.stringify(fit)}`);
  await shot('10-mobile-battle');
  step('mobile layout fits');

  assert.deepEqual(errors, [], 'no page errors');
  console.log(`e2e passed; screenshots in ${OUT}/`);
} catch (e) {
  await shot('failure').catch(() => {});
  console.error('e2e failed:', e.message, errors.length ? `\npage errors: ${errors.join('\n')}` : '');
  process.exitCode = 1;
} finally {
  await browser.close();
}
