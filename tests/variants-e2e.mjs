// Monster sprite variants end-to-end in headless Chrome: starts `npm run admin` on a temp copy of content/ (the repo's
// files are never touched), uploads a custom sprite and adds a recolour in the admin's Sprite variants page, gives a
// leader's sets a recolour, Shiny and the custom sprite in the strip under the embedded teambuilder, saves, then plays
// that gym: the renderer's leader sprites carry the recolour filter, the shiny one is requested from the provider's
// -shiny folder, the custom one is the uploaded file. The player's variants are set in the game's teambuilder, kept in
// the saved Showdown text, and drawn on the player's (back) sprite.
// Asset provider "local", answered by request interception with drawn fixtures (tests/media-fixtures.mjs): no game art.
// Screenshots: artifacts/variants-*.png.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { monsterPng } from './media-fixtures.mjs';
import { readVariants } from '../src/variants.js';

const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = process.env.SHOTS || 'artifacts';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SEED = process.env.SEED || '1,2,3,4';
fs.mkdirSync(OUT, { recursive: true });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mgc-variants-e2e-'));
const contentDir = path.join(tmp, 'content');
fs.cpSync(`${ROOT}/content`, contentDir, { recursive: true });
fs.rmSync(path.join(contentDir, 'sprites'), { recursive: true, force: true });
const outFile = path.join(tmp, 'content.json');
const fixtures = path.join(tmp, 'fixtures');
fs.mkdirSync(fixtures);
const CUSTOM = path.join(fixtures, 'infernape.png');
fs.writeFileSync(CUSTOM, monsterPng([230, 120, 40], 120));
const PLAYER_CUSTOM = path.join(fixtures, 'garchomp-back.png');
fs.writeFileSync(PLAYER_CUSTOM, monsterPng([60, 200, 120], 100));
// Provider sprites (local): normal ones blue, shiny ones gold.
const NORMAL = monsterPng([70, 150, 230]);
const SHINY = monsterPng([235, 195, 40]);
const MON_SPRITE = /\/assets\/sprites\/[a-z0-9]*(ani|gen\d|dex|home-centered)[a-z0-9-]*\/[^/]+\.(png|gif)$/;

const server = spawn(process.execPath, ['scripts/admin.mjs'], {
  cwd: ROOT, env: { ...process.env, PORT: '0', CONTENT_DIR: contentDir, OUT_FILE: outFile }, stdio: ['ignore', 'pipe', 'inherit'],
});
const BASE = await new Promise((resolve, reject) => {
  let buf = '';
  server.stdout.on('data', d => { buf += d; const m = /admin: (http:\/\/127\.0\.0\.1:\d+)\/admin/.exec(buf); if (m) resolve(`${m[1]}/`); });
  server.on('exit', code => reject(new Error(`admin server exited ${code}`)));
  setTimeout(() => reject(new Error('admin server did not start')), 60000);
});

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1240, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
page.on('dialog', d => d.accept());
const requests = [];
await page.setRequestInterception(true);
page.on('request', r => {
  const u = r.url();
  requests.push(u);
  if (u.startsWith(BASE) && MON_SPRITE.test(new URL(u).pathname)) {
    return r.respond({ status: 200, contentType: 'image/png', body: /-shiny\//.test(u) ? SHINY : NORMAL });
  }
  r.continue();
});
const external = () => requests.filter(u => !/^(data:|http:\/\/127\.0\.0\.1:)/.test(u));
const shot = (name, full = true) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });
const step = msg => console.log(`· ${msg}`);
const file = rel => fs.readFileSync(path.join(contentDir, rel), 'utf8');
const saveData = () => page.evaluate(() => JSON.parse(localStorage.getItem('multiverse-gym-save-v1')));
const strip = scope => `${scope} [data-testid="variant-strip"]`;
const pick = (scope, id) => `${strip(scope)} [data-variant-set="${id}"]`;
const FILTER = /hue-rotate\(-60deg\) saturate\(0\.6\) brightness\(0\.7\)/;

// Battle sprites of one side (renderer <img> elements), by species in the URL.
const battleSprites = () => page.evaluate(() => [...document.querySelectorAll('.battle img')]
  .filter(i => /\/sprites\/|\/custom\/sprites\//.test(i.src))
  .map(i => ({ src: i.getAttribute('src'), filter: getComputedStyle(i).filter, loaded: i.complete && i.naturalWidth > 0 })));

try {
  // ---------- admin: Sprite variants page ----------
  await page.goto(`${BASE}admin/?assets=local`);
  await (await page.waitForSelector('[data-testid="edit-variants"]')).click();
  await page.waitForSelector('#variants-form');
  assert.equal(await page.$eval('[data-testid="recolour-name-0"]', el => el.value), 'Shadow');
  await page.click('[data-testid="add-recolour"]');
  const last = await page.$$eval('[data-recolour]', els => els.length - 1);
  await page.type(`[data-testid="recolour-name-${last}"]`, 'Glow');
  for (const [k, v] of [['hue', '40'], ['saturation', '140'], ['brightness', '125']]) {
    await page.$eval(`[data-testid="recolour-${k}-${last}"]`, (el, val) => { el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  }
  assert.match(await page.$eval(`[data-testid="recolour-preview-${last}"]`, el => el.style.filter), /hue-rotate\(40deg\)/);
  await page.click('[data-testid="save"]');
  await page.waitForSelector('.status.ok');
  assert.deepEqual(JSON.parse(file('variants.json')).glow, { name: 'Glow', hue: 40, saturation: 140, brightness: 125 });
  await page.type('[data-testid="sprite-species"]', 'Infernape');
  await (await page.$('[data-testid="upload-sprite"]')).uploadFile(CUSTOM);
  await page.waitForSelector('[data-testid="upload-ok"]');
  await page.waitForSelector('[data-testid="sprite-infernape"] img');
  assert.ok(fs.existsSync(path.join(contentDir, 'sprites/infernape.png')));
  await page.$eval('[data-testid="sprite-species"]', el => { el.value = ''; });
  await page.type('[data-testid="sprite-species"]', 'garchomp');
  await page.click('[data-testid="sprite-back"]');
  await (await page.$('[data-testid="upload-sprite"]')).uploadFile(PLAYER_CUSTOM);
  await page.waitForFunction(() => /garchomp-back\.png/.test(document.querySelector('[data-testid="sprite-out"]')?.textContent));
  // A back sprite needs its front: refused until there is one (nothing written).
  assert.match(await page.$eval('[data-testid="sprite-out"]', el => el.textContent), /✖.*back sprite without sprites\/garchomp/);
  assert.equal(fs.existsSync(path.join(contentDir, 'sprites/garchomp-back.png')), false);
  await page.click('[data-testid="sprite-back"]');
  await (await page.$('[data-testid="upload-sprite"]')).uploadFile(CUSTOM);
  await page.waitForSelector('[data-testid="sprite-garchomp"] img');
  await page.type('[data-testid="sprite-species"]', 'garchomp');
  await page.click('[data-testid="sprite-back"]');
  await (await page.$('[data-testid="upload-sprite"]')).uploadFile(PLAYER_CUSTOM);
  await page.waitForSelector('[data-testid="sprite-garchomp"] img + img');
  assert.ok(fs.existsSync(path.join(contentDir, 'sprites/garchomp-back.png')));
  await shot('variants-01-admin-variants');
  step('admin: recolour Glow added (variants.json), custom sprites for Infernape and Garchomp uploaded; back without front refused');

  // ---------- admin: a leader's sets get a recolour, Shiny and the custom sprite ----------
  await page.click('[data-testid="region-item-shinobi"] [data-open]');
  await page.waitForSelector('[data-testid="gym-prankster"]');
  await page.click('[data-testid="open-editor-prankster"]');
  const scope = '[data-testid="gym-prankster"]';
  await page.waitForSelector(pick(scope, 'greninja'));
  const frame = await (await page.waitForSelector(`${scope} iframe.team-editor-frame`)).contentFrame();
  await frame.waitForSelector('html[data-ready]');
  await page.select(`${pick(scope, 'greninja')} [data-variant]`, 'Shadow');
  await page.click(`${pick(scope, 'greninja')} [data-shiny]`);
  await page.select(`${pick(scope, 'infernape')} [data-variant]`, 'Custom');
  const text = await page.$eval(`${scope} [name="teamText"]`, el => el.value);
  assert.deepEqual(readVariants(text).map(v => [v.id, v.shiny, v.variant]),
    [['greninja', true, 'Shadow'], ['ninetales', false, null], ['infernape', false, 'Custom']]);
  // The teambuilder preview: the upstream editor's own sprites, Greninja's shiny one (provider's shiny folder) drawn in a
  // filtered layer, Infernape the custom file.
  await frame.waitForFunction(() => {
    const all = [...document.querySelectorAll('[style*="background-image"]')].map(e => e.getAttribute('style')).join('\n');
    return /--mgc-bg:url\([^)]*-shiny\/greninja/.test(all) && /custom\/sprites\/infernape/.test(all);
  }, { timeout: 20000 }).catch(() => {});
  const tb = await frame.evaluate(() => {
    const el = [...document.querySelectorAll('[style*="--mgc-bg"]')].find(e => /greninja/.test(e.getAttribute('style')));
    const all = [...document.querySelectorAll('[style*="background-image"]')].map(e => e.getAttribute('style'));
    return {
      filter: el && getComputedStyle(el, '::before').filter, bg: el && getComputedStyle(el, '::before').backgroundImage,
      own: el && getComputedStyle(el).backgroundImage,
      shiny: all.some(s => /-shiny\/greninja\.png/.test(s)), custom: all.some(s => /custom\/sprites\/infernape\.png/.test(s)),
    };
  });
  assert.match(tb.filter, FILTER, 'recolour filters the sprite layer');
  assert.match(tb.bg, /greninja\.png/);
  assert.equal(tb.own, 'none', 'the form itself is not filtered');
  assert.ok(tb.shiny, 'shiny sprite requested in the teambuilder');
  assert.ok(tb.custom, 'custom sprite in the teambuilder');
  await page.$eval(`${scope} iframe`, el => el.scrollIntoView({ block: 'start' }));
  await shot('variants-02-admin-teambuilder', false);
  // Editing in the teambuilder keeps the variants (the editor's export drops the line; the frame carries it).
  await frame.click('input[name="nickname"]');
  await frame.type('input[name="nickname"]', 'Kage');
  await page.waitForFunction(s => /Kage \(Greninja\)/.test(document.querySelector(s).value), {}, `${scope} [name="teamText"]`);
  const edited = await page.$eval(`${scope} [name="teamText"]`, el => el.value);
  assert.deepEqual(readVariants(edited).map(v => v.variant), ['Shadow', null, 'Custom'], 'variants survive an edit in the editor');
  await page.click('[data-testid="save"]');
  await page.waitForSelector('.status.ok');
  const saved = file('teams/shinobi/prankster.txt');
  assert.match(saved, /Kage \(Greninja\)[^]*Variant: Shadow/);
  assert.match(saved, /Kage \(Greninja\)[^]*Shiny: Yes[^]*Ninetales/);
  assert.match(saved, /Infernape[^]*Variant: Custom/);
  step('admin: leader Greninja Shiny + Shadow, Infernape Custom set in the strip; teambuilder preview shows them; saved');

  // An unknown variant pasted into a team is refused with the team's problems.
  const refused = await page.evaluate(async () => {
    const res = await fetch('/api/validate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Arbok @ Black Sludge\nAbility: Intimidate\nVariant: Plaid\nEVs: 252 Atk\n- Gunk Shot' }) });
    return res.json();
  });
  assert.match(refused.problems.join(), /unknown sprite variant "Plaid"/);

  // ---------- game: the player's variants ----------
  await page.goto(`${BASE}?assets=local&seed=${SEED}`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE}?assets=local&seed=${SEED}#/team`);
  await page.waitForSelector(pick('[data-testid="team-editor"]', 'garchomp'));
  const gameFrame = await (await page.waitForSelector('[data-testid="team-editor"] iframe')).contentFrame();
  await gameFrame.waitForSelector('html[data-ready]');
  await page.select(`${pick('[data-testid="team-editor"]', 'garchomp')} [data-variant]`, 'Custom');
  await page.select(`${pick('[data-testid="team-editor"]', 'scizor')} [data-variant]`, 'Glow');
  await page.click(`${pick('[data-testid="team-editor"]', 'scizor')} [data-shiny]`);
  await page.waitForSelector('[data-testid="save-team"]:not([disabled])');
  await page.click('[data-testid="save-team"]');
  await page.waitForSelector('[data-testid="saved"]');
  const team = (await saveData()).team;
  assert.deepEqual(readVariants(team).filter(v => v.variant || v.shiny).map(v => [v.id, v.shiny, v.variant]),
    [['garchomp', false, 'Custom'], ['scizor', true, 'Glow']]);
  const exportText = await page.$eval('[data-testid="team-text"]', el => el.value);
  assert.deepEqual(readVariants(exportText).find(v => v.id === 'scizor'), { species: 'Scizor', name: '', id: 'scizor', shiny: true, variant: 'Glow' }, 'Showdown text export carries them');
  await gameFrame.waitForFunction(() => [...document.querySelectorAll('[style*="background-image"]')].some(e => /custom\/sprites\/garchomp\.png/.test(e.getAttribute('style'))));
  await page.$eval('[data-testid="variant-strip"]', el => el.scrollIntoView({ block: 'end' }));
  await shot('variants-03-game-teambuilder', false);
  // Pasting the text back (as a player importing it from elsewhere) keeps them.
  await page.reload();
  await page.waitForSelector(pick('[data-testid="team-editor"]', 'scizor'));
  assert.equal(await page.$eval(`${pick('[data-testid="team-editor"]', 'scizor')} [data-variant]`, el => el.value), 'Glow');
  assert.equal(await page.$eval(`${pick('[data-testid="team-editor"]', 'scizor')} [data-shiny]`, el => el.checked), true);
  step('game: player Garchomp Custom, Scizor Shiny + Glow saved with the team (Showdown text), shown after reload');

  // ---------- battle: leader and player variants in the renderer ----------
  await page.goto(`${BASE}?assets=local&seed=${SEED}#/gym/prankster`);
  await (await page.waitForSelector('[data-testid="start-battle"]')).click();
  await page.waitForSelector('[data-lead]');
  // Team preview: the renderer draws every set of both sides.
  await page.waitForFunction(() => document.querySelectorAll('.battle img[src*="infernape"]').length > 0, { timeout: 20000 })
    .catch(async e => { console.log('team preview sprites:', JSON.stringify(await battleSprites())); throw e; });
  let sprites = await battleSprites();
  const by = re => sprites.filter(s => re.test(s.src));
  assert.ok(by(/greninja\.(png|gif)#mgc-v=shadow$/).length, 'leader Greninja marked Shadow');
  assert.match(by(/greninja/)[0].filter, FILTER, 'recolour applied as a CSS filter');
  assert.ok(by(/\/custom\/sprites\/infernape\.png$/).every(s => s.loaded) && by(/infernape/).length, 'custom Infernape sprite drawn');
  // Upstream hides Shiny in team preview (sim: details without ", shiny"); the recolour shows already.
  assert.ok(by(/\/scizor\.(png|gif)#mgc-v=glow$/).length, 'player Scizor: Glow');
  await shot('variants-04-team-preview', false);
  // Lead with Garchomp: its back sprite is the custom back file.
  await page.click('[data-lead="Garchomp"]');
  await page.waitForFunction(() => __battle.turn >= 1, { timeout: 60000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.battle img')].some(i => /custom\/sprites\/garchomp-back\.png$/.test(i.src) && i.style.opacity !== '0'), { timeout: 20000 })
    .catch(async e => { console.log('battle sprites:', JSON.stringify(await battleSprites())); throw e; });
  sprites = await battleSprites();
  const lead = await page.evaluate(() => __battle.p2.active[0]?.speciesForme);
  assert.equal(lead, 'Greninja');
  const gren = sprites.filter(s => /-shiny\/greninja\.(png|gif)#mgc-v=shadow$/.test(s.src));
  assert.ok(gren.length, `leader lead Greninja: shiny sprite with the Shadow mark (${sprites.map(s => s.src).join(' ')})`);
  assert.match(gren[0].filter, FILTER);
  assert.ok(requests.some(u => /\/assets\/sprites\/[a-z0-9]*-shiny\/greninja\.(png|gif)(#|$)/.test(u)), 'shiny sprite requested from the provider');
  await shot('variants-05-battle', false);
  step('battle: leader Greninja shiny (requested from the provider) with the Shadow filter, custom Infernape; player custom back sprite');

  // Play on a few turns: switches and animations keep each variant (upstream re-creates the <img> elements).
  for (let t = 0; t < 4 && !(await page.$('[data-testid="result"]')); t++) {
    await page.waitForFunction(() => document.querySelector('#controls [data-choice]:not([disabled])') || document.querySelector('[data-testid="result"]'), { timeout: 90000 });
    if (await page.$('[data-testid="result"]')) break;
    await page.click('#controls [data-choice]:not([disabled])'); // a move, or a switch when one is forced
  }
  await page.waitForFunction(() => document.querySelector('#controls [data-choice]:not([disabled])') || document.querySelector('[data-testid="result"]'), { timeout: 90000 });
  const after = await page.evaluate(() => ({
    p2: __battle.p2.active[0]?.speciesForme,
    imgs: [...document.querySelectorAll('.battle img')].filter(i => i.style.display !== 'none' && i.style.opacity !== '0' && /sprites\//.test(i.src))
      .map(i => ({ src: i.getAttribute('src'), filter: getComputedStyle(i).filter })),
  }));
  for (const s of after.imgs.filter(i => /greninja/.test(i.src))) assert.match(s.filter, FILTER);
  for (const s of after.imgs.filter(i => /scizor/.test(i.src))) assert.match(s.filter, /hue-rotate\(40deg\)/);
  step(`after a few turns: ${after.imgs.map(i => i.src.split('/').pop()).join(', ')}`);

  assert.deepEqual(external(), [], 'nothing requested from other hosts');
  assert.deepEqual(errors, [], 'no page errors');
  console.log(`variants e2e ok (${BASE})`);
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
