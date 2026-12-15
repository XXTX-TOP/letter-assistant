// Immutable, user-selected personal revisions. No timers, editor mutations,
// disk paths or network access at module load. Never reads the filing ledger.
const personalSync=(()=>{
 const C=typeof module!=='undefined'?require('./personal-content.js'):personalContent;
 const {check,identifier,digest,nonce,validate,json}=C;
 const same=(a,b)=>a.length===b.length&&a.every((s,i)=>s===b[i]);
 const refs=m=>[m.body,...m.assets];
 const summary=r=>({id:r.meta.id,rev:r.rev,title:r.meta.title,type:r.meta.type,time:r.meta.time,
  omitted:r.meta.omitted,assets:r.meta.assets.length,published:!!r.token,parents:r.meta.parents.slice()});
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
 function open({scope,store,filing:A,photoSource,templates,inspectWord}){
  check(digest(scope),'scope','请先选择个人同步目录。');
  const codec=C.codec({filing:A,photoSource,templates,inspectWord});
  let busy=false,epoch=0,cursor='',active=null,known=new Set();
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
  async function filesFor(meta,fetch,skip){
   const files=new Map();
   for(const ref of refs(meta)){
    if(skip?.has(ref.hash))continue;
    let blob=await store.get(scope,ref.hash);
    if(!blob&&fetch)blob=await fetch(ref);
    files.set(ref.hash,await codec.verified(ref,blob));
   }
   return files;
  }
  async function restore(id,rev){
   const r=await validateRow(lookup(await documentRows(id),id,rev));
   const decoded=await codec.decode(r.meta,await filesFor(r.meta));
   // The caller opens a new copy after its usual replacement guard. Never
   // replace the editor, auto-save slot or an existing same-name template here.
   return {...summary(r),...decoded,scope,base:r.rev,include:r.meta.assets.map(a=>a.hash)};
  }
  async function commit(meta,files,verify){
   validate(meta,scope);
   const rev=await A.digest(json(meta)),row={meta,rev,token:''};
   await store.add(row,files,verify);
   return summary(row);
  }
  async function save(input){
   const {id=nonce(),base,type,title,acceptPartial,completeSource}=input;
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
   if(parent?.meta.omitted)check(acceptPartial===true,'partial','这份副本有未同步附图，请核对后另存或确认继续。');
   const {body,assets,files}=packed;
   // Only the original editor may affirm a newly checked complete source.
   // Editing the text of a partial copy must not lose the missing-photo flag.
   const omitted=packed.omitted+(completeSource===true?0:parent?.meta.omitted||0);
   const receipt=r=>({...r,scope,base:r.rev,groups:packed.bindings,include:assets.map(a=>a.hash)});
   if(parent&&parent.meta.title===title&&parent.meta.body.hash===body.hash&&parent.meta.omitted===omitted)
    return receipt(summary(parent));
   const meta={format:'letter-personal/v1',scope,id,type,title,parents:parent?[base]:[],time:Date.now(),body,assets,omitted};
   // A stale base is valid: it creates a sibling. It cannot replace a newer head.
   return receipt(await commit(meta,files));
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
   const previous=active;active=null;
   previous?.cancel?.();
   return previous;
  }
  async function sync(remote,{force=false}={}){
   check(!busy,'busy','正在同步，请稍候。');
   check(remote&&remote.scope===scope,'scope','目录和本机资料不匹配，未开始同步。');
   const lease=epoch;
   const current=()=>{check(lease===epoch&&remote.scope===scope,'disconnected','已断开，本机版本保留。')};
   const result={received:0,published:0,waiting:0,missing:0,issues:[],pending:0,conflicts:0};
   const report=e=>{
    current();
    if(['account','authority','scope','disconnected','offline'].includes(e?.code))throw e;
    if(e?.waiting||e?.code==='waiting'){result.waiting++;return}
    // Do not forward raw system messages, filenames, titles or account data.
    result.issues.push(['invalid','checksum','quota','template','oversize'].includes(e?.code)?e.code:'unavailable');
   };
   busy=true;active=remote;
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
    for(const t of byToken.keys())if(!known.has(t))result.missing++;
    // A forgotten token is not a tombstone. An undownloaded revision or
    // content blob must not invalidate the previous local version.
    const staged=new Map();
    for(const token of known){
     if(!force&&byToken.has(token))continue;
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
       if(!prior.token){current();await store.mark(scope,rev,token);prior.token=token}
       continue;
      }
      check(!staged.has(rev));staged.set(rev,{meta,rev,token});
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
      const files=await filesFor(meta,async ref=>{
       current();const body=await remote.read(ref.hash,false,ref.size);current();return body;
      });
      await codec.decode(meta,files);current();
      await store.add(r,files);current();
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
     if(r.token)continue;
     try{
      current();await validateRow(r);
      const files=await filesFor(r.meta,null,sent);
      for(const [hash,blob] of files){
       current();await remote.put(hash,blob,false);sent.add(hash);
      }
      current();const token=await remote.put(r.rev,json(r.meta),true);current();
      check(digest(token));await store.mark(scope,r.rev,token);current();
      known.add(token);r.token=token;result.published++;
     }catch(e){report(e)}
    }
    current();
    for(const entry of await list()){
     result.pending+=entry.pending;if(entry.conflict)result.conflicts++;
    }
    current();return result;
   }catch(e){cursor='';throw e}
   finally{busy=false;active=null}
  }
  return {scope,list,history,save,restore,resolve,sync,disconnect,attachments:codec.attachments};
 }
 return {open};
})();
if(typeof module!=='undefined')module.exports=personalSync;
