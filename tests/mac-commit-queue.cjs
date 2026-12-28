'use strict';
// node --test tests/mac-commit-queue.cjs
// Real editor controllers and local catalogues; virtual clocks and synthetic fields.
// No app, model, native input method, network or persisted documents.
const assert=require('node:assert/strict'),{test}=require('node:test');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {createRequire}=require('node:module');
const drain=()=>new Promise(resolve=>setImmediate(resolve));

// Reuse only the synthetic hosts, never their test cases.
function host(name,expression){
 const file=path.join(__dirname,name+'.cjs'),source=fs.readFileSync(file,'utf8');
 const end=source.indexOf("\ntest('");
 assert.ok(end>0,'fixture boundary changed: '+name);
 return vm.runInNewContext(source.slice(0,end)+'\n'+expression,
  {require:createRequire(file),__dirname,Event,AbortController,setImmediate,queueMicrotask,structuredClone},
  {filename:file});
}
const {scripts,session}=host('mac-comp-09','({scripts,session})');
// The portable editor starts without a native endpoint. Keep the real
// semantic privacy filter, and use the public provider registration slot.
scripts.unshift(new vm.Script('delete webkit.messageHandlers.letterSemantic'));
const native=host('mac-field-guard-m','fixture');

const base='关于项目事项，',final=base+'仍待商议',late='过期答案。',fresh='请协助核实。';
function editor(project=false,enabled=()=>true){
 const s=session(project),jobs=[];
 // Ignore cancellation on purpose: an AbortSignal alone is not proof that
 // the underlying provider has stopped. Settle only when the test says so.
 assert.equal(s.scope.letterCompletion.registerProvider({
  enabled,
  suggest(context,signal){
   return new Promise((resolve,reject)=>jobs.push({context,signal,resolve,reject}));
  }
 }),true);
 s.scope.queueMicrotask=queueMicrotask;
 const prefixes=()=>jobs.map(j=>j.context.prefix);
 const hint=()=>s.visible()?s.field.panel.children[0].textContent:'';
 async function advance(ms=0){
  // Run immediately eligible timers and promise reactions without waiting
  // for typing to stop. The clock advances only by the explicit argument.
  s.tick(ms);await drain();s.tick(0);await drain();
 }
 return {...s,jobs,prefixes,hint,advance};
}

test('an edit made while disabled is not replayed when a busy provider is enabled again',async()=>{
 let enabled=true;
 const s=editor(false,()=>enabled);
 s.edit(base);await s.advance();
 assert.deepEqual(s.prefixes(),[base]);
 enabled=false;
 s.edit(final);await s.advance();
 assert.equal(s.jobs[0].signal.aborted,true);
 enabled=true;
 s.jobs[0].resolve(late);await s.advance();
 assert.deepEqual(s.prefixes(),[base]);
 assert.equal(s.visible(),false);
 await s.advance(800); // Let the independent preview and autosave timers flush.
 assert.deepEqual(s.prefixes(),[base]);s.verify(final);
 s.edit(final+'中');await s.advance();
 assert.deepEqual(s.prefixes(),[base,final+'中']);
 s.jobs[1].resolve(null);await s.advance();
 assert.equal(s.writes.length,0);
});

test('each committed character updates the local strip with no idle interval',async()=>{
 const s=editor();
 for(const [value,end] of [['消','防'],['消防','系统'],['消防通','道']]){
  s.edit(value);s.send('selectionchange');await s.advance();
  assert.ok(s.hint().endsWith(end),value+' did not refresh');
  assert.equal(s.readBody(),value);
 }
 await s.advance(800);s.verify('消防通');
 assert.equal(s.jobs.length,0);assert.equal(s.writes.length,0);
});

test('with a free provider, each eligible committed character is queried without an idle pause',async()=>{
 const s=editor();
 const values=[base,base+'仍',base+'仍待'];
 for(const [i,value] of values.entries()){
  s.edit(value);s.send('selectionchange');await s.advance();
  assert.deepEqual(s.prefixes(),values.slice(0,i+1));
  assert.equal(s.visible(),false);
  s.jobs[i].resolve(fresh);await s.advance();
  assert.ok(s.hint().endsWith(fresh));assert.equal(s.readBody(),value);
 }
 await s.advance(800);
 assert.deepEqual(s.prefixes(),values);s.verify(values.at(-1));assert.equal(s.writes.length,0);
});

test('caret movement before the first callback cancels even if the caret returns',async()=>{
 const s=editor();
 s.edit(base);
 const started=s.jobs.length;
 s.select(1);s.send('selectionchange');
 s.select(base.length);s.send('selectionchange');
 await s.advance(800);
 assert.equal(s.jobs.length,started);
 for(const job of s.jobs){assert.equal(job.signal.aborted,true);job.resolve(late)}
 await s.advance();
 assert.equal(s.visible(),false);assert.equal(s.tab(),false);
 s.verify(base);assert.equal(s.writes.length,0);
});

test('the native subject and body refresh per commit and retain the original input',async()=>{
 const f=native();f.semantic.setReady(true);
 for(const field of [f.title,f.body]){
  f.open(field);
  const session=f.messages.at(-1).session;
  let seq=0;
  for(const [value,end] of [['关于消防','系统'],['关于消防通','道']]){
   const before=f.messages.length;
   f.edit(value);await f.advance(0);
   const visible=f.messages.slice(before).filter(x=>x.op==='suggest'&&x.suffix);
   assert.equal(visible.length,1,field.id+' '+value);
   const m=visible[0];
   assert.deepEqual([m.session,m.seq,m.start,m.suffix],[session,++seq,value.length,end]);
   assert.equal(field.value,value);
  }
 }
 await f.advance(800);assert.equal(f.requests.length,0);
});

test('native semantic fallback needs a commit, not an idle pause; late reply loses to local text',async()=>{
 const f=native(),value='对方正在梳理这部分';
 f.semantic.setReady(true);f.open();f.edit(value);await f.advance(0);
 assert.equal(f.pending.length,1);
 assert.equal(f.requests[0].prefix,value);
 f.edit('消防通');await f.advance(0);
 assert.equal(f.requests[1]?.action,'cancel');
 assert.equal(f.requests[1]?.id,f.requests[0].id);
 assert.equal(f.messages.at(-1).suffix,'道');
 const n=f.messages.length;
 f.pending[0](late);await f.advance(800);
 assert.equal(f.messages.length,n);assert.equal(f.body.value,'消防通');
 assert.equal(f.requests.length,2);
});

test('a native withdrawal cancels in-flight work and never sends the superseded context',async()=>{
 const f=native(),value='对方正在梳理这部分',withdrawn=value+'，该事项已作废。';
 f.semantic.setReady(true);f.open();f.edit(value);await f.advance(610);
 assert.equal(f.pending.length,1);
 f.edit(withdrawn);await f.advance(0);
 assert.deepEqual(Array.from(f.requests,m=>m.action),['suggest','cancel']);
 f.pending[0](late);await f.advance(800);
 assert.equal(f.payloads().length,1);assert.equal(f.offers().length,0);
 assert.equal(f.body.value,withdrawn);
 const next='现改为查验屋面防水层的细部';
 f.edit(withdrawn+'\n'+next);await f.advance(610);
 const req=f.requests.at(-1);
 assert.equal(f.payloads().length,2);
 assert.deepEqual({...req},{action:'suggest',id:req.id,kind:'工作联系函',prefix:next});
 f.pending[1](fresh);await f.advance(0);
 assert.equal(f.messages.at(-1).suffix,fresh);
 assert.equal(f.body.value,withdrawn+'\n'+next);
});

test('marked text cannot launch or show a result; the committed character launches once',async()=>{
 const s=editor(true);
 s.edit(base);await s.advance(610);assert.equal(s.jobs.length,1);
 s.edit(base+'仍');await s.advance();
 s.send('compositionstart');
 s.edit(base+'仍dai','','insertCompositionText',true);
 s.jobs[0].resolve(late);await s.advance(800);
 assert.equal(s.visible(),false);assert.deepEqual(s.prefixes(),[base]);
 s.verify(base+'仍');
 const committed=base+'仍待';
 s.place(committed);s.send('compositionend',{data:'待'});
 s.send('input',{inputType:'insertFromComposition',data:'待'});
 await s.advance();
 assert.deepEqual(s.prefixes(),[base,committed]);
 s.jobs[1].resolve(fresh);await s.advance(800);
 assert.ok(s.hint().endsWith(fresh));s.verify(committed);
 assert.equal(s.jobs.length,2);assert.equal(s.writes.length,0);
});

for(const failed of [false,true]){
 test('a slow '+(failed?'rejected':'resolved')+' request releases only the latest pending edit',async()=>{
  const s=editor(),right='\n右侧合成文字。';
  s.edit(base,right);await s.advance(610);assert.equal(s.jobs.length,1);
  let prefix=base;
  for(const char of final.slice(base.length)){
   prefix+=char;s.edit(prefix,right);await s.advance();
   assert.deepEqual(s.prefixes(),[base]);assert.equal(s.visible(),false);
  }
  // Also enforce the bound after any former idle timers would have fired.
  await s.advance(610);
  assert.equal(s.jobs[0].signal.aborted,true);assert.deepEqual(s.prefixes(),[base]);
  if(failed)s.jobs[0].reject(new Error('late provider failure'));
  else s.jobs[0].resolve(late);
  await s.advance();
  assert.deepEqual(s.prefixes(),[base,final]);
  assert.deepEqual({...s.jobs[1].context},{kind:'工作联系函',prefix:final});
  assert.equal(s.visible(),false);
  s.jobs[1].resolve(fresh);await s.advance(800);
  assert.ok(s.hint().endsWith(fresh));s.verify(final+right);
  assert.equal(s.send('keydown',{key:'Escape'}),true);
  assert.equal(s.tab(),false);assert.equal(s.writes.length,0);
  assert.equal(s.jobs.length,2);
 });
}

test('local word overtakes both slow and queued requests; Tab and undo stay single edits',async()=>{
 const s=editor();
 s.edit(base);await s.advance(610);assert.equal(s.jobs.length,1);
 s.edit(base+'仍');await s.advance();
 s.edit('消防通');await s.advance();
 assert.ok(s.hint().endsWith('道'));
 s.jobs[0].resolve(late);await s.advance(800);
 assert.ok(s.hint().endsWith('道'));s.verify('消防通');
 assert.equal(s.tab(),true);await s.advance(400);s.verify('消防通道');
 s.undo();await s.advance(800);s.verify('消防通');
 assert.deepEqual(Array.from(s.writes),['道']);
 assert.equal(s.visible(),false);assert.deepEqual(s.prefixes(),[base]);
});

for(const [event,invalidate] of [
 ['move the caret away and back',s=>{s.select(1);s.send('selectionchange');s.select(final.length);s.send('selectionchange')}],
 ['undo',s=>s.edit(base,'','historyUndo')],
 ['backspace',s=>s.edit(final.slice(0,-1),'','deleteContentBackward')],
 ['paste',s=>s.edit(base+'新文字','','insertFromPaste')],
 ['lose focus',s=>s.send('focusout')],
 ['switch drafts with identical text',s=>{s.scope.letterCompletion.clear();s.place(final)}],
 ['switch the project stamp',s=>s.scope.stamp++],
 ['hide the page',s=>s.scope.window.fire({type:'pagehide'})],
 ['withdraw the task',s=>s.edit(final+'，该事项已作废。')],
 ['enter a sensitive label',s=>s.edit('联系人：虚构甲。\n'+final)]
]){
 test('invalidate pending work: '+event,async()=>{
  const s=editor(true);
  s.edit(base);await s.advance(610);assert.equal(s.jobs.length,1);
  s.edit(final);await s.advance();
  invalidate(s);
  const value=s.field.value;
  s.jobs[0].resolve(late);await s.advance(800);
  assert.deepEqual(s.prefixes(),[base]);
  assert.equal(s.visible(),false);assert.equal(s.tab(),false);
  assert.equal(s.field.value,value);assert.equal(s.writes.length,0);
 });
}
