'use strict';
// The native endpoint can notice a changed account before WebKit delivers a
// separate change event. Either order must retire old work exactly once.
const test=require('node:test'),assert=require('node:assert/strict');
const {harness,later,A,B}=require('./session-harness.cjs');
const notices=(h,state)=>h.seen.filter(r=>r.state===state).length;
test('数据通道先报账户失效，即使没收到页面事件也提示一次且保留离线稿',async()=>{
 const h=harness(),s=h.make();
 const local=s.select(A),receipt=await h.save(local);
 await s.connect('existing');
 const guard=s.guard();
 h.intercept(m=>m.op==='list',()=>{h.invalidate();return {error:'account'}});
 await s.refresh();
 assert.equal(guard(),false);
 assert.equal(h.tasks.size,0);
 assert.deepEqual(h.seen,[{state:'account'}]);
 const edit=await local.restore(receipt.id);
 edit.value.body='账号失效后仅在本机继续编辑';
 const second=await local.save(edit);
 assert.equal(h.tasks.size,0);
 assert.equal((await local.list())[0].pending,2);
 h.account();assert.equal(notices(h,'account'),1);
 await s.connect('existing');await s.refresh();
 assert.equal((await local.restore(receipt.id)).rev,second.rev);
 assert.equal(h.servers.get(A).index.size,2);
 h.account();assert.equal(notices(h,'account'),2);
 await s.close();
});
test('先收到账号变化再收到旧目录答复，双重换库后旧答复不能断开新会话',async()=>{
 const h=harness(),s=h.make();
 const original=s.select(A);await h.save(original);
 await s.connect('existing');
 const wait=h.hold(m=>m.op==='list');
 const run=s.refresh();await wait.entered;
 h.account();await run;
 assert.equal(notices(h,'account'),1);
 s.select(B);await s.connect('existing');await s.disconnect();
 s.select(A);await s.connect('existing');
 const newest=h.lease();wait.finish();await later();
 assert.equal(h.lease(),newest);assert.equal(notices(h,'account'),1);
 await s.refresh();assert.equal(h.servers.get(B).index.size,0);
 assert.equal(h.servers.get(A).index.size,1);await s.close();
});
test('账户变化先由状态查询发现，无页面事件也要停止后续同步',async()=>{
 const h=harness(),s=h.make();
 s.select(A);await s.connect('existing');
 h.intercept(m=>m.op==='status',()=>{h.invalidate();return {error:'account'}});
 await assert.rejects(s.status(),{code:'account'});
 assert.deepEqual(h.seen,[{state:'account'}]);
 h.events.dispatchEvent(new Event('online'));assert.equal(h.tasks.size,0);
 await s.close();
});
test('用户主动再次授权期间另一次换账号，第二次也要提醒',async()=>{
 const h=harness(),s=h.make();
 s.select(A);await s.connect('existing');
 h.intercept(m=>m.op==='list',()=>{h.invalidate();return {error:'account'}});
 await s.refresh();assert.equal(notices(h,'account'),1);
 const request=h.hold(m=>m.op==='connect');
 const connecting=s.connect('existing');await request.entered;
 h.account();await assert.rejects(connecting,{code:'disconnected'});
 request.finish();await later();
 assert.equal(notices(h,'account'),2);
 assert.equal(h.lease(),undefined);
 await s.close();
});
