// Durable local outbox and immutable copies, separate from autosave and the
// completed-output ledger. The native vault identifier partitions every key.
const personalJournal=(()=>{
 const C=typeof module!=='undefined'?require('./personal-content.js'):personalContent;
 function open(filing){
  let cached,bufferOnly=false;
  function connect(){
   if(cached)return cached;
   cached=new Promise((ok,fail)=>{
    const request=indexedDB.open('letter.personal.revisions.1',1);
    let blocked=false;
    request.onupgradeneeded=()=>{
     const db=request.result;
     const rows=db.createObjectStore('versions');
     rows.createIndex('document',['meta.scope','meta.id']);
     db.createObjectStore('objects');
    };
    request.onblocked=()=>{blocked=true;fail(C.failure('busy','请关闭旧窗口并重试。'))};
    request.onerror=()=>fail(request.error);
    request.onsuccess=()=>{
     const db=request.result;
     if(blocked){db.close();return}
     db.onversionchange=()=>{db.close();cached=null};
     db.onclose=()=>{cached=null};
     ok(db);
    };
   }).catch(e=>{cached=null;throw e});
   return cached;
  }
  const active=signal=>C.check(!signal?.aborted,'disconnected','已断开，本机版本保留。');
  async function tx(names,body,mode,signal){
   let cancel;
   // Opening the database or retrying with ArrayBuffers can yield after the
   // sync session was revoked. Also abort an already queued IDB transaction
   // atomically, before its version and photo writes become visible.
   const guarded=(store,next)=>{
    active(signal);
    const transaction=store(names[0]).transaction;
    cancel=()=>{try{transaction.abort()}catch{/* already finished */}};
    signal.addEventListener('abort',cancel,{once:true});
    body(store,next);
   };
   try{
    if(signal)active(signal);
    return await filing.transaction(names,signal?guarded:body,mode,connect);
   }
   catch(e){
    active(signal);
    if(e.name==='QuotaExceededError')throw C.failure('quota','本机空间不足，未写入同步版本。请先另存原稿。');
    throw e;
   }
   finally{if(cancel)signal.removeEventListener('abort',cancel)}
  }
  const all=scope=>tx(['versions'],(s,next)=>next(s('versions').getAll(IDBKeyRange.bound([scope,''],[scope,'\uffff']))));
  const history=(scope,id)=>tx(['versions'],(s,next)=>next(s('versions').index('document').getAll([scope,id])));
  // Discover previous libraries only when explicitly requested, even with
  // no native grant. Visit one index key per document, never its history,
  // titles, plaintext bodies, attachments or a separate bookmark database.
  async function libraries(){
   const counts=new Map();
   await tx(['versions'],(s,next)=>{
    const docs=s('versions').index('document');
    next(docs.openKeyCursor(null,'nextunique'),cursor=>{
     if(!cursor)return;
     const [scope,id]=cursor.key;
     if(C.digest(scope)&&C.identifier(id))counts.set(scope,(counts.get(scope)||0)+1);
     cursor.continue();
    });
   });
   return Array.from(counts,([scope,documents])=>({scope,documents}));
  }
  async function get(scope,sha){
   const value=await tx(['objects'],(s,next)=>next(s('objects').get([scope,sha])));
   return value instanceof ArrayBuffer?new Blob([value]):value;
  }
  async function add(row,files,verify,signal,restoreOnly=false){
   // Some ephemeral WebKit stores can store ArrayBuffer but abort a whole
   // transaction containing Blob. Convert only after that transaction aborts.
   // Hash, size and MIME metadata live in the authenticated manifest.
   if(!bufferOnly||!files.size){
    try{return await insert(row,files,verify,signal,restoreOnly)}
    catch(e){
     if(!files.size||!['UnknownError','DataCloneError'].includes(e.name))throw e;
    }
   }
   const bytes=new Map();
   for(const [key,value] of files){
    active(signal);
    bytes.set(key,await value.arrayBuffer());
   }
   const added=await insert(row,bytes,verify,signal,restoreOnly);
   bufferOnly=true;
   return added;
  }
  async function insert(row,files,verify,signal,restoreOnly){
   const {rev,meta}=row,{scope,id}=meta;
   let added=0;
   await tx(['versions','objects'],(s,next)=>{
    const versions=s('versions'),objects=s('objects');
    function write(){
     next(versions.get([scope,rev]),prior=>{
      if(restoreOnly){
       // Recheck the selected version in the same transaction as the
       // inserts. Never recreate the record or overwrite an existing blob.
       C.check(prior&&prior.rev===rev&&JSON.stringify(prior.meta)===JSON.stringify(meta)&&
        (!row.token||row.token===prior.token),'stale','原版本已变化，请重新打开。');
       const allowed=new Set([meta.body.hash,...meta.assets.map(r=>r.hash)]);
       for(const key of files.keys())C.check(allowed.has(key),'checksum');
      }else if(prior){
       // Another window can publish this identical revision while we hash a photo.
       C.check(JSON.stringify(prior.meta)===JSON.stringify(meta));
       if(row.token&&!prior.token)versions.put(row,[scope,rev]);
       return;
      }
      // An edit to the text should not rewrite every attached original.
      for(const [sha,blob] of files){
       const key=[scope,sha];
       next(objects.getKey(key),old=>{if(old===undefined){objects.add(blob,key);added++}});
      }
      if(!restoreOnly)versions.add(row,[scope,rev]);
     });
    }
    if(!verify){write();return}
    // The head comparison and insertion must share the write transaction.
    next(versions.index('document').getAll([scope,id]),versions=>{verify(versions);write()});
   },'readwrite',signal);
   if(restoreOnly)return added;
  }
  const restoreObjects=(row,files,signal)=>add(row,files,undefined,signal,true);
  function mark(scope,rev,token,signal){
   return tx(['versions'],(s,next)=>{
    const table=s('versions');
    next(table.get([scope,rev]),row=>{
     C.check(row&&(!row.token||row.token===token),'scope','同步回执与本机版本不符。');
     if(!row.token)table.put({...row,token},[scope,rev]);
    });
   },'readwrite',signal);
  }
  return {all,history,libraries,get,add,mark,restoreObjects,async close(){const old=cached;cached=null;(await old)?.close()}};
 }
 return {open};
})();
if(typeof module!=='undefined')module.exports=personalJournal;
