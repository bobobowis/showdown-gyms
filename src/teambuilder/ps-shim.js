// Globals the upstream team editor (play.pokemonshowdown.com/src/battle-team-editor.tsx) expects from the full
// Showdown client, which we do not load. The editor guards `window.PS` itself; these cover the rest.
// PSIcon is a port of teams.pokemonshowdown.com/src/utils.tsx (AGPL-3.0, same as this app).
/* global preact, Dex, toID */

// A plain constructor, not a class: the compiled upstream subclasses call PSModel.call(this).
function PSModel() { this.subscriptions = []; }
PSModel.prototype.subscribe = function (listener) {
  const sub = { listener, unsubscribe: () => { this.subscriptions = this.subscriptions.filter(s => s !== sub); } };
  this.subscriptions.push(sub);
  return sub;
};
PSModel.prototype.subscribeAndRun = function (listener, value) { const sub = this.subscribe(listener); listener(value); return sub; };
PSModel.prototype.update = function (value) { for (const sub of this.subscriptions) sub.listener(value); };
window.PSModel = PSModel;

window.PSView = {
  hasTapped: false,
  useContentEditable: () => !/iPad|iPhone|iPod|Android/.test(navigator.userAgent),
  prefersReducedMotion: () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  politeFocus(elem, polite = true) {
    try { elem?.focus({ preventScroll: polite }); } catch { elem?.focus(); }
  },
};

// No Showdown account here: the "import from your server teams" button fails quietly.
window.PSLoginServer = { query: () => Promise.reject(new Error('Not connected to a Showdown login server')) };

const h = (...args) => preact.h(...args);
window.PSIcon = class PSIcon extends preact.Component {
  render() {
    const p = this.props;
    if (p.pokemon) return h('span', { class: 'picon', style: { background: Dex.getPokemonIcon(p.pokemon).replace('background:', '') } });
    if (p.item) return h('span', { className: 'itemicon', style: { background: Dex.getItemIcon(p.item).replace('background:', '') } });
    if (p.type) {
      const type = Dex.types.get(p.type).name || '???';
      return h('img', {
        src: `${Dex.resourcePrefix}sprites/types/${type.replace(/\?/g, '%3f')}.png`, alt: p.hideAlt ? '' : type,
        height: 14, width: 32, class: 'pixelated', style: 'vertical-align:middle',
      });
    }
    if (p.category) {
      const id = toID(p.category);
      const name = ['physical', 'special', 'status'].includes(id) ? id[0].toUpperCase() + id.slice(1) : 'undefined';
      return h('img', {
        src: `${Dex.resourcePrefix}sprites/categories/${name}.png`, alt: p.hideAlt ? undefined : name,
        height: 14, width: 32, class: 'pixelated',
      });
    }
    return h('span');
  }
};

// Network: the editor fetches sample sets from https://<Config.routes.client>/data/sets/ and imports from
// pokepast.es. The pinned client build ships no sample sets and this app makes no calls to outside hosts unless an
// asset provider is configured, so both fail quietly without a request.
const upstreamNet = window.Net;
window.Net = function (uri) {
  if (/\/data\/sets\/|pokepast\.es/.test(uri)) {
    const fail = () => Promise.reject(new Error(`offline: ${uri}`));
    return { get: fail, post: fail };
  }
  return upstreamNet(uri);
};
