const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', opus: 'audio/ogg', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', mkv: 'video/x-matroska', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', html: 'text/html', htm: 'text/html', txt: 'text/plain', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf' };
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
function isolate(res) {
  if (!res || res.status === 0 || res.type === 'opaque' || res.type === 'opaqueredirect') return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'credentialless'); h.set('Cross-Origin-Resource-Policy', 'cross-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
async function askPages(sid, path) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!clients.length) return null;
  return new Promise((resolve) => {
    let left = clients.length;
    for (const c of clients) {
      const ch = new MessageChannel(), t = setTimeout(() => { if (--left === 0) resolve(null); }, 8000);
      ch.port1.onmessage = (ev) => { clearTimeout(t); if (ev.data && (ev.data.file || ev.data.url)) resolve(ev.data); else if (--left === 0) resolve(null); };
      c.postMessage({ t: 'game-file', sid, path }, [ch.port2]);
    }
  });
}
async function serveGame(req, url) {
  const m = /^\/__game__\/([^/]+)\/(.*)$/.exec(url.pathname);
  if (!m) return new Response('bad request', { status: 400 });
  let path; try { path = m[2].split('/').map(decodeURIComponent).join('/'); } catch { path = m[2]; }
  const found = await askPages(m[1], path), file = found && found.file;
  // Not one of the page's own files: the local server may serve this folder itself.
  if (!found) { try { return await fetch(req); } catch { /* offline: fall through to 404 */ } }
  const base = { 'Cross-Origin-Resource-Policy': 'cross-origin', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
  if (found && found.url) { const h = new Headers(); if (req.headers.get('range')) h.set('range', req.headers.get('range')); const r = await fetch(found.url, { headers: h }); const hh = new Headers(r.headers); for (const k in base) hh.set(k, base[k]); return new Response(r.body, { status: r.status, headers: hh }); }
  if (!file) return new Response('not found', { status: 404, headers: base });
  const type = MIME[(path.split('.').pop() || '').toLowerCase()] || file.type || 'application/octet-stream';
  const size = file.size, range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (range) {
    const start = range[1] === '' ? Math.max(0, size - Number(range[2])) : Number(range[1]);
    const end = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
    return new Response(file.slice(start, end + 1), { status: 206, headers: { ...base, 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` } });
  }
  return new Response(file, { status: 200, headers: { ...base, 'Content-Type': type, 'Content-Length': String(size) } });
}
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith('/__game__/')) { e.respondWith(serveGame(req, url)); return; }
  if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;
  if (url.origin !== location.origin) return;
  e.respondWith(fetch(req).then(isolate).catch((err) => new Response(String(err), { status: 502 })));
});
