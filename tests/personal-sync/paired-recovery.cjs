'use strict';
const assert=require('node:assert/strict');
const {draft,templates,memory,filing,photoSource}=require('./fixtures.cjs');
const sync=require('../../src/personal-sync.js');

// Hold an actual decrypted body between the bridge reply and the journal.
// No sleeps, fake timestamps or assumption about which manifest is seen first.
async function pauseDownload(client,whileHeld){
 const held=Promise.withResolvers(),resume=Promise.withResolvers();
 let first=true;
 const remote={...client.remote,async read(token,index,limit){
  const result=await client.remote.read(token,index,limit);
  if(!index&&first){first=false;held.resolve();await resume.promise}
  return result;
 }};
 const run=client.library.sync(remote);
 try{
  await Promise.race([held.promise,run.then(()=>assert.fail('没有捕获预期的下载'))]);
  await whileHeld();
 }finally{resume.resolve()}
 return run;
}

async function keepLocal(library,id,earlier,current){
 const record=(await library.list()).find(r=>r.id===id);
 assert.equal(record.conflict,true);
 assert.deepEqual(record.heads,[earlier.rev,current.rev].sort());
 await assert.rejects(library.restore(id),{code:'conflict'});
 for(const {rev,value} of [earlier,current])
  assert.deepEqual((await library.restore(id,rev)).value,value);
 await library.resolve(id,current.rev,record.heads);
 return (await library.restore(id)).rev;
}

async function recover(f,A,B,draftID,presetID,passed){
 const {scope}=B.grant;
 const source=await A.library.restore(draftID),template=await A.library.restore(presetID);
 const mine=await B.library.restore(draftID),pattern=await B.library.restore(presetID);
 assert.equal(source.rev,mine.rev);assert.equal(template.rev,pattern.rev);
 assert.equal(mine.omitted,2);assert.equal(mine.include.length,2);

 // These edits leave A before B types. The arrival time must not decide
 // which version survives. The draft and template keep distinct histories.
 source.value.body='甲先修改草稿';
 template.value.draft.body='甲先修改模板';
 const older=await A.library.save({...source,acceptPartial:true});
 const oldPreset=await A.library.save(template);
 assert.equal((await A.run()).written,2);
 f.relay('A','B');
 let latest,newPreset;
 const delayed=await pauseDownload(B,async()=>{
  mine.value.body='乙下载期间的新正文';
  mine.value.blocks.reverse();
  mine.value.blocks[0].caption='乙修改的第四张图注';
  pattern.value.draft.body='乙下载期间的新模板';
  latest=await B.library.save({...mine,acceptPartial:true});
  newPreset=await B.library.save(pattern);
  assert.equal((await B.library.restore(draftID)).rev,latest.rev);
  assert.equal((await B.library.restore(presetID)).rev,newPreset.rev);
 });
 assert.equal(delayed.conflicts,2);assert.equal(delayed.received,2);assert.equal(delayed.pending,2);
 const winner=await keepLocal(B.library,draftID,{...older,value:source.value},{...latest,value:mine.value});
 const patternWinner=await keepLocal(B.library,presetID,{...oldPreset,value:template.value},
  {...newPreset,value:pattern.value});
 assert.equal((await B.run()).written,4);
 f.relay('B','A');
 assert.equal((await A.run()).received,4);
 assert.equal((await A.library.restore(draftID)).rev,winner);
 assert.equal((await A.library.restore(presetID)).rev,patternWinner);
 passed('lateReply');

 // Changing the scope must not expose anything in the same journal. Neither
 // a mismatched transport nor a receipt from a different library may write.
 const foreignScope=scope.replace(/^./,c=>c==='0'?'1':'0');
 const foreign=sync.open({scope:foreignScope,store:B.store,templates,filing,photoSource});
 assert.deepEqual(await foreign.list(),[]);
 for(const item of [mine,pattern]){
  await assert.rejects(foreign.restore(item.id),{code:'unknown'});
  await assert.rejects(foreign.save({...item,acceptPartial:true}),{code:'scope'});
 }
 for(const key of latest.include)assert.equal(await B.store.get(foreignScope,key),undefined);
 await assert.rejects(foreign.sync(B.remote),{code:'scope'});
 assert.deepEqual(await foreign.list(),[]);
 passed('isolate');

 // A same-name template is a separate document. Revoke B after its body
 // has been fetched. No queued callback may write to the disconnected store.
 const duplicate=templates.create(draft(),pattern.title,{wording:true,organization:true});
 duplicate.draft.body='同名模板，独立保存';
 const extra=await A.library.save({type:'preset',title:pattern.title,value:duplicate});
 assert.notEqual(extra.id,presetID);
 assert.equal((await A.run()).written,1);f.relay('A','B');
 const before=await B.library.list();
 let interrupted=false;
 await assert.rejects(pauseDownload(B,async()=>{
  assert.equal(await f.post('B',{...B.grant,op:'revoke'}),true);
  assert.deepEqual(await f.post('B',{...B.grant,op:'list',cursor:'',force:true}),{error:'authority'});
  interrupted=true;
  B.library.disconnect();
 }),{code:'disconnected'});
 assert.equal(interrupted,true);
 assert.deepEqual(await B.library.list(),before);
 await assert.rejects(B.library.restore(extra.id),{code:'unknown'});
 passed('revokedReply');

 // A second revocation can land even later, while the journal is waiting to
 // start its transaction. A rejected promise alone does not prove rollback.
 const queued=await f.mount('B',B.store,scope),add=B.store.add;
 let attempts=0;
 B.store.add=async function(...args){
  assert.equal(args[0].meta.id,extra.id);
  attempts++;
  assert.equal(await f.post('B',{...queued.grant,op:'revoke'}),true);
  queued.library.disconnect();
  return add.apply(this,args);
 };
 try{await assert.rejects(queued.run(),{code:'disconnected'})}
 finally{B.store.add=add}
 assert.equal(attempts,1);
 assert.equal((await queued.library.history(extra.id)).length,0);
 assert.deepEqual(await queued.library.list(),before);
 passed('revokedQueue');

 // Reopen with a blank journal. Only the encrypted replica and a fresh
 // matching grant are available. Retain both histories after migration.
 const next=await f.mount('B',memory(),scope);
 assert.notEqual(next.grant.lease,queued.grant.lease);
 assert.deepEqual(await next.library.list(),[]);
 const initial=await next.run();
 assert.deepEqual(initial.issues,[]);assert.equal(initial.waiting,0);
 assert.equal(initial.received,f.files('B').filter(n=>n.endsWith('.lar')).length);
 const copy=await next.library.restore(draftID),reopened=await next.library.restore(presetID);
 assert.equal(copy.rev,winner);assert.equal(reopened.rev,patternWinner);
 assert.deepEqual(copy.value,mine.value);assert.deepEqual(copy.groups,latest.groups);
 assert.deepEqual(copy.include,latest.include);assert.equal(copy.omitted,2);
 assert.deepEqual(copy.value.blocks.map(b=>b.pics.length),[1,1,0,0]);
 assert.deepEqual(reopened.value,pattern.value);
 assert.deepEqual((await next.library.restore(extra.id)).value,duplicate);
 assert.deepEqual((await next.library.restore(draftID,older.rev)).value,source.value);
 assert.deepEqual((await next.library.restore(presetID,oldPreset.rev)).value,template.value);
 assert.equal((await next.run()).received,0);
 passed('migrate');

 // B explicitly provides the omitted originals. No inference from a caption
 // or another draft's history is made by the sync code.
 const originals=draft();
 copy.value.blocks[2].pics=originals.blocks[1].pics;
 copy.value.blocks[3].pics=originals.blocks[0].pics;
 const edit={...copy,acceptPartial:true,completeSource:true};
 await assert.rejects(next.library.save(edit),{code:'consent'});
 const include=(await next.library.attachments(copy.value)).map(p=>p.id);
 const fixed=await next.library.save({...edit,include});
 assert.equal(fixed.omitted,0);assert.equal(fixed.include.length,4);
 assert.deepEqual(fixed.groups.map(g=>g.id),copy.groups.map(g=>g.id));
 assert.equal((await next.run()).written,1);f.relay('B','A');
 assert.equal((await A.run()).received,1);
 const updated=await A.library.restore(draftID);
 assert.deepEqual(updated.value,copy.value);assert.equal(updated.omitted,0);
 assert.deepEqual(updated.groups,fixed.groups);
 assert.equal((await A.library.restore(draftID,winner)).omitted,2);
 assert.deepEqual((await A.library.restore(presetID)).value,pattern.value);
 passed('complete');
}
module.exports={recover};
