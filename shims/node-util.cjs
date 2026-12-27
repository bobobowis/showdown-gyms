// Browser stand-in for the parts of node:util the sim uses.
function isDeepStrictEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => isDeepStrictEqual(v, b[i]));
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.hasOwn(b, k) && isDeepStrictEqual(a[k], b[k]));
}
module.exports = { inspect: { custom: Symbol.for('nodejs.util.inspect.custom') }, isDeepStrictEqual };
