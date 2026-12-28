// Node only. Run without flags against the integrated Mac completion stack.
// --bridge-only exercises the field contract before inline-completion consumes it.
// No browser, user drafts, storage, semantic model, or live AppKit events.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),docs=require('../src/project.js');
const isolated=process.argv[2]==='--bridge-only';
const names='phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy inline-completion context-completion mac-form-fields';
const code=execFileSync('python3',['-B','-c',[
 'from pathlib import Path','import sys','from completion_catalog import embed_completion',
 'print(embed_completion(chr(10).join(Path("src",n+".js").read_text(encoding="utf-8") for n in sys.argv[1].split()),Path(".")))'
].join('\n'),names],{cwd:root,encoding:'utf8',maxBuffer:3*1024*1024});
const host=new vm.Script(fs.readFileSync(path.join(root,'src/notice-editor.js'),'utf8')+'\n'+code+
 '\n;({makeNoticeEditor,local:letterContextCompletion,policy:letterCompletionPolicy})');
class Area{} class Input{}
function mount(kind){
 const other=kind!=='工作联系函',nodes=new Map(),messages=[],listeners=new Map(),timers=new Map(),controls=[];
 let serial=0,seq=0,session=null,model=0,calls=0,answer=null;
 const delay=f=>{timers.set(++serial,f);return serial};
 function drain(){
  for(let i=0;i<20&&timers.size;i++){const [k,f]=timers.entries().next().value;timers.delete(k);f()}
  assert.equal(timers.size,0);
 }
 const $=id=>nodes.get(id);
 function listen(type,f){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(f)}
 function fire(type,target,extra={}){
  for(const fn of listeners.get(type)||[])fn({type,target,isTrusted:true,button:0,detail:1,preventDefault(){},...extra});
 }
 function focus(el){
  const old=document.activeElement;if(old===el)return;
  document.activeElement=el;
  if(old)fire('focusout',old);
  if(el)fire('focusin',el);
 }
 const form={elements:controls,contains:e=>controls.includes(e),querySelector:q=>controls.find(e=>
  Object.entries(e.dataset).some(([k,v])=>q==='[data-'+k+'="'+v+'"]'))};
 nodes.set(other?'docEditor':'entry',form);
 function group(id){
  const box={hidden:false,children:[],contains:x=>x.parent===box||box.children.some(c=>c.contains?.(x)),
   append(...items){
    for(const child of items){
     child.parent=box;box.children.push(child);
     if(child.tagName==='TEXTAREA')nodes.set(child.id,child);
    }
   },
   replaceChildren(){this.children=[]},closest:()=>box};
  if(id)nodes.set(id,box);return box;
 }
 function field(id,opts={}){
  const multi=opts.multi||false;
  const el=Object.assign(multi?new Area():new Input(),{id,form,dataset:{},value:'',type:multi?'textarea':'text',
   tagName:multi?'TEXTAREA':'INPUT',maxLength:180,selectionStart:0,selectionEnd:0,tabIndex:0,isConnected:true,
   setAttribute(k,v){if(k==='data-meet')this.dataset.meet=v},
   closest(q){
    if(q.includes('[hidden]'))for(let p=this;p;p=p.parent)if(p.hidden)return p;
    return null;
   },
   matches:q=>q.startsWith(':disabled')?!!(el.disabled||el.readOnly):q.startsWith('textarea')&&['text','textarea','date'].includes(el.type),
   contains:x=>x===el,getClientRects:()=>el.closest('[hidden]')?[]:[{}],
   getBoundingClientRect:()=>({x:20,y:10,width:480,height:60}),focus:()=>focus(el),scrollIntoView(){},
   setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
   dispatchEvent(ev){
    fire(ev.type,this);
    if(ev.type==='input'||ev.type==='change'){
     if(this.commit)this.commit(ev);
     else if(ev.type==='input'){if(other)env.projectUI.stamp++;else env.revision++}
    }
    return true;
   }
  },opts);
  controls.push(el);if(id)nodes.set(id,el);return el;
 }
 const document={activeElement:null,addEventListener:listen,elementFromPoint:()=>document.hit||document.activeElement,
  body:{matches:()=>false,classList:{contains:()=>false}},documentElement:{matches:()=>false},
  querySelector:()=>null,querySelectorAll:()=>[],createElement:t=>t==='textarea'?field('',{multi:true,maxLength:-1}):group()};
 function postMessage(m){
  if(m.op==='open'){session=m.session;seq=0}
  messages.push(structuredClone(m));
 }
 const env={HTMLTextAreaElement:Area,HTMLInputElement:Input,Event,InputEvent:Event,document,$,crypto:require('node:crypto').webcrypto,
  addEventListener:(k,f)=>listen('window:'+k,f),innerWidth:900,innerHeight:700,MutationObserver:class{observe(){}},
  setTimeout:delay,clearTimeout:k=>timers.delete(k),clearInterval(){},requestAnimationFrame:delay,queueMicrotask:delay,
  webkit:{messageHandlers:{letterFormFields:{postMessage}}},previewSync:{read:e=>e.value,composing:e=>!!e?.marked,field:(el,fn)=>el.commit=fn},
  formatUI:{bodyStyled:()=>!!env.bodyStyled,fieldStyled:e=>!!e?.styled},photoDrafts:{checkWriter(){if(env.conflict)throw Error()}},
  projectDocs:docs,projectUI:{active:other,kind,stamp:0},revision:0,letterIdentity:Symbol(),pending:0,activeSaves:0,
  wordSession:{},letterGuide:{},filing:{},dispatchHub:{},notify:msg=>assert.fail(msg)};
 env.window=env;
 const {makeNoticeEditor,local,policy}=host.runInNewContext(env),bridge=env.letterFormFields,source=env.letterCompletion;
 // Measure the handoff without changing the tested field, draft or engine.
 env.letterCompletion=Object.freeze({...source,
  nativeFallback(){model++;return source.nativeFallback()},
  nativeContinuation(el,pos,room){
   calls++;
   if(answer)return answer;
   if(!isolated)return source.nativeContinuation(el,pos,room);
   const info=bridge.contextFor(el);
   return info&&local.suggest({...info,left:el.value.slice(Math.max(0,pos-640),pos),truncated:pos>640,room});
  }});
 const title=field(other?'docTitle':'subject',{multi:!other,dataset:other?{doc:'title'}:{}});
 function addBody(){return field(other?'docBody':'body',{multi:true,maxLength:50000,dataset:other?{doc:'body'}:{},parent:$('plainBody')})}
 function notice(parts){
  for(const name of ['topicWrap','titleMode','titleLabel','topicEnd','meetEdit','meetingNotice','meetParts','meetAgenda','meetRules','plainBody'])group(name);
  $('meetParts').append($('meetAgenda'),$('meetRules'));
  const topic=field('topicName',{parent:$('topicWrap')}),to=field('docTo',{dataset:{doc:'to'}});
  for(const id of ['meetIntro','meetWhen','meetCalendar','meetEarly','meetVenue','meetAttendees']){
   field(id,{multi:id==='meetIntro',type:id==='meetCalendar'?'date':id==='meetIntro'?'textarea':'text',
    maxLength:id==='meetEarly'?3:-1,parent:$('meetParts')});
  }
  const body=addBody(),editor=makeNoticeEditor({kind:()=>kind,changedDoc:()=>env.projectUI.stamp++});
  body.value=parts?docs.meetingNotice.compose(parts):'';
  editor.write({kind,title:title.value,body:body.value});
  const closing=field('',{dataset:{doc:'closing'},maxLength:300});
  return {topic,to,body,closing};
 }
 function click(el){
  focus(el);fire('click',el);drain();
  return bridge.owns(el);
 }
 function send(value,action='change',start=value.length,length=0){
  const before=session,ok=bridge.apply({session,seq:seq+1,value,start,length,action});
  if(ok&&session===before)seq++;return ok;
 }
 function type(el,text,expect){
  assert(click(el),kind+' not mounted '+el.id);
  const at=messages.length;assert(send(text),kind+' edit rejected '+el.id);drain();
  assert.equal(el.value,text,'unaccepted suggestion changed field');
  const offers=messages.slice(at).filter(m=>m.op==='suggest'&&(m.suffix||m.alternatives));
  assert(offers.length<=1);
  const m=offers[0];
  if(m){
   assert.equal(m.session,session);assert.equal(m.seq,seq);assert.equal(m.start,text.length);
   const list=m.alternatives||[m.suffix];
   assert(list.every(v=>policy.validSuffix(v)&&text.length+v.length<=messages.findLast(x=>x.op==='open').limit));
   if(m.ranked)assert(m.suffix&&m.suffix===list[0]);else assert(list.every(x=>x.startsWith(m.suffix)));
  }
  if(expect!==undefined)assert.equal(m?.suffix??'',expect,kind+' '+el.id+' '+text);
  return m;
 }
 return {env,$,messages,bridge,form,group,field,title,addBody,notice,focus,click,send,type,drain,fire,
  get calls(){return calls},get model(){return model},set answer(a){answer=a}};
}
{
 const t=mount('对外通知'),{topic,body}=t.notice();
 const m=t.type(topic,'加装监控');
 assert(m?.alternatives?.includes('设备')||m?.suffix==='设备');
 assert.deepEqual({...t.bridge.contextFor(topic)},{title:true,heading:'',kind:'对外通知'});
 assert.equal(t.title.value,'关于加装监控的通知');
 assert.equal(t.bridge.contextFor(t.title),null);
 t.type(topic,'计划停水');
 t.type(body,'请各位业主提前','做好储水准备。');
 assert.equal(t.bridge.contextFor(body).heading,'关于计划停水的通知');
 assert.equal(t.bridge.contextFor(topic),null);
 t.title.value='关于设备检修的通知';assert.equal(t.bridge.contextFor(body).heading,'');
 t.title.value='关于计划停水的通知';topic.marked=true;assert.equal(t.bridge.contextFor(body).heading,'');
 topic.marked=false;t.$('titleMode').onclick();
 assert.equal(t.bridge.contextFor(body),null);
 t.title.value='关于联系 人电话的通知';t.type(body,'请各位业主提前，注意');
 assert.equal(t.bridge.contextFor(body).heading,'');
}
{
 const t=mount('公告'),{topic}=t.notice();
 t.answer={suffix:'的公告',ranked:true,alternatives:['的公告','设备','公告']};
 const m=t.type(topic,'加装监控','设备');
 assert(!m.ranked&&!m.alternatives);
 t.answer={suffix:'公告',ranked:true,alternatives:['的公告','检修安排']};
 t.type(topic,'绿化调整',''); // malformed primary must not promote a safe-looking second choice
 t.answer={suffix:'',alternatives:['的通知','检修安排']};
 t.type(topic,'现场管控',''); // unranked ambiguity cannot silently become a default
 t.answer={suffix:'公告'};t.type(topic,'设备检修','');
 assert.equal(t.title.value,'关于设备检修的公告');
 assert.equal(t.model,0);
 t.title.styled=true;assert.equal(t.bridge.contextFor(topic),null);
}
{
 const t=mount('会议通知'),parts=docs.meetingNotice.defaults();
 parts.agenda=['讨论工作'];parts.rules=['准备材料'];
 const {to,body,closing}=t.notice(parts),intro=t.$('meetIntro'),agenda=t.$('agenda-0'),rule=t.$('rules-0');
 const move=(from,target,dir='next',owned=true)=>{
  assert(t.send(from.value,dir));t.drain();
  assert.equal(t.env.document.activeElement,target);assert.equal(t.bridge.owns(target),owned);
 };
 assert(t.click(to));move(to,intro);
 t.type(intro,'现将有关','事项通知如下：');
 assert(body.value.startsWith('现将有关\n'));
 move(intro,t.$('meetWhen'),'next',false);
 assert.equal(t.bridge.contextFor(t.$('meetWhen')),null);
 assert(t.click(agenda));move(agenda,t.$('meetAttendees'),'previous',false);
 t.type(agenda,'核查电梯','运行情况。');
 assert(!t.send('两项\n内容'),'single numbered row accepts a hard line break');
 move(agenda,rule);t.type(rule,'请提前','做好准备。');move(rule,closing);move(closing,rule,'previous');
 assert.deepEqual(docs.meetingNotice.read(body.value),{...parts,intro:'现将有关',agenda:['核查电梯'],rules:['请提前']});
 assert.equal(t.model,0);
 // Whitespace can leave the composed value and draft stamp unchanged.
 const stamp=t.env.projectUI.stamp;
 assert(t.send('请提前 '));t.drain();assert.equal(t.env.projectUI.stamp,stamp);
 assert(t.bridge.owns(rule));assert(t.send('请提前准备'));rule.isConnected=false;t.drain();
 assert.equal(t.bridge.contextFor(rule),null);
 t.env.bodyStyled=true;assert(!t.click(agenda));
}
{
 const t=mount('整改通知书'),actions=t.field('',{multi:true,dataset:{rect:'actions'},maxLength:10000});
 t.type(actions,'核查电梯','运行情况。');
 t.type(actions,'请勿核查电梯','');
 assert.equal(t.model,0);
 const count=t.calls;
 for(const rect of ['room','phone','due','reply']){
  const el=t.field('',{dataset:{rect}});t.type(el,'核查电梯','');assert.equal(t.bridge.contextFor(el),null);
 }
 assert.equal(t.calls,count);
}
{
 const t=mount('工作联系函'),end=t.field('closing'),id=t.field('seq'),b=t.addBody();
 t.type(end,'特此函','达。');t.type(end,'消','');
 assert.equal(t.model,0);
 t.type(id,'核查电梯','');assert.equal(t.bridge.contextFor(id),null);
 t.type(t.title,'关于设备检修的','函');
 assert(t.click(b));t.env.document.hit=b;
 assert(t.send('核查电梯'));t.focus(null);const at=t.messages.length;
 assert(t.send('核查电梯运行'));t.drain();
 assert.equal(t.bridge.contextFor(b),null);assert(!t.messages.slice(at).some(m=>m.op==='suggest'&&m.suffix));
 assert(t.send(b.value,'done'));assert.equal(b.value,'核查电梯运行');
}
{
 const t=mount('请示'),end=t.field('',{dataset:{doc:'closing'},maxLength:300});
 t.type(end,'是否可行，请予','批示。');assert.equal(t.model,0);
}
{
 const t=mount('工作报告'),b=t.addBody();
 t.type(b,'现场发现管道渗漏，建议','排查渗漏原因。');
 t.fire('focusout',b);assert(t.send('核查电梯'));t.drain();
 assert.equal(t.messages.findLast(m=>m.op==='suggest').suffix,'');
 t.fire('focusin',b);assert(t.send('请协助检查'));t.env.letterIdentity=Symbol();t.drain();
 assert.equal(t.bridge.contextFor(b),null);
}
{
 const t=mount('检查报告'),b=t.addBody();assert(t.click(b));
 assert.deepEqual({...t.bridge.contextFor(b)},{kind:'检查报告',title:false,heading:''});
 if(!isolated)assert(t.type(b,'现场发现管道渗漏，建议')?.suffix);
 const u=mount('工作总结');assert(u.click(u.title));
 assert.deepEqual({...u.bridge.contextFor(u.title)},{kind:'工作总结',title:true,heading:''});
 if(!isolated)u.type(u.title,'关于设备检修的','工作总结');
}
// Form boundary probes. Use a short synthetic quota to exercise the last
// editable character without building a very long document.
{
 const t=mount('会议通知'),q=docs.meetingNotice.defaults();
 q.agenda=['核查电梯'];q.rules=['提前签到'];
 const limit=docs.meetingNotice.compose(q).length+5;
 t.env.projectDocs={...docs,schema:{...docs.schema,body:limit}};
 const {body}=t.notice(q),row=t.$('agenda-0');
 assert(t.click(row));assert.equal(t.messages.at(-1).limit,9);
 assert(!t.send('字'.repeat(10)));assert.equal(body.value,docs.meetingNotice.compose(q));
 assert(t.send('字'.repeat(9)));t.drain();assert.equal(body.value.length,limit);
 assert(t.send(''));t.drain();assert.equal(body.value.length,limit-1);
 assert.equal(docs.meetingNotice.read(body.value).agenda[0],'');
 assert.equal(t.bridge.contextFor(row).kind,'会议通知');
}
{
 const t=mount('工作日报'),q=docs.team.initial('工作日报');
 t.group('plainBody').hidden=true;
 const parts=t.group('teamParts'),person=t.field('teamName0',{parent:parts});
 const plan=t.field('team-plan0',{multi:true,maxLength:6000,parent:parts});
 const done=t.field('team-done0',{multi:true,parent:parts}),b=t.addBody();
 b.value=docs.team.compose('工作日报',q);
 plan.commit=ev=>{
  if(ev.type!=='input')return;
  q.rows[0].plan=plan.value;b.value=docs.team.compose('工作日报',q);t.env.projectUI.stamp++;
 };
 assert(!t.click(person));assert(t.click(plan));
 assert.deepEqual({...t.bridge.contextFor(plan)},{kind:'工作日报',title:false,heading:''});
 assert(t.send('核对移交资料','next'));t.drain();
 assert.equal(t.env.document.activeElement,done);assert.equal(t.bridge.contextFor(done),null);
 assert.equal(docs.team.read('工作日报',b.value).rows[0].plan,'核对移交资料');
}
{
 const t=mount('工作报告'),b=t.addBody();
 t.field('hidden',{hidden:true});t.field('readonly',{readOnly:true});
 const grid=t.field('',{dataset:{richPath:'rows.0.0'},onpaste(){}});
 assert(t.click(b));assert(t.send('','next'));t.drain();
 assert.equal(t.env.document.activeElement,grid);assert(!t.bridge.owns(grid));
 assert(t.click(b));
 t.title.value='关于预算伍佰元的报告';assert.equal(t.bridge.contextFor(b).heading,'');
 t.title.value='关于验收申请人信息的报告';assert.equal(t.bridge.contextFor(b).heading,'');
 t.title.value='关于现场查验的报告';assert.equal(t.bridge.contextFor(b).heading,t.title.value);
 t.env.conflict=true;assert.equal(t.bridge.contextFor(b),null);t.env.conflict=false;
 assert(t.send('核查电梯'));t.fire('compositionstart',b);t.drain();
 assert.equal(t.bridge.contextFor(b),null);assert(!t.messages.some(m=>m.op==='suggest'&&m.suffix));
}
console.log(isolated?'Mac field contract only, integration pending':'Mac field integration, JS only','OK');
