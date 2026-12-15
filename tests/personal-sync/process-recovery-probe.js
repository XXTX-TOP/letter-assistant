// Offline isolated page only. Suspend at a verified boundary without
// disconnect, pagehide, close or another graceful cleanup path.
window.recoveryProcess=(()=>{
 const {ok,same,result,store,decode,photoSource}=lab;
 function view(point='',p={}){
  const host=new EventTarget(),journal={...store},notices=[],jobs=new Set();
  let reached,paused=false,last='';
  const hit=new Promise(ready=>{reached=ready});
  function pause(at){
   ok(point===at&&!paused,'重复或错位的中断点');
   paused=true;reached(at);
   return new Promise(()=>{});
  }
  host.webkit={messageHandlers:{personalVault:{async postMessage(m){
   const reply=await fixtureStore(m);
   if(point==='download'){
    if(m.op==='open'&&!m.index&&m.token===p.last)last=reply.id;
    if(m.op==='pull'&&m.id===last&&m.last){
     ok(await filing.digest(new Blob([decode(reply)]))===p.last,'最后一张图的原始字节未完整返回');
     return pause(point);
    }
   }
   return reply;
  }}}};
  journal.add=(row,files,verify,signal)=>{
   if(point==='prepared'&&row.token){
    ok(row.rev===p.rev&&files.size===5&&files.has(p.last)&&!signal.aborted,'本机事务准备状态不正确');
    return pause(point);
   }
   return store.add(row,files,verify,signal);
  };
  journal.mark=(scope,rev,token,signal)=>{
   if(point==='committed'){
    ok(scope===p.scope&&rev===p.changed&&personalContent.digest(token)&&!signal.aborted,
     '未到达清单提交和本机回执之间');
    return pause(point);
   }
   return store.mark(scope,rev,token,signal);
  };
  const scheduler={schedule(fn){jobs.add(fn);return fn},unschedule(fn){jobs.delete(fn)}};
  const link=personalVaultExample({host,model:{store:journal,factory:storePersonalSession,filing,from64:decode,
   photoSource,templates:templatePreset,scheduler},notify:state=>notices.push(state)});
  const s=link.session;
  async function refresh(expected){
   await s.refresh();const state=notices.at(-1);
   ok(state,'没有收到明确的同步结果');result(state,expected);
  }
  return {s,refresh,stop:()=>Promise.race([hit,s.refresh().then(()=>{throw Error('未触发中断点 '+point)})])};
 }
 function check(copy,p,latest=false){
  const groups=latest?p.groups.slice().reverse():p.groups;
  same(copy.groups,groups,'四张图的编号、图注或原图摘要不符');
  same(copy.value.blocks.map(b=>b.caption),groups.map(g=>g.caption),'图注未跟随原图');
 }
 async function initial(draft){
  const {s,refresh}=view(),{scope}=await s.connect('create'),a=s.local();
  const include=(await a.attachments(draft)).map(r=>r.id);
  const saved=await a.save({type:'draft',title:'虚构四图稿',value:draft,include});
  await refresh({written:1,reconciled:0});
  const [row]=await store.history(scope,saved.id);
  const p={scope,id:saved.id,rev:saved.rev,groups:saved.groups,last:include.at(-1),objects:[row.meta.body.hash,...include]};
  await s.close();return p;
 }
 async function stopAt({point,p}){
  const f=view(point,p),b=f.s.select(p.scope);
  same(await b.list(),[],'上一次突然退出后出现半份资料');
  for(const key of p.objects)ok(!await store.get(p.scope,key),'上次中断后出现游离对象');
  ok(!(await f.s.status()).connected,'意外沿用了上次会话权限');
  await f.s.connect('existing');
  if(point==='committed'){
   await f.refresh({received:1,reconciled:0});
   const edit=await b.restore(p.id);
   check(edit,p);edit.value.body='已交目录，尚未取得本机回执';
   p.changed=(await b.save(edit)).rev;
  }
  const actual=await f.stop();
  const rows=await b.history(p.id);
  if(point==='committed'){
   same(rows.filter(r=>!r.indexed).map(r=>r.rev),[p.changed],'回执过早写入');
   ok(rows.length===2,'本机版本数不符');
  }else same(rows,[],'在下载或准备阶段提前写入');
  return {actual,changed:p.changed,versions:rows.length};
 }
 async function resume(p){
  const {s,refresh}=view(),b=s.select(p.scope),edit=await b.restore(p.id);
  ok(edit.rev===p.changed&&edit.value.body==='已交目录，尚未取得本机回执','重启时丢失待确认版本');
  check(edit,p);
  ok((await b.list())[0].pending===1,'旧回执被错误标记');
  edit.value.body='重新开机后新增的离线修改';
  edit.value.blocks.reverse();
  const next=await b.save(edit);
  ok((await b.list())[0].pending===2,'未授权时未保留新的离线修改');
  await s.connect('existing');
  await refresh({written:1,reconciled:1});
  for(let i=0;i<2;i++)await refresh({reconciled:0});
  const history=await b.history(p.id);
  ok(history.length===3&&history.every(r=>r.indexed),'旧回执掩盖新稿或重复写入');
  check(await b.restore(p.id),p,true);
  await s.close();return next.rev;
 }
 async function receive(p){
  const {s,refresh}=view(),a=s.select(p.scope);
  await s.connect('existing');await refresh({received:2,reconciled:0});
  const current=await a.restore(p.id),before=await a.restore(p.id,p.rev);
  ok(current.rev===p.latest&&current.value.body==='重新开机后新增的离线修改','发件端未取得新稿');
  ok(before.value.body==='原稿文字','发件端原稿被改写');
  check(before,p);check(current,p,true);
  const count=(await a.history(p.id)).length;
  await s.close();return count;
 }
 return {initial,stopAt,resume,receive};
})();
