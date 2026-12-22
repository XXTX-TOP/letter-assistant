// One deterministic browser-event trace. Real DOM and input-to-preview timing are separate hosted checks.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf-8');
const editor=read('editor'),preview=read('preview');
function between(text,a,b){
 const lo=text.indexOf(a),hi=text.indexOf(b,lo);
 assert.ok(lo>=0&&hi>lo);return text.slice(lo,hi);
}
// Checkpoints are UTF-16 positions in raw, untrimmed text. A matched
// suffix or a moved caret cannot make a changed prefix eligible for reuse.
{
 const checkpoint=vm.runInNewContext(between(preview,'function equalPrefix(','// The cursor offset is not part')+'\nresumePoint');
 const source='复核𠮷\n　重复\n重复\n尾段',points=['　重复','重复\n尾','尾段'].map((s,index)=>({index:index+1,offset:source.indexOf(s)}));
 const plan={source,points};
 assert.equal(checkpoint(plan,source+'甲'),points[2]);
 assert.equal(checkpoint(plan,source+'甲',3),points[1]);
 assert.equal(checkpoint(plan,source.replace('𠮷','𠮶')),undefined);
 assert.equal(checkpoint(plan,source.replace('　',' ')),points[0]);
 assert.equal(checkpoint(plan,source.slice(0,points[1].offset-1)),points[0]);
 assert.equal(checkpoint(plan,source.replace('\n重复\n','\n重核\n')),points[1]);
}
let now=0,id=0;
const frames=new Map(),delays=new Map(),values=[],fields={};
const clear=id=>{delays.delete(id);frames.delete(id)};
const frame=()=>{for(const [k,fn] of [...frames]){clear(k);fn()}};
function el(key){
 const callbacks={};
 return {id:key,name:'',value:'',isConnected:true,closest:()=>null,matches:()=>key==='body',
  addEventListener(type,f,capture=false){(callbacks[type]??=[]).push({f,capture})},
  send(type,target,detail,atTarget){
   const event={type,target,...detail},list=callbacks[type]||[];
   for(const {f,capture} of list)if(capture)f(event);
   if(atTarget?.()===false)return;
   for(const {f,capture} of list)if(!capture)f(event);
  },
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
 // A pending, matching composing input can paint before the timer.
 // An additional composing session, document switch or changing value
 // invalidates that queued opportunity without discarding the final input.
 const micro=[];
 sandbox.queueMicrotask=fn=>micro.push(fn);
 const runMicro=()=>{while(micro.length)micro.shift()()};
 const startCommit=values.length;
 send('compositionstart');composing('已确认');
 $('entry').send('compositionend',area,null,()=>{
  runMicro();
  assert.equal(values.length,startCommit,'no render at a capture-phase checkpoint');
 });
 assert.equal(values.length,startCommit);
 assert.equal(micro.length,1);
 runMicro();assert.deepEqual(values.slice(startCommit),['已确认']);
 clock(0);frame();assert.equal(values.length,startCommit+1);
 send('compositionstart');composing('旧稿');send('compositionend');
 sync.reset();area.value='新稿';runMicro();clock(0);frame();
 assert.equal(values.length,startCommit+1);
 send('compositionstart');composing('候选');send('compositionend');
 send('compositionstart');composing('xia');runMicro();clock(0);
 assert.equal(values.length,startCommit+1);
 composing('下');send('compositionend');runMicro();clock(0);frame();
 assert.deepEqual(values.slice(startCommit),['已确认','下']);
 send('compositionstart');composing('临');send('compositionend');area.value='临时';
 runMicro();assert.equal(values.length,startCommit+2);
 clock(0);frame();assert.deepEqual(values.slice(startCommit),['已确认','下','临时']);
 send('compositionstart');composing('拦截');$('entry').send('compositionend',area,null,()=>false);
 runMicro();assert.equal(values.length,startCommit+3);
 clock(0);frame();assert.deepEqual(values.slice(startCommit),['已确认','下','临时','拦截']);
 delete sandbox.queueMicrotask;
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
// The previous completion timer may run just after the next burst starts.
// The scheduler must not read the long body a second time to decide priority.
{
 sync.reset();
 sandbox.window.webkit={messageHandlers:{letterDesktop:{}}};
 const root=$('entry'),old=area.value;
 const source='段'.repeat(38000);
 sandbox.bodyPlan={plainKey:'plain',source};
 let reads=0,value=source+'甲';
 Object.defineProperty(area,'value',{configurable:true,get(){reads++;return value}});
 root.send('input',area,{isTrusted:true,inputType:'insertText',data:'甲'});
 assert.equal(reads,1,'extra native body read before paint');
 value=source+'晚';
 clock(0);
 assert.equal(values.at(-1),value,'paint reused the earlier captured text');
 frame();
 const count=values.length;
 value='替换';
 root.send('input',area,{isTrusted:true,inputType:'insertText',data:'换'});
 clock(0);
 assert.equal(values.length,count,'large selection replacement advanced as a keystroke');
 frame();
 assert.equal(values.at(-1),value);
 Object.defineProperty(area,'value',{configurable:true,writable:true,value:old});
 sync.reset();
 delete sandbox.window.webkit;delete sandbox.bodyPlan;
}
// A verified Mac edit at the end of the input event can paint without
// waiting for a timer. A later input keeps the original frame budget.
{
 sync.reset();
 sandbox.window.webkit={messageHandlers:{letterDesktop:{}}};
 const micro=[],tick=()=>{while(micro.length)micro.shift()()};
 sandbox.queueMicrotask=cb=>micro.push(cb);
 const received=values.length,source='稿'.repeat(6400),root=$('entry');
 function typed(ch){
  sandbox.bodyPlan={plainKey:'plain',source};
  area.value=source+ch;
  root.send('input',area,{isTrusted:true,inputType:'insertText',data:ch});
 }
 typed('甲');
 assert.equal(values.length,received);
 tick();assert.deepEqual(values.slice(received),[source+'甲'],'waited for a later timer');
 typed('乙');tick();clock(0);
 assert.equal(values.length,received+1,'second advance before a frame');
 frame();assert.deepEqual(values.slice(received),[source+'甲',source+'乙']);
 typed('丙');sync.reset();tick();frame();clock(64);
 assert.equal(values.length,received+2,'stale microtask painted a replaced draft');
 typed('丁');typed('戊');tick();
 assert.equal(values.length,received+2,'superseded queue item painted');
 frame();assert.equal(values.at(-1),source+'戊');
 typed('己');root.send('compositionstart',area);tick();
 assert.equal(values.length,received+3,'new composition consumed an older priority hint');
 sync.reset();typed('庚');clock(63);assert.equal(values.length,received+3);
 clock(1);assert.equal(values.at(-1),source+'庚','stalled paint never recovered');
 tick();frame();assert.equal(values.length,received+4);
 typed('辛');sync.request(sandbox.render,'to');
 tick();assert.equal(values.length,received+4,'retargeted paint advanced');
 frame();assert.equal(values.length,received+5);
 // A project field uses the next task or frame, whichever arrives first.
 sync.reset();
 const notes=el('projectFields'),projectArea=$('docBody'),rendered=[];
 projectArea.matches=sel=>sel==='#docBody';
 sync.bind(notes,'#docBody');
 notes.addEventListener('input',event=>sync.request(()=>rendered.push(projectArea.value),'docBody',sync.promptInput(event)));
 const projectInput=text=>{
  projectArea.value=text;
  notes.send('input',projectArea,{isTrusted:true,inputType:'insertText',data:text.at(-1)});
 };
 projectInput('印');tick();assert.deepEqual(rendered,[],'project input laid out before event completion');
 clock(0);assert.deepEqual(rendered,['印']);frame();
 projectInput('印发');frame();tick();clock(64);
 assert.deepEqual(rendered,['印','印发'],'duplicate or missing project paint');
 projectInput('印发稿');sync.reset();tick();clock(0);frame();
 assert.deepEqual(rendered,['印','印发'],'stale notice after switching templates');
 sync.reset();delete sandbox.queueMicrotask;delete sandbox.window.webkit;delete sandbox.bodyPlan;
}
// The single page label needs no scroll or sheet geometry. Multiple
// pages still show the correct current page and retain the original label.
{
 const ui={pages:{textContent:''},desk:{},sheets:{children:[{get offsetHeight(){throw Error('unnecessary single-page layout')}}]}};
 const counter={document:sandbox.document,$:id=>ui[id]};
 vm.runInNewContext(between(preview,'function countPages(){','let viewFrame=')+'\ncountPages()',counter);
 assert.equal(ui.pages.textContent,'A4 · 1 页');
 ui.sheets.children=[{offsetHeight:978},{},{}];ui.desk={scrollTop:1700,clientHeight:700};
 counter.countPages();assert.equal(ui.pages.textContent,'A4 · 3 / 3 页');
}
console.log('PASS latest value, Chinese commit, stalled frames, coalesced writes, document replacement');
