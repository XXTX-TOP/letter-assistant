// Run from the checkout with node tests/native-suggestion-options.cjs.
// Actual compiled local policy + both controllers, synthetic native receiver.
// Assert messages outside postMessage: optional host errors are caught by design.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const root=require('node:path').resolve(__dirname,'..');
const policy=require('node:child_process').execFileSync('python3',['-B','-c',`
from pathlib import Path
from completion_catalog import embed_completion
names="phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy".split()
print(embed_completion(chr(10).join(Path("src",s+".js").read_text(encoding="utf8") for s in names),Path(".")))`],
 {cwd:root,encoding:'utf8',maxBuffer:3*1024*1024});
const js=new vm.Script([policy,...['inline-completion','mac-form-fields'].map(n=>fs.readFileSync(root+'/src/'+n+'.js','utf8'))].join('\n'));
function mount(id='body',limit=180,kind='对外通知'){
 class Area {}
 const other=id.startsWith('doc'),multi=['body','docBody','subject'].includes(id);
 const handlers={},jobs=[],messages=[],edits=[];
 const listen=(name,fn)=>(handlers[name]??=[]).push(fn);
 const fire=(name,init={})=>{for(const fn of handlers[name]||[])fn({target:el,type:name,...init})};
 const form={contains:x=>x===el,querySelector:()=>el};
 const el=Object.assign(multi?new Area():{},{id,form,dataset:other?{doc:id==='docBody'?'body':'title'}:{},
  isConnected:true,tagName:multi?'TEXTAREA':'INPUT',type:multi?'textarea':'text',value:'',maxLength:limit,
  selectionStart:0,selectionEnd:0,setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
  matches:q=>q.startsWith('textarea'),closest:()=>null,getClientRects:()=>[{}],contains:t=>t===el,
  getBoundingClientRect:()=>({x:5,y:5,width:350,height:40}),
  dispatchEvent(e){
   edits.push(e.type);fire(e.type);
   if(e.type==='input'){if(other)ctx.projectUI.stamp++;else ctx.revision++}
   return true;
  }});
 const nodes={[other?'docEditor':'entry']:form,[id]:el};
 const host={postMessage:m=>messages.push(structuredClone(m))};
 let model=0,seq=0;
 const ctx={document:{activeElement:el,body:{matches:()=>false},documentElement:{matches:()=>false},
   querySelector:()=>null,querySelectorAll:()=>[],elementFromPoint:()=>el,addEventListener:listen},
  HTMLTextAreaElement:Area,crypto:require('node:crypto').webcrypto,Event,InputEvent:Event,
  innerWidth:800,innerHeight:640,addEventListener:listen,MutationObserver:class{observe(){}},
  webkit:{messageHandlers:{letterFormFields:host}},$:k=>nodes[k],pending:0,activeSaves:0,revision:0,
  letterIdentity:Symbol(),projectUI:{active:other,kind:other?kind:'工作联系函',stamp:1},
  previewSync:{read:e=>e.value,composing:()=>false},formatUI:{bodyStyled:()=>false,fieldStyled:()=>false},
  photoDrafts:{checkWriter(){}},wordSession:{},dispatchHub:{},letterGuide:{},filing:{},
  requestAnimationFrame:f=>jobs.push(f),setTimeout:f=>jobs.push(f),clearInterval(){},clearTimeout(){}};
 ctx.window=ctx;js.runInNewContext(ctx);
 ctx.letterCompletion.registerProvider({enabled(){model++;return true},suggest(){model++}});
 fire('click',{isTrusted:true,button:0,detail:1});
 const {session}=messages[0];assert(session);
 function send(value,start=value.length,length=0){
  assert.equal(ctx.letterFormFields.apply({session,seq:++seq,action:'change',value,start,length}),true);
  assert.equal(el.value,value);
 }
 // Deliberately deliver even cancelled callbacks.
 function tick(){while(jobs.length)jobs.shift()();assert.equal(model,0)}
 const hints=()=>messages.filter(m=>m.op==='suggest');
 function check(suffix,alternatives){
  tick();const m={op:'suggest',session,seq,start:el.selectionStart,suffix};
  if(alternatives)m.alternatives=alternatives;
  assert.deepEqual(hints().at(-1),m);
 }
 return {ctx,el,host,fire,send,tick,hints,check,edits};
}
const choices=['单位','人员','现场','方案','方'];
for(const id of ['body','docBody','subject','docTitle']){
 const t=mount(id);
 t.send('关于施工');t.check('',choices);
 assert.equal(t.ctx.letterCompletion.nativeSuffix(t.el,'关于施工'),'');
 t.fire('keydown',{key:'Tab'});assert.equal(t.el.value,'关于施工');
 assert.deepEqual(t.edits,['beforeinput','input']);
 t.send('关于施工',2);t.check('');
 t.send('车道反');t.check('光',['光道钉','光镜']);
 assert.equal(t.ctx.letterCompletion.nativeSuffix(t.el,'车道反'),'光');
 t.send('关于给排');t.check('水');
 t.send('关于施工单');t.check('位');
 t.send('关于施工');t.check('',choices);
 t.fire('focusout');t.check('');
 assert.equal(t.hints().length,7);
}
for(const id of ['subject','docTitle']){
 const t=mount(id);
 for(const v of ['消','往后','姓名：施工','联 系 人：施工','关于李某，消防','合成公司关于施工',
  '单位：电梯','关于北街，施工','编号：给排','关于三栋施工','关于施工2026','关于设备编号','关于施工地址',
  '感谢您的理解','请联系施工','禁止施工','设备故障，关于施工','关于电梯\u200b']){
  t.send(v);t.tick();
 }
 if(id==='subject'){t.send('合成公司\n关于施工');t.tick()}
 t.send('关于施工单位',4);t.tick();t.send('关于施工',2,2);t.tick();
 assert.deepEqual(t.hints(),[]);
 t.send('关于电梯维保');t.check('',['人员','回执','标识','记录']);
 t.send('关于消防');t.check('系统');
 t.send('地址：施工');t.check('');
}
for(const id of ['agent','to','org','receiver','closing']){
 const t=mount(id);t.send('关于施工');t.tick();assert.deepEqual(t.hints(),[]);
}
{
 const t=mount();t.send('合成😀\n请联系施工');t.check('',choices);
 t.send('施工',2);t.send('车道反');t.send('施工单');t.check('位');
 assert.equal(t.hints().length,2);
 t.send('施工');t.fire('compositionstart');t.tick();
 assert.equal(t.hints().at(-1).suffix,'');assert(!t.hints().at(-1).alternatives);
}
for(const stop of [t=>t.fire('blur'),t=>t.ctx.letterIdentity=Symbol(),t=>t.ctx.previewSync.imePending=true,
 t=>t.el.setSelectionRange(1,1),t=>t.ctx.document.hidden=true]){
 const t=mount('subject');t.send('施工');stop(t);t.tick();assert.deepEqual(t.hints(),[]);
}
{
 const p=mount();
 for(const text of ['联系　人：施工','验证 码：车道反','虚'.repeat(120)+'施工','施工单位','施工\n后文']){
  p.send(text,text.startsWith('施工')?2:text.length);p.tick();
 }
 assert.deepEqual(p.hints(),[]);
 const t=mount('body',3);t.send('施工');t.tick();assert.deepEqual(t.hints(),[]); // never promote 方
 const u=mount();u.host.postMessage=()=>{throw Error('offline host')};
 u.send('施工');u.tick();u.send('施工单');u.tick();
 assert.equal(u.el.value,'施工单');assert.equal(u.ctx.revision,2);
}
// The pinned meeting form and the generic minutes template have different catalogue names.
for(const kind of ['会议纪要','会议记录','纪要']){
 for(const id of ['docTitle','docBody']){
  const t=mount(id,180,kind);
  t.send('关于施工');t.check('',choices);
  t.send('关于施工单');t.check('位');
 }
}
console.log('PASS native suggestions: unique/shared/explicit choice, withdrawal, title scope, privacy and stale events');
