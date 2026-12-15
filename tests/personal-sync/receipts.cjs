'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {draft,memory,Objects,scope,filing,templates,photoSource}=require('./fixtures.cjs');
const sync=require('../../src/personal-sync.js');
const library=store=>sync.open({scope,store,filing,templates,photoSource});
const simple=()=>({type:'draft',title:'虚构草稿',value:{...draft(),blocks:[]}});
const failure=code=>Object.assign(new Error('合成失败'),{code});

test('清单已确认，若本机记回执遇到空间不足，本轮不重发已核实的清单',async()=>{
 const db=memory(),a=library(db),cloud=new Objects();
 const doc=await a.save(simple());
 const mark=db.mark.bind(db);
 db.mark=async()=>{throw failure('offline')};
 await assert.rejects(a.sync(cloud),{code:'offline'});
 assert.equal(cloud.index.size,1);
 let calls=0;
 const put=cloud.put.bind(cloud);
 cloud.put=(...args)=>{calls++;return put(...args)};
 db.mark=async()=>{db.mark=mark;throw failure('quota')};
 const failed=await a.sync(cloud);
 assert.equal(calls,0,'回执失败后又发出了写入请求');
 assert.deepEqual([failed.issues,failed.written,failed.reconciled,failed.pending],[['quota'],0,0,1]);
 const ok=await a.sync(cloud);
 assert.deepEqual([ok.issues,ok.written,ok.reconciled,ok.pending],[[],0,1,0]);
 assert.equal(calls,0);
 const again=await a.sync(cloud,{force:true});
 assert.deepEqual([again.written,again.reconciled,again.pending],[0,0,0]);
 assert.equal((await a.restore(doc.id)).rev,doc.rev);
});

for(const delayed of ['same-pass','previous-pass']){
 test('旧版本回执重复返回，不能把新改稿也标为已写入 '+delayed,async()=>{
  const db=memory(),a=library(db),cloud=new Objects(),put=cloud.put.bind(cloud);
  const original=await a.save(simple());
  if(delayed==='previous-pass')await a.sync(cloud);
  const copy=await a.restore(original.id);
  copy.value.body='不同版本，独立回执';
  const second=await a.save(copy);
  cloud.put=async(...args)=>{
   const key=await put(...args);
   if(args[2]&&args[0]===second.rev)return {token:[...cloud.index.keys()][0],reused:true};
   return key;
  };
  const result=await a.sync(cloud);
  assert.deepEqual([result.issues,result.pending,result.reconciled],[['checksum'],1,0]);
  const pending=(await db.all(scope)).filter(x=>!x.token);
  assert.deepEqual(pending.map(x=>x.rev),[second.rev]);
  cloud.put=()=>assert.fail('目录已含清单，不得重复提交');
  const recovered=await a.sync(cloud,{force:true});
  assert.deepEqual([recovered.issues,recovered.pending,recovered.written,recovered.reconciled],[[],0,0,1]);
  assert.equal((await a.restore(original.id)).rev,second.rev);
  assert.equal(new Set((await db.all(scope)).map(x=>x.token)).size,2);
 });
}

test('损坏的回执不解除待发标记，重新枚举才能认领原来的记录',async()=>{
 const db=memory(),a=library(db),cloud=new Objects(),put=cloud.put.bind(cloud);
 await a.save(simple());
 cloud.put=async(...args)=>{
  const token=await put(...args);
  return args[2]?{token,reused:'false'}:token;
 };
 const bad=await a.sync(cloud);
 assert.deepEqual([bad.pending,bad.issues],[1,['checksum']]);
 const retry=await a.sync(cloud);
 assert.deepEqual([retry.pending,retry.written,retry.reconciled],[0,0,1]);
});
