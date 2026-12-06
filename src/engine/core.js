export const WIN = { MAIN: 1, VARS: 2, ACTS: 4, OBJS: 8, INPUT: 16, VIEW: 32 };
const ACT_CAP = 64, OBJ_CAP = 1024, STR_CAP = 8192;

export class QspCore {
  static async load(source, host = {}) {
    const core = new QspCore(host);
    const mod = source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source);
    const inst = await WebAssembly.instantiate(mod, core._imports());
    core.x = inst.exports; core.mem = inst.exports.memory;
    inst.exports._initialize();
    core.x.qw_init((Math.random() * 0xffffffff) >>> 0);
    core._actsBuf = core.x.qw_alloc(ACT_CAP * 16);
    core._objsBuf = core.x.qw_alloc(OBJ_CAP * 24);
    core._errBuf = core.x.qw_alloc(40);
    core._strBuf = core.x.qw_alloc(STR_CAP * 4);
    core._stBuf = core.x.qw_alloc(20);
    return core;
  }
  constructor(host) { this.host = host; this.stdout = ''; }
  get u32() { return new Uint32Array(this.mem.buffer); }
  readStr(ptr, len) {
    if (!ptr || len <= 0) return '';
    const a = new Uint32Array(this.mem.buffer, ptr, len);
    let out = '';
    for (let i = 0; i < len; i += 8192) out += String.fromCharCode.apply(null, a.subarray(i, Math.min(len, i + 8192)));
    return out;
  }
  readRange(s, e) { return this.readStr(s, (e - s) >> 2); }
  putStr(s) {
    const n = s.length, ptr = this.x.qw_alloc((n + 1) * 4);
    const a = new Uint32Array(this.mem.buffer, ptr, n + 1);
    for (let i = 0; i < n; i++) a[i] = s.charCodeAt(i);
    a[n] = 0;
    return [ptr, n];
  }
  withStr(s, fn) { const [p, n] = this.putStr(s); try { return fn(p, n); } finally { this.x.qw_free(p); } }
  writeBuf(ptr, max, s) {
    const a = new Uint32Array(this.mem.buffer, ptr, max + 1), n = Math.min(s.length, max - 1);
    for (let i = 0; i < n; i++) a[i] = s.charCodeAt(i);
    a[n] = 0;
  }
  withBytes(bytes, fn) {
    const p = this.x.qw_alloc(bytes.length || 1);
    new Uint8Array(this.mem.buffer, p, bytes.length).set(bytes);
    try { return fn(p, bytes.length); } finally { this.x.qw_free(p); }
  }
  _ret(ptr) { return this.readStr(ptr, this.x.qw_len()); }

  _imports() {
    const c = this, h = this.host;
    const S = (p, n) => (p ? c.readStr(p, n) : null);
    const safe = (fn, d) => (...a) => { try { const r = fn(...a); return r === undefined ? d : r; } catch (e) { console.error('[qsp host]', e); return d; } };
    const q = {
      debug: safe((p, n) => h.debug?.(S(p, n)), 0),
      is_playing: safe((p, n) => (h.isPlaying?.(S(p, n)) ? 1 : 0), 0),
      play: safe((p, n, v) => h.play?.(S(p, n), v), 0),
      close_file: safe((p, n) => h.closeFile?.(S(p, n)), 0),
      show_image: safe((p, n) => h.showImage?.(S(p, n)), 0),
      show_window: safe((t, s) => h.showWindow?.(t, !!s), 0),
      show_menu: safe((items, count) => {
        const u = c.u32, list = [];
        for (let i = 0; i < count; i++) { const o = (items >> 2) + i * 4; list.push({ name: c.readRange(u[o], u[o + 1]), image: c.readRange(u[o + 2], u[o + 3]) }); }
        const r = h.showMenu ? h.showMenu(list) : -1;
        return typeof r === 'number' ? r : -1;
      }, -1),
      msg: safe((p, n) => h.msg?.(S(p, n)), 0),
      refresh: safe((f, nl) => h.refresh?.(!!f, !!nl), 0),
      set_timer: safe((ms) => h.setTimer?.(ms), 0),
      set_input: safe((p, n) => h.setInput?.(S(p, n)), 0),
      system: safe((p, n) => h.system?.(S(p, n)), 0),
      open_game: safe((p, n, isNew) => h.openGame?.(S(p, n), !!isNew), 0),
      include_game: safe((p, n) => h.includeGame?.(S(p, n)), 0),
      remove_game: safe((p, n) => h.removeGame?.(S(p, n)), 0),
      init_game: safe((n) => h.initGame?.(!!n), 0),
      open_status: safe((p, n) => h.openStatus?.(S(p, n)), 0),
      save_status: safe((p, n) => h.saveStatus?.(S(p, n)), 0),
      sleep: safe((ms) => h.sleep?.(ms), 0),
      ms_count: safe(() => h.msCount?.() | 0, 0),
      input_box: safe((p, n, buf, max) => { c.writeBuf(buf, max, String(h.inputBox?.(S(p, n)) ?? '')); }, 0),
      version: safe((p, n, buf, max) => { c.writeBuf(buf, max, String((h.version ? h.version(S(p, n)) : '') ?? '')); }, 0),
    };
    const wasi = {
      environ_sizes_get: (a, b) => { const u = c.u32; u[a >> 2] = 0; u[b >> 2] = 0; return 0; },
      environ_get: () => 0,
      clock_time_get: (_i, _p, out) => { new BigUint64Array(c.mem.buffer, out, 1)[0] = BigInt(Math.round((performance.timeOrigin + performance.now()) * 1e6)); return 0; },
      fd_close: () => 0, fd_seek: () => 70,
      fd_write: (fd, iov, iovn, nw) => {
        const u = c.u32; let total = 0, s = '';
        for (let i = 0; i < iovn; i++) { const p = u[(iov >> 2) + i * 2], l = u[(iov >> 2) + i * 2 + 1]; s += new TextDecoder().decode(new Uint8Array(c.mem.buffer, p, l)); total += l; }
        c.stdout += s; h.stdout?.(s); u[nw >> 2] = total; return 0;
      },
      proc_exit: (code) => { throw new Error('wasm proc_exit ' + code); },
    };
    return { qsp_host: q, wasi_snapshot_preview1: wasi };
  }

  get version() { return this._ret(this.x.qw_version()); }
  get api() { return this.version < '5.9.6' ? '5.9.5' : '5.9.6'; }
  loadGame(bytes, isNew = true) { return !!this.withBytes(bytes, (p, n) => this.x.qw_load_game(p, n, isNew ? 1 : 0)); }
  includeGame(name, bytes) { return !!this.withStr(name, (np, nl) => this.withBytes(bytes, (p, n) => this.x.qw_include_game(np, nl, p, n))); }
  restart(r = true) { return !!this.x.qw_restart(r ? 1 : 0); }
  execString(code, r = true) { return !!this.withStr(code, (p, n) => this.x.qw_exec_string(p, n, r ? 1 : 0)); }
  execLocation(name, r = true) { return !!this.withStr(name, (p, n) => this.x.qw_exec_loc(p, n, r ? 1 : 0)); }
  execCounter(r = true) { return !!this.x.qw_exec_counter(r ? 1 : 0); }
  execInput(r = true) { return !!this.x.qw_exec_input(r ? 1 : 0); }
  setInput(text) { this.withStr(text, (p, n) => this.x.qw_set_input(p, n)); }
  selectAction(i, r = false) { return !!this.x.qw_set_sel_action(i, r ? 1 : 0); }
  execSelectedAction(r = true) { return !!this.x.qw_exec_sel_action(r ? 1 : 0); }
  selectObject(i, r = true) { return !!this.x.qw_set_sel_object(i, r ? 1 : 0); }
  setDebug(on) { this.x.qw_debug(on ? 1 : 0); }
  getNum(name, idx = 0) { return this.withStr(name.toUpperCase(), (p, n) => this.x.qw_num(p, n, idx)); }
  getStr(name, idx = 0) { return this.withStr(name.toUpperCase(), (p, n) => this.readStr(this._strBuf, this.x.qw_str(p, n, idx, this._strBuf, STR_CAP))); }
  varCount(name) { return this.withStr(name.toUpperCase(), (p, n) => this.x.qw_var_count(p, n)); }
  calcStr(expr) { return this.withStr(expr, (p, n) => { if (!this.x.qw_calc_str(p, n, this._strBuf, STR_CAP, 0)) return null; let l = 0; const a = this.u32; while (l < STR_CAP && a[(this._strBuf >> 2) + l]) l++; return this.readStr(this._strBuf, l); }); }
  lastError() {
    this.x.qw_error(this._errBuf);
    const u = new Uint32Array(this.mem.buffer, this._errBuf, 10), i = new Int32Array(this.mem.buffer, this._errBuf, 10);
    if (!i[0]) return null;
    return { num: i[0], desc: this.readRange(u[1], u[2]) || this._ret(this.x.qw_error_desc(i[0])), loc: this.readRange(u[3], u[4]), actIndex: i[5], topLine: i[6], intLine: i[7], code: this.readRange(u[8], u[9]) };
  }
  currentState() {
    this.x.qw_cur_state(this._stBuf);
    const u = new Int32Array(this.mem.buffer, this._stBuf, 5);
    return { loc: this.readStr(u[0], u[1]), actIndex: u[2], line: u[3], intLine: u[4] };
  }
  actions() {
    const n = Math.min(this.x.qw_actions(this._actsBuf, ACT_CAP), ACT_CAP), u = this.u32, o = this._actsBuf >> 2, out = [];
    for (let i = 0; i < n; i++) out.push({ name: this.readRange(u[o + i * 4], u[o + i * 4 + 1]), image: this.readRange(u[o + i * 4 + 2], u[o + i * 4 + 3]) });
    return out;
  }
  objects() {
    const n = Math.min(this.x.qw_objects(this._objsBuf, OBJ_CAP), OBJ_CAP), u = this.u32, o = this._objsBuf >> 2, out = [];
    for (let i = 0; i < n; i++) { const b = o + i * 6; out.push({ name: this.readRange(u[b], u[b + 1]), title: this.readRange(u[b + 2], u[b + 3]), image: this.readRange(u[b + 4], u[b + 5]) }); }
    return out;
  }
  snapshot(parts = 0xff) {
    const s = { windows: this.x.qw_windows_changed(), selAction: this.x.qw_sel_action(), selObject: this.x.qw_sel_object(), loc: this._ret(this.x.qw_cur_loc()) };
    if (parts & WIN.MAIN) s.mainDesc = this._ret(this.x.qw_main_desc());
    if (parts & WIN.VARS) s.varsDesc = this._ret(this.x.qw_vars_desc());
    if (parts & WIN.ACTS) s.actions = this.actions();
    if (parts & WIN.OBJS) s.objects = this.objects();
    s.style = {
      useHtml: !!this.getNum('USEHTML'), noScroll: !!this.getNum('DISABLESCROLL'), noSave: !!this.getNum('NOSAVE'),
      bcolor: this.getNum('BCOLOR'), fcolor: this.getNum('FCOLOR'), lcolor: this.getNum('LCOLOR'),
      fname: this.getStr('FNAME'), fsize: this.getNum('FSIZE'), backImage: this.getStr('BACKIMAGE'),
      gameName: this.getStr('GAMENAME').trim(), mainHead: this.getStr('SETMAINDESCHEAD'), statHead: this.getStr('SETSTATHEAD'),
    };
    return s;
  }
  save(r = false) {
    if (!this.x.qw_save(r ? 1 : 0)) return null;
    return new Uint8Array(this.mem.buffer, this.x.qw_save_ptr(), this.x.qw_save_len()).slice();
  }
  openSave(bytes, r = true) { return !!this.withBytes(bytes, (p, n) => this.x.qw_open_save(p, n, r ? 1 : 0)); }
}
