import { normPath } from './util/text.js';
const GAME_EXT = /\.(qsp|gam)$/i; let sidCounter = 0;
export class GameFS {
  constructor(label = '') { this.sid = Math.random().toString(36).slice(2, 10) + (++sidCounter); this.label = label; this.map = new Map(); this.dirHandle = null; }
  add(path, src) { path = path.replace(/\\/g, '/').replace(/^\/+/, ''); this.map.set(normPath(path), { path, ...(typeof src.getFile === 'function' ? { handle: src } : { file: src }) }); }
  get size() { return this.map.size; }
  entry(name) {
    let e = this.map.get(normPath(name)); if (e) return e; try { e = this.map.get(normPath(decodeURIComponent(name))); } catch {}
    // A folder served by the local server is not listed up front; the server finds each file when it is asked for.
    if (!e && this.lazy && name) { const p = String(name).replace(/\\/g, '/').replace(/^\/+/, ''); e = { path: p, url: this.url(p) }; }
    return e || null;
  }
  has(n) { return !!this.entry(n); }
  async file(n) { const e = this.entry(n); return e && !e.url ? (e.handle ? e.handle.getFile() : e.file) : null; }
  url(n) { return `${location.origin}/__game__/${this.sid}/${String(n).replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/')}`; }
  /** A blob: URL read straight from the local file, so the main window does not depend on the local server. */
  async blobUrl(n) {
    const e = this.entry(n); if (!e) return null; if (e.url) return e.url;
    if (!e.blob) e.blob = URL.createObjectURL(e.handle ? await e.handle.getFile() : e.file);
    return e.blob;
  }
  revokeBlobs() { for (const e of this.map.values()) if (e.blob) { URL.revokeObjectURL(e.blob); e.blob = null; } }
  /** Game-relative path for one of this game's /__game__/ URLs, or null. */
  pathFromUrl(u) {
    if (!String(u).startsWith(this.baseUrl)) return null;
    const rest = String(u).slice(this.baseUrl.length).split(/[?#]/)[0];
    try { return rest.split('/').map(decodeURIComponent).join('/'); } catch { return rest; }
  }
  get baseUrl() { return `${location.origin}/__game__/${this.sid}/`; }
  gameFiles() { return [...this.map.values()].filter((e) => GAME_EXT.test(e.path)).sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path)); }
  mainGame() { const g = this.gameFiles(); if (!g.length) return null; return g.find((e) => /(^|\/)game\.qsp$/i.test(e.path)) || (g.length === 1 || g[0].path.split('/').length < g[1].path.split('/').length ? g[0] : null); }
  addRemote(path, url, size) { path = path.replace(/\\/g, '/').replace(/^\/+/, ''); this.map.set(normPath(path), { path, url, size }); }
  async fileOrUrl(n) { const e = this.entry(n); if (e?.url) return { url: e.url }; if (this.registered) return { url: this.url(e ? e.path : n) }; if (!e) return null; return { file: e.handle ? await e.handle.getFile() : e.file }; }
  async bytes(n) { const e = this.entry(n); if (!e) return null; if (e.url) { const r = await fetch(e.url); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } return new Uint8Array(await (await this.file(n)).arrayBuffer()); }
  static async fromLocalServer(listUrl) {
    const r = await fetch(listUrl); if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || r.statusText);
    return GameFS.fromServed(await r.json());
  }
  /** A folder the local server serves: a full file list (the demo) or, for real games, just the game files in it. */
  static fromServed(j) {
    const fs = new GameFS(j.name || ''); fs.sid = j.sid; fs.remote = true; fs.lazy = !j.files; fs.dir = j.dir || null; fs.openFile = j.file || null; fs.openedPath = j.path || null;
    for (const f of j.files || j.games || []) fs.addRemote(f.path, fs.url(f.path), f.size);
    return fs;
  }
  /** Browser mode: ask the local server to serve the folder of this game (or this folder), as `serve.mjs <path>` does. */
  static async openPath(path) {
    const r = await fetch('/__fs__/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) });
    const j = await r.json().catch(() => ({ error: r.statusText })); if (!r.ok) throw new Error(j.error || 'Could not open ' + path);
    return GameFS.fromServed(j);
  }
  /** Electron: let the local server serve this folder, so sandboxed game views can load media directly. */
  async register() {
    const host = window.qspHost; if (!host || this.remote) return;
    const first = [...this.map.values()].find((e) => e.file); if (!first) return;
    const full = host.pathFor(first.file).replace(/\\/g, '/'); if (!full || !full.endsWith(first.path)) return;
    const root = full.slice(0, full.length - first.path.length).replace(/\/$/, '') || '/';
    try { await host.register(this.sid, root); this.registered = true; this.lazy = true; } catch (e) { console.warn('register failed', e); }
  }
  static fromFiles(files) {
    const arr = [...files], fs = new GameFS(), rel = arr.map((f) => f.webkitRelativePath || f.name);
    const top = rel[0]?.includes('/') ? rel[0].split('/')[0] : null, strip = top && rel.every((r) => r.startsWith(top + '/'));
    arr.forEach((f, i) => fs.add(strip ? rel[i].slice(top.length + 1) : rel[i], f)); fs.label = top || arr[0]?.name || '';
    return fs;
  }
  static async fromDirectoryHandle(dir) {
    const fs = new GameFS(dir.name); fs.dirHandle = dir;
    const walk = async (d, p) => { for await (const [name, h] of d.entries()) { if (h.kind === 'directory') await walk(h, p + name + '/'); else fs.add(p + name, h); } };
    await walk(dir, ''); return fs;
  }
  static async fromDataTransfer(dt) {
    // Read everything off the DataTransfer before the first await: the browser empties it once the drop event returns.
    const fs = new GameFS(), items = [...(dt.items || [])], dropped = [...(dt.files || [])];
    const entries = items.map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    // In Electron, entries give File objects with real paths, so the folder can be served to the game views; handles cannot.
    const hp = window.qspHost ? [] : items.map((i) => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : null));
    const handles = await Promise.all(hp);
    if (handles.length === 1 && handles[0]?.kind === 'directory') return GameFS.fromDirectoryHandle(handles[0]);
    const readAll = (r) => new Promise((res, rej) => { const out = []; const nx = () => r.readEntries((b) => (b.length ? (out.push(...b), nx()) : res(out)), rej); nx(); });
    const walk = async (e, p) => { if (e.isFile) fs.add(p + e.name, await new Promise((res, rej) => e.file(res, rej))); else for (const c of await readAll(e.createReader())) await walk(c, p + e.name + '/'); };
    if (entries.length === 1 && entries[0].isDirectory) { fs.label = entries[0].name; for (const c of await readAll(entries[0].createReader())) await walk(c, ''); }
    else if (entries.length) { for (const e of entries) await walk(e, ''); fs.label = entries[0].name; }
    else for (const f of dropped) fs.add(f.name, f);
    return fs;
  }
}
export function serveGameFiles(getFS) {
  navigator.serviceWorker?.addEventListener('message', async (e) => {
    const m = e.data; if (!m || m.t !== 'game-file') return;
    const port = e.ports[0], fs = getFS(m.sid);
    try { const r = fs ? await fs.fileOrUrl(m.path) : null; port.postMessage(r); } catch { port.postMessage(null); }
  });
}
