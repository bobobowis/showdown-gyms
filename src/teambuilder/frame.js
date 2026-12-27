// Runs inside public/teambuilder.html: mounts the upstream Pokémon Showdown TeamEditor (unmodified, from the
// pinned client build) and syncs it with the parent page as Showdown export text over postMessage.
//   parent → frame  { type: 'tb:set', text }            replace the team (ignored if it equals the current text)
//   frame → parent  { type: 'tb:ready' }                 editor loaded, send tb:set
//                   { type: 'tb:change', text }          the user changed the team
/* global preact, Dex, Teams, TeamEditor */
import { applyAssets } from '../assets.js';

// The editor's search, legality hints and stat guesses follow the format id. Ours ([Gen 9] Multiverse Gym) is
// Standard NatDex underneath, which the editor recognises as gen9nationaldex. The worker's upstream
// TeamValidator stays the judge of what is legal.
const FORMAT = 'gen9nationaldex';
const root = document.getElementById('editor');
const params = new URLSearchParams(location.search);
const parentOrigin = location.origin;
const send = msg => parent.postMessage(msg, parentOrigin);

const config = await fetch('config.json').then(r => r.json()).catch(() => ({}));
applyAssets(config.assets, params);
// Provider "none" has no type or category images: show the alt text instead of an empty box.
document.addEventListener('error', e => {
  const img = e.target;
  if (img?.tagName !== 'IMG' || !img.alt) return;
  const label = document.createElement('span');
  label.className = 'tb-alt';
  label.textContent = img.alt;
  img.replaceWith(label);
}, true);

const team = { name: 'Team', format: FORMAT, packedTeam: '', key: 'gym', urlKey: '', folder: '', iconCache: null, isBox: false };
// Upstream export pads every set to four move lines ("- "); drop the empty ones so a one-move set stays one line.
const exportText = () => Teams.export(Teams.unpack(team.packedTeam), Dex).replace(/^- *\n/gm, '').trim();
let lastText = '';
let generation = 0;

function render() {
  // A new key remounts the editor so it re-reads packedTeam after a tb:set from the parent.
  preact.render(preact.h(TeamEditor, {
    key: generation, team, onChange: () => {
      lastText = exportText();
      send({ type: 'tb:change', text: lastText });
    },
  }), root);
}

window.addEventListener('message', e => {
  if (e.origin !== parentOrigin || e.source !== parent || e.data?.type !== 'tb:set') return;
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
