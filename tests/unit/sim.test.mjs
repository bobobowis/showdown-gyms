// Upstream sim checks: stock dex, Showdown team import/export, validation, and that every gym is winnable/playable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Dex, Teams, BattleStream, getPlayerStreams, core, FORMAT } from '../../scripts/sim-node.mjs';
import { chooseAction } from '../../src/sim/ai.js';

const starter = fs.readFileSync('content/starter-team.txt', 'utf8');

test('uses the stock upstream Pokédex, moves and learnsets', () => {
  assert.ok(Dex.species.all().length > 1400, 'full species list');
  assert.equal(Dex.species.get('Pikachu').num, 25);
  assert.deepEqual(Dex.species.get('Garchomp').types, ['Dragon', 'Ground']);
  assert.equal(Dex.moves.get('Earthquake').basePower, 100);
  assert.ok(Dex.species.getLearnsetData('pikachu').learnset.volttackle);
  assert.equal(core.format.id, FORMAT);
});

test('imports a Showdown export and round-trips it', () => {
  const r = core.importTeam(starter);
  assert.equal(r.ok, true, r.problems.join('\n'));
  assert.deepEqual(r.species, ['Garchomp', 'Rotom-Wash', 'Scizor', 'Volcarona', 'Togekiss', 'Tyranitar']);
  const again = core.importTeam(r.exported);
  assert.equal(again.exported, r.exported);
  assert.deepEqual(Teams.import(r.exported)[0].moves, ['Earthquake', 'Dragon Claw', 'Stone Edge', 'Swords Dance']);
});

test('rejects illegal and unreadable teams with upstream validator messages', () => {
  const bad = core.importTeam('Pikachu @ Light Ball\nAbility: Static\nEVs: 252 Atk\n- Spore');
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.some(p => p.includes("can't learn Spore")), bad.problems.join('\n'));
  assert.equal(core.importTeam('hello').ok, false);
  assert.equal(core.importTeam('').ok, false);
});

test('content compiles: every leader team is legal in the game format', () => {
  const out = execFileSync(process.execPath, ['scripts/content.mjs'], { encoding: 'utf8' });
  assert.match(out, /content ok: 5 regions, 15 gyms/);
  const content = JSON.parse(fs.readFileSync('public/build/content.json', 'utf8'));
  for (const r of content.regions) {
    assert.ok(r.gyms.length >= 3, `${r.id} has several gyms`);
    for (const g of r.gyms) assert.ok(g.species.length >= 3 && g.species.every(s => Dex.species.get(s).exists), g.id);
  }
});

async function playOut(leaderText, level, seed) {
  const teams = core.battleTeams(starter, leaderText, level);
  const bs = new BattleStream();
  const s = getPlayerStreams(bs);
  const drive = async (stream) => {
    for await (const chunk of stream) {
      for (const line of chunk.split('\n')) {
        if (!line.startsWith('|request|')) continue;
        const req = JSON.parse(line.slice(9));
        if (req.wait) continue;
        // chooseAction plays side 2; mirror the battle for side 1 by swapping sides around the call.
        const side = req.side.id;
        if (side === 'p2') stream.write(chooseAction(bs.battle, req));
        else stream.write('default');
      }
    }
  };
  drive(s.p1); drive(s.p2);
  s.omniscient.write(`>start ${JSON.stringify({ formatid: FORMAT, seed })}
>player p1 ${JSON.stringify({ name: 'Player', team: teams.p1 })}
>player p2 ${JSON.stringify({ name: 'Leader', team: teams.p2 })}`);
  let log = '';
  for await (const chunk of s.omniscient) { log += chunk; if (/^\|(win\||tie$)/m.test(chunk)) break; }
  return { log, battle: bs.battle };
}

test('gym levels: player capped, leader uses its Level line or the gym level', () => {
  const unpack = packed => Teams.unpack(packed).map(s => s.level);
  const t = core.battleTeams(starter, 'Pikachu @ Light Ball\nAbility: Static\nLevel: 30\nEVs: 252 Atk\n- Thunderbolt\n\nRaichu\nAbility: Static\nEVs: 252 SpA\n- Thunderbolt', 45);
  assert.deepEqual(unpack(t.p1), [45, 45, 45, 45, 45, 45]);
  assert.deepEqual(unpack(t.p2), [30, 45]);
});

test('every gym battle runs to completion on the upstream sim with the leader AI', async () => {
  const content = JSON.parse(fs.readFileSync('public/build/content.json', 'utf8'));
  for (const g of content.regions.flatMap(r => r.gyms)) {
    const { log, battle } = await playOut(g.teamText, g.level, [1, 2, 3, 4]);
    assert.ok(battle.ended, `${g.id} ended`);
    assert.match(log, /\|turn\|1\b/, `${g.id} played turns:\n${log.slice(-600)}`);
    assert.ok(!/\|error\|/.test(log), `${g.id} had no rejected choices`);
    assert.ok(battle.p1.pokemon.every(p => p.level === g.level), `${g.id} player capped at L${g.level}`);
    assert.ok(battle.p2.pokemon.every(p => p.level === g.level), `${g.id} leader at L${g.level}`);
  }
});
