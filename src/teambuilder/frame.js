// Runs inside public/teambuilder.html: mounts the upstream Pokémon Showdown TeamEditor (unmodified, from the
// pinned client build) and syncs it with the parent page as Showdown export text over postMessage.
//   parent → frame  { type: 'tb:set', text, variants }  replace the team (ignored if it equals the current text);
//                                                        variants = the content's sprite variant catalog
//   frame → parent  { type: 'tb:ready' }                 editor loaded, send tb:set
//                   { type: 'tb:change', text }          the user changed the team
/* global preact, Dex, Teams, TeamEditor */
import { applyAssets } from '../assets.js';
import { readVariants, carryVariants, applyToTeambuilderStyle, emptyCatalog, toID, TEAMBUILDER_CSS } from '../variants.js';

// The editor's search, legality hints and stat guesses follow the format id. Ours ([Gen 9] Multiverse Gym) is
// Standard NatDex underneath, which the editor recognises as gen9nationaldex. The worker's upstream
// TeamValidator stays the judge of what is legal.
const FORMAT = 'gen9nationaldex';
const root = document.getElementById('editor');
const params = new URLSearchParams(location.search);
const parentOrigin = location.origin;
const send = msg => parent.postMessage(msg, parentOrigin);

const config = await fetch('config.json').then(r => r.json()).catch(() => ({}));
const assetCtx = applyAssets(config.assets, params);
// Provider "none" has no type or category images: show the alt text instead of an empty box.
document.addEventListener('error', e => {
  const img = e.target;
  if (img?.tagName !== 'IMG' || !img.alt) return;
  const label = document.createElement('span');
  label.className = 'tb-alt';
  label.textContent = img.alt;
  img.replaceWith(label);
}, true);

// Sprite variants (src/variants.js): the editor keeps Shiny itself; a Variant line is ours, so it is carried over each
// export and drawn on the editor's sprites by wrapping Dex.getTeambuilderSprite (the editor itself is unmodified).
let catalog = emptyCatalog();
const customUrl = rel => `${assetCtx.base}custom/${rel.split('/').map(encodeURIComponent).join('/')}`;
document.head.append(Object.assign(document.createElement('style'), { textContent: TEAMBUILDER_CSS }));
const getTeambuilderSprite = Dex.getTeambuilderSprite.bind(Dex);
Dex.getTeambuilderSprite = (set, ...rest) => {
  const style = getTeambuilderSprite(set, ...rest);
  if (!set?.species) return style;
  const sp = Dex.species.get(set.species);
  const v = readVariants(lastText).find(x => x.id === toID(sp.name) || x.id === toID(sp.baseSpecies));
  return v?.variant ? applyToTeambuilderStyle(style, { variant: v.variant, id: toID(sp.name), baseId: v.id }, catalog, customUrl) : style;
};

const team = { name: 'Team', format: FORMAT, packedTeam: '', key: 'gym', urlKey: '', folder: '', iconCache: null, isBox: false };
// Upstream export pads every set to four move lines ("- "); drop the empty ones so a one-move set stays one line.
const exportText = () => Teams.export(Teams.unpack(team.packedTeam), Dex).replace(/^- *\n/gm, '').trim();
let lastText = '';
let generation = 0;

function render() {
  // A new key remounts the editor so it re-reads packedTeam after a tb:set from the parent.
  preact.render(preact.h(TeamEditor, {
    key: generation, team, onChange: () => {
      lastText = carryVariants(lastText, exportText());
      send({ type: 'tb:change', text: lastText });
    },
  }), root);
}

window.addEventListener('message', e => {
  if (e.origin !== parentOrigin || e.source !== parent || e.data?.type !== 'tb:set') return;
  if (e.data.variants) catalog = e.data.variants;
  const text = String(e.data.text ?? '').trim();
  if (text === lastText) return;
  team.packedTeam = text ? Teams.pack(Teams.import(text)) : '';
  lastText = text;
  generation++;
  render();
});

render();
document.documentElement.dataset.ready = '1';
send({ type: 'tb:ready' });
