// Single virtual-clock trace. Exercise the actual two form listeners, readers,
// preview queue and text save branches. No window, IME or disk-backed draft.
const assert=require('node:assert/strict'), vm=require('node:vm');
function part(name,from,to){
 const src=require('node:fs').readFileSync(require.resolve('../src/'+name+'.js'),'utf8');
 const a=src.indexOf(from),b=src.indexOf(to,a);
 assert(a>=0&&b>a,from);
 return src.slice(a,b);
}
let now=0, sequence=0, peers=0;
const timers=new Map(),paints=[],writes=[],nodes=new Map();
function later(fn,delay){timers.set(++sequence,{at:now+delay,fn});return sequence}
function clock(ms){
 const limit=now+ms;
 while(timers.size){
  const [id,{at,fn}]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
  if(at>limit)break;
  timers.delete(id);now=at;fn();
 }
 now=limit;
}
function $(id){
 if(!nodes.has(id)){
  const listeners=new Map(),group=(name,capture)=>name+!!capture;
  nodes.set(id,{id,value:'',isConnected:true,matches:()=>true,closest:()=>null,dataset:{},
   addEventListener(name,fn,capture){
    const key=group(name,capture);
    if(!listeners.has(key))listeners.set(key,new Set());
    listeners.get(key).add(fn);
   },
   removeEventListener(name,fn,capture){listeners.get(group(name,capture))?.delete(fn)},
   fire(e,capture){for(const fn of listeners.get(group(e.type,capture))||[])fn(e)},
   dispatchEvent(e){send(this,e.type)}
  });
 }
 return nodes.get(id);
}
const document=$('document'),form=$('docEditor'),entry=$('entry'),editor=$('editor');
document.body={classList:{contains:()=>false}};
const level={name:'level',checked:true,value:'普通'};
entry.querySelector=()=>level;entry.contains=n=>n===level;
document.querySelector=()=>level;
$('docBody').dataset.doc='body';$('docTitle').dataset.doc='title';
function send(target,type,more={}){
 let stopped=false;
 const e={target,type,stopPropagation(){stopped=true},...more};
 const root=target.dataset.doc?form:entry;
 document.fire(e,true);
 if(stopped)return;
 editor.fire(e,true);root.fire(e,true);target.fire(e,true);root.fire(e,false);root['on'+type]?.(e);document.fire(e,false);
}
const shifts=[];
const scope={document,$,Event,editor,current:null,before:null,typing:null,field:()=>null,paint(){},put(){},
 list:()=>[[0,100]],textMarks:{edit:(_,old,next,style,selection)=>shifts.push([old,next,...selection])},
 window:{letterPeers:{changed:()=>peers++}},
 requestAnimationFrame:fn=>later(fn,16),cancelAnimationFrame:id=>timers.delete(id),
 setTimeout:later,clearTimeout:id=>timers.delete(id),
 letterCenter:$('letterCenter'),revision:0,storeTimer:null,stamp:0,unwritten:false,saveTimer:null,
 projectUI:{active:false},ids:['body','subject'],blocks:[],KEY:'letter',formatUI:{collect:d=>d},
 form,controls:[$('docTitle'),$('docBody')],names:[],rows:[],kind:'公告',active:()=>true,
 special:null,brandEditor:{get(){}},dispatchEditor:{get(){}},api:{normalize:d=>d},draftKey:()=>'doc',
 photoDrafts:{large:()=>false,saveText:(kind,key,raw)=>writes.push(JSON.parse(raw))},
 render:()=>paints.push(scope.getDraft()),renderDoc:()=>paints.push(scope.get())};
vm.createContext(scope);
vm.runInContext([
 part('preview','function createLivePreview(','function notify('),
 part('preview','let checkedLevel;','const model='),
 part('marks-ui',"editor.addEventListener('beforeinput'","document.addEventListener('keydown'"),
 part('editor','let savedRevision=','function resumeLetter('),
 part('editor','function changed(e)',"document.addEventListener('visibilitychange'"),
 part('project-editor',' function get(){',' function write(d)'),
 part('project-editor',' function flush(){',' function canSwitch()'),
 part('project-editor',' function changedDoc(',' form.onchange=')
].join('\n'),scope);
const input=(el,value,more)=>{el.value=value;send(el,'input',more)};
const begin=el=>send(el,'compositionstart');
function mark(el,text){
 send(el,'beforeinput',{isComposing:true});
 input(el,text,{isComposing:true,inputType:'insertCompositionText'});
 el.selectionStart=el.selectionEnd=text.length;
}
const end=(el,data)=>send(el,'compositionend',{data});
for(const project of [false,true]){
 const field=$(project?'docBody':'body'),title=$(project?'docTitle':'subject');
 const read=project?scope.get:scope.getDraft,key=project?'title':'subject';
 const count=()=>project?scope.stamp:scope.revision;
 if(project)scope.window.webkit={messageHandlers:{letterDesktop:{}}};
 const prefix='左😀e\u0301',suffix='右',original=prefix+'原文'+suffix,final=prefix+'家'+suffix;
 input(title,'甲');input(field,original);
 const before=[count(),peers],p=paints.length,s=writes.length;
 let received=0;
 field.addEventListener('input',()=>received++,true);
 begin(field);mark(field,prefix+'j'+suffix);mark(field,prefix+'jia'+suffix);
 send(field,'change');clock(349);
 assert.equal(writes.length,s);assert.equal(paints.length,p+1);
 assert.equal(paints.at(-1).body,original);
 clock(1);assert.equal(writes.length,s+1);assert.equal(writes.at(-1).body,original);
 clock(200);assert.deepEqual([count(),peers],before);
 assert.equal(read().body,original);assert.equal(received,2,'native input listeners still run');
 // Cancel with a redundant final input, no write or revision.
 field.value=original;end(field,'');send(field,'input',{inputType:'insertFromComposition'});clock(400);
 assert.deepEqual([count(),peers],before);assert.equal(writes.length,s+1);
 // The last candidate may be delivered as composing input only.
 scope.current={el:field};field.selectionStart=prefix.length;field.selectionEnd=prefix.length+2;
 begin(field);mark(field,prefix+'jia'+suffix);mark(field,final);end(field,'家');
 clock(16);assert.equal(paints.at(-1).body,final);clock(350);
 assert.deepEqual(shifts.splice(0),[[original,final,prefix.length,prefix.length+2]]);
 scope.current=null;
 assert.equal(count(),before[0]+1);assert.equal(writes.length,s+2);assert.equal(writes.at(-1).body,final);
 // Title and body are independent. An older title save cannot read preedit.
 input(title,'新标题');begin(field);mark(field,'pin');clock(400);
 assert.equal(writes.at(-1)[key],'新标题');assert.equal(writes.at(-1).body,final);
 send(field,'focusout');assert.equal(read().body,final);
 begin(title);mark(title,'ti');clock(400);assert.equal(read()[key],'新标题');
 title.value='标题确认';end(title,'标题确认');send(title,'focusout');clock(400);
 assert.equal(writes.at(-1)[key],'标题确认');
 // Empty end data with delayed DOM value must still reach the preview.
 begin(field);mark(field,'wan');end(field,'');field.value='晚到';clock(400);
 assert.equal(paints.at(-1).body,'晚到');assert.equal(writes.at(-1).body,'晚到');
 const confirmed=count();
 begin(field);mark(field,'wan');field.value='已确认';end(field,'已确认');send(field,'input');clock(400);
 assert.equal(count(),confirmed+1);assert.equal(writes.at(-1).body,'已确认');
 const stable=count();
 begin(field);mark(field,'old');end(field,'旧');
 vm.runInContext('previewSync.reset()',scope);field.value='另一稿';clock(400);
 assert.equal(count(),stable);assert.equal(read().body,'另一稿');
 input(field,'普通输入');clock(400);assert.equal(writes.at(-1).body,'普通输入');
 // Exercise the Mac path on both forms. Begin the second composition
 // before the first one's deferred commit can fire.
 scope.window.webkit={messageHandlers:{letterDesktop:{}}};scope.bodyPlan=null;
 const enter=(word,pin)=>{
  begin(field);mark(field,pin);mark(field,word);end(field,word.at(-1));
 };
 const beforePair=count();
 enter('工程','gong');enter('工程部','工程bu');clock(400);
 assert.equal(count(),beforePair+2);assert.equal(read().body,'工程部');
 assert.equal(writes.at(-1).body,'工程部');assert.equal(paints.at(-1).body,'工程部');
 const history=(type,value)=>{
  send(field,'beforeinput',{isComposing:false,inputType:type});
  input(field,value,{isComposing:false,inputType:type});
 };
 history('historyUndo','工程');clock(400);assert.equal(writes.at(-1).body,'工程');
 history('historyRedo','工程部');clock(400);assert.equal(writes.at(-1).body,'工程部');
 // A cancelled history request and a marked edit do not commit preedit.
 const priorHistory=count();
 begin(field);mark(field,'工程部pin');
 send(field,'beforeinput',{isComposing:false,inputType:'historyUndo'});
 input(field,'工程部pi',{isComposing:true,inputType:'historyUndo'});
 send(field,'focusout');clock(400);
 assert.equal(count(),priorHistory);assert.equal(field.value,'工程部');
 // A non-composing history input wins even if focus leaves before end.
 for(const [type,next] of [['historyUndo','工程'],['historyRedo','工程部']]){
  input(field,type==='historyUndo'?'工程部':'工程');clock(400);
  const n=count();
  begin(field);mark(field,field.value+'pin');history(type,next);
  send(field,'focusout');clock(400);
  assert.equal(count(),n+1,type);assert.equal(read().body,next,type);
  assert.equal(paints.at(-1).body,next);assert.equal(writes.at(-1).body,next);
 }
 // Switch before compositionend or after it but before the final input.
 // Letter and project forms restore their controls on opposite sides of reset.
 for(const waiting of [false,true]){
  input(field,'原稿正文');clock(400);
  begin(field);mark(field,'原稿正文pin');
  if(waiting){field.value='原稿正文拼';end(field,'拼')}
  const activity=()=>[count(),peers,writes.length,paints.length],old=activity();
  if(project)vm.runInContext('previewSync.reset()',scope);
  field.value='另一份稿';
  if(!project)vm.runInContext('previewSync.reset()',scope);
  assert.equal(read().body,'另一份稿');
  send(field,'focusin');
  if(!waiting){
   mark(field,'原稿正文pin');assert.equal(field.value,'另一份稿');
   field.value='原稿正文拼';end(field,'拼');assert.equal(field.value,'另一份稿');
  }
  const late=()=>input(field,'原稿正文拼',{inputType:'insertFromComposition',isComposing:false,data:'拼'});
  late();clock(400);
  assert.equal(field.value,'另一份稿');assert.deepEqual(activity(),old);
  if(project){
   // A saved project draft can finish restoring after the first render.
   field.value='恢复的稿';assert.equal(read().body,'恢复的稿');
   late();assert.equal(field.value,'恢复的稿');
  }
  input(field,'新稿',{inputType:'insertText'});late();clock(400);
  assert.equal(read().body,'新稿');assert.equal(writes.at(-1).body,'新稿');
  assert.deepEqual(activity(),old.map(n=>n+1));
  enter('新稿件','新稿jian');clock(400);
  assert.equal(writes.at(-1).body,'新稿件');assert.deepEqual(activity(),old.map(n=>n+2));
 }
}
console.log('PASS letter and project IME: queued paint/save, selection, cancel, title, final input, consecutive commits, undo/redo, late events after switch');
