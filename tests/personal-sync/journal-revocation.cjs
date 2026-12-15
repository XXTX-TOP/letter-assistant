'use strict';
const assert=require('node:assert/strict');
const cases=[];
const test=(name,run)=>cases.push({name,run});
const {open}=require('../../src/personal-journal.js');
const {memory,Objects,templates,draft,scope,filing,photoSource}=require('./fixtures.cjs');
const library=store=>require('../../src/personal-sync.js').open({scope,store,filing,photoSource,templates});
const rev='1'.repeat(64),token='2'.repeat(64),row={rev,meta:{scope,id:'a'.repeat(32)},token};
const disconnected={code:'disconnected'};

// Drive the actual journal with a controllable transaction boundary. No app,
// browser process, IndexedDB installation or user database is required.
test('撤权发生在数据库打开期间，不开始写入',async()=>{
 const started=Promise.withResolvers(),resume=Promise.withResolvers(),control=new AbortController();
 let touched=false;
 const journal=open({async transaction(names,body){
  started.resolve();await resume.promise;
  body(()=>{touched=true});
 }});
 const task=journal.add(row,new Map(),undefined,control.signal);
 await started.promise;control.abort();resume.resolve();
 await assert.rejects(task,disconnected);assert.equal(touched,false);
});

test('排队中的附图、修订和回执事务随撤权一起取消',async()=>{
 for(const op of ['add','mark']){
  const started=Promise.withResolvers(),done=Promise.withResolvers(),control=new AbortController();
  let aborted=0;
  const transaction={abort(){aborted++;done.reject(new Error('transaction aborted'))}};
  const journal=open({transaction(names,body,mode){
   assert.equal(mode,'readwrite');
   assert.deepEqual(names,op==='add'?['versions','objects']:['versions']);
   body(()=>({transaction,get(){return {}}}),()=>started.resolve());
   return done.promise;
  }});
  const task=op==='add'?journal.add(row,new Map([[rev,new Blob(['合成图片'])]]),undefined,control.signal):
   journal.mark(scope,rev,token,control.signal);
  await started.promise;control.abort();
  await assert.rejects(task,disconnected);
  assert.equal(aborted,1);
 }
});

test('转换附件时权限失效，不得借兼容重试写入',async()=>{
 const control=new AbortController();
 let calls=0,writes=0;
 const journal=open({transaction(names,body){
  if(++calls===1)throw Object.assign(new Error('synthetic blob refusal'),{name:'DataCloneError'});
  body(()=>{writes++});
 }});
 const photo={async arrayBuffer(){control.abort();return new ArrayBuffer(4)}};
 await assert.rejects(journal.add(row,new Map([[rev,photo]]),undefined,control.signal),disconnected);
 assert.equal(writes,0);
});

test('已完成的事务解除监听，普通离线保存不受影响',async()=>{
 let aborted=0,added=0;
 const control=new AbortController();
 const table={transaction:{abort(){aborted++}},get(){},add(){added++}};
 const journal=open({transaction(names,body){
  body(()=>table,(_,callback)=>callback(undefined));
 }});
 await journal.add(row,new Map(),undefined,control.signal);
 control.abort();
 await journal.add({...row,token:''},new Map());
 assert.equal(aborted,0);assert.equal(added,2);
});

test('旧会话的迟到回执不能清掉待传项，重新连接按摘要确认原版本',async()=>{
 const store=memory(),a=library(store),remote=new Objects();
 const saved=await a.save({title:'合成回执',type:'draft',value:{...draft(),blocks:[]}});
 const mark=store.mark;
 store.mark=async function(...args){a.disconnect();return mark.apply(this,args)};
 await assert.rejects(a.sync(remote),disconnected);
 assert.equal((await a.list())[0].pending,1);
 assert.equal((await a.restore(saved.id)).rev,saved.rev);
 store.mark=mark;
 const result=await a.sync(remote);
 assert.equal(result.pending,0);assert.equal(result.written,0);
 assert.equal(remote.index.size,1);
});

if(require.main===module){
 const unit=require('node:test');
 for(const {name,run} of cases)unit(name,run);
}
module.exports=async function verifyJournal(){
 assert.equal(cases.length,5);
 for(const {run} of cases)await run();
};
