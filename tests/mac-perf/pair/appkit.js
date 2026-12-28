// Async function body for PreviewProbe.swift. The caller prepends pairConfig.
// Only the disposable WKWebView responder may supply keystrokes. A frame is
// the first rAF callback after the matching DOM mutation, not a display scan.
const driver=window.webkit?.messageHandlers?.fixtureInput;
let stage='setup';
try {
function check(ok,reason){if(!ok)throw Error(stage+' '+reason)}
check(hosted&&driver,'missing isolated AppKit responder');
const {pages:targets,samples,warmup,burst}=pairConfig;
check(Array.isArray(targets)&&targets.length&&targets.every(n=>[1,10,50,100].includes(n))&&
 new Set(targets).size===targets.length&&[samples,warmup,burst].every(n=>Number.isSafeInteger(n)&&n>=0)&&samples>0,
 'invalid pair configuration');
const report={schema:1,cases:[],bursts:[],input:'AppKit NSTextInputClient',systemIME:null,physicalDisplay:null,
 timing:{unit:'ms',dispatch:'postMessage plain or commit',input:'trusted input matching the edit',
 confirm:'trusted compositionend',DOM:'matching preview MutationObserver',frame:'next requestAnimationFrame callback'}};
const now=()=>performance.now(),tick=()=>new Promise(ok=>requestAnimationFrame(ok));
const input=$('body'),paper=$('sheets');
await songReady;
await document.fonts.ready;
// Observed resolution only. Do not round timings or replace zeros with an
// assumed minimum tick, even when the host deliberately coarsens the clock.
report.clockMinMs=null;
for(let i=0,prev=now();i<4096;i++){
 const stamp=now();
 if(stamp>prev)report.clockMinMs=Math.min(report.clockMinMs??Infinity,stamp-prev);
 prev=stamp;
}

// Calibrate using actual paper frames, not estimated pages or the page label.
// Short insertion rows keep 22 consecutive additions on one line. The rest
// of the fixture retains distinct paragraphs for suffix/offset verification.
function fixture(pages){
 let n=pages===1?6:28*pages-30;
 for(let i=0;i<6;i++){
  const lines=Array.from({length:n},(_,j)=>'第'+(j+1)+'项现场复检记录。');
  lines[Math.floor(n/2)]='中段';
  lines[n-1]='末段';
  const body=lines.join('\n');
  check(body.length+Math.max(samples+warmup+2,burst)<=input.maxLength,'fixture too long');
  const draft={subject:'合成核对',to:'虚构单位',org:'模拟单位',branch:'测试组',date:'2026-01-02',
   closing:'特此函告。',seq:'1',body,blocks:[],embed:false};
  restore(draft);
  const actual=paper.childElementCount;
  if(actual===pages)return {draft,paragraphs:n};
  const stride=paper.children[2]?.querySelectorAll('[data-offset]').length||1;
  n=Math.max(3,n+(pages-actual)*stride);
 }
 throw Error(stage+' cannot reach exact page count');
}
async function setup(f,pages,position){
 input.blur();
 restore(f.draft);
 const initial=getDraft(),identity=letterIdentity,source=f.draft.body;
 check(initial.body===source&&paper.childElementCount===pages&&paper.querySelectorAll('article.paper').length===pages,
  'initial layout');
 // Anchor on the actual rendered page. Insertion in the middle moves all
 // subsequent UTF-16 offsets, including those on the same page.
 const middle=position==='middle',offset=middle?source.indexOf('中段'):source.length-2;
 const row=paper.querySelector('[data-offset="'+offset+'"]');
 const index=Array.from(paper.children).findIndex(frame=>frame.contains(row));
 check(index>=0&&row.textContent===(middle?'中段':'末段'),'missing anchor');
 const at=offset+(middle?1:2);
 input.focus({preventScroll:true});
 input.setSelectionRange(at,at);
 await tick();await tick();
 const ctx={initial,identity,pages,position,at,offset,index,expected:source,caret:at};
 verifyInput(ctx);
 return ctx;
}
function verifyInput(ctx){
 check(input===$('body')&&input===document.activeElement&&letterIdentity===ctx.identity,'focus or draft changed');
 check(input.value===ctx.expected&&input.selectionStart===ctx.caret&&input.selectionEnd===ctx.caret,'input or caret drift');
}
function paperMatches(ctx){
 // The renderer can split long paragraphs across sheets. Newlines are
 // represented by gaps between offsets, never by paragraph text.
 let cursor=0;
 for(const row of paper.querySelectorAll('[data-offset]')){
  const at=Number(row.dataset.offset),line=row.textContent;
  if(at!==cursor&&!(at===cursor+1&&ctx.expected[cursor]==='\n'))return false;
  if(!line||line.includes('\n')||!ctx.expected.startsWith(line,at))return false;
  cursor=at+line.length;
 }
 return cursor===ctx.expected.length;
}
function lineMatches(ctx,expected){
 const node=paper.children[ctx.index]?.querySelector('[data-offset="'+ctx.offset+'"]');
 return node?.textContent===expected;
}
// Same observation boundaries as tests/mac-perf/appkit.js. Start input timing
// before reading the value. Never count a DOM repair event as native input.
async function edit(ctx,mode,count=1){
 const composing=mode==='composition',rapid=mode==='burst',at=ctx.caret;
 const before=ctx.expected,left=before.slice(0,at),right=before.slice(at);
 const expected=left+(composing?'家':'甲').repeat(count)+right;
 const line=text=>{
  const end=text.indexOf('\n',ctx.offset);
  return text.slice(ctx.offset,end<0?text.length:end);
 };
 const prior=line(before),next=line(expected);
 let start,arrived,confirmed,painted,starts=0,ends=0,events=0,marked=false,leaked=false;
 await new Promise((resolve,reject)=>{
  function begin(e){if(e.isTrusted)starts++}
  function end(e){if(e.isTrusted){ends++;confirmed=now()}}
  function onInput(e){
   if(!e.isTrusted)return;
   const stamp=now();
   if(composing&&!marked){
    if(input.value===left+'jia'+right){
     marked=true;
     queueMicrotask(()=>{
      if(starts!==1||ends!==0||getDraft().body!==before||!lineMatches(ctx,prior)){
       finish('marked text leaked or session missing');return;
      }
      start=now();
      driver.postMessage('commit');
     });
    }
    return;
   }
   if(rapid&&++events!==count)return;
   if(arrived===undefined&&input.value===expected)arrived=stamp;
  }
  const observer=new MutationObserver(()=>{
   if(composing&&confirmed===undefined&&!lineMatches(ctx,prior))leaked=true;
   if(arrived===undefined)return;
   const matched=rapid?paperMatches({...ctx,expected}):lineMatches(ctx,next);
   if(!matched)return;
   painted=now();
   finish();
  });
  function finish(error){
   observer.disconnect();clearTimeout(timer);
   input.removeEventListener('compositionstart',begin,true);
   input.removeEventListener('compositionend',end,true);
   input.removeEventListener('input',onInput,true);
   if(error)reject(Error(stage+' '+error));else resolve();
  }
  const timer=setTimeout(()=>finish(arrived===undefined?'missing trusted input':'missing preview'),rapid?15000:5000);
  observer.observe(paper,{subtree:true,characterData:true,childList:true});
  input.addEventListener('compositionstart',begin,true);
  input.addEventListener('compositionend',end,true);
  input.addEventListener('input',onInput,true);
  start=now();
  if(composing)driver.postMessage('mark');
  else for(let i=0;i<count;i++)driver.postMessage('plain');
 });
 await tick();
 const frame=now();
 check(confirmed===undefined||confirmed>=start,'confirmation preceded dispatch');
 check(!leaked&&starts===Number(composing)&&ends===Number(composing),'composition lifecycle');
 check(!rapid||events===count,'burst event count');
 ctx.expected=expected;ctx.caret+=count;
 verifyInput(ctx);
 check(rapid||paper.childElementCount===ctx.pages&&lineMatches(ctx,next),'page or row drift');
 const result={dispatchToInput:arrived-start,dispatchToFrame:frame-start,inputToDOM:painted-arrived,inputToFrame:frame-arrived};
 if(composing){
  check(marked&&confirmed<=painted,'composition order');
  result.confirmToDOM=painted-confirmed;
  result.confirmToFrame=frame-confirmed;
  // Existing page-relative stamps only. No new clock reads in the edit path.
  if(ctx.pages===50&&ctx.position==='end')result.eventMs=[start,arrived,confirmed,painted,frame];
 }
 return result;
}
async function verify(ctx){
 // Wait for the application's own text autosave in the nonpersistent store.
 // No forced flush, synthetic input or manual save before checking the result.
 const until=now()+4000;
 while(savedRevision!==revision){check(now()<until,'autosave timeout');await tick()}
 await tick();
 verifyInput(ctx);
 const wanted=JSON.stringify({...ctx.initial,body:ctx.expected});
 check(JSON.stringify(getDraft())===wanted&&localStorage.getItem(KEY)===wanted,'draft readback');
 check(paperMatches(ctx),'preview text or offset drift');
 const markup=paper.innerHTML,count=$('count').textContent,pagesAfter=paper.childElementCount;
 // Discard the DOM as well as the pagination plan so the oracle cannot
 // reuse a stale frame whose cached markup still matches a fresh layout.
 resetMetrics();paper.replaceChildren();render();
 check(markup===paper.innerHTML&&count===$('count').textContent&&paperMatches(ctx),'full layout mismatch');
 verifyInput(ctx);
 return {fullMatch:true,previewMatch:true,draftMatch:true,caretMatch:true,pagesAfter,editPage:ctx.index+1};
}
// Only the separate diagnostic invocation opts into this branch.
// The paired timing run never installs a listener or wraps a render.
if(pairConfig.stages===true){
 const rows=await inputStages({input,now,tick,fixture,setup,edit,verify,check,verifyInput,
  samples,warmup,setStage:label=>{stage=label}});
 // Recheck the unwrapped product, independent of the single-input samples.
 // Neither a burst nor a marked-text commit may lose a character or a page.
 const controls=[];
 input.blur();
 const f=fixture(100);
 for(const [mode,count] of [['burst',20],['composition',1]]){
  stage='100p '+mode;
  const ctx=await setup(f,100,'end');
  await edit(ctx,mode,count);
  const proof=await verify(ctx);
  check(proof.pagesAfter===100,'physical page count changed');
  controls.push({mode,count,...proof});
 }
 return JSON.stringify({schema:2,observations:rows,controls,...probeClock(now)});
}
for(const pages of targets){
 stage=pages+'p fixture';
 input.blur();
 const f=fixture(pages);
 for(const position of ['end','middle'])for(const mode of ['plain','composition']){
  const label=pages+'p '+position+' '+mode;
  stage=label;
  const ctx=await setup(f,pages,position),rows=[];
  for(let i=0;i<warmup+samples;i++){
   stage=label+' edit '+(i+1);
   const sample=await edit(ctx,mode);
   if(i>=warmup)rows.push(sample);
  }
  const proof=await verify(ctx);
  check(proof.pagesAfter===pages,'physical page count changed');
  report.cases.push({pages,position,mode,paragraphs:f.paragraphs,samples:rows,...proof});
 }
 if(burst){
  stage=pages+'p burst';
  const ctx=await setup(f,pages,'end');
  const timing=await edit(ctx,'burst',burst);
  report.bursts.push({pages,count:burst,...timing,...await verify(ctx)});
 }
}
// Same page, same performance.now() as the events. Bound reads even if
// the clock never advances. This runs after all edits and correctness checks.
function probeClock(read){
 const clockStepsMs=[];
 let prev=read(),clockReads=0;
 while(clockReads<131072&&clockStepsMs.length<8){
  const stamp=read();
  clockReads++;
  if(stamp!==prev)clockStepsMs.push(stamp-prev);
  prev=stamp;
 }
 return {clockReads,clockStepsMs};
}
Object.assign(report,probeClock(now));
return JSON.stringify(report);

} catch (error) {
 // Map only the built-in checks to numbers. Never forward arbitrary JS errors.
 const checks=['missing isolated AppKit responder','invalid pair configuration',
  'fixture too long','cannot reach exact page count','initial layout','missing anchor',
  'focus or draft changed','input or caret drift','marked text leaked or session missing',
  'missing trusted input','missing preview','confirmation preceded dispatch','composition lifecycle',
  'burst event count','page or row drift','composition order','autosave timeout','draft readback',
  'preview text or offset drift','full layout mismatch','physical page count changed',
  'stage counts','stage order'];
 const id=checks.findIndex(key=>error?.message===stage+' '+key)+1;
 return JSON.stringify({failure:true,checkId:id,stage:stage.split(' ')[0]});
}
