// Battle engine setup: Showdown's simulator with our own creature roster.
import { Dex } from 'pokemon-showdown/dist/sim/dex.js';
import { BattleStream, getPlayerStreams } from 'pokemon-showdown/dist/sim/battle-stream.js';
import { Teams } from 'pokemon-showdown/dist/sim/teams.js';
import { Pokedex } from './data/creatures.js';

const proto = Object.getPrototypeOf(Dex);
const origLoad = proto.loadDataFile;
proto.loadDataFile = function (basePath, dataType) {
  if (dataType === 'Pokedex') return Pokedex;
  if (dataType === 'FormatsData' || dataType === 'Learnsets' || dataType === 'PokemonGoData') return {};
  return origLoad.call(this, basePath, dataType);
};

export const FORMAT = 'gen9gymbattle';
export { Dex, BattleStream, getPlayerStreams, Teams };
