'use strict';
// Compare actual offline editor startup and first committed input in fresh
// renderer contexts. All documents are synthetic; never access user history.
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const [base,compact,scale,roundsArg='5',warmArg='1']=process.argv.slice(2),rounds=Number(roundsArg),warmRepeats=Number(warmArg);
assert(base&&compact&&scale&&Number.isSafeInteger(rounds)&&rounds>=3&&Number.isSafeInteger(warmRepeats)&&warmRepeats>=1&&warmRepeats<=12);
const launch={headless:true};if(process.env.LETTER_GENERAL_TEST_CHROMIUM){launch.executablePath=process.env.LETTER_GENERAL_TEST_CHROMIUM;launch.args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']}else launch.channel='chrome';
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)],p95=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length*.95)];
async function probe(p,hint,input,expect){
 const f=p.locator('#body');await f.fill('');await f.focus();
 // Promise installed before the committed input; no polling sleeps or reduced
 // production idle threshold. Measure capture event to actual hint mutation.
 await p.evaluate(()=>{window.__compactTimerCapture=[];window.__compactProbe=new Promise((resolve,reject)=>{
   const field=document.getElementById('body');let start=null,sync=null,done=false;
   const stop=setTimeout(()=>{observer.disconnect();reject(Error('hint timeout'))},5000);
   const oninput=()=>{start=performance.now();queueMicrotask(()=>{sync=performance.now()-start})};
   field.addEventListener('input',oninput,{capture:true,once:true});
   const observer=new MutationObserver(()=>{
    const h=document.querySelector('#body+.letterCompletion');
    if(start===null||done||!h||h.hidden||!h.dataset.candidateSource)return;
    done=true;clearTimeout(stop);observer.disconnect();const now=performance.now(),timer=window.__compactTimerCapture.filter(x=>x.fired!==null).at(-1);window.__compactTimerCapture=null;resolve({eventToHintMs:now-start,handlerToMicrotaskMs:sync??0,idleTimerMs:timer?timer.fired-timer.registered:null,scheduleToHintMs:timer?now-timer.fired:null});
   });observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','data-candidate-source']});
 });});
 await p.keyboard.insertText(input);
 const r=await p.evaluate(()=>window.__compactProbe);
 assert.match(await hint.innerText(),expect);assert(Number.isFinite(r.idleTimerMs)&&Number.isFinite(r.scheduleToHintMs),'actual 120ms timer observation');
 assert.equal(await f.inputValue(),input);
 await p.keyboard.press('Escape');
 return r;
}
async function heap(p){
 const c=await p.context().newCDPSession(p);try{
  await c.send('HeapProfiler.collectGarbage');await c.send('HeapProfiler.collectGarbage');
  const h=await c.send('Runtime.getHeapUsage');return h.usedSize;
 }finally{await c.detach()}
}
async function open(browser,file){
 const ctx=await browser.newContext({offline:true,viewport:{width:1420,height:960}}),p=await ctx.newPage(),external=[],errors=[];
 // Test-only passive timer observer: preserve the exact native callback, delay and arguments.
 await p.addInitScript(()=>{const original=window.setTimeout.bind(window);window.setTimeout=function(cb,delay,...args){const capture=window.__compactTimerCapture;if(delay===120&&typeof cb==='function'&&Array.isArray(capture)){const record={registered:performance.now(),fired:null};capture.push(record);return original(function(...a){record.fired=performance.now();return Reflect.apply(cb,this,a)},delay,...args)}return original(cb,delay,...args)};});
 p.on('request',r=>{if(/^https?:/.test(r.url()))external.push('external')});p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.goto(pathToFileURL(path.resolve(file)).href);
 await p.evaluate(async()=>{await songReady;await document.fonts.ready;restore({...defaults(),org:'虚构甲单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',subject:'虚构容量测试',date:'2027-02-03',signDate:'2027-02-03',seq:'007',embed:false});render()});
 return {ctx,p,external,errors};
}
(async()=>{
 const browser=await chromium.launch(launch),results={baseline:[],compact:[],scale:[]};
 try{
  const paths={baseline:base,compact,scale};
  for(let i=0;i<rounds;i++)for(const mode of [['baseline','compact','scale'],['scale','baseline','compact'],['compact','scale','baseline']][i%3]){
   const {ctx,p,external,errors}=await open(browser,paths[mode]);
   try{
    const hint=p.locator('#body+.letterCompletion'),initial=await heap(p);
    const cold=await probe(p,hint,'变频恒压供水',/开放术语：机组/),afterCold=await heap(p);
    const warm=await probe(p,hint,'现场核查，值守交接清',/开放术语：单/),warmSamples=[warm];
    for(let j=1;j<warmRepeats;j++){const probes=[['现场核查，值守交接清',/开放术语：单/],['变频恒压供水',/开放术语：机组/],['请协助明确异常事项的后续处理及反',/常用表达：馈安排。/]];const [input,expect]=probes[j%probes.length];warmSamples.push(await probe(p,hint,input,expect))}
    const afterWarm=await heap(p);
    results[mode].push({initial,afterCold,afterWarm,cold,warm,warmSamples});
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   }finally{await ctx.close()}
  }
  const summary={};for(const [mode,rows] of Object.entries(results)){
   summary[mode]={initialMedian:median(rows.map(r=>r.initial)),afterColdMedian:median(rows.map(r=>r.afterCold)),afterWarmMedian:median(rows.map(r=>r.afterWarm)),coldEventP95:p95(rows.map(r=>r.cold.eventToHintMs)),coldEventMedian:median(rows.map(r=>r.cold.eventToHintMs)),warmEventMedian:median(rows.flatMap(r=>r.warmSamples.map(x=>x.eventToHintMs))),warmEventP95:p95(rows.flatMap(r=>r.warmSamples.map(x=>x.eventToHintMs))),coldHandlerP95:p95(rows.map(r=>r.cold.handlerToMicrotaskMs)),warmHandlerP95:p95(rows.flatMap(r=>r.warmSamples.map(x=>x.handlerToMicrotaskMs))),coldIdleTimerP95:p95(rows.map(r=>r.cold.idleTimerMs)),coldScheduleToHintP95:p95(rows.map(r=>r.cold.scheduleToHintMs)),warmIdleTimerP95:p95(rows.flatMap(r=>r.warmSamples.map(x=>x.idleTimerMs))),warmScheduleToHintP95:p95(rows.flatMap(r=>r.warmSamples.map(x=>x.scheduleToHintMs)))};
  }
  // An additional controlled local comparator, not a replacement for existing
  // layout/full release memory regression, and not a changed production gate.
  assert(summary.compact.initialMedian<=summary.baseline.initialMedian*1.15,'compact initial heap 15%');
  assert(summary.scale.initialMedian<=summary.baseline.initialMedian*1.15,'synthetic scale initial heap 15%');
  assert(summary.scale.afterColdMedian<=summary.baseline.afterColdMedian*1.15,'synthetic scale after first input heap 15%');
  // Actual bounded ambiguity UI and non-destructive acceptance at scale.
  const {ctx,p,external,errors}=await open(browser,scale);
  try{
   const f=p.locator('#body'),hint=p.locator('#body+.letterCompletion');
   await probe(p,hint,'变频恒压供水',/开放术语：机组/);
   await f.fill('');await f.focus();await p.keyboard.insertText('㐀㐁㐂');await hint.waitFor({state:'visible'});
   assert.equal(await hint.getAttribute('data-candidate-source'),'general-choices');
   assert.match(await hint.innerText(),/共800项/);
   const opts=hint.locator('.letterCompletionAlternatives button');assert.equal(await opts.count(),5);
   const choice=await opts.first().innerText();await opts.first().click();assert.equal(await f.inputValue(),'㐀㐁㐂'+choice);
   await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');assert.equal(await f.inputValue(),'㐀㐁㐂');
   await f.fill('');await f.focus();await p.keyboard.insertText('房号：㐀㐁㐂');await p.waitForTimeout(250);assert(await hint.isHidden());
   await f.fill('');await f.focus();await p.keyboard.insertText('变频恒压供水');await hint.waitFor({state:'visible'});
   assert.doesNotMatch(await p.textContent('#sheets'),/变频恒压供水机组/);
   const saved=await p.evaluate(async()=>{const b=await docx(model());const doc=await wordSource.open(new File([b],'虚构容量.docx'));try{return doc.body.map(x=>x.text()).join('\n')}finally{wordLetter.release(doc)}});
   assert(saved.includes('变频恒压供水')&&!saved.includes('变频恒压供水机组'));
   const printed=execFileSync('pdftotext',['-','-'],{input:await p.pdf({format:'A4',printBackground:true}),maxBuffer:1048576}).toString().replace(/\s/g,'');
   assert(printed.includes('变频恒压供水')&&!printed.includes('变频恒压供水机组'));
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  }finally{await ctx.close()}
  console.log(JSON.stringify({rounds,warmRepeats,summary,results,syntheticScaleOnly:true,actualScaleUI:'800 alternatives count, bounded 5 explicit choices, undo, privacy, preview and real DOCX/PDF excluded unaccepted text'}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
