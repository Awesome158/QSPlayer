const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');
const MIME = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', map: 'application/json',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', aac: 'audio/aac', mp4: 'video/mp4', webm: 'video/webm', m4v: 'video/mp4', mov: 'video/quicktime', ogv: 'video/ogg', mkv: 'video/x-matroska', m4a: 'audio/mp4', txt: 'text/plain; charset=utf-8',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf' };
const ISO = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless', 'Cross-Origin-Resource-Policy': 'cross-origin' };
const GAME_EXT = /\.(qsp|gam)$/i;

function sendFile(req, res, file, extra, cache = 'no-store') {
  let st; try { st = fs.statSync(file); } catch { res.writeHead(404, extra); return res.end('not found'); }
  if (!st.isFile()) { res.writeHead(404, extra); return res.end('not found'); }
  const type = MIME[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const h = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache, ETag: etag, ...extra };
  if (cache !== 'no-store' && req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m) {
    const size = st.size, start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]), end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (start > end || start >= size) { res.writeHead(416, { ...h, 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...h, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` });
    return fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  }
  res.writeHead(200, { ...h, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
const fold = (s) => s.normalize('NFC').toLowerCase();


function gameRoot(root) {
  root = path.resolve(root);
  const dirs = new Map();
  const listing = (dir) => {
    const c = dirs.get(dir); if (c && Date.now() - c.t < 5000) return c.names;
    let names = null; try { names = new Map(); for (const n of fs.readdirSync(dir)) { const k = fold(n); if (!names.has(k)) names.set(k, n); } } catch { names = null; }
    dirs.set(dir, { t: Date.now(), names }); return names;
  };
  const resolve = (rel) => {
    const segs = String(rel).replace(/\\/g, '/').split('/').filter((s) => s && s !== '.');
    if (!segs.length || segs.some((s) => s === '..' || s.includes('\0') || (process.platform === 'win32' && /[:*?"<>|]/.test(s)))) return null;
    const exact = path.join(root, ...segs);
    if (!exact.startsWith(root + path.sep)) return null;
    try { if (fs.statSync(exact).isFile()) return exact; } catch { /* try case-insensitively */ }
    let cur = root;
    for (const s of segs) { const n = listing(cur)?.get(fold(s)); if (!n) return null; cur = path.join(cur, n); }
    return cur;
  };
  /** The game files (.qsp/.gam) in the folder, a few levels deep. Only needed when a folder is opened without naming a game. */
  const games = (maxDepth = 3, maxDirs = 4000) => {
    const out = [], queue = [['', root, 0]]; let seen = 0;
    while (queue.length && seen++ < maxDirs) {
      const [rel, dir, depth] = queue.shift(); let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        const r = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) { if (depth < maxDepth && e.name !== 'node_modules' && e.name[0] !== '.') queue.push([r, path.join(dir, e.name), depth + 1]); }
        else if (GAME_EXT.test(e.name)) out.push({ path: r });
      }
    }
    return out;
  };
  return { root, resolve, games };
}

function start({ publicDir, localDir = null, localFile = null, port = 0, host = '127.0.0.1', browse = false, startDir = null }) {
  publicDir = path.resolve(publicDir);
  const state = { games: new Map(), bySid: new Map(), byRoot: new Map(), localSid: null };
  const sid = () => crypto.randomBytes(12).toString('hex');
  state.registerGame = (id, root) => { const g = gameRoot(root); state.games.set(id, g); state.byRoot.set(g.root, id); return true; };
  /** Serve a folder (reusing its session if it is already served) and return its session id. */
  state.serveDir = (root) => { root = path.resolve(root); const old = state.byRoot.get(root); if (old) return old; const id = sid(); state.registerGame(id, root); return id; };
  state.registerGame('demo', path.join(publicDir, 'demo'));
  if (localDir) state.localSid = state.serveDir(localDir);

  // The page and its own API only answer to this machine's loopback names, so other web sites (DNS rebinding included) cannot use them.
  const local = (req) => { const hh = String(req.headers.host || '').toLowerCase(), p = String(server.address()?.port);
    const okHost = [`127.0.0.1:${p}`, `localhost:${p}`, `[::1]:${p}`].includes(hh), site = req.headers['sec-fetch-site'];
    return okHost && (!site || site === 'same-origin' || site === 'none'); };
  const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...ISO }); res.end(JSON.stringify(obj)); };
  const opened = (dir, file) => { const id = state.serveDir(dir), g = state.games.get(id); return { sid: id, name: path.basename(g.root) || g.root, dir: g.root, file: file || null, path: file ? path.join(g.root, file) : g.root, games: file ? [{ path: file }] : g.games() }; };
  const roots = () => process.platform === 'win32' ? [...'CDEFGHIJKLMNOPQRSTUVWXYZAB'].map((d) => d + ':\\').filter((d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } }) : ['/'];
  function listDir(dir) {
    dir = path.resolve(dir || startDir || os.homedir());
    const ents = fs.readdirSync(dir, { withFileTypes: true }), out = [];
    for (const e of ents) {
      if (e.name[0] === '.' || e.name[0] === '$') continue;
      let isDir = e.isDirectory(), isFile = e.isFile();
      if (e.isSymbolicLink()) { try { const s = fs.statSync(path.join(dir, e.name)); isDir = s.isDirectory(); isFile = s.isFile(); } catch { continue; } }
      if (isDir) out.push({ name: e.name, dir: true }); else if (isFile && GAME_EXT.test(e.name)) out.push({ name: e.name, dir: false });
    }
    out.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    const parent = path.dirname(dir);
    return { dir, parent: parent === dir ? null : parent, sep: path.sep, home: os.homedir(), roots: roots(), entries: out };
  }
  function openPath(p) {
    const full = path.resolve(String(p || '')), st = fs.statSync(full);
    if (st.isDirectory()) return opened(full, null);
    if (st.isFile() && GAME_EXT.test(full)) return opened(path.dirname(full), path.basename(full));
    throw Object.assign(new Error('Not a QSP game or folder'), { code: 'EBADGAME' });
  }
  function readBody(req) { return new Promise((resolve, reject) => { let b = ''; req.setEncoding('utf8'); req.on('data', (c) => { b += c; if (b.length > 65536) { reject(new Error('too large')); req.destroy(); } }); req.on('end', () => resolve(b)); req.on('error', reject); }); }

  const server = http.createServer(async (req, res) => {
    let u; try { u = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
    let p; try { p = decodeURIComponent(u.pathname); } catch { res.writeHead(400); return res.end(); }
    const gm = /^\/__game__\/([a-z0-9]{4,64})\/(.*)$/.exec(p);
    if (gm) {
      const g = state.games.get(gm[1]), cors = { 'Cross-Origin-Resource-Policy': 'cross-origin', 'Access-Control-Allow-Origin': '*' };
      const full = g && g.resolve(gm[2]);
      if (!full) { res.writeHead(404, cors); return res.end('not found'); }
      return sendFile(req, res, full, cors);
    }
    if (p === '/__local__/__list') {
      if (!state.localSid || !local(req)) { res.writeHead(403); return res.end('forbidden'); }
      const g = state.games.get(state.localSid);
      return json(res, 200, { ...opened(g.root, localFile), sid: state.localSid });
    }
    if (p.startsWith('/__fs__/')) {
      if (!browse) return json(res, 404, { error: 'not available' });
      if (!local(req)) { res.writeHead(403); return res.end('forbidden'); }
      try {
        if (p === '/__fs__/caps') return json(res, 200, { browse: true, sep: path.sep });
        if (p === '/__fs__/list' && req.method === 'GET') return json(res, 200, listDir(u.searchParams.get('dir')));
        if (p === '/__fs__/open' && req.method === 'POST') {
          if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'expected JSON' });
          return json(res, 200, openPath(JSON.parse(await readBody(req)).path));
        }
        return json(res, 404, { error: 'unknown' });
      } catch (e) { return json(res, e.code === 'ENOENT' ? 404 : 400, { error: e.code === 'ENOENT' ? 'Not found' : e.code === 'EACCES' || e.code === 'EPERM' ? 'Permission denied' : e.message || String(e) }); }
    }
    if (p === '/') p = '/index.html';
    const full = path.resolve(publicDir, '.' + p);
    if (!full.startsWith(publicDir + path.sep)) { res.writeHead(403); return res.end(); }
    // Revalidated with an ETag, so the engine and scripts come from the browser cache (and its compiled-code cache) on a reload.
    sendFile(req, res, full, ISO, 'no-cache');
  });
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => resolve({ server, port: server.address().port, state })); });
}
module.exports = { start, gameRoot };
