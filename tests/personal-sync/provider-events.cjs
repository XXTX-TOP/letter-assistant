'use strict';
// One provider incident, no real account. The Swift fixture reads only this
// test process's sibling file, outside the selected encrypted directory.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {withHost}=require('./store-host.cjs');
const {templates,draft,memory,filing,photoSource,sha}=require('./fixtures.cjs');
const example=require('./wiring-example.js'),factory=require('./store-adapter.cjs');
const from64=s=>new Uint8Array(Buffer.from(s.split(',').pop(),'base64'));
async function exercise({postMessage,folder,operations}){
 const conditions=path.resolve(folder,'../..','provider.txt');
 assert.match(conditions,/^\/private\/tmp\/la05-contract-[a-zA-Z0-9]{6}\/provider\.txt$/);
 const set=state=>fs.writeFileSync(conditions,state,{mode:0o600});
 const files=()=>fs.readdirSync(folder).sort().filter(x=>x.endsWith('.lar')||x.endsWith('.lad'));
 function stats(){
  return Object.fromEntries(files().map(file=>{
   const filePath=path.join(folder,file),stat=fs.statSync(filePath,{bigint:true});
   return [file,[stat.ino,stat.mtimeNs,stat.size,sha(fs.readFileSync(filePath))]];
  }));
 }
 const host=new EventTarget(),notices=[],scheduled=new Set(),tickets=new Set();
 const scheduler={schedule(fn){scheduled.add(fn);return fn},unschedule(fn){scheduled.delete(fn)}};
 let interrupted=false,hold=true,conceal=false,reused=0,created=0;
 const afterCommit=Promise.withResolvers(),resume=Promise.withResolvers();
 const channel={async postMessage(m){
  const reply=await postMessage(m);
  if(m.op==='push'&&!interrupted&&typeof reply==='number'){
   interrupted=true;set('other');
  }
  if(m.op==='write'&&m.index&&typeof reply.id==='string'){
   if(reply.id)tickets.add(reply.id);
   else reused++;
  }
  if(m.op==='commit'&&reply===true&&tickets.delete(m.id)){
   created++;
   if(hold){
    hold=false;afterCommit.resolve();await resume.promise;
   }
  }
  if(m.op==='list'&&conceal){
   assert.equal(reply.added.length,1);conceal=false;
   return {...reply,added:[]};
  }
  return reply;
 }};
 host.webkit={messageHandlers:{personalVault:channel}};
 const link=example({host,model:{factory,store:memory(),filing,photoSource,templates,from64,scheduler},
  editor:{stamp:()=>0,canOpenCopy:()=>false,openCopy(){assert.fail('不得修改界面')}},
  notify:state=>notices.push(state)});
 const s=link.session;
 try{
  const invalid=['signed-out','shared','unknown','conflict','local'];
  for(const state of invalid){
   set(state);
   await assert.rejects(s.connect('create'),{code:state==='signed-out'?'account':'scope'},state);
   assert.equal(fs.existsSync(folder),false);assert.equal(s.local(),null);
  }
  set('initial');await s.connect('create');
  const library=s.local(),value=draft(),include=(await library.attachments(value)).map(a=>a.id);
  const doc=await library.save({type:'draft',title:'合成中断演练',value,include});
  await s.refresh();
  assert.ok(interrupted);
  assert.deepEqual(notices.at(-1),{state:'account'});
  assert.equal(scheduled.size,0);assert.equal(files().length,0);
  assert.equal((await s.status()).connected,false);
  assert.equal((await library.list())[0].pending,1);
  set('initial');await s.connect('existing');
  const watch=link.bindFolder(),once=s.refresh();
  await Promise.race([afterCommit.promise,once.then(()=>{throw Error('未观察到实际清单提交')})]);
  const snapshot=stats();assert.equal(Object.keys(snapshot).length,6);
  assert.equal(await watch.onAccessLost(),true);
  resume.resolve();await once;
  assert.equal((await library.list())[0].pending,1);
  const edit=await library.restore(doc.id);
  edit.value.body='失去连接时新的离线稿';
  const next=await library.save(edit);
  await s.connect('existing');conceal=true;
  await s.refresh();
  const replay=notices.at(-1),current=stats();
  assert.equal(conceal,false);
  for(const file of Object.keys(snapshot))assert.deepEqual(current[file],snapshot[file],'重写了已发布的密文');
  assert.equal(created,2);assert.equal(reused,1);
  assert.equal(Object.keys(current).length,8);assert.equal(replay.pending,0);
  assert.equal((await library.restore(doc.id)).rev,next.rev);
  const count=operations.commit;
  await s.refresh();await s.refresh();
  assert.equal(operations.commit,count);
  assert.equal((await library.history(doc.id)).length,2);
  assert.deepEqual((await library.restore(doc.id,doc.rev)).groups,doc.groups);
  set('shared');await s.refresh();
  assert.deepEqual(notices.at(-1),{state:'scope'});
  assert.equal(scheduled.size,0);assert.equal((await s.status()).connected,false);
  assert.deepEqual(stats(),current);
  assert.equal(replay.written,1,'旧清单补收据被计为再写一版');
  assert.equal(replay.reconciled,1,'没有单列已存在的清单');
  return {test:'LA-05 / 账号先行变更与清单迟到',rejectedBeforeCreation:invalid.length,
   interruptedBeforeCommit:interrupted,preexistingUnchanged:Object.keys(snapshot).length,
   priorManifestAcknowledged:reused,newManifestWritten:replay.written,
   totalManifests:created,lateListRepeatedWrites:operations.commit-count,photos:doc.groups.length,
   terminalState:notices.at(-1).state,realICloud:'未验证'};
 }finally{resume.resolve();await link.onClose()}
}
withHost(exercise).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{
 console.error(e.stack);process.exitCode=1;
});
