import { GameView } from './gameview.js';
import { h } from './dialogs.js';
import { sanitizeInto } from '../util/text.js';

export const PANELS = {
  main: { title: 'Main description' }, stats: { title: 'Stats' }, actions: { title: 'Actions' }, objects: { title: 'Inventory' },
  input: { title: 'Input' }, view: { title: 'Image / Video' }, history: { title: 'Rollback' }, debug: { title: 'Console' },
};
class Base {
  constructor(app, id) { this.app = app; this.id = id; this.element = h('div', { class: 'panel panel-' + id }); }
  init(p) { this.api = p.api; this.app.panelReady(this); }
  dispose() { this.app.panelGone(this); }
  update() {}
}
class ViewPanel extends Base {
  constructor(app, id, key) {
    super(app, id); this.key = key;
    this.view = new GameView({ onExec: (c) => app.execCode(c), onZoom: (s) => app.zoom(s), onKey: (k) => app.onKey(k), onOpen: (u) => app.openUrl(u), onClick: () => app.onUserClick(), onNeed: (p) => app.fileBlob(p) });
    this.element.append(this.view.el);
  }
  update(snap) {
    const s = snap.style, fs = this.app.fs;
    if (fs) this.view.setBase(fs.baseUrl, !fs.registered && !fs.remote);
    const text = this.key === 'main' ? snap.mainDesc : snap.varsDesc;
    if (text !== undefined) this.view.setText(text, { useHtml: s.useHtml, noScroll: s.noScroll });
    this.view.setHead(s.useHtml && this.app.fs ? (this.key === 'main' ? s.mainHead : s.statHead) : '');
  }
}
class ListPanel extends Base {
  constructor(app, id) {
    super(app, id); this.list = h('div', { class: 'list', tabindex: '0', role: 'listbox' }); this.element.append(this.list); this.sel = -1; this.items = [];
    this.list.addEventListener('keydown', (e) => {
      if (!this.items.length) return;
      if (e.key === 'ArrowDown') { this.move(1); e.preventDefault(); } else if (e.key === 'ArrowUp') { this.move(-1); e.preventDefault(); }
      else if (e.key === 'Enter' || e.key === ' ') { this.activate(Math.max(0, this.sel)); e.preventDefault(); }
    });
  }
  move(d) { const n = this.items.length; this.sel = (Math.max(this.sel, d > 0 ? -1 : 0) + d + n) % n; this.items.forEach((el, i) => el.classList.toggle('sel', i === this.sel)); this.items[this.sel]?.scrollIntoView({ block: 'nearest' }); }
  fill(entries, selIndex, useHtml, hotkeys) {
    const sig = JSON.stringify([entries, useHtml]);
    if (sig !== this.sig) {
      this.sig = sig; this.items = [];
      const url = (u) => this.app.resolveUrl(u), frag = document.createDocumentFragment();
      entries.forEach((e, i) => {
        const row = h('div', { class: 'row', role: 'option', onclick: () => { this.sel = i; this.activate(i); } });
        if (hotkeys && i < 9) row.append(h('span', { class: 'hk' }, String(i + 1)));
        if (e.image) row.append(h('img', { class: 'ico', src: url(e.image), alt: '' }));
        const t = h('span', { class: 'rt' }); if (useHtml) sanitizeInto(t, e.name, url); else t.textContent = e.name;
        row.append(t); this.items.push(row); frag.append(row);
      });
      if (!entries.length) frag.append(h('div', { class: 'empty' }, this.emptyText || ''));
      this.list.replaceChildren(frag);
    }
    this.items.forEach((el, i) => el.classList.toggle('sel', i === selIndex));
  }
}
class ActionsPanel extends ListPanel {
  constructor(a, id) { super(a, id); this.emptyText = 'No actions'; }
  update(s) { if (s.actions) this.fill(s.actions, s.selAction, s.style.useHtml, true); }
  activate(i) { this.app.runAction(i); }
}
class ObjectsPanel extends ListPanel {
  constructor(a, id) { super(a, id); this.emptyText = 'Inventory is empty'; }
  update(s) { if (s.objects) this.fill(s.objects.map((o) => ({ name: o.name, image: o.image })), s.selObject, s.style.useHtml, false); }
  activate(i) { this.app.selectObject(i); }
}
class InputPanel extends Base {
  constructor(app, id) {
    super(app, id); this.hist = []; this.hp = 0;
    this.input = h('input', { type: 'text', class: 'field', placeholder: 'Type a command…', 'aria-label': 'Game input', spellcheck: 'false', autocomplete: 'off' });
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const v = this.input.value; if (v) { this.hist.push(v); this.hp = this.hist.length; } app.submitInput(v); this.input.value = ''; e.stopPropagation(); }
      else if (e.key === 'ArrowUp' && this.hist.length) { this.hp = Math.max(0, this.hp - 1); this.input.value = this.hist[this.hp]; e.preventDefault(); }
      else if (e.key === 'ArrowDown') { this.hp = Math.min(this.hist.length, this.hp + 1); this.input.value = this.hist[this.hp] || ''; e.preventDefault(); }
      e.stopPropagation();
    });
    this.element.append(h('div', { class: 'inputrow' }, this.input, h('button', { class: 'btn primary', onclick: () => { app.submitInput(this.input.value); this.input.value = ''; } }, 'OK')));
  }
  setText(t) { this.input.value = t; }
  focus() { this.input.focus(); }
}
class MediaPanel extends Base {
  constructor(app, id) { super(app, id); this.box = h('div', { class: 'media' }, h('div', { class: 'empty' }, 'Nothing to show')); this.element.append(this.box); }
  show(file) {
    const tok = this.tok = (this.tok || 0) + 1; this.box.replaceChildren();
    if (!file) { this.box.append(h('div', { class: 'empty' }, 'Nothing to show')); return false; }
    const isVid = /\.(mp4|webm|ogv|m4v|mov)$/i.test(file);
    this.app.localUrl(file).then((url) => {
      if (tok !== this.tok) return;
      this.box.append(isVid ? h('video', { src: url, controls: true, autoplay: true, loop: true, playsinline: true }) : h('img', { src: url, alt: '', onclick: () => this.app.zoom(url) }));
    });
    return true;
  }
}
class HistoryPanel extends Base {
  constructor(app, id) {
    super(app, id);
    this.info = h('div', { class: 'hinfo' }); this.list = h('div', { class: 'list' });
    this.element.append(h('div', { class: 'toolrow' }, h('button', { class: 'btn', onclick: () => app.rollback(-1) }, '◀ Back'), h('button', { class: 'btn', onclick: () => app.rollback(1) }, 'Forward ▶'), this.info), this.list);
    app.hist.onchange = () => this.render();
  }
  init(p) { super.init(p); this.render(); }
  render() {
    const hs = this.app.hist; this.info.textContent = `${hs.count} states · ${(hs.bytes / 1048576).toFixed(1)} MB`;
    this.list.replaceChildren(...hs.entries.map((e, i) => h('div', { class: 'row' + (i === hs.cursor ? ' sel' : ''), onclick: () => this.app.rollbackTo(i) },
      h('span', { class: 'hk' }, String(i)), h('span', { class: 'rt' }, `${new Date(e.time).toLocaleTimeString()} · ${e.label || ''}`), h('span', { class: 'phint' }, `${(e.raw / 1024).toFixed(0)} KB`))));
    this.list.children[hs.cursor]?.scrollIntoView({ block: 'nearest' });
  }
}
class DebugPanel extends Base {
  constructor(app, id) {
    super(app, id); this.log = h('div', { class: 'console', role: 'log' });
    this.input = h('input', { class: 'field', placeholder: 'Run QSP code, e.g.  *pl "hi"  or  gold = 100', spellcheck: 'false' });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && this.input.value) { app.execCode(this.input.value, true); this.input.value = ''; } e.stopPropagation(); });
    this.element.append(this.log, this.input); app.consoleLines.forEach((l) => this.add(l.text, l.cls));
  }
  add(text, cls = '') { this.log.append(h('div', { class: 'cl ' + cls }, text)); while (this.log.children.length > 500) this.log.firstChild.remove(); this.log.scrollTop = this.log.scrollHeight; }
}
export function createPanel(app, name) {
  switch (name) {
    case 'main': return new ViewPanel(app, name, 'main'); case 'stats': return new ViewPanel(app, name, 'stats');
    case 'actions': return new ActionsPanel(app, name); case 'objects': return new ObjectsPanel(app, name);
    case 'input': return new InputPanel(app, name); case 'view': return new MediaPanel(app, name);
    case 'history': return new HistoryPanel(app, name); case 'debug': return new DebugPanel(app, name);
  }
  throw new Error('unknown panel ' + name);
}
