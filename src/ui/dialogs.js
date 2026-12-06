import { sanitizeInto } from '../util/text.js';
export const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') el.className = v; else if (k === 'style') el.style.cssText = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, ''); else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
};
let openCount = 0;
const modalStack = [];
export const modalOpen = () => openCount > 0;
export function modal({ title = '', body, buttons = [{ label: 'OK', primary: true, value: true }], width = 460, onKey, onReady, cancelValue = null, closable = true }) {
  return new Promise((resolve) => {
    openCount++;
    const prevFocus = document.activeElement;
    const done = (v) => { openCount--; modalStack.splice(modalStack.indexOf(keydown), 1); back.remove(); document.removeEventListener('keydown', keydown, true); prevFocus?.focus?.(); resolve(v); };
    const btnEls = buttons.map((b) => h('button', { class: 'btn' + (b.primary ? ' primary' : ''), onclick: () => done(typeof b.value === 'function' ? b.value() : b.value) }, b.label));
    const keydown = (e) => {
      if (modalStack[modalStack.length - 1] !== keydown) return; /* only the topmost dialog reacts to keys */
      if (e.key === 'Escape' && closable) { e.preventDefault(); e.stopPropagation(); done(cancelValue); }
      else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLButtonElement) && btnEls.length) { const p = buttons.findIndex((b) => b.primary); if (p >= 0) { e.preventDefault(); btnEls[p].click(); } }
      onKey?.(e, done);
    };
    document.addEventListener('keydown', keydown, true); modalStack.push(keydown);
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', style: `width:min(${width}px,94vw)` },
      title ? h('div', { class: 'modal-title' }, title) : null, h('div', { class: 'modal-body' }, body), buttons.length ? h('div', { class: 'modal-btns' }, btnEls) : null);
    const back = h('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === back && closable) done(cancelValue); } }, box);
    document.body.append(back); onReady?.(done);
    (box.querySelector('[autofocus]') || btnEls[buttons.findIndex((b) => b.primary)] || btnEls[0])?.focus();
  });
}
export function gameText(text, useHtml, resolveUrl) { const d = h('div', { class: 'gametext' }); if (useHtml) sanitizeInto(d, String(text).replace(/\r?\n/g, '<br>'), resolveUrl); else d.textContent = text; return d; }
export const message = (text, useHtml, resolveUrl, title = '') => modal({ title, body: gameText(text, useHtml, resolveUrl) });
export async function prompt(text, def = '', useHtml, resolveUrl) {
  const input = h('input', { type: 'text', class: 'field', value: def, autofocus: true });
  const r = await modal({ body: [gameText(text, useHtml, resolveUrl), input], buttons: [{ label: 'Cancel', value: false }, { label: 'OK', primary: true, value: true }], cancelValue: false });
  return r ? input.value : '';
}
export function menuDialog(items, useHtml, resolveUrl) {
  let sel = 0, finish = () => {}; const els = [];
  const list = h('div', { class: 'menulist', role: 'listbox' });
  const paint = () => els.forEach((e, i) => e.classList.toggle('sel', i === sel));
  items.forEach((it, i) => {
    const el = h('button', { class: 'menuitem', role: 'option', onmouseenter: () => { sel = i; paint(); }, onclick: () => finish(i) });
    if (it.image && resolveUrl) el.append(h('img', { src: resolveUrl(it.image), class: 'mi-img' }));
    const t = h('span'); if (useHtml) sanitizeInto(t, it.name, resolveUrl); else t.textContent = it.name;
    el.append(t); els.push(el); list.append(el);
  });
  paint();
  return modal({ body: list, buttons: [], width: 340, cancelValue: -1, onReady: (d) => { finish = d; },
    onKey: (e, done) => {
      if (e.key === 'ArrowDown') { sel = (sel + 1) % items.length; paint(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = (sel + items.length - 1) % items.length; paint(); e.preventDefault(); }
      else if (e.key === 'Enter') { done(sel); e.preventDefault(); } } });
}
let toastEl, toastT;
export function toast(msg, ms = 2600) {
  toastEl ||= document.body.appendChild(h('div', { class: 'toast', role: 'status' }));
  toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), ms);
}
export function popup(anchor, items, { align = 'left' } = {}) {
  document.querySelector('.popup')?.remove();
  const r = anchor.getBoundingClientRect();
  const m = h('div', { class: 'popup', role: 'menu', style: `top:${r.bottom + 2}px;${align === 'left' ? `left:${r.left}px` : `right:${innerWidth - r.right}px`}` });
  const close = () => { m.remove(); document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', esc, true); };
  const away = (e) => { if (!m.contains(e.target)) close(); }, esc = (e) => { if (e.key === 'Escape') close(); };
  for (const it of items) {
    if (it.sep) { m.append(h('div', { class: 'psep' })); continue; }
    if (it.header) { m.append(h('div', { class: 'phead' }, it.header)); continue; }
    m.append(h('button', { class: 'pitem', role: 'menuitem', disabled: it.disabled, onclick: () => { close(); it.onClick?.(); } },
      h('span', { class: 'pcheck' }, it.checked ? '✓' : ''), h('span', { class: 'plabel' }, it.label), it.hint ? h('span', { class: 'phint' }, it.hint) : null));
  }
  document.body.append(m);
  const mr = m.getBoundingClientRect(); if (mr.bottom > innerHeight) m.style.maxHeight = innerHeight - r.bottom - 8 + 'px';
  setTimeout(() => { document.addEventListener('mousedown', away, true); document.addEventListener('keydown', esc, true); });
  return close;
}
