// Fetches and builds the pinned upstream server (sim + data) and client (battle renderer) into vendor/.
// Usage: node scripts/upstream.mjs [--force]
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const pins = JSON.parse(fs.readFileSync('upstream.json', 'utf8'));
const force = process.argv.includes('--force');
const sh = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });
const head = dir => { try { return execSync('git rev-parse HEAD', { cwd: dir }).toString().trim(); } catch { return null; } };

function checkout(dir, { repo, sha }) {
  if (!force && head(dir) === sha) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  sh('git init -q', dir);
  sh(`git remote add origin ${repo}`, dir);
  sh(`git fetch -q --depth 1 origin ${sha}`, dir);
  sh('git checkout -q FETCH_HEAD', dir);
  return true;
}

fs.mkdirSync('vendor', { recursive: true });
const server = 'vendor/pokemon-showdown';
const client = 'vendor/pokemon-showdown-client';
if (checkout(server, pins.server) || !fs.existsSync(`${server}/dist/sim`)) {
  sh('npm install --no-audit --no-fund', server);
  sh('node build', server);
}
if (checkout(client, pins.client) || !fs.existsSync(`${client}/play.pokemonshowdown.com/js/battle.js`)) {
  // The client's data build reads the server from caches/pokemon-showdown: point it at our pinned checkout.
  fs.mkdirSync(`${client}/caches`, { recursive: true });
  fs.rmSync(`${client}/caches/pokemon-showdown`, { recursive: true, force: true });
  fs.symlinkSync('../../pokemon-showdown', `${client}/caches/pokemon-showdown`);
  sh('npm install --ignore-scripts --no-audit --no-fund', client);
  sh('node build full --no-update', client);
}
// The game format goes through the sim's own custom-formats hook, so Node tools and tests see it too.
fs.copyFileSync('src/sim/custom-formats.cjs', `${server}/dist/config/custom-formats.js`);
console.log(`upstream ready: server ${head(server).slice(0, 9)}, client ${head(client).slice(0, 9)}`);
