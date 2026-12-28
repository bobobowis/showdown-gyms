// Gym media shared by the game, the admin and the content compiler (pure: no DOM, no globals).
// A gym's trainer sprite and battle music are either an upstream Showdown name ("cynthia", "bw-trainer"), loaded through
// the asset provider, or a custom file under content/ ("trainers/itachi.png", "music/theme.ogg"), which always loads.
// Its badge is a custom image ("badges/leaf.png") or a generated one: an original SVG shape in the region colour.

export const MEDIA_KINDS = {
  trainers: { exts: ['png', 'jpg', 'jpeg', 'webp'], maxBytes: 512 * 1024 },
  badges: { exts: ['png', 'jpg', 'jpeg', 'webp'], maxBytes: 512 * 1024 },
  music: { exts: ['mp3', 'ogg'], maxBytes: 8 * 1024 * 1024 },
  // Custom monster sprites (src/variants.js): sprites/<species id>.png|gif, optional sprites/<species id>-back.png|gif.
  sprites: { exts: ['png', 'gif'], maxBytes: 512 * 1024 },
};
/** A custom media path: `<kind>/<name>.<ext>`, name in [a-z0-9-]. */
export const MEDIA_FILE = /^(trainers|badges|music|sprites)\/([a-z0-9][a-z0-9-]{0,63})\.([a-z0-9]{3,4})$/;
/** Where the build (and the admin server) serve content/<kind>/ files from, relative to the game page. */
export const CUSTOM_PREFIX = 'custom/';

const CUSTOM_LOOP_END = 3600 * 1000;
export const isCustom = v => typeof v === 'string' && v.includes('.');

/** Generated badge shapes (original artwork: simple geometry). */
export const BADGE_SHAPES = ['circle', 'hexagon', 'star', 'diamond', 'shield', 'octagon', 'triangle', 'drop', 'bolt', 'crescent'];
const SHAPE_PATHS = {
  circle: '<circle cx="32" cy="32" r="26"/>',
  hexagon: '<polygon points="32,5 55,18.5 55,45.5 32,59 9,45.5 9,18.5"/>',
  star: '<polygon points="32,4 39.5,23 60,24 44,37 49.5,57 32,46 14.5,57 20,37 4,24 24.5,23"/>',
  diamond: '<polygon points="32,3 58,32 32,61 6,32"/>',
  shield: '<path d="M32 4 L56 12 V30 C56 46 45 55 32 60 C19 55 8 46 8 30 V12 Z"/>',
  octagon: '<polygon points="21,5 43,5 59,21 59,43 43,59 21,59 5,43 5,21"/>',
  triangle: '<polygon points="32,5 60,56 4,56"/>',
  drop: '<path d="M32 4 C44 20 54 32 54 42 A22 22 0 0 1 10 42 C10 32 20 20 32 4 Z"/>',
  bolt: '<polygon points="38,3 12,36 29,36 24,61 52,26 35,26"/>',
  crescent: '<path d="M40 5 A28 28 0 1 0 59 40 A22 22 0 1 1 40 5 Z"/>',
};

/** Shape of a generated badge: the gym's `badgeShape` if set, else one derived from its id (stable across builds). */
export function badgeShapeFor(gym) {
  if (BADGE_SHAPES.includes(gym?.badgeShape)) return gym.badgeShape;
  let h = 0;
  for (const c of String(gym?.id ?? '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return BADGE_SHAPES[h % BADGE_SHAPES.length];
}

const svgUri = svg => `data:image/svg+xml;base64,${b64(svg)}`;
const b64 = s => (typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, 'utf8').toString('base64'));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeColor = c => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#4f8cff');

/** Generated badge: region colour, gym shape, a light rim. Base64 data URI, safe inside url(…) and src="…". */
export function badgeSvg(shape, color) {
  const body = SHAPE_PATHS[shape] || SHAPE_PATHS.circle;
  const c = safeColor(color);
  return svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`
    + `<g fill="${c}" stroke="#fff" stroke-width="3" stroke-linejoin="round">${body}</g>`
    + `<g fill="#fff" opacity=".35" transform="translate(32 32) scale(.42) translate(-32 -32)">${body}</g></svg>`);
}

/** Initials of a name ("Itachi Uchiha" → "IU"). */
export const initials = name => (String(name || '?').match(/[\p{L}\p{N}]+/gu) || ['?']).slice(0, 2).map(w => [...w][0].toUpperCase()).join(''); // first code point of each word, never half a surrogate pair

/** Trainer stand-in: initials on the region colour. Base64 data URI. */
export function initialsSvg(name, color) {
  const c = safeColor(color);
  return svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="${c}"/>`
    + `<text x="40" y="52" font-family="system-ui,sans-serif" font-size="32" font-weight="700" fill="#fff" text-anchor="middle">${esc(initials(name))}</text></svg>`);
}

/**
 * Resolves media URLs against an asset context { provider, root, base, audio } (src/assets.js assetContext()).
 * Every URL returned is percent-safe for url(…) in an inline style.
 */
export function mediaUrls(ctx) {
  const custom = rel => `${ctx.base}${CUSTOM_PREFIX}${rel.split('/').map(encodeURIComponent).join('/')}`;
  return {
    /** Trainer sprite URL, or null when it can only be shown as initials. */
    trainer(value) {
      if (!value) return null;
      if (isCustom(value)) return custom(value);
      if (ctx.provider === 'none') return null;
      return `${ctx.root}sprites/trainers/${encodeURIComponent(value)}.png`;
    },
    /** Sprite or initials, always a URL. */
    trainerOrInitials(value, name, color) { return this.trainer(value) || initialsSvg(name, color); },
    badge(gym, color) { return gym?.badgeImage ? custom(gym.badgeImage) : badgeSvg(badgeShapeFor(gym), color); },
    /** Battle music as BattleSound.loadBgm arguments { url, loopstart, loopend, custom } or null (provider default). */
    music(value, tracks = {}) {
      if (!value) return null;
      // The audio element loops a custom file itself (assets.js). BattleBGM still schedules a check at loopend - position:
      // a finite hour keeps that timer idle (0 would spin it every millisecond).
      if (isCustom(value)) return { url: `${CUSTOM_PREFIX}${value}`, loopstart: 0, loopend: CUSTOM_LOOP_END, custom: true };
      const t = tracks[value];
      return t ? { url: `audio/${value}.mp3`, loopstart: t[0], loopend: t[1], custom: false } : null;
    },
  };
}
