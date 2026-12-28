// App shell: regions, gyms, teambuilder, battle controls and the save. Everything battle-facing is upstream:
// the simulator runs in build/worker.js, and the field, sprites, animations and battle text come from the
// Pokémon Showdown client's Battle renderer (globals Battle, Dex, BattleSound from ps/js/*.js).
const { Battle, BattleSound, Dex, $ } = globalThis;
import { applyAssets } from './assets.js';
import { mediaUrls, initialsSvg } from './media.js';
import { mountTeamEditor } from './teambuilder/embed.js';
import { readVariants, applyToSpriteData, rendererCss, emptyCatalog, toID } from './variants.js';

const SAVE_KEY = 'multiverse-gym-save-v1';
const TYPE_COLORS = {
  Normal: '#9a9a6c', Fire: '#e5732b', Water: '#4f7fe0', Electric: '#c9a400', Grass: '#5fae3c', Ice: '#4fb3ae',
  Fighting: '#b02a25', Poison: '#913a8f', Ground: '#b8923d', Flying: '#8c76d8', Psychic: '#e24a77', Bug: '#8c9d17',
  Rock: '#a08c2e', Ghost: '#634d84', Dragon: '#5f2fe0', Dark: '#5c4738', Steel: '#7f7fa0', Fairy: '#c2709a', Stellar: '#40b5a5',
};
const app = document.getElementById('app');
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const params = new URLSearchParams(location.search);

const [content, config] = await Promise.all([
  fetch('build/content.json').then(r => r.json()),
  fetch('config.json').then(r => r.json()).catch(() => ({})),
]);
const REGIONS = content.regions;
const ALL_GYMS = REGIONS.flatMap(r => r.gyms.map(g => ({ ...g, region: r })));

// ---------- assets ----------
const assetCtx = applyAssets(config.assets, params);
const media = mediaUrls(assetCtx);
const MEDIA = content.media || { upstreamTrainers: [], tracks: {}, custom: { trainers: [] } };
const PLAYER_COLOR = '#4f8cff';

// ---------- sprite variants (src/variants.js) ----------
// The renderer draws every monster sprite from Dex.getSpriteData(pokemon, …): shiny comes from the sim's details
// (upstream), and this wrapper applies a set's Variant line on top: a custom sprite swaps the image, a recolour marks
// the URL so the stylesheet below filters it (every copy upstream makes of the <img>, through switches, forme changes
// and animations, keeps the URL and so the filter).
const VARIANTS = MEDIA.variants || emptyCatalog();
document.head.append(Object.assign(document.createElement('style'), { id: 'sprite-variants', textContent: rendererCss(VARIANTS) }));
const customUrl = rel => `${assetCtx.base}custom/${rel.split('/').map(encodeURIComponent).join('/')}`;
let sideVariants = {}; // { p1: readVariants(player team), p2: readVariants(leader team) } for the running battle
function variantOf(pokemon) {
  if (!pokemon || typeof pokemon !== 'object' || !pokemon.side || !pokemon.speciesForme) return null;
  const target = pokemon.volatiles?.transform?.[1]; // Transform/Imposter: drawn as the target, so with its variant
  const p = target?.side && target.speciesForme ? target : pokemon;
  const sets = sideVariants[p.side.sideid];
  if (!sets) return null;
  const forme = Dex.species.get(p.getSpeciesForme ? p.getSpeciesForme() : p.speciesForme);
  const set = sets.find(v => v.id === toID(forme.name)) || sets.find(v => v.id === toID(forme.baseSpecies));
  return set?.variant ? { variant: set.variant, id: toID(forme.name), baseId: set.id } : null;
}
const getSpriteData = Dex.getSpriteData.bind(Dex);
Dex.getSpriteData = (pokemon, isFront, options) => {
  const sd = getSpriteData(pokemon, isFront, options);
  const info = variantOf(pokemon);
  return info ? applyToSpriteData(sd, info, isFront, VARIANTS, customUrl) : sd;
};

// ---------- save ----------
function loadSave() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
}
const store = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));
const fresh = () => ({ name: 'Trainer', avatar: null, team: null, species: [], badges: [], records: {} });
let save = { ...fresh(), ...(loadSave() || {}) };
if (!Array.isArray(save.badges) || !Array.isArray(save.species)) save = { ...fresh(), name: save.name || 'Trainer' };
save.badges = save.badges.filter(id => ALL_GYMS.some(g => g.id === id));
// Player avatar: an upstream trainer sprite name or a custom trainer file of this content; anything else is dropped.
const avatarChoices = () => [...MEDIA.custom.trainers, ...MEDIA.upstreamTrainers];
if (save.avatar && !avatarChoices().includes(save.avatar)) save.avatar = null;
const badgeCount = () => save.badges.length;
const regionUnlocked = r => badgeCount() >= r.requires.badges;
const gymUnlocked = g => regionUnlocked(g.region) && g.requires.every(id => save.badges.includes(id));

// ---------- validation worker (upstream TeamValidator) ----------
const validator = new Worker('build/sim/worker.js', { type: 'module' });
let vSeq = 0;
const vPending = new Map();
validator.onmessage = ({ data }) => { vPending.get(data.id)?.(data); vPending.delete(data.id); };
const ask = (msg) => new Promise(res => { const id = ++vSeq; vPending.set(id, res); validator.postMessage({ ...msg, id }); });
const validateText = text => ask({ type: 'validate', text, variants: VARIANTS });

if (!save.team || !save.species.length) {
  const r = await validateText(content.starterTeam);
  if (!r.ok) throw new Error('starter team rejected by the validator: ' + (r.problems || [r.message]).join('; '));
  Object.assign(save, { team: r.exported, species: r.species });
  store();
}

// ---------- shared bits ----------
const types = name => (Dex.species.get(name).types || []);
// Type "energy" orb for move buttons: an original glyph on the type colour (no card artwork).
const ENERGY = { Normal: '✦', Fire: '✹', Water: '≋', Electric: 'ϟ', Grass: '❦', Ice: '❄', Fighting: '✊', Poison: '☠', Ground: '▤',
  Flying: '➶', Psychic: '◉', Bug: '⁂', Rock: '⬢', Ghost: '☾', Dragon: '♆', Dark: '●', Steel: '⚙', Fairy: '✿', Stellar: '✧' };
const energy = t => `<span class="energy" style="--tc:${TYPE_COLORS[t] || '#666'}" title="${h(t)}" aria-hidden="true">${ENERGY[t] || '✦'}\uFE0E</span>`;
const typeTag = t => `<span class="type" style="background:${TYPE_COLORS[t] || '#666'}">${h(t)}</span>`;
const chip = name => `<span class="chip" data-species="${h(name)}">${h(name)} ${types(name).map(typeTag).join('')}</span>`;
const go = hash => { if (location.hash === hash) render(); else location.hash = hash; };
// Trainer sprite (custom file, or upstream through the provider) with initials as the fallback: provider "none", or a
// sprite the provider does not have.
const trainerImg = (value, name, color, attrs = '') => {
  const fallback = initialsSvg(name, color);
  return `<img class="trainer-sprite" src="${h(media.trainer(value) || fallback)}" data-fallback="${h(fallback)}" alt="${h(name)}" ${attrs}>`;
};
const badgeImg = (g, cls = '', attrs = '') => `<img class="badge-img ${cls}" src="${h(media.badge(g, g.region.color))}" alt="${h(g.badge)}" ${attrs}>`;
const playerSprite = () => trainerImg(save.avatar, save.name, PLAYER_COLOR, 'data-testid="player-avatar"');
const avatarLabel = v => (!v ? 'Initials' : v.includes('/') ? v.split('/').pop().replace(/\.\w+$/, '') : v);

function header(sub = '') {
  return `<header class="row panel">
    <h1 class="grow"><a href="#/" style="color:inherit;text-decoration:none">Multiverse Gym Challenge</a>${sub ? ` <span class="muted">/ ${sub}</span>` : ''}</h1>
    <span class="muted">Trainer <b>${h(save.name)}</b> · <span data-testid="badge-count">${badgeCount()}</span>/${ALL_GYMS.length} badges</span>
    <button data-nav="#/team">Team</button>
  </header>`;
}
function bindNav() { app.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => go(b.dataset.nav)); }

// ---------- home ----------
function renderHome() {
  app.innerHTML = `${header()}
    <section class="panel">
      <div class="row"><h2 class="grow" style="margin:0">Your team</h2>
        <details class="avatar-picker" data-testid="avatar-picker">
          <summary title="Choose your trainer sprite">${playerSprite()} <span class="small">${h(avatarLabel(save.avatar))}</span></summary>
          <div class="avatar-pop panel">
            <input id="avatar-q" type="search" placeholder="Search trainers" data-testid="avatar-search">
            <div class="avatar-grid" data-testid="avatar-grid">${[null, ...avatarChoices()].map(v => `
              <button type="button" class="avatar ${v === save.avatar ? 'on' : ''}" data-avatar="${h(v ?? '')}" title="${h(avatarLabel(v))}">
                <img loading="lazy" src="${h(media.trainerOrInitials(v, save.name, PLAYER_COLOR))}" data-fallback="${h(initialsSvg(save.name, PLAYER_COLOR))}" alt=""><span>${h(avatarLabel(v))}</span></button>`).join('')}</div>
            ${assetCtx.provider === 'none' ? '<p class="muted small">Asset provider is <b>none</b>: Showdown trainer sprites show as your initials (custom files always show).</p>' : ''}
          </div>
        </details>
        <label class="small muted">Trainer name <input id="name" maxlength="18" value="${h(save.name)}"></label></div>
      <div data-testid="team-summary">${save.species.map(chip).join('')}</div>
    </section>
    <h2>Regions</h2>
    <div class="regions">${REGIONS.map(r => {
      const won = r.gyms.filter(g => save.badges.includes(g.id)).length;
      const open = regionUnlocked(r);
      return `<div class="region ${open ? '' : 'locked'}" style="--c:${h(r.color)}" data-region-card="${h(r.id)}">
        <h3>${h(r.name)}</h3>
        <span class="muted small">Inspired by ${h(r.inspiredBy)}</span>
        <span class="small">${h(r.blurb)}</span>
        <span class="small">${won}/${r.gyms.length} badges</span>
        <button class="primary" data-region="${h(r.id)}" ${open ? '' : 'disabled'}>${open ? 'Enter' : `Needs ${r.requires.badges} badges`}</button>
      </div>`;
    }).join('')}</div>
    <h2>Badge case</h2>
    <div class="badges panel">${ALL_GYMS.map(g => `<span class="badge ${save.badges.includes(g.id) ? 'won' : ''}" style="--c:${h(g.region.color)}" data-badge="${h(g.id)}" title="${h(g.leader)}, ${h(g.title)}">${badgeImg(g)}${h(g.badge)}</span>`).join('')}</div>`;
  bindNav();
  app.querySelector('#name').onchange = e => { save.name = e.target.value.replace(/[|\r\n]/g, '').trim().slice(0, 18) || 'Trainer'; store(); render(); };
  app.querySelectorAll('[data-avatar]').forEach(b => b.onclick = () => { save.avatar = b.dataset.avatar || null; store(); render(); });
  app.querySelector('#avatar-q').oninput = e => {
    const q = e.target.value.trim().toLowerCase();
    app.querySelectorAll('[data-avatar]').forEach(b => { b.hidden = !!q && !b.title.toLowerCase().includes(q); });
  };
  app.querySelectorAll('[data-region]').forEach(b => b.onclick = () => go(`#/region/${b.dataset.region}`));
}

// ---------- region ----------
function renderRegion(id) {
  const r = REGIONS.find(x => x.id === id);
  if (!r || !regionUnlocked(r)) return go('#/');
  app.innerHTML = `${header(h(r.name))}
    <p class="muted">Inspired by ${h(r.inspiredBy)}. ${h(r.blurb)} Your Pokémon are capped at each gym's level.</p>
    ${r.gyms.map(g => {
      const gym = ALL_GYMS.find(x => x.id === g.id);
      const open = gymUnlocked(gym);
      const won = save.badges.includes(g.id);
      const needs = g.requires.map(req => r.gyms.find(x => x.id === req)?.badge).join(', ');
      return `<div class="gym ${open ? '' : 'locked'} ${won ? 'won' : ''}" style="--c:${h(r.color)}" data-gym-card="${h(g.id)}">
        <div class="gym-art">${trainerImg(g.trainer, g.leader, r.color)}${badgeImg(gym, won ? 'won' : '')}</div>
        <div>
          <h3>${h(g.leader)}, ${h(g.title)}${g.boss ? ' <span class="chip">Boss</span>' : ''}</h3>
          <div class="muted small">Level ${g.level} · ${h(g.badge)} ${won ? '<span class="ok">✔ earned</span>' : ''}</div>
          <div class="small">"${h(g.intro)}"</div>
          <div>${g.species.map(chip).join('')}</div>
        </div>
        <div><button class="primary" data-gym="${h(g.id)}" ${open ? '' : 'disabled'}>${open ? (won ? 'Rematch' : 'Challenge') : `Needs ${h(needs)}`}</button></div>
      </div>`;
    }).join('')}`;
  bindNav();
  app.querySelectorAll('[data-gym]').forEach(b => b.onclick = () => go(`#/gym/${b.dataset.gym}`));
}

// ---------- pre-battle ----------
function renderPreBattle(id) {
  const gym = ALL_GYMS.find(g => g.id === id);
  if (!gym || !gymUnlocked(gym)) return go('#/');
  const r = gym.region;
  const track = !gym.music ? 'Showdown default (random)' : gym.music.includes('/') ? avatarLabel(gym.music) : gym.music;
  app.innerHTML = `${header(`${h(r.name)} / ${h(gym.leader)}`)}
    <section class="panel prebattle" style="--c:${h(r.color)}" data-testid="prebattle">
      <div class="vs">
        <figure>${playerSprite()}<figcaption><b>${h(save.name)}</b><br><span class="small muted">${save.species.map(h).join(', ')}</span></figcaption></figure>
        <span class="vs-word">VS</span>
        <figure>${trainerImg(gym.trainer, gym.leader, r.color, 'data-testid="leader-sprite"')}<figcaption><b>${h(gym.leader)}</b><br><span class="small muted">${h(gym.title)} · Level ${gym.level}</span></figcaption></figure>
      </div>
      <p class="intro">"${h(gym.intro)}"</p>
      <div class="row" style="justify-content:center">${badgeImg(gym, '', 'data-testid="prebattle-badge"')}<span>At stake: <b>${h(gym.badge)}</b></span></div>
      <p class="small muted" data-testid="prebattle-music">Battle music: ${h(track)}${!assetCtx.audio && gym.music && !gym.music.includes('/') ? ' (silent: asset provider is none)' : ''}</p>
      <div class="row" style="justify-content:center">
        <button data-nav="#/region/${h(r.id)}">Back</button>
        <button class="primary" id="start" data-testid="start-battle">Battle!</button>
      </div>
    </section>`;
  bindNav();
  app.querySelector('#start').onclick = () => startBattle(gym);
}

// ---------- teambuilder ----------
// The editor is Pokémon Showdown's own teambuilder (src/teambuilder/embed.js → public/teambuilder.html). Its text is
// checked live by the upstream validator in the worker; only a legal team can be saved.
let editor = null;
async function renderTeam() {
  editor?.destroy();
  app.innerHTML = `${header('Team')}
    <section class="panel">
      <div class="row">
        <h2 class="grow" style="margin:0">Teambuilder</h2>
        <button id="starter">Load starter team</button>
        <button class="primary" id="save" data-testid="save-team" disabled>Save team</button>
      </div>
      <p class="muted small">Pokémon Showdown's teambuilder: search and click to pick Pokémon, moves, items and EVs. Teams are checked by the upstream validator in format <b>${h(content.format)}</b>; only a legal team is saved.</p>
      <div id="status" class="small" data-testid="team-status" aria-live="polite"></div>
      <div id="team-editor" data-testid="team-editor"></div>
    </section>
    <details class="panel" id="text-panel">
      <summary><b>Showdown text</b> <span class="muted small">import / export</span></summary>
      <p class="muted small">Paste a team exported from Pokémon Showdown, or copy this one. It follows the teambuilder above.</p>
      <textarea id="team-text" spellcheck="false" data-testid="team-text"></textarea>
      <div class="row">
        <button class="primary" id="import" data-testid="import">Validate and save</button>
        <button id="copy">Copy export</button>
        <span id="msg" class="small"></span>
      </div>
    </details>`;
  bindNav();
  const q = sel => app.querySelector(sel);
  const textBox = q('#team-text');
  let latest = null; // last validation result, for the text in latestFor
  let latestFor = null;
  let text = save.team;
  let seq = 0;
  const showStatus = (r) => {
    if (!q('#save')) return; // left the page while a check was running
    q('#save').disabled = !r?.ok || r.exported === save.team;
    q('#status').innerHTML = !r ? '<span class="muted">Checking…</span>'
      : r.ok ? (r.exported === save.team
        ? `<span class="ok" data-testid="saved">✔ Saved: ${r.species.map(h).join(', ')}</span>`
        : `<span class="ok">✔ Legal, not saved yet: ${r.species.map(h).join(', ')}</span>`)
      : `<span class="problems">Not saved: fix the problems below.</span><ul class="problems" data-testid="problems">${(r.problems || []).map(p => `<li>${h(p)}</li>`).join('')}</ul>`;
  };
  const check = async (t) => {
    const mine = ++seq;
    showStatus(null);
    let r = await validateText(t);
    if (r.type === 'error') r = { ok: false, problems: [`Engine error: ${r.message}`] };
    if (mine === seq) { latest = r; latestFor = t; showStatus(r); }
    return r;
  };
  let timer = null;
  const changed = (t, { fromEditor = false } = {}) => {
    text = t;
    if (document.activeElement !== textBox) textBox.value = t;
    if (!fromEditor) editor.setText(t);
    clearTimeout(timer);
    timer = setTimeout(() => check(t), 250);
  };
  const saveTeam = async (r) => {
    if (!r.ok) return false;
    Object.assign(save, { team: r.exported, species: r.species });
    store();
    showStatus(r);
    return true;
  };
  editor = mountTeamEditor(q('#team-editor'), { text, variants: VARIANTS, onChange: t => changed(t, { fromEditor: true }) });
  textBox.value = text;
  check(text);
  q('#save').onclick = async () => saveTeam(latestFor === text ? latest : await check(text));
  q('#starter').onclick = () => changed(content.starterTeam);
  q('#import').onclick = async () => {
    const typed = textBox.value;
    const r = await check(typed);
    if (await saveTeam(r)) { editor.setText(r.exported); text = r.exported; textBox.value = r.exported; }
    q('#msg').innerHTML = r.ok ? '<span class="ok">Imported.</span>' : '<span class="problems">Not saved: fix the problems above.</span>';
  };
  q('#copy').onclick = async () => {
    try { await navigator.clipboard.writeText(textBox.value); q('#msg').textContent = 'Copied.'; }
    catch { textBox.select(); q('#msg').textContent = 'Press Ctrl/Cmd+C to copy.'; }
  };
}
// ---------- battle ----------
let active = null;
// The renderer draws trainer sprites from Dex.resolveAvatar(side.avatar): the worker names the sides' avatars with these
// tokens, resolved here to the gym's media (custom file, upstream sprite or initials).
const AVATARS = {};
const resolveAvatar = Dex.resolveAvatar.bind(Dex);
Dex.resolveAvatar = avatar => AVATARS[avatar] || resolveAvatar(avatar);
function stopBattle() {
  if (!active) return;
  active.worker.terminate();
  active.battle.destroy(); // also stops its music
  active = null;
}
function startBattle(gym) {
  if (!gymUnlocked(gym)) return;
  stopBattle();
  AVATARS['mgc-player'] = media.trainerOrInitials(save.avatar, save.name, PLAYER_COLOR);
  AVATARS['mgc-leader'] = media.trainerOrInitials(gym.trainer, gym.leader, gym.region.color);
  sideVariants = { p1: readVariants(save.team), p2: readVariants(gym.teamText) };
  app.innerHTML = `${header(`${h(gym.region.name)} / ${h(gym.leader)}`)}
    <div class="battle-area">
      <div><div class="battle" style="--bd:url('ps/fx/${h(gym.region.backdrop)}')"></div></div>
      <div class="battle-log"></div>
    </div>
    <div id="controls" class="panel"><span class="muted">${h(gym.leader)}: "${h(gym.intro)}"</span></div>`;
  bindNav();
  fitBattle();
  const st = active = {
    gym, request: null, requestReady: false, ended: null, shownResult: false,
    worker: new Worker('build/sim/worker.js', { type: 'module' }),
    battle: new Battle({ $frame: $('.battle'), $logFrame: $('.battle-log'), id: `multiverse-${gym.id}-${Date.now() % 1e6}` }),
  };
  const battle = st.battle;
  window.__battle = battle; // for e2e inspection
  // Gym music replaces the renderer's random pick; with no music set the upstream rotation plays (provider audio only).
  const music = media.music(gym.music, MEDIA.tracks);
  if (music) battle.scene.rollBgm = function () { this.bgmNum = 'gym'; this.bgm = BattleSound.loadBgm(music.url, music.loopstart, music.loopend, this.bgm); };
  battle.subscribe(state => {
    if (state === 'atqueueend' || state === 'ended') { drawControls(st); drawResult(st); }
  });
  st.worker.onmessage = ({ data }) => {
    if (st !== active) return;
    if (data.type === 'log') {
      battle.addBatch(data.lines.filter(l => l && !l.startsWith('|t:|')));
      if (st.request) st.requestReady = true;
    } else if (data.type === 'request') {
      st.request = data.request;
      st.requestReady = false;
      // Upstream move/switch tooltips read the player's side from the request, as in Showdown's own client.
      // Same fill-in as upstream battle-choices.ts: tooltips read species, level and HP from parsed fields.
      if (data.request.side) {
        for (const sp of data.request.side.pokemon) {
          st.battle.parseDetails(sp.ident.substr(4), sp.ident, sp.details, sp);
          st.battle.parseHealth(sp.condition, sp);
        }
        st.battle.myPokemon = data.request.side.pokemon;
        st.battle.pokemonControlled ||= 1;
      }
      document.getElementById('controls').innerHTML = '<span class="muted">…</span>';
      // The sim sends a request before the log of the turn it belongs to: wait for that log, then for the renderer.
      setTimeout(() => { st.requestReady = true; drawControls(st); }, 300);
    } else if (data.type === 'end') {
      st.ended = data;
      if (data.winner === 'p1' && !save.badges.includes(gym.id)) save.badges.push(gym.id);
      save.records[gym.id] = { result: data.winner === 'p1' ? 'win' : 'loss', turns: data.turns, at: new Date().toISOString() };
      store();
      const count = document.querySelector('[data-testid="badge-count"]');
      if (count) count.textContent = badgeCount();
      drawResult(st);
    } else if (data.type === 'error') {
      document.getElementById('controls').innerHTML = `<span class="problems">Engine error: ${h(data.message)}</span>`;
    }
  };
  battle.play();
  // The renderer's tooltips listen on the battle frame; the controls are ours, so attach them there too.
  battle.scene.tooltips?.listen(document.getElementById('controls'));
  const seed = params.get('seed')?.split(',').map(Number);
  st.worker.postMessage({
    type: 'start', playerTeam: save.team, leaderTeam: gym.teamText, level: gym.level,
    playerName: save.name, leaderName: `${gym.leader} (${gym.title})`, seed: seed?.length === 4 ? seed : undefined,
    playerAvatar: 'mgc-player', leaderAvatar: 'mgc-leader',
  });
}

function fitBattle() {
  const el = app.querySelector('.battle');
  if (!el) return;
  const style = getComputedStyle(app);
  const w = app.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  el.style.zoom = w < 640 ? (w / 640).toFixed(3) : '';
}
addEventListener('resize', fitBattle);

function choose(st, choice) {
  st.request = null;
  document.getElementById('controls').innerHTML = '<span class="muted">Waiting for the opponent…</span>';
  st.worker.postMessage({ type: 'choose', choice });
}

function drawControls(st) {
  const req = st.request;
  const el = document.getElementById('controls');
  if (st !== active || !el || st.ended || !req || req.wait || !st.requestReady || !st.battle.atQueueEnd) return;
  const side = req.side.pokemon;
  if (req.teamPreview) {
    el.innerHTML = `<b>Team preview: choose your lead.</b>
      <div class="switches">${side.map((p, i) => `<button class="sw" data-choice="team ${i + 1}" data-lead="${h(p.details.split(',')[0])}">${h(p.details.split(',')[0])}<small>${h(p.details.split(', ').slice(1).join(', '))}</small></button>`).join('')}</div>`;
    el.querySelectorAll('[data-choice]').forEach(b => b.onclick = () => choose(st, b.dataset.choice));
    return;
  }
  const switches = side.map((p, i) => ({ p, i })).filter(({ p }) => !p.active && !p.condition.endsWith(' fnt'));
  const act = req.active?.[0];
  const canSwitch = req.forceSwitch?.[0] || !(act?.trapped || act?.maybeTrapped);
  const moveBtns = !req.forceSwitch && act ? act.moves.map((m, i) => {
    const mv = Dex.moves.get(m.id);
    const t = mv.type || 'Normal';
    const power = mv.basePower ? mv.basePower : mv.category === 'Status' ? '' : '—';
    return `<button class="mv has-tooltip" style="--tc:${TYPE_COLORS[t] || '#666'}" data-tooltip="move|${h(m.move)}|0" data-choice="move ${i + 1}" data-move="${h(m.move)}" data-bp="${mv.basePower || 0}" data-type="${h(t)}" ${m.disabled || m.pp === 0 ? 'disabled' : ''}>
      ${energy(t)}<span class="mv-name">${h(m.move)}</span><span class="mv-power">${power}</span>
      <small>${h(t)} · ${h(mv.category || '')} · ${m.pp ?? '–'}/${m.maxpp ?? '–'} PP</small></button>`;
  }).join('') : '';
  const gimmicks = act && !req.forceSwitch ? [
    act.canMegaEvo ? '<label class="small"><input type="checkbox" id="mega"> Mega Evolve</label>' : '',
    act.canTerastallize ? `<label class="small"><input type="checkbox" id="tera"> Terastallize (${h(act.canTerastallize)})</label>` : '',
  ].join(' ') : '';
  el.innerHTML = `
    ${req.forceSwitch ? '<b>Choose a Pokémon to send in.</b>' : `<b>What will ${h(side.find(p => p.active)?.ident.split(': ')[1])} do?</b> ${gimmicks}`}
    ${moveBtns ? `<div class="moves">${moveBtns}</div>` : ''}
    <div class="switches">${switches.map(({ p, i }) => `<button class="sw has-tooltip" data-tooltip="switchpokemon|${i}" data-choice="switch ${i + 1}" ${canSwitch ? '' : 'disabled'}>${h(p.details.split(',')[0])}<small>${h(p.condition)}</small></button>`).join('')}</div>
    <div class="row"><span class="grow"></span><button id="forfeit">Forfeit</button></div>`;
  el.querySelectorAll('[data-choice]').forEach(b => b.onclick = () => {
    let c = b.dataset.choice;
    if (c.startsWith('move')) {
      if (el.querySelector('#mega')?.checked) c += ' mega';
      if (el.querySelector('#tera')?.checked) c += ' terastallize';
    }
    choose(st, c);
  });
  el.querySelector('#forfeit').onclick = () => st.worker.postMessage({ type: 'forfeit' });
}

function drawResult(st) {
  if (st !== active || !st.ended || st.shownResult || !(st.battle.ended || st.battle.atQueueEnd)) return;
  st.shownResult = true;
  const g = st.gym;
  const win = st.ended.winner === 'p1';
  document.getElementById('controls').innerHTML = `
    <div class="result ${win ? 'win' : 'lose'}" data-testid="result" data-result="${win ? 'win' : 'lose'}">
      ${win ? badgeImg(g, 'big', 'data-testid="result-badge"') : ''}
      <h2>${win ? `You earned the ${h(g.badge)}!` : 'You lost.'}</h2>
      <p>${h(g.leader)}: "${h(win ? g.win : g.lose)}"</p>
      <div class="row" style="justify-content:center">
        <button class="primary" id="back">Back to ${h(g.region.name)}</button>
        <button id="again">${win ? 'Rematch' : 'Try again'}</button>
      </div>
    </div>`;
  document.getElementById('back').onclick = () => go(`#/region/${g.region.id}`);
  document.getElementById('again').onclick = () => startBattle(g);
}

// ---------- router ----------
function render() {
  stopBattle();
  const [, page, arg] = location.hash.split('/');
  if (page === 'team') return renderTeam();
  if (page === 'gym') return renderPreBattle(arg);
  if (page === 'region') return renderRegion(arg);
  renderHome();
}
addEventListener('hashchange', render);
render();
