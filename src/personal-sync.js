// Immutable, user-selected personal revisions. No timers, editor mutations,
// disk paths or network access at module load. Never reads the filing ledger.
const personalSync=(()=>{
 const C=typeof module!=='undefined'?require('./personal-content.js'):personalContent;
 const {check,identifier,digest,nonce,validate,json}=C;
 const same=(a,b)=>a.length===b.length&&a.every((s,i)=>s===b[i]);
 const refs=m=>[m.body,...m.assets];
 const summary=r=>({id:r.meta.id,rev:r.rev,title:r.meta.title,type:r.meta.type,time:r.meta.time,
  omitted:r.meta.omitted,assets:r.meta.assets.length,indexed:!!r.token,parents:r.meta.parents.slice()});
 function heads(rows){
  const parents=new Set(rows.flatMap(r=>r.meta.parents));
  return rows.map(r=>r.rev).filter(rev=>!parents.has(rev)).sort();
 }
 const group=(rows,id)=>rows.filter(r=>r.meta.id===id);
 function lookup(rows,id,rev){
  const versions=group(rows,id);
  check(versions.length&&identifier(id),'unknown','找不到本机版本。请保留当前内容。');
  if(rev===undefined){
   const current=heads(versions);
   check(current.length===1,'conflict','同一资料有多个独立版本，请选择要打开的版本。');
   rev=current[0];
  }
  const row=versions.find(r=>r.rev===rev);
  check(row,'stale','所选版本已改变，请重新核对。');
  return row;
 }
 function open({scope,store,filing:A,photoSource,templates,inspectWord,recovery=new Set()}){
  check(digest(scope),'scope','请先选择个人同步目录。');
  const codec=C.codec({filing:A,photoSource,templates,inspectWord});
  let busy=false,epoch=0,cursor='',active=null,writes=null,known=new Set();
  const rows=()=>store.all(scope);
  async function validateRow(r){
   check(r&&digest(r.rev)&&(!r.token||digest(r.token)));
   validate(r.meta,scope);
   check(await A.digest(json(r.meta))===r.rev,'checksum','版本清单校验失败，请保留原稿。');
   return r;
  }
  async function list(){
   const map=new Map();
   for(const r of await rows()){
    const id=r.meta.id;
    if(!map.has(id))map.set(id,[]);
    map.get(id).push(r);
   }
   return [...map].map(([id,versions])=>{
    const tips=heads(versions),selected=versions.filter(r=>tips.includes(r.rev));
    // Dates are for display. They never decide which edit wins.
    return {id,type:versions[0].meta.type,heads:tips,conflict:tips.length>1,
     choices:selected.map(summary),pending:versions.filter(r=>!r.token).length};
   });
  }
  const documentRows=async id=>store.history?store.history(scope,id):group(await rows(),id);
  const history=async id=>(await documentRows(id)).map(summary);
  async function filesFor(meta,fetch,skip,current){
   const files=new Map();
   for(const ref of refs(meta)){
    if(skip?.has(ref.hash))continue;
    current?.();
    let blob=await store.get(scope,ref.hash);current?.();
    if(blob===undefined&&fetch)blob=await fetch(ref);
    files.set(ref.hash,await codec.verified(ref,blob));
   }
   return files;
  }
  async function restore(id,rev){
   const r=await validateRow(lookup(await documentRows(id),id,rev));
   // Only a missing local key triggers recovery. Corrupt existing bytes are
   // retained for inspection and a withheld image has no reference to fetch.
   const decoded=await codec.decode(r.meta,await filesFor(r.meta,()=>{
    check(typeof store.restoreObjects==='function','checksum');
    recovery.add(r.rev);
    throw C.failure('incomplete','本机缺少正文或附图。请在原资料库同步补齐后再打开。');
   }));
   recovery.delete(r.rev);
   // The caller opens a new copy after its usual replacement guard. Never
   // replace the editor, auto-save slot or an existing same-name template here.
   return {...summary(r),...decoded,scope,base:r.rev,missingOnOpen:r.meta.omitted,include:r.meta.assets.map(a=>a.hash)};
  }
  async function commit(meta,files,verify){
   validate(meta,scope);
   const rev=await A.digest(json(meta)),row={meta,rev,token:''};
   await store.add(row,files,verify);
   return summary(row);
  }
  async function save(input){
   const {id=nonce(),base,type,title,acceptPartial,completeSource,missingOnOpen}=input;
   check(identifier(id)&&(input.scope===scope||(input.scope===undefined&&base===undefined)),
    'scope','不能在其他同步目录续写此版本。');
   check(base===undefined?input.id===undefined:digest(base)&&identifier(input.id),
    'base','请从所选版本继续编辑或另建副本。');
   // Snapshot before the first await so an editor change cannot be partially
   // incorporated in an in-flight save. Never infer a base from a title.
   const preparing=codec.pack(input,input.groups||[]);
   const [packed,versions]=await Promise.all([preparing,base?documentRows(id):[]]);
   const parent=base?await validateRow(lookup(versions,id,base)):null;
   check(parent?parent.meta.type===type:input.id===undefined,'base','请从所选版本继续编辑或另建副本。');
   const previous=parent?.meta.omitted||0;
   if(previous)check(acceptPartial===true,'partial','这份副本有未同步附图，请核对后另存或确认继续。');
   const {body,assets,files}=packed;
   // A working copy can still contain photos withheld on the previous save.
   // Only omissions already absent when that copy opened are cumulative.
   // Keep this baseline local. Unknown receipts retain the previous warning.
   check(!previous||!packed.omitted||missingOnOpen!==undefined||completeSource===true,
    'partial','旧记录缺少打开时的缺图数量，请重新读取或核对完整原稿。');
   const absent=completeSource===true?0:missingOnOpen??previous;
   check(Number.isInteger(absent)&&absent>=0&&absent<=previous,'partial','请重新读取附图选择和缺图提示。');
   const omitted=packed.omitted+absent;
   if(omitted<previous){
    check(completeSource===true,'partial','请先确认已补齐全部原图。');
    const expected=await codec.expectedPositions(parent.meta,await store.get(scope,parent.meta.body.hash));
    check(packed.positions>=expected,'partial','附图数量仍不足，请补齐原图后再确认。');
   }
   const receipt=r=>({...r,scope,base:r.rev,missingOnOpen:absent,groups:packed.bindings,include:assets.map(a=>a.hash)});
   if(parent&&parent.meta.title===title&&parent.meta.body.hash===body.hash&&previous===omitted)
    return receipt(summary(parent));
   const meta={format:'letter-personal/v1',scope,id,type,title,parents:parent?[base]:[],time:Date.now(),body,assets,omitted};
   // A stale base is valid: it creates a sibling. It cannot replace a newer head.
   return receipt(await commit(meta,files));
  }
  // Only on explicit request. Copy an immutable revision, not the currently
  // focused editor. Both machines derive the same independent root, so retries
  // cannot duplicate a template or roll back a later edit of the copy.
  async function copyRevision(id,rev){
   check(digest(rev),'stale','请选择要另存的版本。');
   const source=await validateRow(lookup(await documentRows(id),id,rev));
   await codec.decode(source.meta,await filesFor(source.meta));
   const key=await A.digest(json(['letter-personal-copy/v1',scope,id,rev]));
   const meta={...source.meta,id:key.slice(0,32),parents:[]};
   check(meta.id!==id,'stale','副本标识冲突，请保留原稿。');
   const root=await A.digest(json(meta));
   const verify=rows=>{
    const versions=group(rows,meta.id);
    check(!versions.length||versions.some(r=>r.rev===root),'stale','副本标识冲突，请保留原稿。');
   };
   // The local objects are already verified. Preserve the original image
   // selection, omitted count and timestamp without duplicating the blobs.
   await store.add({meta,rev:root,token:''},new Map(),verify);
   return summary(await validateRow(lookup(await documentRows(meta.id),meta.id,root)));
  }
  async function resolve(id,chosen,expected){
   check(Array.isArray(expected)&&expected.length>1&&expected.includes(chosen),'stale','请先查看当前冲突。');
   const parents=expected.slice().sort();
   const verify=versions=>check(same(heads(group(versions,id)),parents),'stale','发生了新修改，请重新选择要保留的版本。');
   const versions=await documentRows(id);verify(versions);
   const winner=await validateRow(lookup(versions,id,chosen));
   // Validate the selected original before recording the user's decision.
   const files=await filesFor(winner.meta);await codec.decode(winner.meta,files);
   return commit({...winner.meta,parents,time:Date.now()},new Map(),verify);
  }
  function disconnect(){
   epoch++;cursor='';known.clear();
   // Cancel only the outgoing session's imports and acknowledgements. An
   // independent local save must remain possible with no folder access.
   writes?.abort();
   const previous=active;active=null;
   previous?.cancel?.();
   return previous;
  }
  async function sync(remote,{force=false}={}){
   check(!busy,'busy','正在同步，请稍候。');
   check(remote&&remote.scope===scope,'scope','目录和本机资料不匹配，未开始同步。');
   const lease=epoch;
   const current=()=>{check(lease===epoch&&remote.scope===scope,'disconnected','已断开，本机版本保留。')};
   // A directory write is not evidence of upload or receipt on another Mac.
   const result={received:0,written:0,reconciled:0,restoredObjects:0,waiting:0,missing:0,issues:[],pending:0,conflicts:0};
   const download=async ref=>{
    current();const blob=await remote.read(ref.hash,false,ref.size);current();return blob;
   };
   const report=e=>{
    current();
    if(['account','authority','scope','disconnected','offline'].includes(e?.code))throw e;
    if(e?.waiting||e?.code==='waiting'){result.waiting++;return}
    // Do not forward raw system messages, filenames, titles or account data.
    result.issues.push(['invalid','checksum','quota','template','oversize'].includes(e?.code)?e.code:'unavailable');
   };
   const pass=new AbortController();
   busy=true;active=remote;writes=pass;
   try{
    const local=await rows();current();
    const byRev=new Map(local.map(r=>[r.rev,r])),byToken=new Map(local.filter(r=>r.token).map(r=>[r.token,r]));
    const types=new Map(local.map(r=>[r.meta.id,r.meta.type]));
    const after=force?'':cursor;
    const delta=await remote.list(after,force);current();
    check(Array.isArray(delta.added)&&Array.isArray(delta.removed)&&typeof delta.cursor==='string'&&
     delta.added.every(digest)&&delta.removed.every(digest)&&typeof delta.reset==='boolean'&&(after||delta.reset));
    if(delta.reset)known.clear();
    for(const t of delta.removed)known.delete(t);
    for(const t of delta.added)known.add(t);
    cursor=delta.cursor;
    for(const [t,r] of byToken)if(!known.has(t)){
     result.missing++;
     if(recovery.has(r.rev))result.waiting++;
    }
    // A forgotten token is not a tombstone. An undownloaded revision or
    // content blob must not invalidate the previous local version.
    const staged=new Map(),observed=new Set();
    for(const token of known){
     if(!force&&byToken.has(token)&&!recovery.has(byToken.get(token).rev))continue;
     try{
      current();const file=await remote.read(token,true,128*1024);current();
      const meta=validate(await C.parse(file,128*1024),scope);
      const rev=await A.digest(file);
      check(await A.digest(json(meta))===rev&&!meta.parents.includes(rev),'checksum');
      check(!types.has(meta.id)||types.get(meta.id)===meta.type);
      check(!byToken.has(token)||byToken.get(token).rev===rev,'checksum');
      if(byRev.has(rev)){
       const prior=byRev.get(rev);
       check(!prior.token||prior.token===token,'checksum');
       if(!prior.token){
        // Seeing this exact immutable revision is enough to suppress a
        // second upload, even if the local receipt transaction then fails.
        check(!observed.has(rev),'checksum');
        observed.add(rev);byToken.set(token,prior);
       }
       if(recovery.has(rev)){
        // Recheck this exact, previously opened revision. Do not rescan
        // every document or write a replacement version of the user's draft.
        await validateRow(prior);current();
        const missing=new Map();
        const complete=await filesFor(meta,async ref=>{
         const bytes=await download(ref);
         missing.set(ref.hash,bytes);return bytes;
        },null,current);
        await codec.decode(meta,complete);current();
        if(missing.size){
         const added=await store.restoreObjects(prior,missing,pass.signal);current();
         result.restoredObjects+=added;
        }
        recovery.delete(rev);
       }
       if(!prior.token){
        current();await store.mark(scope,rev,token,pass.signal);current();
        prior.token=token;result.reconciled++;
       }
       continue;
      }
      check(!staged.has(rev));staged.set(rev,{meta,rev,token});
      byToken.set(token,staged.get(rev));
     }catch(e){report(e)}
    }
    // Process only a complete lineage. A child arriving first is retried
    // even if the provider reports an empty delta on the next pass.
    const children=new Map(),queue=[];
    for(const r of staged.values()){
     const pending=r.meta.parents.filter(p=>!byRev.has(p));
     if(!pending.length)queue.push(r);
     for(const p of pending){
      if(!children.has(p))children.set(p,[]);
      children.get(p).push(r);
     }
    }
    for(let i=0;i<queue.length;i++){
     const r=queue[i],{meta,rev}=r;staged.delete(rev);
     try{
      current();
      check(!types.has(meta.id)||types.get(meta.id)===meta.type);
      check(meta.parents.every(p=>byRev.get(p)?.meta.id===meta.id));
      const files=await filesFor(meta,download,null,current);
      await codec.decode(meta,files);current();
      await store.add(r,files,undefined,pass.signal);current();
      byRev.set(rev,r);types.set(meta.id,meta.type);result.received++;
      for(const child of children.get(rev)||[])
       if(child.meta.parents.every(p=>byRev.has(p)))queue.push(child);
     }catch(e){report(e)}
    }
    result.waiting+=staged.size;
    // The manifest is the commit point. A lost reply is harmless: the next
    // list will acknowledge only the identical revision, never a later edit.
    const sent=new Set();
    for(const r of local){
     if(r.token||observed.has(r.rev))continue;
     try{
      current();await validateRow(r);
      const files=await filesFor(r.meta,null,sent,current);
      for(const [hash,blob] of files){
       current();await remote.put(hash,blob,false);sent.add(hash);
      }
      current();const proof=await remote.put(r.rev,json(r.meta),true,{receipt:true});current();
      // A directory inventory can lag a previous successful commit. The
      // encrypted store can still recognize that immutable file by digest.
      const {token,reused}=typeof proof==='string'?{token:proof,reused:false}:proof||{};
      check(digest(token)&&typeof reused==='boolean'&&!byToken.has(token),'checksum');
      byToken.set(token,r);
      await store.mark(scope,r.rev,token,pass.signal);current();
      // A successful write is newer than the provider's inventory snapshot.
      // If it disappears before the next listing there is no "removed"
      // delta for it. Reconcile names from a fresh snapshot on the next pass.
      cursor='';r.token=token;
      if(reused)result.reconciled++;else result.written++;
     }catch(e){report(e)}
    }
    current();
    for(const entry of await list()){
     result.pending+=entry.pending;if(entry.conflict)result.conflicts++;
    }
    current();return result;
   }catch(e){cursor='';throw e}
   finally{busy=false;active=null;writes=null}
  }
  return {scope,list,history,save,restore,copyRevision,resolve,sync,disconnect,attachments:codec.attachments};
 }
 return {open};
})();
if(typeof module!=='undefined')module.exports=personalSync;
