import PS from 'pokemon-showdown';
import { CREATURES, movepool, ITEMS } from './data/creatures.js';
import { REGION } from './data/region.js';
const { Dex } = PS;
let bad = 0;
const fail = (...a) => { console.log(...a); bad++; };
for (const [id, c] of Object.entries(CREATURES)) {
  for (const m of movepool(id)) if (!Dex.moves.get(m).exists) fail('bad move', c.name, m);
  if (!Dex.abilities.get(c.ability).exists) fail('bad ability', c.name, c.ability);
  if (!Dex.items.get(c.item).exists) fail('bad item', c.name, c.item);
}
for (const i of ITEMS) if (!Dex.items.get(i).exists) fail('bad item', i);
for (const g of REGION.gyms) for (const id of [...g.team, ...g.unlocks]) if (!CREATURES[id]) fail('gym', g.id, 'unknown creature', id);
console.log(bad ? `${bad} problems` : 'data ok');
process.exit(bad ? 1 : 0);
