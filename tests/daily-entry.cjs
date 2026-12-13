// The standalone file opens the daily editor even with no network, Office or pre-existing draft.
'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.argv[3]||'msedge'});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1280,height:900}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.on('dialog',d=>d.accept());
  await p.goto(pathToFileURL(process.argv[2]).href);
  await p.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame)});
  assert.equal(await p.evaluate(()=>projectUI.kind),'户内整改日报');
  assert.equal(await p.locator('.paper').count(),1);
  assert.equal(await p.locator('#dailyFields input[data-daily]').count(),37);
  await p.fill('[data-daily="project"]','示例项目');
  await p.fill('[data-daily="total"]','8');
  await p.fill('[data-daily="closed"]','1');
  await p.waitForFunction(()=>$('sheets').textContent.includes('销项率12.5%'));
  await p.evaluate(()=>projectUI.choose('会议纪要'));
  await p.reload();
  await p.waitForFunction(()=>projectUI.kind==='户内整改日报'&&$('dailyRate').textContent==='12.5%');
  assert.equal(await p.textContent('#dailyOpen'),'7');
  const old=await p.evaluate(()=>dailyReport.plain(projectUI.get().daily).replace('12.5%','75%').replace('尚未销项7条','尚未销项3条'));
  await p.click('#parseDraft');await p.fill('#pasteText',old);await p.click('#fillText');
  await p.waitForFunction(()=>$('dailyReview').textContent.includes('75%'));
  assert.match(await p.textContent('#dailyReview'),/原稿未销项条数为 3/);
  assert.match(await p.textContent('#sheets'),/尚未销项7条/);
  assert.equal(await p.evaluate(()=>projectUI.get().daily.sourceOpen),'3');
  assert.match(await p.textContent('#sheets'),/销项率12\.5%/);
  assert.doesNotMatch(await p.textContent('#sheets'),/75%/);
  assert.deepEqual(errors,[]);
  console.log('Offline daily entry, recovered data and stale source percentage OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
