let dbp;
const db = () => (dbp ||= new Promise((res, rej) => { const r = indexedDB.open('qsplayer', 1); r.onupgradeneeded = () => r.result.createObjectStore('saves', { keyPath: 'id' }).createIndex('game', 'game'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('saves', mode); const out = fn(t.objectStore('saves')); t.oncomplete = () => res(out?.result ?? out); t.onerror = t.onabort = () => rej(t.error); }); };
export const saveId = (game, kind, slot = 0) => `${game}\u0001${kind}\u0001${slot}`;
export const putSave = (rec) => tx('readwrite', (s) => s.put(rec));
export const getSave = (id) => tx('readonly', (s) => s.get(id));
export const deleteSave = (id) => tx('readwrite', (s) => s.delete(id));
export const listSaves = (game) => tx('readonly', (s) => s.index('game').getAll(game));
export async function pruneAutosaves(game, keep) { const a = (await listSaves(game)).filter((r) => r.kind === 'auto').sort((x, y) => y.time - x.time); for (const r of a.slice(keep)) await deleteSave(r.id); }
export const DEFAULTS = { theme: 'system', engine: '5.9.5', volume: 100, useFont: false, fontFamily: '', useFontSize: false, fontSize: 12, useBack: false, backColor: '#1e1e1e', useFore: false, foreColor: '#dddddd', useLink: false, linkColor: '#6aa9ff', videoFix: false, historyDepth: 30, historyEnabled: true, historyBudgetMB: 96, autosaveEvery: 5, autosaveKeep: 8 };
export const settings = { ...DEFAULTS, ...(() => { try { return JSON.parse(localStorage.getItem('qsp.settings') || '{}'); } catch { return {}; } })() };
const ls = new Set();
export function setSettings(p) { const ch = {}; for (const k of Object.keys(p)) if (JSON.stringify(settings[k]) !== JSON.stringify(p[k])) ch[k] = p[k]; if (!Object.keys(ch).length) return; p = ch; Object.assign(settings, p); localStorage.setItem('qsp.settings', JSON.stringify(settings)); for (const f of ls) f(settings, p); }
export const onSettings = (f) => { ls.add(f); return () => ls.delete(f); };
export const kv = { get: (k, d = null) => { try { const v = localStorage.getItem('qsp.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => localStorage.setItem('qsp.' + k, JSON.stringify(v)), del: (k) => localStorage.removeItem('qsp.' + k) };
