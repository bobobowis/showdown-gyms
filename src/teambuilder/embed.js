// Parent side of the team editor frame (see frame.js). Used by the game's teambuilder and by the admin.
// mountTeamEditor(container, { text, onChange }) → { setText(text), getText(), frame, destroy() }
export function mountTeamEditor(container, { text = '', onChange = () => {}, base = '' } = {}) {
  const frame = document.createElement('iframe');
  frame.className = 'team-editor-frame';
  frame.title = 'Team editor (Pokémon Showdown teambuilder)';
  frame.src = `${base}teambuilder.html${location.search}`;
  // Fixed height, the editor scrolls inside: upstream lays it out as a pane, and sizing the frame to its content
  // feeds back into the layout (the stats panel and search results grow with the viewport).
  frame.style.cssText = 'width:100%;border:0;display:block;height:min(85vh,900px);min-height:520px';
  let current = text;
  let ready = false;
  const post = () => ready && frame.contentWindow?.postMessage({ type: 'tb:set', text: current }, location.origin);
  const onMessage = e => {
    if (e.source !== frame.contentWindow || e.origin !== location.origin) return;
    const { type } = e.data || {};
    if (type === 'tb:ready') { ready = true; post(); }
    else if (type === 'tb:change') { current = e.data.text; onChange(current); }
  };
  window.addEventListener('message', onMessage);
  container.replaceChildren(frame);
  return {
    frame,
    getText: () => current,
    setText(t) { current = String(t ?? ''); post(); },
    destroy() { window.removeEventListener('message', onMessage); frame.remove(); },
  };
}
