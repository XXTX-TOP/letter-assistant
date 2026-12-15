'use strict';
// An old folder notification may still be queued when the observer is removed.
// Use the actual authorized adapter with a deterministic no-disk host.
const test=require('node:test'),assert=require('node:assert/strict');
const example=require('./wiring-example.js');
const {harness,A,B}=require('./session-harness.cjs');
function make(t){
 const h=harness();
 const link=example({host:h.events,model:h.model,notify:r=>h.seen.push(r)});
 const s=link.session;
 t.after(()=>link.onClose());
 const bind=link.bindFolder;
 async function enter(scope){
  s.select(scope);
  await s.connect('existing');await s.refresh();
  assert.equal(h.tasks.size,0);
  return bind();
 }
 return {h,link,s,enter,bind};
}
test('甲库旧变更回调不得在乙库排入一次同步',async t=>{
 const {h,s,enter}=make(t);
 const old=await enter(A);
 await s.disconnect();await enter(B);
 const before=h.sent.length;
 old.onFolderChange();
 assert.equal(h.tasks.size,0,'甲库变更唤醒了乙库');
 assert.equal(h.sent.length,before);
});
test('甲到乙再回甲，第一轮撤权通知不得断开第三轮连接',async t=>{
 const {h,s,enter}=make(t);
 const old=await enter(A);
 await s.disconnect();await enter(B);await s.disconnect();await enter(A);
 const lease=h.lease(),before=h.sent.length,notices=h.seen.length;
 await old.onAccessLost();
 assert.equal(h.lease(),lease,'第一轮迟到的撤权释放了当前连接');
 assert.equal(h.sent.length,before);assert.equal(h.seen.length,notices);
 assert.equal((await s.status()).connected,true);
});
test('未授权时捕获的目录通知不接管随后建立的连接',async t=>{
 const {h,bind,enter}=make(t);
 const old=bind();await enter(A);
 const before=h.sent.length;
 old.onFolderChange();
 await old.onAccessLost();
 assert.equal(h.sent.length,before,'无授权的旧通知向当前目录提交了命令');
 assert.equal(h.tasks.size,0);
});
test('已释放页面收到滞后的通知时，不重启任务、不抛异常',async t=>{
 const {h,link,enter}=make(t);
 const old=await enter(A);await link.onClose();
 const before=h.sent.length;
 old.onFolderChange();await old.onAccessLost();
 assert.equal(h.sent.length,before);assert.equal(h.tasks.size,0);
});
test('取消忘记目录后仍响应有效的目录通知，撤权只触发一次',async t=>{
 const {h,s,enter}=make(t);
 const active=await enter(A);
 h.intercept(m=>m.op==='forget',async()=>({cancelled:true}));
 assert.deepEqual(await s.forget(),{cancelled:true});
 active.onFolderChange();active.onFolderChange();
 assert.equal(h.tasks.size,1);
 const one=active.onAccessLost();
 await active.onAccessLost();assert.equal(await one,true);
 assert.equal(h.sent.filter(m=>m.op==='disconnect').length,1);
 assert.equal(h.tasks.size,0);assert.equal(h.seen.at(-1).state,'authority');
});
test('甲库旧授权事件不能中止尚未返回的乙库连接',async t=>{
 const {h,s,enter}=make(t);
 const old=await enter(A);
 await s.disconnect();s.select(B);
 const incoming=h.hold(m=>m.op==='connect');
 const ready=s.connect('existing');
 await incoming.entered;
 try{
  old.onFolderChange();
  assert.equal(await old.onAccessLost(),undefined);
 }finally{incoming.finish()}
 assert.deepEqual(await ready,{connected:true,scope:B});
 assert.equal((await s.status()).connected,true);
});
test('账号事件结束旧目录，重新明确授权后只接受新观察器',async t=>{
 const {h,enter}=make(t);
 const old=await enter(A);h.account();
 const fresh=await enter(A);
 const lease=h.lease(),before=h.sent.length;
 old.onFolderChange();
 assert.equal(await old.onAccessLost(),undefined);
 assert.equal(h.tasks.size,0);assert.equal(h.lease(),lease);assert.equal(h.sent.length,before);
 fresh.onFolderChange();
 assert.equal(h.tasks.size,1);
 assert.equal(await fresh.onAccessLost(),true);assert.equal(h.tasks.size,0);
});
