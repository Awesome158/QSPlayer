import fs from 'node:fs';
import assert from 'node:assert/strict';
import { QspCore } from '../src/engine/core.js';
import { compile } from '../tools/qspc.js';
for (const VER of ['5.9.5', '5.9.6']) {
  const log = [];
  const core = await QspCore.load(fs.readFileSync(new URL(`../public/engine/qsp-${VER}.wasm`, import.meta.url)), { msg: (t) => log.push('msg:' + t) });
  assert.equal(core.version, VER); assert.equal(core.api, VER);
  assert.ok(core.loadGame(compile(fs.readFileSync(new URL('./mini.txt', import.meta.url), 'utf8'))), 'load');
  assert.ok(core.restart(true));
  let s = core.snapshot();
  assert.equal(s.style.gameName, 'Mini Test'); assert.ok(s.style.useHtml);
  assert.match(s.mainDesc, /<b>Hello<\/b> from <i>QSP<\/i>/); assert.match(s.varsDesc, /Number: 5/);
  assert.deepEqual(s.actions.map((a) => a.name), ['Take sword', 'Say hi']);
  core.selectAction(1); assert.ok(core.execSelectedAction(true)); assert.ok(log.includes('msg:hi there'));
  core.selectAction(0); assert.ok(core.execSelectedAction(true));
  s = core.snapshot(); assert.deepEqual(s.objects.map((o) => o.name), ['Sword']); assert.match(s.mainDesc, /room 2/);
  const sav = core.save(false); assert.ok(sav.length > 100);
  core.selectAction(0); core.execSelectedAction(true); assert.match(core.snapshot().mainDesc, /Hello/);
  assert.ok(core.openSave(sav, true)); assert.match(core.snapshot().mainDesc, /room 2/);
  assert.equal(core.execString('nosuchstatement 1,,', true), false); assert.ok(core.lastError()?.num);
  assert.ok(core.execString("$u = 'Привет 😀 ñ'", false)); assert.equal(core.getStr('$u'), 'Привет 😀 ñ');
  console.log('engine', VER, 'OK');
}
