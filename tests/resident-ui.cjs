'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const n=require('../src/resident.js');
(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'letter-notice-'));
 const browser=await chromium.launch({channel:process.argv[3]||'msedge',headless:true});
 try{
  const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:900}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));let decline=false,lastPrompt='';
  p.on('dialog',d=>{lastPrompt=d.message();return decline?d.dismiss():d.accept()});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.setDefaultTimeout(9800);
  await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.recorded=s}}}));
  await p.goto(pathToFileURL(process.argv[2]).href+'#editor');
  await p.evaluate(async()=>{await songReady;await document.fonts.ready;const inp=document.createElement('input');inp.id='qa';inp.hidden=true;inp.type='file';document.body.append(inp)});
  const ready=()=>p.evaluate(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)});
  const field=k=>p.locator('[data-sheet="'+k+'"]');
  const sheet=()=>p.evaluate(()=>projectUI.get().sheet);
  const issuer=n.centers[0].center;
  await p.click('#residentButton');
  for(const [index,kind] of n.kinds.entries()){
   await p.selectOption('#residentKind',kind);await ready();
   assert.equal(await p.evaluate(()=>projectUI.kind),kind);
   if(kind===n.lift){
    await field('workDate').fill('2020-11-20');await field('reserve').selectOption('one');
    await p.selectOption('#centerChoice',issuer);assert.equal((await sheet()).reserve,'pending');
    await field('place').fill('示例项目一栋');await field('reserve').selectOption('custom');
    await field('access').fill('请按现场指引通行。');
   }else if(kind===n.pest){
    await field('workDate').fill('2020-10-01');await field('phase').selectOption('done');await field('bait').selectOption('yes');
    await p.selectOption('#centerChoice',issuer);assert.equal((await sheet()).phase,'planned');assert.equal((await sheet()).bait,'pending');
    await field('phase').selectOption('done');await field('bait').selectOption('yes');
   }else if(kind===n.pause){
    await field('firstDay').fill('2020-10-01');await field('lastDay').fill('2020-10-07');
    await field('issuer').fill('紫樾府客户服务中心');
    await field('phone').fill('000');await field('staffed').selectOption('yes');await ready();
    const original=await sheet();
    decline=true;await p.selectOption('#centerChoice',n.centers[1].center);decline=false;
    assert.match(lastPrompt,/清空.*热线.*值守.*未确认/);
    assert.deepEqual(await sheet(),original);
    await p.selectOption('#centerChoice',n.centers[1].center);
    assert.equal((await sheet()).phone,'');assert.equal((await sheet()).staffed,'pending');
   }else if(kind===n.decor){
    await field('room').fill('示例房');await p.uncheck('[data-remind="2"]');
    await p.setInputFiles('#wfPicker',path.resolve('src/assets/contract-job.jpg'));
    await p.waitForFunction(()=>projectUI.get().sheet.photos.length===1);
   }else if(kind===n.water){
    await p.selectOption('#centerChoice',issuer);assert((await sheet()).salutation.includes('紫境雅苑'));
    await p.click('#wfAddItem');await field('item4').fill('自定义事项');
    await p.click('[data-item=item4] [data-move=up]');
    await p.click('[data-item=item1] [data-move=remove]');await ready();
    assert.equal((await sheet()).itemOrder,'item2,item4,item3');
    assert.match(await p.innerText('#sheets'),/2\. 自定义事项/);
   }else{
    await field('phone').fill('000');await p.selectOption('#centerChoice',issuer);
    assert.equal((await sheet()).phone,'');
    if(n.defs.get(kind).when){await field('schedule').fill('示例时段');await field('site').fill('示例区域')}
    await p.click('#wfAddItem');await p.locator('#noticeItems textarea').last().fill('示例末项');
   }
   await field('issued').fill('2020-10-02');await ready();
   const d=await sheet();await p.click('#wfCopy');await ready();
   assert.equal(await p.evaluate(()=>window.recorded),n.message(kind,d));
   const save=p.waitForEvent('download');await p.click('#export');
   const dest=path.join(dir,index+'.docx');await (await save).saveAs(dest);
   await p.setInputFiles('#qa',dest);
   const round=await p.evaluate(async()=>{
    const raw=await wordSource.open($('qa').files[0]);
    const saved=await wordLetter.convert(raw),current=projectUI.get();
    const visible=d=>projectDocs.prepare(d).m.items.map(i=>i.text);
    return [saved.kind,visible(saved),visible(current),saved.sheet.photos?.map(ph=>ph.url),current.sheet.photos?.map(ph=>ph.url)];
   });
   assert.equal(round[0],kind);assert.deepEqual(round[1],round[2]);assert.deepEqual(round[3],round[4]);
   await p.click('#wfToday');assert.equal((await sheet()).issued,await p.evaluate(()=>today()));
   await p.click('#wfFresh');const fresh=await sheet();assert.equal(fresh.issuer,d.issuer);
   if(fresh.photos)assert(!fresh.photos.length);
  }
  assert.deepEqual(errors,[]);console.log('All notice types copied to isolated clipboard and re-imported from Word. Photos and reset guards passed');
 }finally{await browser.close();await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
