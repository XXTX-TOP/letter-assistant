// Portable archive. Metadata and immutable bytes have separate digests.
// A pack carries the original registration and subsequent actions, never a
// trusted "sent" or "completed" flag. Replay the normal business checks.
const archivePack=(()=>{
 const A=filing,R=dispatchRules,{ensure}=R;
 const MB=1024*1024,limit=2*1024*MB,signature='LA-ARC1\n',locked='LA-ENC1\n';
 const bad='备份格式或文件内容异常。请保留原文件，使用其他完整副本重试。';
 const reader=new TextDecoder('utf-8',{fatal:true});
 const hex=/^[0-9a-f]{64}$/,uuid=/^[0-9a-f]{32}$/;
 const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const keys=(x,allowed)=>obj(x)&&Object.keys(x).every(k=>allowed.includes(k));
 const canonical=x=>JSON.stringify(x,(_,v)=>obj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const same=(x,y)=>canonical(x)===canonical(y);
 const safeTime=t=>Number.isSafeInteger(t)&&t>=0&&t<=Date.now()+5*60000;
 const wordType='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const types={'Word':wordType,'PDF':'application/pdf','文字':'text/plain;charset=utf-8','历史补录':''};
 for(const key of R.wordCopies)types[key]=wordType;
 const meta={kind:100,title:300,number:140,project:100,room:80,issuer:250,recipient:250,date:10,due:10,requirement:600,limit:250};
 const allowed=[...Object.keys(meta),'id','family','mode','stamp','created','output','name','bytes','version','events','sha','draft','photos'];
 function replay(history){
  ensure(Array.isArray(history)&&history.length>0&&history.length<=50000,bad);
  const first=history[0];
  ensure(keys(first,['item','step','at','original'])&&first.step===0,bad);
  let r=first.original;
  ensure(keys(r,allowed)&&typeof r.id==='string'&&uuid.test(r.id)&&first.item===r.id&&r.events===0&&
   typeof r.family==='string'&&uuid.test(r.family)&&Number.isSafeInteger(r.version)&&r.version>0&&
   safeTime(r.stamp)&&first.at===r.stamp&&typeof r.created==='string'&&R.day(r.created.slice(0,10))&&
   /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(r.created),bad);
  for(const [k,n] of Object.entries(meta))ensure(typeof r[k]==='string'&&r[k].length<=n,bad);
  ensure((!r.date||R.day(r.date))&&(!r.due||R.day(r.due)),bad);
  ensure(typeof r.mode==='string'&&Object.prototype.hasOwnProperty.call(R.modes,r.mode)&&
   typeof r.output==='string'&&Object.prototype.hasOwnProperty.call(types,r.output)&&
   typeof r.name==='string'&&r.name.length<=600&&typeof r.sha==='string'&&typeof r.draft==='string'&&
   Number.isSafeInteger(r.bytes)&&r.bytes>=0&&r.bytes<=300*MB&&Array.isArray(r.photos)&&r.photos.length<=160&&
   r.photos.every(h=>typeof h==='string'&&hex.test(h)),bad);
  if(r.mode==='manual')ensure(r.output==='历史补录'&&!r.name&&!r.bytes&&!r.sha&&!r.draft&&!r.photos.length,bad);
  else{
   ensure(types[r.output]&&hex.test(r.sha)&&r.bytes>0&&r.name&&(r.mode==='copied')===(r.output==='文字'),bad);
   ensure(R.isWordCopy(r)?!r.draft&&!r.photos.length:hex.test(r.draft),bad);
  }
  for(let j=1;j<history.length;j++){
   const entry=history[j];
   ensure(keys(entry,['item','step','at','event'])&&entry.item===r.id&&entry.step===j&&safeTime(entry.at),bad);
   const ev=R.event(r,entry.event,R.local(new Date(Math.min(Date.now()+5*60000,entry.at+26*3600000))));
   ensure(same(ev,entry.event),'跟进记录中包含无法核对的内容。');
   r=R.reduce(r,ev);
  }
  return r;
 }
 function references(histories){
  const records=new Map(),refs=new Map();
  const add=(sha,type,size)=>{
   if(!sha)return;
   const prev=refs.get(sha);
   ensure(!prev||prev.type===type&&prev.size===size,bad);
   if(!prev)refs.set(sha,{type,size});
  };
  ensure(Array.isArray(histories)&&histories.length>0&&histories.length<=20000,bad);
  for(const log of histories){
   const row=replay(log);
   ensure(!records.has(row.id),'第 '+(records.size+1)+' 份登记编号重复（'+row.id.slice(0,12)+'）。');
   records.set(row.id,{log,row});
   add(row.sha,types[row.output],row.bytes);
   add(row.draft,'application/json');
   for(const h of row.photos)add(h,'photo');
  }
  return {records,refs};
 }
 function fileName(r){
  const ext=r.output==='文字'?'txt':r.output==='PDF'?'pdf':'docx';
  const raw=r.name.split(/[\\/]/).pop().replace(/[<>:"*?|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'_');
  const base=raw.replace(/^\.+|\.[^.]*$/g,'').trim();
  return (Array.from(base).slice(0,75).join('')||'取回的成品')+'.'+ext;
 }
 function collect(ids){
  return A.transaction(['rows','log'],(s,next,done)=>{
   const rows=s('rows'),log=s('log');
   const pick=list=>{
    ensure(list.length>0,'当前范围没有可备份的记录。');
    const histories=new Array(list.length),summaries=new Array(list.length);
    let left=list.length;
    list.forEach((id,i)=>{
     next(rows.get(id),r=>{
      ensure(r,'本机档案已变化，请刷新台账。');
      next(log.getAll(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER])),history=>{
       const {imported,...known}=r;
       histories[i]=history;summaries[i]=known;
       if(!--left)done({histories,summaries});
      });
     });
    });
   };
   if(ids)pick([...new Set(ids)].sort());else next(rows.getAllKeys(),pick);
  });
 }
 async function build(ids,report=()=>{},manifestOnly=false){
  await A.flush();
  const {histories,summaries}=await collect(ids);
  // Replay each log once, then compare against the same transaction's rows.
  const {refs,records}=references(histories);
  for(const row of summaries)ensure(same(records.get(row.id)?.row,row),'登记历史和本机摘要不符，请先核对。');
  // Ask IndexedDB for small batches of handles. Hash one Blob at a time
  // after the transaction closes so large files never share a read buffer.
  const data=[],parts=[],queue=[...refs];
  let size=0;
  for(let i=0;i<queue.length;i+=16){
   const batch=queue.slice(i,i+16);
   const files=await A.transaction(['payload'],(s,next,done)=>{
    const out=new Array(batch.length);
    batch.forEach(([sha],k)=>next(s('payload').get(sha),b=>{out[k]=b}));
    done(out);
   });
   for(const [k,[sha,ref]] of batch.entries()){
    const file=files[k];
    ensure(file instanceof Blob&&file.size>0&&(!ref.size||file.size===ref.size),'本机留档缺少文件或长度不符。');
    const type=ref.type==='photo'?file.type:ref.type;
    ensure(ref.type!=='photo'||['image/png','image/jpeg'].includes(type),bad);
    if(!manifestOnly)ensure(await A.digest(file)===sha,'档案文件校验不符，请先核对备份。');
    data.push({sha,type,size:file.size});size+=file.size;
    ensure(size<=limit,'备份过大，请筛选后分批备份。');
    parts.push(file);
    report(data.length,refs.size);
   }
  }
  const index=new Blob([JSON.stringify({version:1,histories,data})]);
  ensure(index.size<=16*MB&&index.size+size+76<=limit,'备份过大，请按日期或项目筛选后分批备份。');
  const len=new Uint8Array(4);new DataView(len.buffer).setUint32(0,index.size,true);
  const prefix=new Blob([signature,len,await A.digest(index),index]);
  return {file:manifestOnly?prefix:new Blob([prefix,...parts]),data,files:manifestOnly?parts:null,count:histories.length};
 }
 // The password never travels with the pack. Authenticate the version,
 // source length and chunk number. A fresh key and IV prefix per export.
 async function crypt(blob,password,decode,report){
  const start=40,stride=MB,tag=16;
  ensure(password&&password.length<=256,'请输入备份口令。');
  const header=decode?new Uint8Array(await blob.slice(0,start).arrayBuffer()):crypto.getRandomValues(new Uint8Array(start));
  ensure(header.length===start,bad);
  const v=new DataView(header.buffer);
  if(!decode){
   ensure(password.length>=10,'备份口令请使用至少 10 个字符。');
   header.set(new TextEncoder().encode(locked));v.setUint32(32,blob.size,true);v.setUint32(36,stride,true);
  }
  const size=v.getUint32(32,true),n=Math.ceil(size/stride);
  ensure(size>76&&size<=256*MB,'加密备份每份最多 256 MB，请按项目或月份分批备份。');
  ensure(v.getUint32(36,true)===stride&&blob.size===(decode?start+size+n*tag:size),bad);
  const seed=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
  const op=decode?'decrypt':'encrypt';
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:header.slice(8,24),iterations:600000,hash:'SHA-256'},
    seed,{name:'AES-GCM',length:256},false,[op]);
  const parts=decode?[]:[header];
  const iv=new Uint8Array(12);iv.set(header.subarray(24,32));
  const counter=new DataView(iv.buffer);
  for(let i=0;i<n;i++){
   counter.setUint32(8,i,false);
   const at=decode?start+i*(stride+tag):i*stride;
   const source=await blob.slice(at,at+stride+(decode?tag:0)).arrayBuffer();
   try{
    const dest=await crypto.subtle[op]({name:'AES-GCM',iv,additionalData:header,tagLength:128},key,source);
    parts.push(new Blob([dest]));
   }catch(_){throw Error(decode?'口令不符或备份已被改动。未更改台账。':'无法加密备份。')}
   report(i+1,n);
  }
  return new Blob(parts);
 }
 async function pack(ids,password='',report=()=>{}){
  const out=await build(ids,(i,n)=>report('检查源文件',i,n));
  if(password)out.file=await crypt(out.file,password,false,(i,n)=>report('加密',i,n));
  return out;
 }
 async function parse(blob,password='',report=()=>{},external){
  ensure(blob instanceof Blob&&blob.size>76&&blob.size<=limit,bad);
  const magic=await blob.slice(0,8).text();
  ensure(magic===locked||magic===signature,'无法识别备份文件头或版本。请使用兼容的完整备份。');
  if(magic===locked)blob=await crypt(blob,password,true,(i,n)=>report('解密',i,n));
  const header=await blob.slice(0,76).arrayBuffer();
  const len=new DataView(header).getUint32(8,true);
  ensure(reader.decode(header.slice(0,8))===signature&&len&&len<=16*MB&&len+76<=blob.size,bad);
  const index=blob.slice(76,76+len);
  ensure(await A.digest(index)===reader.decode(header.slice(12)),'备份清单校验不符。未更改台账。');
  let manifest;
  try{manifest=JSON.parse(reader.decode(await index.arrayBuffer()))}
  catch(_){throw Error('备份清单无法解析。未更改台账。')}
  ensure(obj(manifest)&&manifest.version===1,'备份清单版本缺失或不兼容。当前支持版本 1。');
  ensure(keys(manifest,['version','histories','data'])&&Array.isArray(manifest.data),bad);
  const {records,refs}=references(manifest.histories),payload=new Map(),repair=new Set();
  // Check the complete inventory before opening any local or remote objects.
  const missing=new Set(refs.keys());
  let at=76+len,bytes=at;
  for(const [i,item] of manifest.data.entries()){
   const where='清单第 '+(i+1)+' 个文件';
   ensure(keys(item,['sha','size','type']),where+' 信息异常。');
   const {sha,size,type}=item,ref=refs.get(sha);
   ensure(ref,where+' 没有对应登记。');
   ensure(missing.delete(sha),where+' 重复列出（'+sha.slice(0,12)+'）。');
   ensure(Number.isSafeInteger(size)&&size>0&&size<=300*MB&&(!ref.size||ref.size===size)&&
    (ref.type==='photo'?['image/jpeg','image/png'].includes(type)&&size<=21*MB:type===ref.type)&&
    (type!=='application/json'||size<=16*MB),where+' 类型或长度不符。');
   bytes+=size;
   ensure(bytes<=limit,bad);
  }
  if(missing.size)throw Error('清单缺少 '+missing.size+' 个文件，首个缺失文件摘要为 '+missing.values().next().value.slice(0,12)+'。');
  ensure(blob.size===(external?at:bytes),blob.size<bytes&&!external?'备份被截断，文件内容缺失。':'备份包含清单以外的数据。');
  // A new synchronized registration needs an independent remote copy.
  // Local bytes shared with another row must not mask a missing upload.
  const verifyRemote=external&&records.size===1&&!await A.read('rows',records.keys().next().value);
  for(const item of manifest.data){
   const {sha,size,type}=item,ref=refs.get(sha);
   const where='第 '+(payload.size+1)+' 个文件（'+sha.slice(0,12)+'）';
   let data;
   const valid=async b=>b instanceof Blob&&b.size===size&&await A.digest(b)===sha;
   if(external){
    const local=await A.read('payload',sha);
    const healthy=await valid(local);
    if(healthy&&!verifyRemote){
     data=local;
     // The digest covers bytes only. A lost image MIME type would make
     // the stored photo unreadable as a draft data URL.
     if(ref.type==='photo'&&local.type!==type)repair.add(sha);
    }
    else{
     data=await external(item);
     ensure(await valid(data),'同步原件缺失或校验不符，已保留本机记录。');
     if(local!==undefined&&(!healthy||ref.type==='photo'&&local.type!==type))repair.add(sha);
    }
   }else{
    data=blob.slice(at,at+size,type);at+=size;
    ensure(await valid(data),where+' 校验不符。未更改台账。');
   }
   const typed=data.slice(0,size,type);
   if(ref.type==='photo'){
    const magic=new Uint8Array(await typed.slice(0,8).arrayBuffer());
    const expect=type==='image/jpeg'?[255,216,255]:[137,80,78,71,13,10,26,10];
    ensure(expect.every((b,k)=>magic[k]===b),where+' 原图类型不符。');
   }
   payload.set(sha,typed);report('核对成品与原稿',payload.size,refs.size);
  }
  ensure(at===blob.size,bad);
  await validateDrafts(records,payload);
  return inspect(records,payload,external?'自动同步':'备份恢复',repair);
 }

 async function validateDrafts(records,payload){
  const known=new Set();
  for(const {row} of records.values()){
   if(row.sha&&row.output!=='文字'){
    const expected=row.output==='PDF'?'%PDF-':'PK\u0003\u0004';
    ensure(await payload.get(row.sha).slice(0,expected.length).text()===expected,'成品内容和登记类型不符。');
   }
   if(!row.draft)continue;
   const identity=[row.draft,...row.photos].join(':');
   if(known.has(identity))continue;
   // Validate editable fields without expanding every photograph into base64.
   const draft=payload.get(row.draft);
   let count=0,pictureBytes=0;
   const images=[];
   const obj=JSON.parse(reader.decode(await draft.arrayBuffer()),function(key,value){
    ensure(!['__proto__','constructor','prototype'].includes(key),bad);
    if(key!=='url')return value;
    // Windows keeps the two small custom header images inline. Defer
    // accepting these strings until their owning objects can be checked.
    if(typeof value==='string'){
     ensure(value.length<=245782&&images.length<row.photos.length+2,bad);
     images.push({owner:this});return value;
    }
    ensure(keys(value,['image'])&&value.image===count&&count<row.photos.length,bad);
    const img=payload.get(row.photos[count++]);
    images.push({owner:this,img});
    pictureBytes+=img.size;
    return img.type==='image/png'?'data:image/png;base64,iVBORw0KGgoA':'data:image/jpeg;base64,/9j/AA==';
   });
   ensure(count===row.photos.length&&pictureBytes<=120*MB,bad);
   // Only noticeLogos requires real PNG bytes for structure and dimensions.
   // Keep ordinary photo validation bounded even for a large site report.
   const logos=obj?.format===projectDocs.format&&projectDocs.noticeBrand(obj.kind)?obj.noticeLogos:null;
   const urls=new Map();
   for(const {owner,img} of images){
    if(owner!==logos?.left&&owner!==logos?.right){ensure(img,bad);continue}
    if(!img)continue;
    ensure(img.type==='image/png'&&img.size<=184320,bad);
    if(!urls.has(img))urls.set(img,await A.url(img));
    owner.url=urls.get(img);
   }
   if(obj?.format===projectDocs.format)projectDocs.normalize(obj);else validDraft(obj);
   known.add(identity);
  }
 }
 // Read once for the preview, repeat inside the write transaction. An
 // overlapping edit in any window aborts the entire restore before commit.
 async function inspect(records,payload,source,repair=new Set()){
  const expected=new Map(),missingLocal=new Set();
  // A matching index alone does not prove a healthy stored file. Manual
  // restores can also replace missing or damaged bytes from a checked copy.
  if(source!=='自动同步')for(const [h,b] of payload){
   const local=await A.read('payload',h);
   if(local!==undefined&&(!(local instanceof Blob)||local.size!==b.size||
    (b.type.startsWith('image/')&&local.type!==b.type)||await A.digest(local)!==h))repair.add(h);
  }
  function compare(apply){
   return A.transaction(A.stores,(s,next,done)=>{
    const tally={added:0,extended:0,duplicate:0,newer:0,conflicts:[]};
    let left=records.size;
    const needed=new Map();
    tally.repair=0;
    tally.records=records.size;tally.files=payload.size;
    // Count a shared missing file once if any accepted local row needs it.
    function finish(){
     for(const [h,existing] of needed){
      if(repair.has(h)){
       tally.repair++;if(apply)s('payload').put(payload.get(h),h);
      }else if(existing||apply)next(s('payload').getKey(h),k=>{
       if(existing){
        if(apply)ensure(missingLocal.has(h)===(k===undefined),'核对后本机附件已变化，请重新选择备份。');
        else if(k===undefined)missingLocal.add(h);
       }
       if(k===undefined){
        if(existing)tally.repair++;
        if(apply)s('payload').add(payload.get(h),h);
       }
      });
     }
     done(tally);
    }
    for(const [id,{row,log}] of records){
     next(s('log').getAll(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER])),local=>{
      next(s('rows').get(id),current=>{
       ensure(!!current===!!local.length,'本机记录缺少对应的历史，已停止恢复。');
       if(current){
        const {imported,...known}=current;
        ensure(same(replay(local),known),'本机摘要与历史不一致，已停止恢复。');
       }
       if(apply)ensure(same(expected.get(id),local),'核对后有同事或其他窗口更新了台账。请重新选择备份。');
       else expected.set(id,local);
       let j=0;
       while(j<log.length&&j<local.length&&same(log[j],local[j]))j++;
       if(j<Math.min(log.length,local.length)){
        tally.conflicts.push({id,title:row.title,step:j,local:local[j],incoming:log[j]});
       }else{
        if(j===log.length){
         if(local.length>j)tally.newer++;else tally.duplicate++;
        }else{
         if(!j)tally.added++;else tally.extended++;
         if(apply){
          for(;j<log.length;j++)s('log').add(log[j]);
          s('rows').put({...row,imported:source});
         }
        }
        // Only add missing objects or replace a proven corrupt copy with
        // verified bytes matching the existing immutable SHA-256 name.
        for(const h of [row.sha,row.draft,...row.photos])if(h)needed.set(h,!!current||needed.get(h));
       }
       if(!--left)finish();
      });
     });
    }
   },apply?'readwrite':'readonly');
  }
  const preview=await compare(false);
  let busy=false;
  async function restore(){
   ensure(!busy,'该备份已提交，请重新选择文件。');busy=true;
   const changes=await compare(true);
   if(changes.added||changes.extended||changes.repair){
    document.dispatchEvent(new CustomEvent('filingchange',{detail:null}));
    if(source!=='自动同步')document.dispatchEvent(new CustomEvent('filingbatch',{detail:[...records.keys()]}));
   }
   return changes;
  }
  return {preview,restore,keys:[...records.values()].map(({row})=>[row.id,row.events])};
 }
 // Native Windows 1.6.1 uses an immutable three-file record folder. Import
 // only explicitly selected files. Ignore paths outside the selected groups.
 async function windows(files,report=()=>{}){
  const dirs=new Map(),histories=[],payload=new Map();
  let size=0;
  for(const file of files){
   if(!['登记.json','文稿.json','输出.docx','输出.pdf'].includes(file.name))continue;
   const dir=(file.webkitRelativePath||'').split('/').slice(0,-1).join('/');
   if(!dirs.has(dir))dirs.set(dir,new Map());
   const group=dirs.get(dir);
   ensure(!group.has(file.name),'请选择一份 Windows 留档的三个文件，或选择 Records 目录。');
   ensure((size+=file.size)<=limit,bad);
   group.set(file.name,file);
  }
  ensure(dirs.size>0&&dirs.size<=20000,'未找到 Windows 留档。请选择登记.json、文稿.json 和输出文件。');
  for(const group of dirs.values()){
   const metaFile=group.get('登记.json'),draft=group.get('文稿.json');
   ensure(group.size===3&&metaFile&&metaFile.size<=64*1024&&draft&&draft.size<=16*MB,'Windows 留档不完整，请选择整套文件。');
   const m=JSON.parse(reader.decode(await metaFile.arrayBuffer()));
   ensure(m?.schema===1,'第 '+(histories.length+1)+' 份 Windows 登记版本缺失或不兼容。');
   const parts=/^(\d{4}-\d\d-\d\d) (\d\d)-(\d\d)-(\d\d) ([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i.exec(m.key);
   const file=group.get('输出.'+m.format);
   ensure(parts&&m.status==='saved'&&['docx','pdf'].includes(m.format)&&file&&
    file.size===m.bytes&&keys(m.meta,Object.keys(meta))&&await A.digest(file)===m.sha256&&
    await A.digest(draft)===m.draftHash,'Windows 成品、文稿或登记摘要不符。');
   const id=parts[5].replace(/-/g,'').toLowerCase(),created=parts[1]+'T'+parts[2]+':'+parts[3];
   const stamp=Date.parse(created+':'+parts[4]+'+08:00'),output=m.format==='docx'?'Word':'PDF';
   const original={...m.meta,id,stamp,created,mode:'saved',output,family:id,name:m.meta.title+'.'+m.format,
    sha:m.sha256,bytes:m.bytes,draft:m.draftHash,photos:[],events:0,version:1};
   histories.push([{item:id,step:0,at:stamp,original}]);
   payload.set(m.sha256,file.slice(0,file.size,types[output]));
   payload.set(m.draftHash,draft.slice(0,draft.size,'application/json'));
   report('检查 Windows 记录',histories.length,dirs.size);
  }
  const {records}=references(histories);
  await validateDrafts(records,payload);
  return inspect(records,payload,'Windows 迁入');
 }
 return {pack,parse,windows,fileName,manifest:id=>build([id],undefined,true)};
})();
