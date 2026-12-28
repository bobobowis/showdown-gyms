// Admin UI for content/: regions, gyms, leader teams and the starter team. Talks to scripts/admin.mjs, which
// validates every save (schema + upstream TeamValidator) and writes nothing when there is a problem.
const nav = document.getElementById('nav');
const editor = document.getElementById('editor');
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let data = { regions: [], starterTeam: '', backdrops: [], media: { trainers: [], tracks: {}, custom: { trainers: [], badges: [], music: [] }, badgeShapes: [], kinds: {} } };
let view = { kind: 'region', id: null }; // kind: region | new | starter
let draft = null; // region being edited, with gyms[].teamText
let isNew = false;
let starterDraft = null; // unsaved starter team text
let result = null; // last save outcome: { ok, error, problems, teamProblems, changed }
// Shared media helpers (src/media.js + assetContext), built into public/build/media-kit.js. Previews degrade to plain
// names when the build is missing.
const kit = await import('/build/media-kit.js').catch(() => null);
const config = await fetch('/config.json').then(r => r.json()).catch(() => ({}));
const ctx = kit?.assetContext(config.assets, new URLSearchParams(location.search), `${location.origin}/`); // the game is served at /
const urls = kit && kit.mediaUrls(ctx);
// A Showdown sprite the provider does not have falls back to the initials, as in the game.
document.addEventListener('error', e => {
  const img = e.target;
  if (img?.tagName === 'IMG' && img.dataset.fallback && img.getAttribute('src') !== img.dataset.fallback) img.src = img.dataset.fallback;
}, true);

async function api(method, url, body) {
  if (method !== 'GET') body ??= {}; // the server takes writes only as JSON
  const res = await fetch(url, {
    method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  return res.ok ? out : { ok: false, ...out };
}

async function load() {
  data = await api('GET', '/api/content');
}

const blankGym = n => ({ id: `gym-${n}`, leader: '', title: '', badge: '', level: 50, requires: [], boss: false, intro: '', win: '', lose: '', teamText: '', fresh: true });
const blankRegion = () => ({
  id: '', name: '', inspiredBy: '', color: '#4f8cff', backdrop: data.backdrops.includes('bg-city.png') ? 'bg-city.png' : data.backdrops[0],
  requires: { badges: 0 }, blurb: '', gyms: [blankGym(1)],
});

function open(kind, id) {
  view = { kind, id };
  result = null;
  isNew = kind === 'new';
  if (kind === 'region') draft = structuredClone(data.regions.find(r => r.id === id) || data.regions[0]);
  if (kind === 'new') draft = blankRegion();
  if (kind === 'starter') starterDraft = null;
  if (kind === 'variants') recolourDraft = null;
  if (draft && kind !== 'starter' && kind !== 'variants') view.id = draft.id;
  render();
}

// ---------- nav ----------
function renderNav() {
  const broken = data.problems?.length
    ? `<ul class="problems" data-testid="content-problems">${data.problems.map(p => `<li>${h(p)}</li>`).join('')}</ul><span class="small muted">Fix these files by hand; saves are blocked until then.</span>` : '';
  nav.innerHTML = `${broken}<b>Regions <span class="muted small">(game order)</span></b>
    ${data.regions.map((r, i) => `<div class="item ${view.kind === 'region' && view.id === r.id ? 'on' : ''}" style="--c:${h(r.color)}" data-testid="region-item-${h(r.id)}">
      <button data-open="${h(r.id)}">${h(r.name)}<br><span class="muted small">${h(r.id)} · ${r.gyms.length} gyms · needs ${r.requires.badges} badges</span></button>
      <button class="mini" data-move="${i}" data-dir="-1" title="Move up" ${i === 0 ? 'disabled' : ''} data-testid="region-up-${h(r.id)}">▲</button>
      <button class="mini" data-move="${i}" data-dir="1" title="Move down" ${i === data.regions.length - 1 ? 'disabled' : ''} data-testid="region-down-${h(r.id)}">▼</button>
    </div>`).join('')}
    <button data-testid="new-region" class="${view.kind === 'new' ? 'primary' : ''}">+ New region</button>
    <hr style="border-color:var(--line);width:100%">
    <button data-testid="edit-starter" class="${view.kind === 'starter' ? 'primary' : ''}">Starter team</button>
    <button data-testid="edit-variants" class="${view.kind === 'variants' ? 'primary' : ''}">Sprite variants</button>`;
  nav.querySelectorAll('[data-open]').forEach(b => b.onclick = () => open('region', b.dataset.open));
  nav.querySelectorAll('[data-move]').forEach(b => b.onclick = () => moveRegion(+b.dataset.move, +b.dataset.dir));
  nav.querySelector('[data-testid="new-region"]').onclick = () => open('new');
  nav.querySelector('[data-testid="edit-starter"]').onclick = () => open('starter');
  nav.querySelector('[data-testid="edit-variants"]').onclick = () => open('variants');
}

async function moveRegion(i, dir) {
  collect(); // keep unsaved edits in the open editor
  const ids = data.regions.map(r => r.id);
  [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
  result = await api('POST', '/api/regions/order', { ids });
  if (result.ok) { await load(); result.message = 'Order saved'; }
  render();
}

// ---------- outcome ----------
function statusHtml() {
  if (!result) return '<span class="status muted small" data-testid="status">Unsaved changes are lost on reload.</span>';
  if (result.ok) {
    const files = (result.changed || []).map(f => (f.startsWith('-') ? `removed ${f.slice(1)}` : f));
    return `<span class="status ok" data-testid="status">✔ ${h(result.message || 'Saved')}${files.length ? `: ${h(files.join(', '))}` : ' (no file changed)'}. Reload the game to see it.</span>`;
  }
  const teams = Object.keys(result.teamProblems || {});
  const where = teams.length ? ` (illegal team: ${teams.join(', ')})` : '';
  return `<span class="status bad" data-testid="status">✖ ${h((result.error || 'Not saved') + where)}</span>`;
}
function problemsHtml() {
  if (!result || result.ok || !result.problems?.length) return '';
  return `<ul class="problems" data-testid="problems">${result.problems.map(p => `<li>${h(p)}</li>`).join('')}</ul>`;
}
const teamProblemsHtml = (gymId, local) => {
  const list = local || result?.teamProblems?.[gymId];
  if (!list) return '';
  if (!list.length) return `<div class="ok small" data-testid="team-ok-${h(gymId)}">✔ Legal in the game format</div>`;
  return `<ul class="problems" data-testid="team-problems-${h(gymId)}">${list.map(p => `<li>${h(p)}</li>`).join('')}</ul>`;
};

// ---------- gym media ----------
const fileLabel = rel => rel.split('/').pop();
const opts = (list, value, label = x => x) => list.map(x => `<option value="${h(x)}" ${x === value ? 'selected' : ''}>${h(label(x))}</option>`).join('');
const unknown = (value, known) => (value && !known.includes(value) ? `<option value="${h(value)}" selected>${h(value)} (missing)</option>` : '');
const accept = kind => (kind === 'music' ? 'audio/mpeg,audio/ogg,.mp3,.ogg' : 'image/png,image/jpeg,image/webp');
const limit = kind => { const b = data.media.kinds[kind]?.maxBytes || 0; return b >= 1048576 ? `${b / 1048576} MB` : `${b / 1024} KB`; };
const uploadBtn = (kind, i) => `<label class="upload button" title="${h(data.media.kinds[kind]?.exts.join(', '))}, up to ${limit(kind)}">Upload…
  <input type="file" accept="${accept(kind)}" data-upload="${kind}" data-gym="${i}" data-testid="upload-${kind}-${i}"></label>`;

function trainerPreview(g) {
  if (!urls) return '';
  const fallback = kit.initialsSvg(g.leader || g.id, draft.color);
  return `<img class="preview" src="${h(urls.trainer(g.trainer) || fallback)}" data-fallback="${h(fallback)}" alt="" data-testid="trainer-preview-${h(g.id)}">`;
}
const badgePreview = g => (urls ? `<img class="preview" src="${h(urls.badge(g, draft.color))}" alt="" data-testid="badge-preview-${h(g.id)}">` : '');
function musicPreview(g) {
  const m = urls?.music(g.music, data.media.tracks);
  if (!m) return `<span class="small muted">${g.music ? '' : 'Showdown rotation (provider audio only)'}</span>`;
  if (!m.custom && !ctx.audio) return '<span class="small muted">No preview: asset provider is none (silent in game too)</span>';
  return `<audio controls preload="none" src="${h((m.custom ? ctx.base : ctx.root) + m.url)}" data-testid="music-preview-${h(g.id)}"></audio>`;
}

function mediaHtml(g, i) {
  const m = data.media;
  const custom = m.custom;
  const none = ctx?.provider === 'none' ? ' <span class="small muted">(provider none: Showdown sprites show as initials)</span>' : '';
  return `<div class="media wide" data-media="${i}">
    <div class="media-pick"><span>Trainer sprite${none}</span>
      <div class="row">${trainerPreview(g)}
        <select name="trainer" data-testid="trainer-${h(g.id)}"><option value="">Initials (no sprite)</option>
          ${unknown(g.trainer, [...custom.trainers, ...m.trainers])}
          <optgroup label="Custom (content/trainers)">${opts(custom.trainers, g.trainer, fileLabel)}</optgroup>
          <optgroup label="Showdown trainers">${opts(m.trainers, g.trainer)}</optgroup></select>
        ${uploadBtn('trainers', i)}</div></div>
    <div class="media-pick"><span>Badge image</span>
      <div class="row">${badgePreview(g)}
        <select name="badgeImage" data-testid="badge-image-${h(g.id)}"><option value="">Generated (region colour + shape)</option>
          ${unknown(g.badgeImage, custom.badges)}${opts(custom.badges, g.badgeImage, fileLabel)}</select>
        <select name="badgeShape" ${g.badgeImage ? 'hidden' : ''} data-testid="badge-shape-${h(g.id)}"><option value="">Shape: auto</option>${opts(m.badgeShapes, g.badgeShape)}</select>
        ${uploadBtn('badges', i)}</div></div>
    <div class="media-pick"><span>Battle music</span>
      <div class="row">
        <select name="music" data-testid="music-${h(g.id)}"><option value="">Showdown default (random)</option>
          ${unknown(g.music, [...custom.music, ...Object.keys(m.tracks)])}
          <optgroup label="Custom (content/music)">${opts(custom.music, g.music, fileLabel)}</optgroup>
          <optgroup label="Showdown tracks">${opts(Object.keys(m.tracks), g.music)}</optgroup></select>
        ${uploadBtn('music', i)}<span class="music-preview">${musicPreview(g)}</span></div></div>
    <div class="small" data-upload-out="${i}"></div>
  </div>`;
}

async function upload(input) {
  const kind = input.dataset.upload, i = +input.dataset.gym;
  const file = input.files[0];
  const out = editor.querySelector(`[data-upload-out="${i}"]`);
  if (!file) return;
  const max = data.media.kinds[kind].maxBytes;
  if (file.size > max) { out.innerHTML = `<span class="bad" data-testid="upload-error">✖ ${h(file.name)} is ${Math.ceil(file.size / 1024)} KB: the limit is ${limit(kind)}.</span>`; input.value = ''; return; }
  const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(file); });
  const res = await api('POST', '/api/media', { kind, name: file.name, data: b64 });
  if (!res.ok) { out.innerHTML = `<span class="bad" data-testid="upload-error">✖ ${h(res.error)}</span>`; input.value = ''; return; }
  collect();
  if (!data.media.custom[kind].includes(res.path)) data.media.custom[kind] = [...data.media.custom[kind], res.path].sort();
  draft.gyms[i][{ trainers: 'trainer', badges: 'badgeImage', music: 'music' }[kind]] = res.path;
  render();
  editor.querySelector(`[data-upload-out="${i}"]`).innerHTML = `<span class="ok" data-testid="upload-ok">✔ Uploaded content/${h(res.path)}${res.reused ? ' (same file already there)' : ''}. Save the region to use it.</span>`;
}

// ---------- region editor ----------
function gymHtml(g, i, all) {
  const earlier = all.slice(0, i);
  return `<fieldset class="gym-edit" data-gym-index="${i}" data-testid="gym-${h(g.id)}">
    <legend>Gym ${i + 1}${g.boss ? ' · Boss' : ''}: ${h(g.leader || g.id)}</legend>
    <div class="row" style="justify-content:flex-end;margin:-4px 0 6px">
      <button type="button" class="mini" data-gym-move="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} data-testid="gym-up-${h(g.id)}">▲ Up</button>
      <button type="button" class="mini" data-gym-move="${i}" data-dir="1" ${i === all.length - 1 ? 'disabled' : ''}>▼ Down</button>
      <button type="button" class="mini danger" data-gym-remove="${i}" data-testid="gym-remove-${h(g.id)}">Remove gym</button>
    </div>
    <div class="fields">
      <label><span>Id ${g.fresh ? '<span class="small">(a-z 0-9 -, fixed after save)</span>' : ''}</span><input name="id" value="${h(g.id)}" ${g.fresh ? '' : 'readonly'} pattern="[a-z0-9\\-]+"></label>
      <label>Leader<input name="leader" value="${h(g.leader)}"></label>
      <label>Title<input name="title" value="${h(g.title)}"></label>
      <label>Badge<input name="badge" value="${h(g.badge)}"></label>
      <label>Level<input name="level" type="number" min="1" max="100" value="${h(g.level)}"></label>
      <label class="check"><input name="boss" type="checkbox" ${g.boss ? 'checked' : ''}> Boss gym</label>
      <div class="wide"><span class="small muted">Unlocks after these badges of this region:</span>
        <div class="reqs">${earlier.length ? earlier.map(e => `<label><input type="checkbox" name="requires" value="${h(e.id)}" ${g.requires.includes(e.id) ? 'checked' : ''}> ${h(e.badge || e.id)}</label>`).join('') : '<span class="muted small">none (first gym)</span>'}
        ${g.requires.filter(r => !earlier.some(e => e.id === r)).map(r => `<label class="bad"><input type="checkbox" name="requires" value="${h(r)}" checked> ${h(r)} (not an earlier gym)</label>`).join('')}</div>
      </div>
      ${mediaHtml(g, i)}
    </div>
    <div class="lines">
      <label>Intro line<input name="intro" value="${h(g.intro)}"></label>
      <label>Win line (leader says when you win)<input name="win" value="${h(g.win)}"></label>
      <label>Lose line (leader says when you lose)<input name="lose" value="${h(g.lose)}"></label>
      <div class="team-block"><span>Team <span class="small muted">(each set fights at the gym level unless it has a Level line)</span></span>
        <div class="team-editor" data-team-editor="${i}"></div>
        <details class="team-text"><summary class="small">Showdown text (paste / export)</summary>
          <textarea class="team" name="teamText" spellcheck="false" data-testid="team-${h(g.id)}">${h(g.teamText)}</textarea></details></div>
      <div class="row"><button type="button" data-open-editor="${i}" data-testid="open-editor-${h(g.id)}">Edit in teambuilder</button>
        <button type="button" data-validate="${i}" data-testid="validate-${h(g.id)}">Validate team</button>
        <div class="grow" data-team-out="${i}">${teamProblemsHtml(g.id)}</div></div>
    </div>
  </fieldset>`;
}

function renderRegion() {
  const r = draft;
  editor.innerHTML = `<form class="panel" id="region-form" style="--c:${h(r.color)}" autocomplete="off">
    <h2 style="margin-top:0">${isNew ? 'New region' : h(r.name)}</h2>
    <div class="fields">
      <label><span>Id ${isNew ? '<span class="small">(a-z 0-9 -, also the file name)</span>' : ''}</span><input name="id" value="${h(r.id)}" ${isNew ? '' : 'readonly'} data-testid="region-id"></label>
      <label>Name<input name="name" value="${h(r.name)}" data-testid="region-name"></label>
      <label>Theme (inspired by)<input name="inspiredBy" value="${h(r.inspiredBy)}"></label>
      <label>Colour<span class="swatch"><input type="color" name="colorPick" value="${h(r.color)}"><input name="color" value="${h(r.color)}" data-testid="region-color"></span></label>
      <label>Battle backdrop<select name="backdrop">${data.backdrops.map(b => `<option ${b === r.backdrop ? 'selected' : ''}>${h(b)}</option>`).join('')}</select></label>
      <label>Badges required<input name="badges" type="number" min="0" value="${h(r.requires.badges)}" data-testid="region-badges"></label>
      <label class="wide">Blurb<textarea class="blurb" name="blurb">${h(r.blurb)}</textarea></label>
    </div>
    <h3 style="margin:16px 0 8px">Gyms <span class="muted small">(in order: a gym can only require earlier ones)</span></h3>
    <div id="gyms">${r.gyms.map((g, i, all) => gymHtml(g, i, all)).join('')}</div>
    <button type="button" data-testid="add-gym">+ Add gym</button>
    <div class="actions">
      <button type="submit" class="primary" data-testid="save">${isNew ? 'Create region' : 'Save region'}</button>
      ${isNew ? '' : '<button type="button" class="danger" data-testid="remove-region">Remove region</button>'}
      ${statusHtml()}
    </div>
    ${problemsHtml()}
  </form>`;
  const form = editor.querySelector('form');
  form.colorPick.oninput = () => { form.color.value = form.colorPick.value; };
  form.color.onchange = () => { if (/^#[0-9a-f]{6}$/i.test(form.color.value)) form.colorPick.value = form.color.value; };
  form.onsubmit = e => { e.preventDefault(); saveRegion(); };
  form.querySelector('[data-testid="add-gym"]').onclick = () => {
    collect();
    const used = new Set(data.regions.flatMap(x => x.gyms.map(g => g.id)).concat(draft.gyms.map(g => g.id)));
    let n = draft.gyms.length + 1;
    while (used.has(`gym-${n}`)) n++;
    draft.gyms.push(blankGym(n));
    render();
  };
  form.querySelectorAll('[data-gym-move]').forEach(b => b.onclick = () => {
    collect();
    const i = +b.dataset.gymMove, j = i + +b.dataset.dir;
    [draft.gyms[i], draft.gyms[j]] = [draft.gyms[j], draft.gyms[i]];
    render();
  });
  form.querySelectorAll('[data-gym-remove]').forEach(b => b.onclick = () => {
    collect();
    const g = draft.gyms[+b.dataset.gymRemove];
    if (!confirm(`Remove gym ${g.leader || g.id}? Its team file is deleted on save (git keeps the history).`)) return;
    draft.gyms.splice(+b.dataset.gymRemove, 1);
    render();
  });
  form.querySelectorAll('[data-validate]').forEach(b => b.onclick = async () => {
    collect();
    const i = +b.dataset.validate;
    const out = await api('POST', '/api/validate', { text: draft.gyms[i].teamText });
    form.querySelector(`[data-team-out="${i}"]`).innerHTML = teamProblemsHtml(draft.gyms[i].id, out.problems || [out.error]);
  });
  form.querySelector('[data-testid="remove-region"]')?.addEventListener('click', removeRegion);
  form.querySelectorAll('[data-upload]').forEach(inp => inp.onchange = () => upload(inp));
  // Pickers update their preview in place (no re-render: an open teambuilder stays open).
  form.querySelectorAll('[data-media]').forEach(box => box.onchange = e => {
    if (!['trainer', 'badgeImage', 'badgeShape', 'music'].includes(e.target.name)) return;
    const g = { ...draft.gyms[+box.dataset.media], leader: box.closest('fieldset').querySelector('[name="leader"]').value };
    for (const k of ['trainer', 'badgeImage', 'badgeShape', 'music']) g[k] = box.querySelector(`[name="${k}"]`).value || undefined;
    box.querySelector('[name="badgeShape"]').hidden = !!g.badgeImage;
    const swap = (sel, html) => { const el = box.querySelector(sel); if (el && html) el.outerHTML = html; };
    swap('[data-testid^="trainer-preview-"]', trainerPreview(g));
    swap('[data-testid^="badge-preview-"]', badgePreview(g));
    box.querySelector('.music-preview').innerHTML = musicPreview(g);
  });
  form.querySelectorAll('[data-open-editor]').forEach(b => b.onclick = () => {
    const i = +b.dataset.openEditor;
    const fs = form.querySelector(`fieldset[data-gym-index="${i}"]`);
    openTeamEditor(fs.querySelector('[data-team-editor]'), fs.querySelector('[name="teamText"]'));
    form.querySelectorAll('[data-open-editor]').forEach(x => { x.disabled = x === b; });
  });
}

// ---------- team editor ----------
// Pokémon Showdown's own teambuilder (public/teambuilder.html via build/team-embed.js). The textarea stays the
// source the form saves; the editor writes its export text into it, and pasted text goes back into the editor.
// One editor at a time: each loads the full teambuilder tables.
let teamEditor = null;
let teamTextarea = null;
async function openTeamEditor(container, textarea) {
  teamEditor?.destroy();
  if (teamTextarea) teamTextarea.oninput = null; // the previous gym's text box must not drive the new editor
  document.querySelectorAll('[data-team-editor], [data-starter-editor]').forEach(c => c.replaceChildren());
  // Loaded on first use, so the admin still works when public/build has not been rebuilt yet.
  const { mountTeamEditor } = await import('/build/team-embed.js');
  const mine = mountTeamEditor(container, { base: '/', text: textarea.value, variants: data.media.variants, onChange: t => { textarea.value = t; } });
  teamEditor = mine;
  teamTextarea = textarea;
  textarea.oninput = () => { if (teamEditor === mine) mine.setText(textarea.value); };
}

/** Reads the form back into draft. */
function collect() {
  const starter = editor.querySelector('#starter-form');
  if (starter) { starterDraft = starter.text.value; return; }
  const form = editor.querySelector('#region-form');
  if (!form) return;
  const v = n => form.querySelector(`:scope > .fields [name="${n}"]`).value; // gym fieldsets reuse names (id)
  Object.assign(draft, {
    id: v('id').trim(), name: v('name'), inspiredBy: v('inspiredBy'), color: v('color').trim(), backdrop: v('backdrop'),
    blurb: v('blurb'), requires: { badges: Number(v('badges')) },
  });
  form.querySelectorAll('fieldset.gym-edit').forEach(fs => {
    const g = draft.gyms[+fs.dataset.gymIndex];
    const f = n => fs.querySelector(`[name="${n}"]`);
    Object.assign(g, {
      id: f('id').value.trim(), leader: f('leader').value, title: f('title').value, badge: f('badge').value,
      level: Number(f('level').value), boss: f('boss').checked, intro: f('intro').value, win: f('win').value, lose: f('lose').value,
      teamText: f('teamText').value,
      requires: [...fs.querySelectorAll('[name="requires"]:checked')].map(c => c.value),
      trainer: f('trainer').value || undefined, badgeImage: f('badgeImage').value || undefined,
      badgeShape: f('badgeShape').value || undefined, music: f('music').value || undefined,
    });
  });
}

async function saveRegion() {
  collect();
  const wasNew = isNew;
  const body = { ...draft, gyms: draft.gyms.map(({ fresh, ...g }) => g) };
  result = isNew
    ? await api('POST', '/api/regions', body)
    : await api('PUT', `/api/regions/${encodeURIComponent(draft.id)}`, body);
  if (result.ok) {
    const id = draft.id;
    await load();
    const keep = result;
    open('region', id);
    result = { ...keep, message: wasNew ? 'Region created' : 'Saved' };
  }
  render();
}

async function removeRegion() {
  if (!confirm(`Remove region ${draft.name}? Its region file and team files are deleted (git keeps the history).`)) return;
  result = await api('DELETE', `/api/regions/${encodeURIComponent(draft.id)}`);
  if (result.ok) {
    const keep = { ...result, message: `Removed ${draft.name}` };
    await load();
    open('region', data.regions[0]?.id);
    result = keep;
  }
  render();
}

// ---------- starter team ----------
function renderStarter() {
  editor.innerHTML = `<form class="panel" id="starter-form">
    <h2 style="margin-top:0">Starter team</h2>
    <p class="muted small">The team a new save starts with (content/starter-team.txt). Existing saves keep their own team.</p>
    <div class="team-editor" data-starter-editor></div>
    <details class="team-text"><summary class="small">Showdown text (paste / export)</summary>
      <textarea class="team" name="text" spellcheck="false" data-testid="starter-text">${h(starterDraft ?? data.starterTeam)}</textarea></details>
    <div class="actions"><button type="submit" class="primary" data-testid="save">Save starter team</button>${statusHtml()}</div>
    ${problemsHtml()}
  </form>`;
  const form = editor.querySelector('form');
  openTeamEditor(form.querySelector('[data-starter-editor]'), form.text);
  form.onsubmit = async e => {
    e.preventDefault();
    const text = form.text.value;
    result = await api('PUT', '/api/starter', { text });
    starterDraft = text;
    if (result.ok) { await load(); starterDraft = null; result.message = 'Starter team saved'; }
    render();
  };
}

// ---------- sprite variants ----------
// Recolours (content/variants.json): a name and hue/saturation/brightness, drawn as a CSS filter over the provider's
// sprite. Custom sprites (content/sprites/<species id>.png|gif, optional -back): uploaded here, used at once. Sets pick
// either in the strip under each team editor ("Variant: <name>" in the Showdown text).
let recolourDraft = null; // [{ id, name, hue, saturation, brightness }] being edited
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
// An original sample (colour wheel) to preview a recolour: no game art.
const SAMPLE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="none" stroke-width="12" stroke="url(#g)"/><defs><linearGradient id="g"><stop offset="0" stop-color="#e33"/><stop offset=".33" stop-color="#ec3"/><stop offset=".66" stop-color="#3b5"/><stop offset="1" stop-color="#36e"/></linearGradient></defs></svg>')}`;
const filterOf = r => `hue-rotate(${Number(r.hue) || 0}deg) saturate(${r.saturation ?? 100}%) brightness(${r.brightness ?? 100}%)`;
function renderVariants() {
  recolourDraft ??= Object.entries(data.recolours || {}).map(([id, r]) => ({ id, hue: 0, saturation: 100, brightness: 100, ...r }));
  const sprites = Object.entries(data.media.variants?.sprites || {});
  const num = (r, i, k, lo, hi) => `<label>${k} <input type="number" name="${k}" min="${lo}" max="${hi}" step="1" value="${h(r[k])}" data-testid="recolour-${k}-${i}"></label>`;
  editor.innerHTML = `<form class="panel" id="variants-form">
    <h2 style="margin-top:0">Sprite variants</h2>
    <p class="muted small">A set picks one in the strip under its team editor; the Showdown text carries it as <code>Variant: &lt;name&gt;</code> (and Showdown's own <code>Shiny: Yes</code>).
      Recolours are CSS filters over the asset provider's sprite (content/variants.json). Custom sprites replace it (content/sprites/).</p>
    <h3>Recolours</h3>
    <div class="recolours">${recolourDraft.map((r, i) => `<div class="recolour row" data-recolour="${i}">
      <img class="preview" src="${SAMPLE}" style="filter:${h(filterOf(r))}" alt="" data-testid="recolour-preview-${i}">
      <label>Name <input name="name" value="${h(r.name)}" maxlength="24" data-testid="recolour-name-${i}"></label>
      ${num(r, i, 'hue', -180, 180)}${num(r, i, 'saturation', 0, 300)}${num(r, i, 'brightness', 0, 300)}
      <span class="muted small">${h(r.id || '(new)')}</span>
      <button type="button" class="danger" data-remove-recolour="${i}">Remove</button></div>`).join('')}</div>
    <div class="actions"><button type="button" data-testid="add-recolour">+ Recolour</button>
      <button type="submit" class="primary" data-testid="save">Save recolours</button>${statusHtml()}</div>
    ${problemsHtml()}
    <h3>Custom sprites</h3>
    <div class="sprites">${sprites.length ? sprites.map(([id, s]) => `<figure class="sprite" data-testid="sprite-${h(id)}">
      <img class="preview" src="/custom/${h(s.front)}" alt="${h(id)}">${s.back ? `<img class="preview" src="/custom/${h(s.back)}" alt="${h(id)} back">` : ''}
      <figcaption class="small">${h(id)}<br><span class="muted">${s.w}×${s.h}${s.back ? `, back ${s.bw}×${s.bh}` : ''}</span></figcaption></figure>`).join('') : '<p class="muted small">None yet.</p>'}</div>
    <div class="row">
      <label class="small">Species <input id="sprite-species" placeholder="pikachu" data-testid="sprite-species"></label>
      <label class="small"><input type="checkbox" id="sprite-back" data-testid="sprite-back"> Back sprite</label>
      <label class="upload button" title="png or gif, up to ${limit('sprites')}">Upload sprite…<input type="file" accept=".png,.gif,image/png,image/gif" data-testid="upload-sprite"></label>
      <span class="small" data-testid="sprite-out"></span>
    </div>
  </form>`;
  const form = editor.querySelector('form');
  const read = () => form.querySelectorAll('[data-recolour]').forEach(row => {
    const r = recolourDraft[+row.dataset.recolour];
    const v = n => row.querySelector(`[name="${n}"]`).value;
    Object.assign(r, { name: v('name'), hue: Number(v('hue')), saturation: Number(v('saturation')), brightness: Number(v('brightness')) });
    row.querySelector('img').style.filter = filterOf(r);
  });
  form.oninput = read;
  form.querySelector('[data-testid="add-recolour"]').onclick = () => { read(); recolourDraft.push({ id: '', name: '', hue: 0, saturation: 100, brightness: 100 }); renderVariants(); };
  form.querySelectorAll('[data-remove-recolour]').forEach(b => b.onclick = () => { read(); recolourDraft.splice(+b.dataset.removeRecolour, 1); renderVariants(); });
  form.onsubmit = async e => {
    e.preventDefault();
    read();
    const recolours = {};
    // Existing ids first; a new row gets an id from its name that no other row uses (never overwrites one).
    for (const { id, ...r } of recolourDraft) if (id) recolours[id] = r;
    for (const { id, ...r } of recolourDraft) {
      if (id) continue;
      const stem = slug(r.name) || 'recolour';
      let key = stem;
      for (let n = 2; key in recolours; n++) key = `${stem}-${n}`;
      recolours[key] = r;
    }
    result = await api('PUT', '/api/recolours', { recolours });
    if (result.ok) { await load(); recolourDraft = null; result.message = 'Recolours saved'; }
    render();
  };
  form.querySelector('[data-testid="upload-sprite"]').onchange = async e => {
    const out = form.querySelector('[data-testid="sprite-out"]');
    const file = e.target.files[0];
    const species = form.querySelector('#sprite-species').value.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!file) return;
    if (!species) { out.innerHTML = '<span class="bad" data-testid="upload-error">✖ Type the species first.</span>'; e.target.value = ''; return; }
    const b64 = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(file); });
    const res = await api('POST', '/api/media', { kind: 'sprites', name: `${species}${form.querySelector('#sprite-back').checked ? '-back' : ''}`, data: b64 });
    if (!res.ok) { out.innerHTML = `<span class="bad" data-testid="upload-error">✖ ${h(res.error)}</span>`; e.target.value = ''; return; }
    read();
    await load();
    renderVariants();
    editor.querySelector('[data-testid="sprite-out"]').innerHTML = `<span class="ok" data-testid="upload-ok">✔ Uploaded content/${h(res.path)}. Pick "Custom sprite" for that species in a team.</span>`;
  };
}

function render() {
  teamEditor?.destroy();
  teamEditor = null;
  if (teamTextarea) teamTextarea.oninput = null;
  teamTextarea = null;
  renderNav();
  if (view.kind === 'starter') renderStarter();
  else if (view.kind === 'variants') renderVariants();
  else if (draft) renderRegion();
  else editor.innerHTML = '<p class="muted">No regions yet: add one.</p>';
}

await load();
open('region', data.regions[0]?.id);
