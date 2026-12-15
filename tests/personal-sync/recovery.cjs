'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {draft,templates,scope,memory,Objects,filing,photoSource}=require('./fixtures.cjs');
const sync=require('../../src/personal-sync.js');
const local=(store=memory())=>sync.open({scope,store,filing,photoSource,templates});
function plain(body='离线原稿'){
 return {type:'draft',value:{...draft(),body,blocks:[]},title:'合成工作联系函'};
}
const offline=()=>{throw Object.assign(Error('synthetic offline'),{code:'offline'})};

test('延迟、损坏和消失的对象不覆盖本机，空增量也能补下载',async()=>{
 const cloud=new Objects(),a=local(),b=local(),value=draft();
 const include=(await a.attachments(value)).map(v=>v.id);
 const saved=await a.save({...plain(),value,include});
 await a.sync(cloud);
 const original=await a.restore(saved.id);
 original.value.body='后续编辑';await a.save(original);await a.sync(cloud);
 const [parent,child]=[...cloud.index.keys()],key=include[2];
 cloud.hidden.add(parent);
 assert.equal((await b.sync(cloud)).waiting,1);
 assert.equal((await b.list()).length,0);
 cloud.hidden.delete(parent);cloud.hidden.add(key);
 assert.equal((await b.sync(cloud)).waiting,2);
 assert.equal((await b.list()).length,0);
 cloud.hidden.clear();
 const old=cloud.data.get(key),bad=new Uint8Array(await old.arrayBuffer());bad[0]^=1;
 cloud.data.set(key,new Blob([bad]));
 const listing=cloud.list;
 cloud.list=async()=>({cursor:'1',reset:false,added:[],removed:[]});
 assert.deepEqual((await b.sync(cloud)).issues,['checksum']);
 assert.equal((await b.list()).length,0);
 cloud.data.set(key,old);
 assert.equal((await b.sync(cloud)).received,2);
 assert.deepEqual((await b.restore(saved.id)).value,original.value);
 cloud.list=listing;
 cloud.hidden.add(child);cloud.hidden.add(parent);
 assert.equal((await b.sync(cloud)).missing,2);
 assert.equal((await b.history(saved.id)).length,2);
 assert.deepEqual((await b.restore(saved.id)).value,original.value);
 cloud.hidden.clear();
 assert.equal((await b.sync(cloud)).missing,0);
});

test('断网、重启、只写入正文、写完丢回执均可重连，回执只对应发出版本',async()=>{
 const cloud=new Objects(),store=memory(),a=local(store),b=local(),r=await a.save(plain());
 await assert.rejects(a.sync({scope,list:offline}),{code:'offline'});
 const reopened=local(store),before=await reopened.restore(r.id);
 const write=cloud.put.bind(cloud);
 cloud.put=async(h,file,index)=>index?offline():write(h,file,index);
 await assert.rejects(reopened.sync(cloud),{code:'offline'});
 assert.equal(cloud.index.size,0);assert.equal(cloud.data.size,1);
 assert.equal((await b.sync(cloud)).received,0);
 cloud.put=async(...args)=>{
  const token=await write(...args);
  if(args[2]){
   before.value.body='发送期间继续写';
   await reopened.save(before);offline();
  }
  return token;
 };
 await assert.rejects(reopened.sync(cloud),{code:'offline'});
 assert.equal((await reopened.list())[0].pending,2);
 cloud.put=write;
 const result=await reopened.sync(cloud);
 assert.equal(result.written,1);assert.equal(result.pending,0);
 assert.equal(cloud.transfers,4);
 assert.equal((await b.sync(cloud)).received,2);
 assert.equal((await b.restore(r.id)).value.body,'发送期间继续写');
 assert.equal((await b.restore(r.id,r.rev)).value.body,'离线原稿');
});
