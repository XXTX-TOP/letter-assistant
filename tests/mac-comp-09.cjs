// MAC-COMP-09. Synthetic committed-text traces only. No UI, disk drafts or model.
// node --test --test-reporter=tap tests/mac-comp-09.cjs
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path');
const data=require('./fixtures/mac-comp-09.json');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,'src',name+'.js'),'utf8');
const policy=execFileSync('python3',['-B','-c',[
 'from pathlib import Path',
 'from completion_catalog import embed_completion',
 'names="phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy".split()',
 'print(embed_completion(chr(10).join(Path("src",n+".js").read_text(encoding="utf8") for n in names),Path(".")))'
].join('\n')],{cwd:root,encoding:'utf8',maxBuffer:3*1024*1024});
// Isolate the same production functions as ime-committed-draft.cjs. Missing
// boundaries must fail setup rather than substitute fake preview/save logic.
function part(name,start,end){
 const src=read(name),a=src.indexOf(start),b=src.indexOf(end,a);
 assert(a>=0&&b>a,name+' '+start);
 return src.slice(a,b);
}
const scripts=[
 part('preview','function createLivePreview(','function notify('),
 part('preview','function getDraft()','const model='),
 part('marks-ui',"editor.addEventListener('beforeinput'","document.addEventListener('keydown'"),
 part('editor','let savedRevision=','function resumeLetter('),
 part('editor','function changed(e)',"document.addEventListener('visibilitychange'"),
 part('project-editor',' function get(){',' function write(d)'),
 part('project-editor',' function flush(){',' function canSwitch()'),
 part('project-editor',' function changedDoc(',' form.onchange='),
 policy,read('adaptive-completion'),read('inline-completion'),read('semantic-completion')
].map(s=>new vm.Script(s));

class Element {
 constructor(id){Object.assign(this,{id,value:'',dataset:{},children:[],isConnected:true,
  classList:{contains:()=>false,remove(){}},listeners:new Map()})}
 addEventListener(type,fn,cap=false){
  const key=type+!!cap;
  if(!this.listeners.has(key))this.listeners.set(key,[]);
  this.listeners.get(key).push(fn);
 }
 fire(e,cap=false){for(const fn of this.listeners.get(e.type+cap)||[])fn(e)}
 setAttribute(){}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=nodes}
}
class Area extends Element {
 matches(){return true}
 closest(){return null}
 getClientRects(){return [{}]}
 getBoundingClientRect(){return {}}
 insertAdjacentElement(where,panel){assert.equal(where,'afterend');this.panel=panel}
}
const drain=()=>new Promise(resolve=>setImmediate(resolve));
function session(project=false){
 const nodes=new Map(),timers=new Map(),paints=[],saves=[],writes=[],history=[],calls=[],shifts=[],preferences=[];
 let time=0,id=0;
 function later(fn,ms=0,interval=0){timers.set(++id,{fn,at:time+ms,interval});return id}
 function tick(ms){
  const until=time+ms;
  for(let i=0;i<500;i++){
   const job=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
   if(!job||job[1].at>until){time=until;return}
   const [key,t]=job;time=t.at;
   if(t.interval)t.at+=t.interval;else timers.delete(key);
   t.fn();
  }
  assert.fail('non-quiescent clock');
 }
 const $=id=>{
  if(!nodes.has(id))nodes.set(id,['body','docBody'].includes(id)?new Area(id):new Element(id));
  return nodes.get(id);
 };
 const document=$('document'),editor=$('editor'),form=$('docEditor'),field=$(project?'docBody':'body');
 const parent=project?form:$('entry');
 $('docBody').dataset.doc='body';
 field.maxLength=-1;
 Object.assign(document,{body:new Element(),activeElement:field,createElement:()=>new Element(),
  querySelector:q=>q.includes('level')?{value:'普通'}:null});
 function send(type,props={}){
  let consumed=false;
  const e={type,target:field,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;consumed=true},
   stopPropagation(){this.stop=true},...props};
  const route=[document,editor,parent,field];
  for(const el of route){el.fire(e,true);if(e.stop)return consumed}
  for(const el of route.reverse()){el.fire(e);el['on'+type]?.(e);if(e.stop)break}
  return consumed;
 }
 field.dispatchEvent=e=>send(e.type);
 function select(a,b=a,dir='none'){field.selectionStart=a;field.selectionEnd=b;field.selectionDirection=dir}
 function place(left,right=''){field.value=left+right;select(left.length)}
 function edit(left,right='',inputType='insertText',isComposing=false){
  const init={inputType,isComposing};
  send('beforeinput',init);place(left,right);send('input',init);
 }
 document.execCommand=(cmd,ui,suffix)=>{
  assert.equal(cmd,'insertText');assert.equal(field.selectionStart,field.selectionEnd);
  const i=field.selectionStart,v=field.value;
  writes.push(suffix);history.push([v.slice(0,i),v.slice(i)]);
  edit(v.slice(0,i)+suffix,v.slice(i));return true;
 };
 const bridge={messageHandlers:{letterDesktop:{},letterSemantic:{
  postMessage:msg=>new Promise(resolve=>{calls.push({msg,resolve});if(msg.action==='cancel')resolve(null)})
 }}};
 const cancel=id=>timers.delete(id);
 const scope={document,$,editor,form,Event,HTMLTextAreaElement:Area,AbortController,webkit:bridge,
  window:Object.assign(new Element(),{webkit:bridge}),crypto:require('node:crypto').webcrypto,
  localStorage:{getItem:()=>null,setItem:(k,v)=>preferences.push([k,v])},
  getComputedStyle:()=>({direction:'rtl'}), // strip fallback only, no layout measurements
  setTimeout:later,clearTimeout:cancel,setInterval:(fn,n)=>later(fn,n,n),clearInterval:cancel,
  requestAnimationFrame:fn=>later(fn,16),cancelAnimationFrame:cancel,
  revision:0,stamp:0,storeTimer:null,saveTimer:null,unwritten:false,bodyPlan:null,
  projectUI:{active:project,kind:'对外通知',get stamp(){return scope.stamp}},
  current:null,before:null,typing:null,field:()=>null,list:()=>[[0,100]],put(){},paint(){},
  textMarks:{edit:(_,old,next,style,sel)=>{shifts.push([old,next,...sel]);return []}},
  letterCenter:$('letterCenter'),ids:['body'],blocks:[],KEY:'synthetic',formatUI:{collect:x=>x},
  controls:[$('docBody')],names:[],rows:[],kind:'对外通知',active:()=>project,special:null,
  brandEditor:{get(){}},dispatchEditor:{get(){}},api:{normalize:x=>x},draftKey:()=>'synthetic',
  photoDrafts:{large:()=>false,saveText:(kind,key,text)=>saves.push(JSON.parse(text).body)},
  render:()=>paints.push(scope.getDraft().body),renderDoc:()=>paints.push(scope.get().body)};
 scope.window.localStorage=scope.localStorage;
 vm.createContext(scope);for(const script of scripts)script.runInContext(scope);
 const visible=()=>!!field.panel&&!field.panel.hidden;
 const choice=text=>visible()&&field.panel.children[2].children.find(el=>el.textContent===text);
 const tab=props=>send('keydown',{key:'Tab',...props});
 const ready=value=>scope.letterSemanticCompletion.setReady(value);
 const readBody=()=> (project?scope.get():scope.getDraft()).body;
 function verify(text){
  assert.equal(readBody(),text);assert.equal(paints.at(-1),text);assert.equal(saves.at(-1),text);
 }
 function undo(){assert(history.length);edit(...history.pop(),'historyUndo')}
 return {tick,field,send,select,place,edit,writes,paints,saves,shifts,preferences,scope,calls,visible,
  choice,tab,ready,readBody,verify,undo};
}

test('half words require explicit acceptance; one edit then simulated historyUndo',()=>{
 const s=session();
 for(const [left,tail] of data.stems){
  s.edit(left);s.tick(400);s.verify(left);assert(s.visible(),left);
  const n=s.writes.length;assert(s.tab(),left);s.tick(400);
  assert.deepEqual(s.writes.slice(n),[tail]);s.verify(left+tail);
  s.undo();s.tick(400);s.verify(left);assert(!s.visible());
 }
});
test('choices, refusal, modified Tab and stale click never silently accept',()=>{
 const s=session();
 for(const stem of data.ambiguous){
  s.edit(stem);s.tick(400);assert(s.visible(),stem);assert(!s.tab());s.verify(stem);
 }
 s.edit('施工');s.tick(400);const old=s.choice('单位');assert(old);
 s.edit('设备故');s.tick(400);old.fire({type:'click'});assert(s.visible());
 assert(s.send('keydown',{key:'Escape'}));assert(!s.tab());
 for(const opts of [{shiftKey:true},{repeat:true},{isComposing:true},{keyCode:229},{defaultPrevented:true}]){
  s.edit('设备故');s.tick(400);assert(!s.tab(opts));
 }
 assert.deepEqual(s.writes,[]);assert.deepEqual(s.preferences,[]);
});
for(const [left,right,unsafe] of data.overlap){
 test('avoid overlapping right context '+left+'｜'+right,()=>{
  const s=session();s.edit(left,right);s.tick(400);s.verify(left+right);
  const stale=s.choice(unsafe);
  if(stale)stale.fire({type:'click'});else s.tab();
  s.tick(400);
  s.verify(s.field.value);
  assert(!s.writes.includes(unsafe),'duplicate insertion: '+s.field.value);
  const missing=unsafe==='工单位'?'工':unsafe==='障复盘'?'障':'';
  assert([left+right,left+missing+right].includes(s.field.value),s.field.value);
 });
}
test('safe middle acceptance preserves every character on the right',()=>{
 const s=session();s.edit('请联系施工单','到场。');s.tick(400);
 assert(s.tab());s.tick(400);s.verify('请联系施工单位到场。');
 s.undo();s.tick(400);s.verify('请联系施工单到场。');
});
for(const project of [false,true]){
 for(const direction of ['forward','backward']){
  test((project?'notice':'letter')+' IME rewrite '+direction+' with pending preview and save',()=>{
   const s=session(project),[left,old,right,word,suffix]=data.replacement;
   const original=left+old+right;
   s.edit(original);s.scope.current={el:s.field};
   s.select(left.length,left.length+old.length,direction);s.send('selectionchange');
   assert(!s.tab());s.send('compositionstart');
   for(const pre of ['shi','shigongdan',word]){
    s.edit(left+pre,right,'insertCompositionText',true);s.tick(700);
    assert(!s.visible());assert(!s.tab({isComposing:true}));s.verify(original);
   }
   assert.deepEqual(s.paints,[original]);assert.deepEqual(s.saves,[original]);
   s.send('compositionend',{data:word});s.tick(400);s.verify(left+word+right);
   assert.deepEqual(s.shifts,[[original,left+word+right,left.length,left.length+old.length]]);
   s.scope.current=null;
   assert(s.tab());s.tick(400);s.verify(left+word+suffix+right);
   s.undo();s.tick(400);s.verify(left+word+right);
  });
 }
}
for(const finish of ['blur','empty end','empty end + redundant input']){
 test('abandon marked pinyin: '+finish,()=>{
  const s=session();s.edit(data.cancelled);s.tick(400);assert(s.visible());
  s.send('compositionstart');s.edit(data.cancelled+'wei','','insertCompositionText',true);
  s.tick(700);s.verify(data.cancelled);assert(!s.visible());
  if(finish==='blur')s.send('focusout');
  else{
   s.place(data.cancelled);s.send('compositionend',{data:''});
   if(finish.endsWith('input'))s.send('input',{inputType:'insertFromComposition',data:''});
  }
  s.tick(700);s.verify(data.cancelled);assert.equal(s.saves.length,1);
  const visible=s.visible(),taken=s.tab();s.tick(400);
  assert.deepEqual({visible,taken,text:s.field.value},{visible:false,taken:false,text:data.cancelled});
  assert.deepEqual(s.writes,[]);assert.equal(s.saves.length,1);
 });
}
test('abandoned composition must not reissue a semantic request for unchanged text',()=>{
 const s=session();s.ready(true);
 s.edit(data.neutral);s.tick(600);assert.equal(s.calls.length,1);
 s.send('compositionstart');s.edit(data.neutral+'jie','','insertCompositionText',true);
 s.tick(700);s.verify(data.neutral);
 assert.deepEqual(s.calls.map(c=>c.msg.action),['suggest','cancel']);
 s.place(data.neutral);s.send('compositionend',{data:''});
 s.send('input',{inputType:'insertFromComposition',data:''});s.tick(700);
 assert.deepEqual(s.calls.map(c=>c.msg.action),['suggest','cancel']);
});
test('real value change with a final insertFromComposition still offers a candidate',()=>{
 const s=session();
 s.edit('设备');s.tick(400);s.send('compositionstart');
 s.edit('设备gu','','insertCompositionText',true);
 s.place('设备故');s.send('compositionend',{data:'故'});
 s.send('input',{inputType:'insertFromComposition',data:'故'});s.tick(400);
 s.verify('设备故');assert(s.tab());s.tick(400);s.verify('设备故障');
});
test('no contact-field suggestion or insertion on explicit sensitive labels',()=>{
 const s=session();s.ready(true);
 for(const text of ['姓名：消','密码：消','联系人：消']){
  s.edit(text);s.tick(700);assert.equal(s.calls.length,0);
  const visible=s.visible(),taken=s.tab();
  assert.deepEqual({visible,taken,value:s.field.value},{visible:false,taken:false,value:text});
 }
});
test('visible candidate invalidated by selection, replacement and draft stamp',()=>{
 const s=session();
 for(const dir of ['forward','backward']){
  s.edit(data.cancelled);s.tick(400);assert(s.visible());
  s.select(1,3,dir);s.send('selectionchange');assert(!s.visible());assert(!s.tab());
 }
 s.edit('设备故');s.tick(400);s.scope.revision++;assert(!s.tab());
 s.edit('设备故');s.tick(400);s.place('合成故');assert(!s.tab());assert.deepEqual(s.writes,[]);
});
test('semantic bridge disabled, explicit opt-out, stale reply, and no right-hand text',async()=>{
 const s=session();
 s.edit(data.neutral);s.tick(800);assert.equal(s.calls.length,0);
 s.ready(true);s.edit(data.neutral,'\n'+data.rightPrivate);s.tick(600);
 assert.equal(s.calls.length,1);
 const {msg,resolve}=s.calls[0];
 assert.deepEqual({...msg},{action:'suggest',kind:'工作联系函',id:msg.id,prefix:data.neutral});
 assert.match(msg.id,/^[0-9a-f]{32}$/);
 s.ready(false);assert.equal(s.calls[1].msg.action,'cancel');assert.equal(s.calls[1].msg.id,msg.id);
 resolve('迟到建议。');await drain();assert(!s.visible());assert(!s.tab());
 s.ready(true);s.edit(data.neutral);s.tick(600);
 s.edit(data.cancelled);s.tick(400);assert.equal(s.calls[3].msg.action,'cancel');
 s.calls[2].resolve('过期建议。');await drain();assert(s.tab());s.tick(400);s.verify(data.accepted);
});
test('sensitive left context never reaches the semantic bridge',()=>{
 const s=session();s.ready(true);
 for(const text of data.private){s.edit(text);s.tick(700);assert.equal(s.calls.length,0,text)}
 assert.deepEqual(s.preferences,[]);assert.deepEqual(s.writes,[]);
});
test('negative context does not force affirmative completions',()=>{
 const s=session();
 for(const text of data.reject){s.edit(text);s.tick(400);assert(!s.visible(),text);assert(!s.tab());s.verify(text)}
});
test('no direct assignment fallback when native insertion is unavailable or refused',()=>{
 for(const command of [undefined,()=>false]){
  const s=session();s.scope.document.execCommand=command;
  s.edit(data.cancelled);s.tick(400);assert(s.visible());assert(!s.tab());
  s.tick(400);s.verify(data.cancelled);assert.equal(s.saves.length,1);
 }
});
test('held Tab does not accept a second hint; simulated undo restores the half word',()=>{
 const s=session();s.edit('消');s.tick(400);assert(s.tab());s.tick(400);
 s.verify('消防');assert(s.visible());assert(!s.tab({repeat:true}));s.tick(400);s.verify('消防');
 assert.deepEqual(s.writes,['防']);s.undo();s.tick(400);s.verify('消');
});
test('a semantic refusal cannot write, learn or retry on its own',async()=>{
 const s=session();s.ready(true);s.edit(data.neutral);s.tick(600);
 assert.equal(s.calls.length,1);s.calls[0].resolve(null);await drain();s.tick(2500);
 assert(!s.visible());assert(!s.tab());s.verify(data.neutral);
 assert.equal(s.calls.length,1);assert.deepEqual(s.preferences,[]);assert.deepEqual(s.writes,[]);
});
test('caret moved before debounce, or draft changed before provider reply',async()=>{
 const s=session(true);s.ready(true);s.edit(data.cancelled);s.select(1);s.send('selectionchange');
 s.tick(700);assert(!s.visible());assert(!s.tab());assert.equal(s.calls.length,0);
 s.edit(data.neutral);s.tick(600);assert.equal(s.calls.length,1);s.scope.stamp++;
 s.calls[0].resolve('过期建议。');await drain();s.tick(400);
 assert(!s.visible());assert(!s.tab());assert.deepEqual(s.writes,[]);
});
test('semantic hint stays outside draft and preview until accepted; Escape rejects it',async()=>{
 const s=session();s.ready(true);s.edit(data.neutral);s.tick(600);
 s.calls[0].resolve('请协助核实。');await drain();s.tick(500);assert(s.visible());
 s.verify(data.neutral);assert.deepEqual(s.saves,[data.neutral]);assert.deepEqual(s.writes,[]);
 assert(s.send('keydown',{key:'Escape'}));assert(!s.tab());s.tick(600);
 assert.deepEqual(s.paints,[data.neutral]);assert.deepEqual(s.saves,[data.neutral]);
 assert.equal(s.calls.length,1);
});
