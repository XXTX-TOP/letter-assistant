'use strict';
// Actual offline browser latency and safety experiment. No real model,
// user draft, network, or system IME is accessed. Synthetic IME events are
// explicitly reported as synthetic, not a human Pinyin typing claim.
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const candidateOnly=process.argv[2]==='--candidate-only';
const [base,candidate,roundsArg='6',warmArg='6']=candidateOnly?[null,process.argv[3]]:process.argv.slice(2);
const rounds=Number(roundsArg),warmRepeats=Number(warmArg);
if(require.main===module)assert((candidateOnly||base)&&candidate&&Number.isSafeInteger(rounds)&&rounds>=3&&Number.isSafeInteger(warmRepeats)&&warmRepeats>=1);
const launch={headless:true};if(process.env.LETTER_GENERAL_TEST_CHROMIUM){launch.executablePath=process.env.LETTER_GENERAL_TEST_CHROMIUM;launch.args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']}else launch.channel='chrome';
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)],p95=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length*.95)];
// Observe the exact callback that produced the DOM mutation. Preview work
// can also schedule at either boundary. Neither registration nor an unrelated
// microtask counts as a completed edit.
function observeCommitTimers(){
 const native=window.setTimeout.bind(window);
 const microtask=window.queueMicrotask.bind(window);
 window.queueMicrotask=function(cb){
  const capture=window.__latencyCapture,event=capture?.input;
  if(typeof cb!=='function'||!event?.isTrusted||event.isComposing||event.inputType!=='insertText'||
     event.currentTarget!==window||event.eventPhase!==Event.BUBBLING_PHASE)return microtask(cb);
  const registered=performance.now();
  return microtask(function(){
   if(window.__latencyCapture!==capture)return cb();
   const record={delay:0,registered,fired:performance.now(),dispatch:'input-checkpoint'};
   capture.timer=record;
   try{return cb()}
   finally{microtask(()=>{if(capture.timer===record)capture.timer=null})}
  });
 };
 window.setTimeout=function(cb,delay,...args){
  const capture=window.__latencyCapture;
  if(!capture||![0,75,120].includes(delay)||typeof cb!=='function')return native(cb,delay,...args);
  const registered=performance.now();
  return native(function(...a){
   if(window.__latencyCapture!==capture)return Reflect.apply(cb,this,a);
   const record={delay,registered,fired:performance.now(),dispatch:'timer'};
   capture.timer=record;
   try{return Reflect.apply(cb,this,a)}
   finally{
    // Mutation records enqueued by this synchronous body run before the
    // cleanup microtask. A subsequent timer cannot claim this callback.
    microtask(()=>{if(capture.timer===record)capture.timer=null});
   }
  },delay,...args);
 };
}
async function open(browser,file){
 const ctx=await browser.newContext({offline:true,viewport:{width:1420,height:960}}),p=await ctx.newPage(),errors=[],external=[];
 await p.addInitScript(observeCommitTimers);
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))external.push('external')});p.on('dialog',d=>d.accept());
 await p.goto(pathToFileURL(path.resolve(file)).href+'#editor');
 await p.evaluate(async()=>{await songReady;await document.fonts.ready;restore({...defaults(),org:'虚构甲单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',subject:'虚构提示延迟验收',date:'2027-02-03',signDate:'2027-02-03',seq:'007',embed:false});render()});
 return {ctx,p,errors,external};
}
async function heap(p){
 const c=await p.context().newCDPSession(p);try{await c.send('HeapProfiler.collectGarbage');await c.send('HeapProfiler.collectGarbage');return (await c.send('Runtime.getHeapUsage')).usedSize}finally{await c.detach()}
}
async function probe(p,idle,input,expected){
 const f=p.locator('#body'),hint=p.locator('#body+.letterCompletion');await f.fill('');await f.focus();
 await p.evaluate(()=>{
  window.__latencyPromise=new Promise((resolve,reject)=>{
   let start=null,sync=null;
   const field=document.getElementById('body'),capture={timer:null};
   const edition=typeof letterContextCompletion==='undefined'?'shared':'mac-context';
   field.addEventListener('input',event=>{
    capture.input=event;
    start=performance.now();window.__latencyCapture=capture;
    queueMicrotask(()=>{sync=performance.now()-start});
   },{capture:true,once:true});
   const timeout=setTimeout(()=>{window.__latencyCapture=null;observer.disconnect();reject(Error('timed out waiting for the candidate frame'))},5000);
   const observer=new MutationObserver(records=>{
    const h=document.querySelector('#body+.letterCompletion');
    if(start===null||!h||h.hidden||!h.dataset.candidateSource||!records.some(r=>r.target===h))return;
    const t=capture.timer,now=performance.now();
    observer.disconnect();window.__latencyCapture=null;
    if(!t||sync===null||t.registered<start||t.fired<t.registered){clearTimeout(timeout);reject(Error('candidate not produced by a measured commit callback'));return}
    // The existing event-to-DOM metric remains comparable. This extra sample
    // is the first render opportunity with a visible element, not a GPU timestamp.
    requestAnimationFrame(()=>{
     clearTimeout(timeout);
     const target=h.dataset.presentation==='ghost'?document.querySelector('.letterCompletionGhost'):h;
     if(h.hidden||!target||target.hidden||!target.getClientRects().length||getComputedStyle(target).visibility!=='visible'){
      reject(Error('candidate not visible on the next frame'));return;
     }
     resolve({edition,dispatch:t.dispatch,eventToHintMs:now-start,eventToFrameMs:performance.now()-start,
      handlerMs:sync,requestedIdle:t.delay,reportedIdle:letterCompletion.localDelay??null,
      actualTimerMs:t.fired-t.registered,scheduleToHintMs:now-t.fired});
    });
   });
   observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','data-candidate-source']});
  });
 });
 await p.keyboard.insertText(input);const r=await p.evaluate(()=>window.__latencyPromise);
 if(idle!==null)assert.equal(r.requestedIdle,idle);
 if(r.reportedIdle!==null)assert.equal(r.requestedIdle,r.reportedIdle);
 for(const k of ['handlerMs','actualTimerMs','scheduleToHintMs','eventToHintMs','eventToFrameMs'])assert(Number.isFinite(r[k])&&r[k]>=0,k);
 assert(r.eventToFrameMs>=r.eventToHintMs);
 // The Mac build routes this exact noun through the contextual dictionary.
 const label=r.edition==='mac-context'&&input==='现场核查，值守交接清'?/接着写：单/:expected;
 assert.match(await hint.innerText(),label);assert.equal(await f.inputValue(),input);
 await p.keyboard.press('Escape');assert(await hint.isHidden());assert.equal(await f.inputValue(),input);
 return r;
}
module.exports={observeCommitTimers,probe};
async function safety(browser,file,idle){
 const {ctx,p,errors,external}=await open(browser,file);
 try{
  const f=p.locator('#body'),hint=p.locator('#body+.letterCompletion'),ghost=p.locator('.letterCompletionGhost');
  const type=async t=>{await f.fill('');await f.focus();await p.keyboard.insertText(t)};
  await p.evaluate(()=>{
   window.fakeCompletion={enabled:true,checks:[],calls:[],lastInput:0};
   const el=document.getElementById('body');el.addEventListener('input',()=>{fakeCompletion.lastInput=performance.now()},{capture:true});
   if(!letterCompletion.registerProvider({enabled:()=>{fakeCompletion.checks.push(performance.now());return fakeCompletion.enabled},suggest:(ctx,signal)=>new Promise(resolve=>fakeCompletion.calls.push({ctx,signal,resolve,at:performance.now(),inputAt:fakeCompletion.lastInput}))}))throw Error('fixture provider was not registered');
  });
  // Actual native insertText burst. Observe only actual elapsed gaps; a cloud
  // scheduler pause longer than the target is not falsely treated as a burst.
  await f.fill('');await f.focus();
  const burst=await p.evaluate(async immediate=>{
   const el=document.getElementById('body'),times=[],visible=[];
   const listener=()=>times.push(performance.now());el.addEventListener('input',listener,{capture:true});
   const o=new MutationObserver(()=>{const h=document.querySelector('#body+.letterCompletion');if(h&&!h.hidden)visible.push({at:performance.now(),text:el.value})});
   o.observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','data-candidate-source']});
   const steps=[];
   for(const c of '变频恒压供水'){
    if(!document.execCommand('insertText',false,c))throw Error('native insert unavailable');
    if(immediate){
     // This sentinel follows the application's own queued callback; do not
     // use a wall-time limit to infer whether it waited for typing to stop.
     await new Promise(r=>setTimeout(r,0));
     const h=document.querySelector('#body+.letterCompletion');
     steps.push([el.value,h&&!h.hidden?h.querySelector('.letterCompletionText').textContent:null]);
    }
    await new Promise(r=>setTimeout(r,22));
   }
   el.removeEventListener('input',listener,{capture:true});o.disconnect();
   return {intervals:times.slice(1).map((t,i)=>t-times[i]),visible,steps};
  },idle===0);
  if(idle===0){
   const term='变频恒压供水机组';
   assert.deepEqual(burst.steps.slice(2),[3,4,5,6].map(n=>[term.slice(0,n),'开放术语：'+term.slice(n)]));
  }else if(burst.intervals.every(x=>x<idle))assert(burst.visible.every(x=>x.text==='变频恒压供水'),'no transient hint in fast committed burst');
  await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/开放术语：机组/);
  await p.waitForTimeout(650);
  assert.equal(await p.evaluate(()=>fakeCompletion.calls.length),0);if(burst.intervals.every(x=>x<120))assert.equal(await p.evaluate(()=>fakeCompletion.checks.length),0);
  await p.waitForFunction(()=>document.getElementById('sheets').textContent.includes('变频恒压供水'));
  assert.doesNotMatch(await p.textContent('#sheets'),/变频恒压供水机组/);
  const doc=await p.evaluate(async()=>{const b=await docx(model());const d=await wordSource.open(new File([b],'虚构延迟验收.docx'));try{return d.body.map(x=>x.text()).join('\n')}finally{wordLetter.release(d)}});
  assert(doc.includes('变频恒压供水')&&!doc.includes('变频恒压供水机组'));
  const pdf=execFileSync('pdftotext',['-','-'],{input:await p.pdf({format:'A4',printBackground:true}),maxBuffer:1048576}).toString().replace(/\s/g,'');
  assert(pdf.includes('变频恒压供水')&&!pdf.includes('变频恒压供水机组'));
  await p.keyboard.press('Tab');assert.equal(await f.inputValue(),'变频恒压供水机组');await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');assert.equal(await f.inputValue(),'变频恒压供水');
  // Escape cancels a pending (or already shown) candidate before acceptance.
  await type('现场核查，值守交接清');await p.waitForTimeout(25);await p.keyboard.press('Escape');await p.waitForTimeout(180);assert(await hint.isHidden());assert.equal(await f.inputValue(),'现场核查，值守交接清');
  // Caret changed before/after queued hint; no stale or accidental accept.
  await type('现场核查，值守交接清');await p.keyboard.press('ArrowLeft');await p.waitForTimeout(180);assert(await hint.isHidden());
  await type('现场核查，值守交接清');await hint.waitFor({state:'visible'});await p.keyboard.press('ArrowLeft');assert(await hint.isHidden());
  await p.keyboard.press('Tab');assert.notEqual(await p.evaluate(()=>document.activeElement.id),'body');
  // Synthetic composition is not native human Pinyin; no hint or fake model
  // during marked text, then committed input resumes the dictionary.
  await f.fill('');await f.focus();await f.evaluate(el=>{el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));el.value='bianpinhengya';el.setSelectionRange(el.value.length,el.value.length);el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,inputType:'insertCompositionText'}))});
  await p.waitForTimeout(300);assert(await hint.isHidden());assert.equal(await p.evaluate(()=>fakeCompletion.calls.length),0);
  await f.evaluate(el=>{el.value='变频恒压供水';el.setSelectionRange(el.value.length,el.value.length);el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'变频恒压供水'}))});
  await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/机组/);await p.keyboard.press('Escape');
  // The historical 120ms single-line baseline retains its old conservative
  // strip requirement. Both 75ms and per-commit builds include #54's actual
  // multiline geometry. Prove alignment and containment, not simply presence.
  const longPrefix='虚构'.repeat(55)+'\n',lastLine='变频恒压供水';
  let multilineGeometry=null;
  if(idle===120){
   await type(longPrefix+lastLine);await hint.waitFor({state:'visible'});
   assert.equal(await hint.getAttribute('data-presentation'),'strip');assert(await ghost.isHidden());
   await p.keyboard.press('Escape');
  }else{
   const geom=()=>p.evaluate(()=>{
    const e=document.getElementById('body'),g=document.querySelector('.letterCompletionGhost'),a=e.getBoundingClientRect(),b=g.getBoundingClientRect(),cs=getComputedStyle(e);
    const scale=a.height/e.offsetHeight;
    return {x:b.left-a.left+e.scrollLeft*scale,y:b.top-a.top+e.scrollTop*scale,
      line:parseFloat(cs.lineHeight)*scale,width:b.width,
      inside:b.left>=a.left&&b.top>=a.top&&b.right<=a.right&&b.bottom<=a.bottom,
      mirrorEmpty:document.querySelector('.letterCompletionMirror').textContent===''}
   });
   const check=async(input)=>{
    await type(input);await ghost.waitFor({state:'visible'});
    assert.equal(await hint.getAttribute('data-presentation'),'ghost');
    assert.equal(await ghost.textContent(),'机组');assert.equal(await f.inputValue(),input);
    assert.doesNotMatch(await p.textContent('#sheets'),/变频恒压供水机组/);
    const r=await geom();assert(r.inside&&r.mirrorEmpty&&r.width>0);
    await p.keyboard.press('Escape');assert(await ghost.isHidden());assert.equal(await f.inputValue(),input);return r;
   };
   // Increase textarea height only to expose real glyph rows. The extra blank
   // line changes the real caret row, but never its column or completion width.
   const prior=await f.evaluate(e=>({height:e.style.height,width:e.style.width}));
   await f.evaluate(e=>{e.style.height='350px'});
   const one=await check(lastLine),many=await check(longPrefix+lastLine),extra=await check(longPrefix+'\n'+lastLine);
   assert(Math.abs(many.x-one.x)<2&&Math.abs(extra.x-many.x)<2,'same committed final-line caret column');
   assert(many.y>one.y+one.line&&Math.abs(extra.y-many.y-many.line)<3,'actual new blank-line displacement');
   assert(Math.abs(extra.width-many.width)<2);
   // A physically too-narrow field cannot contain the two-Han suffix. Require
   // the exact same unaccepted candidate in the accessible strip instead.
   await f.evaluate(e=>{e.style.width='28px'});
   await type(lastLine);await hint.waitFor({state:'visible'});
   assert.equal(await hint.getAttribute('data-presentation'),'strip');assert(await ghost.isHidden());
   assert.match(await hint.innerText(),/机组/);assert.equal(await f.inputValue(),lastLine);
   assert(await p.evaluate(()=>!document.querySelector('.letterCompletionMirror')?.textContent));
   multilineGeometry={one,many,extra,clippedWidth:await f.evaluate(e=>e.clientWidth),clippedPresentation:await hint.getAttribute('data-presentation')};
   await p.keyboard.press('Escape');assert(await hint.isHidden());assert.equal(await f.inputValue(),lastLine);
   await f.evaluate((e,style)=>{e.style.width=style.width;e.style.height=style.height},prior);
  }
  // Move focus inside the same task for the zero-delay build. A separate
  // Playwright round trip can already be later than the first request.
  if(idle===0){
   await f.fill('');await f.focus();
   await p.evaluate(()=>{
    if(!document.execCommand('insertText',false,'㐲㐳㐴㐵'))throw Error('native insert unavailable');
    document.getElementById('subject').focus();
   });
   assert.equal(await p.evaluate(()=>document.activeElement.id),'subject');
  }else{
   await type('㐲㐳㐴㐵');await p.waitForTimeout(100);await p.locator('#subject').focus();
  }
  await p.waitForTimeout(650);assert.equal(await p.evaluate(()=>fakeCompletion.calls.length),0);assert(await hint.isHidden());
  if(idle===0){
   const privateInput='联系人：合成甲。\n㐲㐳㐴㐵';
   await type(privateInput);await p.waitForTimeout(650);
   assert.equal(await p.evaluate(()=>fakeCompletion.calls.length),0);
   assert(await hint.isHidden());assert.equal(await f.inputValue(),privateInput);
  }
  await p.evaluate(()=>{fakeCompletion.checks=[]});
  // Unknown synthetic Han committed in pauses that normally fit 75–120ms.
  await f.fill('');await f.focus();
  const armBurst=await p.evaluate(async immediate=>{
   const el=document.getElementById('body'),times=[];const before=fakeCompletion.checks.length;
   const listener=()=>times.push(performance.now());el.addEventListener('input',listener,{capture:true});
   const callsBefore=fakeCompletion.calls.length,perCommit=[];
   for(const c of '㐲㐳㐴㐵㐶㐷'){
    if(!document.execCommand('insertText',false,c))throw Error('native insert unavailable');
    if(immediate){
     await new Promise(r=>setTimeout(r,0));
     perCommit.push(fakeCompletion.calls.length-callsBefore);
    }
    if(c!=='㐷')await new Promise(r=>setTimeout(r,86));
   }
   el.removeEventListener('input',listener,{capture:true});
   return {intervals:times.slice(1).map((t,i)=>t-times[i]),checksDuring:fakeCompletion.checks.length-before,
    callsDuring:fakeCompletion.calls.length-callsBefore,perCommit};
  },idle===0);
  if(idle===0){
   // The synthetic provider deliberately ignores abort. The first eligible
   // edit may start; later edits must not accumulate calls behind it.
   assert.deepEqual(armBurst.perCommit,[0,0,1,1,1,1]);
   assert.equal(armBurst.callsDuring,1);
  }else{
   if(armBurst.intervals.every(x=>x<120))assert.equal(armBurst.checksDuring,0,'75–120ms bursts cannot chatty-check provider');
   assert.equal(armBurst.callsDuring,0);
  }
  await p.waitForFunction(()=>fakeCompletion.calls.length>=1);
  const first=await p.evaluate(()=>{
   const c=fakeCompletion.calls[0];
   return {delay:c.at-c.inputAt,eligible:fakeCompletion.checks[0]-c.inputAt,context:c.ctx};
  });
  assert.deepEqual(first.context,{kind:'工作联系函',prefix:idle===0?'㐲㐳㐴':'㐲㐳㐴㐵㐶㐷'});
  if(idle!==0){
   assert(first.delay>=595,'semantic suggestion early');
   assert(first.eligible>=114||armBurst.intervals.some(x=>x>=120),'semantic eligibility early');
  }
  await p.keyboard.insertText('继续');
  const pending=await p.evaluate(async()=>{
   await new Promise(r=>setTimeout(r,0));
   return {calls:fakeCompletion.calls.length,aborted:fakeCompletion.calls[0].signal.aborted};
  });
  assert.deepEqual(pending,{calls:1,aborted:true});assert(await hint.isHidden());
  await p.evaluate(()=>fakeCompletion.calls[0].resolve('旧建议。'));
  if(idle===0){
   const resumed=await p.evaluate(async()=>{await new Promise(r=>setTimeout(r,0));return fakeCompletion.calls.length});
   assert.equal(resumed,2,'the latest commit must start as soon as the old provider settles');
  }else await p.waitForFunction(()=>fakeCompletion.calls.length>=2);
  assert(await hint.isHidden());
  const next=await p.evaluate(()=>{
   const c=fakeCompletion.calls[1];return {delay:c.at-c.inputAt,context:c.ctx};
  });
  const current='㐲㐳㐴㐵㐶㐷继续';
  assert.deepEqual(next.context,{kind:'工作联系函',prefix:current});
  const second=next.delay;if(idle!==0)assert(second>=595);
  await p.evaluate(()=>fakeCompletion.calls[1].resolve('安全建议。'));await hint.waitFor({state:'visible'});
  assert.equal(await hint.getAttribute('data-candidate-source'),'semantic');assert.match(await hint.innerText(),/安全建议。/);
  assert.equal(await f.inputValue(),current);assert.equal(await p.evaluate(()=>fakeCompletion.calls.length),2);
  await p.evaluate(()=>{fakeCompletion.enabled=false;letterCompletion.providerChanged()});assert(await hint.isHidden());assert.doesNotMatch(await f.inputValue(),/安全建议/);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  return {idle,burst,armBurst,multilineGeometry,firstSemanticDelay:first.delay,firstEligibilityDelay:first.eligible,secondSemanticDelay:second,realModelCalls:0,syntheticProviderCalls:2};
 }finally{await ctx.close()}
}
if(require.main===module)(async()=>{
 const browser=await chromium.launch(launch),results={baseline:[],candidate:[]};
 try{
  if(candidateOnly){
   const {ctx,p,errors,external}=await open(browser,candidate);
   try{
    const metrics=[];
    for(let i=0;i<4;i++)metrics.push(await probe(p,0,'变频恒压供水',/开放术语：机组/));
    assert(metrics.every(m=>m.dispatch==='input-checkpoint'));
    // A listener may prevent this one edit from reaching window. The same
    // candidate and Escape verification must still pass via the real timer.
    await p.evaluate(()=>{
     function stop(e){
      if(e.target.id!=='body'||e.inputType!=='insertText'||!e.data)return;
      document.removeEventListener('input',stop);e.stopPropagation();
     }
     document.addEventListener('input',stop);
    });
    const fallback=await probe(p,0,'现场核查，值守交接清',/开放术语：单/);
    assert.equal(fallback.dispatch,'timer');
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.log(JSON.stringify({candidateOnly:true,metrics,fallback,safety:await safety(browser,candidate,0)}));
   }finally{await ctx.close()}
   return;
  }
  // Accept both historical 120→75 pairs and comparisons to the current 0ms
  // candidate. Infer the baseline from the producing timer, even on versions
  // predating the public localDelay property. Never accept 75 in candidate-only CI.
  const paths={baseline:base,candidate},idles={baseline:null,candidate:null};
  for(let i=0;i<rounds;i++)for(const m of i%2?['candidate','baseline']:['baseline','candidate']){
   const {ctx,p,errors,external}=await open(browser,paths[m]);try{
    const initial=await heap(p),cold=await probe(p,idles[m],'变频恒压供水',/开放术语：机组/),afterCold=await heap(p),warm=[];
    idles[m]??=cold.requestedIdle;
    assert((m==='baseline'?[75,120]:[0,75]).includes(idles[m]),'unexpected '+m+' timer');
    const fixtures=[['现场核查，值守交接清',/开放术语：单/],['请协助明确异常事项的后续处理及反',/常用表达：馈安排。/],['变频恒压供水',/开放术语：机组/]];
    for(let j=0;j<warmRepeats;j++){const [input,expect]=fixtures[j%fixtures.length];warm.push(await probe(p,idles[m],input,expect))}
    results[m].push({initial,afterCold,afterWarm:await heap(p),cold,warm});assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   }finally{await ctx.close()}
  }
  assert(idles.candidate<idles.baseline,'expected a newer scheduling policy for the candidate');
  const summary={};for(const [m,r] of Object.entries(results)){
   const w=r.flatMap(x=>x.warm),edition=r[0].cold.edition;
   assert(r.every(x=>x.cold.edition===edition&&x.warm.every(k=>k.edition===edition)));
   summary[m]={edition,requestedIdle:idles[m],coldFrameP95:p95(r.map(x=>x.cold.eventToFrameMs)),
    warmFrameP95:p95(w.map(x=>x.eventToFrameMs)),initialHeap:median(r.map(x=>x.initial)),afterColdHeap:median(r.map(x=>x.afterCold)),afterWarmHeap:median(r.map(x=>x.afterWarm)),coldMedian:median(r.map(x=>x.cold.eventToHintMs)),coldP95:p95(r.map(x=>x.cold.eventToHintMs)),warmMedian:median(w.map(x=>x.eventToHintMs)),warmP95:p95(w.map(x=>x.eventToHintMs)),handlerP95:p95(w.map(x=>x.handlerMs)),timerP95:p95(w.map(x=>x.actualTimerMs)),scheduleToDOMP95:p95(w.map(x=>x.scheduleToHintMs))};
  }
  assert.equal(summary.baseline.edition,summary.candidate.edition,'compare matching editor builds');
  assert(summary.candidate.initialHeap<=summary.baseline.initialHeap*1.15);assert(summary.candidate.afterWarmHeap<=summary.baseline.afterWarmHeap*1.15);
  assert(summary.candidate.warmMedian<=summary.baseline.warmMedian-20,'no real median latency improvement');
  const safe={baseline:await safety(browser,base,idles.baseline),candidate:await safety(browser,candidate,idles.candidate)};
  console.log(JSON.stringify({rounds,warmRepeats,summary,results,safe,notes:'actual offline Chromium; synthetic composition/provider only; hosted formal gate unchanged'}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
