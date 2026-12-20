'use strict';
require('./hosted-only.cjs');
// Isolated, fictitious offline editors. The browser is the dedicated headless shell
// only. Do not use a GUI executable, a saved profile, an account, or the network.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core'),{createHash}=require('node:crypto');
// Run a named case or all cases. Only the browser process is shared.
// LETTER_HEADLESS_SHELL=... node tests/draft-receipts.cjs dist/LetterAssistant.html marker
const cases={marker,late,other,switch:handoff},selected=process.argv[3];
assert(selected==='all'||Object.hasOwn(cases,selected),'choose marker, late, other, switch or all');
const shell=fs.realpathSync(process.env.LETTER_HEADLESS_SHELL||'missing-headless-shell');
assert(['chrome-headless-shell','headless_shell'].includes(path.basename(shell)));
const app=fs.realpathSync(process.argv[2]);
assert.equal(path.basename(app),'LetterAssistant.html');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'draft-receipt-'));
const sha=createHash('sha256').update(fs.readFileSync(app)).digest('hex');
console.log('editor sha256',sha);
async function runCases(){
 const browser=await chromium.launch({headless:true,executablePath:shell,chromiumSandbox:true,
  timeout:8000,args:['--disable-background-networking','--disable-sync','--disable-breakpad','--no-first-run'],
  env:{PATH:process.env.PATH,HOME:root,CFFIXED_USER_HOME:root,TMPDIR:root+'/'}});
 try{
  const failed=[];
  for(const name of selected==='all'?Object.keys(cases):[selected]){
   console.log('::group::Photo receipts · '+name);
   try{await check(browser,name)}
   catch(error){failed.push(name);console.error(name,error.message.slice(0,380))}
   finally{console.log('::endgroup::')}
  }
  assert.equal(failed.length,0,'Photo receipt cases failed: '+failed.join(', '));
 }finally{await browser.close()}
}

async function check(browser,which){
 const faults=[];
 const context=await browser.newContext({offline:true,acceptDownloads:false,serviceWorkers:'block'});
 try{
  let opened=0;
  const page=async()=>{
   const id=++opened,start=performance.now();
   const timing=phase=>console.log(which,id,phase,Math.round(performance.now()-start),'ms');
   const p=await context.newPage();
   p.setDefaultTimeout(4400);
   p.on('pageerror',e=>faults.push(e.message.slice(0,120)));
   p.on('dialog',d=>{faults.push('unexpected prompt');void d.dismiss()});
   p.on('request',r=>{if(/^(https?|wss?):/i.test(r.url()))faults.push('network request')});
   p.on('websocket',()=>faults.push('websocket'));
   // Keep both original deadlines. Distinguish file transfer and renderer
   // startup from bundled face registration and waiting for a restored draft.
   p.once('framenavigated',()=>timing('committed'));
   p.on('requestfinished',r=>{if(r.isNavigationRequest())timing('document-received')});
   p.once('crash',()=>timing('crashed'));
   p.once('pageerror',()=>timing('script-error'));
   p.on('console',msg=>{
    if(msg.text().startsWith('receipt-startup '))timing(msg.text());
   });
   await p.addInitScript(()=>{
    const log=(phase,at=performance.now())=>console.debug('receipt-startup '+phase+' at '+Math.round(at)+'ms');
    log('renderer');
    document.addEventListener('readystatechange',()=>log(document.readyState));
    new PerformanceObserver(list=>{
     for(const e of list.getEntries())if(e.name.startsWith('la-bundled-'))log(e.name,e.startTime);
    }).observe({type:'mark'});
   });
   p.once('domcontentloaded',()=>timing('dom'));
   timing('navigate');
   await p.goto(pathToFileURL(app).href);
   timing('load');
   await p.waitForFunction(()=>!pending&&document.querySelector('.paper'));
   timing('ready');
   return p;
  };
  const run=async()=>{
   const p=await page();
   const fonts=await p.evaluate(async()=>{
    await document.fonts.ready;
    return Array.from(document.fonts).filter(face=>/^Letter (Fang|Song)$/.test(face.family))
     .map(face=>face.family+'/'+face.status).sort();
   });
   assert.deepEqual(fonts,['Letter Fang/loaded','Letter Song/loaded']);
   await p.evaluate(seed);
   const result=await cases[which](p,page);
   assert.deepEqual(faults,[]);
   fs.writeFileSync(path.join(root,which+'.json'),JSON.stringify({sha,mode:'offline, synthetic, browser storage',result},null,2)+'\n',{flag:'wx'});
   console.log(JSON.stringify(result));
   return result;
  };
  return await Promise.race([run(),new Promise((_,reject)=>setTimeout(()=>reject(Error('12 s wall limit')),12000).unref())]);
 }finally{await context.close()}
}

async function seed(){
 const kind='工作联系函',work=photoDrafts.working(kind);
 const pic=i=>{
  const canvas=document.createElement('canvas'),w=canvas.width=414,h=canvas.height=326;
  const ctx=canvas.getContext('2d'),rgba=ctx.createImageData(w,h);
  let seed=i;
  for(let n=0;n<rgba.data.length;n++)
   rgba.data[n]=n%4===3?255:((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>24);
  ctx.putImageData(rgba,0,0);return {url:canvas.toDataURL('image/png'),w,h};
 };
 const four=[1,2,3,4].map(i=>({kind:'photo',trade:'',drawing:'',place:'',problem:'',advice:'',
  caption:'合成图注'+i,pics:[pic(i)]}));
 const prior=validDraft({...getDraft(),seq:'012',subject:'合成工作稿',to:'合成收文单位',body:'上一版',blocks:four});
 const last='上一版新增的末字甲';
 const next=validDraft({...prior,subject:'合成目标稿',body:'所选原文',
  blocks:four.slice().reverse().map(b=>({...b,caption:'另一组'+b.caption}))});
 if(!photoDrafts.large(prior)||!photoDrafts.large(next))throw Error('expected large drafts');
 const matches=(d,expected)=>d.blocks.length===4&&d.blocks.every((b,i)=>
  b.caption===expected.blocks[i].caption&&b.pics.length===1&&b.pics[0].url===expected.blocks[i].pics[0].url);
 window.confirm=()=>true;
 restore(prior);revision++;remember();await photoDrafts.flush();
 if(revision!==savedRevision)throw Error('first save failed');
 const bytes=prior.blocks.map(b=>photoSource(b.pics[0].url).size);
 if(bytes.some(n=>n<=384*1024))throw Error('expected four original files above the threshold');
 window.fixture={kind,work,prior,last,next,matches,bytes};
}

async function marker(p){
 const x=await p.evaluate(async()=>{
  const {kind,work,prior,last,next,matches,bytes}=window.fixture;
  const prefix='bfwy.photo-drafts.1.active.'+kind,first=photoDrafts.active(kind);
  const errors=[],checkMessages=[],orig=Storage.prototype.setItem;
  let fail=1;
  const type=text=>{$('body').value=text;$('body').dispatchEvent(new Event('input',{bubbles:true}))};
  function status(){return {dirty:revision!==savedRevision,state:$('state').textContent,notice:$('flash').hidden?'':$('flash').textContent}}
  Storage.prototype.setItem=function(k,v){
   if(this===localStorage&&k===prefix&&fail){
    fail--;errors.push('marker denied');throw new DOMException('simulated','QuotaExceededError');
   }
   return orig.apply(this,arguments);
  };
  try{
   type(last);
   const start=performance.now(),onClose=window.letterFinishWrites(),requestMs=performance.now()-start;
   checkMessages.push(await onClose);
   const firstStatus=status(),hidden=await photoDrafts.read(work);
   const pending={...firstStatus,markerUnchanged:photoDrafts.active(kind)===first,
    committed:hidden.body===last&&matches(hidden,prior),input:getDraft().body===last};
   checkMessages.push(await window.letterFinishWrites());
   const retried=status(),marker=photoDrafts.active(kind);
   const result={bytes,requestMs,errors,checkMessages,pending,retried,markerAdvanced:!!marker&&marker!==first};
   if(!result.markerAdvanced)return result;
   const recovered=await photoDrafts.read(work,marker);
   result.recovered=matches(recovered,prior)&&recovered.body===last;
   fail=1;
   if(!projectUI.openLetter(next))throw Error('target refused');
   await photoDrafts.flush();
   const before=await photoDrafts.read('previous:'+kind);
   result.afterSwap={...status(),old:matches(before,prior)&&before.body===last,markerHeld:photoDrafts.active(kind)===marker};
   type(next.body+'下一笔');
   result.closeAfterNewEdit=await window.letterFinishWrites();
   const priorAgain=await photoDrafts.read('previous:'+kind),active=await photoDrafts.read(work,photoDrafts.active(kind));
   result.oldUnchanged=matches(priorAgain,prior)&&priorAgain.body===last;
   result.target=active.body===next.body+'下一笔'&&matches(active,next);
   result.counts=(await photoDrafts.list()).map(h=>[h.id,new Set(h.photos).size]);
   return result;
  }finally{Storage.prototype.setItem=orig}
 });
 assert(x.bytes.length===4&&x.bytes.every(n=>n>384*1024)&&x.requestMs<350);
 assert(x.pending.dirty&&x.pending.committed&&x.pending.markerUnchanged&&x.pending.input);
 assert.match(x.checkMessages[0],/没有完整暂存/);
 assert.equal(x.checkMessages[1],'','retry should publish the matching working draft');
 assert(x.markerAdvanced&&!x.retried.notice&&!x.retried.dirty&&x.recovered);
 assert.deepEqual(x.errors,['marker denied','marker denied']);
 assert(x.afterSwap.dirty&&x.afterSwap.old&&x.afterSwap.markerHeld);
 assert.equal(x.closeAfterNewEdit,'');
 assert(x.oldUnchanged&&x.target&&x.counts.length===2&&x.counts.every(([,n])=>n===4));
 console.log('PASS same window marker retry before close, swap + retry with new edit and original four photos');
 return x;
}

async function late(p){
 const x=await p.evaluate(async()=>{
  const {kind,work,prior,last,next,matches,bytes}=window.fixture;
  const real=filing.transaction,save=photoDrafts.save,events=[],marker=photoDrafts.active(kind);
  let arrived,release;
  const committed=new Promise(ok=>arrived=ok),gate=new Promise(ok=>release=ok);
  const type=s=>{$('body').value=s;$('body').dispatchEvent(new Event('input',{bubbles:true}))};
  let writes=0;
  filing.transaction=async(keys,fn,mode,...args)=>{
   if(mode!=='readwrite'||!keys.includes('heads'))return real(keys,fn,mode,...args);
   const seq=++writes;
   const value=await real(keys,fn,mode,...args);
   events.push('committed/'+seq);
   if(seq===1){arrived();await gate}
   return value;
  };
  photoDrafts.save=(d,...args)=>{
   const seq=d.body===last?1:2;
   events.push('requested/'+seq);
   return save(d,...args).then(r=>{events.push('receipt/'+seq+'/'+r);return r});
  };
  type(last);
  const first=window.letterFinishWrites();
  await committed;
  const beforeRelease={body:(await photoDrafts.read(work)).body,dirty:revision!==savedRevision,markerHeld:photoDrafts.active(kind)===marker};
  type(last+'乙');
  const second=window.letterFinishWrites();
  const again=window.letterFinishWrites();
  const revAtRelease=revision;
  release();
  const oldMessage=await first;
  const afterLate={dirty:revision!==savedRevision,oldMarker:photoDrafts.active(kind)===marker};
  const [newMessage,coalescedMessage]=await Promise.all([second,again]);await photoDrafts.flush();
  const reloaded=await photoDrafts.read(work,photoDrafts.active(kind));
  const current={body:reloaded.body,match:matches(reloaded,prior),revision,savedRevision,revAtRelease};
  return {events,writes,beforeRelease,oldMessage,afterLate,newMessage,coalescedMessage,current};
 });
 assert(x.beforeRelease.dirty&&x.beforeRelease.markerHeld&&x.beforeRelease.body==='上一版新增的末字甲');
 assert.match(x.oldMessage,/又有改动/);
 assert(x.afterLate.dirty&&x.afterLate.oldMarker);
 assert.deepEqual(x.events,['requested/1','committed/1','requested/2','receipt/1/false','committed/2','receipt/2/true']);
 assert.equal(x.writes,2);assert.equal(x.newMessage,'');assert.equal(x.coalescedMessage,'');
 assert.equal(x.current.savedRevision,x.current.revision);assert.equal(x.current.revision,x.current.revAtRelease);
 assert(x.current.match&&x.current.body==='上一版新增的末字甲乙');
 console.log('PASS older receipt cannot acknowledge later typing, duplicate close shares one new write, latest images verified');
 return x;
}

async function handoff(p){
 const x=await p.evaluate(async()=>{
  const {kind,work,prior,last,next,matches,bytes}=window.fixture;
  await photoDrafts.save(next,'虚构的四图目标稿',true);
  await photoDrafts.flush();
  $('shelfButton').click();
  const selected=()=>[...$('shelfList').querySelectorAll('li')].find(x=>x.querySelector('b').textContent==='虚构的四图目标稿');
  for(let n=0;!selected()&&n<100;n++)await new Promise(ok=>setTimeout(ok,8));
  if(!selected())throw Error('missing synthetic record');
  const save=photoDrafts.save,mark=photoDrafts.willReplace,events=[];
  photoDrafts.save=(d,...args)=>{
   const item=d.body===last?'last-key':'target';
   events.push('submit/'+item);
   return save(d,...args).then(ok=>{events.push((ok?'commit/':'skip/')+item);return ok});
  };
  photoDrafts.willReplace=k=>{events.push('willReplace');return mark(k)};
  $('body').value=last;
  $('body').dispatchEvent(new Event('input',{bubbles:true}));
  const pre={revision,savedRevision};
  const tx=filing.transaction;
  let aborted=0;
  filing.transaction=(keys,body,mode,...args)=>{
   if(mode==='readwrite'&&keys.includes('heads')){
    aborted++;events.push('abort');
    return tx(keys,store=>store('heads').transaction.abort(),mode,...args);
   }
   return tx(keys,body,mode,...args);
  };
  const now=performance.now();
  const opening=selected().querySelector('button').onclick();
  const requestedMs=Math.round((performance.now()-now)*10)/10;
  await opening;await photoDrafts.flush();
  const blocked={events:events.slice(),aborted,sameBody:getDraft().body===last,
   unchangedPhotos:matches(getDraft(),prior),dirty:revision!==savedRevision,
   panelOpen:!$('draftShelf').hidden,warning:$('shelfNote').textContent};
  if(!blocked.panelOpen||!blocked.dirty)throw Error('switched before a positive receipt');
  filing.transaction=tx;events.length=0;
  await selected().querySelector('button').onclick();await photoDrafts.flush();
  const heads=await photoDrafts.list(),previous=heads.find(h=>h.previous&&h.kind===kind);
  const old=previous&&await photoDrafts.read(previous.id,previous.revision);
  const active=await photoDrafts.read(work,photoDrafts.active(kind));
  return {bytes,pre,blocked,requestedMs,events,retainedLast:old?.body===last,priorPhotosAndCaptions:!!old&&matches(old,prior),
   targetRead:active.body===next.body&&matches(active,next),uniqueOriginals:new Set(heads.flatMap(h=>h.photos)).size,
   activeVersion:revision,storedVersion:savedRevision,shelfClosed:$('draftShelf').hidden};
 });
 assert(x.bytes.length===4&&x.bytes.every(size=>size>384*1024));
 assert(x.pre.savedRevision<x.pre.revision&&x.requestedMs<350);
 assert.deepEqual(x.blocked.events,['submit/last-key','abort']);
 assert(x.blocked.aborted===1&&x.blocked.sameBody&&x.blocked.unchangedPhotos&&x.blocked.dirty&&x.blocked.panelOpen);
 assert.match(x.blocked.warning,/最新修改未能暂存/);
 assert(x.retainedLast&&x.priorPhotosAndCaptions&&x.targetRead&&x.shelfClosed);
 assert.equal(x.activeVersion,x.storedVersion);assert.equal(x.uniqueOriginals,4);
 assert.deepEqual(x.events,['submit/last-key','commit/last-key','willReplace','submit/target','commit/target']);
 console.log('PASS previous text, original photos, captions and chosen draft read from IndexedDB');
 return x;
}

async function other(a,page){
 const b=await page();
 await b.waitForFunction(()=>!pending&&blocks.length===4);
 const input=async(p,body,fail=false)=>p.evaluate(async({body,fail})=>{
  const old=Storage.prototype.setItem;
  let denied=0;
  try{
   if(fail)Storage.prototype.setItem=function(k,v){
    if(k==='bfwy.photo-drafts.1.active.工作联系函'){
     denied++;throw new DOMException('injected','QuotaExceededError');
    }
    return old.apply(this,arguments);
   };
   if(body){$('body').value=body;$('body').dispatchEvent(new Event('input',{bubbles:true}))}
   const msg=await window.letterFinishWrites();
   return {denied,msg,dirty:revision!==savedRevision,input:getDraft().body,reason:$('flash').hidden?'':$('flash').textContent,
    stored:(await photoDrafts.read('work:工作联系函')).body};
  }finally{Storage.prototype.setItem=old}
 },{body,fail});
 const fault=await input(a,'本窗未标记',true);
 const refused=await input(b,'另一窗不能挤掉已写入的稿');
 const retry=await input(a,null);
 const stale=await input(b,'发布后不能覆盖');
 const fresh=await page();
 await fresh.waitForFunction(()=>!pending&&blocks.length===4);
 const reopened=await fresh.evaluate(()=>({body:getDraft().body,captions:getDraft().blocks.map(x=>x.caption)}));
 const success=await input(fresh,'新打开窗口的修改');
 const blocked=await input(a,'旧窗口还想写');
 const photos=await a.evaluate(async()=>{
  const {kind,work,prior,matches}=window.fixture;
  const d=await photoDrafts.read(work,photoDrafts.active(kind));
  return matches(d,prior);
 });
 const x={fault,refused,retry,stale,reopened,success,blocked,photos};
 assert.equal(x.fault.denied,1);assert(x.fault.dirty&&x.fault.stored==='本窗未标记');
 for(const k of ['refused','stale','blocked']){
  const v=x[k];assert(v.dirty&&v.input!==v.stored);assert.match(v.msg,/没有完整暂存/);assert.match(v.reason,/其他窗口/);
 }
 assert.equal(x.refused.stored,x.fault.input);
 assert(!x.retry.dirty&&!x.retry.msg&&!x.retry.reason&&x.stale.stored===x.retry.input&&x.reopened.body===x.retry.input);
 assert(!x.success.dirty&&!x.success.msg&&x.blocked.stored===x.success.input&&x.photos);
 console.log('PASS real isolated pages, unpublished head protected, own retry, reopened writer wins over stale editing');
 return x;
}

runCases().catch(e=>{console.error(e.message.slice(0,380));process.exitCode=1});
