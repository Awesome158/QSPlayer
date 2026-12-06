export class History {
  constructor() { this.entries = []; this.cursor = -1; this.bytes = 0; this.maxDepth = 30; this.maxBytes = 96 * 1048576; this.onchange = null; }
  configure({ depth, budgetMB }) { this.maxDepth = Math.max(2, depth | 0); this.maxBytes = Math.max(8, budgetMB | 0) * 1048576; this.#trim(); this.onchange?.(this); }
  clear() { this.entries = []; this.cursor = -1; this.bytes = 0; this.onchange?.(this); }
  get count() { return this.entries.length; }
  get canBack() { return this.cursor > 0; }
  get canForward() { return this.cursor >= 0 && this.cursor < this.entries.length - 1; }
  push(e) { for (const x of this.entries.splice(this.cursor + 1)) this.bytes -= x.data.length; this.entries.push(e); this.bytes += e.data.length; this.cursor = this.entries.length - 1; this.#trim(); this.onchange?.(this); }
  step(d) { const c = this.cursor + d; if (c < 0 || c >= this.entries.length) return null; this.cursor = c; this.onchange?.(this); return this.entries[c]; }
  goTo(i) { if (i < 0 || i >= this.entries.length) return null; this.cursor = i; this.onchange?.(this); return this.entries[i]; }
  #trim() { while (this.entries.length > 1 && (this.entries.length > this.maxDepth || this.bytes > this.maxBytes)) { this.bytes -= this.entries.shift().data.length; this.cursor = Math.max(0, this.cursor - 1); } }
}
