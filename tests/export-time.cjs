'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict'),fs=require('node:fs');
// Keep fault injection out of the measured pages. Use the packaged worker
// and two tiny synthetic faces, with the second reply deliberately delayed.
async function recovery(browser){
 const page=await browser.newPage({offline:true});
 try{
  await page.goto(pathToFileURL(process.argv[2]).href);
  await page.waitForSelector('.paper');
  await page.evaluate(async()=>{
   await songReady;
   const m=model();m.embed=true;
   const expect=(value,label)=>{if(!value)throw Error(label)};
   let worker,fail,late;
   window.Worker=class extends Worker{constructor(...args){super(...args);if(args[1]?.name==='Office DOCX')worker=this}};
   const deadline=new Promise((_,reject)=>setTimeout(()=>reject(Error('export did not settle')),10000));
   const run=async input=>{
    try{return await Promise.race([docx(input),deadline])}catch(e){return e}
   };
   window.fontResource=i=>new Promise((resolve,reject)=>{
    if(!i)fail=reject;
    else{late=resolve;fail(Error('synthetic read failure'))}
   });
   const failed=await run(m);
   expect(failed.name==='WordExportError'&&failed.message?.includes('无法读取选定字体')&&!exportThread.running&&late,'failed font must discard worker');
   const first=worker,stale=new Uint8Array(128);
   window.fontResource=i=>new Uint8Array(128).fill(i+1);
   const retry=run(m);
   late(stale);
   expect((await retry).size&&worker!==first&&stale.byteLength===128,'retry must ignore stale font');
   for(const event of [new MessageEvent('messageerror'),new ErrorEvent('error',{cancelable:true})]){
    const pending=run(m);
    worker.dispatchEvent(event);
    const result=await pending;
    expect(result.name==='WordExportError'&&!exportThread.running,
     'worker '+event.type+' returned '+(result.name||'file')+', active='+exportThread.running);
   }
   const timer=window.setTimeout;
   let expire;
   window.setTimeout=(fn,ms,...args)=>{
    if(ms===120000)expire=fn;
    return timer(fn,ms,...args);
   };
   const stalled=run({...m,subsetFonts:true});
   window.setTimeout=timer;
   expire();
   const timeout=await stalled;
   expect(timeout.name==='WordExportError'&&timeout.message.includes('超时')&&!exportThread.running,'worker timeout');
   expect((await run(m)).size&&exportThread.running&&$('wordBuilding').hidden,'restart after timeout');
   exportThread.stop();
  });
  console.log('Word worker recovered from a late font, a message error and a simulated timeout.');
 }finally{await page.close()}
}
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
   await page.goto(pathToFileURL(process.argv[2]).href);await page.waitForSelector('.paper');
   const row=await page.evaluate(async mode=>{
    await songReady;await document.fonts.ready;
    $('subject').value='示例函件';$('body').value='测试项目工作事项。\n'.repeat(250);
    const m=model();m.embed=true;
    const frame=()=>new Promise(requestAnimationFrame);
    await frame();let last=performance.now(),max=0,turns=0;
    const timer=setInterval(()=>{const n=performance.now();max=Math.max(max,n-last);turns++;last=n},8);
    const art=[],original=Worker.prototype.postMessage;
    if(mode==='worker')Worker.prototype.postMessage=function(task,...args){
     if(task.model)art.push(Object.keys(task.art).join(','));
     return original.call(this,task,...args);
    };
    const start=performance.now();
    const b=mode==='worker'?await docx(m):await writeLetter(m,null);
    const elapsed=performance.now()-start;
    clearInterval(timer);max=Math.max(max,performance.now()-last);
    if(!(b.size>1e6)||mode==='worker'&&!exportThread.running)throw Error('missing worker or output');
    if(mode==='worker'){
     const pending=docx(m);exportThread.cancel();
     let cancelled=false;try{await pending}catch(e){cancelled=e.name==='AbortError'}
     if(!cancelled||exportThread.running)throw Error('worker did not stop');
     m.embed=false;const saved=await docx(m);if(!saved.size)throw Error('restart');
     if(art.join('|')!=='logo,color||logo,color')throw Error('unexpected worker artwork '+art.join('|'));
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
  await recovery(browser);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
