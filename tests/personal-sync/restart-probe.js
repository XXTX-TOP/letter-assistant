window.restart=(()=>{
 const {ok,same,refused,open,wire,store,result,single}=lab;
 const held=[];
 function pictures(copy,expected){
  same(copy.groups,expected,'附图摘要、顺序、图组编号或图注已改变');
  for(const [i,block] of copy.value.blocks.entries()){
   ok(block.caption===expected[i].caption&&block.pics.length===1,'原图或图注错位');
  }
 }
 async function prepare(p){
  const api=open(p.scope);
  result(await api.sync(wire(p.scope)),{received:1},'载入初稿');
  const original=await api.restore(p.id);
  pictures(original,p.groups);
  ok(original.rev===p.base&&original.value.body==='原稿文字','初稿不符');
  if(p.first){
   const foreign=open(p.other);
   original.value.body='隔离库本机留稿';
   const item=await foreign.save({type:'draft',title:'同名合成稿',value:original.value,include:original.include});
   return {id:item.id,rev:item.rev};
  }
 }
 async function isolate(p){
  const foreign=open(p.other),before=await single(foreign,p.sentinel.id);
  same(before.heads,[p.sentinel.rev],'隔离库被写入');
  ok(before.pending===1&&(await foreign.restore(p.sentinel.id)).value.body==='隔离库本机留稿','隔离库草稿丢失');
  await refused(()=>foreign.restore(p.id),'unknown','跨资料库读取成功');
  const api=open(p.scope);
  await refused(()=>api.sync(wire(p.other)),'scope','错误资料库接收了同步');
  const current=await api.restore(p.id);
  await refused(()=>foreign.save(current),'scope','错误资料库接收了离线稿');
 }
 async function interrupt(p){
  const link=wire(p.scope),journal={...store};
  const api=open(p.scope,{store:journal});
  const atCommit=p.kind==='committed';
  let announced,stopped=false,uploaded='',adds=0,marks=0;
  const hit=new Promise(resolve=>{announced=resolve});
  const stop=()=>{
   ok(!stopped,'同一断点触发两次');
   stopped=true;
   ok(api.disconnect()===link,'未及时撤销正在使用的连接');
   announced();
   // The test runner forcibly terminates this isolated process while the
   // promise is still pending. No finally or graceful shutdown can repair it.
   return new Promise(()=>{});
  };
  if(atCommit){
   const draft=await api.restore(p.id);
   draft.value.body='已提交未回执';
   uploaded=(await api.save(draft)).rev;
  }
  const read=link.read;
  link.read=async (token,index)=>{
   const b=await read(token,index);
   if(p.kind==='download'&&!index&&token===p.newPhoto){
    ok(await filing.digest(b)===p.newPhoto,'最后一张附图尚未完整下载');
    return stop();
   }
   return b;
  };
  journal.add=async (r,files,verify,signal)=>{
   if(r.token){
    adds++;
    if(p.kind==='prepared'){
     ok(r.rev===p.remote&&files.has(p.newPhoto)&&!signal.aborted,'尚未通过正文和原图校验');
     const waiting=stop();
     ok(signal.aborted,'撤权未取消等待落库的事务');
     return waiting;
    }
   }
   return store.add(r,files,verify,signal);
  };
  journal.mark=async (scope,rev,token,signal)=>{
   marks++;
   if(atCommit){
    ok(scope===p.scope&&rev===uploaded&&token&&!signal.aborted,'回执尚未到达');
    const waiting=stop();
    ok(signal.aborted,'撤权未取消等待回执的事务');
    return waiting;
   }
   return store.mark(scope,rev,token,signal);
  };
  const work=api.sync(link);
  held.push(work);
  await Promise.race([hit,work.then(()=>{throw Error('预设断点未命中')})]);
  same([adds,marks],[p.kind==='prepared'?1:0,atCommit?1:0],'命中断点与预设不符');
  // The editor remains usable after permission loss. This is a separate
  // local-only transaction and must survive even if the importer never exits.
  const local=await api.restore(p.id);
  ok(local.rev===(uploaded||p.base),'未授权版本已被应用');
  local.value.body='撤权期间本机改稿 '+p.kind;
  local.value.blocks.reverse();
  const saved=await api.save(local);
  pictures(await api.restore(p.id),p.groups.slice().reverse());
  return {uploaded,local:saved.rev};
 }
 async function resume(p){
  await isolate(p);
  const api=open(p.scope),atCommit=p.kind==='committed';
  const local=await api.restore(p.id);
  ok(local.rev===p.local&&local.value.body==='撤权期间本机改稿 '+p.kind,'重启丢失本机改稿');
  pictures(local,p.groups.slice().reverse());
  const before=await api.history(p.id);
  same(before.map(r=>r.rev).sort(),[p.base,p.local,...(atCommit?[p.uploaded]:[])].sort(),'异常退出留下半条记录');
  same(before.filter(r=>!r.indexed).map(r=>r.rev).sort(),[p.local,...(atCommit?[p.uploaded]:[])].sort(),'错误回执改变待传项');
  if(!atCommit)ok(!await store.get(p.scope,p.newPhoto),'未提交的原图泄漏到资料库');
  const link=wire(p.scope),after=await api.sync(link);
  result(after,{written:1,received:atCommit?0:1,conflicts:atCommit?0:1},'重启后重新授权');
  let chosen=p.local;
  if(!atCommit){
   const heads=(await single(api,p.id)).heads;
   same(heads,[p.local,p.remote].sort(),'远端迟到覆盖本机改稿');
   await refused(()=>api.restore(p.id),'conflict','自动替用户选了一份');
   const other=await api.restore(p.id,p.remote);
   ok(other.value.body==='迟到的异端改稿'&&other.include.includes(p.newPhoto),'远端草稿未完整保留');
   chosen=(await api.resolve(p.id,p.local,heads)).rev;
   result(await api.sync(link),{written:1},'明确选择保留本机稿');
  }
  const records=await api.history(p.id);
  ok(records.every(r=>r.indexed),'重启后仍有未确认记录');
  if(atCommit)ok((await api.restore(p.id,p.uploaded)).value.body==='已提交未回执','丢失之前的版本');
  await isolate(p);
  return {chosen,before:before.length,after:records.length,received:after.received,conflicts:after.conflicts};
 }
 async function verify(p){
  await isolate(p);
  const api=open(p.scope),link=wire(p.scope);
  const before=await api.history(p.id);
  for(let i=0;i<2;i++)result(await api.sync(link,{force:true}),{},'重复清单与回执');
  same(await api.history(p.id),before,'重复回执更改了本机历史');
  ok(before.length===p.after,'重启后历史条数不符');
  const selected=await api.restore(p.id);
  ok(selected.rev===p.chosen&&selected.value.body==='撤权期间本机改稿 '+p.kind,'重启后选定稿被替换');
  pictures(selected,p.groups.slice().reverse());
  const old=await api.restore(p.id,p.base);
  pictures(old,p.groups);
  ok(old.value.body==='原稿文字','原稿已被改变');
  same((await indexedDB.databases()).map(d=>d.name),['letter.personal.revisions.1'],'触及其他库');
  return {heads:(await single(api,p.id)).heads.length,photos:selected.groups.length};
 }
 return {prepare,interrupt,resume,verify};
})();
