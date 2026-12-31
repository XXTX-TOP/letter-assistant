// Archive only completed outputs. Startup, typing and draft autosave never
// open this database. One transaction makes a snapshot and all its references
// visible together. The event stream retains the original dispatch evidence.
const filing=(()=>{
 const rules=dispatchRules,{ensure,local}=rules;
 const schema=1,dbName='bfwy.outputs',stores=['rows','log','payload'];
 const uuid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const waiting=new Map(),failures=new Map(),copying=new Set(),writes=new Map();
 let followUps=0;
 const nativeSave=()=>!!(window.webkit?.messageHandlers?.fileStream||window.webkit?.messageHandlers?.saveFile);
 let connection,sequence=0,serial=Promise.resolve(),session=null,activePDF=null;
 let metadataEpoch=0,metadataChannel;
 function watchMetadata(){
  if(metadataChannel||typeof BroadcastChannel!=='function')return;
  try{metadataChannel=new BroadcastChannel('letter.filing.metadata.v1');metadataChannel.onmessage=e=>{
   if(e.data==='begin'||e.data==='settled')metadataChanged(e.data,false)
  }}catch(_){metadataChannel=null}
 }
 function metadataChanged(phase,relay=true){
  metadataEpoch++;
  document.dispatchEvent(new CustomEvent('filingmetadatachange',{detail:phase}));
  if(relay)try{metadataChannel?.postMessage(phase)}catch(_){}
 }
 const supported=()=>!!(window.indexedDB&&window.crypto?.subtle);
 function db(){
  if(connection)return connection;
  connection=new Promise((ok,fail)=>{
   if(!supported()){fail(Error('此窗口的本机档案存储不可用，请另存文稿。'));return}
   const req=indexedDB.open(dbName,schema);
   req.onupgradeneeded=()=>{
    const d=req.result;
    const rows=d.createObjectStore('rows',{keyPath:'id'});
    rows.createIndex('family','family');
    rows.createIndex('archived','stamp');
    rows.createIndex('number','number');
    d.createObjectStore('log',{keyPath:['item','step']});
    d.createObjectStore('payload');
   };
   req.onerror=()=>fail(req.error);
   req.onblocked=()=>fail(Error('请先关闭旧版窗口，再读取本机档案。'));
   req.onsuccess=()=>{
    const d=req.result;
    d.onversionchange=()=>{d.close();connection=null};
    d.onclose=()=>{connection=null};
    ok(d);
   };
  }).catch(error=>{connection=null;throw error});
  return connection;
 }
 async function transaction(keys,body,mode='readonly',open=db){
  const d=await open();
  return new Promise((ok,fail)=>{
   const tx=d.transaction(keys,mode);
   const metadataWrite=open===db&&mode==='readwrite'&&keys.includes('rows');
   if(metadataWrite){watchMetadata();metadataChanged('begin')}
   let metadataSettled=false;
   const settleMetadata=()=>{if(metadataWrite&&!metadataSettled){metadataSettled=true;metadataChanged('settled')}};
   const get=key=>tx.objectStore(key);
   let value,reason;
   const abort=e=>{reason=e;try{tx.abort()}catch(_){settleMetadata();fail(e)}};
   const then=(request,callback=x=>{value=x})=>{
    request.onsuccess=()=>{try{callback(request.result)}catch(e){abort(e)}};
   };
   tx.oncomplete=()=>{settleMetadata();ok(value)};
   tx.onabort=()=>{settleMetadata();fail(reason||tx.error||Error('本机存储事务中止。'))};
   try{body(get,then,x=>{value=x})}catch(e){abort(e)}
  });
 }
 const read=(store,key)=>transaction([store],(s,next)=>next(s(store).get(key)));
 const summary=async()=>{const rows=await transaction(['rows'],(s,n)=>n(s('rows').index('archived').getAll()));return rows.reverse()};
 const history=id=>transaction(['log'],(s,n)=>n(s('log').getAll(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]))));
 // Small outputs stay on native Web Crypto. Serialize large digest jobs on
 // one idle-expiring worker so that concurrent saves don't multiply buffers.
 let hasher=null,digestChain=Promise.resolve(),digestTimer=0;
 function stopHasher(){clearTimeout(digestTimer);hasher?.terminate();hasher=null}
 async function smallDigest(blob){
  const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
 }
 async function streamedDigest(blob){
  clearTimeout(digestTimer);
  if(!hasher){
   const url=URL.createObjectURL(new Blob([$('ledgerDigestSource').textContent],{type:'text/javascript'}));
   try{hasher=new Worker(url,{name:'存档校验'})}
   catch(_){return smallDigest(blob)}
   finally{URL.revokeObjectURL(url)}
  }
  const worker=hasher;
  try{
   let hex='';
   const chunk=1024*1024,size=blob.size;
   for(let start=0;start<size;start+=chunk){
    const end=Math.min(size,start+chunk),bytes=await blob.slice(start,end).arrayBuffer();
    ensure(bytes.byteLength===end-start,'读取文件时发生变化，请重新选择原文件。');
    const answer=await new Promise((ok,fail)=>{
     worker.onmessage=e=>ok(e.data);worker.onerror=worker.onmessageerror=()=>fail(Error('校验任务未完成。'));
     digestTimer=setTimeout(()=>fail(Error('校验超时，请检查磁盘。')),30000);
     worker.postMessage({start,size,bytes},[bytes]);
    });
    clearTimeout(digestTimer);
    if(end<size)ensure(answer===end,'校验分块位置不符，请重新选择原文件。');
    else hex=answer;
   }
   ensure(/^[0-9a-f]{64}$/.test(hex),'读取文件时发生变化，请重新选择原文件。');
   clearTimeout(digestTimer);digestTimer=setTimeout(stopHasher,15000);
   return hex;
  }catch(e){stopHasher();throw e}
  finally{worker.onmessage=worker.onerror=worker.onmessageerror=null}
 }
 async function digest(blob){
  if(blob.size<=16*1024*1024||typeof Worker==='undefined')return smallDigest(blob);
  const result=digestChain.then(()=>streamedDigest(blob));
  digestChain=result.then(()=>undefined,()=>undefined);
  return result;
 }
 // Cache only immutable preview Blobs. Always rehash persistent objects
 // retrieved from the archive, even if their metadata matches.
 const photoHashes=new WeakMap();
 async function photoDigest(blob){
  if(photoHashes.has(blob))return photoHashes.get(blob);
  const result=digest(blob);photoHashes.set(blob,result);
  try{return await result}catch(e){photoHashes.delete(blob);throw e}
 }
 async function checked(sha){
  const blob=await read('payload',sha);
  ensure(blob instanceof Blob&&await digest(blob)===sha,'档案文件不完整或校验不符。请核对备份。');
  return blob;
 }
 // Keep large data URLs out of JSON and save each original only once.
 function snapshot(d){
  const pictures=[];
  if(!d)return null;
  const raw=JSON.stringify(d,(k,v)=>{
   if(k!=='url'||typeof v!=='string'||!/^data:image\/(jpeg|png);base64,/.test(v))return v;
   return {image:pictures.push(v)-1};
  });
  return {raw,pictures};
 }
 async function pack(bundle){
  const pieces=new Map();
  async function add(blob){
   const id=await digest(blob);pieces.set(id,blob);return id;
  }
  const sha=bundle.file?await add(bundle.file):'';
  if(bundle.diskSha)ensure(sha===bundle.diskSha,'磁盘副本与归档文件摘要不符。');
  const draft=bundle.snapshot?await add(new Blob([bundle.snapshot.raw],{type:'application/json'})):'';
  // One hash and one Blob per original, with a reference at each position.
  const photos=[],seen=new Map();
  for(const url of bundle.snapshot?.pictures||[]){
   let id=seen.get(url);
   if(!id){
    const source=photoSource(url);
    id=await photoDigest(source);pieces.set(id,source);seen.set(url,id);
   }
   photos.push(id);
  }
  return {sha,draft,photos,pieces};
 }
 function url(blob){
  return new Promise((ok,fail)=>{
   const reader=new FileReader();
   reader.onload=()=>ok(reader.result);reader.onerror=()=>fail(reader.error);reader.readAsDataURL(blob);
  });
 }
 async function draft(r){
  const raw=await (await checked(r.draft)).text(),photos=[];
  const known=new Map();
  for(const hash of r.photos){
   if(!known.has(hash))known.set(hash,await url(await checked(hash)));
   photos.push(known.get(hash));
  }
  return unpack(raw,photos,r.events?await original(r.id):r);
 }
 function unpack(raw,photos,first){
  let position=0;
  const d=JSON.parse(raw,(k,v)=>{
   if(k==='url'&&v&&typeof v==='object'){
    ensure(v.image===position++&&photos[v.image],'原图引用不完整。');return photos[v.image];
   }
   return v;
  });
  ensure(photos.length===position,'文稿照片数量不符。');
  if(first)rules.checkSnapshot(first,rules.snapshotFacts(d,d?.format===projectDocs.format));
  return d?.format===projectDocs.format?projectDocs.normalize(d):validDraft(d);
 }
 // Dispatch can replace the addressee with the person who received the
 // document. Only the original entry identifies the saved draft and family.
 async function original(id){
  const [current,start]=await Promise.all([read('rows',id),read('log',[id,0])]);
  const row=start?.original;
  ensure(row&&current&&row.id===id&&row.sha&&Array.isArray(row.photos)&&
   ['id','family','version','kind','sha','draft','output','stamp'].every(k=>row[k]===current[k])&&
   JSON.stringify(row.photos)===JSON.stringify(current.photos),'缺少完整的归档记录。请刷新台账或核对备份。');
  return row;
 }
 // Keep photographs as digests instead of expanding data URLs.
 async function compareVersions(first,second,allowSeparate=false){
  const missing='缺少完整的归档记录，无法比较。请刷新台账或核对备份。';
  const a=await original(first),b=await original(second);
  const relation=archiveVersionDiff.relation(a,b);
  ensure(relation==='family'||allowSeparate&&relation==='possible','原始项目、房号或文书信息无法对应，无法比较这两份归档。');
  const seen=new Set();
  async function verify(sha){
   if(!seen.has(sha)){await checked(sha);seen.add(sha)}
  }
  async function snapshotFor(r){
   await verify(r.sha);
   if(!r.draft)return null;
   const raw=await (await checked(r.draft)).text();
   const inline=[];
   let pos=0;
   const value=JSON.parse(raw,function(k,v){
    ensure(!['__proto__','constructor','prototype'].includes(k),missing);
    if(k!=='url')return v;
    // Older Windows exports may keep small header images inline.
    if(typeof v==='string'){
     ensure(inline.length<2&&v.length<=245782&&/^data:image\/png;base64,/.test(v),missing);
     inline.push([this,v]);return null;
    }
    ensure(v&&v.image===pos&&Object.keys(v).length===1&&r.photos[pos],missing);
    return r.photos[pos++];
   });
   ensure(value&&typeof value==='object'&&!Array.isArray(value)&&pos===r.photos.length&&
    (value.format===projectDocs.format?value.kind===r.kind:r.kind==='工作联系函'&&(value.version===1||value.format==='letter-assistant/v1')),missing);
   rules.checkSnapshot(r,rules.snapshotFacts(value,value.format===projectDocs.format));
   for(const [owner,v]of inline)owner.url=await digest(new Blob([from64(v)]));
   for(const sha of r.photos)await verify(sha);
   return value;
  }
  try{
   const left=await snapshotFor(a),right=await snapshotFor(b);
   return archiveVersionDiff.compare(a,b,left,right);
  }catch(_){
   // JSON parser diagnostics can contain excerpts from the original document.
   throw Error('成品、快照或图片不完整，或校验不符，无法比较。请核对本机备份。');
  }
 }
 function reset(){session=null}
 function resume(r){session={key:rules.identity(r),family:r.family}}
 function prepare(d,m,name,output){
  const meta=rules.extract(d||{},m||{},name);
  const key=rules.identity(meta);
  if(!session||session.key!==key)session={key,family:uuid()};
  return {meta,name,output,snapshot:snapshot(d),family:session.family};
 }
 function broadcast(r){
  document.dispatchEvent(new CustomEvent('filingchange',{detail:r}));
 }
 function updateSignal(){
  const el=$('filingButton');if(!el)return;
  const error=failures.size;
  el.classList.toggle('hasError',!!error);
  el.textContent=error?'存档失败 '+error:'发文台账';
  el.title=error?'打开后可重试或取回未存档的文件':'本机留存的成品、发文与跟进记录';
 }
 // Incoming blobs have already been hashed. Small objects can be restored
 // directly at that same key. For larger originals, verify the persisted bytes
 // before reusing them so a bad copy cannot poison a second, healthy export.
 // Hash outside the write transaction and bound reads to one blob at a time.
 async function reusable(pieces,store='payload',open=db){
  const candidates=[...pieces].filter(([,b])=>b.size>=64*1024);
  const good=new Set();
  if(!candidates.length)return good;
  const stored=await transaction([store],(s,next,done)=>{
   const out=new Map();
   for(const [key] of candidates)next(s(store).get(key),f=>{if(f)out.set(key,f)});
   done(out);
  },'readonly',open);
  for(const [key,source] of candidates){
   const old=stored.get(key);
   if(old instanceof Blob&&old.size===source.size&&old.type===source.type&&await digest(old)===key)good.add(key);
  }
  return good;
 }
 function putVerified(store,next,pieces,reuse){
  for(const [key,body] of pieces){
   if(!reuse.has(key))store.put(body,key);
   else next(store.getKey(key),found=>{if(found===undefined)store.put(body,key)});
  }
 }
 async function persist(bundle){
  const log=globalThis.letterLog?.operation?.('ARCHIVE_ADD','web','pack');
  try{
   const result=await storeBundle(bundle,log);
   log?.ok();return result;
  }catch(e){log?.fail(e?.name==='QuotaExceededError'?'quota':'error');throw e}
 }
 async function storeBundle(bundle,log){
  const {meta,name,output,file,family,mode,id,stamp}=bundle;
  const {sha,draft,photos,pieces}=await pack(bundle);
  log?.at('verify');
  const reuse=await reusable(pieces);
  const r={...meta,id,stamp,created:local(new Date(stamp)),mode,output,family,name,sha,bytes:file?.size||0,draft,photos,events:0};
  log?.at('write');
  const saved=await transaction(stores,(s,next,done)=>{
   const rows=s('rows'),payload=s('payload');
   putVerified(payload,next,pieces,reuse);
   next(rows.index('family').getAll(family),versions=>{
    // Restoring one archived revision can leave deliberate gaps.
    r.version=versions.reduce((n,v)=>Math.max(n,v.version),0)+1;
    rows.add(r);
    s('log').add({item:id,step:0,at:stamp,original:r});
    done(r);
   });
  },'readwrite');
  failures.delete(id);updateSignal();broadcast(saved);return saved;
 }
 function queue(bundle){
  // A refresh can recreate the retry button while the previous write is
  // still in flight. Give both callers the same result, including errors.
  if(writes.has(bundle.id))return writes.get(bundle.id);
  const work=serial.then(()=>persist(bundle)).finally(()=>writes.delete(bundle.id));
  writes.set(bundle.id,work);
  serial=work.catch(error=>{
   // Keep failed outputs accessible while this window stays open.
   failures.set(bundle.id,bundle);
   updateSignal();
   notify('成品已生成，但本机存档失败。请在发文台账中另存或重试。');
   broadcast(null);
  });
  return work;
 }
 function retry(id){
  if(writes.has(id))return writes.get(id);
  const bundle=failures.get(id);
  return bundle?queue(bundle):Promise.resolve();
 }
 function commit(p,file,mode){
  return queue({...p,file,mode,id:uuid(),stamp:Date.now()});
 }
 function capture(file,name,request,p){
  if(!p)return request;
  if(!nativeSave()){
   commit(p,file,'generated');
   return request;
  }
  const id=request||String(--sequence);
  waiting.set(id,{p,file});return id;
 }
 function saved(id,ok,out={}){
  const w=waiting.get(id);if(!w)return;
  waiting.delete(id);
  if(ok){
   documentCheck.record({no:w.p.meta.number,subject:w.p.meta.title});
   commit({...w.p,name:out.name||w.p.name,diskSha:out.sha},w.file,'saved');
  }
 }
 function message(text,d,m={}){
  const title=(d.title||d.kind||'群消息').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,68);
  const p=prepare(d,m,title+'.txt','文字');
  const blob=new Blob([text],{type:'text/plain;charset=utf-8'});
  let receipt;
  return ()=>receipt||(receipt=commit(p,blob,'copied'));
 }
 // Freeze the text and draft before the clipboard prompt. A late success
 // belongs to the original draft. Never select or replace a newer draft.
 async function copyMessage(text,d,area,success){
  const stamp=projectUI.stamp;
  if(!area.isConnected||projectUI.kind!==d.kind||copying.has(stamp))return false;
  if(!text.trim()){notify('请先填写要复制的文字。');return false}
  if(area.readOnly)area.value=text;
  if(area.value!==text)return false;
  const panel=area.closest('details');
  function select(){
   if(panel)panel.open=true;
   area.hidden=false;area.focus();area.select();
  }
  let record;
  try{record=message(text,d)}
  catch(_){select();notify('无法准备存档，文字已选中，请手动复制。');return false}
  const owner=session;
  const current=()=>area.isConnected&&session===owner&&stamp===projectUI.stamp&&area.value===text;
  copying.add(stamp);
  try{
   let ok=false;
   try{
    if(navigator.clipboard?.writeText)ok=await navigator.clipboard.writeText(text)!==false;
   }catch(_){}
   if(!ok){
    if(!current())return false;
    const open=panel?.open;
    select();
    try{
     ok=current()&&document.activeElement===area&&area.selectionStart===0&&area.selectionEnd===text.length&&document.execCommand('copy')===true;
    }catch(_){}
    if(!ok){
     if(current())notify('文字已选中，请用系统快捷键复制。未自动存档。');
     return false;
    }
    if(panel&&current())panel.open=open;
   }
   record();
   if(current()){
    if(!panel&&area.readOnly)area.hidden=true;
    notify(success);
   }
   return true;
  }finally{copying.delete(stamp)}
 }
 function beginPDF(d,m){
  const name=(m.subject||d.kind||'文稿').slice(0,70).replace(/[\\/:*?"<>|\x00-\x1f]/g,'-')+'.pdf';
  activePDF={p:prepare(d,m,name,'PDF'),parts:[],size:0,version:revision,stamp:projectUI.stamp};
 }
 function pdfData(payload,index){
  ensure(activePDF&&index===activePDF.parts.length,'PDF 分块顺序错误。');
  const bytes=from64('data:,'+payload);
  activePDF.parts.push(bytes);activePDF.size+=bytes.length;return bytes.length;
 }
 async function receivePDF(token,name,bytes,diskSha){
  const item=activePDF;
  if(!item)return true;
  if(!/^[0-9a-f-]{36}$/i.test(token)||!/^[a-f0-9]{64}$/.test(diskSha))return false;
  try{
   const response=await fetch('letterfile://local/pdf/'+token,{credentials:'omit'});
   if(!response.ok)return false;
   const file=await response.blob();
   if(file.type!=='application/pdf'||!bytes||bytes!==file.size)return false;
   if(activePDF!==item)return true;
   activePDF=null;
   commit({...item.p,name:name||item.p.name,diskSha},file,'saved');
   return true;
  }catch(_){return false}
 }
 function finishPDF(success,name,bytes,diskSha){
  const item=activePDF;activePDF=null;
  // Cancelling the native save panel never starts a capture or changes the DOM.
  if(item&&!success)globalThis.letterFormFields?.endPDF?.();
  if(!success||!item)return;
  if(bytes<=0||item.size!==bytes){notify('PDF 已保存，归档数据不完整。请保留已保存的文件。');return}
  commit({...item.p,name:name||item.p.name,diskSha},new Blob(item.parts,{type:'application/pdf'}),'saved');
 }
 async function append(id,values,expected){
  const log=globalThis.letterLog?.operation?.('LEDGER_ADD','web','read');
  try{
   const result=await registerFollowUp(id,values,expected,log);
   log?.ok();return result;
  }catch(e){log?.fail(e?.name==='QuotaExceededError'?'quota':'error');throw e}
 }
 async function registerFollowUp(id,values,expected,log){
  followUps++;
  const updated=await transaction(['rows','log'],(s,next,done)=>{
   const rows=s('rows');
   next(rows.get(id),r=>{
    log?.at('verify');
    ensure(r&&r.events===expected,'另一窗口已更新记录，请刷新后再登记。');
    const e=rules.event(r,values);
    const row=rules.reduce(r,e);
    log?.at('write');
    s('log').add({item:id,step:row.events,at:Date.now(),event:e});
    rows.put(row);done(row);
   });
  },'readwrite').finally(()=>{followUps--});
  broadcast(updated);return updated;
 }
 async function manual(meta){
  const clean=rules.extract({kind:meta.kind,title:meta.title,number:meta.number,to:meta.recipient,date:meta.date,
   job:{project:meta.project},rect:{room:meta.room,due:meta.due,actions:meta.requirement}});
  ensure(rules.str(meta.kind)&&rules.str(meta.title),'请填写文种和标题。');
  return commit({meta:clean,name:'',output:'历史补录',family:uuid()},null,'manual');
 }
 return {summary,history,read,checked,original,compareVersions,digest,photoDigest,draft,prepare,reset,resume,capture,saved,message,copyMessage,beginPDF,pdfData,receivePDF,finishPDF,manual,append,
   transaction,snapshot,unpack,url,reusable,putVerified,dbName,stores,updateSignal,failures,retry,flush:()=>serial,
   get nativeSave(){return nativeSave()},
   get printing(){return !!activePDF},
   get printChanged(){return !!activePDF&&(activePDF.version!==revision||activePDF.stamp!==projectUI.stamp)},
   get pending(){return waiting.size+copying.size+writes.size+followUps},watchMetadata,get metadataEpoch(){return metadataEpoch},get database(){return connection}};
})();
