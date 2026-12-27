// Minimal POSIX path for the sim's module-level path computations in the browser (no filesystem is touched).
function normalize(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop(); else out.push(part);
  }
  return '/' + out.join('/');
}
const resolve = (...parts) => normalize(parts.reduce((acc, p) => (p.startsWith('/') ? p : `${acc}/${p}`), '/'));
const join = (...parts) => normalize(parts.join('/'));
const dirname = p => normalize(p + '/..');
const basename = (p, ext) => { const b = p.split('/').filter(Boolean).pop() || ''; return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; };
const extname = p => { const b = basename(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; };
module.exports = { resolve, join, dirname, basename, extname, normalize, sep: '/' };
