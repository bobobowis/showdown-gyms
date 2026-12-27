// Gym media end-to-end in headless Chrome: starts `npm run admin` on a temp copy of content/ (the repo's files are never
// touched), uploads a trainer sprite, a badge and a battle track for one gym and picks upstream Showdown ones for another,
// checks the admin refuses bad uploads, then plays the game from the same server: gym cards, pre-battle, the battle
// renderer's trainer sprite and music request, the badge case, the player avatar picker; with provider "none" upstream
// sprites fall back to initials and nothing is requested from Showdown hosts; with "local" they are requested.
// Screenshots: artifacts/media-*.png. Fixtures are drawn by tests/media-fixtures.mjs (no third-party art or audio).
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { trainerPng, badgePng, oggBytes } from './media-fixtures.mjs';

const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = process.env.SHOTS || 'artifacts';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SEED = process.env.SEED || '1,2,3,4';
fs.mkdirSync(OUT, { recursive: true });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mgc-media-e2e-'));
const contentDir = path.join(tmp, 'content');
fs.cpSync(`${ROOT}/content`, contentDir, { recursive: true });
const outFile = path.join(tmp, 'content.json');
const fixtures = path.join(tmp, 'fixtures');
fs.mkdirSync(fixtures);
const fixture = (name, bytes) => { fs.writeFileSync(path.join(fixtures, name), bytes); return path.join(fixtures, name); };
const TRAINER = fixture('Riku Sprite.png', trainerPng([40, 160, 90], 240)); // larger than the renderer's 86x90 box
const BADGE = fixture('leaf badge.png', badgePng([60, 190, 80]));
const MUSIC = fixture('Leaf Theme.ogg', oggBytes(4096));
const TOO_BIG = fixture('huge.png', Buffer.concat([trainerPng(), Buffer.alloc(600 * 1024)]));
const NOT_AN_IMAGE = fixture('notes.png', Buffer.from('just text, not a png'));

const server = spawn(process.execPath, ['scripts/admin.mjs'], {
  cwd: ROOT, env: { ...process.env, PORT: '0', CONTENT_DIR: contentDir, OUT_FILE: outFile }, stdio: ['ignore', 'pipe', 'inherit'],
});
const BASE = await new Promise((resolve, reject) => {
  let buf = '';
  server.stdout.on('data', d => { buf += d; const m = /admin: (http:\/\/127\.0\.0\.1:\d+)\/admin/.exec(buf); if (m) resolve(`${m[1]}/`); });
  server.on('exit', code => reject(new Error(`admin server exited ${code}`)));
  setTimeout(() => reject(new Error('admin server did not start')), 60000);
});

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setViewport({ width: 1240, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
page.on('dialog', d => d.accept());
const requests = [];
page.on('request', r => requests.push(r.url()));
const external = () => requests.filter(u => !/^(data:|http:\/\/127\.0\.0\.1:)/.test(u));
const shot = (name, full = true) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });
const step = msg => console.log(`· ${msg}`);
const gym = id => `[data-testid="gym-${id}"]`;
const file = rel => fs.readFileSync(path.join(contentDir, rel), 'utf8');
const region = () => JSON.parse(file('regions/shinobi.json'));
const attr = (sel, a) => page.$eval(sel, (el, n) => el.getAttribute(n), a);
const upload = async (sel, p) => (await page.$(sel)).uploadFile(p);
const saveData = () => page.evaluate(() => JSON.parse(localStorage.getItem('multiverse-gym-save-v1')));

// Starts the gym's battle and returns the requests for its music. The renderer starts music at turn 0 (team preview).
async function battleUntilMusic(gymId, musicPart) {
  const before = requests.length;
  await page.waitForSelector(`[data-gym="${gymId}"]:not([disabled])`);
  await page.click(`[data-gym="${gymId}"]`);
  await (await page.waitForSelector('[data-testid="start-battle"]')).click();
  await page.waitForSelector('[data-lead]');
  await page.click('[data-lead]');
  await page.waitForFunction(() => __battle.turn >= 1, { timeout: 60000 });
  await page.waitForFunction(() => window.BattleSound.bgm.some(b => b.isPlaying), { timeout: 10000 });
  return requests.slice(before).filter(u => u.includes(musicPart));
}

try {
  await page.goto(`${BASE}admin/`);
  await page.waitForSelector('[data-testid="region-item-shinobi"] [data-open]');
  await page.click('[data-testid="region-item-shinobi"] [data-open]');
  await page.waitForSelector(gym('prankster'));
  step('admin open on the shinobi region');

  // Bad uploads: over the size limit (refused in the page) and not an image (refused by the server). Nothing written.
  await upload('[data-testid="upload-trainers-0"]', TOO_BIG);
  await page.waitForSelector('[data-testid="upload-error"]');
  assert.match(await page.$eval('[data-testid="upload-error"]', el => el.textContent), /limit is 512 KB/);
  await upload('[data-testid="upload-trainers-0"]', NOT_AN_IMAGE);
  await page.waitForFunction(() => /must be png\/jpg\/jpeg\/webp/.test(document.querySelector('[data-testid="upload-error"]')?.textContent));
  assert.equal(fs.existsSync(path.join(contentDir, 'trainers')), false, 'bad uploads write nothing');
  step('oversized and non-image uploads refused');

  // Custom media for gym 1 (prankster): uploaded files become the gym's picks.
  await upload('[data-testid="upload-trainers-0"]', TRAINER);
  await page.waitForSelector('[data-testid="upload-ok"]');
  assert.equal(await page.$eval('[data-testid="trainer-prankster"]', el => el.value), 'trainers/riku-sprite.png');
  assert.match(await attr('[data-testid="trainer-preview-prankster"]', 'src'), /\/custom\/trainers\/riku-sprite\.png$/);
  await upload('[data-testid="upload-badges-0"]', BADGE);
  await page.waitForFunction(() => document.querySelector('[data-testid="badge-image-prankster"]').value === 'badges/leaf-badge.png');
  await upload('[data-testid="upload-music-0"]', MUSIC);
  await page.waitForFunction(() => document.querySelector('[data-testid="music-prankster"]').value === 'music/leaf-theme.ogg');
  assert.match(await attr('[data-testid="music-preview-prankster"]', 'src'), /\/custom\/music\/leaf-theme\.ogg$/);
  assert.ok(fs.existsSync(path.join(contentDir, 'trainers/riku-sprite.png')));
  // Upstream picks for gym 2 (avenger): Showdown trainer and track names; a generated badge with a chosen shape.
  await page.select('[data-testid="trainer-avenger"]', 'cynthia');
  await page.select('[data-testid="music-avenger"]', 'bw-trainer');
  await page.select('[data-testid="badge-shape-avenger"]', 'star');
  assert.match(await attr('[data-testid="badge-preview-avenger"]', 'src'), /^data:image\/svg\+xml;base64,/);
  assert.match(await attr('[data-testid="trainer-preview-avenger"]', 'src'), /^data:image\/svg\+xml/, 'provider none: initials preview');
  await page.$eval(`${gym('prankster')} .media`, el => el.scrollIntoView({ block: 'center' }));
  await shot('media-01-admin-pickers', false);
  await page.click('[data-testid="save"]');
  await page.waitForSelector('.status.ok');
  const [g1, g2] = region().gyms;
  assert.deepEqual([g1.trainer, g1.badgeImage, g1.music], ['trainers/riku-sprite.png', 'badges/leaf-badge.png', 'music/leaf-theme.ogg']);
  assert.deepEqual([g2.trainer, g2.music, g2.badgeShape, g2.badgeImage], ['cynthia', 'bw-trainer', 'star', undefined]);
  assert.equal(region().gyms[2].trainer, undefined, 'untouched gym gets no media keys');
  step('admin: custom sprite, badge and music uploaded for gym 1; upstream sprite and track for gym 2; saved');

  // A save naming a file that is not there is refused by the server-side check.
  const refused = await page.evaluate(async () => {
    const data = await (await fetch('/api/content')).json();
    const r = data.regions.find(x => x.id === 'shinobi');
    r.gyms[2].trainer = 'trainers/nope.png';
    r.gyms[2].music = 'not-a-track';
    const res = await fetch('/api/regions/shinobi', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) });
    return { status: res.status, body: await res.json() };
  });
  assert.equal(refused.status, 422);
  assert.ok(refused.body.problems.some(p => /trainers\/nope\.png not found/.test(p)), refused.body.problems.join('\n'));
  assert.ok(refused.body.problems.some(p => /not-a-track is not an upstream Showdown battle track/.test(p)));
  assert.equal(region().gyms[2].trainer, undefined);
  step('save with a missing file and an unknown track refused');

  // Game (provider none) from the same server.
  await page.goto(`${BASE}?seed=${SEED}`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE}?seed=${SEED}#/region/shinobi`);
  await page.waitForSelector('[data-gym-card="prankster"] .trainer-sprite');
  assert.match(await attr('[data-gym-card="prankster"] .trainer-sprite', 'src'), /custom\/trainers\/riku-sprite\.png$/);
  assert.match(await attr('[data-gym-card="prankster"] .badge-img', 'src'), /custom\/badges\/leaf-badge\.png$/);
  assert.match(await attr('[data-gym-card="avenger"] .trainer-sprite', 'src'), /^data:image\/svg\+xml/, 'upstream sprite with provider none: initials');
  assert.ok(await page.$eval('[data-gym-card="prankster"] .trainer-sprite', el => el.complete && el.naturalWidth === 240), 'custom sprite loads with provider none');
  await shot('media-02-gym-cards');
  step('gym cards: custom sprite and badge load with provider none; upstream sprite shows initials');

  // Player avatar picker: pick an upstream trainer, it persists in localStorage across a reload.
  await page.goto(`${BASE}?seed=${SEED}#/`);
  await page.click('[data-testid="avatar-picker"] summary');
  await page.type('[data-testid="avatar-search"]', 'riku');
  assert.equal(await page.$$eval('[data-avatar]:not([hidden])', els => els.map(e => e.dataset.avatar).join()), 'trainers/riku-sprite.png');
  await page.$eval('[data-testid="avatar-search"]', el => { el.value = ''; el.dispatchEvent(new Event('input')); });
  await page.waitForSelector('[data-avatar="lucas"]');
  await shot('media-03-avatar-picker', false);
  await page.click('[data-avatar="lucas"]');
  await page.reload();
  await page.waitForSelector('[data-testid="player-avatar"]');
  assert.equal((await saveData()).avatar, 'lucas');
  step('avatar picker: lucas saved in localStorage, survives reload');

  // Pre-battle and battle on gym 1: custom trainer sprite in the renderer, custom music requested once the battle starts.
  await page.goto(`${BASE}?seed=${SEED}#/region/shinobi`);
  await page.click('[data-gym="prankster"]');
  await page.waitForSelector('[data-testid="prebattle"]');
  assert.match(await attr('[data-testid="leader-sprite"]', 'src'), /custom\/trainers\/riku-sprite\.png$/);
  assert.match(await attr('[data-testid="prebattle-badge"]', 'src'), /custom\/badges\/leaf-badge\.png$/);
  assert.match(await page.$eval('[data-testid="prebattle-music"]', el => el.textContent), /leaf-theme/);
  await shot('media-04-prebattle');
  await page.click('[data-testid="region"]').catch(() => {});
  await page.goto(`${BASE}?seed=${SEED}#/region/shinobi`);
  const customMusic = await battleUntilMusic('prankster', '/custom/music/leaf-theme.ogg');
  assert.ok(customMusic.length, 'custom track requested with provider none');
  const sprites = await page.evaluate(() => ({
    avatar: __battle.p2.avatar,
    right: document.querySelector('.rightbar .trainersprite')?.style.backgroundImage,
    left: document.querySelector('.leftbar .trainersprite')?.style.backgroundImage,
  }));
  assert.equal(sprites.avatar, 'mgc-leader');
  assert.match(sprites.right, /custom\/trainers\/riku-sprite\.png/);
  assert.equal(await page.$eval('.rightbar .trainersprite', el => getComputedStyle(el).backgroundSize), 'contain', 'large custom sprite scaled to fit');
  assert.match(sprites.left, /data:image\/svg\+xml/, 'player: upstream lucas with provider none shows initials');
  await shot('media-05-battle');
  step('battle: renderer shows the custom leader sprite, player initials; custom music requested');

  // Badge case: won badge shows the custom image, others their generated badge.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('multiverse-gym-save-v1')); s.badges = ['prankster']; localStorage.setItem('multiverse-gym-save-v1', JSON.stringify(s)); });
  await page.goto(`${BASE}?seed=${SEED}#/`);
  await page.reload(); // same page, new hash: reload so the game reads the edited save
  await page.waitForSelector('[data-badge="prankster"].won');
  assert.match(await attr('[data-badge="prankster"] .badge-img', 'src'), /custom\/badges\/leaf-badge\.png$/);
  assert.match(await attr('[data-badge="avenger"] .badge-img', 'src'), /^data:image\/svg\+xml/);
  await page.$eval('.badges', el => el.scrollIntoView({ block: 'center' }));
  await shot('media-06-badge-case', false);
  step('badge case: custom image for the won badge, generated ones for the rest');
  assert.deepEqual(external(), [], 'provider none: nothing requested from other hosts');

  // Provider "local": gym 2's upstream sprite and track are requested from public/assets/ (absent here: initials stay).
  await page.goto(`${BASE}?assets=local&seed=${SEED}#/gym/avenger`);
  await page.waitForSelector('[data-testid="leader-sprite"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="leader-sprite"]').getAttribute('src').startsWith('data:'));
  assert.ok(requests.some(u => u.endsWith('/assets/sprites/trainers/cynthia.png')), 'upstream sprite requested through the provider');
  await page.goto(`${BASE}?assets=local&seed=${SEED}#/region/shinobi`);
  const upstreamMusic = await battleUntilMusic('avenger', '/assets/audio/bw-trainer.mp3');
  assert.ok(upstreamMusic.length, 'upstream track requested through the provider');
  step('provider local: upstream sprite cynthia and track bw-trainer requested from public/assets/, initials as fallback');

  assert.deepEqual(errors, [], 'no page errors');
  console.log(`media e2e ok (${BASE})`);
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
