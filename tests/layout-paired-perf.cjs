'use strict';
// A separate measurement of the existing 100-page input/render path. The
// shipped HTML is served byte-for-byte by Playwright interception in an
// offline context, not a live website. COOP/COEP enable the browser's more
// precise monotonic clock; no security flag is disabled.
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs');
const URL='https://letter-assistant.invalid/LetterAssistant.html';
const PAIRS=5,SAMPLES=120,WARMUP=16;

async function measure(browser,html,slow=false){
 const context=await browser.newContext({offline:true,serviceWorkers:'block',
  viewport:{width:1380,height:900}});
 const requests=[],errors=[];
 try{
  await context.route('**/*',route=>{
   const req=route.request();
   if(req.url()===URL&&req.method()==='GET'&&req.isNavigationRequest()){
    return route.fulfill({status:200,body:html,headers:{
     'content-type':'text/html; charset=utf-8',
     'cross-origin-opener-policy':'same-origin',
     'cross-origin-embedder-policy':'require-corp',
     'cache-control':'no-store',
    }});
   }
   if(req.url()==='https://letter-assistant.invalid/favicon.ico')return route.fulfill({status:204,body:''});
   requests.push(req.url());return route.abort('blockedbyclient');
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(URL+'#editor');
  await page.waitForSelector('.paper');
  const data=await page.evaluate(async({samples,warmup,slow})=>{
   function ensure(ok,why){if(!ok)throw Error('100-page timing: '+why)}
   ensure(crossOriginIsolated===true,'high-resolution timer is not isolated');
   let previousClock=performance.now(),clockMin=Infinity;
   for(let i=0;i<40000;i++){
    const now=performance.now(),delta=now-previousClock;
    if(delta>0){clockMin=Math.min(clockMin,delta);previousClock=now}
   }
   ensure(Number.isFinite(clockMin)&&clockMin>0&&clockMin<=.025,
    'high-resolution timer unavailable: '+clockMin);
   const frame=()=>new Promise(requestAnimationFrame);
   await document.fonts.ready;
   const body=Array.from({length:2770},(_,i)=>String(i+1).padStart(4,'0')+'项请核实现场情况。').join('\n');
   const input=$('body'),root=$('sheets');
   $('subject').value='关于开展现场复核的函（性能测试）';
   input.value=body;render('body');await frame();await frame();
   const papers=[...root.querySelectorAll('.paper')];
   ensure(papers.length===100,'expected exactly 100 pages');
   const last=[...papers[99].querySelectorAll('[data-offset]')].at(-1);
   ensure(last&&last.textContent.endsWith('。'),'last paragraph not found');
   const timings=[],original=render;
   render=(...args)=>{
    const t=performance.now();original(...args);
    if(slow){
     // Negative control only: deliberately double measured work, without
     // touching any application code or timing gate.
     const work=performance.now()-t,end=performance.now()+Math.max(.1,work);
     while(performance.now()<end){}
    }
    timings.push(performance.now()-t);
   };
   try{
    for(let i=0;i<warmup+samples;i++){
     const c=i%2?'甲':'乙';
     input.setRangeText(c,body.length-1,body.length,'end');
     input.dispatchEvent(new Event('input',{bubbles:true}));
     await frame();
     ensure(timings.length===i+1,'extra or delayed render');
     const current=[...root.querySelectorAll('.paper')].at(-1)?.querySelectorAll('[data-offset]');
     ensure(current&&current[current.length-1]?.textContent.endsWith(c),'stale preview text');
     ensure(root.querySelector('.paper')===papers[0],'unaffected first page replaced');
    }
   }finally{render=original}
   const pages=[...root.querySelectorAll('.paper')];
   ensure(pages.length===100,'unexpected pagination');
   const text=[...root.querySelectorAll('.paper [data-offset]')].map(n=>n.textContent).join('');
   ensure(text===input.value.replace(/\n/g,''),'lost text');
   return {pages:pages.length,retained:papers.filter((paper,i)=>paper===pages[i]).length,warmup,clockMinMs:clockMin,
    samples:timings.slice(warmup)};
  },{samples:SAMPLES,warmup:WARMUP,slow});
  assert.deepEqual(requests,[],'unexpected external requests');
  assert.deepEqual(errors,[],'editor runtime error');
  return data;
 }finally{await context.close()}
}

async function experiment(browser,old,newer,slow=false){
 const pairs=[];
 for(let i=0;i<PAIRS;i++){
  const order=i%2?['new','old']:['old','new'],pair={order};
  for(const side of order){
   pair[side]=await measure(browser,side==='old'?old:newer,side==='new'&&slow);
  }
  pairs.push(pair);
 }
 return {schema:1,browser:browser.version(),samples:SAMPLES,warmup:WARMUP,pairs};
}

(async()=>{
 const [oldPath,newPath,channel,outPath,flag]=process.argv.slice(2);
 const controls=flag==='--controls';
 assert(oldPath&&newPath&&channel&&outPath&&(!flag||controls),
  'usage: layout-paired-perf.cjs OLD NEW CHANNEL OUTPUT [--controls]');
 const old=fs.readFileSync(oldPath),newer=fs.readFileSync(newPath);
 const browser=await chromium.launch({channel,headless:true});
 try{
  const data=await experiment(browser,old,newer);
  fs.writeFileSync(outPath,JSON.stringify(data,null,2));
  if(controls){
   // The positive control explicitly uses one and the same artifact.
   assert(old.equals(newer),'control requires identical artifacts');
   const slow=await experiment(browser,newer,newer,true);
   fs.writeFileSync(outPath+'.slow.json',JSON.stringify(slow,null,2));
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
