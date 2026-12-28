// Gym media: upstream catalogs, custom file checks, compile() validation, the build copy, URL resolution per asset
// provider, generated badges and initials, and the admin's upload endpoint. Runs on temp copies of tests/fixtures/content.
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore, createAdminServer } from '../../scripts/admin.mjs';
import { readContent, compile, checkGymMedia } from '../../scripts/content-lib.mjs';
import { FIXTURE_CONTENT as CONTENT_DIR } from '../fixtures.mjs';
import { catalogs, sniff, checkMediaFile, copyMedia, readMedia } from '../../scripts/media-lib.mjs';
import { mediaUrls, badgeShapeFor, badgeSvg, initialsSvg, initials, BADGE_SHAPES } from '../../src/media.js';
import { trainerPng, badgePng, oggBytes, mp3Bytes } from '../media-fixtures.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mgc-media-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let dir, out, store;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(tmp, 'c-'));
  fs.cpSync(CONTENT_DIR, dir, { recursive: true });
  for (const k of ['trainers', 'badges', 'music']) fs.rmSync(`${dir}/${k}`, { recursive: true, force: true });
  out = path.join(dir, '..', `${path.basename(dir)}.json`);
  store = createStore({ contentDir: dir, outFile: out });
});
const put = (rel, bytes) => { fs.mkdirSync(path.dirname(`${dir}/${rel}`), { recursive: true }); fs.writeFileSync(`${dir}/${rel}`, bytes); };
const region = id => structuredClone(store.list().regions.find(r => r.id === id));
const b64 = buf => Buffer.from(buf).toString('base64');
const decodeSvg = uri => Buffer.from(uri.split(',')[1], 'base64').toString('utf8');

test('upstream catalogs come from the pinned client: trainer names and battle tracks with loop points', () => {
  const { trainers, tracks } = catalogs();
  assert.ok(trainers.length >= 250, `${trainers.length} trainers`);
  for (const t of ['cynthia', 'lucas', 'red']) assert.ok(trainers.includes(t), t);
  assert.deepEqual(tracks['bw-trainer'], [14629, 110109]);
  assert.ok(Object.keys(tracks).length >= 15);
  for (const [a, b] of Object.values(tracks)) assert.ok(a < b);
});

test('sniff and checkMediaFile: type from bytes, extension, folder and size limits', () => {
  assert.equal(sniff(trainerPng().subarray(0, 16)), 'png');
  assert.equal(sniff(oggBytes().subarray(0, 16)), 'ogg');
  assert.equal(sniff(mp3Bytes().subarray(0, 16)), 'mp3');
  assert.equal(sniff(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(sniff(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1')), 'webp');
  assert.equal(sniff(Buffer.from('hello')), null);
  const png = trainerPng();
  const info = b => ({ size: b.length, head: b.subarray(0, 16) });
  assert.deepEqual(checkMediaFile('trainers/a.png', 'trainers', info(png)), []);
  assert.match(checkMediaFile('trainers/a.png', 'trainers', { size: 513 * 1024, head: png }).join(), /over the 512 KB limit/);
  assert.match(checkMediaFile('trainers/a.jpg', 'trainers', info(png)).join(), /not a jpg file/);
  assert.match(checkMediaFile('trainers/A b.png', 'trainers', info(png)).join(), /a-z 0-9/);
  assert.match(checkMediaFile('music/a.wav', 'music', info(png)).join(), /mp3\/ogg/);
  assert.deepEqual(checkMediaFile('music/a.ogg', 'music', info(oggBytes(7 * 1024 * 1024))), []);
  assert.match(checkMediaFile('music/a.ogg', 'music', { size: 9 * 1024 * 1024, head: oggBytes() }).join(), /over the 8192 KB limit/);
});

test('compile: gym media fields are optional; upstream names and present custom files pass, the rest is refused', () => {
  put('trainers/riku.png', trainerPng());
  put('badges/leaf.png', badgePng());
  put('music/theme.ogg', oggBytes());
  put('trainers/fake.png', Buffer.from('not a png'));
  const media = readMedia(dir);
  const ok = g => assert.deepEqual(checkGymMedia(g, media), []);
  const bad = (g, re) => assert.match(checkGymMedia(g, media).join('\n'), re);
  ok({});
  ok({ trainer: 'cynthia', music: 'bw-trainer', badgeShape: 'star' });
  ok({ trainer: 'trainers/riku.png', badgeImage: 'badges/leaf.png', music: 'music/theme.ogg' });
  bad({ trainer: 'not-a-trainer' }, /not an upstream Showdown trainer sprite name/);
  bad({ trainer: 'trainers/missing.png' }, /content\/trainers\/missing\.png not found/);
  bad({ trainer: 'badges/leaf.png' }, /must be in trainers\//);
  bad({ trainer: 'trainers/fake.png' }, /not a png file/);
  bad({ badgeImage: 'leaf' }, /must be in badges\//);
  bad({ badgeShape: 'blob' }, /badgeShape/);
  bad({ music: 'nope' }, /not an upstream Showdown battle track/);
  bad({ music: 'music/../x.ogg' }, /not found|a-z 0-9/);
  bad({ trainer: '' }, /non-empty string/);

  const s = readContent(dir);
  s.regions.find(r => r.data.id === 'shinobi').data.gyms[0].trainer = 'trainers/riku.png';
  const { problems, content } = compile(s);
  assert.deepEqual(problems, []);
  assert.equal(content.regions.find(r => r.id === 'shinobi').gyms[0].trainer, 'trainers/riku.png');
  assert.deepEqual(content.media.custom, { trainers: ['trainers/riku.png'], badges: ['badges/leaf.png'], music: ['music/theme.ogg'], sprites: [] }, 'invalid files are not offered');
  assert.ok(content.media.upstreamTrainers.includes('cynthia'));
  assert.deepEqual(content.media.tracks['bw-trainer'], [14629, 110109]);
  s.regions.find(r => r.data.id === 'shinobi').data.gyms[0].music = 'nope';
  assert.match(compile(s).problems.join(), /shinobi.*nope is not an upstream/);
});

test('build copy: valid custom files go to public/custom/, invalid and stale ones do not', () => {
  put('trainers/riku.png', trainerPng());
  put('music/theme.mp3', mp3Bytes());
  put('trainers/fake.png', Buffer.from('x'));
  const pub = fs.mkdtempSync(path.join(tmp, 'pub-'));
  fs.mkdirSync(`${pub}/custom/badges`, { recursive: true });
  fs.writeFileSync(`${pub}/custom/badges/old.png`, 'old');
  assert.deepEqual(copyMedia(dir, pub).sort(), ['music/theme.mp3', 'trainers/riku.png']);
  assert.ok(fs.readFileSync(`${pub}/custom/trainers/riku.png`).equals(trainerPng()));
  assert.equal(fs.existsSync(`${pub}/custom/trainers/fake.png`), false);
  assert.equal(fs.existsSync(`${pub}/custom/badges/old.png`), false);
  assert.deepEqual(copyMedia(fs.mkdtempSync(path.join(tmp, 'empty-')), pub), [], 'no media folders is fine');
});

test('mediaUrls: custom files always load; upstream names through the provider; none falls back to initials', () => {
  const none = mediaUrls({ provider: 'none', root: 'http://x/ps/', base: 'http://x/', audio: false });
  const local = mediaUrls({ provider: 'local', root: 'http://x/assets/', base: 'http://x/', audio: true });
  const cdn = mediaUrls({ provider: 'showdown-cdn', root: 'https://play.pokemonshowdown.com/', base: 'http://x/', audio: true });
  assert.equal(none.trainer('trainers/riku.png'), 'http://x/custom/trainers/riku.png');
  assert.equal(none.trainer('cynthia'), null);
  assert.match(none.trainerOrInitials('cynthia', 'Riku', '#123456'), /^data:image\/svg\+xml;base64,/);
  assert.equal(local.trainer('cynthia'), 'http://x/assets/sprites/trainers/cynthia.png');
  assert.equal(cdn.trainer('cynthia'), 'https://play.pokemonshowdown.com/sprites/trainers/cynthia.png');
  assert.equal(none.trainer(undefined), null);
  assert.equal(none.badge({ badgeImage: 'badges/leaf.png' }, '#fff'), 'http://x/custom/badges/leaf.png');
  assert.match(none.badge({ id: 'x' }, '#ff0000'), /^data:image\/svg\+xml;base64,/);
  const tracks = { 'bw-trainer': [1, 2] };
  assert.deepEqual(none.music('bw-trainer', tracks), { url: 'audio/bw-trainer.mp3', loopstart: 1, loopend: 2, custom: false });
  const custom = none.music('music/theme.ogg', tracks);
  assert.equal(custom.url, 'custom/music/theme.ogg');
  assert.ok(custom.custom && custom.loopend >= 60000 && custom.loopend < 2 ** 31, 'finite loop end: BattleBGM schedules a timer at loopend - position');
  assert.equal(none.music(undefined, tracks), null);
  assert.equal(none.music('unknown', tracks), null);
});

test('generated badges and initials: stable shape per gym, region colour, escaped text, safe data URIs', () => {
  assert.equal(badgeShapeFor({ id: 'prankster' }), badgeShapeFor({ id: 'prankster' }));
  assert.equal(badgeShapeFor({ id: 'prankster', badgeShape: 'bolt' }), 'bolt');
  assert.equal(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(id => badgeShapeFor({ id }))).size > 3, true, 'shapes vary across gyms');
  for (const s of BADGE_SHAPES) assert.match(decodeSvg(badgeSvg(s, '#ab12cd')), /fill="#ab12cd"/);
  assert.match(decodeSvg(badgeSvg('star', 'red;"><script>')), /fill="#4f8cff"/, 'bad colour replaced');
  assert.equal(initials('Itachi Uchiha'), 'IU');
  assert.equal(initials('riku'), 'R');
  assert.equal(initials(''), '?');
  assert.equal(initials('𠮷田 𝓑ob'), '𠮷𝓑', 'astral first letters stay whole');
  assert.doesNotThrow(() => initialsSvg('𠮷田', '#000000'));
  const svg = decodeSvg(initialsSvg('<b> &', '#000000'));
  assert.ok(!svg.includes('<b>'), 'name escaped');
  assert.match(initialsSvg('A', '#000000'), /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/, 'no quote or paren can break url(…)');
});

test('admin upload: type from bytes, size limits, derived names, reuse of identical files; save validates the picks', () => {
  const r1 = store.uploadMedia('trainers', 'Riku Sprite!.PNG', b64(trainerPng()));
  assert.deepEqual(r1, { ok: true, path: 'trainers/riku-sprite.png' });
  assert.deepEqual(store.uploadMedia('trainers', 'riku sprite.png', b64(trainerPng())), { ok: true, path: 'trainers/riku-sprite.png', reused: true });
  assert.equal(store.uploadMedia('trainers', 'riku-sprite.png', b64(trainerPng([1, 2, 3]))).path, 'trainers/riku-sprite-2.png');
  assert.equal(store.uploadMedia('music', 'x.mp3', b64(oggBytes())).path, 'music/x.ogg', 'extension follows the content');
  assert.equal(store.uploadMedia('badges', '../../etc/passwd', b64(badgePng())).path, 'badges/passwd.png', 'only the base name counts');
  assert.throws(() => store.uploadMedia('trainers', 'a.png', b64(oggBytes())), e => e.status === 422 && /must be png/.test(e.message));
  assert.throws(() => store.uploadMedia('music', 'a.ogg', b64(trainerPng())), e => e.status === 422);
  assert.throws(() => store.uploadMedia('trainers', 'big.png', b64(Buffer.concat([trainerPng(), Buffer.alloc(520 * 1024)]))), e => e.status === 422 && /512 KB/.test(e.message));
  assert.throws(() => store.uploadMedia('teams', 'a.png', b64(trainerPng())), e => e.status === 400);
  assert.throws(() => store.uploadMedia('trainers', 'a.png', 'not base64!'), e => e.status === 400);
  assert.equal(fs.existsSync(`${dir}/trainers/big.png`), false);

  const r = region('shinobi');
  Object.assign(r.gyms[0], { trainer: r1.path, music: 'bw-trainer', badgeShape: '', badgeImage: null });
  store.saveRegion('shinobi', r);
  const saved = JSON.parse(fs.readFileSync(`${dir}/regions/shinobi.json`, 'utf8')).gyms[0];
  assert.equal(saved.trainer, 'trainers/riku-sprite.png');
  assert.equal(saved.music, 'bw-trainer');
  assert.ok(!('badgeShape' in saved) && !('badgeImage' in saved), 'empty picks are not written');
  r.gyms[1].badgeImage = 'badges/none.png';
  const before = fs.readFileSync(`${dir}/regions/shinobi.json`, 'utf8');
  assert.throws(() => store.saveRegion('shinobi', r), e => e.status === 422 && /badges\/none\.png not found/.test(e.extra.problems.join()));
  assert.equal(fs.readFileSync(`${dir}/regions/shinobi.json`, 'utf8'), before, 'nothing written');
});

test('admin HTTP: upload is JSON-only with its own size cap; /custom/ serves content media, nothing outside it', async () => {
  const { server } = createAdminServer({ contentDir: dir, outFile: out });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, headers = { 'content-type': 'application/json' }) => fetch(`${base}/api/media`, { method: 'POST', body, headers });
  try {
    const up = await post(JSON.stringify({ kind: 'badges', name: 'leaf.png', data: b64(badgePng()) }));
    assert.equal(up.status, 201);
    assert.equal((await up.json()).path, 'badges/leaf.png');
    const got = await fetch(`${base}/custom/badges/leaf.png`);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.ok(Buffer.from(await got.arrayBuffer()).equals(badgePng()));
    assert.equal((await post(badgePng(), { 'content-type': 'application/octet-stream' })).status, 415, 'raw bytes refused: JSON only');
    assert.equal((await post('{}', { 'content-type': 'application/json', origin: 'https://evil.example' })).status, 403);
    const ogg = await post(JSON.stringify({ kind: 'music', name: 'big.ogg', data: b64(oggBytes(3 * 1024 * 1024)) }));
    assert.equal(ogg.status, 201, 'a 3 MB track fits the upload cap (the general cap is 2 MB)');
    assert.equal((await fetch(`${base}/custom/music/big.ogg`)).headers.get('content-type'), 'audio/ogg');
    const huge = await post(JSON.stringify({ kind: 'music', name: 'x.ogg', data: 'A'.repeat(12 * 1024 * 1024) })).catch(() => ({ status: 413 }));
    assert.equal(huge.status, 413);
    assert.equal((await fetch(`${base}/custom/teams/shinobi/prankster.txt`)).status, 404);
    assert.equal((await fetch(`${base}/custom/badges/..%2f..%2fstarter-team.txt`)).status, 404);
    assert.equal((await fetch(`${base}/custom/regions/shinobi.json`)).status, 404);
    const list = await (await fetch(`${base}/api/content`)).json();
    assert.deepEqual(list.media.custom.badges, ['badges/leaf.png']);
    assert.ok(list.media.trainers.includes('cynthia') && list.media.tracks['bw-trainer'] && list.media.kinds.music.maxBytes === 8 * 1024 * 1024);
  } finally {
    server.close();
  }
});

test('admin save copies custom media into the static build folder it was given, and only that one', () => {
  const pub = fs.mkdtempSync(path.join(tmp, 'pub-'));
  const s = createStore({ contentDir: dir, outFile: out, mediaPublicDir: pub });
  const { path: rel } = s.uploadMedia('trainers', 'riku.png', b64(trainerPng()));
  const r = structuredClone(s.list().regions.find(x => x.id === 'shinobi'));
  r.gyms[0].trainer = rel;
  s.saveRegion('shinobi', r);
  assert.ok(fs.readFileSync(`${pub}/custom/trainers/riku.png`).equals(trainerPng()), 'npm run serve sees the upload after a save');
  assert.equal(createStore({ contentDir: dir, outFile: out }).list().regions.length > 0, true);
  // A redirected outFile (tests, CONTENT_DIR/OUT_FILE runs) copies nowhere by default.
  const before = fs.existsSync(path.join(path.dirname(path.dirname(out)), 'custom'));
  store.saveRegion('shinobi', r);
  assert.equal(fs.existsSync(path.join(path.dirname(path.dirname(out)), 'custom')), before);
});
