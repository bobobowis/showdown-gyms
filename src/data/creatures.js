// Original creature roster. Every creature here is invented for this game.
// stats: hp/atk/def/spa/spd/spe. moves/abilities reuse the engine's generic mechanics.
const C = (num, name, types, s, ability, moves, item = 'Leftovers') => ({
  num, name, types, ability, moves, item,
  baseStats: { hp: s[0], atk: s[1], def: s[2], spa: s[3], spd: s[4], spe: s[5] },
});

export const CREATURES = {
  emberfox:    C(3001, 'Emberfox',    ['Fire'],             [65, 70, 60, 100, 70, 105], 'Blaze',        ['Flamethrower', 'Air Slash', 'Will-O-Wisp', 'Quick Attack'], 'Life Orb'),
  rillotter:   C(3002, 'Rillotter',   ['Water'],            [85, 90, 80, 70, 80, 75],   'Torrent',      ['Waterfall', 'Ice Fang', 'Aqua Jet', 'Bulk Up']),
  sproutle:    C(3003, 'Sproutle',    ['Grass', 'Fairy'],   [80, 60, 85, 90, 95, 60],   'Overgrow',     ['Giga Drain', 'Moonblast', 'Synthesis', 'Leech Seed']),
  voltwing:    C(3004, 'Voltwing',    ['Electric', 'Flying'], [70, 65, 65, 105, 70, 110], 'Static',     ['Thunderbolt', 'Hurricane', 'Thunder Wave', 'Roost'], 'Life Orb'),
  brawlgor:    C(3005, 'Brawlgor',    ['Fighting'],         [90, 115, 80, 50, 70, 75],  'Guts',         ['Close Combat', 'Rock Slide', 'Bulk Up', 'Mach Punch'], 'Sitrus Berry'),
  gloomwisp:   C(3006, 'Gloomwisp',   ['Ghost', 'Poison'],  [65, 55, 70, 105, 85, 100], 'Levitate',     ['Shadow Ball', 'Sludge Bomb', 'Toxic', 'Protect']),
  duneshell:   C(3007, 'Duneshell',   ['Ground', 'Rock'],   [80, 95, 120, 45, 70, 40],  'Sand Stream',  ['Earthquake', 'Stone Edge', 'Stealth Rock', 'Protect']),
  sandwraith:  C(3008, 'Sandwraith',  ['Ground', 'Ghost'],  [75, 105, 85, 70, 80, 90],  'Sand Force',   ['Earthquake', 'Shadow Claw', 'Swords Dance', 'Shadow Sneak'], 'Life Orb'),
  quartzling:  C(3009, 'Quartzling',  ['Rock', 'Bug'],      [70, 100, 110, 40, 70, 60], 'Sturdy',       ['Rock Slide', 'X-Scissor', 'Rock Polish', 'Iron Defense']),
  kilnox:      C(3010, 'Kilnox',      ['Fire', 'Fighting'], [85, 110, 75, 80, 75, 85],  'Iron Fist',    ['Fire Punch', 'Drain Punch', 'Thunder Punch', 'Bulk Up']),
  titanfist:   C(3011, 'Titanfist',   ['Fighting', 'Steel'], [95, 125, 100, 50, 80, 60], 'Inner Focus', ['Close Combat', 'Iron Head', 'Bullet Punch', 'Swords Dance'], 'Sitrus Berry'),
  gustkit:     C(3012, 'Gustkit',     ['Normal', 'Flying'], [75, 90, 65, 60, 65, 110],  'Intimidate',   ['Brave Bird', 'Body Slam', 'U-turn', 'Roost']),
  reefjaw:     C(3013, 'Reefjaw',     ['Water', 'Dark'],    [80, 115, 70, 65, 65, 100], 'Rough Skin',   ['Liquidation', 'Crunch', 'Aqua Jet', 'Swords Dance'], 'Life Orb'),
  coralith:    C(3014, 'Coralith',    ['Water', 'Fairy'],   [100, 60, 90, 100, 110, 65], 'Swift Swim',  ['Scald', 'Moonblast', 'Calm Mind', 'Recover']),
  frostmaw:    C(3015, 'Frostmaw',    ['Ice', 'Dark'],      [85, 110, 75, 70, 75, 95],  'Thick Fat',    ['Icicle Crash', 'Knock Off', 'Ice Shard', 'Swords Dance']),
  coglord:     C(3016, 'Coglord',     ['Steel', 'Psychic'], [80, 70, 115, 100, 100, 55], 'Clear Body',  ['Flash Cannon', 'Psychic', 'Calm Mind', 'Recover']),
  hexmonarch:  C(3017, 'Hexmonarch',  ['Steel', 'Dark'],    [100, 95, 110, 110, 100, 75], 'Pressure',   ['Flash Cannon', 'Dark Pulse', 'Nasty Plot', 'Aura Sphere'], 'Life Orb'),
  thornback:   C(3018, 'Thornback',   ['Grass', 'Ground'],  [95, 110, 100, 60, 75, 60], 'Overgrow',     ['Wood Hammer', 'Earthquake', 'Swords Dance', 'Synthesis']),
  stormdrake:  C(3019, 'Stormdrake',  ['Dragon', 'Electric'], [90, 100, 85, 110, 85, 100], 'Pressure', ['Dragon Pulse', 'Thunderbolt', 'Flamethrower', 'Roost'], 'Life Orb'),
  lumenmoth:   C(3020, 'Lumenmoth',   ['Bug', 'Psychic'],   [75, 50, 70, 110, 100, 105], 'Levitate',    ['Bug Buzz', 'Psychic', 'Quiver Dance', 'Energy Ball']),
};

const POOLS = {
 'emberfox': [
  'Fire Blast',
  'Overheat',
  'Dazzling Gleam',
  'Nasty Plot',
  'Protect',
  'U-turn'
 ],
 'rillotter': [
  'Liquidation',
  'Close Combat',
  'Knock Off',
  'Swords Dance',
  'Protect',
  'Scald'
 ],
 'sproutle': [
  'Energy Ball',
  'Dazzling Gleam',
  'Calm Mind',
  'Toxic',
  'Protect',
  'Earth Power'
 ],
 'voltwing': [
  'Air Slash',
  'Volt Switch',
  'Heat Wave',
  'Nasty Plot',
  'Protect',
  'U-turn'
 ],
 'brawlgor': [
  'Drain Punch',
  'Knock Off',
  'Ice Punch',
  'Swords Dance',
  'Protect',
  'Stone Edge'
 ],
 'gloomwisp': [
  'Will-O-Wisp',
  'Nasty Plot',
  'Energy Ball',
  'Thunderbolt',
  'Hex',
  'Pain Split'
 ],
 'duneshell': [
  'Rock Slide',
  'Iron Head',
  'Swords Dance',
  'Rapid Spin',
  'Body Press',
  'Iron Defense'
 ],
 'sandwraith': [
  'Stone Edge',
  'Poltergeist',
  'Knock Off',
  'Protect',
  'Will-O-Wisp',
  'Rock Slide'
 ],
 'quartzling': [
  'Stone Edge',
  'U-turn',
  'Swords Dance',
  'Earthquake',
  'Stealth Rock',
  'Protect'
 ],
 'kilnox': [
  'Flare Blitz',
  'Close Combat',
  'Mach Punch',
  'Swords Dance',
  'Protect',
  'Will-O-Wisp'
 ],
 'titanfist': [
  'Drain Punch',
  'Heavy Slam',
  'Stone Edge',
  'Protect',
  'Bulk Up',
  'Ice Punch'
 ],
 'gustkit': [
  'Double-Edge',
  'Close Combat',
  'Quick Attack',
  'Swords Dance',
  'Protect',
  'Facade'
 ],
 'reefjaw': [
  'Waterfall',
  'Ice Fang',
  'Psychic Fangs',
  'Protect',
  'Knock Off',
  'Earthquake'
 ],
 'coralith': [
  'Surf',
  'Ice Beam',
  'Dazzling Gleam',
  'Toxic',
  'Protect',
  'Psyshock'
 ],
 'frostmaw': [
  'Ice Punch',
  'Crunch',
  'Earthquake',
  'Protect',
  'Sucker Punch',
  'Play Rough'
 ],
 'coglord': [
  'Psyshock',
  'Shadow Ball',
  'Iron Defense',
  'Stealth Rock',
  'Protect',
  'Trick Room'
 ],
 'hexmonarch': [
  'Focus Blast',
  'Sludge Bomb',
  'Thunderbolt',
  'Protect',
  'Recover',
  'Calm Mind'
 ],
 'thornback': [
  'Seed Bomb',
  'Stone Edge',
  'Leech Seed',
  'Protect',
  'Bulk Up',
  'Knock Off'
 ],
 'stormdrake': [
  'Draco Meteor',
  'Volt Switch',
  'Hurricane',
  'Protect',
  'Calm Mind',
  'Earth Power'
 ],
 'lumenmoth': [
  'Moonblast',
  'Giga Drain',
  'Sleep Powder',
  'Protect',
  'U-turn',
  'Shadow Ball'
 ]
};

export const movepool = (id) => [...new Set([...CREATURES[id].moves, ...POOLS[id]])];
export const ITEMS = ['Leftovers', 'Life Orb', 'Sitrus Berry', 'Choice Band', 'Choice Specs', 'Choice Scarf', 'Focus Sash', 'Assault Vest', 'Expert Belt', 'Rocky Helmet'];

export const STARTERS = ['emberfox', 'rillotter', 'sproutle', 'voltwing', 'brawlgor', 'gloomwisp'];

// Engine Pokedex entries (what the battle simulator reads).
export const Pokedex = Object.fromEntries(Object.entries(CREATURES).map(([id, c]) => [id, {
  num: c.num, name: c.name, types: c.types, baseStats: c.baseStats,
  abilities: { 0: c.ability }, heightm: 1, weightkg: 50,
}]));

// entry: creature id, or { id, moves, item } from the teambuilder.
export function makeSet(entry, level) {
  const id = typeof entry === 'string' ? entry : entry.id;
  const c = { ...CREATURES[id], ...(typeof entry === 'object' ? { moves: entry.moves ?? CREATURES[id].moves, item: entry.item ?? CREATURES[id].item } : {}) };
  const ev = 84;
  return {
    name: c.name, species: c.name, item: c.item, ability: c.ability, moves: c.moves,
    nature: 'Hardy', level, gender: '',
    evs: { hp: ev, atk: ev, def: ev, spa: ev, spd: ev, spe: ev },
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
  };
}
