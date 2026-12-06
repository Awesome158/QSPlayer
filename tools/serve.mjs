import { createRequire } from 'node:module';
import path from 'node:path'; import fs from 'node:fs';
const { start } = createRequire(import.meta.url)('../electron/server.cjs');
const arg = process.argv[2], port = Number(process.env.PORT || 8080);
let dir = null, file = null;
if (arg) { const s = fs.statSync(arg); dir = s.isDirectory() ? path.resolve(arg) : path.dirname(path.resolve(arg)); file = s.isDirectory() ? null : path.basename(arg); }
const r = await start({ publicDir: path.resolve('public'), localDir: dir, port });
console.log(`QSPlayer on http://127.0.0.1:${r.port}/${dir ? '?local=1' + (file ? '&file=' + encodeURIComponent(file) : '') : ''}`);
