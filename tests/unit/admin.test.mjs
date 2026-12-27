// Admin save/validation: every write goes through compile() (schema + upstream TeamValidator), writes nothing when
// it fails, and rebuilds content.json when it succeeds. Runs on a temp copy of content/, never on the repo's files.
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createStore, createAdminServer } from '../../scripts/admin.mjs';
import { readContent, compile, sortRegions, CONTENT_DIR, ROOT } from '../../scripts/content-lib.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mgc-admin-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let dir, out, store;
const snapshot = d => {
  const files = {};
  const walk = rel => fs.readdirSync(path.join(d, rel), { withFileTypes: true }).forEach(e => {
    const p = path.join(rel, e.name);
    if (e.isDirectory()) walk(p); else files[p] = fs.readFileSync(path.join(d, p), 'utf8');
  });
  walk('');
  return files;
};
const built = () => JSON.parse(fs.readFileSync(out, 'utf8'));
const region = id => structuredClone(store.list().regions.find(r => r.id === id));

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(tmp, 'c-'));
  fs.cpSync(CONTENT_DIR, dir, { recursive: true });
  out = path.join(dir, '..', `${path.basename(dir)}.json`);
  store = createStore({ contentDir: dir, outFile: out });
});

const BAD_TEAM = 'Pikachu @ Light Ball\nAbility: Static\nEVs: 252 Atk\n- Spore';
const GOOD_TEAM = 'Lucario @ Life Orb\nAbility: Inner Focus\nEVs: 252 Atk / 4 SpD / 252 Spe\nJolly Nature\n- Close Combat\n- Meteor Mash\n- Extreme Speed\n- Swords Dance\n';

test('repo content compiles and the admin store lists it in game order', () => {
  const { problems, content } = compile(readContent());
  assert.deepEqual(problems, []);
  assert.deepEqual(store.list().regions.map(r => r.id), content.regions.map(r => r.id));
  assert.ok(store.list().regions[0].gyms[0].teamText.includes('Ability:'));
  assert.ok(store.list().backdrops.includes('bg-forest.png'));
});

test('editing a gym writes the region file, the team file and content.json', () => {
  const r = region('shinobi');
  r.gyms[0].leader = 'Zed';
  r.gyms[0].intro = 'New intro line.';
  r.gyms[0].teamText = GOOD_TEAM;
  r.blurb = 'Edited blurb.';
  const res = store.saveRegion('shinobi', r);
  assert.deepEqual(res.changed.sort(), ['regions/shinobi.json', 'teams/shinobi/prankster.txt']);
  const file = JSON.parse(fs.readFileSync(`${dir}/regions/shinobi.json`, 'utf8'));
  assert.equal(file.gyms[0].leader, 'Zed');
  assert.equal(file.gyms[0].team, 'teams/shinobi/prankster.txt');
  assert.equal(file.gyms[0].teamText, undefined, 'team text lives in the .txt, not the JSON');
  assert.equal(fs.readFileSync(`${dir}/teams/shinobi/prankster.txt`, 'utf8'), GOOD_TEAM);
  const g = built().regions.find(x => x.id === 'shinobi').gyms[0];
  assert.equal(g.leader, 'Zed');
  assert.equal(g.intro, 'New intro line.');
  assert.deepEqual(g.species, ['Lucario']);
});

test('an unchanged save rewrites nothing and keeps files byte-identical', () => {
  const before = snapshot(dir);
  const res = store.saveRegion('shinobi', region('shinobi'));
  assert.deepEqual(res.changed, []);
  assert.deepEqual(snapshot(dir), before);
});

test('an illegal team is refused with the upstream validator message and nothing is written', () => {
  const before = snapshot(dir);
  const r = region('shinobi');
  r.gyms[1].teamText = BAD_TEAM;
  r.gyms[0].leader = 'Should not be saved';
  assert.throws(() => store.saveRegion('shinobi', r), e => {
    assert.equal(e.status, 422);
    assert.match(e.extra.teamProblems.avenger.join('\n'), /can't learn Spore/);
    return true;
  });
  assert.deepEqual(snapshot(dir), before);
  assert.equal(fs.existsSync(out), false, 'content.json not written');
});

test('validate returns upstream TeamValidator problems', () => {
  assert.equal(store.validate(GOOD_TEAM).ok, true);
  const bad = store.validate(BAD_TEAM);
  assert.equal(bad.ok, false);
  assert.match(bad.problems.join('\n'), /can't learn Spore/);
  assert.equal(store.validate('').ok, false);
});

test('schema problems block the save: bad level, unknown requires, duplicate gym id, colour, backdrop', () => {
  const cases = [
    [r => { r.gyms[0].level = 0; }, /level must be an integer 1-100/],
    [r => { r.gyms[0].requires = ['avenger']; }, /requires "avenger", which is not an earlier gym/],
    [r => { r.gyms[1].id = 'prankster'; }, /gym id must be unique/],
    [r => { r.color = 'orange'; }, /color must be #rrggbb/],
    [r => { r.backdrop = 'not-a-bg.png'; }, /not an upstream fx background/],
    [r => { r.gyms[0].leader = ' '; }, /"leader" must be a non-empty string/],
    [r => { r.requires.badges = -1; }, /requires.badges/],
  ];
  for (const [edit, re] of cases) {
    const r = region('shinobi');
    edit(r);
    assert.throws(() => store.saveRegion('shinobi', r), e => (assert.match(e.extra.problems.join('\n'), re), true), String(re));
  }
});

test('reordering gyms so a gym comes before what it requires is refused', () => {
  const r = region('shinobi');
  r.gyms.reverse();
  assert.throws(() => store.saveRegion('shinobi', r), e => /not an earlier gym/.test(e.extra.problems.join('\n')));
});

test('ids are checked before any file path is built', () => {
  const r = region('shinobi');
  assert.throws(() => store.saveRegion('../evil', { ...r, id: '../evil' }), e => e.status === 400);
  r.gyms[0].id = '../../x';
  assert.throws(() => store.saveRegion('shinobi', r), e => e.status === 400);
  assert.throws(() => store.saveRegion('heroes', region('shinobi')), e => e.status === 400, 'body id must match URL');
});

test('create, add a gym, remove a gym and remove a region', () => {
  const r = {
    id: 'galaxy', name: 'Galaxy League', inspiredBy: 'Space opera', color: '#3355aa', backdrop: 'bg-city.png',
    requires: { badges: 2 }, blurb: 'Stars.', gyms: [
      { id: 'pilot', leader: 'Nova', title: 'The Pilot', badge: 'Comet Badge', level: 50, requires: [], intro: 'a', win: 'b', lose: 'c', teamText: GOOD_TEAM },
      { id: 'admiral', leader: 'Vex', title: 'The Admiral', badge: 'Fleet Badge', level: 55, requires: ['pilot'], boss: true, intro: 'a', win: 'b', lose: 'c', teamText: GOOD_TEAM },
    ],
  };
  assert.throws(() => store.saveRegion('shinobi', { ...region('shinobi') }, { create: true }), e => e.status === 409);
  store.saveRegion('galaxy', r, { create: true });
  assert.ok(fs.existsSync(`${dir}/regions/galaxy.json`));
  assert.ok(fs.existsSync(`${dir}/teams/galaxy/admiral.txt`));
  assert.equal(built().regions.find(x => x.id === 'galaxy').gyms[1].boss, true);

  const again = region('galaxy');
  again.gyms.pop();
  const res = store.saveRegion('galaxy', again);
  assert.ok(res.changed.includes('-teams/galaxy/admiral.txt'));
  assert.equal(fs.existsSync(`${dir}/teams/galaxy/admiral.txt`), false);

  store.removeRegion('galaxy');
  assert.equal(fs.existsSync(`${dir}/regions/galaxy.json`), false);
  assert.equal(fs.existsSync(`${dir}/teams/galaxy`), false);
  assert.equal(built().regions.some(x => x.id === 'galaxy'), false);
  assert.throws(() => store.removeRegion('galaxy'), e => e.status === 404);
});

test('reorder sets the game order and new regions go last', () => {
  const ids = store.list().regions.map(r => r.id).reverse();
  store.reorderRegions(ids);
  assert.deepEqual(built().regions.map(r => r.id), ids);
  assert.deepEqual(store.list().regions.map(r => r.id), ids);
  assert.equal(JSON.parse(fs.readFileSync(`${dir}/regions/${ids[0]}.json`, 'utf8')).order, 0);
  assert.throws(() => store.reorderRegions(ids.slice(1)), e => e.status === 400);
  const r = { ...region(ids[0]), id: 'zzz-last', gyms: region(ids[0]).gyms.map(g => ({ ...g, id: `${g.id}-2`, requires: g.requires.map(x => `${x}-2`) })) };
  store.saveRegion('zzz-last', r, { create: true });
  assert.equal(built().regions.at(-1).id, 'zzz-last');
});

test('sortRegions: order first, then badge requirement, then id', () => {
  const s = sortRegions([{ id: 'b', requires: { badges: 0 } }, { id: 'a', requires: { badges: 3 } }, { id: 'c', order: 0, requires: { badges: 9 } }]);
  assert.deepEqual(s.map(r => r.id), ['c', 'b', 'a']);
});

test('starter team: illegal refused, legal saved', () => {
  assert.throws(() => store.saveStarter(BAD_TEAM), e => e.status === 422 && /can't learn Spore/.test(e.extra.problems.join()));
  store.saveStarter(GOOD_TEAM);
  assert.equal(fs.readFileSync(`${dir}/starter-team.txt`, 'utf8'), GOOD_TEAM);
  assert.equal(built().starterTeam, GOOD_TEAM);
});

test('HTTP: local-only host, JSON-only writes, cross-origin writes refused, admin and game served', async () => {
  const { server } = createAdminServer({ contentDir: dir, outFile: out });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  assert.equal(server.address().address, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  try {
    const get = await fetch(`${base}/api/content`);
    assert.equal(get.status, 200);
    assert.equal(get.headers.get('cache-control'), 'no-store');
    const evilHost = await new Promise(resolve => {
      import('node:http').then(({ request }) => request({ host: '127.0.0.1', port, path: '/api/content', headers: { host: 'evil.example' } },
        res => resolve(res.statusCode)).end());
    });
    assert.equal(evilHost, 403, 'DNS-rebinding Host refused');
    const form = await fetch(`${base}/api/starter`, { method: 'PUT', body: 'text=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(form.status, 415);
    const cross = await fetch(`${base}/api/starter`, { method: 'PUT', body: '{}', headers: { 'content-type': 'application/json', origin: 'https://evil.example' } });
    assert.equal(cross.status, 403);
    const bad = await fetch(`${base}/api/validate`, { method: 'POST', body: JSON.stringify({ text: BAD_TEAM }), headers: { 'content-type': 'application/json' } });
    assert.match((await bad.json()).problems.join(), /can't learn Spore/);
    const r = region('shinobi');
    r.gyms[0].teamText = BAD_TEAM;
    const put = await fetch(`${base}/api/regions/shinobi`, { method: 'PUT', body: JSON.stringify(r), headers: { 'content-type': 'application/json' } });
    assert.equal(put.status, 422);
    assert.ok((await put.json()).teamProblems.prankster.length);
    assert.match(await (await fetch(`${base}/admin/`)).text(), /Multiverse Gym admin/);
    assert.match(await (await fetch(`${base}/`)).text(), /<main id="app">/);
    assert.equal((await fetch(`${base}/admin/../../package.json`)).status, 404);
    assert.equal((await fetch(`${base}/%2e%2e/package.json`)).status, 404);
  } finally {
    server.close();
  }
});

test('static build output has no admin', () => {
  execFileSync(process.execPath, ['scripts/content.mjs'], { cwd: ROOT, stdio: 'pipe' });
  const files = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name))));
  walk(`${ROOT}/public`);
  const leaks = files.filter(f => /admin/i.test(path.relative(ROOT, f)) || (/\.(html|js)$/.test(f) && !f.includes(`${path.sep}ps${path.sep}`) && /\/api\/regions|scripts\/admin/.test(fs.readFileSync(f, 'utf8'))));
  assert.deepEqual(leaks, []);
});

test('saves keep team files no region ever referenced (hand-made drafts)', () => {
  fs.writeFileSync(`${dir}/teams/shinobi/draft.txt`, GOOD_TEAM);
  store.reorderRegions(store.list().regions.map(r => r.id).reverse());
  store.saveRegion('shinobi', region('shinobi'));
  assert.equal(fs.readFileSync(`${dir}/teams/shinobi/draft.txt`, 'utf8'), GOOD_TEAM);
});

test('a malformed region file is listed as a problem and blocks saves, without crashing', () => {
  fs.writeFileSync(`${dir}/regions/broken.json`, '{ "id": "broken", }');
  const listed = store.list();
  assert.match(listed.problems.join(), /regions\/broken\.json/);
  assert.ok(listed.regions.some(r => r.id === 'shinobi'));
  assert.throws(() => store.saveRegion('shinobi', region('shinobi')), e => e.status === 500);
  assert.throws(() => store.rebuild(), e => /broken\.json/.test(e.extra.problems.join()));
});
