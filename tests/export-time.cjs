'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const cdp=await browser.newBrowserCDPSession();
  const {gpu}=await cdp.send('SystemInfo.getInfo');
  const gpuLabel=gpu.auxAttributes.glRenderer||gpu.devices[0].deviceString||'not reported';
  const raster=gpu.featureStatus?.rasterization||'unknown';
  console.log('Hosted renderer',gpuLabel,'rasterization',raster);
  const agent=/swiftshader|llvmpipe|software/i.test(gpuLabel)||raster.includes('software')?'software renderer':'hosted GPU status only';
  const results=[];
  for(const mode of ['ui','worker','worker','ui','ui','worker']){
   const page=await browser.newPage({offline:true});
   await page.goto(pathToFileURL(process.argv[2]).href+'#editor');await page.waitForSelector('.paper');
   const row=await page.evaluate(async mode=>{
    await songReady;await document.fonts.ready;
    $('subject').value='示例函件';$('body').value='测试项目工作事项。\n'.repeat(250);
    const m=model();m.embed=true;
    const frame=()=>new Promise(requestAnimationFrame);
    await frame();let last=performance.now(),max=0,turns=0;
    const timer=setInterval(()=>{const n=performance.now();max=Math.max(max,n-last);turns++;last=n},8);
    const art=[],original=Worker.prototype.postMessage;
    let onTask;
    if(mode==='worker')Worker.prototype.postMessage=function(task,...args){
     if(task.model){art.push(Object.keys(task.art).join(','));onTask?.()}
     return original.call(this,task,...args);
    };
    const start=performance.now();
    const b=mode==='worker'?await docx(m):await writeLetter(m,null);
    const elapsed=performance.now()-start;
    clearInterval(timer);max=Math.max(max,performance.now()-last);
    if(!(b.size>1e6)||mode==='worker'&&!exportThread.running)throw Error('missing worker or output');
    if(mode==='worker'){
     // Font preflight is asynchronous. Wait until the warm worker actually
     // receives the model before testing its cancellation and artwork reuse.
     const started=new Promise(resolve=>{onTask=resolve});
     const pending=docx(m);
     await Promise.race([started,pending.then(()=>{throw Error('export completed before dispatch')})]);
     onTask=null;exportThread.cancel();
     let cancelled=false;try{await pending}catch(e){cancelled=e.name==='AbortError'}
     if(!cancelled||exportThread.running)throw Error('worker did not stop');
     m.embed=false;const saved=await docx(m);if(!saved.size)throw Error('restart');
     if(art.join('|')!=='logo,color||logo,color')throw Error('unexpected worker artwork '+art.join('|'));
     // Separately verify synchronous cancellation during font preflight.
     const before=art.length,preflight=docx(m);exportThread.cancel();
     let preflightCancelled=false;try{await preflight}catch(e){preflightCancelled=e.name==='AbortError'}
     if(!preflightCancelled||art.length!==before||exportThread.running)throw Error('preflight cancellation sent work');
     Worker.prototype.postMessage=original;
    }
    return {mode,elapsed,max,turns,size:b.size};
   },mode);
   console.log(mode,'export',Math.round(row.elapsed),'ms longest timer gap',Math.round(row.max),'ms');
   results.push(row);await page.close();
  }
  const med=(m,k)=>Math.round(results.filter(r=>r.mode===m).map(r=>r[k]).sort((a,b)=>a-b)[1]);
  const summary=['## Word export responsiveness · '+agent,'Renderer '+gpuLabel+', rasterization '+raster,'','| Path | First export ms | Longest 8 ms timer gap ms |','|---|---:|---:|',
   ...['ui','worker'].map(m=>'| '+m+' | '+med(m,'elapsed')+' | '+med(m,'max')+' |')].join('\n');
  console.log(summary);fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary+'\n');
  assert.equal(results.length,6);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
