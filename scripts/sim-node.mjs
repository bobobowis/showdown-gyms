// The pinned upstream sim for Node tools and tests (the browser gets the same code bundled by build.mjs).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const dist = `${root}/vendor/pokemon-showdown/dist`;
if (!fs.existsSync(`${dist}/sim/dex.js`)) throw new Error('vendor/pokemon-showdown missing: run npm run upstream');
fs.copyFileSync(`${root}/src/sim/custom-formats.cjs`, `${dist}/config/custom-formats.js`);
const req = createRequire(`${root}/package.json`);
export const { Dex } = req(`${dist}/sim/dex.js`);
export const { Teams } = req(`${dist}/sim/teams.js`);
export const { TeamValidator } = req(`${dist}/sim/team-validator.js`);
export const { BattleStream, getPlayerStreams } = req(`${dist}/sim/battle-stream.js`);
export const { createCore, FORMAT } = await import(`${root}/src/sim/core.js`);
export const core = createCore({ Dex, Teams, TeamValidator });
