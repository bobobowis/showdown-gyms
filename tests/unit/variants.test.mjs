// Monster sprite variants: the Variant line round trip through upstream Showdown text, recolour checks and filters,
// custom sprites in content/sprites/, compile() and the admin's recolour and sprite endpoints, and how a variant
// changes the renderer's and the teambuilder's sprite data. Runs on temp copies of tests/fixtures/content.
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Teams, core, Dex } from '../../scripts/sim-node.mjs';
import { createStore } from '../../scripts/admin.mjs';
import { readContent, compile, variantCatalog } from '../../scripts/content-lib.mjs';
import { FIXTURE_CONTENT as CONTENT_DIR } from '../fixtures.mjs';
import { imageSize, sniff } from '../../scripts/media-lib.mjs';
import {
  readVariants, writeVariants, carryVariants, checkRecolours, recolourFilter, resolveVariant, variantProblems,
  rendererCss, applyToSpriteData, applyToTeambuilderStyle, lineSpecies, spriteBox, findSet, MARK, SPRITE_MAX_SIDE,
} from '../../src/variants.js';
import { png, trainerPng } from '../media-fixtures.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mgc-variants-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let dir, store;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(tmp, 'c-'));
  fs.cpSync(CONTENT_DIR, dir, { recursive: true });
  fs.rmSync(`${dir}/sprites`, { recursive: true, force: true });
  store = createStore({ contentDir: dir, outFile: path.join(dir, '..', `${path.basename(dir)}.json`) });
});
const put = (rel, bytes) => { fs.mkdirSync(path.dirname(`${dir}/${rel}`), { recursive: true }); fs.writeFileSync(`${dir}/${rel}`, bytes); };
const b64 = buf => Buffer.from(buf).toString('base64');
const sprite = (w = 64, h = 64) => png(w, h, (x, y) => ((x + y) % 7 ? [90, 60, 200, 255] : [0, 0, 0, 0]));
const gif = (w, h) => Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.from([w & 255, w >> 8, h & 255, h >> 8]), Buffer.alloc(30)]);
const CATALOG = {
  recolours: { shadow: { name: 'Shadow', hue: -60, saturation: 60, brightness: 70 } },
  sprites: { garchomp: { front: 'sprites/garchomp.png', back: null, w: 400, h: 200, bw: null, bh: null } },
};

const TEAM = `Garchomp @ Life Orb
Ability: Rough Skin
Shiny: Yes
Variant: Shadow
EVs: 252 Atk / 4 SpD / 252 Spe
Jolly Nature
- Earthquake
- Dragon Claw

Tentacle (Rotom-Wash) @ Leftovers
Ability: Levitate
Variant: Custom
EVs: 252 HP / 4 SpA / 252 SpD
- Hydro Pump

Scizor (M) @ Choice Band
Ability: Technician
EVs: 252 HP / 252 Atk / 4 SpD
- Bullet Punch`;

test('readVariants: per set, keyed by species id, nickname and gender ignored', () => {
  assert.equal(lineSpecies('Tentacle (Rotom-Wash) (F) @ Leftovers'), 'Rotom-Wash');
  assert.equal(lineSpecies('Mr. Mime'), 'Mr. Mime');
  assert.deepEqual(readVariants(TEAM), [
    { species: 'Garchomp', name: '', id: 'garchomp', shiny: true, variant: 'Shadow' },
    { species: 'Rotom-Wash', name: 'Tentacle', id: 'rotomwash', shiny: false, variant: 'Custom' },
    { species: 'Scizor', name: '', id: 'scizor', shiny: false, variant: null },
  ]);
  // Same separators as the sim's Teams.import: "---" ends a set, "=== team ===" lines are skipped.
  const dashed = 'Pikachu\nVariant: Shadow\n---\nGarchomp\nVariant: Frost';
  assert.equal(Teams.import(dashed).length, 2);
  assert.deepEqual(readVariants(dashed).map(v => [v.id, v.variant]), [['pikachu', 'Shadow'], ['garchomp', 'Frost']]);
  assert.deepEqual(readVariants('=== [gen9] Team ===\n\nPikachu\nVariant: Shadow').map(v => [v.id, v.variant]), [['pikachu', 'Shadow']]);
});

test('Variant line survives upstream: ignored by the sim import, put back after its export, in set order', () => {
  const sets = Teams.import(TEAM);
  assert.equal(sets.length, 3);
  assert.equal(sets[0].shiny, true, 'Shiny: Yes is upstream');
  assert.ok(!JSON.stringify(sets).includes('Shadow'), 'the sim never sees the Variant line');
  const exported = Teams.export(sets);
  assert.ok(!/Variant:/.test(exported), 'upstream export drops it');
  const back = carryVariants(TEAM, exported);
  assert.deepEqual(readVariants(back).map(v => v.variant), ['Shadow', 'Custom', null]);
  assert.match(back, /Shiny: Yes\s*\nVariant: Shadow\s*\nEVs:/, 'written among the header lines, before EVs');
  assert.equal(carryVariants(back, Teams.export(Teams.import(back))), back, 'stable on a second round trip');
  // Sets reordered in the editor: the variant follows the species, not the slot.
  const reordered = Teams.export([sets[2], sets[0], sets[1]]);
  assert.deepEqual(readVariants(carryVariants(TEAM, reordered)).map(v => [v.id, v.variant]),
    [['scizor', null], ['garchomp', 'Shadow'], ['rotomwash', 'Custom']]);
  // A set removed in the editor takes its variant with it.
  assert.deepEqual(readVariants(carryVariants(TEAM, Teams.export([sets[2]]))).map(v => v.variant), [null]);
});

test('writeVariants: set, change and clear Variant and Shiny lines; other sets untouched', () => {
  let t = writeVariants(TEAM, { scizor: { variant: 'Shadow', shiny: true } });
  assert.match(t, /Scizor \(M\) @ Choice Band\nAbility: Technician\nShiny: Yes\nVariant: Shadow\nEVs: 252 HP/);
  t = writeVariants(t, { garchomp: { variant: null, shiny: false } });
  assert.deepEqual(readVariants(t).map(v => [v.shiny, v.variant]), [[false, null], [false, 'Custom'], [true, 'Shadow']]);
  assert.equal(writeVariants(TEAM, { rotomwash: { variant: 'Shadow' } }).match(/Variant:/g).length, 2, 'replaces, never duplicates');
  assert.equal(writeVariants(TEAM, { nope: { variant: 'x' } }), TEAM);
  assert.ok(!writeVariants(TEAM, { garchomp: { variant: 'a\nEVs: 1 HP' } }).includes('\nEVs: 1 HP'), 'one line only');
});

test('core.importTeam: variants are checked against the catalog and kept in the export; battles ignore them', () => {
  const ok = core.importTeam(TEAM.replace('Variant: Custom', 'Variant: shadow'), { variants: CATALOG });
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(readVariants(ok.exported).map(v => v.variant), ['Shadow', 'shadow', null]);
  const bad = core.importTeam(TEAM, { variants: CATALOG });
  assert.match(bad.problems.join(), /Rotom-Wash: "Variant: Custom" needs content\/sprites\/rotomwash\.png/);
  assert.match(core.importTeam(TEAM.replace('Shadow', 'Glitter'), { variants: CATALOG }).problems.join(), /unknown sprite variant "Glitter" \(known: Shadow, Custom\)/);
  assert.match(core.importTeam(TEAM).problems.join(), /unknown sprite variant "Shadow"/, 'no catalog: every variant is unknown');
  const teams = core.battleTeams(TEAM, TEAM, 50);
  assert.equal(Teams.unpack(teams.p2)[0].shiny, true, 'shiny reaches the sim, so its details say "shiny"');
});

test('recolours: numbers only, ranges, reserved and duplicate names; filter clamps', () => {
  assert.deepEqual(checkRecolours(undefined), []);
  assert.deepEqual(checkRecolours(CATALOG.recolours), []);
  assert.match(checkRecolours({ frost: { name: 'Ice' }, ice: { name: 'Frost' } }).join(), /name "Frost" is another recolour's id/);
  const p = checkRecolours({ 'Bad Id': { name: 'X' }, a: { name: 'Shiny' }, b: { name: 'Dup' }, c: { name: 'dup', hue: 999 }, d: { name: 'D', filter: 'url(x)' }, e: 'x' }).join('\n');
  for (const re of [/"Bad Id": id must match/, /"a": "Shiny" is reserved/, /"c": name "dup" is used twice/, /"c": "hue" must be a number -180 to 180/, /"d": unknown field "filter"/, /"e": must be an object/]) assert.match(p, re);
  assert.deepEqual(checkRecolours([]), ['must be an object of recolours by id']);
  assert.equal(recolourFilter({ hue: -60, saturation: 60, brightness: 70 }), 'hue-rotate(-60deg) saturate(60%) brightness(70%)');
  assert.equal(recolourFilter({ hue: '1);x', saturation: 9999 }), 'hue-rotate(0deg) saturate(300%) brightness(100%)');
  assert.equal(rendererCss(CATALOG), `img[src$="${MARK}shadow"]{filter:hue-rotate(-60deg) saturate(60%) brightness(70%)}`);
  assert.deepEqual(resolveVariant('SHADOW', CATALOG), { kind: 'recolour', id: 'shadow', recolour: CATALOG.recolours.shadow });
  assert.deepEqual(resolveVariant('custom', CATALOG), { kind: 'custom' });
  assert.equal(resolveVariant('', CATALOG), null);
  assert.deepEqual(variantProblems('Garchomp\nVariant: Custom', CATALOG), []);
});

test('renderer sprite data: recolour marks the URL, custom swaps image and size (capped), shiny URL kept', () => {
  const sd = { url: 'https://cdn/sprites/ani-shiny/garchomp.gif', w: 96, h: 96, y: 4, pixelated: true, isFrontSprite: true };
  const rec = applyToSpriteData(sd, { variant: 'Shadow', id: 'garchomp' }, true, CATALOG, r => `/c/${r}`);
  assert.equal(rec.url, `https://cdn/sprites/ani-shiny/garchomp.gif${MARK}shadow`);
  assert.equal(applyToSpriteData(rec, { variant: 'Shadow', id: 'garchomp' }, true, CATALOG, String).url, rec.url, 'idempotent');
  const custom = applyToSpriteData(sd, { variant: 'Custom', id: 'garchompmega', setId: 'garchomp' }, false, CATALOG, r => `/c/${r}`);
  assert.deepEqual([custom.url, custom.w, custom.h], ['/c/sprites/garchomp.png', SPRITE_MAX_SIDE, SPRITE_MAX_SIDE / 2], 'a Mega without its own file uses its set\'s sprite; back uses front');
  assert.deepEqual(spriteBox(40, 60), { w: 40, h: 60 });
  assert.deepEqual(applyToSpriteData(sd, { variant: 'Custom', id: 'scizor' }, true, CATALOG, String), sd, 'no custom file: provider sprite');
  assert.equal(applyToSpriteData(sd, null, true, CATALOG, String), sd);
});

test('teambuilder sprite style: recolour moves the image into a filtered layer; custom replaces the URL', () => {
  const style = 'background-image:url(https://cdn/sprites/home-centered/garchomp.png);background-position:6px 7px;background-repeat:no-repeat;background-size:96px';
  const rec = applyToTeambuilderStyle(style, { variant: 'Shadow', id: 'garchomp' }, CATALOG, String);
  assert.match(rec, /--mgc-bg:url\(https:\/\/cdn\/sprites\/home-centered\/garchomp\.png\);--mgc-filter:hue-rotate\(-60deg\) saturate\(60%\) brightness\(70%\);background-image:none/);
  assert.match(rec, /background-position:6px 7px/);
  const cus = applyToTeambuilderStyle(style, { variant: 'Custom', id: 'garchomp' }, CATALOG, r => `/c/${r}`);
  assert.match(cus, /background-image:url\(\/c\/sprites\/garchomp\.png\)/);
  assert.match(cus, /background-size:96px 48px$/);
  assert.equal(applyToTeambuilderStyle(style, { variant: 'Nope', id: 'garchomp' }, CATALOG, String), style);
});

test('custom sprites in content/sprites/: species id names, -back, png/gif sizes, problems listed', () => {
  assert.equal(sniff(gif(10, 20)), 'gif');
  assert.deepEqual(imageSize(gif(10, 20)), { w: 10, h: 20 });
  assert.deepEqual(imageSize(sprite(30, 40).subarray(0, 32)), { w: 30, h: 40 });
  put('sprites/garchomp.png', sprite(120, 100));
  put('sprites/garchomp-back.gif', gif(80, 80));
  put('sprites/rotomwash.gif', gif(50, 60));
  let s = readContent(dir);
  assert.deepEqual(variantCatalog(s).catalog.sprites, {
    garchomp: { front: 'sprites/garchomp.png', back: 'sprites/garchomp-back.gif', w: 120, h: 100, bw: 80, bh: 80 },
    rotomwash: { front: 'sprites/rotomwash.gif', back: null, w: 50, h: 60, bw: null, bh: null },
  });
  put('sprites/notamon.png', sprite());
  put('sprites/scizor-back.png', sprite());
  put('sprites/mr-mime.png', sprite());
  put('sprites/fake.png', Buffer.from('text'));
  s = readContent(dir);
  const p = compile(s).problems.join('\n');
  assert.match(p, /sprites\/notamon\.png: name must be an upstream species id/);
  assert.match(p, /sprites\/mr-mime\.png: name must be an upstream species id/);
  assert.match(p, /sprites\/scizor-back\.png: back sprite without sprites\/scizor\.png/);
  assert.match(p, /sprites\/fake\.png: content is not a png file/);
});

test('compile: leader and starter variants checked; content.json carries the catalog', () => {
  put('sprites/garchomp.png', sprite());
  const s = readContent(dir);
  s.starterTeam = writeVariants(s.starterTeam, { garchomp: { variant: 'Custom', shiny: true }, scizor: { variant: 'Shadow' } });
  const gym = s.regions.find(r => r.data.id === 'shinobi').data.gyms.find(g => g.team === 'teams/shinobi/avenger.txt');
  s.teams[gym.team] = writeVariants(s.teams[gym.team], { arbok: { variant: 'Frost' } });
  const { problems, content } = compile(s);
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.keys(content.media.variants.recolours), ['shadow', 'frost', 'ember']);
  assert.ok(content.media.variants.sprites.garchomp);
  assert.match(content.regions.find(r => r.id === 'shinobi').gyms.find(g => g.id === gym.id).teamText, /Variant: Frost/);
  s.teams[gym.team] = writeVariants(s.teams[gym.team], { arbok: { variant: 'Plaid' } });
  assert.match(compile(s).problems.join(), /shinobi.*Arbok: unknown sprite variant "Plaid"/);
  s.variants = { x: { name: 'Shiny' } };
  assert.match(compile(s).problems.join(), /variants\.json "x": "Shiny" is reserved/);
});

test('admin: recolours saved to variants.json (validated), a recolour in use cannot go, sprite uploads replace by species', () => {
  const r = store.list();
  assert.equal(r.recolours.shadow.name, 'Shadow');
  assert.ok(r.media.variants.recolours.frost);
  const next = { ...r.recolours, glow: { name: 'Glow', hue: 40, saturation: 140, brightness: 125 } };
  assert.deepEqual(store.saveRecolours(next).changed, ['variants.json']);
  assert.equal(JSON.parse(fs.readFileSync(`${dir}/variants.json`, 'utf8')).glow.brightness, 125);
  assert.throws(() => store.saveRecolours({ ...next, bad: { name: 'Bad', hue: 'red' } }), e => e.status === 422 && /"hue" must be a number/.test(e.extra.problems.join()));
  // A leader team using Glow: removing Glow is refused (the team would no longer validate).
  const region = structuredClone(store.list().regions.find(x => x.id === 'shinobi'));
  const avenger = region.gyms.find(g => g.team === 'teams/shinobi/avenger.txt');
  avenger.teamText = writeVariants(avenger.teamText, { arbok: { variant: 'Glow' } });
  store.saveRegion('shinobi', region);
  const { glow, ...without } = next;
  assert.throws(() => store.saveRecolours(without), e => e.status === 422 && /Arbok: unknown sprite variant "Glow"/.test(e.extra.problems.join()));
  assert.deepEqual(store.validate('Arbok @ Black Sludge\nAbility: Intimidate\nVariant: Glow\nEVs: 252 Atk\n- Gunk Shot').problems, []);

  assert.equal(store.uploadMedia('sprites', 'arbok', b64(sprite(40, 40))).path, 'sprites/arbok.png');
  assert.equal(store.uploadMedia('sprites', 'arbok', b64(sprite(50, 50))).path, 'sprites/arbok.png', 'replaced, not arbok-2');
  assert.equal(store.list().media.variants.sprites.arbok.w, 50);
  assert.equal(store.uploadMedia('sprites', 'Arbok Back.png', b64(sprite(30, 30))).path, 'sprites/arbok-back.png');
  assert.throws(() => store.uploadMedia('sprites', 'notamon', b64(sprite())), e => e.status === 422 && /upstream species id/.test(e.message));
  assert.throws(() => store.uploadMedia('sprites', 'arbok', b64(trainerPng().subarray(0, 20))), e => e.status >= 400);
  assert.throws(() => store.uploadMedia('sprites', 'arbok', b64(Buffer.from('OggS\0\x02xxxxxxxxxxxx'))), e => e.status === 422 && /png\/gif/.test(e.message));
});

test('findSet: a battle Pokémon finds its set by name, through forme changes, Tera and team preview wildcards', () => {
  const sets = readVariants(`Kage (Greninja-Bond)\nVariant: Shadow\n\nOgerpon-Wellspring\nVariant: Frost\n\nUrshifu-Rapid-Strike\nVariant: Ember\n\nDarmanitan-Galar\nVariant: Shadow\n\nRotom-Wash\nVariant: Custom`);
  const sp = n => Dex.species.get(n);
  const find = (name, forme) => findSet(sets, name, forme, sp)?.id;
  assert.equal(find('Kage', 'Greninja-Ash'), 'greninjabond', 'nickname');
  assert.equal(find('Ogerpon', 'Ogerpon-Wellspring-Tera'), 'ogerponwellspring', 'un-nicknamed: the sim names it after the base species');
  assert.equal(find('X', 'Ogerpon-Wellspring-Tera'), 'ogerponwellspring', 'Tera forme changes from the set species');
  assert.equal(find('Y', 'Darmanitan-Galar-Zen'), 'darmanitangalar', 'Zen');
  assert.equal(find('Urshifu-*', 'Urshifu-*'), 'urshifurapidstrike', 'team preview wildcard');
  assert.equal(find('Rotom', 'Rotom-Wash'), 'rotomwash');
  assert.equal(find('Pikachu', 'Pikachu'), undefined);
  // Custom needs the set's own species file (no base-species fallback the renderer would not draw).
  assert.match(variantProblems('Rotom-Wash\nVariant: Custom', { recolours: {}, sprites: { rotom: { front: 'sprites/rotom.png' } } }).join(), /needs content\/sprites\/rotomwash/);
});

test('admin: a sprite upload rebuilds the game catalog and replaces the other format; broken variants.json can be fixed', () => {
  const out = path.join(dir, '..', `${path.basename(dir)}.json`);
  store.uploadMedia('sprites', 'arbok', b64(sprite(40, 40)));
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).media.variants.sprites.arbok.w, 40, 'game catalog rebuilt at once');
  store.uploadMedia('sprites', 'arbok', b64(gif(70, 70)));
  assert.equal(fs.existsSync(`${dir}/sprites/arbok.png`), false, 'png replaced by the gif');
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).media.variants.sprites.arbok.front, 'sprites/arbok.gif');
  fs.writeFileSync(`${dir}/variants.json`, '{ broken');
  assert.ok(Array.isArray(store.validate('Arbok @ Black Sludge\nAbility: Intimidate\nEVs: 252 Atk\n- Gunk Shot').problems), 'validation still answers');
  assert.deepEqual(store.saveRecolours({ shadow: { name: 'Shadow', hue: -60 } }).changed, ['variants.json']);
  assert.equal(JSON.parse(fs.readFileSync(`${dir}/variants.json`, 'utf8')).shadow.hue, -60);
});
