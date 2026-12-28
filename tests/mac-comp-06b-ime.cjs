// Isolated event-order checks. Count resolver calls, including any that could
// arm semantic completion. No provider, clipboard, host or real time required.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm');
const code=new vm.Script(require('node:fs').readFileSync(require.resolve('../src/inline-completion.js'),'utf8'));
for(const id of ['body','docBody']){
 const events={},jobs=new Map(),lookups=[],writes=[];
 let serial=0;
 class Node {
  constructor(){this.dataset={};this.classList={remove(){},contains:()=>false}}
  append(){} replaceChildren(){} setAttribute(){} addEventListener(){}
 }
 class Area extends Node {
  closest(){return null}
  getClientRects(){return [{}]}
  getBoundingClientRect(){return {}}
  insertAdjacentElement(_,el){this.panel=el}
 }
 const field=Object.assign(new Area(),{id,isConnected:true,maxLength:-1});
 const document={body:new Node(),activeElement:field,createElement:()=>new Node(),
  addEventListener:(name,fn)=>events[name]=fn,
  execCommand(cmd,_,tail){
   assert.equal(cmd,'insertText');writes.push(tail);place(field.value+tail);input('insertText',tail);return true;
  }};
 const scope={document,window:new Node(),HTMLTextAreaElement:Area,revision:0,
  projectUI:{active:id==='docBody',kind:'通知',stamp:0},getComputedStyle:()=>({direction:'rtl'}),
  setTimeout:fn=>{jobs.set(++serial,fn);return serial},clearTimeout:k=>jobs.delete(k),
  setInterval:()=>0,clearInterval(){},
  letterCompletionPolicy:{hasKind:()=>true,eligible:()=>true,validSuffix:s=>s==='障',
   resolveInline(_,prefix){
    lookups.push(prefix);
    return {type:'unique',source:'word',suffix:'障',alternatives:[]};
   }}};
 code.runInNewContext(scope);
 function place(value){field.value=value;field.selectionStart=field.selectionEnd=value.length}
 function emit(type,props={}){events[type]({target:field,...props})}
 function input(inputType,data){emit('input',{inputType,data})}
 function settle(){
  for(let i=0;i<6&&jobs.size;i++)for(const [k,f] of [...jobs])if(jobs.delete(k))f();
  assert.equal(jobs.size,0);
 }
 function noHint(){
  settle();assert(!field.panel||field.panel.hidden);
  emit('keydown',{key:'Tab',preventDefault:()=>assert.fail('consumed Tab'),stopPropagation(){}});
 }
 function end(original,data){
  place(original);emit('compositionstart');place(original+'gu');
  emit('input',{isComposing:true,inputType:'insertCompositionText'});
  place(original);emit('compositionend',{data});
 }
 // Empty and nonempty event payloads can both accompany an unchanged field.
 for(const data of ['', '故']){
  end('😀设备故',data);
  input('insertFromComposition',data);noHint();
  input('insertText','');noHint();
  input('insertFromComposition','故');noHint();
  assert.equal(field.value,'😀设备故');assert.deepEqual(lookups,[]);assert.deepEqual(writes,[]);
 }
 // Some hosts restore the field after the empty end, in the trailing input.
 place('设备故');emit('compositionstart');place('设备故zhang');
 emit('input',{isComposing:true,inputType:'insertCompositionText'});
 emit('compositionend',{data:''});place('设备故');input('insertFromComposition','');
 noHint();assert.deepEqual(lookups,[]);
 // A real final edit can arrive after cancellation echoes and the repair tick.
 end('😀设备旧','');input('insertFromComposition','');settle();
 place('😀设备故');input('insertFromComposition','');settle();
 assert.deepEqual(lookups,['😀设备故']);assert(!field.panel.hidden);
 emit('keydown',{key:'Tab',preventDefault(){},stopPropagation(){}});
 assert.deepEqual(writes,['障']);assert.equal(field.value,'😀设备故障');
 place('😀设备故');input('historyUndo');noHint();
 assert.equal(document.activeElement,field);assert.equal(field.value,'😀设备故');
 // Ordinary typing after cancellation and blur before debounce.
 end('设备','');place('设备故');input('insertText','故');settle();
 assert(!field.panel.hidden);assert.deepEqual(lookups,['😀设备故','设备故']);
 end('设备','');place('设备故');input('insertFromComposition','故');emit('focusout');noHint();
 assert.equal(lookups.length,2);assert.deepEqual(writes,['障']);
}
console.log('PASS letter and notice IME echoes, delayed commit, focus, Tab and undo');
