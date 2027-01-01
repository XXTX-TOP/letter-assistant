// One deterministic browser-event trace. Real DOM and input-to-preview timing are separate hosted checks.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf-8');
const editor=read('editor'),preview=read('preview');
function between(text,a,b){
 const lo=text.indexOf(a),hi=text.indexOf(b,lo);
 assert.ok(lo>=0&&hi>lo);return text.slice(lo,hi);
}
let now=0,id=0;
const frames=new Map(),delays=new Map(),values=[],fields={};
const clear=id=>{delays.delete(id);frames.delete(id)};
const frame=()=>{for(const [k,fn] of [...frames]){clear(k);fn()}};
function el(key){
 const callbacks={};
 return {id:key,name:'',value:'',isConnected:true,closest:()=>null,matches:()=>key==='body',
  addEventListener(type,f){(callbacks[type]??=[]).push(f)},
  send(type,target,detail){for(const action of callbacks[type]||[])action({type,target,...detail})},
  dispatchEvent(ev){fields.entry.send(ev.type,this)}};
}
const $=key=>fields[key]??=el(key);
const clock=ms=>{
 now+=ms;
 for(const [k,{at,fn}] of [...delays])if(at<=now&&delays.has(k)){clear(k);fn()}
};
const sandbox={$,window:el('window'),document:{...el('document'),hidden:false,body:{classList:{contains:()=>false}}},
 Event,letterCenter:el('letterCenter'),revision:0,storeTimer:null,renderTimer:null,projectUI:{active:false},
 requestAnimationFrame:fn=>{frames.set(++id,fn);return id},cancelAnimationFrame:clear,
 setTimeout:(fn,ms)=>{delays.set(++id,{fn,at:now+ms});return id},clearTimeout:clear,
 render:()=>values.push($('body').value),remember:()=>{throw Error('unexpected save tick')}};
const queue=preview.includes('function createLivePreview(')?between(preview,'function createLivePreview(','function notify('):'';
vm.runInNewContext(queue+'\n'+between(editor,'function changed(e)',"for(const ev of ['click','keyup'])"),sandbox);
const area=$('body'),send=t=>$('entry').send(t,area),input=v=>{area.value=v;send('input')};
input('甲');frame();
send('compositionstart');input('jia');frame();
area.value='甲方';send('compositionend');clock(1);frame();
const composition=values.at(-1);
input('比较一');clock(30);input('比较二');clock(30);input('比较三');clock(30);
const timer=values.at(-1);
console.log(JSON.stringify({composition,timer}));
assert.equal(composition,'甲方','final Chinese value without another input event');
assert.equal(timer,'比较三','a stalled frame must not leave a stale preview during continuous typing');
frame();
const count=values.length;
input('一');input('一二');input('一二三');frame();
assert.deepEqual(values.slice(count),['一二三'],'show the newest change once in a frame');
send('compositionstart');area.value='完整';send('compositionend');send('input');
const rev=sandbox.revision;clock(1);frame();send('change');frame();
assert.equal(sandbox.revision,rev,'final input and compositionend must not double-save');
assert.equal(values.at(-1),'完整');
area.value='粘贴修正';send('change');frame();assert.equal(values.at(-1),'粘贴修正');
input('旧稿');
const stale=[...frames.values()];
vm.runInNewContext('previewSync.reset()',sandbox);
area.value='新稿';input('新稿');
stale.forEach(f=>f());
assert.equal(values.at(-1),'粘贴修正','ignore a cancelled callback even if delivered late');
frame();clock(90);assert.equal(values.at(-1),'新稿');
assert.deepEqual([...frames],[]);
assert.equal(delays.size,1,'only the ordinary draft timer should be left');
// EventTarget deliberately does not recognize oncompositionstart/end properties.
// Mirror a browser where the last committed characters arrive only on compositionend.
const sync=vm.runInNewContext('previewSync',sandbox);
// Small committed edits on Mac can use an earlier turn, at most one advance per
// frame. Retiring a frame, switching drafts, and stale timer callbacks must
// never consume or repaint a newer ticket.
{
 const delivered=[],put=value=>delivered.push(value);
 sync.request(put,'甲',true);sync.request(put,'乙',true);
 const late=[...frames.values()][0];
 assert.equal(delivered.length,0,'synchronous work inside input');
 clock(0);assert.deepEqual(delivered,['乙']);
 sync.request(put,'丙',true);clock(0);assert.deepEqual(delivered,['乙']);
 frame();assert.deepEqual(delivered,['乙','丙']);
 sync.request(put,'丁',true);clock(0);
 sync.request(put,'作废',true);sync.reset();
 sync.request(put,'新稿',true);late();clock(0);frame();
 assert.deepEqual(delivered,['乙','丙','丁','新稿']);
 sync.request(put,'旧稿',true);
 const timer=[...delays.values()].find(d=>d.at===now).fn;
 sync.reset();sync.request(put,'保留');
 timer();clock(63);assert.equal(delivered.at(-1),'新稿');
 clock(1);assert.equal(delivered.at(-1),'保留');
 assert.equal(frames.size,0);assert.equal(delays.size,1);
}

// Some WebKit commits provide only an isComposing input followed by
// compositionend, others omit the final input. Both present the last value
// once. Changing documents invalidates even a queued completion.
{
 sandbox.window.webkit={messageHandlers:{letterDesktop:{}}};
 sandbox.bodyPlan={plainKey:'plain',source:area.value};
 const native={type:'input',isTrusted:true,target:$('docBody'),inputType:'insertText',data:'例'};
 assert.equal(sync.promptInput(native),true);
 for(const variant of [{isTrusted:false},{target:$('docTitle')},{inputType:'insertFromPaste'},{inputType:'historyUndo'},
                       {isComposing:true},{data:'整段替换'},{type:'change'}])
  assert.equal(sync.promptInput({...native,...variant}),false);
 // Some Mac corrections and the change-event repair supply only an input
 // event. Never advance a paste, undo, line break, or unconfirmed candidate.
 const plain={type:'input',target:area};
 sandbox.bodyPlan.source='开头正文末尾';
 const hint=(s,extra={})=>{area.value=s;return sync.promptInput({...plain,...extra})};
 assert.equal(hint('开头改文末尾'),true);
 assert.equal(hint('开头正文末'),true);
 assert.equal(hint('开头正文末😀'),true);
 assert.equal(hint('开头正文末',{isTrusted:true,inputType:'deleteContentBackward'}),true);
 assert.equal(hint('开头改文末尾',{inputType:'insertReplacementText',isTrusted:true}),true);
 for(const bad of ['改头正文末改','开头正文末尾','开头大段变化末尾','开头正\n文末尾'])
  assert.equal(hint(bad),false);
 for(const inputType of ['historyUndo','insertFromPaste','deleteByCut'])
  assert.equal(hint('开头改文末尾',{inputType,isTrusted:true}),false);
 send('compositionstart');
 assert.equal(hint('开头改文末尾'),false);
 area.value=sandbox.bodyPlan.source;
 send('compositionend');clock(0);frame();
 const updates=values.length;
 input('开头改文末尾');clock(0);frame();
 assert.deepEqual(values.slice(updates),['开头改文末尾']);
 sandbox.bodyPlan.source=area.value;
 const composing=v=>{area.value=v;$('entry').send('input',area,{isComposing:true})};
 const start=values.length;
 send('compositionstart');composing('jia');clock(0);
 assert.equal(values.length,start);
 composing('家');send('compositionend');
 const stamped=sandbox.revision;
 clock(0);assert.equal(values.at(-1),'家');
 frame();assert.equal(values.length,start+1);assert.equal(sandbox.revision,stamped);
 send('compositionstart');composing('han');area.value='函';send('compositionend');
 clock(0);assert.equal(values.at(-1),'函');frame();
 assert.equal(values.length,start+2);assert.equal(sandbox.revision,stamped+2);
 send('compositionstart');composing('old');send('compositionend');
 sync.reset();area.value='下份';clock(0);frame();
 assert.equal(values.length,start+2,'stale native completion');
 // A large text replacement without editing metadata must not scan the
 // entire field in the input listener. The frame and timeout still own
 // exactly one paint. Native deletes and Chinese confirmations stay prompt.
 const startText='合成段落。\n'.repeat(550),lengthy=startText+'正文';
 sandbox.bodyPlan.source=lengthy;
 const standalone={id:'body',get value(){throw Error('unnecessary long input read')}};
 assert.equal(sync.promptInput({type:'input',target:standalone}),false);
 assert.equal(hint(lengthy.slice(0,-1),{inputType:'deleteContentBackward',isTrusted:true}),true);
 assert.equal(hint(lengthy+'甲',{inputType:'insertText',data:'甲',isTrusted:true}),true);
 let count=values.length;
 input(lengthy+'乙');input(lengthy+'丙');clock(0);
 assert.equal(values.length,count);
 frame();assert.deepEqual(values.slice(count),[lengthy+'丙']);
 input(lengthy+'丁');clock(63);assert.equal(values.length,count+1);
 clock(1);frame();assert.deepEqual(values.slice(count+1),[lengthy+'丁']);
 send('compositionstart');
 area.value=lengthy+'复';send('compositionend');clock(0);
 assert.equal(values.at(-1),lengthy+'复');frame();clock(65);
 assert.equal(values.length,count+3);
 // A native short tail confirmation can advance a long letter or template.
 // A repeated write in the same frame must still wait for that frame.
 for(const id of ['body','docBody']){
  const field={id,value:lengthy+'设备'},e={target:field,type:'input'},out=[];
  sandbox.letterFormFields={confirmedTail:event=>event===e};
  assert.equal(sync.promptInput({...e}),false);
  assert.equal(sync.promptInput({...e,isComposing:true}),false);
  sync.request(()=>out.push(field.value),id,sync.promptInput(e),e);
  clock(0);assert.deepEqual(out,[lengthy+'设备']);
  field.value+='台';
  sync.request(()=>out.push(field.value),id,sync.promptInput(e),e);
  field.value+='账';clock(0);assert.equal(out.length,1);
  frame();clock(65);assert.deepEqual(out,[lengthy+'设备',lengthy+'设备台账']);
  delete sandbox.letterFormFields;
 }
 // Refocusing before the repair task must not record unpainted text as
 // already seen. No trailing input/change or second keystroke is supplied.
 send('compositionstart');composing('zui');frame();
 area.value='最后一字';send('compositionend');
 const lastRevision=sandbox.revision;
 const beforeLeave=values.length;
 send('focusout');send('focusin');
 assert.equal(values.length,beforeLeave,'focus changes must not lay out the whole draft synchronously');
 clock(0);frame();clock(65);
 assert.equal(values.at(-1),'最后一字','focus returned before the missing input was repaired');
 assert.equal(values.length,beforeLeave+1,'one paint after focus returns');
 assert.equal(sandbox.revision,lastRevision+1,'one repaired edit');
 // Undo owns the field even when the confirmation timer is still queued.
 send('compositionstart');composing('最后一字he');
 area.value='最后一字核';send('compositionend');
 const beforeUndo=sandbox.revision;
 area.value='最后一字';$('entry').send('input',area,{inputType:'historyUndo',isTrusted:true});
 clock(0);frame();clock(65);
 assert.equal(sandbox.revision,beforeUndo+1);assert.equal(values.at(-1),'最后一字');
 send('compositionstart');composing('qie');frame();
 area.value='切换前已确认';send('compositionend');
 const oldRevision=sandbox.revision;
 send('focusout');
 assert.equal(sandbox.revision,oldRevision+1,'edit visible to the save guard before leaving');
 const priorFrames=[...frames.values()];
 sync.reset();input('新文稿');const newRevision=sandbox.revision;
 for(const cb of priorFrames)cb();
 clock(0);frame();clock(65);
 assert.equal(sandbox.revision,newRevision);assert.equal(values.at(-1),'新文稿');
 // A new composition in the same field must not consume the previous timer.
 send('compositionstart');area.value='第一段';send('compositionend');
 send('compositionstart');const second=sandbox.revision;
 area.value='第一段pin';clock(0);
 assert.equal(sandbox.revision,second,'no synthetic input for the new marked candidate');
 area.value='第一段拼';send('compositionend');send('input');send('focusout');
 clock(0);frame();clock(65);
 assert.equal(sandbox.revision,second+1);assert.equal(values.at(-1),'第一段拼');
 // Some hosts settle the textarea only after dispatching compositionend.
 // A focus change must not consume the sole next-turn check.
 send('compositionstart');composing('wan');frame();send('compositionend');
 send('focusout');area.value='晚到的确认';clock(0);frame();clock(65);
 assert.equal(values.at(-1),'晚到的确认','read the settled DOM even after blur');
 // Native focus can leave without an end event when the user cancels.
 // Do not manufacture an edit or keep later ordinary typing marked.
 send('focusin');send('compositionstart');const cancelled=sandbox.revision;
 send('focusout');send('focusin');
 assert.equal(sandbox.revision,cancelled);
 assert.equal(sync.promptInput({...native,target:area}),true,'abandoned composition must not disable subsequent quick typing');
 delete sandbox.window.webkit;delete sandbox.bodyPlan;
}
const structured=Object.assign(new EventTarget(),{value:'',isConnected:true}),committed=[];
sync.field(structured,()=>assert.fail('obsolete binding'));
sync.field(structured,()=>committed.push(structured.value));
const fire=type=>structured.dispatchEvent(new Event(type));
fire('compositionstart');structured.value='he';structured.oninput(new Event('input'));
assert.equal(sync.composing(structured),true);
assert.deepEqual(committed,[]);
structured.value='合成园区';fire('compositionend');
assert.deepEqual(committed,['合成园区']);
fire('compositionstart');sync.reset();structured.value='换稿';fire('compositionend');
assert.deepEqual(committed,['合成园区']);
structured.value='拼';structured.oninput({isComposing:true});fire('compositionend');
assert.deepEqual(committed,['合成园区','拼']);
fire('compositionstart');structured.isConnected=false;fire('compositionend');
assert.deepEqual(committed,['合成园区','拼']);
// Model both ends of the same trusted input dispatch. A posted microtask
// cannot spend an extra frame or survive a new edit, blur or document swap.
{
 sync.reset();
 const tasks=[],listeners=new Set(),paints=values.length;
 sandbox.window.webkit={messageHandlers:{letterDesktop:{}}};
 sandbox.document.activeElement=area;
 sandbox.queueMicrotask=fn=>tasks.push(fn);
 sandbox.window.addEventListener=(name,fn)=>{assert.equal(name,'input');listeners.add(fn)};
 sandbox.window.removeEventListener=(name,fn)=>{assert.equal(name,'input');listeners.delete(fn)};
 const commit=(data,extra={})=>{
  sandbox.bodyPlan={plainKey:'ok',source:area.value};
  area.value+=data;
  const e={type:'input',target:area,isTrusted:true,inputType:'insertText',data,...extra};
  sandbox.changed(e);
  return e;
 };
 const bubble=e=>[...listeners].forEach(fn=>fn(e));
 const drain=()=>tasks.splice(0).forEach(fn=>fn());
 const once=commit('甲');
 assert.equal(listeners.size,1,'wait for the actual input to finish bubbling');
 bubble({...once});assert.equal(tasks.length,0,'a different event cannot trigger this ticket');
 bubble(once);assert.equal(tasks.length,1);assert.equal(values.length,paints);
 drain();assert.equal(listeners.size,0);assert.equal(values.at(-1),area.value);
 bubble(commit('乙'));drain();clock(0);
 assert.equal(values.length,paints+1,'one early update at most');
 frame();assert.equal(values.length,paints+2);assert.equal(values.at(-1),area.value);
 const old=commit('丙');bubble(old);sync.reset();
 assert.equal(listeners.size,0);
 const fresh=commit('丁');
 drain();assert.equal(values.length,paints+2,'stale microtask ignored');
 bubble(fresh);drain();assert.equal(values.length,paints+3);frame();
 bubble(commit('戊'));commit('己');drain();
 assert.equal(values.length,paints+3,'no advance for a coalesced change');
 clock(0);frame();assert.equal(values.at(-1),area.value);
 const before=values.length;
 commit('例');clock(0);frame();
 assert.equal(values.length,before+1,'stopped propagation keeps the original timer');
 assert.equal(listeners.size,0);
 bubble(commit('甲'));sandbox.document.activeElement=null;drain();
 assert.equal(values.length,before+1,'blur before delivery');
 frame();assert.equal(values.at(-1),area.value);
 sandbox.document.activeElement=area;
 bubble(commit('乙'));send('compositionstart');drain();
 assert.equal(values.length,before+2,'new marked session cannot be advanced');
 sync.reset();send('compositionend');clock(0);frame();
 for(const extra of [{isTrusted:false},{inputType:'insertFromPaste'},{inputType:'historyUndo'},
                     {inputType:'insertCompositionText'},{inputType:'insertReplacementText'},{inputType:''}]){
  commit('文',extra);assert.equal(listeners.size,0);frame();
 }
 for(const text of ['测试用','\r','\n','甲\n']){
  commit(text);assert.equal(listeners.size,0);frame();
 }
 delete sandbox.window.webkit;
 commit('页');assert.equal(listeners.size,0,'ordinary browser keeps frame coalescing');frame();
 // With no bubbling, a short browser insertion can use the timer alone.
 sync.reset();area.value='合成小稿';sandbox.document.activeElement=area;
 const web=values.length;
 commit('甲');assert.equal(values.length,web,'no layout in the input listener');
 assert.equal(listeners.size,0);
 clock(0);assert.equal(values.length,web+1,'ready in the next task before the first frame');
 assert.equal(values.at(-1),area.value);
 commit('乙');clock(0);assert.equal(values.length,web+1,'one early paint at most between frames');
 frame();assert.equal(values.length,web+2);assert.equal(values.at(-1),area.value);
 commit('丙');commit('丁');clock(0);
 assert.equal(values.length,web+2,'a coalesced ticket is no longer a single known insert');
 clock(63);assert.equal(values.length,web+2);
 clock(1);assert.equal(values.at(-1),area.value,'the first 64ms deadline still applies');frame();
 const after=values.length;
 commit('旧');const lateTasks=[...delays.values()].filter(t=>t.at===now).map(t=>t.fn);
 assert.equal(lateTasks.length,1);sync.reset();area.value='切稿';
 lateTasks.forEach(fn=>fn());frame();assert.equal(values.length,after);
 commit('字');sandbox.document.activeElement=null;clock(0);assert.equal(values.length,after);
 frame();assert.equal(values.at(-1),area.value);sandbox.document.activeElement=area;
 commit('字');area.isConnected=false;clock(0);assert.equal(values.length,after+1);
 area.isConnected=true;frame();
 commit('先');send('compositionstart');clock(0);
 assert.equal(values.length,after+2,'no advancement during a new IME session');
 sync.reset();send('compositionend');clock(0);frame();
 for(const extra of [{isTrusted:false},{inputType:'insertFromPaste'},{inputType:'historyUndo'},
                     {inputType:'insertCompositionText'},{inputType:'insertReplacementText'},{inputType:''}]){
  const n=values.length;commit('文',extra);clock(0);assert.equal(values.length,n);frame();
 }
 for(const text of ['三字词','\r','\n','甲\n']){
  const n=values.length;commit(text);clock(0);assert.equal(values.length,n);frame();
 }
 area.value='长'.repeat(2048);const large=values.length;
 commit('字');clock(0);assert.equal(values.length,large);frame();
 assert.equal(values.at(-1),area.value);
 // Real browser commits bubble. Completion must retain its earlier slot;
 // neither hook may keep an input or its field alive after retirement.
 {
  sync.reset();area.value='复查';
  const document=sandbox.document,tail=new Set();
  const add=document.addEventListener,remove=document.removeEventListener;
  document.addEventListener=(name,fn)=>{assert.equal(name,'input');tail.add(fn)};
  document.removeEventListener=(name,fn)=>{assert.equal(name,'input');tail.delete(fn)};
  const next=text=>commit(text,{bubbles:true});
  const through=e=>{for(const fn of [...tail])fn(e)};
  const first=next('台'),base=values.length;
  assert.equal(tail.size,1);assert.equal(listeners.size,0);
  through({...first});assert.equal(tail.size,1);
  const hint=()=>tasks.push(()=>assert.equal(values.length,base,'hint first'));
  listeners.add(hint);through(first);bubble(first);listeners.delete(hint);
  assert.equal(tail.size,0);assert.equal(tasks.length,2);
  drain();assert.equal(listeners.size,0);assert.equal(values.at(-1),'复查台');
  const again=next('账');through(again);bubble(again);drain();clock(0);
  assert.equal(values.length,base+1);frame();assert.equal(values.at(-1),'复查台账');
  next('。');const stopped=[...tail];clock(0);assert.equal(tail.size,0);
  for(const fn of stopped)fn(first);
  assert.equal(listeners.size,0);frame();
  const stale=next('甲');through(stale);bubble(stale);
  const before=values.length;sync.reset();area.value='新稿';drain();clock(64);frame();
  assert.equal(values.length,before);assert.equal(listeners.size+tail.size,0);
  const merged=next('乙');through(merged);bubble(merged);next('丙');
  drain();clock(0);assert.equal(values.length,before);assert.equal(listeners.size+tail.size,0);
  frame();assert.equal(values.at(-1),'新稿乙丙');
  const ime=next('丁');through(ime);bubble(ime);send('compositionstart');
  drain();clock(0);assert.equal(values.length,before+1);assert.equal(listeners.size+tail.size,0);
  sync.reset();send('compositionend');clock(0);frame();
  // Long plain bodies use the bubbling checkpoint only. Never schedule
  // a second timer or turn paste/undo/preedit into a committed insertion.
  const long='甲项\n'.repeat(900)+'现场检查水';
  area.value=long;
  const replace=(extra={})=>{
   sandbox.bodyPlan={plainKey:'ok',source:area.value};
   area.value=area.value.slice(0,-1)+'电';
   area.selectionEnd=area.selectionStart=area.value.length;
   const e={type:'input',target:area,isTrusted:true,inputType:'insertText',data:'电',bubbles:true,...extra};
   sandbox.changed(e);through(e);bubble(e);
  };
  const delivered=values.length;
  replace();clock(0);assert.equal(values.length,delivered);
  drain();assert.equal(values.length,delivered+1,'committed long replacement ahead of its frame');
  assert.equal(values.at(-1),area.value);frame();assert.equal(values.length,delivered+1);
  area.selectionEnd=area.selectionStart=area.value.length+1;
  const grow=next('表');through(grow);bubble(grow);drain();
  assert.equal(values.length,delivered+2);frame();
  for(const extra of [{isTrusted:false},{inputType:'insertFromPaste'},{inputType:'historyUndo'},
                      {isComposing:true},{inputType:''},{bubbles:false}]){
   area.value=long;
   const n=values.length;replace(extra);drain();clock(0);
   assert.equal(values.length,n,'preserve long coalescing for '+JSON.stringify(extra));frame();
  }
  area.value=long;const retired=values.length;
  replace();send('compositionstart');drain();assert.equal(values.length,retired);
  sync.reset();send('compositionend');clock(0);frame();
  area.value=long;const detached=values.length;
  replace();sync.reset();area.value='新稿';drain();frame();
  assert.equal(values.length,detached,'document swap must cancel the long hint');
  assert.equal(listeners.size+tail.size,0);
  document.addEventListener=add;document.removeEventListener=remove;
 }
 area.value='短稿';sync.reset();
 sandbox.window.webkit={messageHandlers:{letterDesktop:{}}};
 const detached=values.length;
 bubble(commit('切'));area.isConnected=false;drain();area.isConnected=true;
 assert.equal(values.length,detached,'removed field cannot advance a paint');
 frame();assert.equal(values.at(-1),area.value);
 delete sandbox.queueMicrotask;
 commit('稿');assert.equal(listeners.size,0);clock(0);frame();
 assert.equal(values.at(-1),area.value,'missing microtask API keeps the original fallback');
 delete sandbox.window.webkit;
}
console.log('PASS latest value, Chinese commit, stalled frames, coalesced writes, document replacement');
