#!/usr/bin/env node
import fs from 'node:fs';
export function parseSource(text) {
  const locs = []; let cur = null;
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const open = /^#\s*(.+?)\s*$/.exec(raw);
    if (!cur && open) { cur = { name: open[1], lines: [] }; continue; }
    if (cur && /^---/.test(raw)) { locs.push(cur); cur = null; continue; }
    if (cur) cur.lines.push(raw);
  }
  if (cur) locs.push(cur);
  return locs;
}
const enc = (s) => { let o = ''; for (const ch of s) { const c = ch.charCodeAt(0); o += String.fromCharCode(c === 5 ? 0xfffb : c ? (c - 5) & 0xffff : 0); } return o; };
export function compile(text) {
  const locs = parseSource(text), L = ['QSPGAME', '5.9.5', enc('No'), enc(String(locs.length))];
  for (const l of locs) L.push(enc(l.name), enc(''), enc(l.lines.join('\r\n')), enc('0'));
  L.push('');
  const str = L.join('\r\n'), buf = Buffer.alloc(str.length * 2);
  for (let i = 0; i < str.length; i++) buf.writeUInt16LE(str.charCodeAt(i), i * 2);
  return buf;
}
if (process.argv[1]?.endsWith('qspc.js')) {
  const [src, out] = process.argv.slice(2);
  if (!src || !out) { console.error('usage: qspc.js source.txt out.qsp'); process.exit(1); }
  fs.writeFileSync(out, compile(fs.readFileSync(src, 'utf8'))); console.log('wrote', out);
}
