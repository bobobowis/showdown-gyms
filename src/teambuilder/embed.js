// Parent side of the team editor frame (see frame.js). Used by the game's teambuilder and by the admin.
// mountTeamEditor(container, { text, onChange, variants }) → { setText(text), getText(), frame, destroy() }
// Below the frame, a strip lists the team's sets with their sprite variant (src/variants.js): Shiny (the upstream
// field) and our Variant line (a recolour from content/variants.json, or Custom = content/sprites/<species>.png). The
// editor is upstream and unmodified, so these two live outside it, in the same Showdown text.
import { readVariants, writeVariants, resolveVariant, customSprite, CUSTOM_VARIANT, emptyCatalog } from '../variants.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STRIP_CSS = `.variant-strip{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;padding:8px 0;font-size:13px}
.variant-strip .vs-set{display:inline-flex;gap:6px;align-items:center;border:1px solid rgba(127,127,127,.35);border-radius:6px;padding:3px 8px}
.variant-strip .vs-set b{font-weight:600}.variant-strip label{display:inline-flex;flex-direction:row;gap:3px;align-items:center;color:inherit}
.variant-strip select{font:inherit;padding:2px 4px}`;

export function mountTeamEditor(container, { text = '', onChange = () => {}, base = '', variants = emptyCatalog() } = {}) {
  const frame = document.createElement('iframe');
  frame.className = 'team-editor-frame';
  frame.title = 'Team editor (Pokémon Showdown teambuilder)';
  frame.src = `${base}teambuilder.html${location.search}`;
  // Fixed height, the editor scrolls inside: upstream lays it out as a pane, and sizing the frame to its content
  // feeds back into the layout (the stats panel and search results grow with the viewport).
  frame.style.cssText = 'width:100%;border:0;display:block;height:min(85vh,900px);min-height:520px';
  const strip = document.createElement('div');
  strip.className = 'variant-strip';
  strip.dataset.testid = 'variant-strip';
  if (!document.getElementById('variant-strip-css')) {
    document.head.append(Object.assign(document.createElement('style'), { id: 'variant-strip-css', textContent: STRIP_CSS }));
  }
  let current = text;
  let ready = false;
  const post = () => ready && frame.contentWindow?.postMessage({ type: 'tb:set', text: current, variants }, location.origin);

  const options = v => {
    const r = resolveVariant(v.variant, variants);
    const hasSprite = !!customSprite(variants, v.id);
    const opts = [['', 'Normal'], ...Object.values(variants.recolours || {}).map(x => [x.name, x.name])];
    if (hasSprite || r?.kind === 'custom') opts.push([CUSTOM_VARIANT, hasSprite ? 'Custom sprite' : 'Custom sprite (missing)']);
    const selected = !r ? '' : r.kind === 'recolour' ? r.recolour.name : r.kind === 'custom' ? CUSTOM_VARIANT : v.variant;
    if (r?.kind === 'unknown') opts.push([v.variant, `${v.variant} (unknown)`]);
    return opts.map(([val, label]) => `<option value="${esc(val)}" ${val === selected ? 'selected' : ''}>${esc(label)}</option>`).join('');
  };
  function renderStrip() {
    const sets = readVariants(current).filter(v => v.id);
    strip.innerHTML = !sets.length ? '' : `<span class="muted small">Sprite variants:</span>${sets.map(v => `
      <span class="vs-set" data-variant-set="${esc(v.id)}"><b>${esc(v.species)}</b>
        <label title="Showdown's Shiny: the asset provider's shiny sprite"><input type="checkbox" data-shiny ${v.shiny ? 'checked' : ''}> Shiny</label>
        <select data-variant aria-label="Sprite variant of ${esc(v.species)}">${options(v)}</select></span>`).join('')}`;
    strip.querySelectorAll('[data-variant-set]').forEach(el => {
      const id = el.dataset.variantSet;
      const apply = change => { current = writeVariants(current, { [id]: change }); post(); renderStrip(); onChange(current); };
      el.querySelector('[data-shiny]').onchange = e => apply({ shiny: e.target.checked });
      el.querySelector('[data-variant]').onchange = e => apply({ variant: e.target.value || null });
    });
  }

  const onMessage = e => {
    if (e.source !== frame.contentWindow || e.origin !== location.origin) return;
    const { type } = e.data || {};
    if (type === 'tb:ready') { ready = true; post(); }
    else if (type === 'tb:change') { current = e.data.text; renderStrip(); onChange(current); }
  };
  window.addEventListener('message', onMessage);
  container.replaceChildren(frame, strip);
  renderStrip();
  return {
    frame,
    getText: () => current,
    setText(t) { current = String(t ?? ''); post(); renderStrip(); },
    destroy() { window.removeEventListener('message', onMessage); frame.remove(); strip.remove(); },
  };
}
