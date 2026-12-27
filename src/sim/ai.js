// Gym leader AI: picks the move with the best expected value, switches on bad matchups.
// Uses the battle's own dex (battle.dex), so it runs unchanged in the worker and in Node tests.
let Dex = null;

const rand = (battle) => battle.prng.random();

function effectiveness(moveType, defender) {
  if (!Dex.getImmunity(moveType, defender.getTypes())) return 0;
  return 2 ** Dex.getEffectiveness(moveType, defender.getTypes());
}

function damageScore(attacker, defender, move) {
  if (move.category === 'Status') return 0;
  const bp = move.basePower || (move.id === 'knockoff' ? 65 : 60);
  const physical = move.category === 'Physical';
  const atk = attacker.getStat(physical ? 'atk' : 'spa', false, true);
  const def = defender.getStat(physical ? 'def' : 'spd', false, true);
  const stab = attacker.getTypes().includes(move.type) ? 1.5 : 1;
  const acc = move.accuracy === true ? 1 : move.accuracy / 100;
  const prio = move.priority > 0 && defender.hp / defender.maxhp < 0.25 ? 1.5 : 1;
  return bp * (atk / def) * stab * effectiveness(move.type, defender) * acc * prio;
}

function statusScore(self, foe, move, battle) {
  const hpFrac = self.hp / self.maxhp;
  if (move.heal || ['roost', 'recover', 'synthesis'].includes(move.id)) return hpFrac < 0.5 ? 140 : 0;
  if (move.boosts && move.target === 'self') {
    const already = Object.values(self.boosts).reduce((a, b) => a + b, 0);
    return hpFrac > 0.7 && already < 2 ? 90 : 0;
  }
  if (move.status) return foe.status ? 0 : (Dex.getImmunity(move.status, foe) ? 70 : 0);
  if (move.id === 'leechseed') return foe.volatiles.leechseed || foe.hasType('Grass') ? 0 : 60;
  if (move.id === 'stealthrock') return battle.sides[0].sideConditions.stealthrock ? 0 : 65;
  if (move.id === 'protect') return 15;
  return 20;
}

function bestMoveValue(attacker, defender) {
  let best = 0;
  for (const slot of attacker.moveSlots) best = Math.max(best, damageScore(attacker, defender, Dex.moves.get(slot.id)));
  return best;
}

function matchup(mon, foe) {
  return bestMoveValue(mon, foe) - 0.6 * bestMoveValue(foe, mon);
}

export function chooseAction(battle, request) {
  Dex = battle.dex;
  if (request.teamPreview) return 'default';
  const side = battle.sides[1];
  const foe = battle.sides[0].active[0];
  const self = side.active[0];
  const bench = side.pokemon.map((p, i) => ({ p, i })).filter(({ p }) => !p.fainted && !p.isActive);

  if (request.forceSwitch) {
    bench.sort((a, b) => matchup(b.p, foe) - matchup(a.p, foe));
    return `switch ${bench[0].i + 1}`;
  }

  const moves = request.active[0].moves;
  const options = moves.map((m, i) => {
    if (m.disabled || m.pp === 0) return null;
    const move = Dex.moves.get(m.id);
    const score = move.category === 'Status' ? statusScore(self, foe, move, battle) : damageScore(self, foe, move);
    return { choice: `move ${i + 1}`, score: score * (0.85 + 0.3 * rand(battle)) };
  }).filter(Boolean);
  options.sort((a, b) => b.score - a.score);

  const trapped = request.active[0].trapped;
  if (!trapped && bench.length) {
    const here = matchup(self, foe);
    const alt = bench.map(({ p, i }) => ({ i, m: matchup(p, foe) })).sort((a, b) => b.m - a.m)[0];
    if (here < 0 && alt.m > here + 60 && rand(battle) < 0.5) return `switch ${alt.i + 1}`;
  }
  const pick = options[0]?.choice ?? 'move 1';
  return request.active[0].canMegaEvo ? `${pick} mega` : pick;
}
