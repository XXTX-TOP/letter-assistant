'use strict';
// Actual offline browser latency and safety experiment. No real model,
// user draft, network, or system IME is accessed. Synthetic IME events are
// explicitly reported as synthetic, not a human Pinyin typing claim.
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const candidateOnly=process.argv[2]==='--candidate-only';
const [base,candidate,roundsArg='6',warmArg='6']=candidateOnly?[null,process.argv[3]]:process.argv.slice(2);
const rounds=Number(roundsArg),warmRepeats=Number(warmArg);
assert((candidateOnly||base)&&candidate&&Number.isSafeInteger(rounds)&&rounds>=3&&Number.isSafeInteger(warmRepeats)&&warmRepeats>=1);
const launch={headless:true};if(process.env.LETTER_GENERAL_TEST_CHROMIUM){launch.executablePath=process.env.LETTER_GENERAL_TEST_CHROMIUM;launch.args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']}else launch.channel='chrome';
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)],p95=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length*.95)];
async function open(browser,file){
 const ctx=await browser.newContext({offline:true,viewport:{width:1420,height:960}}),p=await ctx.newPage(),errors=[],external=[];
 await p.addInitScript(()=>{
  const native=window.setTimeout.bind(window);
  window.setTimeout=function(cb,delay,...args){const capture=window.__latencyCapture;if(Array.isArray(capture)&&[75,120,45,480].includes(delay)&&typeof cb==='function'){
   const rec={delay,registered:performance.now(),fired:null};capture.push(rec);
   return native(function(...a){rec.fired=performance.now();return Reflect.apply(cb,this,a)},delay,...args)
  }return native(cb,delay,...args)};
 });
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))external.push('external')});p.on('dialog',d=>d.accept());
 await p.goto(pathToFileURL(path.resolve(file)).href);
 await p.evaluate(async()=>{await songReady;await document.fonts.ready;restore({...defaults(),org:'虚构甲单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',subject:'虚构提示延迟验收',date:'2027-02-03',signDate:'2027-02-03',seq:'007',embed:false});render()});
 return {ctx,p,errors,external};
}
async function heap(p){
 const c=await p.context().newCDPSession(p);try{await c.send('HeapProfiler.collectGarbage');await c.send('HeapProfiler.collectGarbage');return (await c.send('Runtime.getHeapUsage')).usedSize}finally{await c.detach()}
}
async function probe(p,idle,input,expected){
 const f=p.locator('#body'),hint=p.locator('#body+.letterCompletion');await f.fill('');await f.focus();
 await p.evaluate(expectedIdle=>{
  window.__latencyCapture=[];window.__latencyPromise=new Promise((resolve,reject)=>{
   let start=null,sync=null,done=false;
   const field=document.getElementById('body');
   field.addEventListener('input',()=>{start=performance.now();queueMicrotask(()=>{sync=performance.now()-start})},{capture:true,once:true});
   const timeout=setTimeout(()=>{observer.disconnect();reject(Error('timed out waiting actual candidate'))},5000);
   const observer=new MutationObserver(()=>{
    const h=document.querySelector('#body+.letterCompletion');
    if(start===null||done||!h||h.hidden||!h.dataset.candidateSource)return;
    const t=window.__latencyCapture.filter(x=>x.delay===expectedIdle&&x.fired!==null).at(-1);
    if(!t)return;
    done=true;clearTimeout(timeout);observer.disconnect();const now=performance.now();window.__latencyCapture=null;
    resolve({eventToHintMs:now-start,handlerMs:sync??0,requestedIdle:t.delay,actualTimerMs:t.fired-t.registered,scheduleToHintMs:now-t.fired});
   });observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','data-candidate-source']});
  });
 },idle);
 await p.keyboard.insertText(input);const r=await p.evaluate(()=>window.__latencyPromise);
 assert.equal(r.requestedIdle,idle);assert.match(await hint.innerText(),expected);assert.equal(await f.inputValue(),input);
 await p.keyboard.press('Escape');return r;
}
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
  const burst=await p.evaluate(async()=>{
   const el=document.getElementById('body'),times=[],visible=[];
   const listener=()=>times.push(performance.now());el.addEventListener('input',listener,{capture:true});
   const o=new MutationObserver(()=>{const h=document.querySelector('#body+.letterCompletion');if(h&&!h.hidden)visible.push({at:performance.now(),text:el.value})});
   o.observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','data-candidate-source']});
   for(const c of '变频恒压供水'){if(!document.execCommand('insertText',false,c))throw Error('native insert unavailable');await new Promise(r=>setTimeout(r,22))}
   el.removeEventListener('input',listener,{capture:true});o.disconnect();
   return {intervals:times.slice(1).map((t,i)=>t-times[i]),visible};
  });
  if(burst.intervals.every(x=>x<idle))assert(burst.visible.every(x=>x.text==='变频恒压供水'),'no transient hint in fast committed burst');
  await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/开放术语：机组/);
  await p.waitForTimeout(650);
  assert.equal(await p.evaluate(()=>fakeCompletion.calls.length),0);if(burst.intervals.every(x=>x<120))assert.equal(await p.evaluate(()=>fakeCompletion.checks.length),0);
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
  // strip requirement. The integrated 75ms candidate includes #54's actual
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
  // Real focusout during a semantic pending window prevents a model call.
  await type('㐲㐳㐴㐵');await p.waitForTimeout(100);await p.locator('#subject').focus();await p.waitForTimeout(650);assert.equal(await p.evaluate(()=>fakeCompletion.calls.length),0);assert(await hint.isHidden());
  await p.evaluate(()=>{fakeCompletion.checks=[]});
  // Unknown synthetic Han committed in pauses that normally fit 75–120ms.
  await f.fill('');await f.focus();
  const armBurst=await p.evaluate(async()=>{
   const el=document.getElementById('body'),times=[];const before=fakeCompletion.checks.length;
   const listener=()=>times.push(performance.now());el.addEventListener('input',listener,{capture:true});
   const callsBefore=fakeCompletion.calls.length;
   for(const c of '㐲㐳㐴㐵㐶㐷'){if(!document.execCommand('insertText',false,c))throw Error('native insert unavailable');if(c!=='㐷')await new Promise(r=>setTimeout(r,86))}
   el.removeEventListener('input',listener,{capture:true});return {intervals:times.slice(1).map((t,i)=>t-times[i]),checksDuring:fakeCompletion.checks.length-before,callsDuring:fakeCompletion.calls.length-callsBefore};
  });
  if(armBurst.intervals.every(x=>x<120))assert.equal(armBurst.checksDuring,0,'75–120ms bursts cannot chatty-check provider');
  assert.equal(armBurst.callsDuring,0);
  await p.waitForFunction(()=>fakeCompletion.calls.length===1);
  const first=await p.evaluate(()=>({delay:fakeCompletion.calls[0].at-fakeCompletion.calls[0].inputAt,eligible:fakeCompletion.checks[0]-fakeCompletion.calls[0].inputAt,keys:Object.keys(fakeCompletion.calls[0].ctx).sort()}));
  assert(first.delay>=595,'semantic suggestion early');assert(first.eligible>=114||armBurst.intervals.some(x=>x>=120),'semantic eligibility early');assert.deepEqual(first.keys,['kind','prefix']);
  await p.keyboard.insertText('继续');assert(await p.evaluate(()=>fakeCompletion.calls[0].signal.aborted));
  await p.evaluate(()=>fakeCompletion.calls[0].resolve('旧建议。'));await hint.waitFor({state:'hidden'});
  await p.waitForFunction(()=>fakeCompletion.calls.length===2);
  const second=await p.evaluate(()=>fakeCompletion.calls[1].at-fakeCompletion.calls[1].inputAt);assert(second>=595);
  await p.evaluate(()=>fakeCompletion.calls[1].resolve('安全建议。'));await hint.waitFor({state:'visible'});assert.equal(await hint.getAttribute('data-candidate-source'),'semantic');
  await p.evaluate(()=>{fakeCompletion.enabled=false;letterCompletion.providerChanged()});assert(await hint.isHidden());assert.doesNotMatch(await f.inputValue(),/安全建议/);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  return {idle,burst,armBurst,multilineGeometry,firstSemanticDelay:first.delay,firstEligibilityDelay:first.eligible,secondSemanticDelay:second,realModelCalls:0,syntheticProviderCalls:2};
 }finally{await ctx.close()}
}
(async()=>{
 const browser=await chromium.launch(launch),results={baseline:[],candidate:[]};
 try{
  if(candidateOnly){const {ctx,p,errors,external}=await open(browser,candidate);try{const metrics=[];for(let i=0;i<4;i++)metrics.push(await probe(p,75,'变频恒压供水',/开放术语：机组/));assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log(JSON.stringify({candidateOnly:true,metrics,safety:await safety(browser,candidate,75)}));}finally{await ctx.close()}return}
  const paths={baseline:base,candidate},idles={baseline:120,candidate:75};
  for(let i=0;i<rounds;i++)for(const m of i%2?['candidate','baseline']:['baseline','candidate']){
   const {ctx,p,errors,external}=await open(browser,paths[m]);try{
    const initial=await heap(p),cold=await probe(p,idles[m],'变频恒压供水',/开放术语：机组/),afterCold=await heap(p),warm=[];
    const fixtures=[['现场核查，值守交接清',/开放术语：单/],['请协助明确异常事项的后续处理及反',/常用表达：馈安排。/],['变频恒压供水',/开放术语：机组/]];
    for(let j=0;j<warmRepeats;j++){const [input,expect]=fixtures[j%fixtures.length];warm.push(await probe(p,idles[m],input,expect))}
    results[m].push({initial,afterCold,afterWarm:await heap(p),cold,warm});assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   }finally{await ctx.close()}
  }
  const summary={};for(const [m,r] of Object.entries(results)){
   const w=r.flatMap(x=>x.warm);summary[m]={initialHeap:median(r.map(x=>x.initial)),afterColdHeap:median(r.map(x=>x.afterCold)),afterWarmHeap:median(r.map(x=>x.afterWarm)),coldMedian:median(r.map(x=>x.cold.eventToHintMs)),coldP95:p95(r.map(x=>x.cold.eventToHintMs)),warmMedian:median(w.map(x=>x.eventToHintMs)),warmP95:p95(w.map(x=>x.eventToHintMs)),handlerP95:p95(w.map(x=>x.handlerMs)),timerP95:p95(w.map(x=>x.actualTimerMs)),scheduleToDOMP95:p95(w.map(x=>x.scheduleToHintMs))};
  }
  assert(summary.candidate.initialHeap<=summary.baseline.initialHeap*1.15);assert(summary.candidate.afterWarmHeap<=summary.baseline.afterWarmHeap*1.15);
  assert(summary.candidate.warmMedian<=summary.baseline.warmMedian-20,'no real median latency improvement');
  const safe={baseline:await safety(browser,base,120),candidate:await safety(browser,candidate,75)};
  console.log(JSON.stringify({rounds,warmRepeats,summary,results,safe,notes:'actual offline Chromium; synthetic composition/provider only; hosted formal gate unchanged'}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
