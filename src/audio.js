import { normPath } from './util/text.js';
export class AudioManager {
  constructor(getFS) { this.getFS = getFS; this.playing = new Map(); this.master = 1; }
  setMaster(pct) { this.master = Math.max(0, Math.min(1, pct / 100)); for (const s of this.playing.values()) this.#apply(s); }
  #apply(s) { s.el.volume = Math.max(0, Math.min(1, (s.vol / 100) * this.master * this.master)); }
  play(file, vol = 100) {
    const fs = this.getFS(); if (!fs || !file) return;
    const key = normPath(file), cur = this.playing.get(key);
    if (cur && !cur.el.ended) { cur.vol = vol; this.#apply(cur); return; }
    if (!fs.has(file) && !fs.registered) return;
    const el = new Audio(), s = { el, vol, loading: true };
    el.addEventListener('playing', () => { s.loading = false; });
    el.addEventListener('ended', () => this.playing.delete(key));
    el.addEventListener('error', () => this.playing.delete(key));
    this.playing.set(key, s); this.#apply(s);
    // Play the local file directly when we have it; fall back to the served URL.
    Promise.resolve(fs.blobUrl ? fs.blobUrl(file) : null).catch(() => null).then((u) => {
      if (this.playing.get(key) !== s) return;
      el.src = u || fs.url(file); el.play().catch(() => { s.blocked = true; });
    });
  }
  isPlaying(file) { const s = this.playing.get(normPath(file)); return !!s && (s.loading || (!s.el.paused && !s.el.ended)); }
  close(file) {
    const kill = (s) => { s.el.pause(); s.el.removeAttribute('src'); s.el.load(); };
    if (!file) { for (const s of this.playing.values()) kill(s); this.playing.clear(); return; }
    const k = normPath(file), s = this.playing.get(k); if (s) { kill(s); this.playing.delete(k); }
  }
  unlock() { for (const s of this.playing.values()) if (s.blocked) { s.blocked = false; s.el.play().catch(() => { s.blocked = true; }); } }
}
