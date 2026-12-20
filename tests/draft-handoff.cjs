'use strict';
// One draft, deterministic save receipts, no UI or user storage. This test
// checks control flow. IndexedDB persistence belongs to the browser checks.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function part(name,start,end){
 const s=fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8');
 const a=s.indexOf(start),b=s.indexOf(end,a+1);
 assert(a>=0&&b>a,name+' source anchors');
 return s.slice(a,b);
}
const code=[
 part('editor','function remember()', 'function resumeLetter('),
 part('editor','function changed(e)',"$('entry').addEventListener"),
 part('editor','function ready(switching','function receiveLetterEdit('),
 part('editor','function restore(d)',"$('fresh').onclick"),
 part('project-editor','function canSwitch(', 'function mayReplace('),
 part('draft-shelf','function before(', 'async function save('),
 part('draft-shelf','async function openRecord(', 'let request=0,photoList;'),
 part('register-ui','async function restoreDraft(r)', 'function comparePanel('),
 'projectUI.openLetter=openLetter; draftShelf.before=before;'
].join('\n');

function fixture(){
 const noop=()=>{},fields={},$=id=>fields[id]??={value:'',dataset:{}};
 const defaults=()=>({body:'',sync:true,embed:true,level:'普通',blocks:[]});
 const original='工作联系函',log=[],photo=[{pics:[{url:'synthetic'}]}];
 const chosen={...defaults(),body:'乙',blocks:photo},read=async()=>chosen;
 const c={original,kind:original,items:new Map([[original,{}]]),blocks:photo,ids:['body'],defaults,$,
  projectUI:{active:false,stamp:1},projectDocs:{format:'form'},pending:0,revision:1,savedRevision:1,
  fontProof:{forgetFallback:()=>log.push('reset-font-choice')},
  saveTimer:null,storeTimer:null,previewSync:{request:noop,reset:noop,bind:noop},letterWrite:null,letterCenter:{},draftShelf:{title:()=>''},
  window:{letterPeers:{guard:()=>!!c.locked,changed:noop}},document:{body:{classList:{contains:()=>false}},
   querySelectorAll:()=>[],querySelector:()=>({})},workspace:{leave:noop,resetPaste:noop},filing:{reset:noop},
  setTimeout(f,ms){assert.equal(ms,350);c.timer=f;return f},clearTimeout(f){if(f===c.timer)c.timer=null},
  requestAnimationFrame:noop,cancelAnimationFrame:noop,notify:noop,message:noop,validateDraft:x=>x,
  browse:noop,resetMetrics:noop,syncLetterCenter:noop,showBlocks:noop,render:noop,
  panel:{hidden:false},pane:{hidden:false},viewing:{id:'x'},note:{},close:()=>log.push('close'),
  confirm:()=>!c.cancel,formatUI:{load:()=>log.push('apply')},getDraft:()=>({...defaults(),body:$('body').value,blocks:c.blocks}),
  archive:{original:async()=>c.viewing,draft:read,resume:()=>log.push('resume')},
  photoDrafts:{large:()=>true,active:()=>true,read,willReplace:()=>log.push('mark'),
   checkWriter(){if(c.conflict)throw Error('writer changed')},
   async save(d){
    log.push('save/'+d.body);
    if(c.fail)throw Error('storage failure');
    if(c.paused)await c.paused;
    log.push('receipt/'+d.body);return true;
   }}};
 vm.runInNewContext(code,c);
 c.type=body=>{$('body').value=body;c.changed('body')};
 c.type('甲末字');assert(c.timer);
 c.select=source=>source==='shelf'?c.openRecord(c.viewing):c.restoreDraft(c.viewing);
 return {c,log,$};
}

async function check(source){
 const {c,log,$}=fixture();
 // An earlier failure must not count as a completed save.
 c.fail=true;await c.timer();
 await c.select(source);
 assert.deepEqual(log,['save/甲末字','save/甲末字']);
 assert.equal($('body').value,'甲末字');
 assert.notEqual(c.savedRevision,c.revision);
 c.fail=false;log.length=0;
 let release;
 c.paused=new Promise(r=>{release=r});
 const pending=c.select(source);
 await new Promise(setImmediate);
 assert.deepEqual(log,['save/甲末字']);
 c.type('甲又改');release();await pending;
 assert.deepEqual(log,['save/甲末字','receipt/甲末字']);
 assert.notEqual(c.savedRevision,c.revision);
 assert(c.timer);
 // Retry before the new debounce fires. Acknowledgement must precede rotation.
 c.paused=null;log.length=0;
 await c.select(source);await new Promise(setImmediate);
 assert.deepEqual(log,['save/甲又改','receipt/甲又改','mark','reset-font-choice','apply','save/乙','receipt/乙',
  ...(source==='archive'?['resume']:[]),'close']);
 assert.equal($('body').value,'乙');assert.equal(c.savedRevision,c.revision);
 assert(!c.timer);
 console.log('PASS',source,'failed save, delayed old reply, new input, retry, single handoff');
}

(async()=>{
 for(const source of ['shelf','archive'])await check(source);
 // Apply these changes after save starts but before its receipt is consumed.
 for(const interrupt of [
  c=>{c.panel.hidden=true},c=>{c.projectUI.stamp++},c=>{c.beginDraftRead()},
  c=>{c.cancel=true},c=>{c.locked=true},c=>{c.conflict=true}
 ]){
  const {c,log,$}=fixture();
  let release;
  c.paused=new Promise(r=>{release=r});
  const pending=c.select('shelf');
  await new Promise(setImmediate);
  interrupt(c);release();await pending;
  assert.deepEqual(log,['save/甲末字','receipt/甲末字']);
  assert.equal($('body').value,'甲末字');
 }
 console.log('PASS closed panel, form change, new selection, cancellation, lock and writer change');
 const {c,log}=fixture();
 c.fail=true;
 assert.equal(c.projectUI.openLetter({body:'目标'}),false);
 await new Promise(setImmediate);
 assert.deepEqual(log,['save/甲末字']);
 assert.notEqual(c.savedRevision,c.revision);
 console.log('PASS synchronous callers cannot replace a pending or failed draft');
})().catch(e=>{console.error(e);process.exitCode=1});
