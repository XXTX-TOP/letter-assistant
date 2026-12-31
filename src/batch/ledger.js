// Isolated per-browser draft register. Never insert synthetic "issued" records into the official archive.
// A single transaction appends a new file, claims its number and advances the head. No overwrite of a revision.
;(()=>{
 'use strict';
 const name='letter.post1619.batch.v1';
 let connection;
 function open(){
  if(connection)return connection;
  connection=new Promise((resolve,reject)=>{
   if(!globalThis.indexedDB||!crypto.subtle)return reject(Error('当前窗口无法保留本地版本。请在可保存本地数据的浏览器重新打开。'));
   const request=indexedDB.open(name,1);
   request.onupgradeneeded=()=>{
    const db=request.result;
    const heads=db.createObjectStore('heads',{keyPath:['templateId','id']});
    heads.createIndex('template','templateId');
    db.createObjectStore('versions',{keyPath:['templateId','id','version']});
    db.createObjectStore('claims',{keyPath:'key'});
   };
   request.onsuccess=()=>{
    const db=request.result;
    db.onversionchange=()=>{db.close();connection=null};db.onclose=()=>{connection=null};
    resolve(db);
   };
   request.onerror=()=>reject(Error('无法打开批量文书台账。请确认浏览器允许保存本地数据。'));
   request.onblocked=()=>reject(Error('请关闭正在使用该台账的旧窗口。'));
  }).catch(e=>{connection=null;throw e});
  return connection;
 }
 const run=(stores,body,mode='readonly')=>filing.transaction(stores,body,mode,open);
 const code=s=>dispatchRules.numberKey(String(s||'').normalize('NFKC').replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'')).toUpperCase();
 // Contract numbers are identifiers, not dispatch series. Preserve every
 // printed zero and only fold equivalent typography for duplicate detection.
 const agreementKey=s=>String(s??'').normalize('NFKC').replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'')
  .replace(/[‐‑–—]/gu,'-').toUpperCase();
 const check=(yes,why)=>{if(!yes)throw Error(why)};
 async function archiveCodes(){
  // Key-only projection. Neither drafts nor archive payloads are opened.
  return filing.transaction(['rows'],(store,next,done)=>{
   const seen=new Set(documentCheck.recentNumbers().map(code).filter(Boolean));
   const req=store('rows').index('number').openKeyCursor(null,'nextunique');
   next(req,cursor=>{
    if(!cursor)return done(seen);
    if(code(cursor.key))seen.add(code(cursor.key));cursor.continue();
   });
  });
 }
 // IndexedDB sorts string document numbers and ['contract', ...] before
 // ['record-id', ...]. Internal identity claims must stay out of numbering.
 const identity='record-id';
 async function snapshot(t){
  const [previous,claims,reserved]=await Promise.all([
   run(['heads'],(s,next)=>next(s('heads').index('template').getAll(t.id))),
   (t.numbered||t.mode==='Contract')?run(['claims'],(s,next)=>next(s('claims').getAll(IDBKeyRange.upperBound([identity],true)))):[],t.numbered?archiveCodes():new Set()
  ]);
  return {previous,claims,reserved};
 }
 function latest(templateId,id){
  return run(['heads'],(s,next)=>next(s('heads').get([templateId,id])));
 }
 async function revision(head,version){
  check(Number.isSafeInteger(version)&&version>0&&version<=head.version,'指定的历史版本无效。');
  const v=await run(['versions'],(s,next)=>next(s('versions').get([head.templateId,head.id,version])));
  check(v&&v.templateId===head.templateId&&v.id===head.id&&v.version===version,'未找到这份历史版本。');
  return files(v);
 }
 async function files(head){
  const entry=await run(['versions'],(s,next)=>next(s('versions').get([head.templateId,head.id,head.version])));
  check(entry?.sha===head.sha&&entry?.hash===head.hash&&entry.docx instanceof Blob&&entry.draft instanceof Blob,'这份文件的本机版本不完整。未修改原稿。');
  check(await letterBatchRender.fingerprint(entry.docx)===entry.sha&&await letterBatchRender.fingerprint(entry.draft)===entry.draftSha,
    '本机文件与记录不一致，请核对原文件。');
  return entry;
 }
 function exact(head,current){
  return head&&current?head.token===current.token:!head&&!current;
 }
 // v1 writers can append heads without claiming their visible ID. They never
 // delete or re-key heads. Recheck the template in this same write transaction.
 const oldKeys=new WeakMap();
 function legacyOwners(t,stamp,heads,next,use){
  const cached=oldKeys.get(t),byTemplate=heads.index('template');
  function load(){
   next(byTemplate.getAllKeys(t.id),keys=>{
    const index=new Map();
    for(const [,id] of keys)letterBatchRecords.indexId(index,id);
    const snapshot={templateId:t.id,stamp,index,count:keys.length};
    oldKeys.set(t,snapshot);
    use(snapshot);
   });
  }
  if(!cached||cached.templateId!==t.id||cached.stamp!==stamp)return load();
  next(byTemplate.count(t.id),n=>n===cached.count?use(cached):load());
 }
 async function commit(t,item,generated,prior,stamp,before){
  const id=item.id,templateId=t.id,version=(prior?.version||0)+1,docNo=item.docNo||'';
  const contract=t.mode==='Contract',contractNo=contract?item.values.contractNo||'':'';
  check(!contract||!docNo&&(!prior?.contractNo||prior.contractNo===contractNo),'请保留原合同编号，合同不使用发文字号。');
  // Array keys are disjoint from every outgoing number (string key).
  const key=contractNo?['contract',templateId,agreementKey(contractNo)]:code(docNo);
  check(!contractNo||!!key[2],'请填写可识别的合同编号。');
  check(id&&item.hash&&['create','update'].includes(item.action),'非生成记录。');
  check(!prior||prior.id===id&&prior.templateId===templateId&&(!prior.docNo||prior.docNo===docNo)&&prior.state==='draft'&&!prior.manual,'该记录的原号、状态或人工修改需要重新核实。');
  const alias=letterBatchRecords.visibleId(id),identityKey=[identity,templateId,alias];
  const conflict='记录 ID 仅含不可见字符或与已有记录存在不可见字符歧义，请重新比对。';
  check(alias,conflict);
  const draftSha=await letterBatchRender.fingerprint(generated.draft);
  const meta={id,templateId,version,templateVersion:t.version,hash:item.hash,docNo,state:'draft',manual:false,
   filename:generated.root+'.docx',sha:generated.sha,bytes:generated.bytes,draftBytes:generated.draft.size,stamp,at:Date.now(),token:crypto.randomUUID()};
  if(contract)meta.contractNo=contractNo;
  const record={...meta,docx:generated.docx,draft:generated.draft,draftSha,values:item.values};
  if(generated.delivery)record.delivery=generated.delivery;
  if(t.custom)record.fieldMap=letterBatchCustomDiff.capture(t);
  const claim=contract?{templateId,id,key,contractNo}:{templateId,id,key,docNo,scope:t.series?.scope||t.id};
  const active=()=>{if(before)check(before(),'已停止。当前记录未写入。')};
  active();
  let checked;
  const saved=await run(['heads','claims','versions'],(s,next,done)=>{
   const heads=s('heads'),claims=s('claims');
   const save=existing=>{
    active();if(key){
     check(!existing||existing.templateId===templateId&&existing.id===id&&!!prior,
      contract?'合同编号已被另一条记录使用。请重新比对。':'文号已由其他记录占用，请重新检查。');
     if(!existing)claims.add(claim);
    }
    s('versions').add(record);heads.put(meta);done(meta);
   };
   next(heads.get([templateId,id]),current=>{
    check(exact(prior,current),'另一窗口更新了该记录，请先重新比对。');
    const reserveNumber=()=>{if(key)next(claims.get(key),save);else save(null)};
    next(claims.get(identityKey),owner=>{
     if(owner)check(prior&&owner.id===id,conflict);
     legacyOwners(t,stamp,heads,next,snapshot=>{
      checked=snapshot;
      const index=snapshot.index;
      check(!index.has(alias)||prior&&index.get(alias)===id,conflict);
      if(!owner)claims.add({key:identityKey,id});
      reserveNumber();
     });
    });
   });
  },'readwrite');
  // Failed/cancelled writes must never account for another window's insertion.
  if(!prior&&oldKeys.get(t)===checked){
   checked.count++;
   letterBatchRecords.indexId(checked.index,id);
  }
  return saved;
 }
 function guard(head,state){
  check(['issued','archived','manual'].includes(state),'未知的保护状态。');
  return run(['heads'],(s,next,done)=>{
   const h=s('heads');next(h.get([head.templateId,head.id]),current=>{
    check(current&&exact(head,current)&&current.state==='draft'&&!current.manual,'版本已变化，无法再次设置。');
    const value={...current,token:crypto.randomUUID(),state:state==='manual'?'draft':state,manual:state==='manual'};
    h.put(value);done(value);
   });
  },'readwrite');
 }
 function epoch(){filing.watchMetadata();return filing.metadataEpoch}
 globalThis.letterBatchLedger=Object.freeze({code,agreementKey,latest,revision,snapshot,files,commit,guard,archiveCodes,epoch});
})();
