'use strict';
// Read-only LA-02 source inputs. Every moved folder is a synthetic personal
// library created by this process inside one private fixture root.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {withHost}=require('./store-host.cjs');
const {templates,draft,memory,filing,photoSource,sha}=require('./fixtures.cjs');
const example=require('./wiring-example.js'),factory=require('./store-adapter.cjs');
const from64=s=>new Uint8Array(Buffer.from(s.split(',').pop(),'base64'));
const deferred=()=>Promise.withResolvers();
function digest(dir){
 return Object.fromEntries(fs.readdirSync(dir).sort().map(key=>[key,sha(fs.readFileSync(path.join(dir,key)))]));
}
function move(src,dest,root){
 for(const dir of [src,dest]){
  assert.ok(dir.startsWith(root+'/')&&path.resolve(dir)===dir);
  assert.equal(fs.realpathSync(path.dirname(dir)),path.dirname(dir));
 }
 assert.ok(fs.lstatSync(src).isDirectory());assert.equal(fs.existsSync(dest),false);
 fs.renameSync(src,dest);
}
async function exercise({postMessage,operations,folder}){
 const root=path.resolve(folder,'../..');
 assert.match(root,/^\/private\/tmp\/la05-contract-[a-zA-Z0-9]{6}$/);
 const first=path.join(root,'first'),second=path.join(root,'second');
 const host=new EventTarget(),notices=[],scheduled=new Set(),prompt=deferred(),confirm=deferred();
 const saved=deferred(),reply=deferred(),tickets=new Set(),grants=[];
 let hold=true;
 host.webkit={messageHandlers:{personalVault:{async postMessage(m){
  const response=await postMessage(m);
  if(m.op==='connect'&&response?.authorized)grants.push(response.lease);
  if(m.op==='write'&&m.index&&response.id)tickets.add(response.id);
  if(m.op==='commit'&&tickets.delete(m.id)&&response===true&&hold){
   hold=false;saved.resolve();await reply.promise;
  }
  return response;
 }}}};
 const scheduler={schedule(fn){scheduled.add(fn);return fn},unschedule(fn){scheduled.delete(fn)}};
 const link=example({host,model:{factory,store:memory(),filing,templates,photoSource,from64,scheduler},
  editor:{stamp:()=>1,canOpenCopy:()=>{prompt.resolve();return confirm.promise},openCopy(){assert.fail('过期确认不能打开文稿')}},
  notify:info=>notices.push(info)});
 const s=link.session;
 async function create(body){
  const {scope}=await s.connect('create'),library=s.local(),value=draft();
  value.body=body;
  const include=(await library.attachments(value)).map(p=>p.id);
  const doc=await library.save({type:'draft',value,include,title:'同名合成稿'});
  return {scope,library,doc};
 }
 try{
  const a=await create('甲库原稿');
  const running=s.refresh();
  await Promise.race([saved.promise,running.then(()=>{throw Error('未捕获甲库清单回执')})]);
  const original=digest(folder),valid=s.guard();
  move(folder,first,root);
  assert.equal((await s.status()).connected,false);
  assert.equal(valid(),false);assert.equal(scheduled.size,0);
  await running;
  const edit=await a.library.restore(a.doc.id);
  edit.value.body='甲库失联后的本机修改';
  const changed=await a.library.save(edit);
  assert.equal((await a.library.list())[0].pending,2);
  s.select(null);
  const b=await create('乙库原稿');assert.notEqual(a.scope,b.scope);
  await s.refresh();
  await assert.rejects(a.library.restore(a.doc.id),{code:'stale'});
  await assert.rejects(b.library.save(edit),{code:'scope'});
  assert.deepEqual((await b.library.list()).map(d=>d.id),[b.doc.id]);
  const snapshot=digest(folder);
  assert.ok(await s.disconnect());
  const local=s.select(a.scope);
  await assert.rejects(s.connect('existing'),{code:'scope'});
  assert.deepEqual(digest(folder),snapshot);
  assert.equal((await local.restore(a.doc.id)).rev,changed.rev);
  move(folder,second,root);move(first,folder,root);
  await s.connect('existing');
  reply.resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.ok((await s.status()).connected);
  assert.equal((await local.list())[0].pending,2);
  await s.refresh();
  const ack=notices.at(-1);
  assert.deepEqual([ack.written,ack.reconciled,ack.pending,ack.issues],[1,1,0,[]]);
  const restored=await local.restore(a.doc.id);
  assert.equal(restored.rev,changed.rev);assert.deepEqual(restored.groups,a.doc.groups);
  const before=digest(folder);
  for(const [key,value] of Object.entries(original))assert.equal(before[key],value);
  const opening=link.openCopy(a.doc.id);await prompt.promise;
  const marker=path.join(folder,'Library.lak'),backup=path.join(root,'original.lak');
  assert.ok(fs.lstatSync(marker).isFile());assert.equal(fs.existsSync(backup),false);
  const prior=fs.statSync(marker).ino;
  fs.renameSync(marker,backup);fs.copyFileSync(backup,marker,fs.constants.COPYFILE_EXCL);
  assert.notEqual(fs.statSync(marker).ino,prior);
  const count=operations.write;
  await s.refresh();
  assert.deepEqual(notices.at(-1),{state:'authority'});
  confirm.resolve(true);
  assert.deepEqual(await opening,{opened:false,reason:'stale'});
  assert.equal((await s.status()).connected,false);assert.equal(scheduled.size,0);
  assert.equal(operations.write,count);assert.deepEqual(digest(folder),before);
  assert.deepEqual(digest(second),snapshot);
  assert.equal((await local.restore(a.doc.id)).rev,changed.rev);
  assert.deepEqual((await s.select(b.scope).list()).map(r=>r.id),[b.doc.id]);
  assert.equal(grants.length,3);assert.equal(new Set(grants).size,3);
  return {test:'LA-05 / 同一位置二次换库与迟到回执',route:'A → B → A',grants:grants.length,
   wrongLibraryDenied:true,unchangedFilesInB:Object.keys(snapshot).length,
   unchangedOriginalFilesInA:Object.keys(original).length,acknowledged:ack.reconciled,
   newOfflineEdits:ack.written,restoredPhotos:restored.groups.length,staleConfirmation:'已拒绝',
   writesAfterMarkerChange:operations.write-count,realICloud:'未验证'};
 }finally{reply.resolve();confirm.resolve(false);await link.onClose()}
}
assert.ok(process.env.LA05_STORE_ROLES,'请提供 4c553ff 对应的目录隔离契约');
withHost(exercise).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{
 console.error(e.stack);process.exitCode=1;
});
