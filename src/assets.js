// Asset providers (public/config.json, ?assets=): shared by the game and the team editor frame.
/* global Dex, BattleSound */
// Provider roots follow the upstream layout (sprites/…, audio/…). fx (move animations, backdrops) always comes
// from the local copy of the upstream client build. Custom gym media (custom/…, copied from content/ by the build)
// never goes through the provider: it loads with every provider, "none" included.
import { CUSTOM_PREFIX } from './media.js';

/** { provider, root, base, audio }: where upstream sprites and audio come from for this page. */
export function assetContext(a = {}, params = new URLSearchParams(location.search), page = location.href) {
  const base = new URL('.', page).href; // the game page folder: custom/ and ps/ are relative to it
  const asked = params.get('assets') || a.provider || 'none';
  const roots = { none: `${base}ps/`, local: new URL(a.localPath || 'assets/', base).href, 'showdown-cdn': 'https://play.pokemonshowdown.com/' };
  const provider = roots[asked] ? asked : 'none';
  return { provider, root: roots[provider], base, audio: provider !== 'none' && a.audio !== false };
}

export function applyAssets(a = {}, params = new URLSearchParams(location.search)) {
  const ctx = assetContext(a, params);
  Dex.resourcePrefix = ctx.root;
  Dex.fxPrefix = `${ctx.base}ps/fx/`;
  // Upstream hardcodes https://<Config.routes.client>/ for audio; route it through the provider instead.
  if (window.BattleSound) BattleSound.getSound = function (url) {
    const custom = url.startsWith(CUSTOM_PREFIX);
    if ((!custom && !ctx.audio) || !window.HTMLAudioElement) return undefined;
    if (this.soundCache[url]) return this.soundCache[url];
    const sound = document.createElement('audio');
    sound.src = (custom ? ctx.base : ctx.root) + url;
    sound.loop = custom; // custom tracks have no loop points: the element loops the whole file
    sound.volume = this.effectVolume / 100;
    const play = sound.play.bind(sound);
    sound.play = () => play().catch(() => {}); // a missing or blocked file must not surface as a page error
    this.soundCache[url] = sound;
    return sound;
  };
  // Missing sprites (provider "none", or an incomplete local folder): hide the broken image, keep the battle going.
  // An image with data-fallback (trainer initials) swaps to it; type and category icons in tooltips carry alt text: show
  // it instead (e.g. "(Tera Electric)").
  document.addEventListener('error', e => {
    const img = e.target;
    if (img?.tagName !== 'IMG') return;
    if (img.dataset.fallback && img.getAttribute('src') !== img.dataset.fallback) img.src = img.dataset.fallback;
    else if (img.alt && img.closest('#tooltipwrapper')) {
      const label = document.createElement('span');
      label.className = 'img-alt';
      label.textContent = img.alt;
      img.replaceWith(label);
    } else img.style.visibility = 'hidden';
  }, true);
  document.documentElement.dataset.assets = ctx.provider;
  return ctx;
}
