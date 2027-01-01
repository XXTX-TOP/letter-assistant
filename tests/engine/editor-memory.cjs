'use strict';
// Dedicated offline Chrome processes, with the actual bundled fonts. Only
// consult Linux rollups for processes identified by this test's own CDP.
require('../hosted-only.cjs');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{resolve}=require('node:path');
const {readFileSync}=require('node:fs');
async function sample(version,round){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1380,height:900}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Unexpected HTTP request')});
  page.on('dialog',d=>d.dismiss());
  const profile=await browser.newBrowserCDPSession();
  const cdp=await page.context().newCDPSession(page);
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))));
  async function point(){
   await frame();
   await cdp.send('HeapProfiler.collectGarbage');
   const {usedSize,backingStorageSize}=await cdp.send('Runtime.getHeapUsage');
   const {processInfo}=await profile.send('SystemInfo.getProcessInfo');
   let pss=0,renderers=0,read=0;
   for(const {type,id} of processInfo){
    if(!Number.isSafeInteger(id)||id<=0)continue;
    try{
     const stat=readFileSync('/proc/'+id+'/smaps_rollup','utf8');
     const kb=Number(stat.match(/^Pss:\s+(\d+)/m)?.[1]);
     if(Number.isFinite(kb)){pss+=kb;read++;if(type==='renderer')renderers+=kb}
    }catch{}
   }
   const complete=read===processInfo.length;
   return {heap:usedSize,backing:backingStorageSize,pss:complete?pss:null,renderers:complete?renderers:null,read,count:processInfo.length};
  }
  await page.goto(pathToFileURL(resolve(version,'dist/LetterAssistant.html')).href+'#editor');
  await page.waitForSelector('.paper');
  await page.evaluate(async()=>{await songReady;await document.fonts.ready});
  const cold=await point();
  const field=page.locator('#body');
  await field.fill('烦请贵单位协助核实');
  const choices=await page.evaluate(async()=>{
   const resolve=()=>[letterCompletionPolicy.resolve('工作联系函','烦请贵单位协助核实')?.suffix,
     letterGeneralOfficeLexicon.resolve('消防联动控制')?.suffix];
   const a=resolve();
   if(typeof letterDocumentCore!=='undefined')await letterDocumentCore.prepare();
   for(let k=0;k<2;k++)await new Promise(r=>requestIdleCallback(()=>r(true)));
   if(JSON.stringify(a)!==JSON.stringify(resolve()))throw Error('warm suggestion changed');
   return a;
  });
  assert.deepEqual(choices,['相关情况。','盘']);
  const warm=await point();
  const body=Array.from({length:2770},(_,i)=>String(i+1).padStart(4,'0')+'项请核实现场情况。').join('\n');
  await page.evaluate(text=>{
   $('subject').value='关于开展现场复核的函（性能测试）';
   $('body').value=text; render('body');
  },body);
  const hundred=await point();
  const pages=await page.locator('#sheets .paper').count();
  assert.equal(pages,100);
  assert.equal(await field.inputValue(),body);
  await page.evaluate(()=>{
   const el=$('body');
   for(let k=0;k<32;k++){
    el.value=el.value.slice(0,-2)+(k%2?'况':'形')+'。';
    render('body');
   }
  });
  assert.equal(await field.inputValue(),body);
  assert.equal(await page.locator('#sheets .paper').count(),100);
  const edited=await point();
  await page.evaluate(()=>{$('body').value='已核对。';render('body')});
  assert.equal(await page.locator('#sheets .paper').count(),1);
  const small=await point();
  assert.deepEqual(errors,[]);
  console.log('TREE '+JSON.stringify({version,round,cold,warm,hundred,edited,small}));
 }finally{await browser.close()}
}
(async()=>{
 for(let round=1;round<=5;round++){
  for(const dir of round%2?['baseline','joint']:['joint','baseline'])await sample(dir,round);
 }
})().catch(error=>{console.error(error);process.exitCode=1});
