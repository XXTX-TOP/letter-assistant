// Exercise the real editor and export handlers with controlled replies. No UI,
// document files, model, native host or timers that depend on machine speed.
'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const noop=()=>{};
function deferred(){
 let resolve,reject;
 const promise=new Promise((ok,fail)=>{resolve=ok;reject=fail});
 return {promise,resolve,reject};
}
function editor({worker=true,fonts=true}={}){
 const events={},fields={},timers=new Map(),fallback=[],sent=[],messages=[],archived=[],sizes=[];
 const $=id=>fields[id]??={addEventListener:noop,replaceChildren:noop,focus:noop,
  hidden:true,reportValidity:()=>true,querySelector:()=>null};
 const blank={subject:'',body:'',date:'2026-01-01',org:'示例单位',branch:'',to:'测试部门',stem:'示'};
 const ids=Object.keys(blank);
 const getDraft=()=>Object.fromEntries(ids.map(k=>[k,$(k).value]));
 class Worker{
  postMessage({job,model}){
   sent.push({job,model,die:(retry=true)=>this.onmessage({target:this,data:{job,error:'read failed',retryPhotos:retry}}),
    finish:()=>this.onmessage({target:this,data:{job,file:model.subject}}),
    fail:()=>this.onerror({target:this,preventDefault:noop})});
  }
  terminate(){}
 }
 const ctx=vm.createContext({
  $,Blob,URL,DOMException,performance,ids,getDraft,revision:0,blocks:[],pending:0,storeTimer:null,
  window:{addEventListener:(k,f)=>(events[k]??=[]).push(f)},
  document:{body:{classList:{contains:()=>false}},querySelector:()=>({}),querySelectorAll:()=>[],addEventListener:noop},
  setTimeout:(f,delay)=>{timers.set(f,delay);return f},clearTimeout:f=>timers.delete(f),
  KEY:'synthetic',localStorage:{getItem:()=>JSON.stringify({...blank,subject:'甲函',body:'甲正文'})},
  photoDrafts:{active:()=>false,checkWriter:noop,watchText:noop,observe:noop,saveText:noop,large:()=>false},
  defaults:()=>blank,validateDraft:d=>d,confirm:()=>true,draftShelf:{before:()=>true},
  residentNotices:{centers:[]},workspace:{resetPaste:noop},formatUI:{load:noop},
  previewSync:{bind:noop,reset:noop,cancel:noop,request:noop},projectUI:{active:false,stamp:0},
  showPendingDraft:noop,resetMetrics:noop,render:noop,reviewLayout:()=>[],one:s=>s,
  model:getDraft,letterModel:d=>d,loadSong:noop,nativeSong:null,
  personalFonts:{activateBase:async()=>{},ready:()=>fonts,hasOriginalFang:()=>false},
  photoSources:new Map(),documentArtwork:noop,documentCheck:{inspect:()=>true,record:noop},
  wordOutput:{model:m=>m,record:(m,file)=>sizes.push(file)},notify:text=>messages.push(text),
  filing:{reset:noop,prepare:(d,m)=>({snapshot:d.subject,model:m.subject}),
   capture:(file,name,request,entry)=>{archived.push({file,name,...entry});return request}},
  saveInChunks:async()=>true,Worker:worker?Worker:undefined,
  writeLetter:()=>{const d=deferred();fallback.push(d);return d.promise}
 });
 ctx.window.webkit={messageHandlers:{fileStream:{}}};
 // Only the font inspector is substituted. Exercise the production
 // cancellation, serialization and worker/direct writer paths in both cases.
 vm.runInContext(`const fontProof={
  forgetFallback(){},mode:()=>'normal',suffix:()=>'.docx',cancel:()=>false,
  prepare:m=>personalFonts.ready(false,m),
  async write(m){
   const selected=wordOutput.model(m),file=await exportThread.write(selected);
   wordOutput.record(selected,file);return file;
  }
 }`,ctx);
 for(const file of ['export-client.js','editor.js']){
  vm.runInContext(readFileSync(join(__dirname,'..','src',file),'utf8'),ctx,{filename:file});
 }
 return {ctx,$,fallback,sent,messages,archived,sizes,start:()=>$('export').onclick(),
  fresh:()=>$('fresh').onclick(),cancel:()=>$('cancelWordBuild').onclick(),
  close:()=>events.pagehide.forEach(f=>f()),showCancel:()=>{
   for(const [f,delay] of timers)if(delay===260)f();
   assert.equal($('wordBuilding').hidden,false);
  }};
}

test('restored revision zero followed by New cannot archive the old file against a blank draft',async()=>{
 const h=editor(),a=h.start();await tick();
 h.fresh();assert.equal(h.$('subject').value,'');assert.equal(h.ctx.revision,0);
 h.sent[0].finish();await a;
 assert.deepEqual(h.archived,[]);
 h.$('subject').value='乙函';h.$('body').value='乙正文';h.ctx.changed('subject');
 const b=h.start();await tick();h.sent[1].finish();await b;
 assert.deepEqual(h.archived,[{name:'20260101-乙函.docx',snapshot:'乙函',model:'乙函',file:'乙函'}]);
});
test('replacing a letter during font loading prevents generation',async()=>{
 const fonts=deferred(),h=editor({fonts:fonts.promise}),a=h.start();await tick();
 h.fresh();fonts.resolve(true);await tick();assert.equal(h.sent.length,0);await a;
});
test('editing or switching away and back before a reply invalidates the result',async()=>{
 for(const change of [h=>{h.$('body').value='修改正文';h.ctx.changed('subject')},h=>h.ctx.projectUI.stamp+=2]){
  const h=editor(),a=h.start();await tick();change(h);h.sent[0].finish();await a;
  assert.deepEqual(h.archived,[]);
 }
});
test('cancel a worker and ignore a late reply during another export',async()=>{
 const h=editor(),a=h.start();await tick();h.showCancel();h.cancel();await a;
 const b=h.start();await tick();h.sent[0].finish();await tick();assert.deepEqual(h.archived,[]);
 h.sent[1].finish();await b;assert.equal(h.archived.length,1);
});
test('cancel while the fallback writer is running; neither late outcome can unlock a newer job',async()=>{
 for(const outcome of ['resolve','reject']){
  const h=editor(),a=h.start();await tick();h.showCancel();h.sent[0].fail();h.cancel();await tick();
  assert.match(h.messages.at(-1)||'',/取消导出/);await a;
  const b=h.start();await tick();h.fallback[0][outcome](outcome==='resolve'?'迟到':Error('late'));await tick();
  assert.deepEqual(h.sizes,[]);assert.deepEqual(h.archived,[]);
  await assert.rejects(vm.runInContext('exportThread.write({})',h.ctx),/另一份文稿/);
  h.sent[1].finish();await b;assert.equal(h.archived.length,1);
 }
});
test('a cancelled fallback drains before the next fallback and a cancelled waiter never writes',async()=>{
 for(const worker of [true,false])for(const result of ['resolve','reject']){
  const h=editor({worker});
  const request=async()=>{
   const pending=h.start();await tick();if(worker)h.sent.at(-1).fail();
   h.cancel();await pending;
  };
  await request();await request();
  const latest=h.start();await tick();if(worker)h.sent.at(-1).fail();
  assert.equal(h.fallback.length,1);
  h.fallback[0][result](result==='resolve'?'旧稿':Error('late'));await tick();
  assert.equal(h.fallback.length,2);
  assert.deepEqual(h.archived,[]);assert.deepEqual(h.sizes,[]);
  h.fallback[1].resolve('最新稿');await latest;
  assert.deepEqual(h.archived.map(r=>r.file),['最新稿']);
 }
});
test('fallback success saves once and a failed fallback leaves the editor usable',async()=>{
 const h=editor(),a=h.start();await tick();h.sent[0].fail();h.fallback[0].reject(Error('failed'));await a;
 assert.deepEqual(h.archived,[]);assert.equal(h.$('export').disabled,false);
 const b=h.start();await tick();h.sent[1].fail();h.fallback[1].resolve('甲函');await b;
 assert.equal(h.archived.length,1);assert.equal(h.archived[0].file,'甲函');
});
test('without Worker, Cancel and pagehide both retire the outstanding direct writer',async()=>{
 for(const stop of ['cancel','close']){
  const h=editor({worker:false}),a=h.start();await tick();h.showCancel();h[stop]();
  h.fallback[0].resolve('甲函');await a;
  assert.deepEqual(h.archived,[]);assert.deepEqual(h.sizes,[]);
 }
});

function photoExport(){
 const h=editor(),url='data:image/png;base64,iVBORw0KGgo=';
 const source=new Blob([Uint8Array.from(Buffer.from(url.split(',')[1],'base64'))],{type:'image/png'});
 h.ctx.photoSources.set(url,{source});
 h.ctx.sample={subject:'合成图片',blocks:[{caption:'四图之一',pics:[{url,w:10,h:20}]}]};
 const run=()=>vm.runInContext('exportThread.write(sample)',h.ctx);
 const first=run();
 assert.equal(h.sent[0].model.blocks[0].pics[0].url,source);
 return {h,url,run,first};
}
test('retry only an unreadable worker photo using the original and a fresh job id',async()=>{
 const {h,url,run,first}=photoExport();
 const outcome=first.catch(e=>e);
 await h.sent[0].die();
 assert.equal(h.sent.length,2);
 assert.notEqual(h.sent[0].job,h.sent[1].job);
 assert.equal(h.sent[1].model.blocks[0].pics[0].url,url);
 await h.sent[0].finish();await h.sent[0].die();
 await assert.rejects(run(),/另一份文稿/);
 h.sent[1].finish();
 assert.equal(await outcome,'合成图片');
 const another=run();
 assert.equal(h.sent[2].model.blocks[0].pics[0].url,url);
 h.sent[2].finish();assert.equal(await another,'合成图片');
});
test('photo failure must not mask other errors, loop or outlive cancellation',async()=>{
 for(const mode of ['cancel','again','other']){
  const {h,first}=photoExport();
  const rejected=assert.rejects(first,mode==='cancel'?{name:'AbortError'}:/read failed/);
  await h.sent[0].die(mode!=='other');
  if(mode==='cancel'){h.cancel();await h.sent[1].finish()}
  if(mode==='again')await h.sent[1].die();
  await rejected;
  assert.equal(h.sent.length,mode==='other'?1:2);
  assert.deepEqual(h.archived,[]);assert.deepEqual(h.sizes,[]);
 }
});
test('do not retry a photo-free job even with an unexpected retry flag',async()=>{
 const h=editor(),request=vm.runInContext('exportThread.write({subject:"单页"})',h.ctx);
 const rejected=assert.rejects(request,/read failed/);
 await h.sent[0].die();await rejected;
 assert.equal(h.sent.length,1);
});
