import fs from 'node:fs';
import assert from 'node:assert/strict';
import { QspCore } from '../src/engine/core.js';
import { compile } from '../tools/qspc.js';
import { parseSave, buildSave, convertSave, gameLocNames, gameCrc } from '../src/util/saveconv.js';

const SRC = `# start
$gamename = 'Conv'
n = 42
neg = -7
$s = 'Привет'
arr[0] = 1
arr[3] = 9
$k['apple'] = 'red'
$k['Pear'] = 'green'
k2[5] = 50
k2['x'] = 77
%t = [1, 'two', [3, 'four']]
t2['A', 1] = 5
play 'sfx/a.wav', 60
addobj 'Sword', 'img/s.png'
addobj 'Shield'
*pl 'Hi'
act 'Go': gt 'room2'
act 'Multi', 'img/m.png':
  n += 1
  *pl 'multi'
end
settimer 700
--- start ---
# room2
*clr
*pl 'room 2'
act 'Back': gt 'start'
--- room2 ---
`;
const game = compile(SRC), opts = { locNames: gameLocNames(game), crc: gameCrc(game) };
assert.deepEqual(opts.locNames, ['start', 'room2']);
const engine = async (v) => { const c = await QspCore.load(fs.readFileSync(new URL(`../public/engine/qsp-${v}.wasm`, import.meta.url)), { isPlaying: () => true }); assert.ok(c.loadGame(game)); assert.ok(c.restart(true)); return c; };
const probe = (c) => { c.execString("$r = $k['APPLE'] + '|' + $k['pear'] + '|' + str(n) + '|' + str(neg) + '|' + str(arr[3]) + '|' + str(arrsize('arr')) + '|' + str(k2[5]) + '|' + str(k2['X']) + '|' + $gamename + '|' + $s + '|' + str(countobj) + '|' + $getobj(1)", false); return c.getStr('$r'); };
const EXPECT = 'red|green|42|-7|9|4|50|77|Conv|Привет|2|Sword';
const checkPlayable = (c, label) => {
  assert.equal(probe(c), EXPECT, label + ' values');
  assert.deepEqual(c.snapshot().actions.map((a) => a.name), ['Go', 'Multi'], label + ' actions');
  c.selectAction(1); assert.ok(c.execSelectedAction(true), label + ' run Multi'); c.execString('$r = str(n)', false); assert.equal(c.getStr('$r'), '43', label + ' Multi ran');
  c.selectAction(0); assert.ok(c.execSelectedAction(true)); assert.match(c.snapshot().mainDesc, /room 2/, label + ' Go ran');
};

/* 1. Parsing and re-writing a save in its own format is lossless. */
for (const v of ['5.9.5', '5.9.6']) {
  const b = (await engine(v)).save(false);
  assert.deepEqual(Buffer.from(buildSave(parseSave(b), v, opts).bytes), Buffer.from(b), 'round trip ' + v);
}
/* 2. Cross-engine conversion produces a save the other engine loads and plays. */
for (const [from, to] of [['5.9.5', '5.9.6'], ['5.9.6', '5.9.5']]) {
  const src = (await engine(from)).save(false), dst = await engine(to);
  assert.equal(dst.openSave(src, true), false, `${to} should refuse a raw ${from} save`);
  const r = convertSave(src, to, opts); assert.ok(r.changed); assert.deepEqual(r.warnings, []);
  assert.ok(dst.openSave(r.bytes, true), `${to} loads converted ${from} save`);
  checkPlayable(dst, `${from}->${to}`);
}
/* 3. Saves in a format the engine already reads are left alone. */
{ const b = (await engine('5.9.5')).save(false); assert.equal(convertSave(b, '5.9.5', opts).changed, false); }

/* 4. Older formats (classic 5.7.0 / Qqsp, 5.8.0, 5.9.0-5.9.3), written here from the libqsp sources of those versions. */
function legacySave(ver) {
  const s = parseSave(BASE);
  const L = [], E = (x) => [...String(x)].map((ch) => { const c = ch.codePointAt(0); return c === 5 ? '\ufffb' : String.fromCodePoint(c - 5); }).join('');
  const S = (x) => L.push(E(x)), I = (n) => L.push(E(String(n)));
  L.push('QSPSAVEDGAME', ver); I(123456); I(s.time); I(s.selAct); I(s.selObj); S(s.viewPath); S(s.input); S(s.desc); S(s.vars); S(s.loc);
  I(1); I(1); I(1); I(1); I(s.timer);
  I(s.playlist.length); for (const p of s.playlist) S(p.vol === 100 ? p.name : `${p.name}*${p.vol}`);
  I(s.incs.length); for (const f of s.incs) S(f);
  I(s.actions.length);
  for (const a of s.actions) { S(a.image); S(a.desc); I(a.lines.length); for (const l of a.lines) { S(l.str); I(l.num); } I(a.locIndex); I(a.actIndex); if (ver === '5.7.0') { I(0); I(0); } }
  I(s.objects.length); for (const o of s.objects) { S(o.image); S(o.name); }
  const vars = s.variables.filter((v) => v.values.length && !v.values.some((x) => x.t === 'tuple') && v.keys.every((k) => k.key.t === 'str'));
  const key = (k) => k.key.v.toUpperCase();
  if (ver === '5.9.3') {
    const T = { num: 1, str: 2, undef: 5 }; const buckets = Array.from({ length: 1024 }, () => []); vars.forEach((v, i) => buckets[i * 7 % 1024].push(v));
    for (const b of buckets) { I(b.length); for (const v of b) { S(v.name); I(v.values.length); for (const x of v.values) { I(T[x.t]); x.t === 'num' ? I(x.v) : S(x.v ?? ''); } I(v.keys.length); for (const k of v.keys) { I(k.index); S('$' + key(k)); } } }
  } else {
    I(vars.length);
    vars.forEach((v, i) => {
      I(i); S((v.values[0]?.t === 'str' ? '$' : '') + v.name); I(v.values.length);
      for (const x of v.values) {
        if (ver === '5.7.0') { I(x.t === 'num' ? x.v : 0); S(x.t === 'str' ? x.v : ''); }
        else { I(x.t === 'num' ? 0 : x.t === 'str' ? 1 : 64); x.t === 'num' ? I(x.v) : S(x.v ?? ''); }
      }
      I(v.keys.length); for (const k of v.keys) { I(k.index); S(key(k)); }
    });
  }
  L.push('');
  const text = L.join('\r\n');
  const out = new Uint8Array(text.length * 2); for (let i = 0; i < text.length; i++) { out[i * 2] = text.charCodeAt(i) & 255; out[i * 2 + 1] = text.charCodeAt(i) >> 8; }
  return out;
}
const BASE = (await engine('5.9.5')).save(false);
for (const ver of ['5.7.0', '5.8.0', '5.9.3']) {
  const old = legacySave(ver);
  for (const to of ['5.9.5', '5.9.6']) {
    const dst = await engine(to);
    assert.equal(dst.openSave(old, true), false, `${to} should refuse a raw ${ver} save`);
    const r = convertSave(old, to, opts); assert.ok(r.changed);
    assert.ok(dst.openSave(r.bytes, true), `${to} loads converted ${ver} save: ${JSON.stringify(dst.lastError())}`);
    assert.equal(probe(dst).replace(/\|[^|]*$/, ''), EXPECT.replace(/\|[^|]*$/, ''), `${ver}->${to} values`);
    assert.equal(dst.snapshot().objects.length, 2);
    dst.selectAction(1); assert.ok(dst.execSelectedAction(true)); dst.execString('$r = str(n)', false); assert.equal(dst.getStr('$r'), '43', `${ver}->${to} action runs`);
    dst.execString("addobj 'Sword' & $r = str(countobj)", false); assert.equal(dst.getStr('$r'), '3', `${ver}->${to} inventory still works`);
  }
}
/* An old save converted without the game file still converts, with a warning about the checksum. */
assert.ok(convertSave(legacySave('5.8.0'), '5.9.5', { locNames: opts.locNames }).warnings.length === 1);
assert.throws(() => parseSave(new Uint8Array(40)), /Not a QSP save/);
console.log('saveconv OK');
