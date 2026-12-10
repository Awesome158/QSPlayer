import { h, modal } from './dialogs.js';
/**
 * Browser mode's Open dialog. The page cannot learn where a file picked with the system dialog lives, so it browses this
 * machine's folders through the local server instead; the game it returns is then served from its own folder.
 * Resolves to the chosen game file or folder path, or null.
 */
export function browseForGame({ startDir = null, folder = false } = {}) {
  let done = () => {}, cur = null, busy = 0;
  const pathIn = h('input', { type: 'text', class: 'field fb-path', spellcheck: 'false', 'aria-label': 'Folder or game path' });
  const list = h('div', { class: 'fb-list', role: 'listbox', tabindex: '0' });
  const err = h('div', { class: 'fb-err', role: 'alert' });
  const upBtn = h('button', { class: 'btn', title: 'Parent folder', onclick: () => cur?.parent && go(cur.parent) }, '⬆');
  const homeBtn = h('button', { class: 'btn', title: 'Home folder', onclick: () => go(cur?.home || '') }, '🏠');
  const roots = h('select', { class: 'field fb-roots', title: 'Drive', onchange: () => go(roots.value) });
  const filter = h('input', { type: 'search', class: 'field fb-filter', placeholder: 'Filter…', oninput: () => paint() });
  let sel = -1, shown = [];
  const pick = (e) => { if (!e) return; const full = join(cur.dir, e.name, cur.sep); if (e.dir) go(full); else done(full); };
  const join = (d, n, sep) => (d.endsWith(sep) ? d + n : d + sep + n);
  function paint() {
    const q = filter.value.trim().toLowerCase(); shown = (cur?.entries || []).filter((e) => !q || e.name.toLowerCase().includes(q));
    if (sel >= shown.length) sel = shown.length - 1;
    list.replaceChildren(...shown.map((e, i) => h('button', { class: 'menuitem fb-item' + (e.dir ? '' : ' fb-game') + (i === sel ? ' sel' : ''), role: 'option', title: e.name, onclick: () => pick(e) },
      h('span', { class: 'fb-ico' }, e.dir ? '📁' : '🎮'), h('span', { class: 'fb-name' }, e.name))));
    if (cur && !shown.length) list.append(h('div', { class: 'fb-empty' }, q ? 'Nothing matches.' : 'No folders or .qsp games here.'));
    list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }
  async function go(dir) {
    const my = ++busy; err.textContent = '';
    try {
      const r = await fetch('/__fs__/list?dir=' + encodeURIComponent(dir || '')), j = await r.json();
      if (my !== busy) return; if (!r.ok) throw new Error(j.error || r.statusText);
      cur = j; pathIn.value = j.dir; filter.value = ''; sel = -1; upBtn.disabled = !j.parent;
      roots.hidden = j.roots.length < 2; roots.replaceChildren(...j.roots.map((d) => h('option', { value: d, selected: j.dir.toLowerCase().startsWith(d.toLowerCase()) }, d)));
      paint(); list.scrollTop = 0;
    } catch (e) { if (my === busy) err.textContent = String(e.message || e); }
  }
  pathIn.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return; e.preventDefault(); e.stopPropagation(); const v = pathIn.value.trim().replace(/^"(.*)"$/, '$1');
    if (/\.(qsp|gam)$/i.test(v)) done(v); else go(v);
  });
  const onKey = (e) => {
    if (e.target === pathIn) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { sel = Math.max(0, Math.min(shown.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1))); paint(); e.preventDefault(); }
    else if (e.key === 'Enter' && sel >= 0) { e.preventDefault(); e.stopPropagation(); pick(shown[sel]); }
    else if (e.key === 'Backspace' && e.target !== filter && cur?.parent) { e.preventDefault(); go(cur.parent); }
  };
  const body = h('div', { class: 'fb' }, h('div', { class: 'fb-bar' }, upBtn, homeBtn, roots, pathIn), filter, list, err,
    h('div', { class: 'fb-hint' }, folder ? 'Go into the game folder, then press “Open this folder”.' : 'Click a 🎮 game to play it. Its whole folder is served, so images, CSS, sounds and videos load.'));
  go(startDir || '');
  return modal({ title: folder ? 'Open game folder' : 'Open game', body, width: 620, cancelValue: null, onKey, onReady: (d) => { done = d; setTimeout(() => filter.focus(), 0); },
    buttons: [{ label: 'Cancel', value: null }, { label: 'Open this folder', value: () => cur?.dir || null }] });
}
