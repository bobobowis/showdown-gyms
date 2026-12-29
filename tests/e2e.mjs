// End-to-end in headless Chrome against a running server (npm run serve):
// import a Showdown team, challenge a gym with a fixed battle seed, check the upstream renderer shows the species
// and moves and plays events in sequence, win, reload, and check the badge persisted. Screenshots: artifacts/.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { fixtureCopy, startAdmin } from './fixtures.mjs';

const puppeteer = createRequire(import.meta.url)('puppeteer-core');
// Serves the built game (public/) with the fixture content; URL overrides with an already running server.
const fx = process.env.URL ? null : fixtureCopy('mgc-e2e-');
const started = fx && await startAdmin(fx);
const BASE = process.env.URL || started.base;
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

// No per-call CDP timeout (protocolTimeout 0): puppeteer counts it on a clock that keeps running while the Mac sleeps, so
// a call in flight at sleep time failed on wake. A hung page is caught by the watchdog below instead, which counts only
// time awake: a 5 s tick that took over 30 s is time asleep.
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 0, args: ['--autoplay-policy=no-user-gesture-required'] });
const AWAKE_LIMIT_MS = 25 * 60_000;
let awake = 0, lastBeat = Date.now();
setInterval(() => {
  const now = Date.now(), beat = now - lastBeat;
  lastBeat = now;
  if (beat <= 30_000) awake += beat;
  if (awake < AWAKE_LIMIT_MS) return;
  console.error(`e2e failed: still running after ${AWAKE_LIMIT_MS / 60_000} min awake (hung page or CDP call)`);
  started?.server.kill();
  if (fx) fs.rmSync(fx.tmp, { recursive: true, force: true });
  process.exit(1);
}, 5000).unref();
const page = await browser.newPage();
// Same for puppeteer's waits (page and iframes go through the frame's methods): a wait whose timeout went off far later
// than its timeout slept through it, so it runs again; a real timeout throws as usual.
const frameProto = Object.getPrototypeOf(page.mainFrame());
for (const name of ['waitForSelector', 'waitForFunction']) {
  const wait = frameProto[name];
  frameProto[name] = async function (...args) {
    const timeout = args.find((a, i) => i > 0 && a && typeof a === 'object' && 'timeout' in a)?.timeout ?? 30_000;
    for (;;) {
      const t0 = Date.now();
      try { return await wait.apply(this, args); } catch (e) {
        if (e.name !== 'TimeoutError' || Date.now() - t0 < timeout + 30_000) throw e;
      }
    }
  };
}
await page.setViewport({ width: 1100, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const external = [];
page.on('request', r => { const host = new URL(r.url()).hostname; if (!['127.0.0.1', 'localhost'].includes(host) && !r.url().startsWith('data:')) external.push(r.url()); });
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
const shot = name => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
const step = msg => console.log(`· ${msg}`);

try {
  await page.goto(`${BASE}?seed=${SEED}`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('[data-region="shinobi"]');
  await shot('01-home');
  const notice = await page.$eval('a[href="NOTICE.txt"]', a => fetch(a.href).then(r => r.ok ? r.text() : `HTTP ${r.status}`));
  assert.match(notice, /AGPL/, 'footer licence notice is served');
  step('home loaded with regions; licence notice served');

  // Team import: an illegal team is refused with the upstream validator's message, a valid one is saved.
  await page.click('[data-nav="#/team"]');
  const frame = await (await page.waitForSelector('iframe.team-editor-frame')).contentFrame();
  await frame.waitForSelector('html[data-ready]');
  await page.waitForFunction(() => document.querySelector('[data-testid="team-status"]')?.textContent.includes('Saved'));
  await page.$eval('#text-panel', el => { el.open = true; });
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
  const editorSpecies = () => frame.$$eval('input[name="pokemon"]', els => els.map(e => e.value));
  await frame.waitForFunction(() => document.querySelectorAll('input[name="pokemon"]').length === 4);
  assert.deepEqual(await editorSpecies(), ['Kyogre', 'Mewtwo', 'Garchomp', 'Togekiss'], 'imported text reaches the upstream editor');
  step('team imported as text, validated, shown in the upstream teambuilder');

  // Upstream teambuilder: replace slot 4 (Togekiss) by search and click, then save the validated team.
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const buttons = async text => {
    const out = [];
    for (const el of await frame.$$('button')) if ((await el.evaluate(e => e.innerText.trim())) === text) out.push(el);
    return out;
  };
  await (await buttons('Delete')).at(-1).click();
  await frame.waitForFunction(() => document.querySelectorAll('input[name="pokemon"]').length === 3);
  await (await buttons('Add Pokémon'))[0].click();
  await pause(300);
  await page.keyboard.type('Clefable');
  await (await frame.waitForSelector('a[data-entry="pokemon|Clefable"]')).click();
  const pick = async (field, text) => {
    await frame.click(`input[data-focus="set-3-${field}"]`);
    await page.keyboard.type(text);
    await pause(200);
    await page.keyboard.press('Enter');
    await pause(200);
  };
  await pick('ability', 'Magic Guard');
  await pick('item', 'Leftovers');
  for (const [i, m] of ['Moonblast', 'Soft-Boiled', 'Calm Mind', 'Flamethrower'].entries()) await pick(`move-${i}`, m);
  await frame.click('button[name="setStatFormGuesses"]'); // the editor's suggested EV spread
  await page.waitForFunction(() => document.querySelector('[data-testid="team-status"]')?.textContent.includes('Legal, not saved yet'));
  await page.click('[data-testid="save-team"]');
  await page.waitForSelector('[data-testid="saved"]');
  const edited = await page.evaluate(() => JSON.parse(localStorage.getItem('multiverse-gym-save-v1')));
  assert.deepEqual(edited.species, ['Kyogre', 'Mewtwo', 'Garchomp', 'Clefable']);
  assert.match(edited.team, /^Clefable @ Leftovers/m);
  assert.match(edited.team, /Ability: Magic Guard/);
  assert.match(edited.team, /- Soft-Boiled/);
  assert.match(edited.team, /EVs: /);
  await shot('03-teambuilder');
  step('upstream teambuilder: slot 4 changed to Clefable by search and click, validated and saved');

  await page.goto(`${BASE}?seed=${SEED}#/region/shinobi`);
  await page.waitForSelector('[data-gym="prankster"]');
  assert.equal(await page.$eval('[data-gym="avenger"]', b => b.disabled), true, 'second gym locked before first badge');
  await shot('04-region');
  await page.click('[data-gym="prankster"]');
  await (await page.waitForSelector('[data-testid="start-battle"]')).click(); // pre-battle screen
  await page.waitForSelector('[data-lead]');
  await shot('05-team-preview');
  await page.click('[data-lead="Kyogre"]');
  step('challenged The Prankster of the Leaf');

  // Play: pick the strongest move by base power x type effectiveness against the foe the renderer shows.
  const samples = [];
  let checkedDisplay = false, result = null, midShot = false;
  // Fail on a battle that stops progressing (90 s without a new step, turn or log line) or never ends (15 min in all),
  // counting only time the test was running. Every clock Node has keeps counting while the Mac sleeps (performance.now()
  // included), so a sleep shows up as one tick far longer than a normal tick (a sample plus at most one move, a few
  // seconds): a tick over SUSPEND_MS is time asleep, not time spent on the battle, and is left out of both budgets.
  const STALL_MS = 90_000, BATTLE_MS = 15 * 60_000, SUSPEND_MS = 30_000;
  let lastTick = Date.now(), ran = 0, sinceProgress = 0, suspended = 0, lastKey = '', stopped = null;
  while (!result) {
    samples.push(await page.evaluate(() => ({ turn: __battle.turn, log: document.querySelectorAll('.battle-log .battle-history').length, step: __battle.currentStep })));
    const now = Date.now(), tick = now - lastTick;
    lastTick = now;
    if (tick > SUSPEND_MS) suspended += tick; else { ran += tick; sinceProgress += tick; }
    const s = samples.at(-1);
    if (samples.length === 1) assert.equal(typeof s.step, 'number', 'renderer exposes battle.currentStep');
    const key = `${s.step}/${s.turn}/${s.log}`;
    if (key !== lastKey) { lastKey = key; sinceProgress = 0; }
    if (sinceProgress >= STALL_MS) { stopped = `no progress for ${STALL_MS / 1000}s at step ${s.step}`; break; }
    if (ran >= BATTLE_MS) { stopped = `battle still running after ${BATTLE_MS / 60_000} min`; break; }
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
      assert.equal(await page.$$eval('.mv .energy', els => els.length), 4, 'every move shows its type energy orb');
      // Upstream move tooltip on our buttons, as in Showdown: hover Thunder.
      await page.hover('.mv[data-move="Thunder"]');
      await page.waitForFunction(() => /Thunder[\s\S]*Base power[\s\S]*Accuracy/i.test(document.querySelector('#tooltipwrapper')?.textContent || ''), { timeout: 5000 });
      await shot('06b-move-tooltip');
      await page.mouse.move(0, 0);
      // Switch tooltip: parsed like upstream (species, level, HP), never "undefined"/"NaN".
      await page.hover('.sw[data-tooltip^="switchpokemon"]');
      // The tera type icon is missing with provider "none" and is swapped for its alt text when its load fails: wait for that.
      await page.waitForFunction(() => /HP:/.test(document.querySelector('#tooltipwrapper')?.textContent || ''), { timeout: 5000 });
      await page.waitForFunction(() => /Tera Psychic/.test(document.querySelector('#tooltipwrapper')?.textContent || ''), { timeout: 5000 }).catch(() => {});
      const swTip = await page.$eval('#tooltipwrapper', el => el.textContent);
      assert.doesNotMatch(swTip, /undefined|NaN/, `switch tooltip is filled in: ${swTip}`);
      assert.match(swTip, /Mewtwo[\s\S]*Level 40[\s\S]*Tera Psychic[\s\S]*HP: 100(\.0)?% \(\d+\/\d+\)/, `switch tooltip shows species, level and HP: ${swTip}`);
      await page.mouse.move(0, 0);
      const fits = await page.$$eval('.mv', bs => bs.every(b => b.scrollWidth <= b.clientWidth + 1));
      assert.ok(fits, 'move button contents fit (no clipped base power)');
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
  assert.equal(result, 'win', `battle result: ${result}${stopped ? ` (${stopped})` : ''}`);
  if (suspended) step(`battle went on after ${Math.round(suspended / 1000)}s of suspension (sleep), not counted against its deadlines`);
  assert.match(await page.$eval('[data-testid="result-badge"]', el => el.src), /^data:image\/svg\+xml/, 'won badge shown (generated)');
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

  // Asset provider "local": sprites and audio are requested from public/assets/ over http (404s are fine here).
  const assetReqs = [];
  const onReq = r => { if (r.url().includes('/assets/')) assetReqs.push(new URL(r.url()).pathname); };
  page.on('request', onReq);
  await page.goto(`${BASE}?assets=local&seed=${SEED}#/region/shinobi`);
  await page.waitForSelector('[data-gym="prankster"]');
  await page.click('[data-gym="prankster"]');
  await (await page.waitForSelector('[data-testid="start-battle"]')).click(); // pre-battle screen
  await page.waitForSelector('[data-lead]');
  await page.click('[data-lead="Kyogre"]');
  await page.waitForSelector('.mv:not([disabled])', { timeout: 60000 });
  await page.click('.mv:not([disabled])');
  await page.waitForFunction(() => __battle.turn >= 2, { timeout: 60000 });
  page.off('request', onReq);
  assert.ok(assetReqs.some(u => u.startsWith('/assets/sprites/')), `sprite requests: ${assetReqs.slice(0, 5)}`);
  assert.ok(assetReqs.some(u => u.startsWith('/assets/audio/')), `audio requests: ${assetReqs.filter(u => u.includes('audio'))}`);
  step(`local provider requested ${assetReqs.length} assets, e.g. ${assetReqs.find(u => u.includes('sprites'))}, ${assetReqs.find(u => u.includes('audio'))}`);

  // Responsive: phone-sized viewport.
  await page.setViewport({ width: 390, height: 844, isMobile: true });
  await page.goto(`${BASE}#/`);
  await page.waitForSelector('[data-region="shinobi"]');
  await shot('09-mobile-home');
  await page.goto(`${BASE}?seed=${SEED}#/region/shinobi`);
  await page.waitForSelector('[data-gym="prankster"]');
  await page.click('[data-gym="prankster"]');
  await (await page.waitForSelector('[data-testid="start-battle"]')).click(); // pre-battle screen
  await page.waitForSelector('[data-lead]');
  const fit = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth, right: document.querySelector('.battle').getBoundingClientRect().right }));
  assert.ok(fit.scroll <= fit.vw && fit.right <= fit.vw + 1, `battle field fits a phone screen: ${JSON.stringify(fit)}`);
  await shot('10-mobile-battle');
  await page.goto(`${BASE}#/team`);
  const mframe = await (await page.waitForSelector('iframe.team-editor-frame')).contentFrame();
  await mframe.waitForSelector('html[data-ready]');
  const tfit = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth, frame: document.querySelector('iframe.team-editor-frame').getBoundingClientRect().width }));
  assert.ok(tfit.scroll <= tfit.vw && tfit.frame >= tfit.vw - 1, `teambuilder spans the phone width, which its narrow layout needs: ${JSON.stringify(tfit)}`);
  await shot('11-mobile-teambuilder');
  step('mobile layout fits (battle and teambuilder)');

  assert.deepEqual(errors, [], 'no page errors');
  assert.deepEqual(external, [], 'no requests to outside hosts (providers none and local)');
  console.log(`e2e passed; screenshots in ${OUT}/`);
} catch (e) {
  await shot('failure').catch(() => {});
  // Renderer state, for a battle that stopped mid-log: where its step queue stands and what it waits on.
  const renderer = await page.evaluate(() => {
    const b = window.__battle;
    if (!b?.scene) return null;
    const s = b.scene;
    return {
      turn: b.turn, atQueueEnd: b.atQueueEnd, paused: b.paused, ended: b.ended, seeking: b.seeking,
      currentStep: b.currentStep, queueLength: b.stepQueue.length, prev: b.stepQueue.slice(Math.max(0, b.currentStep - 3), b.currentStep),
      next: b.stepQueue.slice(b.currentStep, b.currentStep + 3), interruptionCount: s.interruptionCount, animating: s.animating,
      waitingOn: s.activeAnimations.toArray().map(el => `${el.tagName}.${el.className} queue=${$(el).queue().length} inDocument=${document.contains(el)}`),
      controls: document.getElementById('controls')?.innerText.slice(0, 100),
    };
  }).catch(() => null);
  console.error('e2e failed:', e.message, errors.length ? `\npage errors: ${errors.join('\n')}` : '',
    renderer ? `\nrenderer: ${JSON.stringify(renderer)}` : '');
  process.exitCode = 1;
} finally {
  await browser.close();
  started?.server.kill();
  if (fx) fs.rmSync(fx.tmp, { recursive: true, force: true });
}
