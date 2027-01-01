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
async function ablate(){
 const {writeFileSync,unlinkSync}=require('node:fs');
 const raw=readFileSync('joint/dist/LetterAssistant.html','utf8');
 const cases=[
  ['base',s=>s],
  ['journal',s=>s.replace(/<script id="laJournal">[\s\S]*?<\/script>/,'<script id="laJournal"></script>')],
  ['center-labels',s=>replace(s,readFileSync('joint/src/document-center/strings.js','utf8').trimEnd(),"globalThis.letterCenterStrings=()=>({returnCenter:'返回文档中心'});")],
  ['locale-markup',s=>replace(s,'  applyStatic();','  void 0;')],
  ['region',s=>s.replace(/<template id="laRegionShell">[\s\S]*?<\/template>\s*<script>[\s\S]*?<\/script>/,'')],
  ['tool-registry',s=>s.replace(/^ register\('[^']+','laToolModule\d+'\);$/gm,'')],
 ];
 for(let round=0;round<2;round++){
  for(const [kind,change] of round?[...cases].reverse():cases){
   const html=change(raw);
   if(kind!=='base')assert.ok(raw!==html,kind);
   const file=resolve('joint/dist/ablated.html');writeFileSync(file,html);
   const browser=await chromium.launch({channel:'chrome',headless:true});
   try{
    const page=await browser.newPage({offline:true,viewport:{width:1380,height:900}});
    const errors=[];page.on('pageerror',e=>errors.push(e.name));
    await page.goto(pathToFileURL(file).href+'#editor');
    await page.waitForSelector('.paper',{timeout:5000});
    const cdp=await page.context().newCDPSession(page);
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))});
    await cdp.send('HeapProfiler.collectGarbage');
    const usage=await cdp.send('Runtime.getHeapUsage');
    const counts=await cdp.send('Memory.getDOMCounters');
    console.log('ABLATE '+JSON.stringify({kind,round,errors,usage,counts}));
   }catch(e){console.log('INVALID '+kind+' '+e.name)}finally{await browser.close();unlinkSync(file)}
  }
 }
}
async function isolate(){
 for(const kind of ['plain','hidden','nowrap','gutter','contain','break','early','native','native-early']){
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
   const page=await browser.newPage({offline:true,viewport:{width:1380,height:900}});
   const profile=await browser.newBrowserCDPSession();
   const errors=[];page.on('pageerror',e=>errors.push(e.name));
   await page.goto(pathToFileURL(resolve('joint/dist/LetterAssistant.html')).href+'#editor');
   await page.waitForSelector('.paper');
   await page.evaluate(async k=>{
    await document.fonts.ready;
    const input=$('body');
    if(k==='hidden')input.style.display='none';
    if(k==='nowrap')input.wrap='off';
    if(k==='contain')input.style.contain='strict';
    if(k==='gutter')input.style.scrollbarGutter='stable';
    if(k==='break')input.style.wordBreak='break-all';
    if(k.endsWith('early'))window.addEventListener('input',e=>{
     if(e.target===input)queueMicrotask(()=>previewSync.flush());
    });
   },kind);
   let code=instrument(true,false);
   if(kind.startsWith('native')){
    code=replace(code,'input.setSelectionRange(start,start+1);await frame();','input.focus();input.setSelectionRange(start,start+1);await frame();');
    code=replace(code,"input.setRangeText(c,start,start+1,'end');","input.setSelectionRange(start,start+1);");
    code=replace(code,"input.dispatchEvent(new Event('input',{bubbles:true}));","ensure(document.execCommand('insertText',false,c),'native insertion');");
   }
   const events=[];profile.on('Tracing.dataCollected',p=>events.push(...p.value));
   await profile.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing,benchmark,disabled-by-default-devtools.timeline.frame,latencyInfo,viz',transferMode:'ReportEvents'});
   const {ticks,...gate}=await page.evaluate(code);
   const end=new Promise(r=>profile.once('Tracing.tracingComplete',r));await profile.send('Tracing.end');await end;
   const {rows,...rest}=traceStats(events);
   const first=events.find(e=>e.name==='led.0.start').ts;
   const info=events.filter(e=>e.ts>=first&&e.name==='Paint').slice(0,7).map(e=>[e.args?.data?.nodeId,e.args?.data?.clip?.slice(0,6)]);
   console.log('ISOLATE '+JSON.stringify({kind,errors,gate,...rest,info}));
   for(let i=0;i<rows.length;i+=4)console.log('ISOLATED '+JSON.stringify({kind,i,rows:rows.slice(i,i+4)}));
  }catch(e){console.log('INVALID '+kind+' '+e.name+' '+e.message.slice(0,130))}finally{await browser.close()}
 }
}
(async()=>{
 await ablate();
 await isolate();
})().catch(e=>{console.error(e);process.exitCode=1});
