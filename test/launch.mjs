// Starts the browsers the end-to-end tests drive, on Linux, Windows and macOS.
import { spawn, spawnSync } from 'node:child_process'; import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const hasXvfb = process.platform === 'linux' && !process.env.DISPLAY && spawnSync('which', ['xvfb-run']).status === 0;
export const tmpDir = (name) => path.join(os.tmpdir(), `${name}-${Date.now()}`);
export const outDir = (name) => { const d = process.env.OUT || path.join(os.tmpdir(), name); fs.mkdirSync(d, { recursive: true }); return d; };
/** Electron (or EXE, a packaged build): under a virtual X display on a headless Linux box, directly everywhere else. */
export function launchElectron(args) {
  const exe = process.env.EXE || createRequire(import.meta.url)('electron');
  const all = [...(process.env.EXE ? [] : ['.']), ...args];
  const [cmd, argv] = hasXvfb ? ['xvfb-run', ['-a', '-s', '-screen 0 1360x900x24', exe, ...all]] : [exe, all];
  const p = spawn(cmd, argv, { stdio: 'ignore', detached: process.platform !== 'win32' });
  p.on('error', (e) => { console.error(`Could not start ${cmd}: ${e.message}`); process.exit(1); });
  return p;
}
/** Chrome or Edge for the browser-mode tests; CHROME overrides. */
export function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  const pf = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const known = process.platform === 'win32' ? pf.flatMap((d) => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')])
    : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'] : [];
  return known.find((f) => fs.existsSync(f)) || 'google-chrome';
}
/** Ends a launched process and everything it started. */
export function stop(p) {
  try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-p.pid, 'SIGKILL'); } catch { /* already gone */ }
  try { p.kill('SIGKILL'); } catch { /* already gone */ }
}
