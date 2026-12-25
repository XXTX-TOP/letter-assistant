'use strict';
// Real offline Chromium, actual semantic provider, deliberately fake native
// bridge/controller. It neither launches MLX nor claims an AppKit UI proof.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../src/semantic-completion.js'),'utf8');
(async()=>{
 const executablePath=process.env.LETTER_CLOUD_CHROMIUM;
 const browser=await chromium.launch(executablePath?{executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']}:{channel:process.argv[2]||'chrome',headless:true});
 try{
  const ctx=await browser.newContext({offline:true,serviceWorkers:'block'}),external=[],errors=[];
  await ctx.route('**/*',r=>r.request().url()==='https://letter.invalid/'?r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><html><body><textarea id="body">合成原稿。</textarea></body></html>'}):(external.push(r.request().url()),r.abort()));
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto('https://letter.invalid/');
  await page.evaluate(()=>{
   window.calls=[];window.provider=null;window.changes=0;
   window.letterCompletion={registerProvider(p){if(provider)return false;provider=p;return true},providerChanged(){changes++}};
   window.webkit={messageHandlers:{letterSemantic:{postMessage(m){if(m.action==='cancel'){calls.push({m});return Promise.resolve(true)}return new Promise(resolve=>calls.push({m,resolve}))}}}};
  });
  await page.addScriptTag({content:source});
  const result=await page.evaluate(async()=>{
   const check=(v,s)=>{if(!v)throw Error(s)};
   const ctx=Object.freeze({kind:'函',prefix:'关于事项，'}),suggest=()=>provider.suggest(ctx,new AbortController().signal);
   check(!provider.enabled(),'default off');check(await suggest()===null&&!calls.length,'off inference');
   letterSemanticCompletion.setReady(true);check(provider.enabled(),'explicit ready');
   let first=suggest();let old=calls.at(-1);
   letterSemanticCompletion.setReady(false);check(await first===null,'pause settles pending');
   check(calls.some(c=>c.m.action==='cancel'&&c.m.id===old.m.id),'pause cancel real message');
   check(!provider.enabled()&&await suggest()===null,'paused input must not infer');
   const n=calls.length;
   letterSemanticCompletion.setReady(true);check(calls.length===n,'resume is not inference');
   const second=suggest();const next=calls.at(-1);old.resolve('请协助核实。');
   next.resolve('请尽快反馈。');check(await second==='请尽快反馈。','new response after pause');
   check(await provider.suggest({kind:'函',prefix:'房号事项，'},new AbortController().signal)===null,'protected context');
   let third=suggest();const stale=calls.at(-1);letterSemanticCompletion.setReady(false);letterSemanticCompletion.setReady(true);
   check(await third===null,'rapid pause/resume discards old response');stale.resolve('请协助核实。');
   letterSemanticCompletion.setReady(false);check(!provider.enabled(),'explicit off');
   check(document.querySelector('#body').value==='合成原稿。','original unchanged');
   return {calls:calls.filter(c=>c.m.action==='suggest').length,cancels:calls.filter(c=>c.m.action==='cancel').length,changes};
  });
  assert.equal(result.calls,3);assert.equal(result.cancels,2);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log(JSON.stringify({result,browser:browser.version(),actual:'offline browser + production provider + synthetic bridge; no model, no document mutation'}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
