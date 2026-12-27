// Writes src/data/moveinfo.json (type/category/power/accuracy/short desc) for the UI, so the page bundle stays small.
import fs from 'node:fs';
import PS from 'pokemon-showdown';
import { CREATURES, movepool, ITEMS } from './data/creatures.js';
const { Dex } = PS;
const moves = {};
for (const id of Object.keys(CREATURES)) for (const name of movepool(id)) {
  const m = Dex.moves.get(name);
  moves[name] = { type: m.type, cat: m.category, bp: m.basePower, acc: m.accuracy === true ? '—' : m.accuracy, desc: m.shortDesc };
}
const items = Object.fromEntries(ITEMS.map(i => [i, Dex.items.get(i).shortDesc]));
fs.writeFileSync(new URL('./data/moveinfo.json', import.meta.url), JSON.stringify({ moves, items }, null, 1) + '\n');
console.log(`moveinfo: ${Object.keys(moves).length} moves, ${ITEMS.length} items`);
