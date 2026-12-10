import { createDockview, themeDark, themeLight } from 'dockview-core/dist/dockview-core.js';
import { EngineClient } from './engine/client.js';
import { History } from './history.js';
import { AudioManager } from './audio.js';
import { GameFS, serveGameFiles } from './vfs.js';
import { settings, setSettings, onSettings, kv, putSave, getSave, deleteSave, listSaves, saveId, pruneAutosaves, DEFAULTS } from './storage.js';
import { deflate, inflate, sniffSaveVersion } from './util/zip.js';
import { convertSave, gameLocNames, gameCrc, isWritable } from './util/saveconv.js';
import { qspColor } from './util/text.js';
import { themeCss } from './ui/gameview.js';
import { createPanel, PANELS } from './ui/panels.js';
import { h, modal, message, prompt, menuDialog, toast, popup, modalOpen, gameText } from './ui/dialogs.js';
import { browseForGame } from './ui/browser.js';

/** The desktop app: it opens games through its own file dialog and serves their folders itself, so it needs no folder picker. */
const DESKTOP = !!window.qspHost;

const WIN_IDS = { 1: 'main', 2: 'stats', 4: 'actions', 8: 'objects', 16: 'input', 32: 'view' };
const stripTags = (s) => String(s).replace(/<[^>]*>/g, '');
const fsRegistry = new Map();
const app = {
  fs: null, gameId: null, gameName: '', gameFile: '', snap: null, engineVer: '', panels: {}, hidden: {}, consoleLines: [], hist: new History(),
  actionCount: 0, snapEvery: 1, snapCount: 0, histChain: Promise.resolve(), lastLabel: '', locked: false, api: null,
  audio: new AudioManager(() => app.fs),
  /** URL for media shown in the main window: the local file itself when we have it, else the served URL. */
  async localUrl(u) {
    if (!u || !app.fs) return u || '';
    const p = app.fs.pathFromUrl(u) ?? (/^(https?:|data:|blob:)/i.test(u) ? null : u);
    if (p == null) return u;
    return (await app.fs.blobUrl(p).catch(() => null)) || app.fs.url(p);
  },
  /** The bytes of a game file, for views that cannot load it from the local server (browser mode). */
  async fileBlob(p) {
    const e = app.fs?.entry(p); if (!e) return null;
    if (e.url) { const r = await fetch(e.url); return r.ok ? r.blob() : null; }
    return app.fs.file(p);
  },
  resolveUrl: (u) => (!u ? '' : /^(https?:|data:|blob:)/i.test(u) || !app.fs ? u : app.fs.url(u)),
  panelReady(p) { app.panels[p.id] = p; if (app.snap) p.update(app.snap); app.applyTheme(); if (app.hidden[p.id]) app.setPanelVisible(p.id, false); },
  panelGone(p) { if (app.panels[p.id] === p) delete app.panels[p.id]; },
};
const engine = new EngineClient({ workerUrl: '/dist/worker.js', rpc: rpcHandler });
app.engine = engine;
const $ = (s) => document.querySelector(s);

function log(text, cls = '') { app.consoleLines.push({ text, cls }); if (app.consoleLines.length > 500) app.consoleLines.shift(); app.panels.debug?.add(text, cls); }

/* ---------- RPC from the engine worker (blocking dialogs, file reads) ---------- */
async function rpcHandler(op, a) {
  const useHtml = !!app.snap?.style?.useHtml;
  switch (op) {
    case 'msg': await message(a.text, useHtml, app.resolveUrl); return null;
    case 'input': return prompt(a.text, '', useHtml, app.resolveUrl);
    case 'menu': return menuDialog(a.items, useHtml, app.resolveUrl);
    case 'isPlaying': return app.audio.isPlaying(a.file);
    case 'file': {
      let bytes = app.fs ? await app.fs.bytes(a.name).catch(() => null) : null;
      if (!bytes && a.kind === 'save') { const r = await getSave(saveId(app.gameId, 'file', a.name)); if (r) bytes = await inflate(r.data); }
      if (bytes && a.kind === 'save') bytes = fitSave(bytes);
      return bytes ? { value: true, bytes } : { value: false, bytes: new Uint8Array(0) };
    }
    case 'pickSave': { const f = await pickFiles('.sav,.sa1,*/*', false); return f[0] ? { value: true, bytes: fitSave(new Uint8Array(await f[0].arrayBuffer())) } : { value: false, bytes: new Uint8Array(0) }; }
  }
  return null;
}
function pickFiles(accept, multiple, dir = false) {
  return new Promise((res) => {
    const i = h('input', { type: 'file', accept, multiple, style: 'display:none' }); if (dir) i.webkitdirectory = true;
    i.addEventListener('change', () => { res([...i.files]); i.remove(); }); i.addEventListener('cancel', () => { res([]); i.remove(); });
    document.body.append(i); i.click();
  });
}

/* ---------- theming ---------- */
const isDark = () => settings.theme === 'dark' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
app.applyChrome = () => { document.documentElement.dataset.theme = isDark() ? 'dark' : 'light'; app.api?.updateOptions({ theme: isDark() ? themeDark : themeLight }); app.applyTheme(); };
app.applyTheme = () => {
  const s = app.snap?.style || {}, d = isDark(), def = d ? { back: '#1b1d21', fore: '#d8d8d8', link: '#6aa9ff' } : { back: '#ffffff', fore: '#202124', link: '#0b57d0' };
  const t = { back: settings.useBack ? settings.backColor : qspColor(s.bcolor) || def.back, fore: settings.useFore ? settings.foreColor : qspColor(s.fcolor) || def.fore, link: settings.useLink ? settings.linkColor : qspColor(s.lcolor) || def.link,
    fontFamily: (settings.useFont && settings.fontFamily) || s.fname || '', fontSize: settings.useFontSize ? settings.fontSize : s.fsize || 12, backImage: s.backImage && app.fs ? app.fs.url(s.backImage) : '' };
  const root = document.documentElement.style; root.setProperty('--game-back', t.back); root.setProperty('--game-fore', t.fore); root.setProperty('--game-link', t.link);
  root.setProperty('--game-font', t.fontFamily || 'inherit'); root.setProperty('--game-size', t.fontSize + 'pt');
  const lum = (c) => { const m = /^#(..)(..)(..)$/.exec(c); return m ? (0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16)) / 255 : 1; };
  const css = themeCss({ ...t, dark: lum(t.back) < 0.5 });
  for (const id of ['main', 'stats']) app.panels[id]?.view.setTheme(css, settings.videoFix);
};

/* ---------- engine events ---------- */
function applySnapshot(snap, partial) {
  if (partial && app.snap) snap = { ...app.snap, ...snap, style: snap.style };
  app.snap = snap;
  const nm = snap.style.gameName; if (nm && nm !== app.gameName) { app.gameName = nm; updateTitle(); }
  app.applyTheme();
  for (const p of Object.values(app.panels)) p.update(snap);
}
engine.on('state', applySnapshot);
engine.on('play', ({ file, volume }) => app.audio.play(file, volume));
engine.on('close', ({ file }) => app.audio.close(file));
engine.on('image', ({ file }) => app.showView(file));
engine.on('window', ({ type, show }) => { const id = WIN_IDS[type]; if (!id) return; app.hidden[id] = !show; app.setPanelVisible(id, show); });
engine.on('input', (t) => app.panels.input?.setText(t));
engine.on('debug', (l) => log('[debug] ' + l, 'dbg'));
engine.on('system', (c) => log('[SYSTEM blocked] ' + c, 'warn'));
engine.on('initGame', (isNew) => { if (isNew) { app.hist.clear(); app.actionCount = 0; } });
engine.on('sleep', (ms) => { if (ms > 400) toast('Waiting… click or press a key to skip', ms); });
engine.on('saveRequest', async (path, bytes) => {
  if (!path) { download(new Blob([bytes]), (app.gameName || 'game') + '.sav'); return; }
  await putSave({ id: saveId(app.gameId, 'file', path), game: app.gameId, kind: 'file', slot: path, time: Date.now(), data: await deflate(bytes), raw: bytes.length, label: path });
  log('saved ' + path, 'ok');
});
engine.on('crash', async (msg) => {
  log('Engine crashed: ' + msg, 'err');
  const r = await modal({ title: 'The game engine crashed', body: h('div', {}, h('p', {}, 'The game hit an internal engine error. You can restart the engine and restore the last state from your rollback history.'), h('pre', { class: 'code' }, String(msg).slice(0, 600))),
    buttons: [{ label: 'Close', value: false }, { label: 'Restore last state', primary: true, value: true }] });
  if (r && app.fs) await reloadEngine(true);
});
app.setPanelVisible = (id, vis) => { const p = app.api?.getPanel(id); if (p && p.group.panels.length === 1) p.group.api.setVisible(vis); };
app.showView = (file) => {
  let p = app.api.getPanel('view');
  if (!file) { app.panels.view?.show(''); return; }
  if (!p) { addPanelAuto('view'); p = app.api.getPanel('view'); }
  app.hidden.view = false; app.setPanelVisible('view', true);
  app.panels.view?.show(file); p?.api.setActive();
};
function updateTitle() { document.title = (app.gameName ? app.gameName + ' – ' : '') + 'QSPlayer'; $('#gametitle').textContent = app.gameName || app.fs?.label || ''; $('#engver').textContent = app.engineVer ? 'QSP ' + app.engineVer : ''; }

/* ---------- running the game ---------- */
function showError(e) {
  if (!e) return;
  const text = `${e.desc}${e.loc ? `\nLocation: ${e.loc}${e.actIndex >= 0 ? `, action ${e.actIndex + 1}` : ''}, line ${e.topLine}${e.intLine ? '/' + e.intLine : ''}` : ''}${e.code ? `\n> ${e.code}` : ''}`;
  log(text, 'err');
  if (!modalOpen()) modal({ title: 'QSP error', body: h('pre', { class: 'code' }, text) });
}
async function act(op, a = {}, label = '') {
  const snapNow = settings.historyEnabled && ++app.actionCount % app.snapEvery === 0;
  let r; try { r = await engine.call(op, { ...a, snap: snapNow }); } catch { return; }
  if (!r.ok && r.error) showError(r.error);
  if (r.result?.bytes) queueHistory(r.result.bytes, r.result.saveMs, label || app.lastLabel);
  app.lastLabel = '';
}
function queueHistory(bytes, ms, label) {
  app.snapEvery = ms > 400 ? 4 : ms > 150 ? 2 : 1;
  app.histChain = app.histChain.then(async () => {
    const data = await deflate(bytes), snapshotLoc = app.snap?.loc || '';
    app.hist.push({ data, raw: bytes.length, time: Date.now(), loc: snapshotLoc, label });
    if (settings.autosaveEvery > 0 && ++app.snapCount % settings.autosaveEvery === 0 && app.gameId) {
      await putSave({ id: saveId(app.gameId, 'auto', Date.now()), game: app.gameId, kind: 'auto', slot: 0, time: Date.now(), data, raw: bytes.length, label, engine: app.engineVer });
      await pruneAutosaves(app.gameId, settings.autosaveKeep);
    }
  }).catch((e) => console.error('history', e));
}
app.runAction = (i) => { app.lastLabel = stripTags(app.snap?.actions?.[i]?.name || ''); app.audio.unlock(); engine.skipWait(); act('action', { index: i }, app.lastLabel); };
app.selectObject = (i) => { app.audio.unlock(); act('object', { index: i }, stripTags(app.snap?.objects?.[i]?.name || '')); };
app.submitInput = (t) => { app.audio.unlock(); act('input', { text: t }, t); };
app.execCode = (code, fromConsole) => { code = String(code).replace(/\r?\n/g, '\r\n'); app.audio.unlock(); if (fromConsole) log('> ' + code); act('exec', { code }, 'exec'); };
app.onUserClick = () => { engine.skipWait(); app.audio.unlock(); };
app.openUrl = (u) => window.open(u, '_blank', 'noopener');
app.zoom = async (src) => { src = await app.localUrl(src); const img = h('img', { src, class: 'zoomimg' }); const b = h('div', { class: 'zoom', onclick: () => b.remove() }, img); document.body.append(b); document.addEventListener('keydown', function f(e) { if (e.key === 'Escape') { b.remove(); document.removeEventListener('keydown', f, true); } }, true); };

async function rollbackTo(entry) {
  if (!entry) return;
  engine.skipWait(); await engine.call('openSave', { bytes: await inflate(entry.data), refresh: true }).catch(() => {});
}
app.rollback = async (d) => { const e = app.hist.step(d); if (!e) { toast(d < 0 ? 'Nothing to roll back to' : 'Nothing to redo'); return; } await rollbackTo(e); toast(d < 0 ? `Rolled back (${app.hist.cursor + 1}/${app.hist.count})` : 'Redone'); };
app.rollbackTo = async (i) => rollbackTo(app.hist.goTo(i));

async function snapshotNow(label) {
  const r = await engine.call('save').catch(() => null);
  if (r?.result?.bytes) { app.hist.clear(); queueHistory(r.result.bytes, 0, label); }
}
function sniffGameVersion(b) {
  if (b.length < 20 || b[1] !== 0) return null;
  let s = ''; for (let i = 0; i < 24; i++) s += String.fromCharCode(b[i * 2] | (b[i * 2 + 1] << 8));
  const l = s.split('\r\n'); return l[0] === 'QSPGAME' ? l[1] : null;
}
const verNum = (v) => (v || '0').split('.').map(Number).reduce((a, n) => a * 1000 + (n || 0), 0);
async function startEngine(ver) { app.engineVer = ver; await engine.start(`/engine/qsp-${ver}.wasm`); }
async function loadGame(fs, entry) {
  app.audio.close(); app.hist.clear(); engine.terminate(); app.hidden = {}; for (const id of Object.keys(PANELS)) app.setPanelVisible(id, true);
  if (app.fs && app.fs !== fs) app.fs.revokeBlobs();
  fsRegistry.set(fs.sid, fs); app.fs = fs; app.gameFile = entry.path; app.gameName = ''; app.snap = null;
  app.gameId = `${fs.label}|${entry.path}`; $('#welcome').hidden = true; updateTitle();
  for (const id of ['main', 'stats']) app.panels[id]?.view.setBase(fs.baseUrl, !fs.registered && !fs.remote);
  let bytes = await fs.bytes(entry.path);
  if (!bytes) { toast('Cannot read ' + entry.path); return; }
  app.saveCtx = { locNames: gameLocNames(bytes), crc: gameCrc(bytes) };
  const gv = sniffGameVersion(bytes); let ver = settings.engine;
  if (gv && verNum(gv) > verNum(ver)) { ver = '5.9.6'; toast(`Game was made for QSP ${gv}; using engine ${ver}`); }
  try { await startEngine(ver); } catch (e) { await message(String(e.message || e)); return; }
  let r = await engine.call('load', { bytes }, [bytes.buffer]); bytes = null;
  if (!r.ok) { showError(r.error); await message('This file is not a valid QSP game or needs a newer engine.'); return; }
  await engine.call('restart').then((r2) => { if (!r2.ok) showError(r2.error); });
  updateTitle(); await snapshotNow('Start'); log(`Loaded ${entry.path} (engine ${ver})`, 'ok');
}
async function reloadEngine(restoreLast) {
  const last = app.hist.entries[app.hist.cursor]; const fs = app.fs; if (!fs) return;
  const entry = fs.entry(app.gameFile); const data = last ? await inflate(last.data) : null;
  engine.terminate(); await startEngine(app.engineVer);
  const bytes = await fs.bytes(entry.path); await engine.call('load', { bytes }, [bytes.buffer]);
  if (restoreLast && data) await engine.call('openSave', { bytes: data, refresh: true }); else await engine.call('restart');
}
async function openFS(fs) {
  await fs.register();
  // Files the page holds itself (dropped or picked in a plain browser) reach the game views through the service worker.
  if (!fs.registered && !fs.remote) await swReady;
  let entry = fs.mainGame();
  if (!entry) {
    const g = fs.gameFiles(); if (!g.length) { toast('No .qsp game file found'); return; }
    const i = await menuDialog(g.map((e) => ({ name: e.path })), false); if (i < 0) return; entry = g[i];
  }
  await loadGame(fs, entry);
}
app.restart = async () => { if (!app.fs) return; if (await modal({ title: 'Restart game?', body: 'Progress since your last save will be lost (autosaves are kept).', buttons: [{ label: 'Cancel', value: false }, { label: 'Restart', primary: true, value: true }] })) { app.audio.close(); await engine.call('restart'); await snapshotNow('Restart'); } };

/* ---------- saves ---------- */
const download = (blob, name) => { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); };
/* Saves made under another engine version (or by older QSP players) are rewritten for the running engine. */
const saveHeader = (b) => { try { const t = b[1] === 0 ? new TextDecoder('utf-16le').decode(b.subarray(0, 64)) : new TextDecoder('latin1').decode(b.subarray(0, 32)); const l = t.replace(/\0/g, '').split('\r\n'); return l[0] === 'QSPSAVEDGAME' ? l[1] || '?' : null; } catch { return null; } };
const looksLikeSave = (b) => !!(sniffSaveVersion(b) || saveHeader(b));
function fitSave(bytes, ver = app.engineVer) {
  try {
    const r = convertSave(bytes, ver, app.saveCtx || {});
    if (r.changed) { log(`Converted save from QSP ${r.from} to ${r.to}`, 'ok'); for (const w of r.warnings) log(w, 'warn'); }
    return r.bytes;
  } catch (e) { log('Save not converted: ' + (e.message || e), 'warn'); return bytes; }
}
async function currentBytes() { const r = await engine.call('save'); return r.result?.bytes || null; }
async function saveTo(kind, slot, label) {
  const bytes = await currentBytes(); if (!bytes) { toast('Save failed'); return false; }
  await putSave({ id: saveId(app.gameId, kind, slot), game: app.gameId, kind, slot, time: Date.now(), data: await deflate(bytes), raw: bytes.length, label: label || app.snap?.loc || '', engine: app.engineVer }); return true;
}
async function loadRec(rec) {
  if (!rec) return; const data = fitSave(await inflate(rec.data)); const r = await engine.call('openSave', { bytes: data, refresh: true });
  if (!r.ok) { showError(r.error); toast('Could not load save'); return false; }
  app.hist.clear(); queueHistory(data, 0, 'Loaded'); return true;
}
app.quickSave = async () => { if (!app.fs) return; if (app.snap?.style?.noSave) { toast('Saving is disabled by this game'); return; } if (await saveTo('quick', 0, 'Quick save')) toast('Quick saved'); };
app.quickLoad = async () => { if (!app.fs) return; const r = await getSave(saveId(app.gameId, 'quick', 0)); if (!r) { toast('No quick save yet'); return; } if (await loadRec(r)) toast('Quick loaded'); };
app.exportSave = async () => { const b = await currentBytes(); if (b) download(new Blob([b]), (app.gameName || 'game').replace(/[^\w.-]+/g, '_') + '.sav'); };
app.importSave = async () => {
  const [f] = await pickFiles('.sav,.sa1,*/*', false); if (!f) return; let b = new Uint8Array(await f.arrayBuffer());
  if (!looksLikeSave(b)) { toast('That does not look like a QSP save file'); return; }
  b = fitSave(b); const r = await engine.call('openSave', { bytes: b, refresh: true }); if (!r.ok) { showError(r.error); toast('Could not load that save'); return; }
  app.hist.clear(); queueHistory(b, 0, 'Imported');
};
app.renameSave = async (rec) => {
  const cur = await getSave(rec.id); if (!cur) return false;
  const input = h('input', { type: 'text', class: 'field', value: cur.name || '', maxlength: 80, autofocus: true, placeholder: stripTags(cur.label || '') || 'Save name', 'aria-label': 'Save name' });
  const ok = await modal({ title: 'Rename save', width: 380, body: [h('p', { class: 'sd' }, 'Leave empty to remove the name.'), input], buttons: [{ label: 'Cancel', value: false }, { label: 'Rename', primary: true, value: true }], cancelValue: false, onReady: () => setTimeout(() => input.select()) });
  if (!ok) return false;
  await putSave({ ...cur, name: input.value.trim() }); return true;
};
app.openSaves = async () => {
  if (!app.fs) return; let close;
  const body = h('div', { class: 'saves' });
  const fmt = (r) => [new Date(r.time).toLocaleString(), `${(r.raw / 1024).toFixed(0)} KB`, stripTags(r.label || ''), r.engine && r.engine !== app.engineVer ? `QSP ${r.engine}, converts on load` : ''].filter(Boolean).join(' · ');
  const render = async () => {
    const recs = await listSaves(app.gameId), byKey = new Map(recs.map((r) => [r.kind + r.slot, r])); body.replaceChildren();
    const head = (title, rec) => h('div', { class: 'st' }, h('b', { title: rec?.name ? title : null }, rec?.name || title), h('div', { class: 'sd' }, rec ? (rec.name ? title + ' · ' : '') + fmt(rec) : 'empty'));
    const btns = (rec) => [
      h('button', { class: 'btn', disabled: !rec, onclick: async () => { if (await loadRec(rec)) close(); } }, 'Load'),
      h('button', { class: 'btn', disabled: !rec, title: 'Rename', 'aria-label': 'Rename save', onclick: async () => { if (await app.renameSave(rec)) render(); } }, '✎'),
      h('button', { class: 'btn', disabled: !rec, title: 'Delete', 'aria-label': 'Delete save', onclick: async () => { await deleteSave(rec.id); render(); } }, '✕')];
    const row = (title, rec, slot, kind) => h('div', { class: 'saverow' }, head(title, rec),
      h('button', { class: 'btn', onclick: async () => { if (await saveTo(kind, slot)) { toast('Saved'); render(); } } }, 'Save'), ...btns(rec));
    for (let i = 1; i <= 10; i++) body.append(row('Slot ' + i, byKey.get('slot' + i), i, 'slot'));
    body.append(h('div', { class: 'phead' }, 'Quick save / autosaves'), row('Quick save', byKey.get('quick0'), 0, 'quick'));
    for (const r of recs.filter((x) => x.kind === 'auto').sort((a, b) => b.time - a.time)) body.append(h('div', { class: 'saverow' }, head('Autosave', r), ...btns(r)));
  };
  await render();
  modal({ title: 'Saved games', width: 660, body, onReady: (d) => { close = () => d(true); }, buttons: [{ label: 'Import .sav…', value: () => { app.importSave(); return true; } }, { label: 'Export current…', value: () => { app.exportSave(); return true; } }, { label: 'Convert .sav…', value: () => { app.convertSaveFiles(); return true; } }, { label: 'Close', primary: true, value: true }] });
};
/* Convert .sav files from another engine version or an older QSP player (5.7.0, 5.8.0, 5.9.x) and download the result. */
app.convertSaveFiles = async () => {
  const files = await pickFiles('.sav,.sa1,*/*', true); if (!files.length) return;
  const targets = ['5.9.5', '5.9.6'].filter(isWritable);
  const target = await modal({ title: 'Convert saves', body: h('div', {}, h('p', {}, `Convert ${files.length === 1 ? files[0].name : files.length + ' files'} for which engine?`),
    h('p', { class: 'sd' }, app.gameId ? `Using ${app.gameName || app.gameFile} to match locations and the game checksum.` : 'Open the game first for the best results: it is used to match locations and the game checksum.')),
    buttons: [{ label: 'Cancel', value: null }, ...targets.map((v) => ({ label: `QSP ${v}${v === app.engineVer ? ' (current)' : ''}`, primary: v === app.engineVer, value: v }))] });
  if (!target) return;
  const report = [];
  for (const f of files) {
    try {
      const r = convertSave(new Uint8Array(await f.arrayBuffer()), target, app.saveCtx || {});
      if (!r.changed) { report.push(`${f.name}: already readable by QSP ${target}`); continue; }
      download(new Blob([r.bytes]), f.name.replace(/(\.[^.]*)?$/, `-qsp${target}$1`));
      report.push(`${f.name}: QSP ${r.from} → ${r.to}` + r.warnings.map((w) => '\n  ' + w).join(''));
    } catch (e) { report.push(`${f.name}: ${e.message || e}`); }
  }
  log(report.join('\n'), 'ok');
  modal({ title: 'Convert saves', body: h('pre', { class: 'code' }, report.join('\n')) });
};

/* ---------- layout (dockview) ---------- */
const addP = (id, position, extra = {}) => app.api.addPanel({ id, component: id, title: PANELS[id].title, ...(position ? { position } : {}), ...extra });
const size = (id, o) => app.api.getPanel(id)?.group.api.setSize(o);
const PRESETS = {
  classic() { addP('main'); addP('stats', { referencePanel: 'main', direction: 'right' }); addP('objects', { referencePanel: 'stats', direction: 'below' }); addP('view', { referencePanel: 'objects', direction: 'within' }, { inactive: true }); addP('actions', { referencePanel: 'main', direction: 'below' }); addP('input', { referencePanel: 'actions', direction: 'below' }); size('stats', { width: 320 }); size('objects', { height: 240 }); size('actions', { height: 190 }); size('input', { height: 70 }); },
  reader() { addP('main'); addP('actions', { referencePanel: 'main', direction: 'below' }); addP('input', { referencePanel: 'actions', direction: 'below' }); addP('stats', { referencePanel: 'main', direction: 'right' }); addP('objects', { referencePanel: 'stats', direction: 'within' }, { inactive: true }); addP('view', { referencePanel: 'stats', direction: 'within' }, { inactive: true }); size('stats', { width: 280 }); size('actions', { height: 150 }); size('input', { height: 70 }); },
  sidebars() { addP('main'); addP('actions', { referencePanel: 'main', direction: 'left' }); addP('objects', { referencePanel: 'actions', direction: 'below' }); addP('stats', { referencePanel: 'main', direction: 'right' }); addP('view', { referencePanel: 'stats', direction: 'below' }, { inactive: true }); addP('input', { referencePanel: 'main', direction: 'below' }); size('actions', { width: 250 }); size('stats', { width: 300 }); size('input', { height: 70 }); size('objects', { height: 220 }); },
};
function applyPreset(name) { app.api.clear(); PRESETS[name](); kv.set('layout', app.api.toJSON()); }
function addPanelAuto(id) {
  if (app.api.getPanel(id)) return;
  if (['view', 'history', 'debug'].includes(id)) addP(id, null, { floating: { width: 380, height: 300, x: Math.max(20, innerWidth - 420), y: 90 } }); else addP(id, { direction: 'right' });
  app.api.getPanel(id)?.api.setActive();
}
const namedLayouts = () => kv.get('layouts', {});
function setLocked(v) { app.locked = v; app.api.updateOptions({ disableDnd: v, disableFloatingGroups: v }); document.documentElement.classList.toggle('locked', v); kv.set('locked', v); }
function initDock() {
  app.api = createDockview($('#dock'), { theme: isDark() ? themeDark : themeLight, defaultRenderer: 'always', disableFloatingGroups: false, floatingGroupBounds: 'boundedWithinViewport', createComponent: ({ name }) => createPanel(app, name) });
  const saved = kv.get('layout'); let ok = false;
  if (saved) { try { app.api.fromJSON(saved); ok = Object.keys(PANELS).some((id) => app.api.getPanel(id)); } catch (e) { console.warn('layout restore failed', e); } }
  if (!ok) { app.api.clear(); PRESETS.classic(); }
  let t; app.api.onDidLayoutChange(() => { clearTimeout(t); t = setTimeout(() => kv.set('layout', app.api.toJSON()), 300); });
  setLocked(!!kv.get('locked', false));
  new ResizeObserver(() => app.api.layout($('#dock').clientWidth, $('#dock').clientHeight)).observe($('#dock'));
}

/* ---------- settings / help ---------- */
function openSettings() {
  const f = {}, row = (label, el, hint) => h('label', { class: 'srow' }, h('span', { class: 'sl' }, label), el, hint ? h('span', { class: 'sh' }, hint) : null);
  const chk = (k) => (f[k] = h('input', { type: 'checkbox', checked: !!settings[k] })), num = (k, min, max) => (f[k] = h('input', { type: 'number', class: 'field sm', min, max, value: settings[k] })), col = (k) => (f[k] = h('input', { type: 'color', value: settings[k] })), txt = (k) => (f[k] = h('input', { type: 'text', class: 'field', value: settings[k] }));
  const sel = (k, opts) => (f[k] = h('select', { class: 'field' }, opts.map(([v, l]) => h('option', { value: v, selected: settings[k] === v }, l))));
  const body = h('div', { class: 'settings' },
    h('div', { class: 'phead' }, 'General'), row('Theme', sel('theme', [['system', 'Follow system'], ['dark', 'Dark'], ['light', 'Light']])),
    row('QSP engine', sel('engine', [['5.9.5', '5.9.5 (default)'], ['5.9.6', '5.9.6 (newer)']]), 'Applies when a game is loaded. Games made for a newer engine upgrade automatically.'),
    row('Volume', (f.volume = h('input', { type: 'range', min: 0, max: 100, value: settings.volume }))),
    row('Auto-play fix for <video>', chk('videoFix'), 'Adds autoplay + loop to video tags that lack them.'),
    h('div', { class: 'phead' }, 'Text appearance (overrides the game)'), row('Custom font', chk('useFont')), row('Font family', txt('fontFamily')), row('Custom size', chk('useFontSize')), row('Size (pt)', num('fontSize', 6, 48)),
    row('Custom background', chk('useBack')), row('Background', col('backColor')), row('Custom text colour', chk('useFore')), row('Text', col('foreColor')), row('Custom link colour', chk('useLink')), row('Links', col('linkColor')),
    h('div', { class: 'phead' }, 'Rollback & autosave'), row('Enable rollback', chk('historyEnabled')), row('Max rollback steps', num('historyDepth', 2, 500)), row('Rollback memory budget (MB)', num('historyBudgetMB', 8, 2048), 'States are compressed ~10–50×, so huge games stay light.'),
    row('Autosave every N snapshots (0 = off)', num('autosaveEvery', 0, 100)), row('Autosaves kept', num('autosaveKeep', 1, 50)));
  modal({ title: 'Settings', width: 560, body, buttons: [{ label: 'Reset to defaults', value: 'reset' }, { label: 'Cancel', value: false }, { label: 'Save', primary: true, value: true }] }).then((r) => {
    if (r === 'reset') { setSettings({ ...DEFAULTS }); return; }
    if (!r) return; const p = {};
    for (const [k, el] of Object.entries(f)) p[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' ? Number(el.value) : el.value;
    setSettings(p);
  });
}
function openHelp() {
  const keys = [['1–9', 'Run action 1–9'], ['/ or Enter', 'Focus the input line'], ['Ctrl+Z / Ctrl+Y', 'Rollback / redo'], ['F5 / F9', 'Quick save / quick load'], ['Ctrl+S', 'Saved games'], ['Ctrl+O', 'Open game'], ['F11', 'Fullscreen'], ['Esc', 'Close dialog']];
  modal({ title: 'QSPlayer', width: 520, body: h('div', {}, h('p', {}, `Engine: libqsp ${app.engineVer || settings.engine}. Drag panel tabs to rearrange, split, float or pop out windows; layouts are remembered. Drop a .qsp file or a game folder anywhere to play it.`),
    h('table', { class: 'keys' }, keys.map(([k, v]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, v))))) });
}

/* ---------- toolbar / menus ---------- */
const fileItem = (label, fn, hint) => ({ label, onClick: fn, hint });
/** Browser mode served by tools/serve.mjs: the local server can browse this machine and serve any game folder. */
let browseCaps = null;
const canBrowse = () => (browseCaps ||= DESKTOP ? Promise.resolve(false) : fetch('/__fs__/caps').then((r) => r.ok).catch(() => false));
const recent = () => kv.get('recent', []);
function remember(fs) {
  kv.set('browseDir', fs.dir);
  const item = { path: fs.openedPath, name: fs.openFile ? fs.openFile.replace(/\.(qsp|gam)$/i, '') : fs.label };
  kv.set('recent', [item, ...recent().filter((r) => r.path !== item.path)].slice(0, 8));
}
/** Open a game file or folder by its path on this machine, serving its folder exactly as `node tools/serve.mjs <path>` does. */
async function openServed(path) {
  if (!path) return;
  let fs; try { fs = await GameFS.openPath(path); } catch (e) { toast(String(e.message || e)); kv.set('recent', recent().filter((r) => r.path !== path)); return; }
  remember(fs);
  const e = fs.openFile && fs.entry(fs.openFile);
  await (e ? loadGame(fs, e) : openFS(fs));
}
async function openGameFiles() {
  if (await canBrowse()) return openServed(await browseForGame({ startDir: kv.get('browseDir') }));
  const f = await pickFiles('.qsp,.gam', true); if (f.length) await openFS(GameFS.fromFiles(f));
}
async function openGameFolder() {
  if (await canBrowse()) return openServed(await browseForGame({ startDir: kv.get('browseDir'), folder: true }));
  const f = await pickFiles('', true, true); if (f.length) await openFS(GameFS.fromFiles(f));
}
async function openDemo() { await openFS(await GameFS.fromLocalServer('/demo/files.json')); }
function layoutMenu(a) {
  const nl = namedLayouts();
  popup(a, [{ header: 'Presets' }, ...Object.keys(PRESETS).map((n) => ({ label: n[0].toUpperCase() + n.slice(1), onClick: () => applyPreset(n) })), { sep: true },
    { label: 'Save current layout as…', onClick: async () => { const n = (await prompt('Layout name')).trim(); if (n) { nl[n] = app.api.toJSON(); kv.set('layouts', nl); toast('Layout saved'); } } },
    ...Object.keys(nl).flatMap((n) => [{ label: 'Load: ' + n, onClick: () => { try { app.api.fromJSON(nl[n]); } catch { toast('Layout is incompatible'); } } }, { label: 'Delete: ' + n, onClick: () => { delete nl[n]; kv.set('layouts', nl); } }]),
    { sep: true }, { label: 'Lock layout', checked: app.locked, onClick: () => setLocked(!app.locked) },
    { label: 'Float active panel', onClick: () => { const p = app.api.activePanel; if (p) app.api.addFloatingGroup(p, { width: 380, height: 300 }); } },
    { label: 'Pop out active panel (new window)', onClick: () => { const p = app.api.activePanel; if (p) app.api.addPopoutGroup(p).catch(() => toast('Pop-out was blocked')); } },
    { label: 'Reset layout', onClick: () => applyPreset('classic') }]);
}
function panelsMenu(a) { popup(a, Object.entries(PANELS).map(([id, p]) => ({ label: p.title, checked: !!app.api.getPanel(id), onClick: () => { const pn = app.api.getPanel(id); if (pn) { pn.api.close(); delete app.hidden[id]; } else { addPanelAuto(id); if (app.snap) app.panels[id]?.update(app.snap); } } }))); }
function initToolbar() {
  $('#b-open').onclick = async (e) => {
    const a = e.currentTarget, browse = await canBrowse(), rec = browse ? recent() : [];
    popup(a, [fileItem(DESKTOP ? 'Open game file…' : 'Open game…', openGameFiles, 'Ctrl+O'), ...(DESKTOP ? [] : [fileItem('Open game folder…', openGameFolder)]),
      ...(rec.length ? [{ sep: true }, { header: 'Recent' }, ...rec.map((r) => ({ label: r.name, onClick: () => openServed(r.path) }))] : []),
      { sep: true }, fileItem('Play the demo game', openDemo)]);
  };
  $('#b-restart').onclick = () => app.restart(); $('#b-saves').onclick = () => app.openSaves();
  $('#b-back').onclick = () => app.rollback(-1); $('#b-fwd').onclick = () => app.rollback(1);
  $('#b-layout').onclick = (e) => layoutMenu(e.currentTarget); $('#b-panels').onclick = (e) => panelsMenu(e.currentTarget);
  $('#b-settings').onclick = openSettings; $('#b-help').onclick = openHelp;
  $('#w-file').onclick = openGameFiles; $('#w-folder').onclick = openGameFolder; $('#w-demo').onclick = openDemo;
  if (DESKTOP) { $('#w-folder').remove(); $('#w-hint').textContent = 'Images, sounds and videos next to the game are found automatically.'; }
  else canBrowse().then((b) => { if (!b) return; $('#w-file').textContent = 'Open game…'; $('#w-hint').textContent = 'The game\'s whole folder is served, so its images, CSS, sounds and videos load.';
    const rec = recent().slice(0, 4); if (rec.length) $('#w-recent').replaceChildren(h('div', { class: 'whint' }, 'Recent'), ...rec.map((r) => h('button', { class: 'btn wrec', title: r.path, onclick: () => openServed(r.path) }, r.name))); });
  app.hist.onchange = (hs) => { $('#b-back').disabled = !hs.canBack; $('#b-fwd').disabled = !hs.canForward; app.panels.history?.render(); };
  app.hist.onchange(app.hist);
}
app.onKey = (k) => {
  engine.skipWait(); app.audio.unlock(); if (modalOpen()) return;
  const inField = k.target && /^(INPUT|TEXTAREA|SELECT)$/.test(k.target.tagName), ctrl = k.ctrl || k.meta;
  if (k.key === 'F5') { app.quickSave(); } else if (k.key === 'F9') { app.quickLoad(); } else if (k.key === 'F11') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); }
  else if (ctrl && k.key.toLowerCase() === 'z' && !k.shift && !inField) app.rollback(-1);
  else if (ctrl && (k.key.toLowerCase() === 'y' || (k.key.toLowerCase() === 'z' && k.shift)) && !inField) app.rollback(1);
  else if (ctrl && k.key.toLowerCase() === 's') app.openSaves(); else if (ctrl && k.key.toLowerCase() === 'o') openGameFiles();
  else if (!inField && !ctrl && !k.alt) {
    if (/^[1-9]$/.test(k.key) && app.snap?.actions?.[Number(k.key) - 1]) app.runAction(Number(k.key) - 1);
    else if (k.key === '/' || k.key === 'Enter') app.panels.input?.focus();
  } else return; k.preventDefault?.();
};
document.addEventListener('keydown', (e) => { if (['F5', 'F9', 'F11'].includes(e.key) || (e.ctrlKey && 'zysoZYSO'.includes(e.key) && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName))) e.preventDefault(); app.onKey({ key: e.key, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, shift: e.shiftKey, target: e.target, preventDefault() {} }); });
document.addEventListener('mousedown', () => app.onUserClick(), true);
addEventListener('dragover', (e) => { e.preventDefault(); $('#welcome').classList.add('drag'); });
addEventListener('dragleave', () => $('#welcome').classList.remove('drag'));
addEventListener('drop', async (e) => { e.preventDefault(); $('#welcome').classList.remove('drag'); try { const fs = await GameFS.fromDataTransfer(e.dataTransfer); if (fs.size) await openFS(fs); } catch (err) { toast('Could not read the dropped items'); console.error(err); } });

onSettings((s, p) => { app.audio.setMaster(s.volume); app.hist.configure({ depth: s.historyDepth, budgetMB: s.historyBudgetMB }); app.applyChrome(); if ('engine' in p && app.fs) toast('Engine change applies the next time a game is loaded'); });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => settings.theme === 'system' && app.applyChrome());

/* ---------- boot ---------- */
let swReady = Promise.resolve();
async function boot() {
  // The service worker only matters for files the page holds itself; never hold up startup for it.
  if ('serviceWorker' in navigator) swReady = navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(() => navigator.serviceWorker.controller ||
    Promise.race([new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })), new Promise((r) => setTimeout(r, 1500))])).catch((e) => console.warn('service worker', e));
  serveGameFiles((sid) => fsRegistry.get(sid));
  initDock(); initToolbar(); app.audio.setMaster(settings.volume); app.hist.configure({ depth: settings.historyDepth, budgetMB: settings.historyBudgetMB }); app.applyChrome();
  const q = new URLSearchParams(location.search);
  if (q.has('local')) {
    try { const fs = await GameFS.fromLocalServer('/__local__/__list'), f = q.get('file') || fs.openFile; const e = f ? fs.entry(f) : null; await (e ? loadGame(fs, e) : openFS(fs)); } catch (e) { toast('Could not open the game folder'); console.error(e); }
  } else if (q.has('open')) await openServed(q.get('open'));
  else if (q.has('demo')) await openDemo();
  app.openFS = openFS; app.GameFS = GameFS; window.__qsp = app;
}
boot().catch((e) => { document.body.prepend(h('pre', { class: 'code', style: 'padding:12px;color:#f66' }, 'Startup failed: ' + (e.stack || e))); });
