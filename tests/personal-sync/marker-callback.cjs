'use strict';
// Consumer-side LA-02 b3d57cb check. All markers are created in this test's
// fresh fixture, and neither the editor nor the observer opens an OS window.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {withHost}=require('./store-host.cjs');
const {memory,filing,templates,photoSource,draft,sha}=require('./fixtures.cjs');
const example=require('./wiring-example.js'),factory=require('./store-adapter.cjs');
const from64=s=>new Uint8Array(Buffer.from(s.split(',').pop(),'base64'));
const markerTime=1600000000;

function substitute(marker,other){
 const fd=fs.openSync(marker,fs.constants.O_RDWR|fs.constants.O_NOFOLLOW);
 try{
  const stat=()=>fs.fstatSync(fd,{bigint:true}),before=stat();
  assert.ok(before.isFile()&&before.nlink===1n&&before.size===BigInt(other.length));
  assert.notEqual(sha(fs.readFileSync(marker)),sha(other));
  assert.equal(fs.writeSync(fd,other,0,other.length,0),other.length);
  fs.futimesSync(fd,markerTime,markerTime);
  const after=stat();
  for(const attr of ['dev','ino','size','mtimeNs'])assert.equal(after[attr],before[attr],attr);
  assert.notEqual(after.ctimeNs,before.ctimeNs,'测试目录没有体现状态变化，不能据此判为通过');
 }finally{fs.closeSync(fd)}
}
async function check({folder,postMessage,operations}){
 const root=path.resolve(folder,'../..'),marker=path.join(folder,'Library.lak');
 assert.match(root,/^\/private\/tmp\/la05-contract-[a-zA-Z0-9]{6}$/);
 assert.equal(folder,path.join(root,'selected','文书助手个人资料'));
 const held=Promise.withResolvers(),late=Promise.withResolvers(),jobs=new Set(),events=[];
 const host=new EventTarget(),scheduler={schedule(fn){jobs.add(fn);return fn},unschedule(fn){jobs.delete(fn)}};
 let delay=false,commands=0;
 host.webkit={messageHandlers:{personalVault:{async postMessage(m){
  commands++;
  const answer=await postMessage(m);
  if(delay&&m.op==='list'){
   delay=false;held.resolve(answer);await late.promise;
  }
  return answer;
 }}}};
 const link=example({host,model:{factory,store:memory(),filing,templates,photoSource,from64,scheduler},
  notify:info=>events.push(info)});
 const s=link.session;
 try{
  // Prepare two real, distinct encrypted marker bytes, without any records
  // in the target directory. Only a synthetic offline A draft is pending.
  const b=await s.connect('create');
  assert.equal(await s.disconnect(),true);s.select(null);
  assert.equal(fs.realpathSync(marker),marker);
  const other=fs.readFileSync(marker);
  fs.renameSync(folder,path.join(root,'unused-source'));
  const a=await s.connect('create');
  assert.notEqual(a.scope,b.scope);assert.equal(await s.disconnect(),true);
  assert.equal(fs.realpathSync(marker),marker);fs.utimesSync(marker,markerTime,markerTime);
  await s.connect('existing');
  const old=link.bindFolder(),valid=s.guard(),local=s.local(),value=draft();
  const include=(await local.attachments(value)).map(p=>p.id);
  const saved=await local.save({type:'draft',value,include,title:'合成四图稿'});
  substitute(marker,other);delay=true;
  const work=s.refresh();
  const response=await Promise.race([held.promise,work.then(()=>{throw Error('未抓到旧目录答复')})]);
  assert.deepEqual(response,{error:'authority'});
  // A status check retires the old lease while its refusal is still in flight.
  assert.equal((await s.status()).connected,false);
  await work;
  assert.equal(valid(),false);assert.equal(jobs.size,0);
  assert.equal(events.filter(e=>e.state==='authority').length,1);
  const offline=await local.restore(saved.id);offline.value.body='旧目录断开后未上传的改稿';
  const edit=await local.save(offline);
  assert.equal((await local.list())[0].pending,2);
  s.select(null);
  assert.deepEqual(await s.connect('existing'),{connected:true,scope:b.scope});
  const fresh=link.bindFolder(),bValid=s.guard();await s.refresh();
  const before=commands,noticeCount=events.length;
  late.resolve();await new Promise(resolve=>setImmediate(resolve));
  old.onFolderChange();assert.equal(await old.onAccessLost(),undefined);
  assert.equal(commands,before);assert.equal(events.length,noticeCount);assert.equal(jobs.size,0);
  assert.ok(bValid());assert.equal((await s.status()).connected,true);
  assert.deepEqual(await s.local().list(),[]);
  fresh.onFolderChange();assert.equal(jobs.size,1);
  assert.equal(await fresh.onAccessLost(),true);assert.equal(jobs.size,0);
  assert.equal(bValid(),false);
  const restored=await s.select(a.scope).restore(saved.id);
  assert.equal(restored.rev,edit.rev);assert.equal(restored.value.body,offline.value.body);
  assert.equal(restored.groups.length,4);assert.deepEqual(restored.groups,saved.groups);
  assert.equal(operations.write||0,0);assert.equal(operations.commit||0,0);
  assert.deepEqual(fs.readdirSync(folder),['Library.lak']);
  assert.equal(sha(fs.readFileSync(marker)),sha(other));
  return {test:'LA-05 / 同址更换标记后旧拒绝回执和目录通知迟到',
   sameInodeSizeAndMtime:true,oldReply:response.error,retiredByStatus:true,lateCommands:0,
   extraNotifications:0,newSessionConnected:true,currentObserverHandled:true,
   oldLibraryPending:2,preservedPhotoGroups:4,newLibraryRecords:0,directoryWrites:0,realICloud:'未验证'};
 }finally{late.resolve();await link.onClose()}
}
withHost(check,'b3d57cb').then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{
 console.error(e.stack);process.exitCode=1;
});
