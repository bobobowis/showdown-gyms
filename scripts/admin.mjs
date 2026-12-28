// Local content editor: `npm run admin` → http://127.0.0.1:4813/admin (PORT= to change).
// Serves the game from public/ and an /admin UI (admin/, never copied into public/, so the static deploy has no
// admin) plus a JSON API that edits content/regions/*.json, content/teams/**.txt and content/starter-team.txt, and
// uploads gym media and monster sprites into content/{trainers,badges,music,sprites}/ (served to the game at /custom/…,
// as the build copies them) and edits the sprite recolours in content/variants.json.
// Every save rebuilds the whole content in memory, checks it like `npm run content` (schema + upstream
// TeamValidator) and writes files only when there are no problems, then rewrites public/build/content.json.
// Binds to 127.0.0.1 only and refuses requests whose Host or Origin is not this server.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ROOT, CONTENT_DIR, OUT_FILE, FX_DIR, ID, readContent, compile, writeContent, writeBuild, checkTeam, backdrops,
  teamPath, sortRegions, GYM_MEDIA_KEYS, validMedia, variantCatalog,
} from './content-lib.mjs';
import { catalogs, checkMediaFile, sniff, copyMedia } from './media-lib.mjs';
import { MEDIA_KINDS, BADGE_SHAPES } from '../src/media.js';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.webp': 'image/webp', '.ogg': 'audio/ogg',
};
const MAX_BODY = 2 * 1024 * 1024;
const MAX_UPLOAD_BODY = Math.ceil(MEDIA_KINDS.music.maxBytes * 4 / 3) + 4096; // base64 JSON of the largest media file
const REGION_FIELDS = ['id', 'name', 'inspiredBy', 'color', 'backdrop', 'requires', 'blurb']; // order is set by the server only
const GYM_FIELDS = ['id', 'leader', 'title', 'badge', 'level', 'requires', 'boss', 'intro', 'win', 'lose', ...GYM_MEDIA_KEYS];

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

/** Object with `next`'s values, keys in `prev`'s order first (so unchanged files stay byte-identical), then `canonical`. */
function keyOrder(prev, next, canonical) {
  const out = {};
  for (const k of [...Object.keys(prev || {}), ...canonical]) if (next[k] !== undefined && !(k in out)) out[k] = next[k];
  return out;
}

/** Keeps the known fields of a region from the UI; team paths come from ids, order only from the server. */
function cleanRegion(input, order, prev) {
  const next = {};
  for (const k of REGION_FIELDS) if (input[k] !== undefined) next[k] = input[k];
  if (order !== undefined) next.order = order;
  if (next.requires) next.requires = { badges: input.requires.badges };
  next.gyms = (input.gyms || []).map(g => {
    const gym = {};
    for (const k of GYM_FIELDS) if (g[k] !== undefined) gym[k] = g[k];
    if (!gym.boss) delete gym.boss;
    for (const k of GYM_MEDIA_KEYS) if (gym[k] === '' || gym[k] === null) delete gym[k]; // unset = field absent
    gym.team = teamPath(input.id, g.id);
    return keyOrder(prev?.gyms?.find(p => p.id === g.id), gym, [...GYM_FIELDS, 'team']);
  });
  return keyOrder(prev, next, ['id', 'order', ...REGION_FIELDS.slice(1), 'gyms']);
}

/**
 * Content operations on a directory. Each one builds the next state, compiles it and writes only if it is clean.
 * Returns { ok: true, changed } or throws HttpError(422) with { problems, teamProblems }.
 */
export function createStore({
  contentDir = CONTENT_DIR, outFile = OUT_FILE, fxDir = FX_DIR,
  // The static game (npm run serve) reads custom media from public/custom/: saves keep it in step, by default only when
  // this admin writes the real public/ build (tests redirect outFile and must not touch it).
  mediaPublicDir = path.resolve(outFile) === OUT_FILE ? path.dirname(path.dirname(OUT_FILE)) : null,
} = {}) {
  const load = () => {
    const s = readContent(contentDir);
    if (s.parseErrors.length) throw new HttpError(500, 'content has unreadable files', { problems: s.parseErrors });
    return s;
  };
  function commit(next, teamProblems = {}) {
    const { problems, content } = compile(next, { fxDir });
    if (problems.length || Object.keys(teamProblems).length) {
      throw new HttpError(422, 'not saved: fix the problems below', { problems, teamProblems });
    }
    const changed = writeContent(next, contentDir);
    writeBuild(content, outFile);
    if (mediaPublicDir) copyMedia(contentDir, mediaPublicDir);
    return { ok: true, changed };
  }
  const requireId = (id, what) => { if (typeof id !== 'string' || !ID.test(id)) throw new HttpError(400, `${what} id must match [a-z0-9-]+`); };

  return {
    list() {
      const s = readContent(contentDir); // unreadable region files are listed as problems, not fatal
      return {
        problems: s.parseErrors,
        regions: sortRegions(s.regions.map(r => r.data)).map(r => ({
          ...r, gyms: r.gyms.map(g => ({ ...g, teamText: s.teams[g.team] ?? '' })),
        })),
        starterTeam: s.starterTeam,
        backdrops: backdrops(fxDir),
        media: { ...catalogs(), custom: validMedia(s.media), badgeShapes: BADGE_SHAPES, kinds: MEDIA_KINDS, variants: variantCatalog(s).catalog },
        recolours: s.variants || {},
      };
    },
    /**
     * Writes an uploaded media file into content/<kind>/ under a name derived from `name` (a-z 0-9 -) and the file's
     * detected type. Same bytes as an existing file: that file is reused; a different file with the name gets -2, -3….
     * Nothing references it until a region is saved with it. Returns { ok, path }.
     * A sprite (kind sprites) is named after its species and replaces the file of that name: it applies at once.
     */
    uploadMedia(kind, name, data) {
      if (!MEDIA_KINDS[kind]) throw new HttpError(400, `kind must be one of ${Object.keys(MEDIA_KINDS).join(', ')}`);
      if (typeof data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new HttpError(400, 'data must be base64');
      const bytes = Buffer.from(data, 'base64');
      const type = sniff(bytes.subarray(0, 32));
      const exts = MEDIA_KINDS[kind].exts;
      if (!type || !exts.includes(type)) throw new HttpError(422, `not saved: ${kind} must be ${exts.join('/')} (this file is ${type || 'of an unknown type'})`);
      const stem = String(name ?? '').split(/[\\/]/).pop().toLowerCase().replace(/\.[^.]*$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || kind.replace(/s$/, '');
      const dir = `${contentDir}/${kind}`;
      let rel;
      for (let n = 1; kind !== 'sprites' || n === 1; n++) {
        rel = `${kind}/${stem}${n > 1 ? `-${n}` : ''}.${type}`;
        const p = `${contentDir}/${rel}`;
        if (!fs.existsSync(p)) break;
        if (fs.readFileSync(p).equals(bytes)) return { ok: true, path: rel, reused: true };
        if (kind === 'sprites') break; // replaced below
      }
      const problems = checkMediaFile(rel, kind, { size: bytes.length, head: bytes.subarray(0, 32) });
      if (kind === 'sprites' && !problems.length) {
        const s = readContent(contentDir);
        const { problems: sp } = variantCatalog({ ...s, media: { ...s.media, [rel]: { size: bytes.length, head: bytes.subarray(0, 32) } } });
        problems.push(...sp.filter(p => p.startsWith(`${rel}:`)));
      }
      if (problems.length) throw new HttpError(422, `not saved: ${problems.join('; ')}`, { problems });
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${contentDir}/${rel}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, `${contentDir}/${rel}`);
      if (kind === 'sprites') {
        // One file per sprite: the same sprite in the other format would win or lose silently, so it goes.
        const base = rel.replace(/\.[a-z]+$/, '');
        for (const ext of MEDIA_KINDS.sprites.exts) if (ext !== type) fs.rmSync(`${contentDir}/${base}.${ext}`, { force: true });
        // Used at once (sets pick it by species): rebuild the game's catalog and its public/custom copy now.
        const { problems, content } = compile(readContent(contentDir), { fxDir });
        if (!problems.length) { writeBuild(content, outFile); if (mediaPublicDir) copyMedia(contentDir, mediaPublicDir); }
      }
      return { ok: true, path: rel };
    },
    // Reads what parses: an unreadable file elsewhere must not stop team checks (list() shows it as a problem).
    validate(text) { return checkTeam(String(text ?? ''), variantCatalog(readContent(contentDir)).catalog); },
    /** Replaces the sprite recolours (content/variants.json); refused when a team uses a recolour that would go. */
    saveRecolours(recolours) {
      if (!recolours || typeof recolours !== 'object' || Array.isArray(recolours)) throw new HttpError(400, 'recolours must be an object');
      // A broken variants.json is what this replaces, so its parse error does not block the save.
      const s = readContent(contentDir);
      return commit({ ...s, parseErrors: s.parseErrors.filter(p => !p.startsWith('variants.json')), variants: recolours });
    },
    /** Creates (create = true) or replaces a region with its gyms and their team texts (gym.teamText). */
    saveRegion(id, input, { create = false } = {}) {
      requireId(id, 'region');
      if (!input || typeof input !== 'object' || input.id !== id) throw new HttpError(400, 'body.id must equal the region id in the URL');
      if (!Array.isArray(input.gyms)) throw new HttpError(400, 'gyms must be an array');
      const s = load();
      const idx = s.regions.findIndex(r => r.data.id === id);
      if (create && idx >= 0) throw new HttpError(409, `region ${id} already exists`);
      if (!create && idx < 0) throw new HttpError(404, `region ${id} not found`);
      const teamProblems = {};
      const teams = { ...s.teams };
      input.gyms.forEach((g, i) => {
        requireId(g?.id, `gyms[${i}]`);
        const text = String(g.teamText ?? '');
        const t = checkTeam(text, variantCatalog(s).catalog);
        if (!t.ok) teamProblems[g.id] = t.problems;
        teams[teamPath(id, g.id)] = text.replace(/\r\n/g, '\n').trimEnd() + '\n';
      });
      const prevOrder = idx >= 0 ? s.regions[idx].data.order : undefined;
      const maxOrder = Math.max(-1, ...s.regions.map(r => (Number.isInteger(r.data.order) ? r.data.order : -1)));
      const anyOrder = s.regions.some(r => Number.isInteger(r.data.order));
      const order = create ? (anyOrder ? maxOrder + 1 : undefined) : prevOrder;
      const entry = { file: `${id}.json`, data: cleanRegion(input, order, idx >= 0 ? s.regions[idx].data : null) };
      const regions = [...s.regions];
      if (idx >= 0) regions[idx] = entry; else regions.push(entry);
      return commit({ ...s, regions, teams }, teamProblems);
    },
    removeRegion(id) {
      requireId(id, 'region');
      const s = load();
      if (!s.regions.some(r => r.data.id === id)) throw new HttpError(404, `region ${id} not found`);
      return commit({ ...s, regions: s.regions.filter(r => r.data.id !== id) });
    },
    /** Sets the game order of all regions; ids must list every region once. */
    reorderRegions(ids) {
      const s = load();
      const have = s.regions.map(r => r.data.id).sort();
      if (!Array.isArray(ids) || JSON.stringify([...ids].sort()) !== JSON.stringify(have)) {
        throw new HttpError(400, 'ids must list every region exactly once');
      }
      const regions = s.regions.map(r => ({ ...r, data: keyOrder(r.data, { ...r.data, order: ids.indexOf(r.data.id) }, ['id', 'order']) }));
      return commit({ ...s, regions });
    },
    saveStarter(text) {
      const s = load();
      const t = checkTeam(String(text ?? ''), variantCatalog(s).catalog);
      if (!t.ok) throw new HttpError(422, 'not saved: fix the problems below', { problems: t.problems });
      return commit({ ...s, starterTeam: String(text).replace(/\r\n/g, '\n').trimEnd() + '\n' });
    },
    rebuild() {
      const { problems, content } = compile(load(), { fxDir });
      if (!problems.length) writeBuild(content, outFile);
      return problems;
    },
  };
}

function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > max) { reject(new HttpError(413, `body too large (max ${Math.floor(max / 1024)} KB)`)); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'body must be JSON')); }
    });
    req.on('error', reject);
  });
}

/** Resolves a URL path inside a directory, or null if it escapes it. */
function inside(dir, urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return null; }
  const p = path.join(dir, path.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, ''));
  return p === dir || p.startsWith(dir + path.sep) ? p : null;
}

export function createAdminServer({
  contentDir = CONTENT_DIR, outFile = OUT_FILE, fxDir = FX_DIR, publicDir = `${ROOT}/public`, adminDir = `${ROOT}/admin`,
} = {}) {
  const store = createStore({ contentDir, outFile, fxDir });
  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const file = (res, p) => {
    if (!p || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404, { 'content-type': MIME['.txt'] }); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(p).pipe(res);
  };

  const server = http.createServer(async (req, res) => {
    try {
      const port = server.address().port;
      const allowed = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
      if (!allowed.has(req.headers.host)) throw new HttpError(403, 'admin is local-only: open it at http://127.0.0.1:' + port);
      const url = new URL(req.url, `http://${req.headers.host}`);
      const p = url.pathname;

      if (p.startsWith('/api/')) {
        const write = req.method !== 'GET';
        if (write) {
          const origin = req.headers.origin;
          if (origin && !allowed.has(origin.replace(/^https?:\/\//, ''))) throw new HttpError(403, 'cross-origin write refused');
          if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new HttpError(415, 'send application/json');
        }
        const body = write ? await readBody(req, p === '/api/media' ? MAX_UPLOAD_BODY : MAX_BODY) : null;
        const m = /^\/api\/regions\/([^/]+)$/.exec(p);
        if (req.method === 'GET' && p === '/api/content') return json(res, 200, store.list());
        if (req.method === 'POST' && p === '/api/validate') return json(res, 200, store.validate(body.text));
        if (req.method === 'POST' && p === '/api/regions/order') return json(res, 200, store.reorderRegions(body.ids));
        if (req.method === 'POST' && p === '/api/regions') return json(res, 201, store.saveRegion(body.id, body, { create: true }));
        if (req.method === 'PUT' && m) return json(res, 200, store.saveRegion(decodeURIComponent(m[1]), body));
        if (req.method === 'DELETE' && m) return json(res, 200, store.removeRegion(decodeURIComponent(m[1])));
        if (req.method === 'PUT' && p === '/api/starter') return json(res, 200, store.saveStarter(body.text));
        if (req.method === 'POST' && p === '/api/media') return json(res, 201, store.uploadMedia(body.kind, body.name, body.data));
        if (req.method === 'PUT' && p === '/api/recolours') return json(res, 200, store.saveRecolours(body.recolours));
        throw new HttpError(404, 'no such endpoint');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method not allowed');
      if (p === '/admin') { res.writeHead(302, { location: '/admin/' }); return res.end(); }
      if (p.startsWith('/admin/')) return file(res, inside(adminDir, p.slice('/admin/'.length) || 'index.html'));
      if (p === '/build/content.json') return file(res, outFile);
      // Custom gym media straight from content/ (the static build serves its copy in public/custom/).
      const media = /^\/custom\/(trainers|badges|music|sprites)\/([^/]+)$/.exec(p);
      if (media) return file(res, inside(`${contentDir}/${media[1]}`, media[2]));
      if (p.startsWith('/custom/')) return file(res, null);
      return file(res, inside(publicDir, p.endsWith('/') ? `${p}index.html` : p));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      json(res, status, { ok: false, error: e.message, ...(e.extra || {}) });
    }
  });
  return { server, store };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const port = Number(process.env.PORT || 4813);
  const opts = {};
  if (process.env.CONTENT_DIR) opts.contentDir = path.resolve(process.env.CONTENT_DIR);
  if (process.env.OUT_FILE) opts.outFile = path.resolve(process.env.OUT_FILE);
  if (!fs.existsSync(`${ROOT}/public/build/main.js`)) console.warn('public/build/main.js missing: run npm run build so the game can load');
  const { server, store } = createAdminServer(opts);
  let problems;
  try { problems = store.rebuild(); } catch (e) { problems = e.extra?.problems || [e.message]; }
  if (problems.length) console.warn(`content has ${problems.length} problem(s); fix them before saving (the admin lists them):\n  ${problems.join('\n  ')}`);
  server.listen(port, '127.0.0.1', () => {
    const { port: p } = server.address();
    console.log(`admin: http://127.0.0.1:${p}/admin  game: http://127.0.0.1:${p}/  (local only; edits content/)`);
  });
}
