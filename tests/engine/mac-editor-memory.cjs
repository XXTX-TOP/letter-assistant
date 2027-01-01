'use strict';
// The Mac HTML layer only, no WebKit host, private fonts or model. Only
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
  await page.addInitScript(version=>{
   // Simulate an engine lacking support for this particular module. Keep
   // the other modules and the two builds byte-for-byte unchanged.
   const compile=WebAssembly.compile.bind(WebAssembly);
   globalThis.engineCounts={prepared:0,disabled:0};
   WebAssembly.compile=async bytes=>{
    if(bytes.byteLength===25671){
     if(version==='portable'){
      engineCounts.disabled++;
      throw Error('simulated unsupported module');
     }
     const compiled=await compile(bytes);
     ++engineCounts.prepared;
     return compiled;
    }
    return compile(bytes);
   };
  },version);
  const dir=version==='baseline'?'baseline':'joint';
  await page.goto(pathToFileURL(resolve(dir,'dist/macos/LetterAssistant.html')).href+'#editor');
  await page.waitForSelector('#body',{state:'attached',timeout:8000});
  const cold=await point();
  const take=()=>page.evaluate(async()=>{
   const field=document.getElementById('body');
   const bridge=globalThis.letterFormFields;
   if(bridge)throw Error('unexpected native host');
   const lines=['园区将分区消杀。\n请提前告知','档案中有消防水泵运行记录。\n请先调取消防水泵',
    '本次议题是排班。\n请申请换','现场电梯出现异响。\n请提供','请核对资料','请协助核实相关情况，'];
   const result=[];
   globalThis.letterFormFields={owns:el=>el===field};
   try{
    for(const line of lines){
     field.value=line;
     field.setSelectionRange(line.length,line.length);
     const hint=letterCompletion.nativeContinuation(field,line.length,32);
     if(field.value!==line)throw Error('candidate changed text');
     result.push(hint);
    }
    result.push(letterCompletionPolicy.resolve('工作联系函','烦请贵单位协助核实')?.suffix,
     letterGeneralOfficeLexicon.resolve('消防联动控制')?.suffix);
    return result;
   }finally{delete globalThis.letterFormFields}
  });
  const first=await take();
  assert.ok(first.slice(0,6).some(item=>item?.suffix||item?.alternatives?.length));
  assert.deepEqual(first.slice(-2),['相关情况。','盘']);
  const counts=await page.evaluate(async()=>{
   if(typeof letterDocumentCore!=='undefined')await letterDocumentCore.prepare();
   for(let k=0;k<3;k++)await new Promise(r=>requestIdleCallback(()=>r(true)));
   return engineCounts;
  });
  assert.deepEqual(counts,{prepared:+(version==='joint'),disabled:+(version==='portable')});
  const warm=await point();
  for(let k=0;k<4;k++)assert.deepEqual(await take(),first);
  const used=await point();
  assert.deepEqual(errors,[]);
  console.log('MACEDITOR '+JSON.stringify({version,round,cold,warm,used,counts}));
  return first;
 }finally{await browser.close()}
}
(async()=>{
 const orders=[['baseline','portable','joint'],['joint','portable','baseline'],['portable','joint','baseline'],
  ['baseline','joint','portable'],['joint','baseline','portable'],['portable','baseline','joint']];
 let ref;
 for(const [i,order] of orders.entries())for(const name of order){
  const result=await sample(name,i+1);
  ref??=result;assert.deepEqual(ref,result);
 }
 console.log('PASS six balanced triples including unsupported module, same Mac JS suggestions');
})().catch(error=>{console.error(error);process.exitCode=1});
