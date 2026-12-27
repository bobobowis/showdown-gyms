// UI: start screen, region map, team editor, battle screen. State saved in localStorage.
import { CREATURES, STARTERS, movepool, ITEMS } from './data/creatures.js';
import INFO from './data/moveinfo.json';
import { REGION } from './data/region.js';

const SAVE_KEY = 'showdown-gyms-save-v1';
const TYPE_COLORS = {
  Normal: '#a8a77a', Fire: '#ee8130', Water: '#6390f0', Electric: '#d9b820', Grass: '#7ac74c', Ice: '#71c8c4',
  Fighting: '#c22e28', Poison: '#a33ea1', Ground: '#d0a94c', Flying: '#a98ff3', Psychic: '#f95587', Bug: '#a6b91a',
  Rock: '#b6a136', Ghost: '#735797', Dragon: '#6f35fc', Dark: '#705746', Steel: '#9a9ab8', Fairy: '#d685ad',
};
const STATUS = { brn: 'BRN', par: 'PAR', slp: 'SLP', frz: 'FRZ', psn: 'PSN', tox: 'TOX' };
const app = document.getElementById('app');
const h = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- save ----------
function loadSave() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
}
function store(save) { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); }
let save = loadSave();

// ---------- shared bits ----------
const idOf = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
function art(id, size = 72) {
  const c = CREATURES[id];
  const [a, b = a] = c.types.map(t => TYPE_COLORS[t]);
  return `<div class="art" style="width:${size}px;height:${size}px;background:linear-gradient(135deg,${a},${b})">
    <span style="font-size:${size / 2.6}px">${h(c.name.slice(0, 2))}</span></div>`;
}
const typeTags = (types) => types.map(t => `<span class="type" style="background:${TYPE_COLORS[t]}">${t}</span>`).join('');

// ---------- start ----------
function renderStart() {
  const picked = new Set();
  const draw = () => {
    app.innerHTML = `
      <section class="panel start">
        <h1>Ashvale Gym Circuit</h1>
        <p>Pick 3 creatures to start. Beat a gym to earn its badge and recruit its creatures.</p>
        <label>Trainer name <input id="name" maxlength="18" value="${h(document.getElementById('name')?.value ?? 'Trainer')}"></label>
        <div class="grid">${STARTERS.map(id => `
          <button class="card ${picked.has(id) ? 'sel' : ''}" data-id="${id}">
            ${art(id)}<b>${CREATURES[id].name}</b>${typeTags(CREATURES[id].types)}
          </button>`).join('')}</div>
        <button id="go" class="primary" ${picked.size === 3 ? '' : 'disabled'}>Start journey (${picked.size}/3)</button>
      </section>`;
    app.querySelectorAll('.card').forEach(b => b.onclick = () => {
      const id = b.dataset.id;
      if (picked.has(id)) picked.delete(id); else if (picked.size < 3) picked.add(id);
      draw();
    });
    app.querySelector('#go').onclick = () => {
      save = { name: document.getElementById('name').value.trim() || 'Trainer', team: [...picked], unlocked: [...STARTERS], badges: [] };
      store(save);
      renderRegion();
    };
  };
  draw();
}

// ---------- region ----------
function renderRegion() {
  const nb = save.badges.length;
  app.innerHTML = `
    <section class="panel">
      <header class="row"><h1>${h(REGION.name)}</h1><span class="muted">Trainer ${h(save.name)} · ${nb} badge${nb === 1 ? '' : 's'}</span></header>
      <div class="badges">${REGION.gyms.map(g => `<span class="badge ${save.badges.includes(g.id) ? 'won' : ''}" style="--c:${g.color}" title="${h(g.badge)}">${h(g.badge.split(' ')[0])}</span>`).join('')}</div>
      <div class="gyms">${REGION.gyms.map(g => {
        const locked = (g.requires ?? 0) > nb;
        const won = save.badges.includes(g.id);
        return `<div class="gym ${locked ? 'locked' : ''}" style="--c:${g.color}">
          <div><b>${h(g.name)}</b><div class="muted">${h(g.leader)} · Lv ${g.level} · ${g.team.length} creatures</div>
          <div class="muted">${locked ? `Needs ${g.requires} badges` : won ? `✔ ${h(g.badge)}` : h(g.badge)}</div></div>
          <button class="primary" data-gym="${g.id}" ${locked ? 'disabled' : ''}>${won ? 'Rematch' : 'Challenge'}</button>
        </div>`;
      }).join('')}</div>
      <h2>Your box <span class="muted">(click to add/remove from team, max 6)</span></h2>
      <div class="grid small">${save.unlocked.map(id => {
        const pos = save.team.indexOf(id);
        return `<button class="card ${pos >= 0 ? 'sel' : ''}" data-id="${id}">${art(id, 48)}<b>${CREATURES[id].name}</b>${typeTags(CREATURES[id].types)}${pos >= 0 ? `<i class="pos">${pos + 1}</i>` : ''}</button>`;
      }).join('')}</div>
      <h2>Teambuilder <span class="muted">(moves, item, order: first = lead)</span></h2>
      <div class="builder">${save.team.map((id, i) => builderRow(id, i)).join('')}</div>
      <p class="muted"><button id="reset" class="link">Reset save</button></p>
    </section>`;
  app.querySelectorAll('.card').forEach(b => b.onclick = () => {
    const id = b.dataset.id;
    const i = save.team.indexOf(id);
    if (i >= 0) { if (save.team.length > 1) save.team.splice(i, 1); } else if (save.team.length < 6) save.team.push(id);
    store(save); renderRegion();
  });
  app.querySelectorAll('.builder select').forEach(sel => sel.onchange = () => {
    const { id, slot } = sel.dataset;
    const set = getSet(id);
    if (slot === 'item') set.item = sel.value;
    else {
      const k = Number(slot);
      const other = set.moves.indexOf(sel.value);
      if (other >= 0 && other !== k) set.moves[other] = set.moves[k];
      set.moves[k] = sel.value;
    }
    save.sets[id] = set; store(save); renderRegion();
  });
  app.querySelectorAll('[data-up]').forEach(b => b.onclick = () => {
    const i = Number(b.dataset.up);
    [save.team[i - 1], save.team[i]] = [save.team[i], save.team[i - 1]];
    store(save); renderRegion();
  });
  app.querySelectorAll('[data-gym]').forEach(b => b.onclick = () => startBattle(REGION.gyms.find(g => g.id === b.dataset.gym)));
  app.querySelector('#reset').onclick = () => { if (confirm('Erase badges and team?')) { localStorage.removeItem(SAVE_KEY); save = null; renderStart(); } };
}

// ---------- teambuilder ----------
function getSet(id) {
  save.sets ??= {};
  const c = CREATURES[id];
  const s = save.sets[id] ?? {};
  return { moves: [...(s.moves ?? c.moves)], item: s.item ?? c.item };
}
const moveLabel = (m) => {
  const i = INFO.moves[m];
  return `${m} · ${i.type} ${i.cat === 'Status' ? 'status' : `${i.bp} BP`}`;
};
function builderRow(id, i) {
  const c = CREATURES[id];
  const set = getSet(id);
  const pool = movepool(id);
  const st = c.baseStats;
  const moveSel = (k) => `<select data-id="${id}" data-slot="${k}" title="${h(INFO.moves[set.moves[k]]?.desc ?? '')}">${pool.map(m =>
    `<option value="${h(m)}" ${m === set.moves[k] ? 'selected' : ''}>${h(moveLabel(m))}</option>`).join('')}</select>`;
  return `<div class="brow">
    <div class="bmon">${art(id, 44)}<div><b>${h(c.name)}</b> ${i === 0 ? '<span class="lead">LEAD</span>' : `<button class="link" data-up="${i}">↑ move up</button>`}
      <div>${typeTags(c.types)} <span class="muted">${h(c.ability)}</span></div>
      <div class="muted stats">HP ${st.hp} · Atk ${st.atk} · Def ${st.def} · SpA ${st.spa} · SpD ${st.spd} · Spe ${st.spe}</div></div></div>
    <div class="bsets">${[0, 1, 2, 3].map(moveSel).join('')}
      <select data-id="${id}" data-slot="item" title="${h(INFO.items[set.item] ?? '')}">${ITEMS.map(it => `<option ${it === set.item ? 'selected' : ''}>${h(it)}</option>`).join('')}</select></div>
  </div>`;
}

// ---------- battle ----------
let worker = null;
function startBattle(gym) {
  worker?.terminate();
  worker = new Worker('build/worker.js', { type: 'module' });
  const st = { gym, request: null, log: [`${gym.leader}: "${gym.intro}"`], active: { p1: null, p2: null }, over: null, waiting: false };
  worker.onmessage = ({ data }) => {
    if (data.type === 'request') { st.request = data.request; st.waiting = false; }
    if (data.type === 'log') data.lines.forEach(l => applyLine(st, l));
    drawBattle(st);
  };
  worker.onerror = (e) => { st.log.push(`Engine error: ${e.message}`); drawBattle(st); };
  worker.postMessage({ type: 'start', gym, playerTeam: save.team.map(id => ({ id, ...getSet(id) })), playerName: save.name });
  drawBattle(st);
}

function parseHP(s) {
  const [hp, status] = s.split(' ');
  if (hp === '0') return { hp: 0, max: 100, status: 'fnt' };
  const [cur, max] = hp.split('/').map(Number);
  return { hp: cur, max, status: status || '' };
}
const nameOf = (ident) => ident.split(': ')[1];
const sideOf = (ident) => ident.slice(0, 2);

function applyLine(st, line) {
  const p = line.split('|').slice(1);
  const [cmd] = p;
  const who = (ident) => (sideOf(ident) === 'p1' ? '' : 'Foe ') + nameOf(ident);
  const say = (t) => st.log.push(t);
  switch (cmd) {
    case 'switch': case 'drag': {
      const side = sideOf(p[1]);
      st.active[side] = { name: nameOf(p[1]), level: (p[2].match(/L(\d+)/) || [])[1], ...parseHP(p[3]) };
      say(side === 'p1' ? `Go, ${nameOf(p[1])}!` : `${st.gym.leader} sent out ${nameOf(p[1])}!`);
      break;
    }
    case '-damage': case '-heal': case '-sethp': {
      const a = st.active[sideOf(p[1])];
      const prev = a ? a.hp / a.max : 0;
      if (a) Object.assign(a, parseHP(p[2]));
      const from = p[3]?.startsWith('[from]') ? ` (${p[3].replace('[from] ', '').replace('item: ', '')})` : '';
      if (a) {
        const delta = Math.round(Math.abs(prev - a.hp / a.max) * 100);
        if (delta) say(`${who(p[1])} ${cmd === '-damage' ? 'lost' : 'restored'} ${delta}% HP${from}.`);
      }
      break;
    }
    case 'move': say(`${who(p[1])} used ${p[2]}!`); break;
    case '-supereffective': say("It's super effective!"); break;
    case '-resisted': say("It's not very effective..."); break;
    case '-immune': say(`It doesn't affect ${who(p[1])}...`); break;
    case '-crit': say('A critical hit!'); break;
    case '-miss': say(`${who(p[1])}'s attack missed!`); break;
    case '-fail': say('But it failed!'); break;
    case '-status': { const a = st.active[sideOf(p[1])]; if (a) a.status = p[2]; say(`${who(p[1])} is now ${STATUS[p[2]] ?? p[2]}.`); break; }
    case '-curestatus': { const a = st.active[sideOf(p[1])]; if (a) a.status = ''; say(`${who(p[1])} recovered from ${STATUS[p[2]] ?? p[2]}.`); break; }
    case '-boost': say(`${who(p[1])}'s ${p[2].toUpperCase()} rose${p[3] > 1 ? ' sharply' : ''}!`); break;
    case '-unboost': say(`${who(p[1])}'s ${p[2].toUpperCase()} fell${p[3] > 1 ? ' harshly' : ''}!`); break;
    case '-weather': if (p[2] !== '[upkeep]') say(p[1] === 'none' ? 'The weather cleared.' : `Weather: ${p[1]}.`); break;
    case '-sidestart': say(`${p[2].replace('move: ', '')} was set on ${sideOf(p[1]) === 'p1' ? 'your' : 'the foe\'s'} side.`); break;
    case '-ability': say(`[${who(p[1])}'s ${p[2]}]`); break;
    case '-activate': say(`${who(p[1])}: ${p[2].replace(/^(move|ability|item): /, '')}`); break;
    case 'cant': say(`${who(p[1])} can't move (${STATUS[p[2]] ?? p[2]})!`); break;
    case 'faint': { const a = st.active[sideOf(p[1])]; if (a) { a.hp = 0; a.status = 'fnt'; } say(`${who(p[1])} fainted!`); break; }
    case 'turn': say(`— Turn ${p[1]} —`); break;
    case 'win': st.over = p[1] === save.name ? 'win' : 'lose'; onBattleEnd(st); break;
    case 'tie': st.over = 'lose'; onBattleEnd(st); break;
    case 'error': say(`(${p[1]})`); break;
  }
}

function onBattleEnd(st) {
  const g = st.gym;
  if (st.over === 'win') {
    st.log.push(`${g.leader}: "Well fought. The ${g.badge} is yours."`);
    st.newUnlocks = g.unlocks.filter(id => !save.unlocked.includes(id));
    if (!save.badges.includes(g.id)) save.badges.push(g.id);
    save.unlocked.push(...st.newUnlocks);
    store(save);
  } else {
    st.log.push(`${g.leader}: "Come back when you're stronger."`);
  }
}

function monCard(a, isFoe) {
  if (!a) return '<div class="mon empty"></div>';
  const id = idOf(a.name);
  const pct = Math.max(0, Math.round(a.hp / a.max * 100));
  const col = pct > 50 ? '#3fbf5f' : pct > 20 ? '#e0b030' : '#d9443b';
  return `<div class="mon ${isFoe ? 'foe' : ''} ${a.status === 'fnt' ? 'fainted' : ''}">
    ${CREATURES[id] ? art(id, 96) : ''}
    <div class="info"><b>${h(a.name)}</b> <span class="muted">Lv ${a.level ?? ''}</span> ${a.status && a.status !== 'fnt' ? `<span class="st">${STATUS[a.status] ?? a.status}</span>` : ''}
      <div class="hp"><div style="width:${pct}%;background:${col}"></div></div>
      <div class="muted">${isFoe ? `${pct}%` : `${a.hp}/${a.max} HP`}</div>
      ${CREATURES[id] ? typeTags(CREATURES[id].types) : ''}</div></div>`;
}

function controls(st) {
  if (st.over) {
    const unl = st.newUnlocks?.length ? `<p>New recruits: ${st.newUnlocks.map(id => CREATURES[id].name).join(', ')}</p>` : '';
    return `<div class="result ${st.over}"><h2>${st.over === 'win' ? `Victory! ${h(st.gym.badge)} earned` : 'Defeat'}</h2>${unl}
      <button class="primary" id="back">Back to ${h(REGION.name)}</button></div>`;
  }
  const r = st.request;
  if (!r || r.wait || st.waiting) return '<p class="muted">Waiting for opponent…</p>';
  const mons = r.side.pokemon;
  const switches = mons.map((m, i) => {
    const dead = m.condition.endsWith(' fnt') || m.condition === '0 fnt';
    const nm = m.ident.split(': ')[1];
    return `<button class="sw" data-choice="switch ${i + 1}" ${m.active || dead || r.active?.[0]?.trapped ? 'disabled' : ''}>${h(nm)}<small>${h(m.condition)}</small></button>`;
  }).join('');
  if (r.forceSwitch) return `<p><b>Choose your next creature:</b></p><div class="switches">${switches}</div>`;
  const moves = r.active[0].moves.map((m, i) => {
    const mv = m.move;
    return `<button class="mv" data-choice="move ${i + 1}" ${m.disabled || m.pp === 0 ? 'disabled' : ''} data-move="${h(mv)}">${h(mv)}<small>${m.pp}/${m.maxpp} PP</small></button>`;
  }).join('');
  return `<div class="moves">${moves}</div><div class="switches">${switches}</div>
    <button class="link" id="forfeit">Forfeit</button>`;
}

function drawBattle(st) {
  app.innerHTML = `
    <section class="panel battle" style="--c:${st.gym.color}">
      <header class="row"><b>${h(st.gym.name)}</b><span class="muted">vs ${h(st.gym.leader)}</span></header>
      <div class="field">${monCard(st.active.p2, true)}${monCard(st.active.p1, false)}</div>
      <div class="controls">${controls(st)}</div>
      <div class="log" id="log">${st.log.map(l => `<div>${h(l)}</div>`).join('')}</div>
    </section>`;
  const log = document.getElementById('log');
  log.scrollTop = log.scrollHeight;
  app.querySelectorAll('[data-choice]').forEach(b => b.onclick = () => {
    st.waiting = true;
    worker.postMessage({ type: 'choose', choice: b.dataset.choice });
    drawBattle(st);
  });
  app.querySelector('#forfeit')?.addEventListener('click', () => { worker.postMessage({ type: 'forfeit' }); });
  app.querySelector('#back')?.addEventListener('click', () => { worker.terminate(); worker = null; renderRegion(); });
}

if (save?.team?.length) renderRegion(); else renderStart();
