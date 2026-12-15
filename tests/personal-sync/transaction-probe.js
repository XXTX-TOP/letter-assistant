// Exercise abort of an actual, already-queued IndexedDB request. The hooks
// below exist only inside this test page and are removed before it closes.
window.transactionProbe=(()=>{
 const {ok,same,store,photoSource,decode}=lab;
 function open(){
  const host=new EventTarget(),seen=[],jobs=new Set();
  host.webkit={messageHandlers:{personalVault:{postMessage:m=>fixtureStore(m)}}};
  const scheduler={schedule(f){jobs.add(f);return f},unschedule(f){jobs.delete(f)}};
  const link=personalVaultExample({host,model:{factory:storePersonalSession,filing,from64:decode,store,
   scheduler,photoSource,templates:templatePreset},notify:r=>seen.push(r)});
  return {link,s:link.session,jobs,seen};
 }
 async function revokeDuring(f,method,storeName){
  const watch=f.link.bindFolder();
  const object=IDBObjectStore.prototype,original=object[method];
  let count=0,release,ended;
  object[method]=function(...args){
   const request=original.apply(this,args);
   if(this.name===storeName&&this.transaction.db.name==='letter.personal.revisions.1'&&!count++){
    ended=new Promise(resolve=>{
     this.transaction.addEventListener('complete',()=>resolve('committed'),{once:true});
     this.transaction.addEventListener('abort',()=>resolve('aborted'),{once:true});
    });
    release=watch.onAccessLost();
   }
   return request;
  };
  try{
   await f.s.refresh();
   ok(count>0&&await ended==='aborted','已排队的 '+storeName+' 写入未被原子撤销');
   ok(await release,'旧会话未收到目录断开回执');
   ok(!f.jobs.size&&f.seen.at(-1).state==='authority','撤权后仍在调度同步');
  }finally{object[method]=original}
 }
 async function seed(draft){
  const f=open(),s=f.s;
  const {scope}=await s.connect('create'),local=s.local();
  const include=(await local.attachments(draft)).map(a=>a.id);
  const first=await local.save({type:'draft',value:draft,title:'四图测试稿',include});
  await revokeDuring(f,'put','versions');
  const [row]=await store.history(scope,first.id);
  ok(row.rev===first.rev&&!row.token,'撤权后旧会话错误补记回执');
  const change=await local.restore(first.id);
  change.value.body='中断期间的更新';
  const next=await local.save(change);
  ok((await local.list())[0].pending===2,'本机离线更新丢失');
  return {scope,id:first.id,initial:first.rev,latest:next.rev,groups:first.groups,objects:[row.meta.body.hash,...include]};
 }
 async function receive(p){
  const f=open(),s=f.s,local=s.select(p.scope);
  await s.connect('existing');
  await revokeDuring(f,'add','objects');
  same(await local.list(),[],'事务撤销留下了半份资料');
  for(const key of p.objects)ok(!await store.get(p.scope,key),'事务撤销留下了未引用的内容');
  await s.connect('existing');await s.refresh();
  const item=await local.restore(p.id);
  ok(item.rev===p.initial&&f.seen.at(-1).received===1,'重新授权后未能下载完整资料');
  same(item.groups,p.groups,'图注或图片已改变');
  await s.close();
  return p.objects.length;
 }
 async function reconcile(p){
  const f=open(),s=f.s,local=s.select(p.scope);
  ok((await local.list())[0].pending===2,'重启后待确认数量不符');
  ok((await local.restore(p.id)).rev===p.latest,'重启时离线稿丢失');
  await s.connect('existing');await s.refresh();
  const saved=f.seen.at(-1);
  same([saved.written,saved.reconciled,saved.pending,saved.conflicts,saved.issues],[1,1,0,0,[]],'清单回执未正确补记');
  const versions=await local.history(p.id);
  ok(versions.length===2&&versions.every(r=>r.indexed),'旧版本被重写或遗漏');
  const current=await local.restore(p.id);
  ok(current.value.body==='中断期间的更新','离线改稿被旧回执覆盖');
  same(current.groups,p.groups,'重启后图片或图注有变化');
  await s.close();
  return versions.length;
 }
 // Make only the newly allocated replica incomplete. The source profile
 // and the encrypted directory retain all four images throughout.
 async function partial(p){
  const {s}=open(),b=s.select(p.scope);
  same(await b.list(),[],'非空测试副本，拒绝注入故障');
  const original=store.add;
  let faults=0;
  store.add=(row,files,...args)=>{
   ok(!faults++&&row.rev===p.rev&&files.size===5&&files.has(p.last),'缺图对象不符');
   const remaining=new Map([...files].filter(([key])=>key!==p.last));
   return original(row,remaining,...args);
  };
  try{await s.connect('existing');await s.refresh()}
  finally{store.add=original}
  ok(faults===1&&!await store.get(p.scope,p.last),'未形成三图副本');
  const rows=await b.history(p.id);
  ok(rows.length===1&&rows[0].indexed,'本机应持有唯一版本及其回执');
  await s.close();
 }
 async function refill(p){
  const f=open(),s=f.s,b=s.select(p.scope);
  const history=await b.history(p.id);
  await lab.refused(()=>b.restore(p.id),'incomplete','未提示本机丢图');
  ok(f.jobs.size===0,'离线状态引发了自动授权');
  await s.connect('existing');
  await revokeDuring(f,'add','objects');
  ok(!await store.get(p.scope,p.last),'撤权后仍然补写了图片');
  same(await b.history(p.id),history,'撤权影响了旧回执或版本记录');
  await s.connect('existing');
  let fallback=0,buffers=0;
  const prototype=IDBObjectStore.prototype,add=prototype.add;
  prototype.add=function(value,key){
   if(this.name==='objects'&&this.transaction.db.name==='letter.personal.revisions.1'){
    ok(key[0]===p.scope&&key[1]===p.last,'写入了无关原图');
    if(value instanceof Blob){
     fallback++;
     throw new DOMException('模拟存储不接收 Blob','DataCloneError');
    }
    if(value instanceof ArrayBuffer)buffers++;
   }
   return add.apply(this,arguments);
  };
  try{await s.refresh()}finally{prototype.add=add}
  const outcome=f.seen.at(-1);
  lab.result(outcome,{reconciled:0,restoredObjects:1},'本机单张补齐');
  ok(fallback===1&&buffers===1,'备用写入未按预期完成');
  const copy=await b.restore(p.id);
  same(copy.groups,p.groups,'恢复的图片编号和图注不一致');
  same(await b.history(p.id),history,'补图时修改了原来的版本');
  const [row]=await store.history(p.scope,p.id);
  const original=await store.get(p.scope,p.last);
  const rowId=await filing.digest(original);
  ok(rowId===p.last,'恢复了不同的原图');
  ok(await store.restoreObjects(row,new Map([[rowId,original]]))===0,'重复补图不应改写现有原图');
  const wrong={...row,rev:'0'.repeat(64)};
  await lab.refused(()=>store.restoreObjects(wrong,new Map([[rowId,original]])),'stale','不存在的版本被重建');
  await s.refresh();
  lab.result(f.seen.at(-1),{reconciled:0,restoredObjects:0},'重复检查');
  await s.close();
  return {versions:history.length,photos:copy.groups.length,repaired:outcome.restoredObjects,fallback,buffers};
 }
 return {seed,receive,reconcile,partial,refill};
})();
