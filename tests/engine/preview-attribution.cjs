'use strict';
// Temporary hosted attribution. Do not alter the production test or its thresholds.
require('../hosted-only.cjs');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {readFileSync,existsSync}=require('node:fs');
const {pathToFileURL}=require('node:url'),{resolve}=require('node:path');
const fixture=require('../page-edit.cjs').toString();
function replace(s,key,val){assert.equal(s.split(key).length,2,key);return s.replace(key,()=>val)}
function instrument(trace,spaced){
 let s=replace(fixture,'const original=render;',String.raw`
 const ticks=[];let curr;
 function mark(name){
  if(!curr)return;
  curr[name]=performance.now()-curr.t;
  if(TRACE)performance.mark('led.'+curr.i+'.'+name);
 }
 function stamp(f,name){
  return function(...args){
   if(!curr)return f.apply(this,args);
   if(TRACE)performance.mark('led.'+curr.i+'.'+name+'S');
   const t=performance.now();
   try{return f.apply(this,args)}
   finally{
    curr[name]=(curr[name]||0)+performance.now()-t;
    if(TRACE)performance.mark('led.'+curr.i+'.'+name+'E');
   }
  }
 }
 if(TRACE){
  letterHeight=stamp(letterHeight,'measure');
  if(typeof patchParagraphText==="function")patchParagraphText=stamp(patchParagraphText,'patch');
  getDraft=stamp(getDraft,'draft');
  resumePoint=stamp(resumePoint,'prefix');
  countPages=stamp(countPages,'pages');
  needsCaretFollow=stamp(needsCaretFollow,'view');
 }
 const original=render;`.replaceAll('TRACE',String(trace)));
 s=replace(s,'const t=performance.now();original(...args);','mark("renderStart");const t=performance.now();original(...args);mark("renderEnd");');
 s=replace(s,'const now=performance.now(),c=',(spaced?'await frame();await frame();':'')+'const now=performance.now();curr={i,t:now};ticks.push(curr);mark("start");const c=');
 s=replace(s,"input.dispatchEvent(new Event('input',{bubbles:true}));","mark('set');input.dispatchEvent(new Event('input',{bubbles:true}));mark('input');");
 s=replace(s,'frameMs.push(performance.now()-now);',"mark('callback');curr=null;frameMs.push(performance.now()-now);");
 s=replace(s,'return {page:80','return {ticks,page:80');
 return '('+s+')()';
}
function observe({disable,trace}){
 const compile=WebAssembly.compile.bind(WebAssembly),instances=new WeakSet(),instance=WebAssembly.Instance;
 const api=globalThis.__abi={n:0,off:0,calls:{},bytes:0};
 WebAssembly.compile=async bytes=>{
  if(bytes.byteLength!==25671)return compile(bytes);
  if(disable){api.off++;throw Error('Simulated unavailable document module')}
  const result=await compile(bytes);instances.add(result);api.n++;return result;
 };
 if(!trace)return;
 WebAssembly.Instance=new Proxy(instance,{construct(ctor,args){
  const mod=new ctor(...args);
  if(!instances.has(args[0]))return mod;
  const table={};
  api.bytes=mod.exports.memory.buffer.byteLength;
  for(const [k,v] of Object.entries(mod.exports)){
   table[k]=typeof v!=='function'?v:function(...a){
    const counter=api.calls[k]??={n:0,ms:0};
    counter.n++;const t=performance.now();
    try{return v(...a)}finally{counter.ms+=performance.now()-t}
   };
  }
  return {exports:table};
 }});
}
function traceStats(events){
 const marks=events.filter(x=>x.name.startsWith('led.')).sort((a,b)=>a.ts-b.ts);
 const tid=marks[0].tid,pid=marks[0].pid;
 const items=events.filter(x=>x.pid===pid&&x.tid===tid).sort((a,b)=>a.ts-b.ts);
 const all=events.filter(x=>/^(DrawFrame|Display::DrawAndSwap|Display::DrawAndSwapFinished|FramePresented|SubmitCompositorFrame|FrameCommittedInBrowser|SwapBuffers|PipelineReporter)$/.test(x.name)).sort((a,b)=>a.ts-b.ts);
 const sample=Object.fromEntries([...new Set(all.map(x=>x.name))].map(n=>[n,all.filter(x=>x.name===n).length]));
 const heads={};
 const rows=Array.from({length:24},(_,i)=>{
  const ix=Object.fromEntries(marks.filter(x=>x.name.startsWith('led.'+i+'.')).map(x=>[x.name.split('.')[2],x.ts]));
  const {start,input,renderStart,renderEnd,callback}=ix;
  const next=marks.find(x=>x.name==='led.'+(i+1)+'.renderStart')?.ts||callback+60000;
  const row={};
  for(const [k,v] of Object.entries(ix))row[k]=v-start;
  for(const e of items){
   if(e.ts<start||e.ts>=next)continue;
   const n=e.name;
   if(!/^(UpdateLayoutTree|Layout|Paint|PrePaint|Layerize|Commit|EvaluateScript|EventDispatch|TimerFire|FireAnimationFrame|FunctionCall|MinorGC|MajorGC)$/.test(n))continue;
   const phase=e.ts<input?'input':e.ts<renderStart?'queue':e.ts<renderEnd?'render':e.ts<callback?'cb':'post';
   const key=phase+n;
   row[key]=(row[key]||0)+(e.dur||0);
   if(n==='Paint'&&e.ts>=(ix.patchS??ix.renderEnd)&&row.firstPaint===undefined)row.firstPaint=e.ts-start;
   if(n==='Commit'&&e.ts>=renderEnd&&row.commit===undefined)row.commit=e.ts-start;
   if(n==='Layout'&&e.ts>=input&&e.ts<renderStart){
    const key=(e.args?.beginData?.dirtyObjects??'?')+'/'+(e.args?.beginData?.totalObjects??'?');
    heads[key]=(heads[key]||0)+1;
   }
  }
  for(const e of all){
   if(e.ts<callback||e.ts>=next||row[e.name]!=null)continue;
   row[e.name]=e.ts-start;
  }
  return row;
 });
 return {sample,heads,rows};
}
async function measure(browser,mode,round,trace=false,spaced=false){
 const page=await browser.newPage({offline:true,viewport:{width:1380,height:900}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected HTTP')});
 page.on('dialog',d=>d.dismiss());
 const profile=await browser.newBrowserCDPSession(),cdp=await page.context().newCDPSession(page);
 const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))));
 async function point(){
  await frame();await cdp.send('HeapProfiler.collectGarbage');
  const {usedSize,embedderHeapUsedSize,backingStorageSize}=await cdp.send('Runtime.getHeapUsage');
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
  return {heap:usedSize,embedder:embedderHeapUsedSize,backing:backingStorageSize,pss:complete?pss:null,renderers:complete?renderers:null,read,count:processInfo.length,...await cdp.send('Memory.getDOMCounters')};
 }
 const dir=mode.replace('-off','');
 await page.addInitScript(observe,{disable:mode.endsWith('-off'),trace});
 await page.goto(pathToFileURL(resolve(dir,'dist/LetterAssistant.html')).href+'#editor');
 await page.waitForSelector('.paper');
 await page.evaluate(async()=>{await document.fonts.ready});
 const cold=await point();
 if(trace&&!spaced){
  const {sizes,editCounts}=await require('../document-center/performance.cjs').inventory(cdp,true);
  console.log('IDLE '+JSON.stringify({mode,sizes,editCounts}));
 }
 const abi=await page.evaluate(async()=>{
  if(typeof letterDocumentCore!=='undefined')await letterDocumentCore.prepare();
  await new Promise(r=>requestIdleCallback(r,{timeout:2000}));
  return __abi;
 });
 if(dir==='joint'||dir==='fixed')assert.equal(mode.endsWith('-off')?abi.off:abi.n,1);
 const events=[];
 if(trace){
  profile.on('Tracing.dataCollected',p=>events.push(...p.value));
  await profile.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing,benchmark,disabled-by-default-devtools.timeline.frame,latencyInfo,viz',transferMode:'ReportEvents'});
 }
 const result=await page.evaluate(instrument(trace,spaced));
 if(trace){
  const end=new Promise(r=>profile.once('Tracing.tracingComplete',r));
  await profile.send('Tracing.end');await end;
  const {rows,...rest}=traceStats(events);
  console.log('TRACE '+JSON.stringify({mode,spaced,...rest}));
  for(let i=0;i<rows.length;i+=4)console.log('FRAMES '+JSON.stringify({mode,spaced,i,rows:rows.slice(i,i+4)}));
 }
 const hot=await point(),after=await page.evaluate(()=>__abi);
 assert.deepEqual(errors,[]);
 const {ticks,...gate}=result;
 console.log('PAIR '+JSON.stringify({mode,round,trace,spaced,cold,hot,abi,after,gate}));
 console.log('TIMES '+JSON.stringify({mode,round,trace,spaced,ticks:ticks.map(x=>['set','input','renderStart','renderEnd','callback'].map(k=>Math.round(1000*x[k])))}));
 await profile.detach();await page.context().close();
}
module.exports={observe,measure};
if(require.main===module)(async()=>{
 const modes=existsSync('fixed')?['stable','baseline','joint-off','joint','fixed-off','fixed']:['stable','baseline','joint-off','joint'];
 for(let round=0;round<modes.length;round++){
  const order=modes.map((_,i)=>modes[(round+(i%2?(i+1)/2:modes.length-i/2))%modes.length]);
  for(const mode of order){
   const browser=await chromium.launch({channel:'chrome',headless:true});
   if(!round)console.log('CHROME '+browser.version());
   try{await measure(browser,mode,round)}finally{await browser.close()}
  }
 }
 for(const mode of modes){
  for(const spaced of [false,true]){
   const browser=await chromium.launch({channel:'chrome',headless:true});
   try{await measure(browser,mode,-1,true,spaced)}finally{await browser.close()}
  }
 }
})().catch(e=>{console.error(e);process.exitCode=1});
