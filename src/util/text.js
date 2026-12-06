export function htmlizeWhitespaces(str) {
  if (!str) return '';
  let out = '', i = 0, linepos = 0, lastSpace = true;
  const n = str.length;
  while (i < n) {
    let ch = str[i];
    if (ch === '<') {
      let quote = '';
      while (i < n) {
        ch = str[i];
        if (quote) {
          if (ch === '\\') {
            if (++i >= n) break;
            ch = str[i];
            if (ch === quote) { out += ch === '"' ? '&quot;' : '&apos;'; i++; continue; }
            out += '\\';
          }
          switch (ch) { case '&': out += '&amp;'; break; case '\n': out += '%0A'; break; case '<': out += '&lt;'; break; case '>': out += '&gt;'; break; default: if (ch === quote) quote = ''; out += ch; }
        } else { out += ch; if (ch === '>') break; if (ch === '"' || ch === "'") quote = ch; }
        i++;
      }
      if (i >= n) return out;
      lastSpace = true;
    } else if (ch === ' ') { out += lastSpace ? '&ensp;' : ' '; lastSpace = !lastSpace; linepos++; }
    else if (ch === '\r') { /* skip */ }
    else if (ch === '\n') { out += '<br>'; lastSpace = true; linepos = 0; }
    else if (ch === '\t') { const sp = 4 - (linepos % 4); for (let j = 0; j < sp; j++) { out += lastSpace ? '&emsp;' : ' '; lastSpace = !lastSpace; } linepos += sp; }
    else { out += ch; lastSpace = false; linepos++; }
    i++;
  }
  return out;
}
export const escapeHtml = (s) => s.replace(/[<>&]/g, (c) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&amp;'));
export const renderGameText = (text, useHtml) => htmlizeWhitespaces(useHtml ? text : escapeHtml(text));
export function qspColor(n) { if (!n) return null; return '#' + [n & 255, (n >> 8) & 255, (n >> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join(''); }
export const normPath = (p) => (p || '').replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/{2,}/g, '/').normalize('NFC').toLowerCase();
const BAD = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'BASE', 'FRAME', 'FRAMESET', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT']);
export function sanitizeInto(el, html, resolveUrl) {
  const doc = new DOMParser().parseFromString(`<body>${html}`, 'text/html');
  const walk = (node) => {
    for (const c of [...node.children]) {
      if (BAD.has(c.tagName)) { c.remove(); continue; }
      for (const a of [...c.attributes]) {
        const nm = a.name.toLowerCase();
        if (nm.startsWith('on') || nm === 'srcdoc' || nm === 'formaction') c.removeAttribute(a.name);
        else if (['href', 'src', 'poster', 'xlink:href'].includes(nm) && /^\s*(javascript|data|vbscript):/i.test(a.value) && !(nm === 'src' && /^\s*data:image\//i.test(a.value))) c.removeAttribute(a.name);
      }
      if (c.tagName === 'A') { const sp = doc.createElement('span'); sp.append(...c.childNodes); c.replaceWith(sp); walk(sp); continue; }
      if (resolveUrl) for (const at of ['src', 'poster']) if (c.hasAttribute(at)) c.setAttribute(at, resolveUrl(c.getAttribute(at)));
      walk(c);
    }
  };
  walk(doc.body);
  el.replaceChildren(...doc.body.childNodes);
}
