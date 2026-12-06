import fs from 'node:fs'; import assert from 'node:assert/strict';
import { QspCore } from '../src/engine/core.js';
for (const V of ['5.9.5', '5.9.6']) {
  const log = [], c = await QspCore.load(fs.readFileSync(`public/engine/qsp-${V}.wasm`), { msg: (t) => log.push(t), inputBox: () => 'Zed', showMenu: (i) => 1, play: (f) => log.push('play:' + f), showImage: (f) => log.push('img:' + f) });
  assert.ok(c.loadGame(fs.readFileSync('public/demo/game.qsp'))); assert.ok(c.restart(true), JSON.stringify(c.lastError()));
  let s = c.snapshot(); assert.equal(s.style.gameName, 'QSPlayer Demo'); assert.match(s.mainDesc, /<video/); assert.equal(s.actions.length, 5);
  const run = (i) => { c.selectAction(i); assert.ok(c.execSelectedAction(true), JSON.stringify(c.lastError())); };
  run(0); s = c.snapshot(); assert.equal(s.objects[0].name, 'Key'); assert.equal(s.objects[0].image, 'img/key.png'); assert.ok(log.includes('img:img/logo.png'));
  run(1); assert.ok(log.includes('play:sfx/tone.wav')); run(2); assert.ok(log.includes('Hello, Zed!'));
  run(3); assert.match(c.snapshot().mainDesc, /picked item 2/);
  c.execString("gt 'stress'"); assert.equal(c.varCount('$big'), 50000);
  const t = performance.now(), b = c.save(false); console.log(V, 'stress save', (b.length / 1048576).toFixed(1), 'MB in', (performance.now() - t).toFixed(0), 'ms');
  console.log(V, 'demo OK');
}
