const DATA_SIZE = 64 * 1024 * 1024;
export class Emitter {
  #h = new Map();
  on(n, f) { (this.#h.get(n) || this.#h.set(n, new Set()).get(n)).add(f); return () => this.#h.get(n)?.delete(f); }
  emit(n, ...a) { for (const f of [...(this.#h.get(n) || [])]) { try { f(...a); } catch (e) { console.error(`[${n}]`, e); } } }
}
export class EngineClient extends Emitter {
  constructor({ workerUrl, rpc }) { super(); this.workerUrl = workerUrl; this.rpcHandler = rpc; this.queue = []; this.busy = false; this.nextId = 1; this.current = null; this.timer = null; this.sleeping = false; this.modules = new Map(); }
  async start(wasmUrl) {
    if (!self.crossOriginIsolated) throw new Error('Page is not cross-origin isolated (SharedArrayBuffer unavailable).');
    this.terminate();
    if (!this.modules.has(wasmUrl)) this.modules.set(wasmUrl, await WebAssembly.compile(await (await fetch(wasmUrl)).arrayBuffer()));
    this.ctlBuf = new SharedArrayBuffer(16); this.ctl = new Int32Array(this.ctlBuf);
    this.dataBuf = new SharedArrayBuffer(DATA_SIZE); this.data = new Uint8Array(this.dataBuf);
    this.worker = new Worker(this.workerUrl, { type: 'module' });
    const ready = new Promise((res, rej) => { this._ready = res; this._fail = rej; });
    this.worker.onmessage = (e) => this.#onMessage(e.data);
    this.worker.onerror = (e) => { this._fail?.(new Error(e.message)); this.#crash(e.message); };
    this.worker.postMessage({ t: 'init', wasm: this.modules.get(wasmUrl), ctl: this.ctlBuf, data: this.dataBuf });
    this.version = (await ready).version;
    return this.version;
  }
  terminate() {
    this.worker?.terminate(); this.worker = null; this.setTimer(0);
    this.current?.reject(new Error('engine terminated')); this.current = null;
    for (const q of this.queue) q.reject(new Error('engine terminated'));
    this.queue = []; this.busy = false; this.sleeping = false;
  }
  call(op, a = {}, transfer = []) { return new Promise((resolve, reject) => { this.queue.push({ op, a, transfer, resolve, reject }); this.#pump(); }); }
  get idle() { return !this.busy && this.queue.length === 0; }
  #pump() {
    if (this.busy || !this.queue.length || !this.worker) return;
    const c = this.queue.shift(); c.id = this.nextId++; this.busy = true; this.current = c;
    this.worker.postMessage({ t: 'cmd', id: c.id, op: c.op, a: c.a }, c.transfer);
  }
  skipWait() { if (this.sleeping) { Atomics.store(this.ctl, 2, 1); Atomics.notify(this.ctl, 2); } }
  setTimer(ms) {
    clearInterval(this.timer); this.timer = null;
    if (ms > 0) this.timer = setInterval(() => { if (this.idle && !document.hidden) this.call('counter').catch(() => {}); }, ms);
  }
  async #onMessage(m) {
    switch (m.t) {
      case 'ready': this._ready?.({ version: m.version }); break;
      case 'state': this.emit('state', m.snap, m.partial); break;
      case 'ev':
        if (m.name === 'timer') this.setTimer(m.a);
        else if (m.name === 'sleep') { this.sleeping = true; this.emit('sleep', m.a); }
        else if (m.name === 'sleepEnd') { this.sleeping = false; this.emit('sleepEnd'); }
        else this.emit(m.name, m.a);
        break;
      case 'saveRequest': this.emit('saveRequest', m.path, m.bytes); break;
      case 'rpc': await this.#answer(m); break;
      case 'done': { const c = this.current; this.current = null; this.busy = false; c?.resolve({ ok: m.ok, result: m.result, error: m.error }); this.#pump(); break; }
      case 'crash': this.#crash(m.message); break;
    }
  }
  async #answer(m) {
    let value = null, bytes = null;
    try { const r = await this.rpcHandler(m.op, m.a); if (r && typeof r === 'object' && 'value' in r && 'bytes' in r) { value = r.value; bytes = r.bytes; } else value = r; } catch (e) { console.error('rpc', m.op, e); }
    const json = new TextEncoder().encode(JSON.stringify(value ?? null));
    if (bytes && 4 + json.length + bytes.length > DATA_SIZE) bytes = null;
    new DataView(this.dataBuf).setUint32(0, json.length, true);
    this.data.set(json, 4); if (bytes) this.data.set(bytes, 4 + json.length);
    Atomics.store(this.ctl, 1, 4 + json.length + (bytes ? bytes.length : 0));
    Atomics.store(this.ctl, 0, 1); Atomics.notify(this.ctl, 0);
  }
  #crash(message) {
    const had = this.current;
    this.worker?.terminate(); this.worker = null; this.busy = false; this.current = null; this.setTimer(0);
    had?.reject(new Error('engine crashed'));
    for (const q of this.queue) q.reject(new Error('engine crashed'));
    this.queue = []; this.emit('crash', message);
  }
}
