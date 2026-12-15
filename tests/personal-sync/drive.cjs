'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {scope,filing,sha}=require('./fixtures.cjs');
const {controller,transport}=require('../../src/personal-drive.js');
const grant={space:'personal/v1',scope,lease:'synthetic-123456789',authorized:true};
const from64=url=>new Uint8Array(Buffer.from(url.slice(url.indexOf(',')+1),'base64'));
function bridge(post){return transport(grant,{post,filing,from64})}

test('授权过期、账号变化立即停传，断网有限重试，重新授权后可重连',async()=>{
 for(const terminal of ['authority','account']){
  let state='offline',cancelled=0,passes=0;
  const tasks=new Map(),seen=[];
  const session={scope,disconnect(){},async sync(remote){
   passes++;await remote.list('',false);
   return {pending:0,waiting:0,conflicts:0,issues:[]};
  }};
  const control=controller(session,out=>seen.push(out),{
   schedule(fn,ms){tasks.set(fn,ms);return fn},unschedule(fn){tasks.delete(fn)}
  });
  const remote=bridge(async request=>{
   assert.equal(request.scope,scope);assert.equal(request.lease,grant.lease);
   return state?{error:state}:{};
  });
  const cancel=remote.cancel;remote.cancel=()=>{cancelled++;cancel()};
  const next=async()=>{
   assert.equal(tasks.size,1);
   const fn=tasks.keys().next().value;tasks.delete(fn);fn();
   await new Promise(resolve=>setImmediate(resolve));
  };
  control.connect(remote);
  for(let i=0;i<7;i++)await next();
  assert.equal(passes,7);assert.equal(tasks.size,0);
  state=terminal;control.changed();control.changed();await next();
  assert.equal(tasks.size,0);assert.equal(seen.at(-1).state,terminal);
  assert.equal(cancelled,1);
  await assert.rejects(remote.list('',false),{code:'disconnected'});
  state='';control.connect(bridge(async()=>({})));await next();
  assert.equal(seen.at(-1).state,'local-write');
  control.close();control.changed();assert.equal(tasks.size,0);
 }
});

test('授权范围随每个分块传递，校验分块回执和取消残留任务',async()=>{
 const bytes=Buffer.from('四张合成附图'),key=sha(bytes),out=[],ops=[];
 let mismatch=false;
 const remote=bridge(async cmd=>{
  const {op,id,scope:s,lease,space}=cmd;
  assert.deepEqual([s,lease,space],[scope,grant.lease,grant.space]);
  ops.push(op);
  if(['write','open'].includes(op))return {id:'x',name:key+'.lad',size:bytes.length,chunk:5};
  assert.equal(id,'x');
  if(op==='push'){
   if(mismatch)return 1;
   out.push(Buffer.from(cmd.data,'base64'));return Buffer.concat(out).length;
  }
  if(op==='pull')return out[cmd.part].toString('base64');
  return true;
 });
 assert.equal(await remote.put(key,new Blob([bytes]),false),key);
 const restored=await remote.read(key,false,bytes.length);
 assert.deepEqual(Buffer.from(await restored.arrayBuffer()),bytes);
 mismatch=true;
 await assert.rejects(remote.put(key,new Blob([bytes]),false),{code:'checksum'});
 assert.equal(ops.at(-1),'cancel');
});

test('切换范围期间的迟到回复不能复活旧连接',async()=>{
 let finish;
 const remote=bridge(()=>new Promise(ok=>{finish=ok}));
 const reply=remote.list('',false);
 remote.cancel();finish({cursor:'outdated'});
 await assert.rejects(reply,{code:'disconnected'});
 assert.throws(()=>transport({...grant,authorized:false},{post(){}}),{code:'authority'});
});

test('原生层未回复时，撤销授权会唤醒旧请求，超时可重试',async()=>{
 const missing=()=>new Promise(()=>{});
 const remote=bridge(missing),first=remote.list('',false);
 remote.cancel();
 await assert.rejects(first,{code:'disconnected'});
 let slow=true;
 const next=transport(grant,{timeout:8,post:()=>slow?missing():Promise.resolve({cursor:'new'})});
 await assert.rejects(next.list('',true),{code:'offline'});
 slow=false;
 assert.equal((await next.list('',true)).cursor,'new');
});
