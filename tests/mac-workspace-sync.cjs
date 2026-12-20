'use strict';
// Isolate the Mac web adapter without starting WebKit, AppKit or a browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname,'../src/mac-workspace.js'),'utf8');
const frames = [], actions = [], messages = [];
const frame = fn => frames.push(fn);
function settle() {
  while (frames.length) frames.splice(0).forEach(fn => fn(1));
}
function events() {
  const handlers = {};
  return {
    addEventListener(name,fn) { (handlers[name] ||= []).push(fn) },
    fire(name,event) { for (const fn of handlers[name] || []) fn(event) }
  };
}
const classes = new Set();
const document = {
  ...events(), body:{classList:{contains:name=>classes.has(name)}}, querySelector:()=>null,
  documentElement:{classList:{
    add: name=>classes.add(name), contains:name=>classes.has(name),
    toggle(name,on) {
      if(on) classes.add(name); else classes.delete(name);
      // mac-workspace.css removes the entire editor from layout in paper-only mode.
      if (on && name==='macPaperOnly') document.activeElement=document.body;
    }
  }}
};
const editor = {};
const nodes = {
  quickTypes:{children:[],querySelector:()=>null},
  themeMenu:{querySelector:()=>({dataset:{theme:'system'}})},
  follow:{checked:true}, edit:{id:'edit'}, fresh:{click:()=>actions.push('fresh')}, state:{textContent:'本机离线处理'}
};
const $ = id=>nodes[id] ||= {};
for(const id of ['body','docBody']){
  nodes[id] = {
    id,tagName:'TEXTAREA',value:'合成稿末段，请核对。',isConnected:true,
    selectionStart:2,selectionEnd:6,selectionDirection:'backward',
    closest:q=>q==='.editor'?editor:null,
    getClientRects:()=>classes.has('macPaperOnly')?[]:[{}],
    focus(){document.activeElement=this},
    setSelectionRange(a,b,dir){this.selectionStart=a;this.selectionEnd=b;this.selectionDirection=dir}
  };
}
const projectUI = {active:false,stamp:0,kind:'工作联系函',choose(name){actions.push('choose:'+name)}};
const window = {...events(),webkit:{messageHandlers:{letterDesktop:{postMessage:m=>messages.push(m)}}}};
const context = vm.createContext({
  $,window,document,revision:1,projectUI,requestAnimationFrame:frame,
  MutationObserver:class {observe(){}},officeFaces:{list:[]},
  projectDocs:{catalog:{items:new Map([['公告',{}]])}},letterGuide:{},dispatchHub:{},
  zoom:()=>actions.push('zoom'),followInput:id=>actions.push('follow:'+id),notify:()=>{}
});
// The common resize path owns zoom. Only the Mac adapter should restore the edit point.
window.addEventListener('resize',()=>frame(context.zoom));
const run = vm.runInContext(source+'\nmacWorkspace;',context);
const toggle = ()=>run('view','toggle');
const signal = (name,el)=>document.fire(name,{target:el});
settle();actions.length=0;
const failures=[];
function check(label,actual,expected) {
  try { assert.deepEqual(actual,expected) }
  catch { failures.push({label,actual:actual??null,expected}) }
}

const field=nodes.body;
field.focus();
signal('compositionstart',field);
document.fire('keydown',{metaKey:true,key:'k',stopImmediatePropagation(){},preventDefault(){}});
check('marked input retains focus instead of opening search',messages.some(m=>m.search),false);
toggle();
check('do not hide a marked field',classes.has('macPaperOnly'),false);
run('template','公告');
check('do not replace a marked draft',actions.includes('choose:公告'),false);
run('file','fresh');
check('do not clear a marked draft',actions.includes('fresh'),false);
signal('compositionend',field);
if(classes.has('macPaperOnly')) toggle();
settle();
check('do not replay a blocked switch',actions.filter(a=>a.startsWith('choose')||a==='fresh'),[]);
actions.length=0;
field.focus();
toggle();settle();
assert.ok(classes.has('macPaperOnly'));
field.setSelectionRange(0,0,'none');
document.activeElement=nodes.edit;
nodes.edit.onclick();settle();
check('resume typing at the current field',document.activeElement.id,'body');
check('selection',[field.selectionStart,field.selectionEnd,field.selectionDirection],[2,6,'backward']);
check('a round trip does not save or switch',[context.revision,projectUI.stamp],[1,0]);
field.focus();
actions.length=0;
window.fire('resize');settle();
check('refocus preview after split resize',actions.slice(),['zoom','follow:body']);
actions.length=0;
window.fire('resize');context.revision++;settle();
check('late resize must not follow another revision',actions.slice(),['zoom']);
toggle();settle();context.revision++;toggle();settle();
check('do not restore focus to another letter',document.activeElement===field,false);

projectUI.active=true;projectUI.kind='对外通知';projectUI.stamp++;
nodes.docBody.focus();toggle();settle();toggle();settle();
check('resume in the project editor',document.activeElement.id,'docBody');
check('follow the project body',actions.at(-1),'follow:docBody');
actions.length=0;
nodes.follow.checked=false;window.fire('resize');settle();
check('manual scroll mode',actions.slice(),['zoom']);
nodes.follow.checked=true;
window.fire('resize');projectUI.stamp++;settle();
check('ignore previous project resize',actions.includes('follow:docBody'),false);
toggle();settle();projectUI.stamp++;toggle();settle();
check('a different draft of the same kind retains its focus',document.activeElement===nodes.docBody,false);
nodes.docBody.focus();signal('compositionstart',nodes.docBody);signal('focusout',nodes.docBody);
run('template','公告');
check('allow switch after marked field loses focus',actions.includes('choose:公告'),true);
assert.ok(messages.every(m=>!JSON.stringify(m).includes(field.value)));
if(failures.length) { console.error(JSON.stringify(failures));process.exitCode=1 }
else console.log('Mac workspace focus sync passed');
