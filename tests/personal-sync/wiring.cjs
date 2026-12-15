'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const example=require('./wiring-example.js');
const {harness,defer,A,B}=require('./session-harness.cjs');
function scenario(){
 const f=harness(),{events:host}=f;
 const bridge={postMessage(m){assert.equal(this,bridge);return f.post(m)}};
 host.webkit={messageHandlers:{personalVault:bridge}};
 let stamp=0;
 const copies=[],editor={stamp:()=>stamp,canOpenCopy:async()=>true,openCopy:c=>{copies.push(c);stamp++}};
 const instance=example({host,editor,model:f.model,notify:r=>f.seen.push(r)});
 const library=instance.session.select(A);
 return {...instance,f,editor,library,copies,edit:()=>stamp++};
}
test('使用专用通道，打开副本前后均核对编辑状态，正文发生变化就保留当前窗口',async()=>{
 const w=scenario(),doc=await w.f.save(w.library);
 assert.equal(w.f.sent.length,0);
 await w.session.connect('existing');
 const a=w.openCopy(doc.id);
 w.edit();
 assert.deepEqual(await a,{opened:false,reason:'stale'});
 const wait=defer(),entered=defer();
 w.editor.canOpenCopy=async()=>{entered.resolve();return wait.promise};
 const b=w.openCopy(doc.id);await entered.promise;
 w.edit();wait.resolve(true);
 assert.deepEqual(await b,{opened:false,reason:'stale'});
 assert.equal(w.copies.length,0);
 w.editor.canOpenCopy=async()=>false;
 assert.deepEqual(await w.openCopy(doc.id),{opened:false,reason:'cancelled'});
 w.editor.canOpenCopy=async()=>true;
 assert.deepEqual(await w.openCopy(doc.id),{opened:true});
 assert.equal(w.copies[0].rev,doc.rev);
 await w.onClose();
});
test('换库再返回时旧确认无效，新请求优先，撤权后仍可从本机明确另开',async()=>{
 const w=scenario(),doc=await w.f.save(w.library);
 const agree=defer(),entered=defer();
 w.editor.canOpenCopy=async()=>{entered.resolve();return agree.promise};
 const request=w.openCopy(doc.id);await entered.promise;
 w.session.select(B);w.session.select(A);
 agree.resolve(true);assert.equal((await request).reason,'stale');
 await w.session.connect('existing');
 const watch=w.bindFolder();
 w.onWake();watch.onFolderChange();assert.equal(w.f.tasks.size,1);
 await watch.onAccessLost();assert.equal(w.f.tasks.size,0);
 const first=w.openCopy(doc.id),second=w.openCopy(doc.id);
 assert.equal((await first).reason,'stale');
 assert.ok((await second).opened);
 assert.equal(w.copies.length,1);await w.onClose();
});

for(const reason of ['authority','account','forget'])test('确认另开期间失去授权时，先前的确认作废，仍可主动打开本机稿 '+reason,async()=>{
 const w=scenario(),doc=await w.f.save(w.library);
 await w.session.connect('existing');
 const agree=defer(),entered=defer();
 w.editor.canOpenCopy=async()=>{entered.resolve();return agree.promise};
 const opening=w.openCopy(doc.id);await entered.promise;
 if(reason==='authority')await w.bindFolder().onAccessLost();
 else if(reason==='account')w.f.account();
 else await w.session.forget();
 agree.resolve(true);
 assert.equal((await opening).reason,'stale');
 assert.equal(w.copies.length,0);
 assert.equal((await w.openCopy(doc.id)).opened,true);
 assert.equal(w.copies.length,1);
 await w.onClose();
});
