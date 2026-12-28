// Media fixtures generated in the tests (original, no third-party art or audio): small PNGs drawn pixel by pixel and
// audio files that carry a valid container header (enough for type checks and for the browser to request them).
import zlib from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

/** RGBA PNG of size w×h; pixel(x, y) returns [r, g, b, a]. */
export function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A trainer figure: head and body in one colour on transparent, size×size px. */
export const trainerPng = ([r, g, b] = [200, 60, 60], size = 80) => png(size, size, (px, py) => {
  const x = px * 80 / size, y = py * 80 / size;
  const head = (x - 40) ** 2 + (y - 22) ** 2 < 12 ** 2;
  const body = y > 36 && y < 76 && Math.abs(x - 40) < 6 + (y - 36) * 0.45;
  return head || body ? [r, g, b, 255] : [0, 0, 0, 0];
});

/** A ring badge in one colour. */
export const badgePng = ([r, g, b] = [230, 180, 30]) => png(64, 64, (x, y) => {
  const d = Math.hypot(x - 32, y - 32);
  return d < 28 && d > 14 ? [r, g, b, 255] : d <= 14 ? [255, 255, 255, 200] : [0, 0, 0, 0];
});

/** Bytes that sniff as Ogg (an Ogg page header) followed by padding. */
export const oggBytes = (size = 2048) => Buffer.concat([Buffer.from('OggS\0\x02', 'latin1'), Buffer.alloc(size - 6)]);
/** Bytes that sniff as MP3 (an ID3v2 tag header) followed by padding. */
export const mp3Bytes = (size = 2048) => Buffer.concat([Buffer.from('ID3\x04\0\0\0\0\0\0', 'latin1'), Buffer.alloc(size - 10)]);

/**
 * An original monster stand-in (blob body, eyes, two-tone belly) for sprite tests, size×size px. `[r, g, b]` is the body
 * colour, so a recolour or a "shiny" fixture is visible in screenshots. No game art.
 */
export const monsterPng = ([r, g, b] = [70, 150, 230], size = 96) => png(size, size, (px, py) => {
  const x = px * 96 / size, y = py * 96 / size;
  const body = ((x - 48) / 34) ** 2 + ((y - 56) / 30) ** 2 < 1;
  const ear = (Math.abs(x - 30) < 7 || Math.abs(x - 66) < 7) && y > 14 && y < 34 + 0 * x && y > 14 + Math.abs(x - 48) * 0.1;
  const eye = (x - 38) ** 2 + (y - 48) ** 2 < 16 || (x - 58) ** 2 + (y - 48) ** 2 < 16;
  const belly = ((x - 48) / 18) ** 2 + ((y - 66) / 14) ** 2 < 1;
  if (eye) return [20, 20, 30, 255];
  if (belly) return [250, 235, 200, 255];
  if (body || ear) return [r, g, b, 255];
  return [0, 0, 0, 0];
});
