import * as esbuild from 'esbuild';
import fs from 'node:fs';

const PS = 'node_modules/pokemon-showdown/dist';
const dataTable = `{
  abilities: () => require("../data/abilities"),
  rulesets: () => require("../data/rulesets"),
  items: () => require("../data/items"),
  moves: () => require("../data/moves"),
  natures: () => require("../data/natures"),
  scripts: () => require("../data/scripts"),
  conditions: () => require("../data/conditions"),
  typechart: () => require("../data/typechart"),
}`;
const textTable = `{
  moves: () => require("../data/text/moves"),
  abilities: () => require("../data/text/abilities"),
  items: () => require("../data/text/items"),
  default: () => require("../data/text/default"),
}`;

const patches = {
  'sim/dex.js': src => src
    .replace('const dataObject = require(filePath);',
      `const __f = filePath.split("/").pop(); const __l = filePath.includes("/mods/") ? null : (${dataTable})[__f]; if (!__l) { const e = new Error("nf"); e.code = "MODULE_NOT_FOUND"; throw e; } const dataObject = __l();`)
    .replace('return require(`${DATA_DIR}/text/${name}`)[exportName];',
      `const __t = (${textTable})[name]; return __t ? __t()[exportName] : {};`)
    .replace('require(path.resolve(DATA_DIR, "aliases"))', '({ Aliases: {}, CompoundWordNames: [] })')
    .replace('fs.readdirSync(MODS_DIR)', '[]')
    .replace('const DATA_DIR = path.resolve(__dirname, "../data");', 'const DATA_DIR = "/ps/data";')
    .replace('const MODS_DIR = path.resolve(DATA_DIR, "./mods");', 'const MODS_DIR = "/ps/data/mods";'),
  'sim/dex-formats.js': src => src
    .replace(/customFormats = require\(`\$\{__dirname\}\/\.\.\/config\/custom-formats`\)\.Formats;/, 'throw Object.assign(new Error("nf"), { code: "MODULE_NOT_FOUND" });')
    .replace("require(`${__dirname}/../config/formats`).Formats", `require(${JSON.stringify(process.cwd() + "/src/formats.js")}).Formats`),
  'sim/battle-stream.js': src => src
    .replace('require("../lib")', '({ Streams: require("../lib/streams"), Utils: require("../lib/utils") })'),
  'sim/teams.js': src => src
    .replace(/getGenerator\(format, seed = null\) \{[\s\S]*?return new TeamGenerator\(format, seed\);\n  \}/, 'getGenerator() { throw new Error("random teams disabled"); }'),
};

const psPatch = {
  name: 'ps-browser',
  setup(build) {
    build.onLoad({ filter: /pokemon-showdown[\\/]dist[\\/].*\.js$/ }, args => {
      const rel = args.path.split('/dist/')[1];
      let src = fs.readFileSync(args.path, 'utf8');
      if (patches[rel]) {
        const out = patches[rel](src);
        if (out === src) throw new Error('patch had no effect: ' + rel);
        src = out;
      }
      return { contents: src, loader: 'js', resolveDir: args.path.replace(/\/[^/]*$/, '') };
    });
  },
};

const opts = {
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', sourcemap: true,
  plugins: [psPatch],
  alias: { fs: './shims/empty.js', path: './shims/empty.js', 'node:util': './shims/node-util.js', 'node:crypto': './shims/empty.js' },
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
};
const entries = process.argv.slice(2);
await esbuild.build({ ...opts, entryPoints: entries.length ? entries : ['src/worker.js', 'src/main.js'], outdir: 'public/build' });
