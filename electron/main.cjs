const { app, BrowserWindow, Menu, shell, ipcMain, session } = require('electron');
const path = require('path'), fs = require('fs');
const { start } = require('./server.cjs');
const root = path.join(__dirname, '..');
let win, srv;
function argTarget() {
  for (const a of process.argv.slice(app.isPackaged ? 1 : 2)) {
    if (a.startsWith('-') || a === '.' || a === root) continue;
    try { const s = fs.statSync(a); return s.isDirectory() ? { dir: path.resolve(a) } : { dir: path.dirname(path.resolve(a)), file: path.basename(a) }; } catch { /* ignore */ }
  }
  return null;
}
async function createWindow() {
  const target = argTarget();
  // A fixed port keeps the page origin stable between launches; saves, settings and layouts live in origin-scoped storage.
  const opts = { publicDir: path.join(root, 'public'), localDir: target ? target.dir : null, localFile: target ? target.file || null : null };
  try { srv = await start({ ...opts, port: Number(process.env.QSP_PORT) || 41975 }); }
  catch (e) { console.warn(`QSPlayer: port unavailable (${e.code || e.message}); saves and layouts will not persist this session`); srv = await start({ ...opts, port: 0 }); }
  const origin = `http://127.0.0.1:${srv.port}`;
  ipcMain.handle('qsp:register', (e, sid, root) => {
    if (!e.senderFrame || !e.senderFrame.url.startsWith(origin)) throw new Error('untrusted sender');
    if (typeof sid !== 'string' || !/^[a-z0-9]{4,64}$/.test(sid) || typeof root !== 'string' || !fs.statSync(root).isDirectory()) throw new Error('bad arguments');
    return srv.state.registerGame(sid, root);
  });
  win = new BrowserWindow({ width: 1360, height: 860, minWidth: 640, minHeight: 420, backgroundColor: '#14161a', title: 'QSPlayer', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false } });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank' || url.startsWith(origin)) return { action: 'allow' };
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-frame-navigate', (e) => { if (!e.isMainFrame && !/^(https?|about|blob|data):/i.test(e.url)) e.preventDefault(); });
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => cb(perm !== 'openExternal' || /^(https?|mailto):/i.test(details.externalURL || '')));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(origin)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && (i.key === 'F12' || (i.control && i.shift && i.key.toUpperCase() === 'I'))) win.webContents.toggleDevTools(); });
  win.on('closed', () => { win = null; });
  const q = target ? `?local=1${target.file ? '&file=' + encodeURIComponent(target.file) : ''}` : '';
  await win.loadURL(origin + '/' + q);
}
Menu.setApplicationMenu(null);
const lock = app.requestSingleInstanceLock();
if (!lock) app.quit(); else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => { srv?.server.close(); app.quit(); });
}
