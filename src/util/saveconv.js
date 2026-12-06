/* Save converter: rewrites QSP saved-game files for the engine that will load them.
   Writes the libqsp 5.9.4/5.9.5 layout (A) and the 5.9.6 layout (B); also reads older saves from
   classic QSP 5.7.0 / Qqsp, 5.8.0 and 5.9.0-5.9.3, which no current engine accepts.
   Each engine refuses the others' saves (value type codes, action locations, playlist, variable storage, CRC),
   so a save is parsed into a neutral model and written out again field by field. Pure functions, no DOM. */

export const FORMATS = { '5.7.0': 'V57', '5.8.0': 'V58', '5.9.0': 'C', '5.9.1': 'C', '5.9.2': 'C', '5.9.3': 'C', '5.9.4': 'A', '5.9.5': 'A', '5.9.6': 'B' };
export const formatOf = (ver) => FORMATS[ver] || null;
export const isWritable = (ver) => formatOf(ver) === 'A' || formatOf(ver) === 'B';
export const canConvert = (from, to) => !!(formatOf(from) && isWritable(to));
/** CRC-32B of the game file, as 5.9.4+ engines store it in saves (older engines used another checksum). */
let CRCT;
export function gameCrc(bytes) {
  CRCT ||= Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRCT[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c | 0;
}

/* ---------- text helpers ---------- */
const CODREMOV = 5;
function utf16(bytes) {
  const n = bytes.length >> 1; let s = '';
  for (let i = 0; i < n; i += 8192) {
    const m = Math.min(n, i + 8192), a = new Array(m - i);
    for (let j = i; j < m; j++) a[j - i] = bytes[j * 2] | (bytes[j * 2 + 1] << 8);
    s += String.fromCharCode.apply(null, a);
  }
  return s;
}
function toUtf16(str) {
  const out = new Uint8Array(str.length * 2);
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); out[i * 2] = c & 255; out[i * 2 + 1] = c >> 8; }
  return out;
}
const mapChars = (s, f) => { let o = ''; for (let i = 0; i < s.length; i += 4096) { const m = Math.min(s.length, i + 4096), a = new Array(m - i); for (let j = i; j < m; j++) a[j - i] = f(s.charCodeAt(j)); o += String.fromCharCode.apply(null, a); } return o; };
/* 5.9.6 leaves NUL as is; 5.9.5 shifts every char (so NUL becomes the same code as char 5). */
const decode = (s) => mapChars(s, (c) => (c === 0xfffb ? CODREMOV : c ? (c + CODREMOV) & 0xffff : 0));
const encodeB = (s) => mapChars(s, (c) => (c === CODREMOV ? 0xfffb : c ? (c - CODREMOV) & 0xffff : 0));
const encodeA = (s) => mapChars(s, (c) => (c === CODREMOV ? 0xfffb : (c - CODREMOV) & 0xffff));
const upper = (s) => mapChars(s, (c) => { const u = String.fromCharCode(c).toUpperCase(); return u.length === 1 ? u.charCodeAt(0) : c; });
const INT32 = (n) => Math.max(-2147483648, Math.min(2147483647, n));

/* ---------- reading ---------- */
class Reader {
  constructor(lines, dec = decode) { this.L = lines; this.i = 0; this.dec = dec; }
  raw() { if (this.i >= this.L.length) throw new Error('Save file is truncated'); return this.L[this.i++]; }
  str() { return this.dec(this.raw()); }
  int() { const s = this.str().trim(), n = Number(s); if (!/^-?\d+$/.test(s) || !Number.isFinite(n)) throw new Error('Save file is damaged (bad number at line ' + this.i + ')'); return n; }
}
const T_C = { 0: 'tuple', 1: 'num', 2: 'str', 3: 'code', 4: 'str', 5: 'undef' };
const T_58 = { 0: 'num', 1: 'str', 2: 'code', 3: 'str', 4: 'str', 64: 'undef' };
const T_A = { 0: 'tuple', 1: 'num', 2: 'bool', 3: 'str', 4: 'code', 5: 'str', 6: 'undef' };
const T_B = { 0: 'undef', 1: 'tuple', 2: 'num', 3: 'bool', 4: 'str', 5: 'code' };
const isNumT = (t) => t === 'num' || t === 'bool';

function readVariantA(r, T = T_A) {
  const t = T[r.int()]; if (!t) throw new Error('Unknown value type in save');
  if (t === 'tuple') { const n = r.int(), fields = []; for (let i = 0; i < n; i++) fields.push({ name: '', val: readVariantA(r, T) }); return { t, fields }; }
  if (isNumT(t)) return { t, v: r.int() };
  const v = r.str(); return t === 'undef' ? { t } : { t, v };
}
function readVariantB(r) {
  const t = T_B[r.int()]; if (!t) throw new Error('Unknown value type in save');
  if (t === 'undef') return { t };
  if (t === 'tuple') { const n = r.int(), fields = []; for (let i = 0; i < n; i++) { const name = r.str(); fields.push({ name, val: readVariantB(r) }); } return { t, fields }; }
  return isNumT(t) ? { t, v: r.int() } : { t, v: r.str() };
}
/* 5.9.5 keys are flattened strings: "$TEXT", "#12", or "<count>\0item\0item" for tuples (NUL saved as char 5). */
function keyFromIndexString(s) {
  const toks = s.split(/[\u0000\u0005]/); let p = 0;
  const item = () => {
    const tok = toks[p++] ?? '';
    if (tok[0] === '$') return { t: 'str', v: tok.slice(1) };
    if (tok[0] === '#') return { t: 'num', v: Number(tok.slice(1)) || 0 };
    const n = Number(tok); const fields = [];
    for (let i = 0; i < n && p < toks.length; i++) fields.push({ name: '', val: item() });
    return { t: 'tuple', fields };
  };
  return item();
}
function indexStringFromKey(k) {
  if (k.t === 'tuple') return [String(k.fields.length), ...k.fields.map((f) => indexStringFromKey(f.val))].join('\u0000');
  if (isNumT(k.t)) return '#' + INT32(k.v);
  return '$' + (k.v ?? '');
}

/* Saves are UTF-16LE (5.8+ and Unicode 5.7 builds), UTF-32LE (5.7 on Linux) or single-byte cp1251 (ANSI 5.7 builds). */
function splitFile(bytes) {
  if (bytes.length >= 4 && bytes[1] === 0 && bytes[2] === 0 && bytes[3] === 0) {
    let s = ''; for (let i = 0; i + 3 < bytes.length; i += 4) s += String.fromCodePoint(Math.min(0x10ffff, bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16)));
    return { L: s.split('\r\n'), dec: decode, plain: (x) => x };
  }
  if (bytes.length >= 2 && bytes[1] === 0) return { L: utf16(bytes).split('\r\n'), dec: decode, plain: (x) => x };
  const L = []; let st = 0;
  for (let i = 0; i + 1 < bytes.length; i++) if (bytes[i] === 13 && bytes[i + 1] === 10) { L.push(bytes.subarray(st, i)); st = i + 2; i++; }
  L.push(bytes.subarray(st));
  let td; try { td = new TextDecoder('windows-1251'); } catch { td = new TextDecoder('latin1'); }
  return { L, dec: (b) => td.decode(b.map((x) => (x === 0xfb ? CODREMOV : (x + CODREMOV) & 255))), plain: (b) => td.decode(b) };
}
const stripPrefix = (n) => n.replace(/^[$%#]/, '');

export function parseSave(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  if (bytes.length < 8) throw new Error('Not a QSP save file');
  const { L, dec, plain } = splitFile(bytes);
  if (plain(L[0]) !== 'QSPSAVEDGAME') throw new Error('Not a QSP save file');
  const ver = plain(L[1]), fmt = formatOf(ver);
  if (!fmt) throw new Error(`Saves from QSP ${ver || '?'} can't be converted (supported: 5.7.0, 5.8.0, 5.9.0 to 5.9.6)`);
  const old = fmt === 'V57' || fmt === 'V58' || fmt === 'C';
  const r = new Reader(L, dec); r.i = 2;
  const s = { ver, fmt };
  s.crc = r.int(); s.time = r.int(); s.selAct = r.int(); s.selObj = r.int();
  s.viewPath = r.str(); s.input = r.str(); s.desc = r.str(); s.vars = r.str(); s.loc = r.str();
  if (old) { const acts = r.int(), objs = r.int(), vars = r.int(), input = r.int(); s.winState = 1 | (vars ? 2 : 0) | (acts ? 4 : 0) | (objs ? 8 : 0) | (input ? 16 : 0); }
  else s.winState = r.int();
  s.timer = r.int();
  s.playlist = [];
  for (let i = 0, n = r.int(); i < n; i++) {
    if (fmt === 'B') { const name = r.str(); s.playlist.push({ name, vol: r.int() }); continue; }
    const f = r.str(), m = /^(.*)\*(\d+)$/s.exec(f);
    s.playlist.push(m ? { name: m[1], vol: Number(m[2]) } : { name: f, vol: 100 });
  }
  s.incs = []; for (let i = 0, n = r.int(); i < n; i++) s.incs.push(r.str());
  s.actions = [];
  for (let i = 0, n = r.int(); i < n; i++) {
    const a = { lines: [] };
    if (old) { a.image = r.str(); a.desc = r.str(); } else { a.desc = r.str(); a.image = r.str(); }
    const lc = r.int();
    for (let j = 0; j < lc; j++) { const str = r.str(); a.lines.push({ str, num: r.int() }); }
    if (fmt === 'B') {
      a.topLevel = lc ? r.int() : 0; a.locName = r.str(); a.locIndex = null; a.actIndex = r.int(); a.topLine = r.int();
    } else {
      a.locIndex = r.int(); a.locName = null; a.actIndex = r.int(); a.topLevel = null; a.topLine = null;
      if (fmt === 'V57') { r.int(); r.int(); } /* StartLine, IsManageLines */
    }
    s.actions.push(a);
  }
  s.objects = [];
  for (let i = 0, n = r.int(); i < n; i++) { if (old) { const image = r.str(); s.objects.push({ name: r.str(), image }); } else s.objects.push({ name: r.str(), image: r.str() }); }
  s.groups = null;
  if (!old) { s.groups = []; for (let i = 0, n = r.int(); i < n; i++) s.groups.push({ name: r.str(), desc: r.str(), image: r.str(), upd: r.int(), count: r.int() }); }
  s.variables = [];
  const byName = new Map();
  const readVar = (name, readVal, readKey) => {
    const v = { name: stripPrefix(name), values: [], keys: [] };
    for (let j = 0, n = r.int(); j < n; j++) v.values.push(readVal());
    for (let j = 0, n = r.int(); j < n; j++) { const index = r.int(); v.keys.push({ index, key: readKey() }); }
    if (byName.has(v.name)) return; /* old engines could hold "$X" and "X" separately; keep the first */
    byName.set(v.name, v); s.variables.push(v);
  };
  const plainKey = () => ({ t: 'str', v: r.str() });
  if (fmt === 'B') { for (let i = 0, n = r.int(); i < n; i++) readVar(r.str(), () => readVariantB(r), () => readVariantB(r)); }
  else if (fmt === 'A') { for (let b = 0; b < 512; b++) for (let i = 0, n = r.int(); i < n; i++) readVar(r.str(), () => readVariantA(r), () => keyFromIndexString(r.str())); }
  else if (fmt === 'C') { for (let b = 0; b < 1024; b++) for (let i = 0, n = r.int(); i < n; i++) readVar(r.str(), () => readVariantA(r, T_C), () => keyFromIndexString(r.str())); }
  else if (fmt === 'V58') {
    const val = () => { const t = T_58[r.int()] || 'str'; if (isNumT(t)) return { t, v: r.int() }; const v = r.str(); return t === 'undef' ? { t } : { t, v }; };
    for (let i = 0, n = r.int(); i < n; i++) { r.int(); readVar(r.str(), val, plainKey); }
  } else {
    /* 5.7.0 keeps a number and a string in every cell; whichever is set wins */
    const val = () => { const num = r.int(), str = r.str(); return str !== '' ? { t: 'str', v: str } : num !== 0 ? { t: 'num', v: num } : { t: 'undef' }; };
    for (let i = 0, n = r.int(); i < n; i++) { r.int(); readVar(r.str(), val, plainKey); }
  }
  return s;
}

/* Object groups (5.9.4+) summarise the inventory per object name; rebuild them for saves that lack them. */
function groupsFor(objects) {
  const m = new Map();
  for (const o of objects) { const k = upper(o.name); m.set(k, (m.get(k) || 0) + 1); }
  return [...m.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((name) => ({ name, desc: '', image: '', upd: 0, count: m.get(name) }));
}

/* ---------- writing ---------- */
const ID_A = { tuple: 0, num: 1, bool: 2, str: 3, code: 4, undef: 6 };
const ID_B = { undef: 0, tuple: 1, num: 2, bool: 3, str: 4, code: 5 };
function writeVariantA(w, val) {
  w.int(ID_A[val.t]);
  if (val.t === 'tuple') { w.int(val.fields.length); for (const f of val.fields) writeVariantA(w, f.val); }
  else if (isNumT(val.t)) w.int(INT32(val.v));
  else w.str(val.t === 'undef' ? '' : val.v ?? '');
}
function writeVariantB(w, val) {
  w.int(ID_B[val.t]);
  if (val.t === 'undef') return;
  if (val.t === 'tuple') { w.int(val.fields.length); for (const f of val.fields) { w.str(f.name || ''); writeVariantB(w, f.val); } }
  else if (isNumT(val.t)) w.int(val.v);
  else w.str(val.v ?? '');
}
/* libqsp 5.9.5 hashes variable names into 512 buckets by the low byte of each char. */
const bucketOf = (name) => { let h = 7; for (let i = 0; i < name.length; i++) h = (Math.imul(h, 31) + (name.charCodeAt(i) & 255)) >>> 0; return h % 512; };
const hasData = (v) => v.values.length > 0;

/**
 * Serialise a parsed save for the target engine version.
 * opts.locNames: the game's location names in file order (needed to map action locations between formats).
 * Returns { bytes, warnings }.
 */
export function buildSave(s, target, { locNames = [], crc = null } = {}) {
  const fmt = formatOf(target); if (!fmt) throw new Error('Unsupported target version ' + target);
  const warnings = new Set(), out = [];
  const enc = fmt === 'B' ? encodeB : encodeA;
  const w = { str: (x) => out.push(enc(String(x))), int: (n) => out.push(enc(String(n))), raw: (x) => out.push(x) };
  const upNames = locNames.map(upper);
  w.raw('QSPSAVEDGAME'); w.raw(target);
  const old = s.fmt !== 'A' && s.fmt !== 'B', byIndex = s.fmt !== 'B';
  if (old && crc == null) warnings.add('The game file was not available, so the save may be rejected as belonging to another game.');
  w.int(old && crc != null ? crc : s.crc); w.int(s.time); w.int(s.selAct); w.int(s.selObj);
  w.str(s.viewPath); w.str(s.input); w.str(s.desc); w.str(s.vars); w.str(s.loc);
  w.int(s.winState); w.int(s.timer);
  w.int(s.playlist.length);
  for (const p of s.playlist) { if (fmt === 'B') { w.str(p.name); w.int(p.vol); } else w.str(p.vol !== 100 ? `${p.name}*${p.vol}` : p.name); }
  w.int(s.incs.length); for (const f of s.incs) w.str(f);
  w.int(s.actions.length);
  for (const a of s.actions) {
    w.str(a.desc); w.str(a.image); w.int(a.lines.length);
    if (fmt === 'B') {
      const shift = byIndex ? 1 : 0; /* 5.9.6 numbers action code lines one higher */
      for (const l of a.lines) { w.str(l.str); w.int(l.num + shift); }
      let locName = a.locName, topLevel = a.topLevel, topLine = a.topLine;
      if (byIndex) {
        locName = a.locIndex >= 0 ? locNames[a.locIndex] ?? '' : '';
        if (a.locIndex >= 0 && locName === '') warnings.add('Some action locations could not be matched; error messages may name the wrong place.');
        topLevel = a.locIndex >= 0 ? 1 : 0;
        const first = a.lines[0] ? a.lines[0].num + shift : 0;
        topLine = a.lines.length === 1 && /^\s/.test(a.lines[0].str) ? first : Math.max(0, first - 1);
      }
      if (a.lines.length) w.int(topLevel ? 1 : 0);
      w.str(locName || ''); w.int(a.actIndex); w.int(topLine || 0);
    } else {
      const shift = s.fmt === 'B' ? -1 : 0;
      for (const l of a.lines) { w.str(l.str); w.int(Math.max(0, l.num + shift)); }
      let locIndex = a.locIndex;
      if (s.fmt === 'B') {
        locIndex = a.locName ? upNames.indexOf(upper(a.locName)) : -1;
        if (a.locName && locIndex < 0) warnings.add('Some action locations could not be matched; error messages may name the wrong place.');
      }
      w.int(locIndex); w.int(a.actIndex);
    }
  }
  w.int(s.objects.length); for (const o of s.objects) { w.str(o.name); w.str(o.image); }
  const groups = s.groups || groupsFor(s.objects);
  w.int(groups.length); for (const g of groups) { w.str(g.name); w.str(g.desc); w.str(g.image); w.int(g.upd); w.int(g.count); }

  const vars = fmt === 'B' ? s.variables.filter(hasData) : s.variables; /* 5.9.5 also stores empty special vars like ARGS */
  const writeVarB = (v) => {
    const values = v.values.slice(), keys = v.keys.filter((k) => k.key.t !== 'undef').slice().sort((x, y) => x.index - y.index);
    for (const k of keys) while (values.length <= k.index) values.push({ t: 'undef' });
    w.str(v.name); w.int(values.length); for (const x of values) writeVariantB(w, x);
    const seen = new Set(), uniq = keys.filter((k) => !seen.has(k.index) && seen.add(k.index));
    w.int(uniq.length); for (const k of uniq) { w.int(k.index); writeVariantB(w, k.key); }
  };
  const writeVarA = (v) => {
    const values = v.values.slice();
    if (values.some(function named(x) { return x.t === 'tuple' && x.fields.some((f) => f.name || named(f.val)); })) warnings.add('Named tuple fields were turned into plain tuples (5.9.5 has no field names).');
    const keys = v.keys.filter((k) => k.key.t !== 'undef').map((k) => ({ index: k.index, str: upper(indexStringFromKey(k.key)) }));
    keys.sort((x, y) => (x.str < y.str ? -1 : x.str > y.str ? 1 : 0));
    const seen = new Set(), uniq = keys.filter((k) => !seen.has(k.str) && seen.add(k.str));
    for (const k of uniq) while (values.length <= k.index) values.push({ t: 'undef' });
    w.str(v.name); w.int(values.length); for (const x of values) writeVariantA(w, x);
    w.int(uniq.length); for (const k of uniq) { w.int(k.index); w.str(k.str); }
  };
  if (fmt === 'B') { w.int(vars.length); for (const v of vars) writeVarB(v); }
  else {
    const buckets = Array.from({ length: 512 }, () => []);
    for (const v of vars) buckets[bucketOf(v.name)].push(v);
    for (const b of buckets) { w.int(b.length); for (const v of b) writeVarA(v); }
  }
  out.push('');
  return { bytes: toUtf16(out.join('\r\n')), warnings: [...warnings] };
}

/** Convert save bytes to the target engine version. Returns { bytes, from, to, changed, warnings }. */
export function convertSave(bytes, target, opts = {}) {
  const s = parseSave(bytes);
  if (s.ver === target || (s.fmt === 'A' && formatOf(target) === 'A' && s.ver <= target)) return { bytes, from: s.ver, to: s.ver, changed: false, warnings: [] };
  const r = buildSave(s, target, opts);
  return { ...r, from: s.ver, to: target, changed: true };
}

/* ---------- game files: location names in file order (5.9.5 saves refer to locations by index) ---------- */
export function gameLocNames(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  try {
    const isUCS = bytes.length >= 2 && bytes[1] === 0;
    let L, dec;
    if (isUCS) { L = utf16(bytes).split('\r\n'); dec = decode; }
    else {
      L = []; let st = 0;
      for (let i = 0; i + 1 < bytes.length; i++) if (bytes[i] === 13 && bytes[i + 1] === 10) { L.push(bytes.subarray(st, i)); st = i + 2; i++; }
      L.push(bytes.subarray(st));
      const td = new TextDecoder('windows-1251');
      const plain = (b) => td.decode(b);
      dec = (b) => td.decode(b.map((x) => (x === 0xfb ? CODREMOV : (x + CODREMOV) & 255)));
      L = L.map((b) => ({ b, toString() { return plain(b); } }));
      const raw = dec; dec = (x) => raw(x.b);
    }
    const latest = String(L[0]) === 'QSPGAME';
    const n = latest ? Number(dec(L[3])) : Number(String(L[0]));
    const names = []; let ind = latest ? 4 : 30;
    for (let i = 0; i < n && ind < L.length; i++) {
      names.push(dec(L[ind])); ind += 3;
      if (latest) { const acts = Number(dec(L[ind++])); ind += acts * 3; } else ind += 40;
    }
    return names;
  } catch { return []; }
}
