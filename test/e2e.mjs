import { spawn } from 'node:child_process'; import { connect } from './cdp.mjs'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const PORT = 9400 + Math.floor(Math.random() * 400), out = process.env.OUT || '/tmp/shots-e2e'; fs.mkdirSync(out, { recursive: true });
const target = process.argv[2] || 'public/demo';
const p = spawn('xvfb-run', ['-a', '-s', '-screen 0 1360x900x24', process.env.EXE || 'node_modules/electron/dist/electron', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + PORT, '--user-data-dir=/tmp/qsp-e2e-' + Date.now(), ...(process.env.EXE ? [] : ['.']), target], { stdio: 'ignore', detached: true });
const c = await connect(PORT); const T = (n, ok) => console.log(ok ? ' PASS' : ' FAIL', n); let failed = 0;
const check = (n, ok) => { T(n, !!ok); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await c.waitFor('window.__qsp && __qsp.snap && __qsp.snap.mainDesc && __qsp.hist.count > 0');
  check('cross-origin isolated (SharedArrayBuffer engine worker)', await c.ev('crossOriginIsolated'));
  await sleep(1800);
  const pr = await c.ev('__qsp.panels.main.view.probeNow()');
  check('image loads in sandboxed view', pr?.img?.w > 0);
  check('video decodes and plays', pr?.video?.rs >= 2 && pr?.video?.t > 0 && pr.video.w === 320);
  check('canvas + inline script run', pr?.canvas && pr.canvas[2] > 200);
  check('external CSS applied', pr?.logoRadius === '12px');
  check('HTML5 <details>', pr?.details);
  await c.shot(out + '/01-classic.png');
  // actions, inventory, image panel
  await c.ev('__qsp.runAction(0)'); await c.waitFor('__qsp.snap.objects && __qsp.snap.objects.length === 1');
  check('action adds inventory object with icon', await c.ev("__qsp.snap.objects[0].name === 'Key' && __qsp.snap.objects[0].image === 'img/key.png'"));
  check('VIEW shows image in media panel', await c.ev("!!document.querySelector('.panel-view img')"));
  await c.waitFor('__qsp.hist.count >= 2');
  await c.shot(out + '/02-inventory.png');
  await c.ev('__qsp.rollback(-1)'); await c.waitFor('__qsp.snap.objects.length === 0');
  check('rollback restores previous state', true);
  await c.ev('__qsp.rollback(1)'); await c.waitFor('__qsp.snap.objects.length === 1'); check('redo works', true);
  // blocking dialogs: INPUT + MSG, MENU
  await c.ev('__qsp.runAction(2)'); await c.waitFor("!!document.querySelector('.modal input')");
  await c.ev("(()=>{const i=document.querySelector('.modal input');i.value='Zed';[...document.querySelectorAll('.modal-btns .btn')].find(b=>b.textContent==='OK').click()})()");
  await c.waitFor("document.querySelector('.modal')?.textContent.includes('Hello, Zed!')"); await c.ev("document.querySelector('.modal-btns .btn').click()");
  await c.waitFor("!document.querySelector('.modal')"); check('INPUT and MSG block the engine and resume', true);
  await c.ev('__qsp.runAction(3)'); await c.waitFor("document.querySelectorAll('.menuitem').length === 2");
  await c.shot(out + '/02b-menu.png'); await c.ev("document.querySelectorAll('.menuitem')[1].click()");
  await c.waitFor("__qsp.snap.mainDesc.includes('picked item 2')"); check('MENU returns the clicked item', true);
  await c.ev('__qsp.runAction(0)'); await c.waitFor("__qsp.snap.mainDesc.includes('QSPlayer demo')");
  // 2 MB of main text must not slow later actions
  await c.ev(`__qsp.execCode("*clr\\nloop local i = 0 while i < 12000 step i += 1:\\n  *pl 'Line ' + str(i) + ' lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore'\\nend")`);
  await c.waitFor('__qsp.snap.mainDesc.length > 1000000', 30000);
  const mt = await c.ev(`(async()=>{const t=performance.now();__qsp.execCode("*pl 'one more line'");await new Promise(r=>{const i=setInterval(()=>{if(__qsp.snap.mainDesc.includes('one more line')){clearInterval(i);r()}},3)});return [performance.now()-t,__qsp.snap.mainDesc.length]})()`);
  console.log(`   append to ${(mt[1] / 1048576).toFixed(1)}M-char main text: ${mt[0].toFixed(0)} ms`); check('append to huge main text < 250 ms', mt[0] < 250);
  await c.ev('__qsp.restart && 0'); await c.ev("__qsp.engine.call('restart')"); await c.waitFor("__qsp.snap.mainDesc.includes('QSPlayer demo')");
  // big state performance
  await c.ev('__qsp.runAction(4)'); await c.waitFor("__qsp.snap.mainDesc.includes('Allocated')", 30000);
  await c.waitFor('__qsp.hist.count >= 1');
  const big = await c.ev('(async()=>{const e=__qsp.hist.entries[__qsp.hist.cursor];return {raw:e.raw,zip:e.data.length}})()');
  console.log(`   stress state: ${(big.raw / 1048576).toFixed(1)} MB raw -> ${(big.zip / 1024).toFixed(0)} KB stored`);
  check('big state compresses >20x', big.zip * 20 < big.raw);
  const lat = await c.ev(`(async()=>{const t=performance.now();__qsp.runAction(0);await new Promise(r=>{const i=setInterval(()=>{if(__qsp.snap.mainDesc.includes('QSPlayer demo')){clearInterval(i);r()}},5)});return performance.now()-t})()`);
  console.log(`   action latency with 5.7 MB state: ${lat.toFixed(0)} ms`); check('action latency < 250 ms with multi-MB state', lat < 250);
  await c.waitFor('__qsp.hist.count >= 2'); const rb = await c.ev('(async()=>{const t=performance.now();await __qsp.rollback(-1);return performance.now()-t})()');
  console.log(`   rollback of big state: ${rb.toFixed(0)} ms`); check('rollback of big state < 600 ms', rb < 600);
  const qs = await c.ev('(async()=>{let t=performance.now();await __qsp.quickSave();const a=performance.now()-t;t=performance.now();await __qsp.quickLoad();return [a,performance.now()-t]})()');
  console.log(`   quick save ${qs[0].toFixed(0)} ms, quick load ${qs[1].toFixed(0)} ms`); check('quick save/load < 800 ms each', qs[0] < 800 && qs[1] < 800);
  // layout rearrangement + persistence
  await c.ev(`(()=>{const a=__qsp.api;const p=a.getPanel('actions');a.addFloatingGroup(p,{width:360,height:260,x:420,y:200});})()`);
  await sleep(700); await c.shot(out + '/03-floating.png');
  check('panel can float', await c.ev(`__qsp.api.getPanel('actions').group.api.location.type === 'floating'`));
  await sleep(500);
  await c.ev("location.reload()"); await c.waitFor('window.__qsp && __qsp.snap && __qsp.snap.mainDesc');
  check('layout persists across restart', await c.ev(`__qsp.api.getPanel('actions').group.api.location.type === 'floating'`));
  await c.ev("document.querySelector('#b-layout').click()"); await sleep(200);
  await c.ev("[...document.querySelectorAll('.pitem')].find(b=>b.textContent.includes('Sidebars')).click()"); await sleep(800);
  await c.shot(out + '/04-sidebars.png');
  check('layout preset applies', await c.ev(`__qsp.api.getPanel('actions').group.api.location.type === 'grid'`));
  await c.ev(`(()=>{const a=__qsp.api;a.getPanel('actions').api.moveTo?.({group:a.getPanel('stats').group,position:'center'})})()`);
  await c.ev("document.querySelector('#b-settings').click()"); await sleep(300);
  await c.ev("(()=>{const s=document.querySelector('.modal select');s.value='dark';s.dispatchEvent(new Event('change'));[...document.querySelectorAll('.modal-btns .btn')].find(b=>b.textContent==='Save').click()})()"); await sleep(800);
  await c.shot(out + '/05-dark.png');
  check('dark theme applies', await c.ev("document.documentElement.dataset.theme === 'dark'"));
} catch (e) { failed++; console.error('E2E ERROR:', e.message); await c.shot(out + '/fail.png'); console.error(c.logs.slice(-12).join('\n')); }
const errs = c.logs.filter((l) => /^(error|EXC)/i.test(l)); if (errs.length) { console.log(' console errors:\n  ' + errs.slice(0, 8).join('\n  ')); }
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
c.close(); try { process.kill(-p.pid, 'SIGKILL'); } catch {} setTimeout(() => process.exit(failed ? 1 : 0), 300);
