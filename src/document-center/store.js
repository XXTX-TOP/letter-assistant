// The center is a view of existing drafts. Only opaque identities, visit times,
// stars and explicit system-file names belong to its own localStorage key.
(() => {
 'use strict';
 const LETTER='bfwy.letter.draft.1', PROJECT='bfwy.project.document.1.';
 const SHELF='bfwy.draft.recent.1', PHOTO='bfwy.photo-drafts.1', META='bfwy.document.center.1';
 const letterKind='工作联系函', projectFormat='project-document/v1';
 const LIMIT={keys:2048,slots:192,heads:192,files:80,history:512,raw:2*1024*1024,total:8*1024*1024,meta:256*1024};
 const hex=/^[a-f0-9]{64}$/, uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
 const localId=/^[rsp]-[a-f0-9]{64}$/;
 const time=t=>Number.isSafeInteger(t)&&t>0&&t<=8640000000000000?t:0;
 const str=v=>typeof v==='string'?v.trim():'';
 const label=v=>str(v).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,220);
 const safeName=v=>str(v)&&v.length<=220&&!/[\\/:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v)&&!/^\.{1,2}$/.test(v);
 const error=(code,message)=>Object.assign(new Error(message),{code});
 const stale=()=>error('STALE','该版本已更改或已移除，请刷新文档中心。');
 const slot=k=>typeof k==='string'&&(k===LETTER||k.startsWith(PROJECT)&&k.length>PROJECT.length&&k.length<160&&
  !['last','profiles'].includes(k.slice(PROJECT.length))&&!k.endsWith('.last'));
 async function hash(raw){
  const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
 }
 async function versionOf(raw){
  if(typeof raw!=='string'||!raw||raw.length>LIMIT.raw)throw error('INVALID','无法识别已保存的版本。');
  return hash(raw);
 }
 // For cold start we cannot load the editor or the template library. These
 // fingerprints represent only *stock* seeded fields, never a user's draft.
 // The fixture in tests/document-center/store.cjs checks the source defaults.
 const recipient='6f3ac77318c2fb649dec480c5ae0ccad8aea5ac5566df0b06ddab0eb0ca4f46e';
 const starterBodies={
  '会议通知':'2c42c18e0e20291a857ed19104a65657c76bf64b097ebab432159904049c99ae',
  '工作日报':'f614673c8a6e467c963901171f832edc42b0f0d3883752da3291ad3bba2c6278',
  '人员分工':'7e956f749826aed7063e3eb1ebd4b7f09a851fa32c1dcb72ca2c448328b6a27f'
 };
 const starterFields=new Set([
  '645af760327748d3f188a840a51807222e78574f1c0d4041fc8e63b5db5ff5b9', // rect
  '8f70e605176b915fdf2f99a48c320a8a39155620c69c4b3d05720fb9b1868bf0', // request
  'de0b449cf3cf7fef505b26c323b9eb16496d2960b3f64efcca2ddae2daaf5ef5', // daily
  '126f72498ff1b90eaee7e4d8c8e48371f0582f37f0fb6d7a7ec747c5009fbb41', // job
  'e435ffaa193af7adff7dbb7f6dbd658b6e6e82d2f57988cc8f4d9adf6dfd0099', // handover
  '202a3947525ccbdb62a7b437c0c13c9def19e207e2dad9fe504f18f4471a4ab1',
  '246d7740e3c0e520aa74d8905b48255cec27efabfe533591109073d8b5b9c003', // resident forms
  'f19f259808d236dc1adceb2e977f10f56bea3d530253e0990d3dd84a8b8bed06',
  '2459697b2e3d0ece03d0825d699568c55b3a7e14e82ec5a8936d4f608fb5a1b2',
  '010d6be4adbf708fbaaf7f41107adcb7c7a18c029f0a508dea43f10ec7b0f38e',
  '581f321b1e9036bb42724329b0cff7f5991d17309201c0e7406e931a305169f5',
  'fec258bdc2e49ee986ade46428178a6dc617f374d2ca36c06d4012587544aee9', // contracts
  'ad0e6f39e1ce8e48deb1c5be28021aee0355756572757361580a29bb52a18475',
  '3fa4feb8e848fdfc760c21b6035440b483116e88d02eccaf223bfc0f5bccadad'
 ]);
 // Empty table rows, generated dates, visual switches and formatting never
 // turn a newly-created document into an edited one.
 function values(obj,depth=0,budget={left:16384}){
  if(typeof obj==='string')return str(obj);
  if(!obj||typeof obj!=='object')return [];
  if(depth>=10)throw error('INVALID','草稿嵌套过深。');
  const pairs=[],keys=Object.keys(obj);
  if((budget.left-=keys.length)<0)throw error('INVALID','草稿字段过多。');
  for(const key of keys.sort()){
   const v=values(obj[key],depth+1,budget);
   if(v.length)pairs.push([key,v]);
  }
  return pairs;
 }
 function section(d,key){
  const fields={...d[key]};
  if(key==='sheet')delete fields.issued;
  if(key==='handover'){delete fields.year;delete fields.month;delete fields.day}
  return values(fields);
 }
 async function edited(d,blank){
  if(d.sheet?.photos?.length||d.blocks?.some(b=>b.pics?.length||['trade','drawing','place','problem','advice','caption'].some(k=>str(b[k]))))return true;
  if(d.format!==projectFormat){
   if(['subject','body','seq','attachment','agent','receiver','closing'].some(k=>str(d[k])))return true;
   return !!str(d.to)&&await hash(str(d.to))!==recipient;
  }
  if(['number','contact','attachments','clock','host','recorder','attendees','excused','theme','afterTable','confirmation','scope','period','masthead'].some(k=>str(d[k]))||
   values(d.rows).length||values(d.dispatch).length)return true;
  const k=d.kind;
  let base;
  try{base=blank?.(k,d.contract?.type)}catch{/* A cold store has no catalog. */}
  const defaults=base||{
   title:k==='整改通知书'?'装修整改通知书':/^(人员分工|工作日报)$/.test(k)?'____月____日｜________'+k:k,
   closing:k==='整改通知书'?'特此通知。':k==='项目请示'?'妥否，请领导批示。':'',
   to:k==='整改通知书'?'业主/房屋使用人':k==='项目请示'?'分公司领导':k==='会议通知'?'各位参会人员':'',
   venue:'物业办公室',tableTitle:'重点工作完成节点'
  };
  // normalize() derives these titles from other fields, even on an empty form.
  if(!d.daily&&!d.handover&&!d.contract&&!d.sheet&&str(d.title)&&str(d.title)!==str(defaults.title))return true;
  if(['to','closing','venue','tableTitle'].some(f=>str(d[f])&&str(d[f])!==str(defaults[f])))return true;
  if(str(d.body)&&d.body!==base?.body&&(!starterBodies[k]||await hash(d.body)!==starterBodies[k]))return true;
  for(const field of ['rect','request','daily','job','handover','sheet','contract']){
   if(!d[field])continue;
   const contents=section(d,field);
   if(!contents.length)continue;
   const signature=JSON.stringify(contents);
   if(base?.[field]&&signature===JSON.stringify(section(base,field)))continue;
   if(!starterFields.has(await hash(signature)))return true;
  }
  return false;
 }

 // Read at most one header per known working slot and pinned entry. Opening a
 // nonexistent store in an older WebKit must not create an empty database.
 function readHeads(indexed,key){
  if(!indexed)return Promise.resolve([]);
  return new Promise((resolve,reject)=>{
   let db,done=false;
   const finish=(err,rows)=>{
    db?.close();
    if(done)return;
    done=true;
    clearTimeout(timer);
    if(err)reject(err);else resolve(rows||[]);
   };
   const unavailable=()=>finish(error('PHOTO','暂时无法读取带图草稿。'));
   const timer=setTimeout(unavailable,2000);
   async function start(){
    if(indexed.databases){
     const dbs=await indexed.databases();
     if(done||!dbs.some(item=>item.name===PHOTO))return finish();
    }
    const req=indexed.open(PHOTO);
    req.onblocked=req.onerror=unavailable;
    req.onupgradeneeded=()=>{req.transaction.abort();finish()};
    req.onsuccess=()=>{
     db=req.result;
     if(done)return db.close();
     try{
      if(!db.objectStoreNames.contains('heads'))return unavailable();
      const tx=db.transaction(['heads'],'readonly');
      const heads=tx.objectStore('heads');
      const rows=key?heads.get(key):heads.getAll(undefined,LIMIT.heads+1);
      tx.onabort=tx.onerror=unavailable;
      tx.oncomplete=()=>finish(null,key?(rows.result?[rows.result]:[]):rows.result);
     }catch{unavailable()}
    };
   }
   start().catch(unavailable);
  });
 }
 const externalId=id=>typeof id==='string'&&id.startsWith('x-')&&uuid.test(id.slice(2));
 function fileInfo(input){
  const {uuid:id,title,kind,format,modified,missing}=input||{};
  if(typeof id!=='string'||!uuid.test(id)||!safeName(title)||!safeName(kind||'文件')||
   typeof format!=='string'||!/^[a-z0-9]{1,16}$/i.test(format))throw error('INVALID','请使用系统文件标识和显示文件名。');
  return {uuid:id.toLowerCase(),title:str(title),kind:str(kind)||'文件',format:format.toLowerCase(),modified:time(modified),missing:!!missing};
 }
 // Validate and re-project every field when loading metadata. Do not copy
 // arbitrary properties, file handles, paths or payloads across writes.
 function decode(raw){
  const state={cleared:0,clears:0,items:new Map(),files:new Map()};
  if(!raw)return state;
  if(raw.length>LIMIT.meta)throw Error();
  const data=JSON.parse(raw);
  if(data.schema!==1||!Array.isArray(data.items)||!Array.isArray(data.files)||
   data.items.length>LIMIT.history||data.files.length>LIMIT.files)throw Error();
  state.cleared=time(data.cleared);
  if(Number.isSafeInteger(data.clears)&&data.clears>0)state.clears=data.clears;
  // Keep valid neighbours readable, but never persist a partial repair.
  for(const f of data.files){
   try{
    const entry=fileInfo(f);
    if(typeof f.version!=='string'||!hex.test(f.version))throw Error();
    state.files.set('x-'+entry.uuid,{...entry,version:f.version});
   }catch{state.damaged=true}
  }
  for(const item of data.items){
   const {id,version,accessed,modified,favorite,origin}=item||{};
   if(typeof id!=='string'||!(localId.test(id)||state.files.has(id))||typeof version!=='string'||!hex.test(version)){
    state.damaged=true;continue;
   }
   state.items.set(id,{id,version,accessed:time(accessed),modified:time(modified),favorite:favorite===true,origin:origin==='saved'?'saved':'opened'});
  }
  return state;
 }

 globalThis.createLetterCenterStore=function createLetterCenterStore(options={}){
  const issues=new Set();
  const now=()=>time((options.now||Date.now)())||1;
  const storage=()=>options.storage===undefined?globalThis.localStorage:options.storage;
  let memory,refs=new Map(),scan=0,listed=false,templateSource;
  function get(key){
   try{return storage().getItem(key)}
   catch{issues.add('storageDenied');return null}
  }
  function metadata(){
   if(memory)return memory;
   try{
    const data=decode(get(META));
    if(data.damaged){issues.add('metadataInvalid');memory=data}
    return data;
   }
   catch{issues.add('metadataInvalid');return memory=decode(null)}
  }
  function commit(data){
   const raw=JSON.stringify({schema:1,cleared:data.cleared,clears:data.clears,items:Array.from(data.items.values()),files:Array.from(data.files.values())});
   if(raw.length>LIMIT.meta)throw error('LIMIT','文档中心记录已满。');
   try{
    // If a prior write failed, the tab's private state may have diverged
    // from another window. Never flush that entire snapshot over new data.
    if(memory||issues.has('metadataInvalid')||issues.has('storageDenied'))throw Error();
    storage().setItem(META,raw);
    memory=undefined;issues.delete('quota');
   }catch{
    memory=data;
    if(!issues.has('metadataInvalid')&&!issues.has('storageDenied'))issues.add('quota');
   }
  }
  function status(){
   return {persistent:!memory&&!issues.has('storageDenied'),issues:Array.from(issues)};
  }
  function blank(kind,type){
   if(options.blank)return options.blank(kind,type);
   if(typeof projectDocs==='undefined')return null;
   const seed=projectDocs.blank(kind);
   if(type&&typeof projectContract!=='undefined')seed.contract=projectContract.blank(type);
   return seed;
  }
  function available(row,data){
   const old=data.items.get(row.id);
   const item=old?.version===row.version?old:null;
   const modified=item?.modified||row.modified;
   // A timestamp inherited from the old shelf is not evidence of an open.
   // Once cleared, earlier drafts cannot reappear just by listing them.
   const inherited=!item&&row.source!=='external'&&modified>data.cleared?modified:0;
   const accessed=item?.accessed||inherited;
   return {...row,modified,accessed,favorite:!!item?.favorite,
    accessOrigin:!accessed?'none':item?.accessed?item.origin:'saved'};
  }
  function update(data,row,action,at=now(),previousVersion='',cleared=false){
   if(row.source==='external'&&data.files.get(row.id)?.version!==row.version)throw stale();
   const current=available(row,data);
   const {id,version}=current;
   const item={id,version,favorite:current.favorite,modified:current.modified,accessed:current.accessed,origin:current.accessOrigin};
   if(action==='toggle')item.favorite=!item.favorite;
   else{
    item.accessed=cleared?current.accessed:at;item.origin=action;
    if(action==='saved'){
     item.modified=at;
     // The host supplies a predecessor only for the same live document.
     // A reused key, an identical title or a stale predecessor proves nothing.
     const prior=data.items.get(id);
     if(prior?.favorite&&previousVersion===prior.version)item.favorite=true;
    }
   }
   if(!data.items.has(id)&&data.items.size>=LIMIT.history){
    let oldest;
    for(const v of data.items.values())if(!v.favorite&&!externalId(v.id)&&(!oldest||v.accessed<oldest.accessed))oldest=v;
    if(!oldest)throw error('LIMIT','本机收藏已满，请先取消部分收藏。');
    data.items.delete(oldest.id);
   }
   // Preserve order even if two successful opens share one millisecond.
   if(action!=='toggle')data.items.delete(id);
   data.items.set(id,item);commit(data);
   return available(row,data);
  }
  function getShelf(){
   const raw=get(SHELF);
   if(!raw)return [];
   try{
    if(raw.length>LIMIT.raw)throw Error();
    const records=JSON.parse(raw);
    if(!Array.isArray(records)||records.length>12)throw Error();
    let size=0;
    return records.filter(r=>{
     if(!r||typeof r.raw!=='string'||!time(r.time)||size+r.raw.length>550000){
      issues.add('shelfInvalid');return false;
     }
     size+=r.raw.length;
     return true;
    });
   }catch{issues.add('shelfInvalid');return []}
  }
  function keys(){
   const result=[LETTER];
   try{
    const s=storage(),n=s.length;
    if(n>LIMIT.keys)issues.add('truncated');
    for(let i=0;i<Math.min(n,LIMIT.keys);i++){
     const key=s.key(i);
     if(!slot(key)||key===LETTER)continue;
     if(result.length>=LIMIT.slots){issues.add('truncated');break}
     result.push(key);
    }
   }catch{issues.add('storageDenied')}
   return result;
  }
  async function fromText(raw,key,saved,prior,shelfRefs){
   if(!raw)return null;
   if(raw.length>LIMIT.raw){issues.add('truncated');return null}
   // Always verify the full revision. Neither matching lengths nor a slot
   // name is reliable, even when the storage event has not yet arrived.
   const verified=prior||shelfRefs?await versionOf(raw):null;
   if(prior&&verified===prior.version)return {row:prior,key};
   const pinned=!key&&['手动保存','另存时'].includes(saved.reason);
   // The shelf is frequently reordered. Its rows are addressed by the
   // digest of the entire draft, not by index or label. The original
   // version also binds the save time. Never cache the parsed draft.
   if(shelfRefs){
    const row=shelfRefs.get('s-'+verified)?.row;
    if(row?.source==='shelf'&&row.modified===saved.time&&row.pinned===pinned)return {row,key};
   }
   const d=JSON.parse(raw);
   const project=d?.format===projectFormat;
   const kind=project?str(d.kind):letterKind;
   if(!kind||kind.length>120||(!project&&(!d||d.kind||(d.format?d.format!=='letter-assistant/v1':d.version!==1))))throw Error();
   if(key){
    const suffix=kind==='项目合同'?'.'+d.contract?.type:'';
    if(key!==(project?PROJECT+kind+suffix:LETTER))throw Error();
   }
   if(!await edited(d,blank))return null;
   const group=label([d.sheet?.project,d.daily?.project,d.request?.project,d.contract?.project,d.handover?.project,d.job?.project].find(str));
   const title=label([d.sheet?.headline,d.subject,d.title,group,d.rect?.room,d.sheet?.room,d.sheet?.site,d.sheet?.place].find(str))||kind;
   const digest=verified||await versionOf(raw),id=key?prior?.id||'r-'+await hash(key):'s-'+digest;
   const version=key?digest:await hash(digest+'|'+saved.time);
   const row={id,version,title,kind,project:group,format:'json',modified:key?0:saved.time,source:key?'recovery':'shelf',pinned,missing:false};
   return {row,key,draft:d};
  }
  async function headers(key){
   try{
    let rows;
    if(options.listPhotos)rows=await options.listPhotos();
    else if(options.photos)rows=await options.photos.list();
    else rows=await readHeads(options.indexedDB===undefined?globalThis.indexedDB:options.indexedDB,key);
    if(!Array.isArray(rows))throw Error();
    if(rows.length>LIMIT.heads)issues.add('truncated');
    issues.delete('photoUnavailable');
    return rows.slice(0,LIMIT.heads);
   }catch{issues.add('photoUnavailable');return []}
  }
  async function fromHead(h,photoIDs){
   if(!h||!str(h.kind)||h.kind.length>120||typeof h.id!=='string'||typeof h.revision!=='string'||!hex.test(h.revision)||!time(h.time)||
     (h.pinned?!/^pin:\d{1,10}(?:-\d{1,10}){3}$/.test(h.id):h.id!=='work:'+h.kind))return null;
   // The public slot id is a pure function of the exact storage key. A
   // version, timestamp, title or pin state must still come from this read.
   const id=photoIDs?.get(h.id)||'p-'+await hash(h.id);
   const row={id,version:h.revision,title:label(h.label)||label(h.kind),kind:label(h.kind),project:'',format:'json',modified:h.time,
    source:'photo',pinned:!!h.pinned,missing:false};
   return {row,key:h.id};
  }
  function fromFile(id,f){
   return {row:{id,version:f.version,title:f.title,kind:f.kind,format:f.format,modified:f.modified,missing:f.missing,
    project:'',source:'external',pinned:false},key:f.uuid};
  }
  async function list(){
   const ticket=++scan,found=new Map(),active=new Set();
   const source=options.blank||(typeof projectDocs==='undefined'?null:projectDocs);
   const previous=new Map();
   let photoIDs;
   const sameLibrary=templateSource===source?refs:null;
   if(sameLibrary){
    for(const {key,row} of sameLibrary.values()){
     if(row.source==='recovery')previous.set(key,row);
     else if(row.source==='photo')(photoIDs??=new Map()).set(key,row.id);
    }
   }
   for(const name of ['truncated','recoveryInvalid','photoInvalid','shelfInvalid'])issues.delete(name);
   if(!globalThis.crypto?.subtle||typeof TextEncoder==='undefined')issues.add('digestUnavailable');
   function add(entry){
    if(!entry)return;
    const {row,key}=entry;
    // Never retain the parsed body, raw JSON, photo list or image blobs.
    if(!found.has(row.id)||found.get(row.id).row.modified<row.modified)found.set(row.id,{row,key});
   }
   const photos=headers();
   let size=0;
   for(const key of keys()){
    const raw=get(key);
    if(!raw)continue;
    if(raw.length>LIMIT.raw){issues.add('truncated');continue}
    if(size+raw.length>LIMIT.total){issues.add('truncated');break}
    size+=raw.length;
    try{add(await fromText(raw,key,null,previous.get(key)))}catch{issues.add('recoveryInvalid')}
   }
   for(const head of await photos){
    if(issues.has('digestUnavailable'))break;
    const entry=await fromHead(head,photoIDs);
    if(!entry){issues.add('photoInvalid');continue}
    if(!head.pinned&&get(PHOTO+'.active.'+head.kind)===head.revision)active.add(head.kind);
    add(entry);
   }
   const working=new Set();
   for(const [id,{row}] of found){
    if(row.source!=='recovery')continue;
    if(active.has(row.kind))found.delete(id);else working.add(row.version);
   }
   const shelf=[];
   for(const r of getShelf()){
    try{
     const entry=await fromText(r.raw,null,r,null,sameLibrary);
     if(entry)shelf.push({row:entry.row,key:null});
    }catch{issues.add('shelfInvalid')}
   }
   const data=metadata();
   for(const entry of shelf){
    const {id,pinned}=entry.row;
    if(!pinned&&working.has(id.slice(2))&&!data.items.has(id))continue;
    add(entry);
   }
   for(const [id,f] of data.files)add(fromFile(id,f));
   if(ticket===scan){refs=found;listed=true;templateSource=source}
   const order=new Map(Array.from(data.items.keys(),(id,i)=>[id,i+1]));
   return Array.from(found.values(),({row})=>available(row,data))
    .sort((a,b)=>b.accessed-a.accessed||(a.accessed&&(order.get(b.id)||0)-(order.get(a.id)||0))||
     b.modified-a.modified||a.id.localeCompare(b.id));
  }
  async function selected(id,version){
   if(typeof id!=='string'||!(localId.test(id)||externalId(id)))throw stale();
   if(!refs.has(id)&&!listed)await list();
   const ref=refs.get(id);
   if(!ref||version!==undefined&&ref.row.version!==version)throw stale();
   const {row,key}=ref;
   if(row.source==='external'){
    const f=metadata().files.get(id);
    if(!f||f.version!==row.version)throw stale();
    return fromFile(id,f);
   }
   if(row.source==='photo'){
    const head=(await headers(key)).find(h=>h?.id===key);
    const current=await fromHead(head);
    if(!current||current.row.version!==row.version)throw stale();
    return current;
   }
   if(row.source==='recovery'){
    const raw=get(key);
    if(!raw||raw.length>LIMIT.raw||await hash(raw)!==row.version)throw stale();
    const active=get(PHOTO+'.active.'+row.kind);
    if(active){
     const heads=await headers('work:'+row.kind);
     if(issues.has('photoUnavailable')||heads.some(h=>h?.id==='work:'+row.kind&&h.revision===active))throw stale();
    }
    if(get(key)!==raw||get(PHOTO+'.active.'+row.kind)!==active)throw stale();
    return {row,key,draft:JSON.parse(raw)};
   }
   for(const r of getShelf()){
    if(r.time!==row.modified||'s-'+await hash(r.raw)!==row.id)continue;
    if(!getShelf().some(v=>v.time===r.time&&v.raw===r.raw))throw stale();
    return {row,key,draft:JSON.parse(r.raw)};
   }
   throw stale();
  }
  async function resolve(id,version){
   if(typeof version!=='string'||!hex.test(version))throw stale();
   const entry=await selected(id,version);
   if(entry.row.source==='external'){
    if(entry.row.missing)throw error('MISSING','找不到此文件，请重新选择。');
    return {external:true,uuid:entry.key,format:entry.row.format};
   }
   if(entry.row.source!=='photo')return entry.draft;
   // Only the existing photo reader is allowed to reconstruct a document.
   // It verifies checksums, image bytes, kind and dispatch-specific rules.
   let library=options.photos;
   if(!library)try{library=photoDrafts}catch{/* The editor is still loading. */}
   let draft;
   if(options.readPhoto)draft=await options.readPhoto(entry.key,version);
   else if(library?.read)draft=await library.read(entry.key,version);
   else throw error('NOT_READY','请先加载带图草稿读取器。');
   await selected(id,version);
   if(!draft||(draft.kind||letterKind)!==entry.row.kind)throw stale();
   return draft;
  }
  async function touch(id,version){
   const start=metadata().clears;
   const {row}=await selected(id,version);
   if(row.missing)throw error('MISSING','找不到此文件，请重新选择。');
   const data=metadata();
   return start===data.clears?update(data,row,'opened'):available(row,data);
  }
  async function toggle(id,version){
   const {row}=await selected(id,version);
   return update(metadata(),row,'toggle').favorite;
  }
  function clearHistory(){
   const data=metadata();
   // Unlike wall time, this counter distinguishes two clears in the same
   // millisecond and an older async callback finishing in another window.
   data.clears=data.clears===Number.MAX_SAFE_INTEGER?1:data.clears+1;
   data.cleared=Math.max(data.cleared,now());
   for(const {row} of refs.values())if(row.source==='shelf'||row.source==='photo')data.cleared=Math.max(data.cleared,row.modified);
   for(const [id,item] of data.items){
    if(!externalId(id))data.cleared=Math.max(data.cleared,item.modified);
    item.accessed=0;
    if(!item.favorite&&!item.modified)data.items.delete(id);
   }
   for(const id of data.files.keys()){
    if(!data.items.get(id)?.favorite){data.files.delete(id);data.items.delete(id);refs.delete(id)}
   }
   commit(data);
   return status().persistent;
  }
  async function recordSave(key,raw,when=now(),previousVersion='',onCommit){
   if(!slot(key)||typeof raw!=='string'||!time(when)||get(key)!==raw)return null;
   const start=metadata().clears;
   let entry;
   try{entry=await fromText(raw,key)}catch{issues.add('recoveryInvalid');return null}
   if(!entry||get(key)!==raw||get(PHOTO+'.active.'+entry.row.kind))return null;
   const {row}=entry;
   if(typeof previousVersion==='function'){
    // A just-reopened, starred draft may not yet have a writer receipt.
    // Defer hashing the previous revision until it actually has a star.
    const prior=metadata().items.get(row.id);
    previousVersion=prior?.favorite?await previousVersion():'';
    if(get(key)!==raw||get(PHOTO+'.active.'+row.kind))return null;
   }
   refs.set(row.id,{key,row});
   const data=metadata();
   const saved=update(data,row,'saved',when,previousVersion,start!==data.clears);
   // Publish the exact committed version before another microtask can save.
   onCommit?.(saved);
   return saved;
  }
  async function rememberFile(input){
   const file=fileInfo(input);
   const id='x-'+file.uuid;
   const start=metadata().clears;
   file.version=await hash(JSON.stringify([file.uuid,file.format,file.modified,file.title]));
   const data=metadata();
   if(start!==data.clears)return available(fromFile(id,file).row,data);
   if(!data.files.has(id)&&data.files.size>=LIMIT.files){
    const oldest=Array.from(data.files.keys()).filter(k=>!data.items.get(k)?.favorite)
     .sort((a,b)=>(data.items.get(a)?.accessed||0)-(data.items.get(b)?.accessed||0))[0];
    if(!oldest)throw error('LIMIT','本机文件收藏已满，请先取消部分收藏。');
    data.files.delete(oldest);data.items.delete(oldest);refs.delete(oldest);
   }
   const entry=fromFile(id,file);
   data.files.set(id,file);
   refs.set(id,entry);
   if(!file.missing)return update(data,entry.row,'opened');
   commit(data);return available(entry.row,data);
  }
  return {list,resolve,touch,toggle,recordSave,rememberFile,clearHistory,status,versionOf};
 };
})();
