// App shell: regions, gyms, teambuilder, battle controls and the save. Everything battle-facing is upstream:
// the simulator runs in build/worker.js, and the field, sprites, animations and battle text come from the
// Pokémon Showdown client's Battle renderer (globals Battle, Dex, BattleSound from ps/js/*.js).
const { Battle, Dex, BattleSound, BattlePokedex, BattleMovedex, BattleItems, BattleAbilities, $ } = globalThis;

const SAVE_KEY = 'multiverse-gym-save-v1';
const NATURES = ['Adamant', 'Bashful', 'Bold', 'Brave', 'Calm', 'Careful', 'Docile', 'Gentle', 'Hardy', 'Hasty', 'Impish',
  'Jolly', 'Lax', 'Lonely', 'Mild', 'Modest', 'Naive', 'Naughty', 'Quiet', 'Quirky', 'Rash', 'Relaxed', 'Sassy', 'Serious', 'Timid'];
const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const STAT_LABEL = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };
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
// Provider roots follow the upstream layout (sprites/…, audio/…). fx (move animations, backdrops) always comes
// from the local copy of the upstream client build.
function applyAssets(a = {}) {
  const base = new URL('.', location.href).href;
  const provider = params.get('assets') || a.provider || 'none';
  const roots = { none: `${base}ps/`, local: new URL(a.localPath || 'assets/', base).href, 'showdown-cdn': 'https://play.pokemonshowdown.com/' };
  const root = roots[provider] || roots.none;
  Dex.resourcePrefix = root;
  Dex.fxPrefix = `${base}ps/fx/`;
  const audio = provider !== 'none' && a.audio !== false;
  // Upstream hardcodes https://<Config.routes.client>/ for audio; route it through the provider instead.
  BattleSound.getSound = function (url) {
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
  document.addEventListener('error', e => { if (e.target?.tagName === 'IMG') e.target.style.visibility = 'hidden'; }, true);
  document.documentElement.dataset.assets = provider;
}
applyAssets(config.assets);

// ---------- save ----------
function loadSave() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
}
const store = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));
const fresh = () => ({ name: 'Trainer', team: null, species: [], badges: [], records: {} });
let save = { ...fresh(), ...(loadSave() || {}) };
if (!Array.isArray(save.badges) || !Array.isArray(save.species)) save = { ...fresh(), name: save.name || 'Trainer' };
save.badges = save.badges.filter(id => ALL_GYMS.some(g => g.id === id));
const badgeCount = () => save.badges.length;
const regionUnlocked = r => badgeCount() >= r.requires.badges;
const gymUnlocked = g => regionUnlocked(g.region) && g.requires.every(id => save.badges.includes(id));

// ---------- validation worker (upstream TeamValidator) ----------
const validator = new Worker('build/sim/worker.js', { type: 'module' });
let vSeq = 0;
const vPending = new Map();
validator.onmessage = ({ data }) => { vPending.get(data.id)?.(data); vPending.delete(data.id); };
const ask = (msg) => new Promise(res => { const id = ++vSeq; vPending.set(id, res); validator.postMessage({ ...msg, id }); });
const validateText = text => ask({ type: 'validate', text });

if (!save.team || !save.species.length) {
  const r = await validateText(content.starterTeam);
  if (!r.ok) throw new Error('starter team rejected by the validator: ' + (r.problems || [r.message]).join('; '));
  Object.assign(save, { team: r.exported, species: r.species });
  store();
}

// ---------- shared bits ----------
const types = name => (Dex.species.get(name).types || []);
const typeTag = t => `<span class="type" style="background:${TYPE_COLORS[t] || '#666'}">${h(t)}</span>`;
const chip = name => `<span class="chip" data-species="${h(name)}">${h(name)} ${types(name).map(typeTag).join('')}</span>`;
const go = hash => { if (location.hash === hash) render(); else location.hash = hash; };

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
    <div class="badges panel">${ALL_GYMS.map(g => `<span class="badge ${save.badges.includes(g.id) ? 'won' : ''}" style="--c:${h(g.region.color)}" data-badge="${h(g.id)}" title="${h(g.leader)}, ${h(g.title)}">${h(g.badge)}</span>`).join('')}</div>`;
  bindNav();
  app.querySelector('#name').onchange = e => { save.name = e.target.value.replace(/[|\r\n]/g, '').trim().slice(0, 18) || 'Trainer'; store(); render(); };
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
  app.querySelectorAll('[data-gym]').forEach(b => b.onclick = () => startBattle(ALL_GYMS.find(g => g.id === b.dataset.gym)));
}

// ---------- teambuilder ----------
const datalist = (id, names) => `<datalist id="${id}">${names.map(n => `<option value="${h(n)}">`).join('')}</datalist>`;
const names = (table, filter = () => true) => Object.values(table || {}).filter(e => e?.name && !e.isNonstandard?.includes?.('CAP') && filter(e)).map(e => e.name);
let lists = null;
function datalists() {
  lists ||= datalist('dl-species', names(BattlePokedex, s => s.num > 0)) + datalist('dl-moves', names(BattleMovedex, m => !m.isZ && !m.isMax))
    + datalist('dl-items', names(BattleItems)) + datalist('dl-abilities', names(BattleAbilities, a => a.num > 0));
  return lists;
}

function slotForm(set, i) {
  const ev = set.evs || {};
  return `<div class="slot" data-slot="${i}">
    <b>#${i + 1}</b><input list="dl-species" data-f="species" value="${h(set.species)}">
    <span>Item</span><input list="dl-items" data-f="item" value="${h(set.item)}">
    <span>Ability</span><input list="dl-abilities" data-f="ability" value="${h(set.ability)}">
    <span>Nature</span><select data-f="nature">${NATURES.map(n => `<option ${n === (set.nature || 'Serious') ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <span>Level</span><input type="number" min="1" max="100" data-f="level" value="${set.level || 100}">
    ${[0, 1, 2, 3].map(m => `<span>Move ${m + 1}</span><input list="dl-moves" data-f="move" data-m="${m}" value="${h(set.moves?.[m] || '')}">`).join('')}
    <span>EVs</span><div class="evs">${STATS.map(s => `<input type="number" min="0" max="252" step="4" title="${STAT_LABEL[s]}" placeholder="${STAT_LABEL[s]}" data-ev="${s}" value="${ev[s] || 0}">`).join('')}</div>
  </div>`;
}

function readSlots(sets) {
  return [...app.querySelectorAll('.slot')].map(el => {
    const before = sets[+el.dataset.slot] || {};
    const set = { ...before };
    const f = n => el.querySelector(`[data-f="${n}"]`).value.trim();
    Object.assign(set, { species: f('species'), item: f('item'), ability: f('ability'), nature: f('nature'), level: +f('level') || 100 });
    set.moves = [...el.querySelectorAll('[data-f="move"]')].map(i => i.value.trim()).filter(Boolean);
    set.evs = Object.fromEntries(STATS.map(s => [s, +el.querySelector(`[data-ev="${s}"]`).value || 0]));
    if (!set.name || set.name === set.species || set.species !== before.species) delete set.name;
    return set;
  }).filter(s => s.species);
}

async function renderTeam() {
  let current = await validateText(save.team);
  const draw = (msg = '') => {
    app.innerHTML = `${header('Team')}
      <section class="panel">
        <h2 style="margin-top:0">Import / export (Pokémon Showdown format)</h2>
        <p class="muted small">Paste a team exported from Pokémon Showdown's teambuilder, or edit the slots below. Teams are checked by the upstream validator in format <b>${h(content.format)}</b>.</p>
        <textarea id="team-text" spellcheck="false" data-testid="team-text">${h(current.exported || save.team)}</textarea>
        <div class="row">
          <button class="primary" id="import" data-testid="import">Validate and save</button>
          <button id="copy">Copy export</button>
          <button id="starter">Load starter team</button>
          <span id="msg" class="small">${msg}</span>
        </div>
        ${current.problems?.length ? `<ul class="problems" data-testid="problems">${current.problems.map(p => `<li>${h(p)}</li>`).join('')}</ul>` : ''}
      </section>
      <section class="panel">
        <div class="row"><h2 class="grow" style="margin:0">Slots</h2><button id="add" ${current.sets?.length >= 6 ? 'disabled' : ''}>Add Pokémon</button><button class="primary" id="apply">Apply slots</button></div>
        <div class="slots">${(current.sets || []).map(slotForm).join('')}</div>
        ${datalists()}
      </section>`;
    bindNav();
    const commit = async (r, okMsg, typed) => {
      if (r.type === 'error') r = { ok: false, problems: [`Engine error: ${r.message}`] };
      current = { ...r, exported: r.ok ? r.exported : (typed ?? r.exported), sets: r.sets || current.sets };
      if (r.ok) { Object.assign(save, { team: r.exported, species: r.species }); store(); }
      draw(r.ok ? `<span class="ok" data-testid="saved">✔ ${h(okMsg)}: ${r.species.map(h).join(', ')}</span>` : '<span class="problems">Not saved: fix the problems below.</span>');
    };
    app.querySelector('#import').onclick = async () => {
      const typed = app.querySelector('#team-text').value;
      commit(await validateText(typed), 'Team saved', typed);
    };
    app.querySelector('#starter').onclick = async () => commit(await validateText(content.starterTeam), 'Starter team loaded');
    app.querySelector('#apply').onclick = async () => commit(await ask({ type: 'fromSets', sets: readSlots(current.sets || []) }), 'Slots saved');
    app.querySelector('#add').onclick = () => { current = { ...current, sets: [...readSlots(current.sets || []), { species: '', moves: [], evs: {} }] }; draw(); };
    app.querySelector('#copy').onclick = async () => {
      try { await navigator.clipboard.writeText(app.querySelector('#team-text').value); app.querySelector('#msg').textContent = 'Copied.'; }
      catch { app.querySelector('#team-text').select(); app.querySelector('#msg').textContent = 'Press Ctrl/Cmd+C to copy.'; }
    };
  };
  draw();
}

// ---------- battle ----------
let active = null;
function startBattle(gym) {
  if (!gymUnlocked(gym)) return;
  active?.worker.terminate();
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
  const seed = params.get('seed')?.split(',').map(Number);
  st.worker.postMessage({
    type: 'start', playerTeam: save.team, leaderTeam: gym.teamText, level: gym.level,
    playerName: save.name, leaderName: `${gym.leader} (${gym.title})`, seed: seed?.length === 4 ? seed : undefined,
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
    return `<button class="mv" style="--tc:${TYPE_COLORS[t] || '#666'}" data-choice="move ${i + 1}" data-move="${h(m.move)}" data-bp="${mv.basePower || 0}" data-type="${h(t)}" ${m.disabled || m.pp === 0 ? 'disabled' : ''} title="${h(mv.shortDesc || '')}">
      ${h(m.move)}<small>${h(t)} · ${h(mv.category || '')}${mv.basePower ? ` · ${mv.basePower} BP` : ''} · ${m.pp ?? '–'}/${m.maxpp ?? '–'} PP</small></button>`;
  }).join('') : '';
  const gimmicks = act && !req.forceSwitch ? [
    act.canMegaEvo ? '<label class="small"><input type="checkbox" id="mega"> Mega Evolve</label>' : '',
    act.canTerastallize ? `<label class="small"><input type="checkbox" id="tera"> Terastallize (${h(act.canTerastallize)})</label>` : '',
  ].join(' ') : '';
  el.innerHTML = `
    ${req.forceSwitch ? '<b>Choose a Pokémon to send in.</b>' : `<b>What will ${h(side.find(p => p.active)?.ident.split(': ')[1])} do?</b> ${gimmicks}`}
    ${moveBtns ? `<div class="moves">${moveBtns}</div>` : ''}
    <div class="switches">${switches.map(({ p, i }) => `<button class="sw" data-choice="switch ${i + 1}" ${canSwitch ? '' : 'disabled'}>${h(p.details.split(',')[0])}<small>${h(p.condition)}</small></button>`).join('')}</div>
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
      <h2>${win ? `You earned the ${h(g.badge)}!` : 'You lost.'}</h2>
      <p>${h(g.leader)}: "${h(win ? g.win : g.lose)}"</p>
      <div class="row" style="justify-content:center">
        <button class="primary" id="back">Back to ${h(g.region.name)}</button>
        <button id="again">${win ? 'Rematch' : 'Try again'}</button>
      </div>
    </div>`;
  document.getElementById('back').onclick = () => { st.worker.terminate(); active = null; go(`#/region/${g.region.id}`); };
  document.getElementById('again').onclick = () => startBattle(g);
}

// ---------- router ----------
function render() {
  if (active) { active.worker.terminate(); active = null; }
  const [, page, arg] = location.hash.split('/');
  if (page === 'team') return renderTeam();
  if (page === 'region') return renderRegion(arg);
  renderHome();
}
addEventListener('hashchange', render);
render();
