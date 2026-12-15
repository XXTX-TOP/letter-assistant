'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {draft,memory,Objects,scope,filing,templates,photoSource,sha}=require('./fixtures.cjs');
const sync=require('../../src/personal-sync.js');
async function setup(keep=4){
 const cloud=new Objects(),db=memory(),read=db.get.bind(db),loss=new Set(),downloads=[],saved=[];
 const open=(store,recovery)=>sync.open({scope,store,filing,templates,photoSource,recovery});
 const sender=open(memory()),requests=new Set(),view=open(db,requests),network=open(db,requests);
 const value=draft(),all=(await sender.attachments(value)).map(a=>a.id);
 const receipt=await sender.save({type:'draft',value,title:'虚构本机补图',include:all.slice(0,keep),allowPartial:true});
 await sender.sync(cloud);await network.sync(cloud);
 const [row]=await db.history(scope,receipt.id);
 db.get=(s,key)=>s===scope&&loss.has(key)?undefined:read(s,key);
 db.restoreObjects=async(record,files,signal)=>{
  signal.throwIfAborted();
  assert.equal(record.rev,receipt.rev);
  for(const [hash,b] of files){
   assert.ok(loss.has(hash));assert.equal(sha(Buffer.from(await b.arrayBuffer())),hash);
   assert.equal(await filing.digest(await read(scope,hash)),hash);
  }
  signal.throwIfAborted();
  for(const key of files.keys()){saved.push(key);loss.delete(key)}
  return files.size;
 };
 const fetch=cloud.read.bind(cloud);
 cloud.read=async(token,index)=>{
  if(!index)downloads.push(token);
  return fetch(token,index);
 };
 cloud.put=()=>assert.fail('补回本机内容不应发送任何版本');
 return {db,cloud,view,network,receipt,all,loss,downloads,saved,row,requests};
}
test('已收四图的本机副本缺一张，重开缺图后仅补这一张，空增量也能恢复',async()=>{
 const f=await setup(),key=f.all[1],id=f.receipt.id;
 const previous=await f.view.history(id);
 f.loss.add(key);
 await assert.rejects(f.view.restore(id));
 f.cloud.hidden.add(key);
 assert.equal((await f.network.sync(f.cloud)).waiting,1);assert.deepEqual(f.saved,[]);
 f.cloud.hidden.clear();
 const list=f.cloud.list.bind(f.cloud);
 f.cloud.list=async(_,force)=>force?list():{cursor:'1',reset:false,added:[],removed:[]};
 const r=await f.network.sync(f.cloud);
 assert.deepEqual([r.restoredObjects,r.received,r.written,r.pending,r.issues],[1,0,0,0,[]]);
 assert.deepEqual(f.saved,[key]);assert.deepEqual(f.downloads,[key,key]);
 assert.deepEqual((await f.view.restore(id)).groups,f.receipt.groups);
 assert.deepEqual(await f.view.history(id),previous);
 await f.network.sync(f.cloud,{force:true});assert.equal(f.downloads.length,2);
 assert.equal(f.requests.size,0);
});
test('本机正文和已选图都不在时整组校验后再补，未选中的第 4 张绝不索取',async()=>{
 const f=await setup(3),key=f.all[1],body=f.row.meta.body.hash;
 f.loss.add(body);f.loss.add(key);
 await assert.rejects(f.view.restore(f.receipt.id),{code:'incomplete'});
 f.cloud.hidden.add(key);
 assert.equal((await f.network.sync(f.cloud)).waiting,1);assert.deepEqual(f.saved,[]);
 f.cloud.hidden.clear();
 const original=f.cloud.data.get(key);
 f.cloud.data.set(key,new Blob([new Uint8Array(original.size)]));
 assert.deepEqual((await f.network.sync(f.cloud)).issues,['checksum']);assert.deepEqual(f.saved,[]);
 f.cloud.data.set(key,original);
 const done=await f.network.sync(f.cloud);
 assert.equal(done.restoredObjects,2);assert.deepEqual(f.saved,[body,key]);
 assert.ok(f.downloads.every(x=>[body,key].includes(x)));
 const copy=await f.view.restore(f.receipt.id);
 assert.equal(copy.omitted,1);assert.deepEqual(copy.groups,f.receipt.groups);
});
test('原清单仍在等待时不取图，补图途中撤权不落库，授权恢复后才补',async()=>{
 const f=await setup(),key=f.all[2],token=f.row.token;
 f.loss.add(key);await assert.rejects(f.view.restore(f.receipt.id),{code:'incomplete'});
 f.cloud.hidden.add(token);
 const miss=await f.network.sync(f.cloud);
 assert.equal(miss.missing,1);assert.deepEqual(f.downloads,[]);
 f.cloud.hidden.clear();
 const remote=f.cloud.read;
 f.cloud.read=async(t,index)=>{
  const blob=await remote(t,index);
  if(!index)f.network.disconnect();
  return blob;
 };
 await assert.rejects(f.network.sync(f.cloud),{code:'disconnected'});assert.deepEqual(f.saved,[]);
 f.cloud.read=remote;
 assert.equal((await f.network.sync(f.cloud)).restoredObjects,1);
 assert.deepEqual((await f.view.restore(f.receipt.id)).groups,f.receipt.groups);
});
test('本机有内容但摘要不符时保留原状，不自动替换',async()=>{
 const f=await setup(),read=f.db.get;
 f.db.get=async(s,key)=>key===f.all[1]?new Blob(['无效的本机文件']):read(s,key);
 await assert.rejects(f.view.restore(f.receipt.id),{code:'checksum'});
 await f.network.sync(f.cloud,{force:true});
 assert.deepEqual(f.downloads,[]);assert.deepEqual(f.saved,[]);
});
