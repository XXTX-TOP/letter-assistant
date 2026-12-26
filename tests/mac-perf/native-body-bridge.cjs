// The production, opt-in WebKit receiver, backed by synthetic fields.
// No file, app, clipboard, input method, model or real document is accessed.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('src/mac-native-body.js','utf8');
function fixture(value='甲𠮷旧稿乙'){
 let button,projectButton,notifyCount=0,message,listener;
 const input={id:'body',value,closest:()=>null,getClientRects:()=>[{}],isConnected:true,disabled:false,readOnly:false,selectionStart:3,selectionEnd:5,
  maxLength:50000,focus(){this.focused=true},
  setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
  setRangeText(insert,start,end){this.value=this.value.slice(0,start)+insert+this.value.slice(end)},
  dispatchEvent(e){assert.equal(e.type,'input');assert.equal(e.bubbles,true);++ctx.revision;this.onInput?.()}
 };
 const project={...input,id:'docBody',value:'通知𠮷待修',selectionStart:4,selectionEnd:6,
  dispatchEvent(e){assert.equal(e.type,'input');assert(e.bubbles);++ctx.projectUI.stamp}
 };
 const ctx={Event,dispatchHub:{},letterGuide:{},filing:{},addEventListener:(k,fn)=>{if(k==='storage')listener=fn},
  photoDrafts:{checkWriter(){}},letterPeers:{summary:()=>''},
  formatUI:{bodyStyled:other=>!!(other?ctx.projectUI.get():ctx.getDraft()).marks?.body?.length},revision:13,letterIdentity:Symbol(),pending:0,activeSaves:0,
  $:key=>({body:input,docBody:project,count:{before(node){button=node}},docCount:{before(node){projectButton=node}}})[key],ready:()=>true,
  projectUI:{active:false,kind:'对外通知',stamp:3,get:()=>({body:project.value})},
  previewSync:{read:el=>el.value,composing:()=>false},
  getDraft:()=>({}),notify:()=>{notifyCount++},
  document:{querySelector:()=>null,body:{classList:{contains:()=>false}},createElement(){return {addEventListener(k,fn){this[k]=fn},setAttribute(k,v){this[k]=v}}}},
  webkit:{messageHandlers:{nativeBody:{postMessage:async m=>{message=m;return true}}}}
 };
 vm.runInNewContext(source,ctx);
 return {ctx,input,button,project,projectButton,external:()=>listener?.({}),receiver:ctx.letterNativeBody,get message(){return message},get warnings(){return notifyCount}};
}
(async()=>{
 vm.runInNewContext(source,{}); // not registered without the native capability
 const menu=fixture();
 assert.equal(menu.button['aria-keyshortcuts'],'Alt+Meta+E');
 assert(await menu.receiver.openCurrent(),'Edit menu must use the ordinary letter field');
 assert(!await menu.receiver.openCurrent(),'ignore a second command while the sheet is active');
 assert(menu.receiver.finish(1,0,3,2));
 menu.ctx.projectUI.active=true;
 assert(await menu.receiver.openCurrent());
 assert.equal(menu.message.text,menu.project.value);
 assert(menu.receiver.finish(2,0,4,2));
 for(const flag of [q=>q.dispatchHub.active=true,q=>q.letterGuide.active=true,q=>q.filing.printing=true,
                    q=>q.previewSync.imePending=true,q=>q.document.querySelector=()=>({}),
                    q=>q.letterVault={busy:true},q=>q.document.body.classList.contains=key=>key==='reading']){
  const x=fixture();flag(x.ctx);
  assert(!await x.receiver.openCurrent());assert.equal(x.message,undefined);
 }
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
 const doc=fixture();doc.ctx.projectUI.active=true;
 assert(doc.projectButton,'existing project body also has the Mac entry');
 await doc.button.click();assert.equal(doc.message,undefined,'hidden letter may not open');
 await doc.projectButton.click();
 assert.equal(doc.message.text,'通知𠮷待修');
 assert.equal(doc.message.start,4);assert.equal(doc.message.count,2);
 const edit={...one,location:4,removed:'待修',inserted:'核对',length:6,start:6};
 assert(doc.receiver.apply(edit));
 assert.deepEqual([doc.ctx.revision,doc.ctx.projectUI.stamp,doc.project.value,doc.input.value],
                  [13,4,'通知𠮷核对','甲𠮷旧稿乙']);
 assert(doc.receiver.finish(1,1,4,2));
 assert.deepEqual([doc.project.selectionStart,doc.project.selectionEnd,doc.project.focused],[4,6,true]);
 for(const change of [
  x=>x.ctx.projectUI.kind='会议纪要',x=>x.ctx.projectUI.stamp++,x=>x.ctx.projectUI.active=false,
  x=>x.project.readOnly=true,x=>x.project.closest=()=>({}),x=>x.ctx.letterPeers.summary=()=>'协作中',
  x=>x.ctx.formatUI.bodyStyled=()=>true,x=>{x.ctx.photoDrafts.checkWriter=()=>{throw Error()};x.external()}
 ]){
  const x=fixture();x.ctx.projectUI.active=true;await x.projectButton.click();change(x);
  assert(!x.receiver.apply(edit));assert(!x.receiver.finish(1,0,0,0));
  assert.equal(x.project.value,'通知𠮷待修');assert.equal(x.input.value,'甲𠮷旧稿乙');
  assert(x.receiver.detach(1));
 }
 for(const change of [x=>x.project.getClientRects=()=>[],x=>x.ctx.formatUI.bodyStyled=()=>true,
  x=>x.ctx.projectUI.get=()=>({body:'专用表格'}),x=>x.ctx.photoDrafts.checkWriter=()=>{throw Error()}]){
  const x=fixture();x.ctx.projectUI.active=true;change(x);await x.projectButton.click();
  assert.equal(x.message,undefined);
 }
 const delayed=fixture();await delayed.button.click();
 delayed.ctx.photoDrafts.checkWriter=()=>{throw Error('other window')};
 assert(!delayed.receiver.finish(1,0,0,0),'verify again even if storage event has not arrived');
 assert(delayed.receiver.detach(1));
 const rejected=fixture();
 rejected.ctx.webkit.messageHandlers.nativeBody.postMessage=()=>Promise.reject(Error());
 await rejected.button.click();
 assert.equal(rejected.button.disabled,false);assert.equal(rejected.warnings,1);
 console.log('PASS opt-in Mac body bridge: ordered edits, no partial batches, UTF-16, 50k bound, rollback, selection, styles and stale sessions');
})().catch(e=>{console.error(e);process.exitCode=1});
