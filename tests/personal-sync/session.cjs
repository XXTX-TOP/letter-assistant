'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {getEventListeners}=require('node:events');
const {harness,defer,later,A,B,C}=require('./session-harness.cjs');
const op=name=>m=>m.op===name;

test('没有原生桥时不请求连接，仍能在指定的原库继续编辑',async()=>{
 const f=harness(),s=f.make({host:new EventTarget()});
 const a=s.select(A),item=await f.save(a);
 assert.deepEqual(await s.status(),{available:false,connected:false});
 await assert.rejects(s.connect('resume'),{code:'unavailable'});
 assert.equal((await a.restore(item.id)).value.body,'合成稿件');
 assert.equal((await a.list())[0].pending,1);
 await s.close();assert.equal(f.sent.length,0);
});

test('只查询状态不会连接。取消、错库、错误格式和无效参数都不会启用传输',async()=>{
 const f=harness(),s=f.make(),local=s.select(A);
 assert.equal(f.sent.length,0);
 assert.deepEqual(await s.status(),{available:true,connected:false,savedFolder:false});
 await assert.rejects(s.connect('create'),{code:'scope'});
 await assert.rejects(s.connect({mode:'existing',path:'/synthetic'}),{code:'scope'});
 f.intercept(op('connect'),()=>({cancelled:true}));
 assert.deepEqual(await s.connect('existing'),{cancelled:true});
 f.intercept(op('connect'),()=>({space:'personal/v1',scope:B,authorized:true,lease:'synthetic-foreign-111'}));
 await assert.rejects(s.connect('resume'),{code:'scope'});
 assert.deepEqual(f.sent.at(-1),{space:'personal/v1',op:'disconnect',scope:B,lease:'synthetic-foreign-111'});
 f.intercept(op('connect'),()=>({space:'archive/v1',authorized:true,scope:A,lease:'wrong'}));
 await assert.rejects(s.connect('existing'),{code:'unavailable'});
 assert.equal(s.local(),local);assert.equal(f.tasks.size,0);
 assert.equal(f.sent.filter(op('list')).length,0);
 assert.ok(!JSON.stringify(f.seen).includes('synthetic-foreign'));
 await s.close();
});

for(const final of [C,A])test('迟到清单回执遇到二次换库 A → B → '+(final===C?'C':'A')+'，旧连接不能标记新版本',async()=>{
 const f=harness(),s=f.make(),local=s.select(A),item=await f.save(local,'早期稿件');
 const response=await s.connect('existing');
 assert.deepEqual(response,{connected:true,scope:A});
 const old=f.lease();
 const held=f.hold(m=>m.op==='commit'&&f.transfers.get(m.id)?.index);
 const originalRun=s.refresh();await held.entered;
 assert.equal(f.servers.get(A).index.size,1);
 const revoked=s.disconnect('authority');
 assert.equal(f.tasks.size,0);
 const laterEdit=await local.restore(item.id);
 laterEdit.value.body='撤权期间更新的本机稿';
 const newest=await local.save(laterEdit);
 assert.ok(await revoked);
 const b=s.select(B),other=await f.save(b,'B 库稿件');
 await s.connect('existing');await s.refresh();
 assert.equal((await b.restore(other.id)).value.body,'B 库稿件');
 await assert.rejects(local.restore(item.id),{code:'stale'});
 await assert.rejects(b.save(laterEdit),{code:'scope'});
 await s.disconnect();
 const target=s.select(final);await s.connect('existing');
 const active=f.lease();
 assert.notEqual(active,old);
 const before=f.seen.length;
 held.finish();await originalRun;await later();
 assert.equal(f.lease(),active);assert.equal(f.seen.length,before);
 const unconfirmed=await f.store.history(A,item.id);
 assert.equal(unconfirmed.filter(r=>!r.token).length,2,'旧回执被错误记入日志');
 if(final===C){
  assert.deepEqual(await target.list(),[]);await s.refresh();assert.equal(f.servers.get(C).index.size,0);
  await s.disconnect();s.select(A);await s.connect('resume');
 }
 const oldLibrary=s.local();
 assert.equal((await oldLibrary.restore(item.id)).rev,newest.rev);
 await s.refresh();
 const result=f.seen.at(-1);
 assert.deepEqual([result.written,result.pending,result.conflicts],[1,0,0]);
 assert.equal(f.servers.get(A).index.size,2);
 assert.equal(f.servers.get(B).index.size,1);
 assert.equal(f.servers.get(C).index.size,0);
 assert.equal((await oldLibrary.restore(item.id,item.rev)).value.body,'早期稿件');
 assert.equal((await oldLibrary.restore(item.id)).value.body,'撤权期间更新的本机稿');
 assert.equal((await oldLibrary.list())[0].pending,0);
 assert.ok(!JSON.stringify(f.seen).includes('lease-'));
 await s.close();assert.equal(f.tasks.size,0);assert.equal(f.transfers.size,0);
});

test('账户事件在等待授权时到达，迟到的旧授权只能释放自己，不能复活或影响新库',async()=>{
 const f=harness(),s=f.make(),waiting=f.hold(op('connect'));
 s.select(A);const connecting=s.connect('existing');await waiting.entered;
 f.account();await assert.rejects(connecting,{code:'disconnected'});
 assert.equal(f.seen.at(-1).state,'account');assert.equal(f.tasks.size,0);
 s.select(B);await s.connect('existing');
 const newer=f.lease();
 waiting.finish();await later();
 assert.equal(f.lease(),newer);assert.equal(s.local().scope,B);
 assert.equal(f.sent.at(-1).op,'disconnect');assert.equal(f.sent.at(-1).scope,A);
 assert.equal(f.sent.at(-1).lease,f.grants[0].lease);
 await s.close();
});

test('忘记授权时用户取消保留原连接，确认后不删本机稿，不自动恢复授权',async()=>{
 const f=harness(),s=f.make();
 await s.connect('create');const original=f.lease(),local=s.local(),item=await f.save(local);
 f.intercept(op('forget'),()=>({cancelled:true}));
 assert.deepEqual(await s.forget(),{cancelled:true});
 assert.equal(f.lease(),original);
 await s.refresh();assert.equal(f.servers.get(A).index.size,1);
 assert.deepEqual(await s.forget(),{connected:false,savedFolder:false});
 assert.equal(f.tasks.size,0);
 f.events.dispatchEvent(new Event('online'));s.changed();s.wake();
 assert.equal(f.tasks.size,0);
 assert.equal((await local.restore(item.id)).rev,item.rev);
 assert.equal(f.sent.filter(op('connect')).length,1);
 assert.deepEqual(await s.status(),{available:true,connected:false,savedFolder:false});
 await s.close();
});

test('主页面关闭立即撤销、移除监听，迟到的查询与重新联网不会启动任务',async()=>{
 const f=harness(),s=f.make(),h=s.select(A);
 await s.connect('resume');
 const waiting=f.hold(op('status'));
 const status=s.status();await waiting.entered;
 f.events.dispatchEvent(new Event('pagehide'));
 await assert.rejects(status,{code:'disconnected'});
 const closed=s.close();
 assert.equal(s.close(),closed);await closed;assert.equal(f.lease(),undefined);
 waiting.finish();await later();
 assert.equal(s.local(),null);await assert.rejects(h.list(),{code:'stale'});
 for(const type of ['online','personalVaultAccountChanged','pagehide']){
  assert.equal(getEventListeners(f.events,type).length,0);
  f.events.dispatchEvent(new Event(type));
 }
 assert.equal(f.sent.filter(op('disconnect')).length,1);assert.equal(f.tasks.size,0);
 await assert.rejects(s.connect('resume'),{code:'disconnected'});
});

test('权限失效在已完整读取、尚未落库时发生，下一次授权才允许接收',async()=>{
 const f=harness(),sender=f.make(),from=sender.select(A);
 const source=await f.save(from,'将迟到的内容');await sender.connect('existing');await sender.refresh();await sender.close();
 const {memory}=require('./fixtures.cjs'),other=memory(),wait=defer(),allow=defer();
 const store={...other,async add(row,files,verify,signal){
  if(row.token){wait.resolve(signal);await allow.promise}
  return other.add(row,files,verify,signal);
 }};
 const receiver=f.make({store}),to=receiver.select(A);
 await receiver.connect('existing');
 const pass=receiver.refresh(),signal=await wait.promise;
 f.account();assert.equal(signal.aborted,true);
 const local=await f.save(to,'本机未归档内容');
 allow.resolve();await pass;
 await assert.rejects(to.restore(source.id),{code:'unknown'});
 assert.equal((await to.restore(local.id)).value.body,'本机未归档内容');
 await receiver.connect('resume');await receiver.refresh();
 assert.equal((await to.restore(source.id)).rev,source.rev);
 assert.equal((await to.list()).length,2);
 await receiver.close();
});

test('换库后迟到的本机读取不交给新编辑器，A → B → A 也要重新取值',async()=>{
 const f=harness(),s=f.make(),a=s.select(A),doc=await f.save(a);
 const old=f.store.get,wait=defer(),resume=defer();
 f.store.get=async(...args)=>{wait.resolve();await resume.promise;return old(...args)};
 const read=a.restore(doc.id);await wait.promise;
 s.select(B);s.select(A);resume.resolve();
 await assert.rejects(read,{code:'stale'});
 assert.equal((await s.local().restore(doc.id)).rev,doc.rev);
 await s.close();
});

test('错误内容不泄露给编辑界面，连接只发送已声明的字段',async()=>{
 const f=harness(),s=f.make();
 f.intercept(op('connect'),()=>{throw Error('synthetic secret /local/path')});
 await assert.rejects(s.connect('existing'),e=>e.code==='unavailable'&&!e.message.includes('secret'));
 assert.deepEqual(f.sent,[{op:'connect',space:'personal/v1',mode:'existing'}]);
 const library=s.select(A);
 const item=await f.save(library);
 await s.connect('resume');
 assert.throws(()=>s.select(B),{code:'busy'});
 // StorePersonalFolders.handle invalidates the grant before returning
 // authority. The JS adapter has no ability to revoke native access itself.
 f.intercept(op('list'),()=>{f.invalidate();return {error:'authority',lease:'forbidden'}});
 await s.refresh();await later();
 assert.deepEqual(f.seen.at(-1),{state:'authority'});
 assert.equal(f.tasks.size,0);assert.equal(f.lease(),undefined);
 assert.equal((await library.restore(item.id)).rev,item.rev);
 await s.close();
});

test('授权面板尚未返回时拒绝并发状态查询，防止旧的未连接状态误退新连接',async()=>{
 const f=harness(),s=f.make(),hold=f.hold(op('connect'),{after:false});
 const connecting=s.connect('create');await hold.entered;
 try{
  await assert.rejects(s.status(),{code:'busy'});
  await assert.rejects(s.connect('create'),{code:'busy'});
 }finally{hold.finish();await connecting}
 assert.equal(f.sent.filter(op('status')).length,0);
 assert.equal((await s.status()).connected,true);
 await s.close();
});
test('状态查询明确告诉目录权限失效时，待执行同步必须立即停止',async()=>{
 const f=harness(),s=f.make();await s.connect('existing');
 f.intercept(op('status'),()=>({error:'authority'}));
 await assert.rejects(s.status(),{code:'authority'});
 assert.equal(f.tasks.size,0);
 assert.equal(f.seen.at(-1).state,'authority');
 const calls=f.sent.length;
 s.wake();s.changed();await s.refresh();
 assert.equal(f.sent.length,calls);
 await s.close();
});
test('同一授权的并发状态查询只发一次，避免两个回调倒序撤权',async()=>{
 const f=harness(),s=f.make();await s.connect('existing');
 const entered=defer(),late=defer();
 f.intercept(op('status'),async()=>{entered.resolve();await late.promise;return {connected:true,savedFolder:true}});
 const first=s.status();await entered.promise;
 const second=s.status();
 assert.equal(f.sent.filter(op('status')).length,1);
 late.resolve();assert.deepEqual(await first,await second);
 assert.equal(f.sent.filter(op('status')).length,1);
 assert.equal((await s.status()).connected,true);
 await s.close();
});
test('忘记目录期间先换账户，再收到旧的取消确认，也不能恢复过期连接',async()=>{
 const f=harness(),s=f.make();await s.connect('create');
 const entered=defer(),late=defer();
 f.intercept(op('forget'),async()=>{entered.resolve();await late.promise;return {cancelled:true}});
 const forget=s.forget();await entered.promise;f.account();
 await assert.rejects(forget,{code:'disconnected'});late.resolve();await later();
 assert.equal(f.lease(),undefined);assert.equal(f.tasks.size,0);
 assert.equal(f.seen.at(-1).state,'account');
 await s.close();
});
test('断开目录未收到确认时仍在本地停止，不能将超时报告成原生释放成功',async()=>{
 const f=harness(),s=f.make({controlTimeout:15});
 await s.connect('create');
 const held=f.hold(op('disconnect'));
 const release=s.disconnect();await held.entered;
 assert.equal(f.tasks.size,0);assert.equal(await release,false);
 held.finish();await s.close();
});

test('异常宿主报告撤权却还持有连接时，不显示已连接，也不重试写入',async()=>{
 const f=harness(),s=f.make();await s.connect('create');
 f.intercept(op('list'),()=>({error:'authority'}));
 await s.refresh();await later();
 assert.ok(f.lease(),'本负例需要一个未释放的模拟授权');
 await assert.rejects(s.status(),{code:'unavailable'});
 s.changed();s.wake();await s.refresh();
 assert.equal(f.tasks.size,0);assert.equal(f.sent.filter(op('list')).length,1);
 assert.equal(f.sent.filter(op('write')).length,0);
 f.invalidate();await s.close();
});

test('断开时回执丢失，新选择必须等原连接释放确认，显式重试使用同一凭据',async()=>{
 const f=harness(),s=f.make({controlTimeout:18});
 await s.connect('create');
 const old=f.lease(),lost=f.hold(op('disconnect'),{after:false});
 const first=s.disconnect();await lost.entered;
 assert.equal(await first,false);
 assert.throws(()=>s.select(B),{code:'busy'});
 await assert.rejects(s.connect('resume'),{code:'busy'});
 s.changed();await s.refresh();assert.equal(f.tasks.size,0);
 assert.equal(await s.disconnect(),true);
 assert.deepEqual(f.sent.filter(op('disconnect')).map(m=>m.lease),[old,old]);
 s.select(B);await s.connect('existing');
 const current=f.lease();lost.finish();await later();
 assert.equal(f.lease(),current);
 assert.equal(s.local().scope,B);await s.close();
});
