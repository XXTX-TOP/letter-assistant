'use strict';
require('./hosted-only.cjs');
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'chrome',headless:true});
 try{
  const context=await browser.newContext({offline:true}),errors=[];
  async function page(owner=context){
   const p=await owner.newPage();
   p.setDefaultTimeout(12000);
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',d=>d.accept());
   await p.goto(pathToFileURL(path.resolve(process.argv[2])).href);
   await p.waitForFunction(()=>!pending&&document.querySelector('.paper'));
   return p;
  }
  // All three paths share storage within their profile. Stale text should
  // stay editable, never replace a newer draft, and block silent exit.
  const shared=await browser.newContext({offline:true});
  const writer=await page(shared),stale=await page(shared);
  const letter=(p,value)=>p.evaluate(body=>{
   $('body').value=body;revision++;return window.letterFinishWrites();
  },value);
  assert.equal(await letter(writer,'第一窗新稿'),'');
  await stale.waitForFunction(()=>JSON.parse(localStorage.getItem(KEY))?.body==='第一窗新稿');
  assert.match(await letter(stale,'另存之前保留本窗'),/没有完整暂存/);
  assert.deepEqual(await stale.evaluate(()=>[JSON.parse(localStorage.getItem(KEY)).body,
    $('body').value,$('state').textContent]),['第一窗新稿','另存之前保留本窗','草稿冲突，请另存']);
  await stale.close();
  const project=await page(shared);
  for(const window of [writer,project])assert.ok(await window.evaluate(()=>projectUI.choose('对外通知')));
  const notice=(p,value)=>p.evaluate(body=>{
   $('docBody').value=body;$('docBody').dispatchEvent(new Event('input',{bubbles:true}));
   return window.letterFinishWrites();
  },value);
  assert.equal(await notice(writer,'通知第一稿'),'');
  assert.equal(await notice(writer,'通知更新稿'),'');
  // Exercise a stale base after propagation independently of the
  // overlapping-writers scenario below. Renderers deliver storage asynchronously.
  await project.waitForFunction(()=>JSON.parse(localStorage.getItem('bfwy.project.document.1.对外通知'))?.body==='通知更新稿');
  assert.match(await notice(project,'通知旧窗口'),/没有完整暂存/);
  assert.deepEqual(await project.evaluate(()=>[JSON.parse(localStorage.getItem('bfwy.project.document.1.对外通知')).body,
    $('docBody').value,$('state').textContent]),['通知更新稿','通知旧窗口','草稿冲突，请另存']);
  await shared.close();
  const racing=await browser.newContext({offline:true});
  const first=await page(racing),second=await page(racing);
  const candidates=['并行甲','并行乙'];
  const notices=await Promise.all([letter(first,candidates[0]),letter(second,candidates[1])]);
  for(const [i,w] of [first,second].entries()){
   if(notices[i]){
    assert.match(notices[i],/没有完整暂存/);
    assert.equal(await w.evaluate(()=>$('body').value),candidates[i]);
   }else{
    await w.waitForFunction(wanted=>JSON.parse(localStorage.getItem(KEY))?.body===wanted||
      JSON.parse(localStorage.getItem('bfwy.draft.recent.1')||'[]').some(r=>JSON.parse(r.raw).body===wanted),candidates[i]);
   }
  }
  // Both successful acknowledgements require two recoverable versions.
  if(!notices.some(Boolean))await first.waitForFunction(values=>{
   const raw=[localStorage.getItem(KEY),...JSON.parse(localStorage.getItem('bfwy.draft.recent.1')||'[]').map(r=>r.raw)];
   return values.every(v=>raw.some(s=>JSON.parse(s)?.body===v));
  },candidates);
  await racing.close();
  const p=await page();
  const ref=await p.evaluate(async()=>{
   $('body').value='可回退文字稿';revision++;remember();
   const prev=localStorage.getItem(KEY);
   const d=getDraft(),canvas=document.createElement('canvas');canvas.width=420;canvas.height=264;
   const ctx=canvas.getContext('2d'),data=ctx.createImageData(canvas.width,canvas.height);
   let y=73;for(let i=0;i<data.data.length;i++)data.data[i]=i%4===3?255:((y=Math.imul(y,1664525)+1013904223|0)>>>24);
   ctx.putImageData(data,0,0);
   const pic={w:canvas.width,h:canvas.height,url:canvas.toDataURL('image/png')};
   const base={kind:'photo',advice:'',problem:'',place:'',drawing:'',trade:'',pics:[pic,{...pic}],caption:'同一张原图的两个引用'};

   restore({...d,body:'初稿',blocks:[base]});revision++;remember();
   $('body').value='本次改动';revision++;
   const msg=await window.letterFinishWrites(),rows=await photoDrafts.list();
   const r=rows[0];
   return {msg,prev:prev===localStorage.getItem(KEY),photoCount:r.photos.length,headCount:rows.length,
    sha:r.photos[0],one:r.photos[0]===r.photos[1],all:(await filing.summary()).length};
  });
  assert.deepEqual({...ref,sha:0},{msg:'',prev:true,photoCount:2,headCount:1,sha:0,one:true,all:0});
  // A startup in a different form has a blank hidden letter and a live
  // working photo slot. Cancelling must preserve both sides of the switch.
  assert.ok(await p.evaluate(()=>projectUI.choose('对外通知')));
  await p.reload();await p.waitForFunction(()=>!pending&&projectUI.kind==='对外通知');
  const replacement=await p.evaluate(async()=>{
   const kind='工作联系函',id=photoDrafts.working(kind),rev=photoDrafts.active(kind);
   const prior=await photoDrafts.read(id,rev),stamp=projectUI.stamp;
   const original=window.confirm,resume=photoDrafts.resume;
   let warning='',resumes=0;
   try{
    window.confirm=msg=>{warning=msg;return false};
    photoDrafts.resume=(...args)=>{resumes++;return resume(...args)};
    const refused=!projectUI.openLetter({...prior,body:'另一份带图稿'});
    await photoDrafts.flush();
    const kept=projectUI.kind==='对外通知'&&projectUI.stamp===stamp&&!revision&&!blocks.length&&
     photoDrafts.active(kind)===rev&&(await photoDrafts.read(id,rev)).body===prior.body;
    window.confirm=()=>true;
    const photo=document.createElement('canvas');
    photo.width=410;photo.height=260;
    const ctx=photo.getContext('2d'),pixels=ctx.createImageData(photo.width,photo.height);
    let seed=941;for(let i=0;i<pixels.data.length;i++)pixels.data[i]=i%4===3?255:((seed=Math.imul(seed,1664525)+1013904223|0)>>>24);
    ctx.putImageData(pixels,0,0);
    const replacement={...prior,body:'另一份带图稿',blocks:[{...prior.blocks[0],pics:[
     {url:photo.toDataURL('image/png'),w:photo.width,h:photo.height}]}]};
    const opened=projectUI.openLetter(replacement);
    await photoDrafts.flush();
    const old=(await photoDrafts.list()).find(r=>r.previous);
    const restored=await photoDrafts.read(old.id,old.revision);
    const message=restored.body===prior.body&&restored.blocks[0].pics[0].url===prior.blocks[0].pics[0].url;
    $('body').value='仅改正文';revision++;remember();await photoDrafts.flush();
    const untouched=(await photoDrafts.list()).find(r=>r.previous)?.revision===rev;
    if(!projectUI.openLetter(restored))throw Error('cannot restore prior version');
    await photoDrafts.flush();
    const backups=(await photoDrafts.list()).filter(r=>r.previous);
    const single=backups.length===1&&(await photoDrafts.read(backups[0].id,backups[0].revision)).body==='仅改正文';
    await photoDrafts.remove(backups[0]);
    return {refused,kept,warned:warning.includes('带图联系函'),opened,resumes,message,untouched,single,body:getDraft().body};
   }finally{window.confirm=original;photoDrafts.resume=resume}
  });
  assert.deepEqual(replacement,{refused:true,kept:true,warned:true,opened:true,resumes:0,message:true,untouched:true,single:true,body:'本次改动'});
  await p.reload();await p.waitForFunction(()=>!pending&&blocks.length===1);
  const reloaded=await p.evaluate(async()=>{
   const data=getDraft();
   await photoDrafts.save(data,'合成保留稿',true);await photoDrafts.flush();
   return {sha:await filing.digest(photoSource(data.blocks[0].pics[1].url)),
    body:data.body,same:data.blocks[0].pics[0].url===data.blocks[0].pics[1].url};
  });
  assert.deepEqual(reloaded,{sha:ref.sha,body:'本次改动',same:true});
  const other=await page();
  await other.waitForFunction(()=>!pending&&blocks.length===1);
  assert.equal(await p.evaluate(async()=>{$('body').value='另一窗口不得覆盖';revision++;return window.letterFinishWrites()}),'');
  assert.match(await other.evaluate(async()=>{$('body').value='过期编辑';revision++;return window.letterFinishWrites()}),/没有完整暂存/);
  await other.close();
  const result=await p.evaluate(async()=>{
   const open=()=>new Promise((ok,fail)=>{
    const req=indexedDB.open('bfwy.photo-drafts.1');
    req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);
   });
   const count=()=>filing.transaction(['pictures'],(s,n)=>n(s('pictures').count()),'readonly',open);
   const rows=await photoDrafts.list(),work=rows.find(r=>!r.pinned),pin=rows.find(r=>r.pinned);
   let stale=false;
   try{await photoDrafts.remove({...work,revision:pin.revision})}catch{stale=true}
   const n=await count();
   await photoDrafts.remove(work);
   const still=await count(),d=await photoDrafts.read(pin.id,pin.revision);
   const form=projectDocs.blank('维改工程需求申请表');
   form.sheet.description='模拟样表';form.sheet.photos=d.blocks[0].pics;
   if(!projectUI.openDraft(form))throw Error('form');
   const msg=await window.letterFinishWrites();
   return {stale,n,still,body:d.body,msg};
  });
  assert.deepEqual(result,{stale:true,n:1,still:1,body:'本次改动',msg:''});
  await p.reload();await p.waitForFunction(()=>!pending&&projectUI.get().sheet?.photos?.length===2);
  const damaged=await p.evaluate(async()=>{
   const rows=await photoDrafts.list(),pin=rows.find(h=>h.pinned);
   const db=await new Promise(ok=>{const req=indexedDB.open('bfwy.photo-drafts.1');req.onsuccess=()=>ok(req.result)});
   await filing.transaction(['pictures'],s=>s('pictures').put(new Blob(['bad']),pin.photos[0]),'readwrite',()=>db);
   let rejected=false;
   try{await photoDrafts.read(pin.id,pin.revision)}catch{rejected=true}
   const draft=projectUI.get();
   // A user's intentional pin contains the original in memory and can
   // restore a damaged, shared object without changing its digest.
   await photoDrafts.save(draft,'核对过的现场版本',true);
   const repaired=await photoDrafts.read(pin.id,pin.revision);
   if(repaired.blocks[0].pics[0].url!==draft.sheet.photos[0].url)throw Error('stale thumbnail reused');
   for(const row of await photoDrafts.list())await photoDrafts.remove(row);
   return {rejected,text:draft.sheet.description,
    count:await filing.transaction(['pictures'],(s,n)=>n(s('pictures').count()),'readonly',()=>db),ledger:(await filing.summary()).length};
  });
  assert.deepEqual(damaged,{rejected:true,text:'模拟样表',count:0,ledger:0});
  assert.deepEqual(errors,[]);
  console.log('Offline photo draft, quit snapshot, write conflict, pin, GC, damaged image and engineering form OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
