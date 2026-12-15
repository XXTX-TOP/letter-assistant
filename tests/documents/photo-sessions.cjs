'use strict';
// Two pages share one disposable IndexedDB, but their native editor identities
// and session storage are separate. The native peer reply is a test double.
const {assert,fs,path,tests,execFileSync,out,raw,start,main}=require('./editor-fixture.cjs');
const kind='工作联系函';
function buildPair(){
 const pictures=JSON.parse(execFileSync('python3',['-B','-c',
  'import json;from synthetic_letter import image;print(json.dumps([image(i,large=True)[1] for i in (5,6)]))'
 ],{cwd:tests,encoding:'utf8'}));
 return pictures.map((pic,i)=>{
  const draft=JSON.parse(raw);
  draft.subject=i?'示例乙':'示例甲';
  draft.blocks[0].pics[0]=pic;
  draft.blocks[0].caption=draft.subject+'专用';
  draft.blocks[3].caption=draft.subject+'共用图';
  return JSON.stringify(draft);
 });
}

async function setup(p,peer,other){
 return p.evaluate(({peer,other})=>{
  window.livePeers=[peer];
  const kind='工作联系函',store=photoDrafts;
  const database=KEY.replace(/letter\.draft\.1$/,'photo-drafts.1');
  if(database===KEY)throw Error('unrecognised storage namespace');
  const key=database+'.active.'+letterDocumentID+':'+kind;
  const original=getDraft(),base=JSON.stringify(original);
  const sets=[original,JSON.parse(other)];
  if(!store.large(original))throw Error('fixture missed the photo database');
  const state=()=>({generation:letterDoc.generation,revision,savedRevision,active:store.active(kind),
   marker:sessionStorage.getItem(key),busy:store.busy});
  const write=(tag,save=true)=>{
   const a=$('body');
   a.value=a.value.split('\n')[0]+'\n'+tag;
   a.dispatchEvent(new Event('input',{bubbles:true}));
   clearTimeout(storeTimer);
   if(save)remember();
  };
  const swap=data=>{
   restore(data);revision++;remember();
  };
  const replace=tag=>{
   const data=JSON.parse(base);
   data.subject=tag;
   data.blocks[0].caption=tag+'专用';
   swap(data);
  };
  const inspect=async()=>{
   const head=store.working(kind),prior=store.previous(kind);
   const rows=await store.list(),entries=[];
   for(const h of rows){
    const d=await store.read(h.id,h.revision);
    const label=d.body.split('\n').at(-1);
    const expected=sets.find(set=>set.blocks[3].caption===d.blocks[3]?.caption);
    if(!expected||d.blocks.length!==4||d.blocks.some((b,i)=>b.pics.length!==1||
       b.pics[0].url!==expected.blocks[i].pics[0].url||
       b.caption!==(i===0?d.subject+'专用':expected.blocks[i].caption)))
     throw Error('lost photo, order or caption');
    if(new Set(h.photos).size!==4)throw Error('expected four distinct originals');
    entries.push({id:h.id,revision:h.revision,prior:!!h.previous,subject:d.subject,tail:label,
     pictures:h.photos,caption:d.blocks[3].caption});
   }
   return {...state(),head,prior,entries};
  };
  const count=async()=>{
   const db=await new Promise((ok,fail)=>{
    const request=indexedDB.open(database);
    request.onupgradeneeded=()=>request.transaction.abort();
    request.onsuccess=()=>ok(request.result);request.onerror=()=>fail(request.error);
   });
   try{
    return await filing.transaction(['heads','text','pictures'],(s,next,done)=>{
     const sizes={};for(const name of ['heads','text','pictures'])next(s(name).count(),n=>{sizes[name]=n});
     done(sizes);
    },'readonly',()=>db);
   }finally{db.close()}
  };
  // Hold a completed transaction result while a newer input arrives.
  const late=async enqueue=>{
   const saved=filing.transaction;
   let held=false;
   filing.transaction=async(...args)=>{
    const result=await saved(...args);
    if(!held&&args[0].includes('heads')&&args[2]==='readwrite'){
     held=true;write('较新输入',enqueue);
    }
    return result;
   };
   try{
    write('较早输入');
    const closing=letterDoc.finishWrites();
    await store.flush();
    const reply=await closing;
    if(!held)throw Error('missing real IndexedDB commit');
    const delayed=state();
    const final=await letterDoc.finishWrites();
    return {delayed,closeRejected:typeof reply==='string'&&reply.includes('又有改动'),final,now:state()};
   }finally{filing.transaction=saved}
  };
  // Quota failure after the transaction leaves a private unpublished revision.
  const failMarker=async tag=>{
   const before=state(),set=Storage.prototype.setItem;
   let failed=0;
   Storage.prototype.setItem=function(k,v){
    if(this===sessionStorage&&k===key){failed++;throw new DOMException('synthetic','QuotaExceededError')}
    return set.call(this,k,v);
   };
   try{replace(tag);await store.flush()}
   finally{Storage.prototype.setItem=set}
   return {before,after:state(),failed};
  };
  // Interrupt after both versions were queued, before the transaction commits.
  const abortRotation=async()=>{
   const before=await inspect(),put=IDBObjectStore.prototype.put;
   let previous=false,aborted=false;
   IDBObjectStore.prototype.put=function(value,key){
    const request=put.apply(this,arguments);
    if(this.name==='heads'&&key===before.prior)previous=true;
    if(previous&&this.name==='heads'&&key===before.head){
     this.transaction.abort();aborted=true;
    }
    return request;
   };
   try{replace('中断换稿');await store.flush()}
   finally{IDBObjectStore.prototype.put=put}
   const after=await inspect();
   return {previous,aborted,dirty:after.savedRevision<after.revision,
    markerStable:before.active===after.active,unchanged:JSON.stringify(before.entries)===JSON.stringify(after.entries)};
  };
  window.fixture={state,write,swap,replace,inspect,count,late,failMarker,abortRotation};
  return {id:letterDocumentID,slot:store.working(kind),previous:store.previous(kind),
   encodedCharacters:original.blocks.reduce((n,b)=>n+b.pics[0].url.length,0)};
 },{peer,other});
}

function versions(status,now,prior,tail){
 assert.equal(status.entries.length,prior?2:1,'foreign active document visible');
 const h=status.entries.find(e=>e.id===status.head);
 assert(h&&!h.prior);
 assert.equal(h.revision,status.marker);
 assert.equal(status.active,h.revision);
 assert.equal(h.subject,now);
 if(tail)assert.equal(h.tail,tail);
 assert.equal(status.savedRevision,status.revision);
 if(prior){
  const prev=status.entries.find(e=>e.id===status.prior);
  assert(prev?.prior);assert.equal(prev.subject,prior);
 }
 return h;
}

main(async browser=>{
 const pair=buildPair();
 const first=await start(browser,1,pair[0],{identity:'native-A'});
 const second=await start(browser,1,pair[1],{identity:'native-B',shared:first.context});
 const [a,b]=[first.p,second.p];
 const both=fn=>Promise.all([a.evaluate(fn),b.evaluate(fn)]);
 const proof={host:'offline Chromium, real shared IndexedDB, simulated live document IDs',version:browser.version()};
 proof.slots=await Promise.all([setup(a,'native-B',pair[1]),setup(b,'native-A',pair[0])]);
 for(const s of proof.slots){
  assert.equal(s.slot,'work:'+s.id+':'+kind);
  assert.equal(s.previous,'previous:'+s.id+':'+kind);
  assert(s.encodedCharacters>384*1024);
 }
 await both(async()=>{fixture.write('初稿');await photoDrafts.flush()});
 const initial=await both(()=>fixture.inspect());
 const originals=initial.map((st,i)=>versions(st,i?'示例乙':'示例甲',null,'初稿'));
 assert.notEqual(originals[0].pictures[0],originals[1].pictures[0]);
 assert.deepEqual(originals[0].pictures.slice(1),originals[1].pictures.slice(1));
 await both(async()=>{fixture.replace(letterDocumentID+'-2');await photoDrafts.flush()});
 const next=await both(()=>fixture.inspect());
 versions(next[0],'native-A-2','示例甲');
 versions(next[1],'native-B-2','示例乙');
 next.forEach((st,i)=>st.entries.forEach(e=>{
  assert.deepEqual(e.pictures,originals[i].pictures);
  assert.equal(e.caption,originals[i].caption);
 }));
 proof.shared=await a.evaluate(()=>fixture.count());
 assert.deepEqual(proof.shared,{heads:4,text:4,pictures:5});
 proof.replace=next.map(s=>s.entries.map(({id,subject,caption,pictures})=>({id,subject,caption,pictures})));
 // Click the actual shelf entry before the 350 ms idle save. No system dialog.
 const restorePrior=async interrupt=>{
  await a.evaluate(()=>{if($('draftShelf').hidden)$('shelfButton').click()});
  const row='#shelfList li';
  await a.waitForFunction(selector=>[...document.querySelectorAll(selector)].some(n=>
   n.querySelector('span')?.textContent.includes('替换前版本')),row);
  return a.evaluate(async ({selector,interrupt})=>{
   const prior=[...document.querySelectorAll(selector)].find(n=>n.querySelector('span')?.textContent.includes('替换前版本'));
   const confirm=window.confirm,transact=filing.transaction;
   let hit=false,dialogs=0;
   window.confirm=()=>{dialogs++;return true};
   if(interrupt)filing.transaction=async(...args)=>{
    if(hit||args[2]!=='readwrite'||!args[0].includes('heads'))return transact(...args);
    hit=true;
    if(interrupt==='failure')throw Error('fixture write refused');
    const done=await transact(...args);
    fixture.write('恢复期间新输入',false);
    return done;
   };
   try{
    fixture.write('恢复前最后一笔',false);
    await prior.querySelector('button').onclick();
    await photoDrafts.flush();
    if(interrupt){
     const s=fixture.state();
     return {hit,dialogs,kept:!$('draftShelf').hidden,dirty:s.savedRevision!==s.revision,
      text:$('body').value.split('\n').at(-1),subject:getDraft().subject};
    }
    if(!$('draftShelf').hidden)throw Error('restore did not finish: '+$('shelfNote').textContent);
    return fixture.inspect();
   }finally{window.confirm=confirm;filing.transaction=transact}
  },{selector:row,interrupt});
 };
 proof.interruption=[];
 for(const fault of ['failure','overlap']){
  const status=await restorePrior(fault);
  assert.deepEqual(status,{hit:true,dialogs:0,kept:true,dirty:true,subject:'native-A-2',
   text:fault==='failure'?'恢复前最后一笔':'恢复期间新输入'});
  proof.interruption.push({fault,...status});
 }
 const restored=await restorePrior();
 versions(restored,'示例甲','native-A-2','初稿');
 proof.fastRestore=restored.entries.find(e=>e.prior).tail;
 assert.equal(proof.fastRestore,'恢复前最后一笔');
 await a.evaluate(async()=>{fixture.replace('native-A-2');await photoDrafts.flush()});
 proof.late=await a.evaluate(()=>fixture.late(false));
 assert(proof.late.closeRejected&&proof.late.delayed.savedRevision<proof.late.delayed.revision);
 assert.equal(proof.late.final,'');
 versions(await a.evaluate(()=>fixture.inspect()),'native-A-2','示例甲','较新输入');
 proof.abort=await a.evaluate(()=>fixture.abortRotation());
 assert.deepEqual(proof.abort,{previous:true,aborted:true,dirty:true,markerStable:true,unchanged:true});
 assert.deepEqual(await a.evaluate(()=>fixture.count()),proof.shared);
 proof.marker=await a.evaluate(()=>fixture.failMarker('native-A-3'));
 assert.equal(proof.marker.failed,1);
 assert.equal(proof.marker.before.active,proof.marker.after.active);
 assert(proof.marker.after.savedRevision<proof.marker.after.revision);
 proof.queued=await b.evaluate(()=>fixture.late(true));
 assert(proof.queued.closeRejected);
 assert.equal(proof.queued.final,'');
 const other=versions(await b.evaluate(()=>fixture.inspect()),'native-B-2','示例乙','较新输入');
 assert.deepEqual(other.pictures,originals[1].pictures);
 assert.equal(await a.evaluate(async()=>{fixture.write('重新写入');return letterDoc.finishWrites()}),'');
 const recovered=versions(await a.evaluate(()=>fixture.inspect()),'native-A-3','native-A-2','重新写入');
 assert.deepEqual(recovered.pictures,originals[0].pictures);
 // Use two byte-identical versions to catch any test that only matches a hash.
 const identical=await b.evaluate(()=>JSON.stringify(getDraft()));
 await a.evaluate(async raw=>{fixture.swap(JSON.parse(raw));await photoDrafts.flush()},identical);
 const equal=versions(await a.evaluate(()=>fixture.inspect()),'native-B-2','native-A-3','较新输入');
 assert.equal(equal.revision,other.revision);assert.notEqual(equal.id,other.id);
 proof.blocked=await a.evaluate(async h=>{
  const denied=async fn=>{try{await fn();return false}catch(e){return e.message.includes('另一个窗口')}};
  return {read:await denied(()=>photoDrafts.read(h.id,h.revision)),remove:await denied(()=>photoDrafts.remove(h))};
 },{id:other.id,revision:other.revision,kind});
 assert.deepEqual(proof.blocked,{read:true,remove:true});
 versions(await b.evaluate(()=>fixture.inspect()),'native-B-2','示例乙','较新输入');
 await b.close({runBeforeUnload:false});
 const cleanup=await a.evaluate(async h=>{
  window.livePeers=[];
  const rows=await photoDrafts.list(),target=rows.find(r=>r.id===h.id);
  if(!target||target.revision!==h.revision)throw Error('closed peer missing from recovery shelf');
  await photoDrafts.remove(target);
  return {active:fixture.state().active,left:await fixture.count(),visibleBefore:rows.length};
 },{id:other.id,revision:other.revision});
 assert.equal(cleanup.active,equal.revision);
 assert.equal(cleanup.visibleBefore,4);
 assert.deepEqual(cleanup.left,{heads:3,text:3,pictures:5});
 const final=await a.evaluate(()=>fixture.inspect());
 assert(final.entries.some(e=>e.id===equal.id&&e.revision===cleanup.active));
 proof.cleanup=cleanup;
 await first.context.close();
 fs.writeFileSync(path.join(out,'photos.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
 console.log('PASS two current and two prior slots, distinct captions, four distinct originals per letter');
 console.log('PASS immediate shelf restore, last edit retained, no replacement on error or overlapping input');
 console.log('PASS late completion, close refusal, transactional rollback, interrupted marker, retry, same-digest cleanup');
}).catch(e=>{console.error(e.message.slice(0,300),e.stack?.split('\n').filter(s=>s.includes(' at ')).slice(0,4));process.exitCode=1});
