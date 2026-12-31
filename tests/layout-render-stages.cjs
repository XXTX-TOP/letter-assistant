'use strict';
// Manual attribution only. Run after the unmodified controls, never export
// these instrumented times to the performance gate or its comparison files.
require('./hosted-only.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {chromium}=require('playwright-core');
const url='https://letter-assistant.invalid/LetterAssistant.html';
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function capture(browser,html){
 const ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:1380,height:900}});
 const issues=[];
 try{
  await ctx.route('**/*',route=>{
   const r=route.request();
   if(r.url()===url&&r.isNavigationRequest()&&r.method()==='GET')return route.fulfill({body:html,headers:{
    'content-type':'text/html; charset=utf-8','cross-origin-opener-policy':'same-origin',
    'cross-origin-embedder-policy':'require-corp','cache-control':'no-store'}});
   if(r.url()===new URL('/favicon.ico',url).href)return route.fulfill({status:204,body:''});
   issues.push('network');return route.abort('blockedbyclient');
  });
  const page=await ctx.newPage();
  page.on('pageerror',e=>issues.push(e.name));
  await page.goto(url+'#editor');await page.waitForSelector('.paper');
  const report=await page.evaluate(async()=>{
   const check=ok=>{if(!ok)throw Error('unexpected layout or timing scope')};
   check(crossOriginIsolated);
   const frame=()=>new Promise(requestAnimationFrame);
   await document.fonts.ready;
   const body=Array.from({length:2770},(_,i)=>String(i+1).padStart(4,'0')+'项请核实现场情况。').join('\n');
   const input=$('body'),root=$('sheets');
   $('subject').value='关于开展现场复核的函（性能测试）';
   input.value=body;render('body');await frame();await frame();
   const papers=[...root.querySelectorAll('.paper')];
   check(papers.length===100);
   // Subtract child calls for exclusive times. Keep the original HTML,
   // active form listeners, fonts, selection, focus and scrolling behavior.
   const stages=['render','syncMetrics','getDraft','plainLetterKey','sameBlockLayout','resumePoint',
    'editPlainLine','plainParagraphNode','letterHeight','needsCaretFollow','countPages',
    'patchParagraphText','followInput'];
   const available=stages.filter(k=>typeof globalThis[k]==='function');
   check(available.includes('render')&&available.includes('editPlainLine'));
   const records=[];
   let active=null;
   for(const key of available){
    const fn=globalThis[key];
    globalThis[key]=function(...args){
     if(!active&&key!=='render')return fn.apply(this,args);
     const parent=active;
     const row=parent?parent.row:{times:{},counts:{}};
     const current=active={row,child:0};
     const start=performance.now();
     try{return fn.apply(this,args)}
     finally{
      const elapsed=performance.now()-start;
      row.times[key]=(row.times[key]||0)+elapsed-current.child;
      row.counts[key]=(row.counts[key]||0)+1;
      active=parent;
      if(parent)parent.child+=performance.now()-start;
      else{row.total=elapsed;records.push(row)}
     }
    };
   }
   const warmup=16,samples=96;
   for(let i=0;i<warmup+samples;i++){
    const c=i%2?'甲':'乙';
    input.setRangeText(c,body.length-1,body.length,'end');
    input.dispatchEvent(new Event('input',{bubbles:true}));await frame();
    check(records.length===i+1&&root.querySelector('.paper')===papers[0]);
    const tail=[...root.querySelectorAll('.paper')].at(-1);
    check([...tail.querySelectorAll('[data-offset]')].at(-1).textContent.endsWith(c));
   }
   check(root.querySelectorAll('.paper').length===100);
   check([...root.querySelectorAll('.paper [data-offset]')].map(n=>n.textContent).join('')===input.value.replace(/\n/g,''));
   return {warmup,available,faces:document.fonts.size,records:records.slice(warmup)};
  });
  assert.deepEqual(issues,[]);
  return report;
 }finally{await ctx.close()}
}
(async()=>{
 const [before,after,out]=process.argv.slice(2);assert(out&&before&&after);
 const data={reference:fs.readFileSync(before),candidate:fs.readFileSync(after)};
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const report={schema:1,diagnosticOnly:true,units:'ms',browser:browser.version(),head:process.env.GITHUB_SHA,
   reference:hash(data.reference),candidate:hash(data.candidate),sessions:[]};
  for(const tag of ['reference','candidate','candidate','reference']){
   const sample=await capture(browser,data[tag]);
   report.sessions.push({tag,...sample});
   const means=Object.fromEntries(sample.available.map(k=>[k,Number((sample.records.reduce((n,t)=>n+(t.times[k]||0),0)/sample.records.length).toFixed(4))]));
   console.log(tag,'faces',sample.faces,'mean exclusive instrumented ms',JSON.stringify(means));
  }
  fs.writeFileSync(out,JSON.stringify(report));
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
