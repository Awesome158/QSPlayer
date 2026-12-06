import { QspCore } from './core.js';
let core, ctl, data, lastMs = 0, booted = false;
const dec = new TextDecoder();
const post = (m, tr) => self.postMessage(m, tr || []);
function rpc(op, a) {
  Atomics.store(ctl, 0, 0);
  post({ t: 'rpc', op, a });
  Atomics.wait(ctl, 0, 0);
  const len = Atomics.load(ctl, 1);
  const buf = new Uint8Array(data, 0, len).slice();
  const jl = new DataView(buf.buffer).getUint32(0, true);
  return { value: JSON.parse(dec.decode(buf.subarray(4, 4 + jl))), bytes: buf.subarray(4 + jl) };
}
const emitState = (forced) => { const parts = forced ? 0xff : core.x.qw_windows_changed() | 0; post({ t: 'state', snap: core.snapshot(parts), partial: !forced && parts !== 0xff }); };
const host = {
  refresh() { emitState(false); },
  msg: (text) => { rpc('msg', { text }); },
  inputBox: (text) => rpc('input', { text }).value ?? '',
  showMenu: (items) => { const r = rpc('menu', { items }).value; return typeof r === 'number' ? r : -1; },
  sleep(ms) {
    post({ t: 'ev', name: 'sleep', a: ms });
    Atomics.store(ctl, 2, 0); Atomics.wait(ctl, 2, 0, Math.max(0, ms));
    post({ t: 'ev', name: 'sleepEnd' });
  },
  msCount() { const n = performance.now(), d = Math.round(n - lastMs); lastMs = n; return d; },
  isPlaying: (f) => !!rpc('isPlaying', { file: f }).value,
  play: (f, v) => post({ t: 'ev', name: 'play', a: { file: f, volume: v } }),
  closeFile: (f) => post({ t: 'ev', name: 'close', a: { file: f } }),
  showImage: (f) => post({ t: 'ev', name: 'image', a: { file: f } }),
  showWindow: (type, show) => post({ t: 'ev', name: 'window', a: { type, show } }),
  setTimer: (ms) => post({ t: 'ev', name: 'timer', a: ms }),
  setInput: (text) => post({ t: 'ev', name: 'input', a: text }),
  debug: (line) => post({ t: 'ev', name: 'debug', a: line }),
  system: (cmd) => post({ t: 'ev', name: 'system', a: cmd }),
  initGame: (isNew) => post({ t: 'ev', name: 'initGame', a: isNew }),
  stdout: (s) => post({ t: 'ev', name: 'stdout', a: s }),
  openGame(file, isNew) { const r = rpc('file', { name: file, kind: 'game' }); if (r.value && r.bytes.length) core.loadGame(r.bytes, isNew); },
  includeGame(file) { const r = rpc('file', { name: file, kind: 'game' }); if (r.value && r.bytes.length) core.includeGame(file, r.bytes); },
  openStatus(file) { const r = file ? rpc('file', { name: file, kind: 'save' }) : rpc('pickSave', {}); if (r.value && r.bytes.length) core.openSave(r.bytes, false); },
  saveStatus(file) { const bytes = core.save(false); if (bytes) post({ t: 'saveRequest', path: file, bytes }, [bytes.buffer]); },
  version(param) { const p = (param || '').toLowerCase(); if (!p) return core.version; return { player: 'QSPlayer', platform: 'Web' }[p] || ''; },
};
const ops = {
  load: ({ bytes }) => core.loadGame(bytes),
  restart: () => core.restart(true),
  action: ({ index }) => core.selectAction(index, false) && core.execSelectedAction(true),
  selectAction: ({ index }) => core.selectAction(index, true),
  object: ({ index }) => core.selectObject(index, true),
  input: ({ text }) => { core.setInput(text); return core.execInput(true); },
  setInput: ({ text }) => { core.setInput(text); return true; },
  exec: ({ code }) => core.execString(code, true),
  counter: () => core.execCounter(true),
  save: () => ({ bytes: core.save(false) }),
  openSave: ({ bytes, refresh }) => core.openSave(bytes, refresh !== false),
  snapshot: () => ({ snap: core.snapshot(0xff) }),
  forceRefresh: () => { emitState(true); return true; },
  getVar: ({ name, str }) => (str ? core.getStr(name) : core.getNum(name)),
  calc: ({ expr }) => core.calcStr(expr),
  debug: ({ on }) => { core.setDebug(on); return true; },
  state: () => core.currentState(),
};
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.t === 'init') {
      ctl = new Int32Array(m.ctl); data = m.data;
      core = await QspCore.load(m.wasm, host); booted = true; lastMs = performance.now();
      post({ t: 'ready', version: core.version });
    } else if (m.t === 'cmd') {
      if (!booted) throw new Error('engine not ready');
      let ok = true, result; const transfer = [];
      const r = ops[m.op](m.a || {});
      if (r && typeof r === 'object') { result = r; if (r.bytes) transfer.push(r.bytes.buffer); } else if (typeof r === 'boolean') ok = r; else result = r;
      if (m.a && m.a.snap && ok) { const t0 = performance.now(), b = core.save(false); if (b) { result = { bytes: b, saveMs: performance.now() - t0 }; transfer.push(b.buffer); } }
      post({ t: 'done', id: m.id, ok, result, error: ok ? null : core.lastError() }, transfer);
    }
  } catch (err) { post({ t: 'crash', id: m.id, message: String((err && err.stack) || err) }); }
};
