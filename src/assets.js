// Asset providers (public/config.json, ?assets=): shared by the game and the team editor frame.
/* global Dex, BattleSound */
// Provider roots follow the upstream layout (sprites/…, audio/…). fx (move animations, backdrops) always comes
// from the local copy of the upstream client build.
export function applyAssets(a = {}, params = new URLSearchParams(location.search)) {
  const base = new URL('.', location.href).href;
  const provider = params.get('assets') || a.provider || 'none';
  const roots = { none: `${base}ps/`, local: new URL(a.localPath || 'assets/', base).href, 'showdown-cdn': 'https://play.pokemonshowdown.com/' };
  const root = roots[provider] || roots.none;
  Dex.resourcePrefix = root;
  Dex.fxPrefix = `${base}ps/fx/`;
  const audio = provider !== 'none' && a.audio !== false;
  // Upstream hardcodes https://<Config.routes.client>/ for audio; route it through the provider instead.
  if (window.BattleSound) BattleSound.getSound = function (url) {
    if (!audio || !window.HTMLAudioElement) return undefined;
    if (this.soundCache[url]) return this.soundCache[url];
    const sound = document.createElement('audio');
    sound.src = root + url;
    sound.volume = this.effectVolume / 100;
    const play = sound.play.bind(sound);
    sound.play = () => play().catch(() => {}); // a missing or blocked file must not surface as a page error
    this.soundCache[url] = sound;
    return sound;
  };
  // Missing sprites (provider "none", or an incomplete local folder): hide the broken image, keep the battle going.
  // Type and category icons in tooltips carry alt text: show it instead (e.g. "(Tera Electric)").
  document.addEventListener('error', e => {
    const img = e.target;
    if (img?.tagName !== 'IMG') return;
    if (img.alt && img.closest('#tooltipwrapper')) {
      const label = document.createElement('span');
      label.className = 'img-alt';
      label.textContent = img.alt;
      img.replaceWith(label);
    } else img.style.visibility = 'hidden';
  }, true);
  document.documentElement.dataset.assets = provider;
}
