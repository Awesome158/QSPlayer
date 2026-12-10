import { createRequire } from 'node:module';
import path from 'node:path'; import fs from 'node:fs';
const { start } = createRequire(import.meta.url)('../electron/server.cjs');
// Browser mode: the page can browse this machine's folders through the local server, and every game it opens is served
// from its folder exactly as `node tools/serve.mjs <game>` would. A path given here opens straight away.
const arg = process.argv[2], port = Number(process.env.PORT || 8080);
let dir = null, file = null;
if (arg) { const s = fs.statSync(arg); dir = s.isDirectory() ? path.resolve(arg) : path.dirname(path.resolve(arg)); file = s.isDirectory() ? null : path.basename(arg); }
const r = await start({ publicDir: path.resolve('public'), localDir: dir, localFile: file, port, browse: true, startDir: dir || process.env.QSP_GAMES || null });
console.log(`QSPlayer on http://127.0.0.1:${r.port}/${dir ? '?local=1' + (file ? '&file=' + encodeURIComponent(file) : '') : ''}`);
