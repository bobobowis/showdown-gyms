// Admin end-to-end in headless Chrome: starts `npm run admin` on a temp copy of content/ (the repo's files are never
// touched), edits a gym in /admin, checks an illegal team is refused with the upstream validator's message, saves a
// legal one, reloads the game from the same server and sees the change; then reorders, creates and removes a region
// and opens the starter team. Screenshots: artifacts/admin-*.png.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = process.env.SHOTS || 'artifacts';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
fs.mkdirSync(OUT, { recursive: true });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mgc-admin-e2e-'));
const contentDir = path.join(tmp, 'content');
fs.cpSync(`${ROOT}/content`, contentDir, { recursive: true });
const outFile = path.join(tmp, 'content.json');

const server = spawn(process.execPath, ['scripts/admin.mjs'], {
  cwd: ROOT, env: { ...process.env, PORT: '0', CONTENT_DIR: contentDir, OUT_FILE: outFile }, stdio: ['ignore', 'pipe', 'inherit'],
});
const BASE = await new Promise((resolve, reject) => {
  let buf = '';
  server.stdout.on('data', d => { buf += d; const m = /admin: (http:\/\/127\.0\.0\.1:\d+)\/admin/.exec(buf); if (m) resolve(`${m[1]}/`); });
  server.on('exit', code => reject(new Error(`admin server exited ${code}`)));
  setTimeout(() => reject(new Error('admin server did not start')), 60000);
});

const GOOD_TEAM = `Lucario @ Life Orb
Ability: Inner Focus
EVs: 252 Atk / 4 SpD / 252 Spe
Jolly Nature
- Close Combat
- Meteor Mash
- Extreme Speed
- Swords Dance
`;
const BAD_TEAM = 'Pikachu @ Light Ball\nAbility: Static\nEVs: 252 Atk\n- Spore';

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1240, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
page.on('dialog', d => d.accept());
const shot = name => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
const step = msg => console.log(`· ${msg}`);
const gym = id => `[data-testid="gym-${id}"]`;
const setValue = (sel, v) => page.$eval(sel, (el, val) => { el.value = val; }, v);
const status = () => page.$eval('[data-testid="status"]', el => el.textContent);
const file = rel => fs.readFileSync(path.join(contentDir, rel), 'utf8');
const pause = ms => new Promise(r => setTimeout(r, ms));
// Drives the embedded upstream teambuilder of one gym (or the starter team) by search and click.
async function openTeambuilder(scope, gymId) {
  if (gymId) await page.click(gymId.startsWith("[") ? gymId : `[data-testid="open-editor-${gymId}"]`);
  const frame = await (await page.waitForSelector(`${scope} iframe.team-editor-frame`)).contentFrame();
  await frame.waitForSelector('html[data-ready]');
  const buttons = async text => {
    const out = [];
    for (const el of await frame.$$('button')) if ((await el.evaluate(e => e.innerText.trim())) === text) out.push(el);
    return out;
  };
  const type = async (focus, text) => {
    await frame.click(`input[data-focus="${focus}"]`);
    await page.keyboard.type(text);
    await pause(200);
  };
  return {
    frame, buttons, type,
    async addPokemon(species) {
      await (await buttons('Add Pokémon'))[0].click();
      await pause(300);
      await page.keyboard.type(species);
      await (await frame.waitForSelector(`a[data-entry="pokemon|${species}"]`)).click();
    },
    async fillSet(n, { ability, item, moves }) {
      for (const [field, text] of [['ability', ability], ['item', item], ...moves.map((m, i) => [`move-${i}`, m])]) {
        await type(`set-${n}-${field}`, text);
        await page.keyboard.press('Enter');
        await pause(200);
      }
      await frame.click('button[name="setStatFormGuesses"]'); // the editor's suggested EV spread
    },
  };
}

try {
  await page.goto(`${BASE}admin`);
  await page.waitForSelector('[data-testid="region-item-shinobi"]');
  await page.click('[data-testid="region-item-shinobi"] [data-open]');
  await page.waitForSelector(gym('prankster'));
  await page.screenshot({ path: `${OUT}/admin-01-region.png` });
  step('admin lists regions and opens one');

  // Illegal team: Validate shows the upstream message, Save refuses and writes nothing.
  const regionBefore = file('regions/shinobi.json'), teamBefore = file('teams/shinobi/prankster.txt');
  await setValue(`${gym('prankster')} [name="leader"]`, 'Zed');
  await setValue(`${gym('prankster')} [name="title"]`, 'The Test Leader');
  await setValue(`${gym('prankster')} [name="intro"]`, 'Edited in the admin.');
  await setValue(`${gym('prankster')} [name="teamText"]`, BAD_TEAM);
  await page.click('[data-testid="validate-prankster"]');
  await page.waitForSelector('[data-testid="team-problems-prankster"]');
  assert.match(await page.$eval('[data-testid="team-problems-prankster"]', el => el.textContent), /can't learn Spore/);
  await page.click('[data-testid="save"]');
  await page.waitForSelector('.status.bad');
  assert.match(await page.$eval('[data-testid="team-problems-prankster"]', el => el.textContent), /can't learn Spore/);
  assert.equal(file('regions/shinobi.json'), regionBefore);
  assert.equal(file('teams/shinobi/prankster.txt'), teamBefore);
  assert.equal(await page.$eval(`${gym('prankster')} [name="leader"]`, el => el.value), 'Zed', 'edits survive a refused save');
  await page.$eval('[data-testid="team-problems-prankster"]', el => el.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: `${OUT}/admin-02-team-invalid.png` });
  step('illegal team refused with the upstream validator message; nothing written');

  // Legal team: saved to the region JSON and the team file.
  await setValue(`${gym('prankster')} [name="teamText"]`, GOOD_TEAM);
  await page.click('[data-testid="validate-prankster"]');
  await page.waitForSelector('[data-testid="team-ok-prankster"]');
  await page.click('[data-testid="save"]');
  await page.waitForSelector('.status.ok');
  assert.match(await status(), /regions\/shinobi\.json.*teams\/shinobi\/prankster\.txt/);
  assert.equal(JSON.parse(file('regions/shinobi.json')).gyms[0].leader, 'Zed');
  assert.equal(file('teams/shinobi/prankster.txt'), GOOD_TEAM);
  await page.$eval('[data-testid="status"]', el => el.scrollIntoView({ block: 'end' }));
  await page.screenshot({ path: `${OUT}/admin-03-saved.png` });
  step('legal team saved to content files');

  // Upstream teambuilder in the admin: open it on a leader team that has a Level line, replace the last Pokémon by
  // search and click, save; the team file gets the new set and keeps the Level line.
  await page.click('[data-testid="region-item-shinobi"] [data-open]');
  await page.waitForSelector(gym('copyninja'));
  const ninjaText = file('teams/shinobi/copyninja.txt').replace('Ditto @ Choice Scarf\n', 'Ditto @ Choice Scarf\nLevel: 45\n');
  await setValue(`${gym('copyninja')} [name="teamText"]`, ninjaText);
  const tb = await openTeambuilder(gym('copyninja'), 'copyninja');
  await tb.frame.waitForSelector('input[name="pokemon"]');
  const slotCount = await tb.frame.$$eval('input[name="pokemon"]', els => els.length);
  await (await tb.buttons('Delete')).at(-1).click();
  await tb.frame.waitForFunction(n => document.querySelectorAll('input[name="pokemon"]').length === n - 1, {}, slotCount);
  await tb.addPokemon('Clefable');
  await tb.fillSet(slotCount - 1, { ability: 'Magic Guard', item: 'Leftovers', moves: ['Moonblast', 'Soft-Boiled', 'Calm Mind', 'Flamethrower'] });
  await page.waitForFunction(sel => /Clefable[\s\S]*EVs:[\s\S]*Flamethrower/.test(document.querySelector(sel).value), {}, `${gym('copyninja')} [name="teamText"]`);
  await page.$eval(`${gym('copyninja')} iframe`, el => el.scrollIntoView({ block: 'start' }));
  await shot('admin-04-teambuilder');

  // Opening another gym's teambuilder detaches the first gym's text box: typing there must not reach the new editor.
  const pranksterText = await page.$eval(`${gym('prankster')} [name="teamText"]`, el => el.value);
  const tb2 = await openTeambuilder(gym('prankster'), 'prankster');
  await page.$eval(`${gym('copyninja')} [name="teamText"]`, el => { el.value += '\n'; el.dispatchEvent(new Event('input')); });
  await pause(500);
  assert.deepEqual(await tb2.frame.$$eval('input[name="pokemon"]', els => els.map(e => e.value).filter(Boolean)),
    pranksterText.split(/\n\s*\n/).filter(b => b.trim()).map(b => b.split(/[@\n]/)[0].trim()), 'second gym editor keeps its own team');
  assert.equal(await page.$eval(`${gym('prankster')} [name="teamText"]`, el => el.value), pranksterText, 'second gym text untouched');

  await page.click('[data-testid="save"]');
  await page.waitForSelector('.status.ok');
  const ninjaSaved = file('teams/shinobi/copyninja.txt');
  assert.match(ninjaSaved, /^Clefable @ Leftovers$/m);
  assert.match(ninjaSaved, /- Soft-Boiled/);
  assert.match(ninjaSaved, /^Ditto @ Choice Scarf\n(?:(?!\n\n)[\s\S])*^Level: 45$/m, "Level line kept through the editor");
  assert.match(ninjaSaved, /^- Transform\n\n/m, "no empty move lines");
  step('leader team built in the upstream teambuilder; Level line kept; second gym editor not cross-wired; saved');

  // The game served by the same server shows the change after a reload.
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE}#/region/shinobi`);
  await page.waitForSelector('[data-gym-card="prankster"]');
  const card = await page.$eval('[data-gym-card="prankster"]', el => el.textContent);
  assert.match(card, /Zed, The Test Leader/);
  assert.match(card, /Edited in the admin\./);
  assert.match(card, /Lucario/);
  await shot('admin-05-game-shows-edit');
  step('game shows the edited gym after reload');

  // Reorder regions: move the first one down; the game home follows.
  await page.goto(`${BASE}admin/`);
  await page.waitForSelector('[data-testid^="region-item-"]');
  const order = () => page.$$eval('[data-testid^="region-item-"]', els => els.map(e => e.dataset.testid.slice('region-item-'.length)));
  const before = await order();
  await page.click(`[data-testid="region-item-${before[0]}"] [data-open]`);
  await page.waitForSelector('[data-gym-index="0"] [name="leader"]');
  await setValue('[data-gym-index="0"] [name="leader"]', 'Unsaved Name');
  await page.click(`[data-testid="region-down-${before[0]}"]`);
  await page.waitForFunction(first => !document.querySelector('[data-testid^="region-item-"]').dataset.testid.endsWith(first), {}, before[0]);
  const after = await order();
  assert.deepEqual(after, [before[1], before[0], ...before.slice(2)]);
  assert.equal(await page.$eval('[data-gym-index="0"] [name="leader"]', el => el.value), 'Unsaved Name', 'reorder keeps unsaved edits');
  await page.goto(BASE);
  await page.waitForSelector('[data-region-card]');
  assert.deepEqual(await page.$$eval('[data-region-card]', els => els.map(e => e.dataset.regionCard)), after);
  step('region reorder reaches the game');

  // Create a region with one gym, then remove it.
  await page.goto(`${BASE}admin/`);
  await page.waitForSelector('[data-testid="new-region"]');
  await page.click('[data-testid="new-region"]');
  await page.waitForSelector('[data-testid="region-id"]:not([readonly])');
  await setValue('[data-testid="region-id"]', 'galaxy');
  await setValue('[data-testid="region-name"]', 'Galaxy League');
  await setValue('[name="inspiredBy"]', 'Space opera');
  await setValue('[name="blurb"]', 'Trainers among the stars.');
  await setValue('[data-testid="region-badges"]', '3');
  await setValue('[data-gym-index="0"] [name="id"]', 'pilot');
  for (const [k, v] of [['leader', 'Nova'], ['title', 'The Pilot'], ['badge', 'Comet Badge'], ['level', '50'], ['intro', 'Ready for launch.'], ['win', 'Smooth flying.'], ['lose', 'Grounded.']]) {
    await setValue(`[data-gym-index="0"] [name="${k}"]`, v);
  }
  // A new gym starts with no team: build it from blank. National Dex: a species and a mega stone that are not in
  // Gen 9 proper both show up in the editor's search.
  const blank = await openTeambuilder('[data-gym-index="0"]', '[data-gym-index="0"] [data-open-editor]');
  await blank.addPokemon('Butterfree');
  await blank.type('set-0-item', 'Gardevoirite');
  await blank.frame.waitForSelector('a[data-entry="item|Gardevoirite"]');
  await blank.frame.$eval('input[data-focus="set-0-item"]', el => { el.value = ''; });
  await blank.fillSet(0, { ability: 'Compound Eyes', item: 'Heavy-Duty Boots', moves: ['Sleep Powder', 'Quiver Dance', 'Bug Buzz', 'Hurricane'] });
  await page.waitForFunction(() => /Butterfree[\s\S]*EVs:[\s\S]*Hurricane/.test(document.querySelector('[data-gym-index="0"] [name="teamText"]').value));
  await page.$eval('[data-gym-index="0"] [name="boss"]', el => { el.checked = true; });
  await shot('admin-06-new-region');
  await page.click('[data-testid="save"]');
  await page.waitForSelector('[data-testid="region-item-galaxy"]');
  assert.match(await status(), /Region created/);
  assert.equal(JSON.parse(file('regions/galaxy.json')).gyms[0].boss, true);
  assert.match(file('teams/galaxy/pilot.txt'), /^Butterfree @ Heavy-Duty Boots\nAbility: Compound Eyes\n[\s\S]*- Hurricane$/m);
  await page.click('[data-testid="remove-region"]');
  await page.waitForFunction(() => !document.querySelector('[data-testid="region-item-galaxy"]'));
  assert.equal(fs.existsSync(path.join(contentDir, 'regions/galaxy.json')), false);
  assert.equal(fs.existsSync(path.join(contentDir, 'teams/galaxy')), false);
  step('region created with a team built from blank in the teambuilder (NatDex species and mega stone searchable), then removed');

  // Starter team editor: illegal refused, legal saved.
  await page.click('[data-testid="edit-starter"]');
  await page.waitForSelector('[data-testid="starter-text"]');
  const starter = await page.$eval('[data-testid="starter-text"]', el => el.value);
  await setValue('[data-testid="starter-text"]', BAD_TEAM);
  await page.click('[data-testid="save"]');
  await page.waitForSelector('[data-testid="problems"]');
  assert.match(await page.$eval('[data-testid="problems"]', el => el.textContent), /can't learn Spore/);
  await setValue('[data-testid="starter-text"]', starter.replace('Garchomp @ Life Orb', 'Garchomp @ Choice Scarf'));
  await page.click('[data-testid="save"]');
  await page.waitForSelector('.status.ok');
  assert.match(file('starter-team.txt'), /Garchomp @ Choice Scarf/);
  await shot('admin-07-starter');
  step('starter team edited');

  assert.deepEqual(errors, [], 'no page errors');
  console.log(`admin e2e ok (${BASE})`);
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
