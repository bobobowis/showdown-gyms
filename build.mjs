// Builds the static site in public/:
//  - public/build/worker.js: the pinned upstream simulator (stock data) + gym AI, bundled for a Web Worker.
//  - public/build/main.js:   our app shell.
//  - public/build/content.json: regions, gyms and leader teams compiled from content/ (see scripts/content.mjs).
//  - public/ps/:             the upstream battle renderer, data, styles and fx, copied from the client build.
// Run `npm run upstream` first (fetches and builds the pinned upstream commits into vendor/).
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const SERVER = path.resolve('vendor/pokemon-showdown');
const CLIENT = path.resolve('vendor/pokemon-showdown-client/play.pokemonshowdown.com');
for (const p of [`${SERVER}/dist/sim/dex.js`, `${CLIENT}/js/battle.js`]) {
  if (!fs.existsSync(p)) { console.error(`missing ${p}: run npm run upstream`); process.exit(1); }
}

// The sim loads its data with dynamic require(path). Browsers have no filesystem, so map each data file to a
// static require esbuild can bundle. The generation and side-game mods below are included because the validator checks
// past-generation learnsets and abilities through them; other mods and random-team generators are not bundled.
const DATA_FILES = ['abilities', 'rulesets', 'formats-data', 'items', 'learnsets', 'moves', 'natures', 'pokedex',
  'scripts', 'conditions', 'typechart', 'pokemongo'];
const TEXT_FILES = ['abilities', 'items', 'moves', 'pokedex', 'default'];
const MODS = ['gen1', 'gen2', 'gen3', 'gen4', 'gen5', 'gen5bw1', 'gen6', 'gen7', 'gen7letsgo', 'gen8', 'gen8bdsp', 'gen8dlc1',
  'gen8legends', 'gen9dlc1', 'gen9predlc'];
const table = (files, dir) => `{${files.map(f => `${JSON.stringify(f)}: () => require("${dir}/${f}")`).join(',')}}`;
const dataTable = `{${[
  ...DATA_FILES.map(f => `${JSON.stringify(`/ps/data/${f}`)}: () => require("../data/${f}")`),
  ...MODS.flatMap(m => fs.readdirSync(`${SERVER}/dist/data/mods/${m}`).filter(f => f.endsWith('.js')).map(f => f.slice(0, -3))
    .map(f => `${JSON.stringify(`/ps/data/mods/${m}/${f}`)}: () => require("../data/mods/${m}/${f}")`)),
].join(',')}}`;
const notFound = 'Object.assign(new Error("not bundled"), { code: "MODULE_NOT_FOUND" })';

const patches = {
  'sim/dex.js': src => src
    .replace('const dataObject = require(filePath);',
      `const __l = (${dataTable})[filePath]; if (!__l) throw ${notFound}; const dataObject = __l();`)
    .replace('const exported = require(path.resolve(DATA_DIR, "aliases"));', 'const exported = require("../data/aliases");')
    .replace('for (const mod of fs.readdirSync(MODS_DIR)) {', `for (const mod of ${JSON.stringify(MODS)}) {`)
    .replace('const DATA_DIR = path.resolve(__dirname, "../data");', 'const DATA_DIR = "/ps/data";')
    .replace('const MODS_DIR = path.resolve(DATA_DIR, "./mods");', 'const MODS_DIR = "/ps/data/mods";'),
  'sim/dex-text.js': src => src
    .replace('require.resolve(filePath);', `if (!(${table(TEXT_FILES, '../data/text')})[name]) throw ${notFound};`)
    .replace('return require(filePath)[exportName];', `return (${table(TEXT_FILES, '../data/text')})[name]()[exportName];`),
  'sim/dex-formats.js': src => src
    .replace('customFormats = require(`${__dirname}/../config/custom-formats`).Formats;',
      `throw ${notFound};`)
    .replace('let Formats = require(`${__dirname}/../config/formats`).Formats;', `let Formats = require(${JSON.stringify(path.resolve("src/sim/custom-formats.cjs"))}).Formats;`),
  'sim/battle-stream.js': src => src
    .replace('var import_lib = require("../lib");', 'var import_lib = { Streams: require("../lib/streams"), Utils: require("../lib/utils") };'),
  'sim/teams.js': src => src
    .replace(/getGenerator\(format, seed = null\) \{[\s\S]*?return new TeamGenerator\(format, seed\);\n  \}/,
      'getGenerator() { throw new Error("random teams are not bundled"); }'),
};

const psPatch = {
  name: 'ps-browser',
  setup(build) {
    build.onLoad({ filter: /pokemon-showdown[\\/]dist[\\/].*\.js$/ }, args => {
      const rel = args.path.split('/dist/')[1];
      let src = fs.readFileSync(args.path, 'utf8');
      if (patches[rel]) {
        const out = patches[rel](src);
        if (out === src) throw new Error('upstream patch had no effect: ' + rel);
        for (const needle of ['readdirSync(MODS_DIR)', 'require(filePath)', 'config/formats`', 'require("../lib")']) {
          if (out.includes(needle)) throw new Error(`upstream patch incomplete in ${rel}: ${needle}`);
        }
        src = out;
      }
      return { contents: src, loader: 'js', resolveDir: path.dirname(args.path) };
    });
  },
};

const entries = process.argv.slice(2);
await esbuild.build({
  bundle: true, minify: !process.env.NOMINIFY, format: 'esm', platform: 'browser', target: 'es2022', sourcemap: true, logLevel: 'warning',
  plugins: [psPatch],
  alias: {
    'ps-sim': `${SERVER}/dist/sim`,
    fs: './shims/empty.cjs', path: './shims/path.cjs', 'node:util': './shims/node-util.cjs', 'node:crypto': './shims/empty.cjs',
  },
  define: { 'process.env.NODE_ENV': '"production"', __dirname: '"/ps/sim"' },
  entryPoints: entries.length ? entries : { 'sim/worker': 'src/sim/worker.js', main: 'src/main.js', 'teambuilder-frame': 'src/teambuilder/frame.js', 'team-embed': 'src/teambuilder/embed.js', 'media-kit': 'src/media-kit.js' },
  outdir: 'public/build',
});
// Globals for the upstream team editor: a classic script that must run before ps/js/battle-team-editor.js.
await esbuild.build({
  bundle: true, minify: !process.env.NOMINIFY, format: 'iife', platform: 'browser', target: 'es2022', logLevel: 'warning',
  entryPoints: ['src/teambuilder/ps-shim.js'], outfile: 'public/build/ps-shim.js',
});

// Upstream renderer: copy what the replay page loads (see docs/ARCHITECTURE-AUDIT.md §2), nothing else.
const out = 'public/ps';
fs.rmSync(out, { recursive: true, force: true });
const copy = (rel) => fs.cpSync(`${CLIENT}/${rel}`, `${out}/${rel}`, { recursive: true });
for (const f of ['lib/jquery-1.11.0.min.js', 'lib/html-sanitizer-minified.js', 'battle-sound.js', 'battledata.js',
  'battle-tooltips.js', 'battle.js']) copy(`js/${f}`);
for (const f of ['pokedex.js', 'moves.js', 'abilities.js', 'items.js', 'graphics.js', 'typechart.js']) copy(`data/${f}`);
for (const f of ['battle.css', 'battle-log.css']) copy(`style/${f}`);
copy('fx');
// Upstream teambuilder team editor (public/teambuilder.html): what teams.pokemonshowdown.com loads for it, plus the
// search and learnset tables that editing (not only viewing) needs.
for (const f of ['lib/preact.min.js', 'miniedit.js', 'battle-dex-search.js', 'battle-searchresults.js',
  'battle-team-editor.js']) copy(`js/${f}`);
for (const f of ['aliases.js', 'search-index.js', 'teambuilder-tables.js', 'text/en.js']) copy(`data/${f}`);
for (const f of ['client2.css', 'battle-search.css', 'utilichart.css', 'teambuilder.css', 'font-awesome.css']) copy(`style/${f}`);
for (const d of ['style/font', 'style/fonts']) if (fs.existsSync(`${CLIENT}/${d}`)) copy(d);
fs.copyFileSync(`${CLIENT}/../LICENSE`, `${out}/LICENSE-client.txt`);
fs.copyFileSync(`${SERVER}/LICENSE`, `${out}/LICENSE-server.txt`);
fs.copyFileSync('LICENSE', 'public/LICENSE.txt');
const pins = JSON.parse(fs.readFileSync('upstream.json', 'utf8'));
fs.writeFileSync(`${out}/UPSTREAM.json`, JSON.stringify(pins, null, 1) + '\n');
console.log(`renderer copied to ${out}/ (client ${pins.client.sha.slice(0, 9)}, server ${pins.server.sha.slice(0, 9)})`);
