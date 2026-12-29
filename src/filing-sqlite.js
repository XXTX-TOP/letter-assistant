// Optional, process-local metadata search. Never send the primary archive.
const filingSQLite=(()=>{
 const version=1,fields=Object.freeze({title:600,number:280,project:200,recipient:500,issuer:500,date:20});
 const names=Object.keys(fields),identifier=/^[0-9a-f]{32}$/,generation=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,maxRows=10000,maxBytes=4*1024*1024;
 const utf8=s=>{let n=0;for(const char of s){const c=char.codePointAt(0);n+=c<128?1:c<2048?2:c<65536?3:4}return n};
 const text=(value,normalize)=>normalize(typeof value==='string'?value:'');
 const metadata=(r,normalize)=>Object.fromEntries(names.map(k=>[k,text(r[k],normalize)]));
 function projection(rows,normalize){
  if(!Array.isArray(rows)||rows.length>maxRows)return null;
  const seen=new Set(),out=[];let bytes=0;
  for(const r of rows){
   if(!r||typeof r.id!=='string'||!identifier.test(r.id)||seen.has(r.id))return null;
   seen.add(r.id);const item={id:r.id,...metadata(r,normalize)};
   for(const k of names){const v=item[k];if(typeof v!=='string'||v.length>fields[k]||v.includes('\u0000'))return null;bytes+=utf8(v)}
   bytes+=32;if(bytes>maxBytes)return null;out.push(item);
  }
  return out.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 }
 function fallback(rows,query,normalize,mode='metadata'){
  const q=text(query,normalize);
  return rows.filter(r=>mode==='number'?!!q&&text(r.number,normalize)===q:!q||names.some(k=>text(r[k],normalize).includes(q))).map(r=>r.id);
 }
 // Both snapshots come from projection(): ordered by id, with the same
 // normalized string columns. Compare them without serializing the ledger.
 function same(a,b){
  if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;
  for(let i=0;i<a.length;i++){
   const left=a[i],right=b[i];
   if(!left||!right||left.id!==right.id)return false;
   for(const k of names)if(left[k]!==right[k])return false;
  }
  return true;
 }
 // register-ui retains its private first IndexedDB getAll() until a second
 // read completes. Compare the raw input of the six projected columns and
 // id in archive order. A new order, alias, or change must go through the
 // ordinary sorted, normalized comparison. No raw row escapes this call.
 function recheck(first,latest,expected,normalize){
  if(!Array.isArray(expected)||!Array.isArray(latest)||expected.length!==latest.length)return false;
  if(first!==latest&&Array.isArray(first)&&first.length===latest.length){
   let equal=true;
   for(let i=0;i<latest.length;i++){
    const a=first[i],b=latest[i];
    if(!a||!b||a===b||a.id!==b.id){equal=false;break}
    for(const k of names)if(a[k]!==b[k]){equal=false;break}
    if(!equal)break;
   }
   if(equal)return true;
  }
  return same(expected,projection(latest,normalize));
 }
 function newGeneration(){
  const h=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
 }
 function create({send,normalize,numberKey=normalize,nonce=newGeneration}){
  const available=()=>typeof send==='function';
  let sequence=Promise.resolve(),epoch=0,cache=null;
  function enqueue(task){const job=sequence.then(task);sequence=job.catch(()=>{});return job}
  async function reset(){cache=null;if(available())try{await send({version,op:'clear'})}catch(_){}}
  const clear=()=>{epoch++;return enqueue(reset)};
  async function run(rows,query,current=()=>true,mode='metadata'){
   const log=globalThis.letterLog?.operation?.('LEDGER_SQL','web','prepare');
   try{
    const result=await search(rows,query,current,mode,log);
    if(result)log?.ok(result.source==='sqlite'?'complete':'local');else log?.cancel('changed');
    return result;
   }catch(e){log?.fail();throw e}
  }
  async function search(rows,query,current,mode,log){
   // Keep project aliases out of document numbers, consistent with catalog.duplicate.
   const key=mode==='number'?numberKey:normalize;
   const ticket=epoch,p=projection(rows,key),q=text(query,key);
   const live=()=>ticket===epoch&&current();
   const local=()=>({ids:fallback(rows,query,key,mode),source:'js',projection:p});
   if(!live())return null;
   log?.at('queue');
   return enqueue(async()=>{
    if(!live())return null;
    if(!['metadata','number'].includes(mode)||!available()||!p||q.length>600||q.includes('\u0000')){
     log?.at('query');
     if(cache&&(!p||!same(cache.projection,p)))await reset();
     return live()?local():null;
    }
    const validKeys=(obj,keys)=>obj&&typeof obj==='object'&&Object.keys(obj).sort().join(',')===keys;
    try{
     if(!cache||!same(cache.projection,p)){
      log?.at('index');
      const g=nonce();if(!generation.test(g))throw Error('sqlite');
      const ready=await send({version,op:'replace',generation:g,rows:p});
      if(ticket!==epoch)return null;
      if(!validKeys(ready,'generation,version')||ready.version!==version||ready.generation!==g)throw Error('sqlite');
      cache={generation:g,projection:p};
     }
     if(!live())return null;
     const g=cache.generation;
     log?.at('query');
     const found=await send({version,op:'search',generation:g,query:q,mode});
     if(!live())return null;
     log?.at('verify');
     if(!validKeys(found,'generation,ids,version')||found.version!==version||found.generation!==g||!Array.isArray(found.ids)||found.ids.length>p.length)throw Error('sqlite');
     const allowed=new Set(p.map(r=>r.id)),seen=new Set();
     for(const id of found.ids){if(typeof id!=='string'||!allowed.has(id)||seen.has(id))throw Error('sqlite');seen.add(id)}
     return {ids:found.ids,source:'sqlite',projection:p};
    }catch(_){
     await reset();
     if(!live())return null;
     const replacement=local();log?.fail('local');return replacement;
    }
   });
  }
  return Object.freeze({available,clear,run});
 }
 function native(){
  const handler=typeof window!=='undefined'?window.webkit?.messageHandlers?.filingSQLiteMetadata:null;
  if(typeof handler?.postMessage!=='function')return null;
  return request=>new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('sqlite timeout')),8000);
   Promise.resolve().then(()=>handler.postMessage(request)).then(v=>{clearTimeout(timer);resolve(v)},e=>{clearTimeout(timer);reject(e)});
  });
 }
 return Object.freeze({projection,fallback,same,recheck,create,native});
})();
if(typeof module!=='undefined')module.exports=filingSQLite;
