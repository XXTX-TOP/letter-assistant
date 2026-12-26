// The production, opt-in WebKit receiver, backed by a single synthetic field.
// No file, app, clipboard, input method, model or real document is accessed.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('src/mac-native-body.js','utf8');
function fixture(value='甲𠮷旧稿乙'){
 let button,notifyCount=0,message;
 const input={value,isConnected:true,disabled:false,readOnly:false,selectionStart:3,selectionEnd:5,
  maxLength:50000,focus(){this.focused=true},
  nextElementSibling:{insertBefore(node){button=node}},
  setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
  setRangeText(insert,start,end){this.value=this.value.slice(0,start)+insert+this.value.slice(end)},
  dispatchEvent(e){assert.equal(e.type,'input');assert.equal(e.bubbles,true);++ctx.revision;this.onInput?.()}
 };
 const ctx={Event,revision:13,letterIdentity:Symbol(),pending:0,activeSaves:0,
  $:key=>key==='body'?input:{},ready:()=>true,projectUI:{active:false,stamp:3},
  previewSync:{read:()=>input.value,composing:()=>false},
  getDraft:()=>({}),notify:()=>{notifyCount++},
  document:{body:{classList:{contains:()=>false}},createElement(){return {addEventListener(k,fn){this[k]=fn}}}},
  webkit:{messageHandlers:{nativeBody:{postMessage:async m=>{message=m;return true}}}}
 };
 vm.runInNewContext(source,ctx);
 return {ctx,input,button,receiver:ctx.letterNativeBody,get message(){return message},get warnings(){return notifyCount}};
}
(async()=>{
 vm.runInNewContext(source,{}); // not registered without the native capability
 const f=fixture(),r=f.receiver;
 await f.button.click();
 assert.equal(f.message.text,f.input.value);
 assert.deepEqual([f.message.start,f.message.count,f.message.id],[3,2,1]);
 const one={id:1,key:'edit',baseRevision:0,revision:1,beforeLength:6,length:5,location:3,
  removed:'旧稿',inserted:'新',start:4,count:0};
 for(const invalid of [{id:2},{baseRevision:1},{revision:0},{location:2},{beforeLength:7},
  {removed:'丢字'},{length:7},{count:-1},{start:2},{inserted:'\ud800'},{inserted:'\r'},
  {inserted:'\0'},{key:'commit'},{inserted:'新'.repeat(4097),length:4101}]){
  assert.equal(r.apply({...one,...invalid}),false,JSON.stringify(invalid).slice(0,60));
 }
 assert.equal(f.input.value,'甲𠮷旧稿乙');
 assert.equal(f.ctx.revision,13);
 f.input.onInput=()=>assert.equal(r.apply(one),false,'reentrant delivery');
 assert.equal(r.apply(one),true);
 assert.equal(r.apply(one),false);
 assert.equal(f.input.value,'甲𠮷新乙');
 assert.equal(f.ctx.revision,14);
 const pair={id:1,key:'edit',baseRevision:1,revision:2,beforeLength:5,length:6,
  changes:[{location:0,removed:'甲',inserted:'首'},{location:4,removed:'乙',inserted:'末尾'}],start:6,count:0};
 const bad=structuredClone(pair);
 bad.changes[1].removed='丙';
 assert.equal(r.apply(bad),false);
 assert.equal(r.apply({...pair,start:2}),false);
 assert.equal(r.apply({...pair,inserted:'冒充普通更新'}),false);
 assert.equal(r.apply({...pair,changes:[pair.changes[0],pair.changes[0]]}),false);
 assert.equal(f.input.value,'甲𠮷新乙');
 const real=f.input.setRangeText;let n=0;
 f.input.setRangeText=function(...args){if(++n===2)throw Error('synth');real.apply(this,args)};
 assert.equal(r.apply(pair),false);
 assert.deepEqual([f.input.value,f.input.selectionStart,f.ctx.revision],['甲𠮷新乙',4,14]);
 f.input.setRangeText=real;
 assert.equal(r.apply(pair),true);
 assert.deepEqual([f.input.value,f.input.selectionStart,f.ctx.revision],['首𠮷新末尾',6,15]);
 assert.equal(r.finish(1,1,3,0),false);
 assert.equal(r.finish(1,2,2,1),false);
 assert.equal(r.finish(1,2,3,1),true);
 assert.deepEqual([f.input.selectionStart,f.input.selectionEnd,f.input.focused],[3,4,true]);
 await f.button.click();
 assert.equal(f.message.id,2);
 assert.equal(r.detach(1),false);
 assert.equal(r.apply(one),false);
 assert.equal(r.detach(2),true);
 for(const change of [f=>f.ctx.projectUI.stamp++,f=>f.ctx.letterIdentity=Symbol(),f=>f.ctx.revision++,
  f=>f.ctx.projectUI.active=true,f=>f.ctx.previewSync.composing=()=>true,
  f=>f.input.value='甲𠮷旧稿丙',f=>f.input.isConnected=false]){
  const stale=fixture();await stale.button.click();change(stale);
  const text=stale.input.value;
  assert.equal(stale.receiver.apply(one),false);
  assert.equal(stale.receiver.finish(1,0,0,0),false);
  assert.equal(stale.input.value,text);
 }
 for(const change of [f=>f.ctx.getDraft=()=>({marks:{body:[[0,1]]}}),
  f=>f.ctx.previewSync.composing=()=>true,f=>f.input.selectionStart=2,
  f=>f.input.value='甲'.repeat(50001),f=>f.input.value='甲甲甲甲甲\ud800']){
  const blocked=fixture();change(blocked);
  await blocked.button.click();assert.equal(blocked.message,undefined);assert.equal(blocked.warnings,1);
 }
 const bulk=fixture();await bulk.button.click();
 const big={id:1,key:'bulk',beforeLength:6,length:50000,text:'汉'.repeat(50000),baseRevision:0,revision:1,start:50000,count:0};
 assert.equal(bulk.receiver.apply({...big,length:50001,text:big.text+'甲'}),false);
 assert.equal(bulk.receiver.apply({...big,changes:[]}),false);
 assert.equal(bulk.receiver.apply({...big,baseRevision:2}),false);
 assert.equal(bulk.receiver.apply(big),true);
 assert.equal(bulk.input.value,big.text);
 assert.equal(bulk.receiver.finish(1,1,50000,0),true);
 const rejected=fixture();
 rejected.ctx.webkit.messageHandlers.nativeBody.postMessage=()=>Promise.reject(Error());
 await rejected.button.click();
 assert.equal(rejected.button.disabled,false);assert.equal(rejected.warnings,1);
 console.log('PASS opt-in Mac body bridge: ordered edits, no partial batches, UTF-16, 50k bound, rollback, selection, styles and stale sessions');
})().catch(e=>{console.error(e);process.exitCode=1});
