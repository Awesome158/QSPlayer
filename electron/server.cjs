const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', map: 'application/json',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm', m4v: 'video/mp4', mov: 'video/quicktime', ogv: 'video/ogg', m4a: 'audio/mp4', txt: 'text/plain' };
const ISO = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless', 'Cross-Origin-Resource-Policy': 'cross-origin' };

function walk(dir, rel, out, limit) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (out.length >= limit) return;
    const p = path.join(dir, e.name), r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') walk(p, r, out, limit); }
    else if (e.isFile()) { try { out.push({ path: r, size: fs.statSync(p).size }); } catch { /* skip */ } }
  }
}
function sendFile(req, res, file, extra) {
  let st; try { st = fs.statSync(file); } catch { res.writeHead(404, extra); return res.end('not found'); }
  if (!st.isFile()) { res.writeHead(404, extra); return res.end('not found'); }
  const type = MIME[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
  const h = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ...extra };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m) {
    const size = st.size, start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]), end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (start > end || start >= size) { res.writeHead(416, { ...h, 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...h, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` });
    return fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  }
  res.writeHead(200, { ...h, 'Content-Length': st.size });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
const nkey = (p) => p.replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/{2,}/g, '/').normalize('NFC').toLowerCase();
function indexDir(root) {
  const files = []; walk(root, '', files, 300000);
  const index = new Map(); for (const f of files) index.set(nkey(f.path), f.path);
  return { root, index, files };
}
function start({ publicDir, localDir = null, port = 0, host = '127.0.0.1' }) {
  const state = { localDir, games: new Map(), localSid: crypto.randomBytes(12).toString('hex') };
  state.registerGame = (sid, root) => { const g = indexDir(path.resolve(root)); state.games.set(sid, g); return g.files.length; };
  state.registerGame('demo', path.join(publicDir, 'demo'));
  if (localDir) state.registerGame(state.localSid, localDir);
  const server = http.createServer((req, res) => {
    let u; try { u = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
    let p; try { p = decodeURIComponent(u.pathname); } catch { res.writeHead(400); return res.end(); }
    const gm = /^\/__game__\/([a-z0-9]{4,64})\/(.*)$/.exec(p);
    if (gm) {
      const g = state.games.get(gm[1]), cors = { 'Cross-Origin-Resource-Policy': 'cross-origin', 'Access-Control-Allow-Origin': '*' };
      const rel = g && g.index.get(nkey(gm[2]));
      if (!rel) { res.writeHead(404, cors); return res.end('not found'); }
      const full = path.resolve(g.root, rel);
      if (!full.startsWith(g.root + path.sep)) { res.writeHead(403, cors); return res.end(); }
      return sendFile(req, res, full, cors);
    }
    if (p === '/__local__/__list') {
      const site = req.headers['sec-fetch-site'], g = state.games.get(state.localSid);
      if (!g || (site && site !== 'same-origin' && site !== 'none')) { res.writeHead(403); return res.end('forbidden'); }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...ISO });
      return res.end(JSON.stringify({ name: path.basename(g.root), sid: state.localSid, files: g.files }));
    }
    if (p === '/') p = '/index.html';
    const full = path.resolve(publicDir, '.' + p);
    if (!full.startsWith(publicDir + path.sep)) { res.writeHead(403); return res.end(); }
    sendFile(req, res, full, ISO);
  });
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => resolve({ server, port: server.address().port, state })); });
}
module.exports = { start };
