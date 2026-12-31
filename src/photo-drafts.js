// Large working drafts live in a separate local database. They are never
// records of dispatch and never enter a portable or iCloud ledger backup.
// Leave the old text draft and the v1.6.1 outputs schema readable on rollback.
const photoDrafts=(()=>{
 const A=filing,{ensure}=dispatchRules,stores=['heads','text','pictures'];
 const name='bfwy.photo-drafts.1',prefix=name+'.active.';
 const working=kind=>'work:'+kind;
 let connection,chain=Promise.resolve(),waiting=0;
 const tasks=new Map(),seen=new Map(),replacing=new Map(),epochs=new Map();
 // An IndexedDB commit and its startup pointer are separate writes. Only
 // this window knows the exact head it committed but could not publish.
 // Never treat that hash as an acknowledgement or a newer public baseline.
 const unpublished=new Map();
 const markerWarning='带图草稿已存入最近草稿，无法标记为启动时恢复。';
 // Mark deliberate handoffs, not ordinary typing or attachments. Keep the
 // marker until the new working slot has committed, even after a retry.
 function willReplace(kind){
  const id=working(kind),rev=unpublished.get(id)||active(kind);
  if(rev)replacing.set(id,rev);
 }
 function open(){
  if(connection)return connection;
  connection=new Promise((ok,fail)=>{
   if(!window.indexedDB||!window.crypto?.subtle)throw Error('当前窗口不支持本机大稿保存。');
   const req=indexedDB.open(name,1);
   req.onupgradeneeded=()=>{
    for(const store of stores)req.result.createObjectStore(store);
   };
   req.onerror=()=>fail(req.error);
   req.onblocked=()=>fail(Error('草稿箱正在升级，请关闭旧窗口后重试。'));
   req.onsuccess=()=>{
    const db=req.result;
    db.onversionchange=()=>{db.close();connection=null};
    db.onclose=()=>{connection=null};
    ok(db);
   };
  }).catch(e=>{connection=null;throw e});
  return connection;
 }
 const tx=(keys,body,mode)=>A.transaction(keys,body,mode,open);
 const size=d=>{
  let total=0;
  for(const b of d.blocks||[])for(const p of b.pics||[])total+=p.url?.length||0;
  for(const p of d.sheet?.photos||[])total+=p.url.length;
  return total;
 };
 function active(kind){
  try{return localStorage.getItem(prefix+kind)||''}catch{return ''}
 }
 // Store only the two strings this window is editing, one letter and
 // one project draft. No per-keystroke snapshots or extra storage keys.
 const textSlots=new Map();
 const slotFor=kind=>kind==='工作联系函'?'letter':'project';
 // A queued save from an earlier opening must not inherit a newly read
 // revision. Leave consecutive edits in the same opening on the same epoch.
 function resetWriter(id){
  if(tasks.delete(id))epochs.set(id,{});
  unpublished.delete(id);
 }
 function watchText(kind,key,raw,resuming=false){
  const id=working(kind);
  resetWriter(id);
  textSlots.set(slotFor(kind),{kind,key,raw,continuing:resuming,cover:{}});
  seen.set(id,active(kind));
 }
 function restoredLetter(resuming){
  resetWriter(working('工作联系函'));
  const slot=textSlots.get('letter');
  if(slot){slot.continuing=resuming;slot.receipt=null;slot.cover={}}
 }
 // A shared recovery marker alone cannot prove that this editor displays
 // the corresponding page. Keep only an opaque revision, scoped to this
 // opening. A delayed write can update its old token, never a fresh form.
 function bindPhoto(kind,version){
  const slot=textSlots.get(slotFor(kind));
  if(slot?.kind===kind&&version&&active(kind)===version)slot.cover.version=version;
 }
 function ownsPhoto(kind,version){
  const slot=textSlots.get(slotFor(kind)),id=working(kind);
  return !!version&&slot?.kind===kind&&slot.cover.version===version&&
   seen.get(id)===version&&!unpublished.has(id);
 }
 function saveText(kind,key,raw){
  const slot=textSlots.get(slotFor(kind));
  ensure(slot?.kind===kind&&slot.key===key,'当前文种已更改，请先另存当前文件。');
  checkWriter(kind);
  // Superseded saves may never publish a centre revision. Keep the last
  // verified predecessor only along this live writer, not by slot name.
  const prior=slot.continuing&&slot.raw&&!active(kind)
   ?(slot.receipt?.version||slot.receipt?.predecessor?slot.receipt:{raw:slot.raw}):null;
  if(raw===null)localStorage.removeItem(key);
  else localStorage.setItem(key,raw);
  slot.raw=raw;slot.written=raw!==null;slot.displaced=false;
  clear(kind);
  slot.continuing=!!raw;
  slot.receipt=raw?globalThis.letterDocumentCenter?.saved(key,raw,prior):null;
 }
 // Different renderers may publish before the other's storage event arrives.
 // Keep the losing editor's own last save without re-publishing it as current.
 function otherWrite(e){
  if(e.storageArea!==localStorage||e.key===null||e.newValue===null)return;
  for(const slot of textSlots.values()){
   if(slot.key!==e.key||!slot.written||slot.displaced||localStorage.getItem(slot.key)===slot.raw)continue;
   slot.displaced=true;
   if(draftShelf.keep(JSON.parse(slot.raw),'并行窗口')){
    notify('另一窗口更新了“'+slot.kind+'”。本窗上次暂存已保留在最近草稿，继续编辑请另存。');
   }else{
    if(slot.kind==='工作联系函')savedRevision=-1;
    else projectUI.markUnwritten();
    $('state').textContent='草稿冲突，请另存';
    notify('另一窗口更新了“'+slot.kind+'”，本机没有足够空间保留副本。请先另存本窗内容。');
   }
  }
 }
 // Capture what this window actually opened. A later write from another
 // window must not make this editor silently inherit the newer base revision.
 function observe(kind){
  const id=working(kind),value=active(kind);
  if(!seen.has(id))seen.set(id,value);
  return value;
 }
 function checkWriter(kind){
  const value=observe(kind),slot=textSlots.get(slotFor(kind));
  const imageChanged=value!==seen.get(working(kind));
  if(imageChanged||(slot?.kind===kind&&localStorage.getItem(slot.key)!==slot.raw)){
   const e=Error(imageChanged?'其他窗口已更改带图草稿，请先另存当前文件。':
    '其他窗口已更改这份草稿。本窗输入已保留，请先另存当前文件。');
   e.name='DraftConflict';throw e;
  }
 }
 function clear(kind){
  checkWriter(kind);
  const id=working(kind);
  tasks.delete(id);
  epochs.set(id,{});
  if(active(kind))localStorage.removeItem(prefix+kind);
  const slot=textSlots.get(slotFor(kind));
  if(slot?.kind===kind)slot.cover={};
  unpublished.delete(id);replacing.delete(id);
  seen.set(id,'');
 }
 // Snapshot captures strings synchronously. The image bytes are immutable,
 // so editing controls again cannot change an enqueued draft.
 const checksum=(raw,photos)=>A.digest(new Blob([raw,'\0',photos.join(',')]));
 async function store(snapshot,label,kind,pinned,id,token,epoch){
  const {raw,pictures}=snapshot,blobs=new Map(),known=new Map(),photos=[];
  const current=()=>pinned||tasks.get(id)===token;
  for(const url of pictures){
   if(!current())return false;
   if(!known.has(url)){
    const source=photoSource(url);
    ensure(source.size<=20*1024*1024,'带图草稿中有原图超过 20 MB，请另存文件。');
    const sha=await A.photoDigest(source);
    known.set(url,sha);blobs.set(sha,source);
   }
   photos.push(known.get(url));
  }
  const revision=await checksum(raw,photos);
  if(!current())return false;
  // Recheck persisted bytes for a deliberate save. Background autosave
  // must not read the entire photo library on each text edit.
  const reuse=pinned?await A.reusable(blobs,'pictures',open):null;
  const head={id,revision,kind,label,time:Date.now(),pinned,photos};
  const committed=await tx(stores,(s,next,done)=>{
   next(s('heads').getAll(),headers=>{
    if(!current())return;
    const old=headers.find(h=>h.id===id);
    const expected=unpublished.get(id)||seen.get(id);
    if(pinned)ensure(headers.filter(h=>h.pinned&&!h.previous).length<12,'带图手动版本已满，请先另存并删除不再需要的版本。');
    if(!pinned){
     checkWriter(kind);
     // checkWriter still checks the published marker against the opening
     // baseline. A retry must additionally match the last committed head.
     if(expected)ensure(old?.revision===expected,'其他窗口已更新这份带图草稿，请先另存文件。');
    }
    A.putVerified(s('pictures'),next,blobs,reuse||new Set(headers.flatMap(h=>h.photos)));
    // One previous working draft per document type. Keep image pointers
    // instead of copying large blobs. Read the old text before queuing its
    // overwrite. Both heads, text and photo collection share one transaction.
    // A text-only replacement clears the active pointer but leaves its old
    // photo record intact until another large document is written.
    if(old&&!pinned&&old.revision!==revision&&
       (replacing.get(id)===old.revision||!expected)){
     const key='previous:'+kind,previous=headers.find(h=>h.id===key);
     if(previous)collect(s,headers,previous,photos);
     next(s('text').get(id),prior=>{
      ensure(typeof prior==='string','旧稿无法完整保留，本次未替换带图暂存。请另存当前稿。');
      s('text').put(prior,key);
     });
     s('heads').put({...old,id:key,pinned:true,previous:true},key);
    }else if(old)collect(s,headers,old,photos);
    s('text').put(raw,id);s('heads').put(head,id);done(true);
   });
  },'readwrite');
  if(!committed)return false;
  if(!pinned){
   // Publish the committed base even while another local save is queued.
   // That edit may fail. A text save or a displaced writer cancels publication.
   if(epochs.get(id)!==epoch||!tasks.has(id))return false;
   const retry=unpublished.has(id);
   unpublished.set(id,revision);replacing.delete(id);
   checkWriter(kind);
   try{localStorage.setItem(prefix+kind,revision)}
   catch{throw Error(markerWarning)}
   seen.set(id,revision);unpublished.delete(id);
   if(current()&&token.cover)token.cover.version=revision;
   if(retry&&$('flash').textContent===markerWarning&&!$('flash').hidden)$('flash').hidden=true;
  }
  return current();
 }
 function collect(s,headers,old,keep=[]){
  const used=new Set(keep);
  for(const h of headers)if(h.id!==old.id)for(const key of h.photos)used.add(key);
  for(const sha of new Set(old.photos))if(!used.has(sha))s('pictures').delete(sha);
 }
 function save(d,label,pinned=false){
  const kind=d.kind||'工作联系函',snap=A.snapshot(d),token={};
  const id=pinned?'pin:'+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'):working(kind);
  if(!pinned){
   observe(kind);
   const slot=textSlots.get(slotFor(kind));
   if(slot?.kind===kind)token.cover=slot.cover;
   tasks.set(id,token);
  }
  const epoch=epochs.get(id);
  waiting++;
  const run=chain.then(()=>store(snap,label,kind,pinned,id,token,epoch));
  chain=run.then(()=>{},()=>{}).finally(()=>{
   if(tasks.get(id)===token)tasks.delete(id);
   waiting--;
  });
  return run;
 }
 async function list(){
  await chain;
  const rows=await tx(['heads'],(s,next)=>next(s('heads').getAll()));
  return rows.sort((a,b)=>b.time-a.time);
 }
 async function read(id,expected=''){
  const all=await tx(stores,(s,next,done)=>{
   next(s('heads').get(id),h=>{
    ensure(h&&(!expected||expected===h.revision),'此版本已更新或移除，请重新打开最近草稿。');
    const parts={h,blobs:new Map(),raw:''};
    next(s('text').get(id),v=>{parts.raw=v});
    for(const sha of new Set(h.photos))next(s('pictures').get(sha),v=>parts.blobs.set(sha,v));
    done(parts);
   });
  });
  const {h,raw,blobs}=all;ensure(typeof raw==='string'&&await checksum(raw,h.photos)===h.revision,'草稿不完整，当前文稿已保留。');
  const urls=new Map();
  for(const [sha,blob] of blobs){
   ensure(blob instanceof Blob&&blob.size<=20*1024*1024&&await A.digest(blob)===sha,'原图缺失或校验失败，当前文稿已保留。');
   urls.set(sha,await A.url(blob));
  }
  const draft=A.unpack(raw,h.photos.map(key=>urls.get(key)));
  ensure((draft.kind||'工作联系函')===h.kind,'文种与保存记录不符。');
  if(draft.kind==='印发通知'&&draft.blocks?.length)await projectDocs.dispatch.verifyImages(draft);
  return draft;
 }
 async function remove(h){
  await chain;
  await tx(stores,(s,next)=>next(s('heads').getAll(),rows=>{
   const old=rows.find(r=>r.id===h.id);
   ensure(old&&old.revision===h.revision,'这份草稿已有新版本，请重新打开草稿箱。');
   collect(s,rows,old);s('heads').delete(h.id);s('text').delete(h.id);
  }),'readwrite');
  if(!h.pinned){
   const own=unpublished.get(h.id)===h.revision,value=active(h.kind);
   if(own)unpublished.delete(h.id);
   if(value===h.revision||(own&&value===seen.get(h.id))){
    localStorage.removeItem(prefix+h.kind);
    seen.set(h.id,'');replacing.delete(h.id);
   }
  }
 }
 function resume(kind,unchanged,apply){
  const revision=observe(kind),id=working(kind);
  if(!revision||tasks.has(id))return;
  pending++;$('state').textContent='正在核对带图草稿…';
  read(id,revision).then(d=>{
   if(!unchanged()||revision!==active(kind))return notify('保留了本次输入，上次带图草稿可在「最近草稿」中恢复。');
   apply(d);seen.set(id,revision);bindPhoto(kind,revision);$('state').textContent='已恢复带图草稿 · '+kind;
  }).catch(err=>{
   if(unchanged())$('state').textContent='带图稿未恢复，请核对版本';
   notify(err.message||'请从最近草稿中核对带图版本。');
  }).finally(()=>{pending--});
 }
 return {large:d=>size(d)>384*1024,observe,watchText,restoredLetter,saveText,otherWrite,checkWriter,willReplace,save,clear,list,read,remove,resume,active,working,bindPhoto,ownsPhoto,flush:()=>chain,get busy(){return waiting>0}};
})();
