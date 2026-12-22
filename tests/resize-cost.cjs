'use strict';
// Diagnostics only. Compare the same 100-page fixture on one hosted Chrome.
// Collect uninstrumented latencies separately. The nested timings are inclusive.
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');

async function sample(instrument){
 const tick=()=>new Promise(requestAnimationFrame);
 await songReady;await document.fonts.ready;
 const input=$('body'),root=$('sheets');
 const body=Array.from({length:2770},(_,i)=>String(i+1).padStart(4,'0')+'项请核实现场情况。').join('\n');
 restore({subject:'关于开展现场复核的函（性能测试）',body});
 clearTimeout(storeTimer);
 await tick();await tick();
 if(root.childElementCount!==100)throw Error('fixture size');
 const last=[...root.querySelectorAll('[data-offset]')].pop(),text=last.firstChild;
 let measured=false;
 const stages={},samples=[],waits=[];
 const wrap=(name,fn)=>{
  const record=stages[name]={count:0,ms:0};
  return function(...args){
   if(!measured)return fn.apply(this,args);
   const start=performance.now();
   const result=fn.apply(this,args);
   record.ms+=performance.now()-start;record.count++;
   return result;
  };
 };
 // The context is discarded at the end of each run.
 if(instrument){
  // Split access to the large text field and the form controls without
  // changing which values the renderer receives. Instrumented contexts die
  // with this page. No listener or property hook enters the desktop build.
  const getter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value');
  if(Object.hasOwn(input,'value'))throw Error('expected ordinary text field');
  const observed=wrap('readBody',getter.get);
  let inDraft=false;
  Object.defineProperty(input,'value',{...getter,get(){
   return inDraft?observed.call(this):getter.get.call(this);
  }});
  const scope=$('letterPriority')||document;
  const read=getDraft,query=scope.querySelector;
  const selection=wrap('levelQuery',query);
  scope.querySelector=function(s){
   return inDraft?selection.call(this,s):query.call(this,s);
  };
  getDraft=wrap('getDraft',function(){
   inDraft=true;try{return read()}finally{inDraft=false}
  });
  resumePoint=wrap('resumePoint',resumePoint);
  plainLetterKey=wrap('plainLetterKey',plainLetterKey);
  editPlainLine=wrap('editPlainLine',editPlainLine);
  plainParagraphNode=wrap('plainParagraphNode',plainParagraphNode);
  letterHeight=wrap('letterHeight',letterHeight);
  needsCaretFollow=wrap('needsCaretFollow',needsCaretFollow);
  countPages=wrap('countPages',countPages);
  followInput=wrap('followInput',followInput);
  zoom=wrap('zoom',zoom);
  if(typeof previewDeskWidth==='function')previewDeskWidth=wrap('deskWidth',previewDeskWidth);
 }
 const base=render;
 render=(...args)=>{
  const start=performance.now();
  base(...args);
  if(measured)samples.push(performance.now()-start);
 };
 const size=96;
 for(let i=-8;i<size;i++){
  measured=i>=0;
  const mark=i%2?'甲':'乙',start=performance.now();
  input.setRangeText(mark,body.length-1,body.length,'end');
  input.dispatchEvent(new Event('input',{bubbles:true}));
  await tick();
  if(measured)waits.push(performance.now()-start);
  if(!text.isConnected||!text.data.endsWith(mark))throw Error('stale or replaced text');
 }
 measured=false;render=base;clearTimeout(storeTimer);
 if(samples.length!==size||waits.length!==size)throw Error('incomplete sample');
 const stable=root.innerHTML,count=$('count').textContent;
 const draft=getDraft();
 restore(draft);clearTimeout(storeTimer);
 if(stable!==root.innerHTML||count!==$('count').textContent||draft.body!==input.value)throw Error('full layout mismatch');
 for(const entry of Object.values(stages))entry.ms=+entry.ms.toFixed(2);
 function stats(a){
  a.sort((a,b)=>a-b);
  const p=f=>+a[Math.ceil(size*f)-1].toFixed(2);
  return {n:size,p50:p(.5),p95:p(.95),p99:p(.99),mean:+(a.reduce((v,t)=>v+t,0)/size).toFixed(3)};
 }
 return {render:stats(samples),frame:stats(waits),stages};
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const files=process.argv.slice(2);
 assert.equal(files.length,2);
 try{
  for(let round=0;round<4;round++){
   const instrument=round===3;
   for(const index of round%2?[1,0]:[0,1]){
    const page=await browser.newPage({offline:true,viewport:{width:1380,height:900}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    try{
     await page.goto(pathToFileURL(files[index]).href);
     await page.waitForSelector('.paper');
     const data=await page.evaluate(sample,instrument);
     assert.deepEqual(errors,[]);
     console.log(JSON.stringify({version:browser.version(),round,index,instrument,...data}));
    }finally{await page.close()}
   }
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
