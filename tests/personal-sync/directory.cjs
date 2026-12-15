'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline');
const {spawn}=require('node:child_process');
const {draft,picture,templates,filing,photoSource,memory}=require('./fixtures.cjs');
const {recover}=require('./paired-recovery.cjs');
const verifyJournal=require('./journal-revocation.cjs');
const drive=require('../../src/personal-drive.js'),sync=require('../../src/personal-sync.js');

// This isolated Mac check replicates completed, encrypted files only. It
// makes no claim about Apple's delivery, identity, sandbox or bookmarks.
function fixture(t){
 const executable=process.env.LA05_PAIR_BIN;
 assert.ok(executable&&path.isAbsolute(executable),'Compile LocalPair.swift and supply LA05_PAIR_BIN.');
 const root=fs.mkdtempSync('/private/tmp/letter-la05-test-');
 const home=path.join(root,'home'),tmp=path.join(root,'tmp');
 fs.mkdirSync(home);fs.mkdirSync(tmp);
 const child=spawn(executable,[],{cwd:root,stdio:['pipe','pipe','inherit'],timeout:20000,
  env:{HOME:home,CFFIXED_USER_HOME:home,TMPDIR:tmp,LA05_FIXTURE:root}});
 const done=new Promise(resolve=>child.once('close',code=>resolve(code)));
 const stream=readline.createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
 t.after(async()=>{
  child.stdin.end();
  const code=await done;
  fs.rmSync(root,{recursive:true,force:true});
  assert.equal(code,0,'Swift directory fixture failed');
 });
 const directory=side=>path.join(root,side,'文书助手个人资料');
 for(const side of ['A','B'])fs.mkdirSync(path.join(root,side));
 const file=(side,name)=>path.join(directory(side),name);
 const files=side=>fs.readdirSync(directory(side)).sort();
 const contents=(side,name)=>fs.readFileSync(file(side,name));
 const relay=(from,to,select=()=>true)=>{
  for(const name of files(from)){
   if(!/^[0-9a-f]{64}\.la[dr]$/.test(name)||!select(name))continue;
   const target=file(to,name);
   if(!fs.existsSync(target))fs.copyFileSync(file(from,name),target,fs.constants.COPYFILE_EXCL);
  }
 };
 let busy=false,fault='',observed;
 async function post(side,request){
  assert.equal(busy,false);busy=true;
  try{
   if(fault&&side==='A'&&request.op==='push'&&request.part===1){
    const name='.pending-'+request.id;
    assert.match(name,/^\.pending-[a-f0-9-]{36}$/i);
    const first=contents(side,name);
    observed={fault,size:first.length,png:first.includes(Buffer.from('89504e470d0a1a0a','hex')),
     visible:files(side).some(n=>n.endsWith('.lar'))};
    fault='';
    if(observed.fault==='offline')throw Error('synthetic interruption');
    request={...request,failWrite:true};
   }
   child.stdin.write(JSON.stringify({...request,side})+'\n');
   const next=await stream.next();
   assert.equal(next.done,false,'Missing native test reply');
   const reply=JSON.parse(next.value);
   if(request.failWrite)observed.error=reply.testFault;
   return reply;
  }finally{busy=false}
 }
 async function mount(side,store=memory(),expectedID){
  const action=side==='A'&&!expectedID?'create':'existing';
  const grant=await post(side,{op:'mount',action,expectedID});
  assert.deepEqual(Object.keys(grant).sort(),['authorized','lease','scope','space']);
  if(expectedID)assert.equal(grant.scope,expectedID);
  const remote=drive.transport(grant,{filing,post:v=>post(side,v),
   from64:s=>new Uint8Array(Buffer.from(s.split(',')[1],'base64'))});
  const library=sync.open({scope:grant.scope,store,templates,filing,photoSource});
  return {library,grant,remote,store,run:()=>library.sync(remote)};
 }
 function setAside(side,name){
  const item=file(side,name),held=path.join(root,'held');
  fs.renameSync(item,held);return ()=>fs.renameSync(held,item);
 }
 return {directory,file,files,contents,relay,post,mount,setAside,
  interrupt(reason){fault=reason;observed=undefined},
  verifyInterruption(reason){
   assert.deepEqual(observed,{fault:reason,size:384*1024+28,png:false,visible:false,
    ...(reason==='disk'?{error:'EFBIG'}:{})});
   assert.ok(files('A').every(n=>n==='Library.lak'||n.endsWith('.lad')));
  }};
}

// Use the real driver with an inert scheduler. An invalid grant cannot
// silently reconnect, start a timer or publish a pending local edit.
async function loseAccess(f,side,client,op,expected,edit){
 const timers=new Set(),states=[],before=f.files(side).map(n=>f.contents(side,n));
 const control=drive.controller(client.library,event=>states.push(event.state),{
  schedule(fn){timers.add(fn);return fn},unschedule(fn){timers.delete(fn)}
 });
 assert.equal(await f.post(side,{...client.grant,op}),true);
 const saved=await edit?.();
 control.connect(client.remote);
 await control.refresh();
 control.changed();await control.refresh();
 assert.deepEqual(states,[expected]);assert.equal(timers.size,0);
 await assert.rejects(client.remote.list('',true),{code:'disconnected'});
 assert.deepEqual(await f.post(side,{...client.grant,op:'list',cursor:'',force:true}),{error:'disconnected'});
 assert.deepEqual(f.files(side).map(n=>f.contents(side,n)),before);
 control.close();
 return saved;
}

// Intentional omissions are different from an expected file still in transit.
// Draft 2 has a new first PNG. Its other three are already cached by both ends.
async function selectiveDelivery(f,A,B,journal,passed){
 const value=draft(),scope=A.grant.scope;
 const [privatePhoto,...include]=(await A.library.attachments(value)).map(p=>p.id);
 assert.equal(await journal.get(scope,privatePhoto),undefined);
 const input={title:'选图演练',type:'draft',value,include};
 await assert.rejects(A.library.save(input),{code:'consent'});
 const first=await A.library.save({...input,allowPartial:true});
 value.body='只改正文，保留三张图';
 const edit={value,include,allowPartial:true,acceptPartial:true};
 const newer=await A.library.save({...first,...edit});
 const repeat=await A.library.save({...newer,...edit});
 assert.equal(first.omitted,1);assert.equal(newer.omitted,1);assert.equal(repeat.omitted,1);
 assert.equal(repeat.rev,newer.rev);assert.notEqual(newer.rev,first.rev);
 assert.equal(value.blocks[0].pics.length,1);
 const before=f.files('A').filter(n=>n.endsWith('.lad')).length;
 assert.equal((await A.run()).written,2);
 // Two new bodies only. No bytes or hash from the withheld photo.
 assert.equal(f.files('A').filter(n=>n.endsWith('.lad')).length,before+2);
 assert.equal(await journal.get(scope,privatePhoto),undefined);
 const entries=await journal.history(scope,first.id);
 assert.equal(entries.length,2);
 for(const {meta} of entries){
  assert.ok(!JSON.stringify(meta).includes(privatePhoto));
  const text=await (await journal.get(scope,meta.body.hash)).text();
  assert.ok(!text.includes(privatePhoto)&&!text.includes(value.blocks[0].pics[0].url));
 }
 passed('selection');
 const parent=entries.find(r=>r.rev===first.rev).token+'.lar';
 f.relay('A','B',name=>name!==parent);
 const early=await B.run();
 assert.equal(early.received,0);assert.equal(early.waiting,1);
 await assert.rejects(B.library.restore(first.id),{code:'unknown'});
 assert.equal((await B.run()).waiting,1);
 f.relay('A','B',name=>name===parent);
 const complete=await B.run();
 assert.equal(complete.received,2);assert.equal(complete.waiting,0);
 const copy=await B.library.restore(first.id);
 assert.equal(copy.rev,newer.rev);assert.equal(copy.value.body,value.body);
 assert.deepEqual(copy.groups,newer.groups);assert.deepEqual(copy.include,include);
 assert.deepEqual(copy.value.blocks.slice(1),value.blocks.slice(1));
 assert.equal(copy.value.blocks[0].pics.length,0);
 assert.equal(copy.omitted,1);assert.equal(copy.missingOnOpen,1);
 passed('parent');
 // B explicitly withholds one more picture. Reloading must neither disclose
 // the locally cached second PNG nor count the first omission twice.
 await assert.rejects(B.library.save(copy),{code:'partial'});
 const reduced={...edit,value:copy.value,include:include.slice(1)};
 const two=await B.library.save({...copy,...reduced});
 const again=await B.library.save({...two,...reduced});
 assert.equal(two.omitted,2);assert.equal(again.omitted,2);assert.equal(again.rev,two.rev);
 assert.equal((await B.run()).written,1);
 f.relay('B','A');
 assert.equal((await A.run()).received,1);
 const back=await A.library.restore(first.id);
 assert.equal(back.missingOnOpen,2);
 assert.deepEqual(back.value.blocks.map(b=>b.pics.length),[0,0,1,1]);
 assert.deepEqual(back.value.blocks.slice(2),value.blocks.slice(2));
 assert.deepEqual(back.groups.map(b=>b.id),newer.groups.map(b=>b.id));
 assert.deepEqual(value.blocks.map(b=>b.pics.length),[1,1,1,1]);
 passed('omissions');
 return first.id;
}

test('两个隔离目录，分块中断、延迟到达、并发改稿和新库重开',async t=>{
 const passed=id=>t.diagnostic('LA05 PASS '+id);
 const f=fixture(t),marker='Library.lak',journal=memory();
 let A=await f.mount('A',journal);
 const wrong=A.grant.scope.replace(/^./,c=>c==='0'?'1':'0');
 fs.mkdirSync(f.directory('B'));
 assert.deepEqual(await f.post('B',{op:'mount',action:'create'}),{error:'scope'});
 assert.deepEqual(await f.post('B',{op:'mount',action:'existing'}),{error:'waiting'});
 assert.deepEqual(f.files('B'),[]); // Do not create a marker on late arrival.
 fs.copyFileSync(f.file('A',marker),f.file('B',marker),fs.constants.COPYFILE_EXCL);
 assert.deepEqual(await f.post('B',{op:'mount',action:'existing',expectedID:wrong}),{error:'scope'});
 const B=await f.mount('B');
 assert.equal(A.grant.scope,B.grant.scope);
 assert.notEqual(A.grant.lease,B.grant.lease);
 for(const invalid of [B.grant,{...A.grant,scope:wrong},{...A.grant,space:'ledger'}])
  assert.deepEqual(await f.post('A',{...invalid,op:'list',cursor:'',force:true}),{error:'disconnected'});
 passed('join');
 const value=draft(),title='临时合成函件',type='draft';
 value.blocks[0].pics[0]=picture(1,true);
 const selection=await A.library.attachments(value);
 assert.ok(selection[0].size>384*1024);
 const original=await A.library.save({title,type,value,include:selection.map(p=>p.id)});
 f.interrupt('offline');
 await assert.rejects(A.run(),{code:'offline'});
 f.verifyInterruption('offline');
 assert.equal((await A.library.list())[0].pending,1);
 assert.deepEqual((await A.library.restore(original.id)).value,value);
 passed('offline');
 f.interrupt('disk');
 const failure=await A.run();
 assert.deepEqual(failure.issues,['unavailable']);
 assert.equal(failure.written,0);assert.equal(failure.pending,1);
 f.verifyInterruption('disk');
 assert.deepEqual((await A.library.restore(original.id)).value,value);
 f.relay('A','B');
 assert.equal((await B.run()).received,0);
 assert.deepEqual(await B.library.list(),[]);
 assert.equal((await A.run()).written,1);
 assert.equal((await A.library.list())[0].pending,0);
 passed('disk');
 // The new manifest can be evicted before the directory's next inventory.
 const putBack=f.setAside('A',f.files('A').find(n=>n.endsWith('.lar')));
 assert.equal((await A.run()).missing,1);
 assert.deepEqual((await A.library.restore(original.id)).value,value);
 putBack();
 assert.equal((await A.run()).missing,0);
 assert.equal((await A.library.history(original.id)).length,1);
 passed('manifest');
 const template=templates.create(value,'演示函件模板',{organization:true,wording:true,rows:true});
 const preset=await A.library.save({type:'preset',title:template.name,value:template});
 assert.equal((await A.run()).written,1);
 const indexNames=f.files('A').filter(n=>n.endsWith('.lar'));
 assert.equal(indexNames.length,2);
 for(const name of f.files('A')){
  assert.match(name,/^(?:Library\.lak|[a-f0-9]{64}\.la[dr])$/);
  const bytes=f.contents('A',name);
  for(const text of [title,value.body,template.name,'合成图注1','data:image/png'])assert.ok(!bytes.includes(text));
 }
 f.relay('A','B',n=>n.endsWith('.lar'));
 assert.equal((await B.run()).waiting,2);
 assert.deepEqual(await B.library.list(),[]);
 const photo=f.files('A').find(n=>n.endsWith('.lad')&&f.contents('A',n).length>384*1024);
 assert.ok(photo);
 f.relay('A','B',n=>n!==photo);
 const partial=await B.run();
 assert.equal(partial.waiting,1);assert.equal(partial.received,1);
 assert.deepEqual((await B.library.list()).map(r=>r.id),[preset.id]);
 assert.deepEqual((await B.library.restore(preset.id)).value,template);
 await assert.rejects(B.library.restore(original.id),{code:'unknown'});
 passed('delayed');
 // Damage only a synthetic copy. The authenticated reader must fail closed.
 f.relay('A','B');
 const damaged=f.contents('B',photo);damaged[damaged.length-1]^=1;
 fs.writeFileSync(f.file('B',photo),damaged);
 const check=await B.run();
 assert.deepEqual(check.issues,['checksum']);assert.equal(check.received,0);
 assert.deepEqual((await B.library.list()).map(r=>r.id),[preset.id]);
 passed('corrupt');
 fs.writeFileSync(f.file('B',photo),f.contents('A',photo));
 assert.equal((await B.run()).received,1);
 const left=await A.library.restore(original.id),right=await B.library.restore(original.id);
 assert.deepEqual(right.value,value);
 assert.deepEqual(right.groups,original.groups);
 assert.equal(new Set(right.include).size,4);
 assert.deepEqual((await B.library.restore(preset.id)).value,template);
 passed('repair');
 left.value.body='甲离线改正文';right.value.body='乙离线改正文';right.value.blocks.reverse();
 const y=await B.library.save(right);
 const previous=A.grant;
 const x=await loseAccess(f,'A',A,'revoke','authority',()=>A.library.save(left));
 assert.deepEqual((await A.library.restore(original.id)).value,left.value);
 assert.equal((await A.library.list()).find(r=>r.id===original.id).pending,1);
 assert.deepEqual(await f.post('A',{op:'mount',action:'existing',expectedID:wrong}),{error:'scope'});
 assert.deepEqual(await f.post('A',{op:'mount',action:'create'}),{error:'scope'});
 A=await f.mount('A',journal,previous.scope);
 assert.notEqual(A.grant.lease,previous.lease);
 assert.deepEqual(await f.post('A',{...previous,op:'list',cursor:'',force:true}),{error:'disconnected'});
 assert.equal((await A.run()).written,1);
 passed('reauthorize');
 assert.equal((await B.run()).written,1); // Both directory copies are still isolated.
 assert.deepEqual((await A.library.restore(original.id)).value,left.value);
 assert.deepEqual((await B.library.restore(original.id)).value,right.value);
 f.relay('A','B');f.relay('B','A');
 assert.equal((await A.run()).conflicts,1);assert.equal((await B.run()).conflicts,1);
 const tips=[x.rev,y.rev].sort();
 for(const {library} of [A,B]){
  const record=(await library.list()).find(entry=>entry.id===original.id);
  assert.deepEqual(record.heads,tips);assert.equal(record.conflict,true);
  await assert.rejects(library.restore(original.id),{code:'conflict'});
  assert.deepEqual((await library.restore(original.id,x.rev)).value,left.value);
  assert.deepEqual((await library.restore(original.id,y.rev)).value,right.value);
 }
 passed('diverge');
 await assert.rejects(A.library.resolve(original.id,y.rev,[original.rev,y.rev]),{code:'stale'});
 await A.library.resolve(original.id,y.rev,tips);await A.run();
 f.relay('A','B');
 assert.equal((await B.run()).conflicts,0);
 assert.deepEqual((await B.library.restore(original.id)).value,right.value);
 assert.deepEqual((await A.library.restore(original.id,x.rev)).value,left.value);
 passed('resolve');
 await loseAccess(f,'B',B,'signOut','account');
 assert.deepEqual((await B.library.restore(original.id)).value,right.value);
 passed('account');
 const fresh=await f.mount('B',memory(),B.grant.scope); // Rebuild from ciphertext.
 assert.deepEqual(await fresh.library.list(),[]);
 assert.notEqual(fresh.grant.lease,B.grant.lease);
 assert.deepEqual(await f.post('B',{...B.grant,op:'list',cursor:'',force:true}),{error:'disconnected'});
 assert.equal((await fresh.run()).received,5);
 const recovered=await fresh.library.restore(original.id);
 assert.deepEqual(recovered.value,right.value);
 assert.deepEqual(recovered.groups,original.groups.slice().reverse());
 assert.deepEqual((await fresh.library.restore(original.id,x.rev)).value,left.value);
 assert.deepEqual((await fresh.library.restore(preset.id)).value,template);
 assert.equal(f.files('B').filter(n=>n.endsWith('.lad')).length,8);
 assert.equal(f.files('B').filter(n=>n.endsWith('.lar')).length,5);
 assert.equal((await fresh.run()).received,0);
 assert.equal(filing.database,undefined);
 passed('reopen');
 const selectionID=await selectiveDelivery(f,A,fresh,journal,passed);
 await recover(f,A,fresh,selectionID,preset.id,passed);
 await verifyJournal();
 passed('transactions');
 t.diagnostic('Local encrypted replicas only. No Apple account or iCloud transfer.');
});
