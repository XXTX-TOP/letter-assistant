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
  async function tx(names,body,mode){
   try{return await filing.transaction(names,body,mode,connect)}
   catch(e){
    if(e.name==='QuotaExceededError')throw C.failure('quota','本机空间不足，未写入同步版本。请先另存原稿。');
    throw e;
   }
  }
  const all=scope=>tx(['versions'],(s,next)=>next(s('versions').getAll(IDBKeyRange.bound([scope,''],[scope,'\uffff']))));
  const history=(scope,id)=>tx(['versions'],(s,next)=>next(s('versions').index('document').getAll([scope,id])));
  async function get(scope,sha){
   const value=await tx(['objects'],(s,next)=>next(s('objects').get([scope,sha])));
   return value instanceof ArrayBuffer?new Blob([value]):value;
  }
  async function add(row,files,verify){
   // Some ephemeral WebKit stores can store ArrayBuffer but abort a whole
   // transaction containing Blob. Convert only after that transaction aborts.
   // Hash, size and MIME metadata live in the authenticated manifest.
   if(!bufferOnly||!files.size){
    try{return await insert(row,files,verify)}
    catch(e){
     if(!files.size||!['UnknownError','DataCloneError'].includes(e.name))throw e;
    }
   }
   const bytes=new Map();
   for(const [key,value] of files)bytes.set(key,await value.arrayBuffer());
   await insert(row,bytes,verify);
   bufferOnly=true;
  }
  function insert(row,files,verify){
   const {rev,meta}=row,{scope,id}=meta;
   return tx(['versions','objects'],(s,next)=>{
    const versions=s('versions'),objects=s('objects');
    function write(){
     next(versions.get([scope,rev]),prior=>{
      if(prior){
       // Another window can publish this identical revision while we hash a photo.
       C.check(JSON.stringify(prior.meta)===JSON.stringify(meta));
       if(row.token&&!prior.token)versions.put(row,[scope,rev]);
       return;
      }
      // An edit to the text should not rewrite every attached original.
      for(const [sha,blob] of files){
       const key=[scope,sha];
       next(objects.getKey(key),old=>{if(!old)objects.add(blob,key)});
      }
      versions.add(row,[scope,rev]);
     });
    }
    if(!verify){write();return}
    // The head comparison and insertion must share the write transaction.
    next(versions.index('document').getAll([scope,id]),versions=>{verify(versions);write()});
   },'readwrite');
  }
  function mark(scope,rev,token){
   return tx(['versions'],(s,next)=>{
    const table=s('versions');
    next(table.get([scope,rev]),row=>{
     C.check(row&&(!row.token||row.token===token),'scope','同步回执与本机版本不符。');
     if(!row.token)table.put({...row,token},[scope,rev]);
    });
   },'readwrite');
  }
  return {all,history,get,add,mark,async close(){const old=cached;cached=null;(await old)?.close()}};
 }
 return {open};
})();
if(typeof module!=='undefined')module.exports=personalJournal;
