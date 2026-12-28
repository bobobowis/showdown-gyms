// Gym media on the Node side: upstream catalogs (trainer sprite names, battle music tracks) read from the pinned client
// build, checks of custom files in content/{trainers,badges,music}/, and the copy into public/custom/ for the static site.
import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_KINDS, MEDIA_FILE } from '../src/media.js';

const CLIENT_JS = path.resolve(import.meta.dirname, '../vendor/pokemon-showdown-client/play.pokemonshowdown.com/js');

/** Upstream trainer sprite names: the values of the client's BattleAvatarNumbers (the avatars Showdown offers). */
export function upstreamTrainers(clientJs = CLIENT_JS) {
  const src = fs.readFileSync(`${clientJs}/battledata.js`, 'utf8');
  const start = src.indexOf('var BattleAvatarNumbers={');
  const end = src.indexOf('};', start);
  if (start < 0 || end < 0) throw new Error('upstream battledata.js has no BattleAvatarNumbers table');
  const names = [...new Set([...src.slice(start, end).matchAll(/:\s*'([a-z0-9-]+)'/g)].map(m => m[1]))].sort();
  if (names.length < 100) throw new Error(`upstream BattleAvatarNumbers parse found only ${names.length} names`);
  return names;
}

/** Upstream battle music: id → [loopstart, loopend] (ms), from BattleScene.setBgm's loadBgm table. */
export function upstreamTracks(clientJs = CLIENT_JS) {
  const src = fs.readFileSync(`${clientJs}/battle-animations.js`, 'utf8');
  const tracks = {};
  for (const m of src.matchAll(/loadBgm\('audio\/([a-z0-9-]+)\.mp3',\s*(\d+),\s*(\d+)/g)) tracks[m[1]] = [Number(m[2]), Number(m[3])];
  if (Object.keys(tracks).length < 10) throw new Error(`upstream setBgm parse found only ${Object.keys(tracks).length} tracks`);
  return tracks;
}

let cached = null;
/** Both catalogs, read once per process. */
export const catalogs = () => (cached ??= { trainers: upstreamTrainers(), tracks: upstreamTracks() });

/** Detects the file type from its first bytes. */
export function sniff(head) {
  const b = Buffer.from(head);
  const ascii = (o, s) => b.subarray(o, o + s.length).toString('latin1') === s;
  if (b[0] === 0x89 && ascii(1, 'PNG')) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'webp';
  if (ascii(0, 'GIF87a') || ascii(0, 'GIF89a')) return 'gif';
  if (ascii(0, 'OggS')) return 'ogg';
  if (ascii(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
  return null;
}
const sameType = (ext, type) => (ext === 'jpeg' ? 'jpg' : ext) === type;

/** Pixel size of a PNG or GIF from its first 24 bytes, or null. */
export function imageSize(head) {
  const b = Buffer.from(head);
  const t = sniff(b);
  if (t === 'png' && b.length >= 24 && b.subarray(12, 16).toString('latin1') === 'IHDR') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (t === 'gif' && b.length >= 10) return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  return null;
}

/** Problems of one custom file given its path, size and first bytes; [] when fine. */
export function checkMediaFile(rel, kind, { size, head }) {
  const m = MEDIA_FILE.exec(rel);
  if (!m || m[1] !== kind) return [`${rel}: must be ${kind}/<name>.<ext> with name in a-z 0-9 -`];
  const spec = MEDIA_KINDS[kind];
  if (!spec.exts.includes(m[3])) return [`${rel}: ${kind} must be ${spec.exts.join('/')}`];
  if (size > spec.maxBytes) return [`${rel}: ${Math.ceil(size / 1024)} KB is over the ${spec.maxBytes / 1024} KB limit`];
  if (!size) return [`${rel}: file is empty`];
  if (!sameType(m[3], sniff(head))) return [`${rel}: content is not a ${m[3]} file`];
  if (kind === 'sprites') {
    const d = imageSize(head);
    if (!d || !d.w || !d.h || d.w > 1024 || d.h > 1024) return [`${rel}: sprite must be 1-1024 px on each side`];
  }
  return [];
}

/** Lists content/{trainers,badges,music}/ as { 'trainers/x.png': { size, head } }. Missing folders are fine. */
export function readMedia(dir) {
  const media = {};
  for (const kind of Object.keys(MEDIA_KINDS)) {
    const d = `${dir}/${kind}`;
    if (!fs.existsSync(d)) continue;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (!e.isFile() || e.name.startsWith('.')) continue;
      const p = `${d}/${e.name}`;
      const fd = fs.openSync(p, 'r');
      const head = Buffer.alloc(32);
      try { fs.readSync(fd, head, 0, 32, 0); } finally { fs.closeSync(fd); }
      media[`${kind}/${e.name}`] = { size: fs.statSync(p).size, head };
    }
  }
  return media;
}

/** Copies every valid custom file into <publicDir>/custom/<kind>/ (stale copies removed). Returns the copied paths. */
export function copyMedia(dir, publicDir) {
  const out = `${publicDir}/custom`;
  fs.rmSync(out, { recursive: true, force: true });
  const copied = [];
  for (const [rel, info] of Object.entries(readMedia(dir))) {
    if (checkMediaFile(rel, rel.split('/')[0], info).length) continue;
    fs.mkdirSync(path.dirname(`${out}/${rel}`), { recursive: true });
    fs.copyFileSync(`${dir}/${rel}`, `${out}/${rel}`);
    copied.push(rel);
  }
  return copied;
}
