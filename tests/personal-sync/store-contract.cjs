'use strict';
// JS adapter + native parser and folder manager, encrypted local directory.
// Both editors and the picker are fixtures. No AppKit window or cloud calls.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {withHost}=require('./store-host.cjs');
const {templates,draft,memory,filing,photoSource,sha}=require('./fixtures.cjs');
const example=require('./wiring-example.js'),factory=require('./store-adapter.cjs');
const from64=s=>new Uint8Array(Buffer.from(s.split(',').pop(),'base64'));
const space='personal/v1';
async function exercise({postMessage,folder,operations}){
 const seen=[],tickets=new Set(),tasks=new Set();
 const scheduler={schedule(fn){tasks.add(fn);return fn},unschedule(fn){tasks.delete(fn)}};
 const names=()=>fs.readdirSync(folder).sort();
 const published=()=>names().filter(s=>s.endsWith('.lar')).length;
 const reached=Promise.withResolvers(),resume=Promise.withResolvers();
 let corrupt=true,hold=true,initial=null,lastGrant=null;
 const channel={async postMessage(m){
  assert.equal(this,channel);
  assert.equal(m.space,space);
  const response=await postMessage(m);
  if(m.op==='connect'&&response?.authorized){
   lastGrant={scope:response.scope,lease:response.lease};
   initial??=lastGrant;
  }
  if(m.op==='write'&&m.index&&response?.id)tickets.add(response.id);
  if(m.op==='push'&&corrupt&&typeof response==='number'){
   corrupt=false;return response-1;
  }
  if(m.op==='commit'&&response===true&&tickets.has(m.id)&&hold){
   hold=false;reached.resolve();await resume.promise;
  }
  return response;
 }};
 function open(){
  const host=new EventTarget();host.webkit={messageHandlers:{personalVault:channel}};
  return example({host,model:{factory,store:memory(),filing,photoSource,templates,from64,scheduler},
   editor:{stamp:()=>0,canOpenCopy:()=>false,openCopy(){assert.fail('不允许写入界面')}},
   notify:r=>seen.push(r)}).session;
 }
 const a=open();
 assert.deepEqual(await a.status(),{available:true,connected:false,savedFolder:false});
 await assert.rejects(a.connect('resume'),{code:'authority'});
 const {scope}=await a.connect('create').catch(e=>{
  throw Error('临时目录建库未完成，请核对 macOS 文件协调能力，故障码 '+e.code);
 });
 const lib=a.local(),value=draft();
 value.body='先前合成内容';
 const include=(await lib.attachments(value)).map(f=>f.id);
 const first=await lib.save({type:'draft',title:'合成单项契约',value,include});
 await a.refresh();
 assert.deepEqual(seen.at(-1).issues,['checksum']);
 assert.equal(seen.at(-1).pending,1);
 assert.equal(operations.cancel,1);assert.equal(published(),0);
 const before=names();
 const run=a.refresh();
 await Promise.race([reached.promise,run.then(()=>{throw Error('没有截获真实目录提交回执')})]);
 assert.equal(published(),1);
 assert.equal(await a.disconnect(),true);
 assert.equal(tasks.size,0);
 const edit=await lib.restore(first.id);
 edit.value.body='中断后合成改稿';
 const newest=await lib.save(edit);
 await a.connect('existing');
 assert.notEqual(initial.lease,lastGrant.lease);
 resume.resolve();await run;
 assert.equal((await lib.list())[0].pending,2);
 const list={space,op:'list',...lastGrant,cursor:'',force:false};
 const invalid=[
  [{space,op:'status',path:'synthetic'},'disconnected'],
  [{space,op:'connect',mode:'create',scope},'scope'],
  [{space,op:'disconnect',scope},'disconnected'],
  [{space,op:'forget',...initial},'disconnected'],
  [{...list,space:'archive/v1'},'disconnected'],
  [{...list,...initial},'disconnected'],
  [{...list,scope:sha('synthetic wrong library')},'disconnected'],
  [{...list,scope:'short'},'scope'],
  [{...list,lease:'short'},'disconnected'],
  [{...list,op:'push',id:'synthetic',part:0,data:'x'.repeat(512*1024+1)},'disconnected']
 ];
 for(const [message,error] of invalid){
  const reply=await postMessage(message);
  assert.deepEqual(reply,{error},'反例未正确拒绝 '+message.op);
 }
 assert.equal((await a.status()).connected,true);
 await a.refresh();
 const reconciled=seen.at(-1);
 assert.deepEqual([reconciled.written,reconciled.reconciled,reconciled.pending,reconciled.issues],[1,1,0,[]]);
 assert.equal(published(),2);
 assert.equal((await lib.restore(first.id)).rev,newest.rev);
 await a.close();assert.equal(tasks.size,0);
 const b=open(),target=b.select(scope);
 await b.connect('existing');await b.refresh();
 assert.deepEqual([seen.at(-1).received,seen.at(-1).issues],[2,[]]);
 const restored=await target.restore(first.id);
 assert.equal(restored.value.body,'中断后合成改稿');
 assert.deepEqual(restored.groups,first.groups);
 assert.deepEqual(restored.value.blocks,value.blocks);
 assert.equal((await target.restore(first.id,first.rev)).value.body,'先前合成内容');
 const files=names();
 for(const file of files){
  const bytes=fs.readFileSync(path.join(folder,file));
  for(const text of ['合成单项契约','先前合成内容','中断后合成改稿','合成图注1',initial.lease,lastGrant.lease])
   assert.ok(!bytes.includes(text),'明文出现在测试目录');
  for(const block of value.blocks)assert.ok(!bytes.includes(Buffer.from(block.pics[0].url.split(',')[1],'base64')));
 }
 assert.deepEqual(await b.forget(),{connected:false,savedFolder:false});
 assert.deepEqual(names(),files);assert.equal((await target.restore(first.id)).rev,newest.rev);
 await b.close();
 assert.ok(!JSON.stringify(seen).includes('lease'));
 for(const op of ['status','connect','disconnect','forget','list','open','write','push','pull','commit','cancel'])
  assert.ok(operations[op]>0,'缺少实际调用 '+op);
 return {test:'LA-02 ↔ LA-05 原生消息与本机加密单目录',adapter:'d406d9d',bridge:'b8b3aff',
  attempts:Object.values(operations).reduce((a,b)=>a+b,0),operations:Object.keys(operations).length,
  refused:invalid.length,cancelledUncommitted:operations.cancel,publishedBeforeRetry:before.filter(n=>n.endsWith('.lar')).length,
  committed:published(),newAfterRevoke:reconciled.written,priorAcknowledged:reconciled.reconciled,restoredPhotos:restored.groups.length,
  sameContentAfterForget:true,realPanel:'未验证',realICloud:'未验证'};
}
const run=()=>withHost(exercise);
if(require.main===module)run().then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{
 console.error(e.stack);process.exitCode=1;
});
module.exports={run};
