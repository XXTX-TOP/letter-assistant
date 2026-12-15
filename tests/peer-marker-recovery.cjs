'use strict';
// PEER-2. One offline targeted case per invocation. The two pages share real browser
// storage, but the incoming invitation and its four original PNGs never leave the process.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const mode=process.argv[2];
assert(['retry','conflict','cancel','late'].includes(mode),'pick one: retry | conflict | cancel | late');
const html=path.resolve(process.argv[3]||'dist/macos/LetterAssistant.html');
const exe=process.env.PEER_HEADLESS;
if(exe)assert(/^chrome[-_]headless[-_]shell(\.exe)?$/.test(path.basename(exe)),'PEER_HEADLESS must be an isolated headless shell');
const evidence={mode,htmlSha256:createHash('sha256').update(readFileSync(html)).digest('hex'),errors:[]};
function stubBridge(){
 const t=window.trial={out:[],confirmations:[],writes:[],external:[],denied:0,pointer:'bfwy.photo-drafts.1.active.工作联系函'};
 window.addEventListener('storage',e=>{
  if(e.key===t.pointer||e.key===KEY)t.external.push(e.key===KEY?'text':'pointer');
 });
 window.webkit={messageHandlers:{letterPeer:{async postMessage(value){
  const frame=JSON.parse(value);
  t.out.push([frame.cmd,frame.serial??null]);
  if(frame.cmd==='fetch'){
   const packet=t.chunks.find(x=>x.key===frame.key&&x.offset===frame.offset);
   if(!packet)throw Error('missing synthetic photo chunk');
   queueMicrotask(()=>letterPeers.receive(JSON.stringify({...packet,event:'chunk'})));
  }
  return true;
 }}}};
 window.confirm=message=>{
  const step=message.includes('尚未打开的带图联系函')?'hidden':message.includes('接收并核验照片')?'photos':
    message.includes('打开对方共享')?'open':'other';
  t.confirmations.push(step);
  return !(t.cancel&&step==='hidden');
 };
 const put=Storage.prototype.setItem;
 Storage.prototype.setItem=function(key,value){
  if(this===localStorage&&key===t.pointer){
   if(t.denyOnce){
    t.denyOnce=false;t.denied++;t.writes.push('reject-marker');
    throw new DOMException('synthetic one-shot marker failure','QuotaExceededError');
   }
   t.writes.push('write-marker');
  }
  return put.apply(this,arguments);
 };
 // Distinct, deterministic source bytes. Never load an image from disk or a remote URL.
 t.letter=label=>{
  const draft={...defaults(),version:1,level:'普通',sync:true,embed:true,to:'测试接收方',org:'合成单位',
   branch:'合成部门',date:'2026-01-01',signDate:'2026-01-01',subject:'样稿-'+label,body:'正文-'+label,blocks:[]};
  if(label==='C')return draft;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=192;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(192,192);
  let seed=label==='A'?931:469;
  for(let j=1;j<=4;j++){
   for(let k=0;k<pixels.data.length;k++)pixels.data[k]=k%4===3?255:(seed=Math.imul(seed,1664525)+1013904223|0)>>>24;
   ctx.putImageData(pixels,0,0);
   draft.blocks.push({kind:'photo',trade:'',place:'',drawing:'',advice:'',problem:'',caption:label+'-'+j,
    pics:[{w:192,h:192,url:canvas.toDataURL('image/png')}]});
  }
  if(!photoDrafts.large(draft))throw Error('synthetic draft below photo threshold');
  return draft;
 };
 t.fingerprint=async draft=>{
  const photos=[];
  for(const b of draft.blocks)for(const p of b.pics)photos.push([b.caption,await filing.digest(photoSource(p.url))]);
  return {subject:draft.subject,body:draft.body,photos};
 };
 t.read=async()=>{
  await photoDrafts.flush();
  const rows=(await photoDrafts.list()).filter(h=>h.kind==='工作联系函');
  const data={};
  for(const h of rows){
   const doc=await photoDrafts.read(h.id,h.revision);
   data[h.previous?'old':h.pinned?'pin':'work']={revision:h.revision,doc:await t.fingerprint(doc)};
  }
  return {rows:data,active:photoDrafts.active('工作联系函'),view:await t.fingerprint(getDraft()),
    kind:projectUI.kind,saved:savedRevision===revision,local:$('state').textContent,flash:$('flash').textContent,
    confirmations:t.confirmations,commands:t.out,writes:t.writes,denied:t.denied,external:t.external};
 };
}
async function page(context){
 const p=await context.newPage();
 p.on('pageerror',e=>evidence.errors.push(e.message));
 p.on('dialog',d=>{evidence.errors.push('unexpected dialog');d.dismiss()});
 p.setDefaultTimeout(7000);
 await p.goto(pathToFileURL(html).href);
 await p.waitForFunction(()=>window.letterPeers&&window.letterFinishWrites&&!pending&&document.querySelector('.paper'));
 return p;
}
async function seed(p){
 const old=await p.evaluate(async()=>{
  const d=trial.letter('A');
  if(!await photoDrafts.save(d,'测试旧稿'))throw Error('seed refused');
  await photoDrafts.flush();
  const n=projectDocs.blank('通知');
  n.title='关于测试的通知';n.body='通知未变';n.issuer='合成单位';
  if(!projectUI.choose('通知',n))throw Error('notification refused');
  return trial.fingerprint(d);
 });
 assert.equal(new Set(old.photos.map(x=>x[1])).size,4);
 await p.reload();
 await p.waitForFunction(()=>!pending&&projectUI.kind==='通知'&&window.letterPeers);
 const boot=await p.evaluate(()=>[projectUI.get().body,revision,getDraft().blocks.length,!!photoDrafts.active('工作联系函')]);
 assert.deepEqual(boot,['通知未变',0,0,true]);return old;
}
async function deliver(p){
 const incoming=await p.evaluate(async mode=>{
  const d=trial.letter('B'),frames=[];
  await roomPhotos(async frame=>frames.push(frame),()=>{},()=>{},()=>{}).host({cmd:'host'},d);
  trial.chunks=frames.slice(1);
  trial.packet={event:'draft',draft:frames[0].draft,serial:0,seen:'view-B',rev:1};
  trial.cancel=mode==='cancel';trial.denyOnce=mode==='retry'||mode==='conflict';
  if(mode==='late'){
   // Hold only the acknowledgement of the first genuine photo save, after its transaction.
   const real=photoDrafts.save;
   photoDrafts.save=(...args)=>{
    photoDrafts.save=real;
    return real(...args).then(ok=>new Promise(resolve=>{trial.release=()=>resolve(ok)}));
   };
  }
  $('peerName').value='合成接收端';await $('peerBrowse').onclick();
  const self={id:'b'.repeat(64),name:'乙'},people=[{id:'a'.repeat(64),host:true,name:'甲'},self];
  letterPeers.receive(JSON.stringify({event:'status',phase:'online',mode:'guest',self,people,rev:1,rooms:[],room:'SYN',
    in:0,out:0,conflicts:[],pending:[],serial:0,choiceKey:''}));
  letterPeers.receive(JSON.stringify(trial.packet));
  return trial.fingerprint(d);
 },mode);
 await p.waitForFunction(()=>trial.out.some(([cmd])=>cmd==='stop'||cmd==='seen')&&!photoDrafts.busy);
 if(mode==='late')await p.waitForFunction(()=>!!trial.release);
 return incoming;
}
function brief(s){
 return {kind:s.kind,local:s.local,saved:s.saved,denied:s.denied,active:s.active.slice(0,10),
  rows:Object.fromEntries(Object.entries(s.rows).map(([id,h])=>[id,[h.revision.slice(0,10),h.doc.photos.length]])),
  commands:s.commands,confirmations:s.confirmations,writes:s.writes,external:s.external,
  conflictHint:/其他窗口|另一窗口|草稿冲突/.test(s.flash+s.local)};
}
async function check(context){
 const a=await page(context),old=await seed(a);
 // Two independent documents in one fresh, offline browser profile. Never edit shared keys by hand.
 const b=mode==='conflict'?await page(context):null;
 if(b){
  assert(a!==b);assert.equal(await b.evaluate(()=>projectUI.kind),'通知');
  assert.deepEqual(await b.evaluate(async()=>trial.fingerprint(await photoDrafts.read('work:工作联系函'))),old);
 }
 const incoming=await deliver(a);
 assert.equal(new Set([...old.photos,...incoming.photos].map(x=>x[1])).size,8);
 const first=await a.evaluate(()=>trial.read());evidence.first=brief(first);
 assert.equal(first.commands.filter(([c])=>c==='fetch').length,4);
 assert.deepEqual(first.confirmations,['photos','open','hidden']);
 if(mode==='cancel'){
  assert.equal(first.kind,'通知');assert.equal(first.commands.at(-1)[0],'stop');
  assert(!first.commands.some(([c])=>c==='seen'));
  const view=await a.evaluate(async()=>{
   letterPeers.receive(JSON.stringify(trial.packet));
   letterPeers.receive(JSON.stringify({...trial.chunks[0],event:'chunk'}));
   letterPeers.receive('');
   return {notice:projectUI.get().body,result:await trial.read()};
  });
  assert.equal(view.notice,'通知未变');assert.deepEqual(view.result.rows.work.doc,old);
  assert.equal(view.result.active,view.result.rows.work.revision);
  assert.equal(Object.keys(view.result.rows).length,1);assert.deepEqual(view.result.commands,first.commands);
  evidence.cancelled=brief(view.result);return;
 }
 assert.deepEqual(first.view,incoming);assert.equal(first.kind,'工作联系函');
 assert.equal(first.commands.filter(([c])=>c==='seen').length,1);
 assert.deepEqual(first.rows.old.doc,old);assert.deepEqual(first.rows.work.doc,incoming);
 if(mode==='late'){
  assert(!first.saved);
  const state=await a.evaluate(async()=>{
   const caption=document.querySelector('#materials [data-k=caption]');
   caption.value='B-1-修订';caption.dispatchEvent(new Event('input',{bubbles:true}));
   const current=revision;trial.release();
   await new Promise(ok=>setTimeout(ok,0));
   return {current,rev:revision,staleSaved:savedRevision===revision,message:await letterFinishWrites()};
  });
  assert.equal(state.current,state.rev);assert(!state.staleSaved,'stale save marked the new edit durable');
  assert.equal(state.message,'');
  await a.waitForFunction(()=>trial.out.some(([cmd,serial])=>cmd==='edit'&&serial>0));
  const edited=structuredClone(incoming);edited.photos[0][0]='B-1-修订';
  const after=await a.evaluate(async()=>{letterPeers.receive(JSON.stringify(trial.packet));return trial.read()});
  evidence.late={...brief(after),staleSaved:state.staleSaved};
  assert.deepEqual(after.view,edited);assert.deepEqual(after.rows.work.doc,edited);assert.deepEqual(after.rows.old.doc,old);
  assert(after.saved&&after.active===after.rows.work.revision);
  assert.equal(after.commands.filter(([c])=>c==='seen').length,1);return;
 }
 assert.equal(first.denied,1);
 if(first.active!==first.rows.work.revision)assert(!first.saved,'new letter mislabelled saved after marker failure');
 if(b){
  // B has a real second window using the same origin. It replaces the hidden
  // working letter by a short text letter and edits it using the normal form.
  const third=await b.evaluate(async()=>{
   if(!projectUI.openLetter(trial.letter('C')))throw Error('second editor could not open a new letter');
   $('body').value='第二窗已改';$('body').dispatchEvent(new Event('input',{bubbles:true}));
   const warning=await letterFinishWrites();
   return {warning,saved:savedRevision===revision,text:JSON.parse(localStorage.getItem(KEY)).body};
  });
  assert.deepEqual(third,{warning:'',saved:true,text:'第二窗已改'});
  await a.waitForFunction(()=>trial.external.includes('text')&&JSON.parse(localStorage.getItem(KEY))?.body==='第二窗已改');
  evidence.otherWriter=true;
 }
 const result=await a.evaluate(async()=>{
  const warning=await letterFinishWrites();
  return {warning,state:await trial.read(),other:JSON.parse(localStorage.getItem(KEY)||'null')?.body};
 });
 const last=result.state;evidence.retry={...brief(last),warning:result.warning};
 assert.deepEqual(last.view,incoming);assert.deepEqual(last.rows.old.doc,old);assert.deepEqual(last.rows.work.doc,incoming);
 assert.equal(last.denied,1);
 if(b){
  assert(result.warning.length>0&&!last.saved,'real writer conflict incorrectly accepted');
  assert(evidence.retry.conflictHint,'second writer change needs a conflict warning');
  assert.equal(last.active,'');assert.equal(result.other,'第二窗已改');
  assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem(KEY)).body),'第二窗已改');
 }else{
  assert.equal(result.warning,'','same window must recover once the one-shot marker rejection ends');
  assert(last.saved&&last.active===last.rows.work.revision);
  const fresh=await page(context),opened=await fresh.evaluate(()=>trial.read());
  assert.equal(opened.kind,'工作联系函');assert.deepEqual(opened.view,incoming);assert.deepEqual(opened.rows.old.doc,old);
  evidence.reopened=brief(opened);
 }
}
(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:exe,
  args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run']});
 try{
  evidence.engine=browser.version();
  const context=await browser.newContext({offline:true,acceptDownloads:false,serviceWorkers:'block'});
  await context.addInitScript(stubBridge);
  await context.route(/^https?:/i,route=>{evidence.errors.push('unexpected network request');return route.abort()});
  await check(context);assert.deepEqual(evidence.errors,[]);
  await context.close();evidence.result='PASS';
 }finally{await browser.close()}
})().catch(e=>{
 evidence.result='FAIL';evidence.reason=e.message.slice(0,350);process.exitCode=1;
}).finally(()=>console.log(JSON.stringify(evidence,null,2)));
