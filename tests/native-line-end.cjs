// Synthetic native edit traces only. The real form bridge, local policy and
// controller run in a VM. No AppKit, clipboard, model, storage or real drafts.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const root=require('node:path').resolve(__dirname,'..');
const source=name=>fs.readFileSync(root+'/src/'+name+'.js','utf8');
const policy=require('node:child_process').execFileSync('python3',['-B','-c',`
from pathlib import Path
from completion_catalog import embed_completion
names="phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy".split()
print(embed_completion(chr(10).join(Path("src",s+".js").read_text(encoding="utf8") for s in names),Path(".")))`],
 {cwd:root,encoding:'utf8',maxBuffer:3*1024*1024});
// Observe the actual lookup boundary as well as the outgoing messages.
const code=new vm.Script([source('inline-completion'),source('mac-form-fields')].join('\n'));
const catalog=new vm.Script(policy+'\nletterCompletionPolicy');
function mount(id,value='',maxLength=50000){
 class Area {}
 const other=id.startsWith('doc'),multi=id!=='docTitle',handlers={},jobs=[],messages=[],lookups=[],edits=[];
 const listen=(k,fn)=>(handlers[k]??=[]).push(fn);
 function fire(type,props={}){for(const fn of handlers[type]||[])fn({type,target:field,...props})}
 const form={contains:x=>x===field,querySelector:()=>field};
 const field=Object.assign(multi?new Area():{},{id,value,form,maxLength,isConnected:true,
  type:multi?'textarea':'text',tagName:multi?'TEXTAREA':'INPUT',dataset:other?{doc:id==='docBody'?'body':'title'}:{},
  matches:q=>q.startsWith('textarea'),closest:()=>null,getClientRects:()=>[{}],contains:x=>x===field,
  getBoundingClientRect:()=>({x:10,y:10,width:380,height:40}),
  selectionStart:0,selectionEnd:value.length,setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
  dispatchEvent(e){
   if(e.type==='beforeinput')edits.push([this.value,this.selectionStart,this.selectionEnd]);
   if(e.type==='input'){if(other)ctx.projectUI.stamp++;else ctx.revision++}
   fire(e.type);return true;
  }});
 const nodes={[other?'docEditor':'entry']:form,[id]:field};
 const document={activeElement:field,body:{matches:()=>false},documentElement:{matches:()=>false},
  addEventListener:listen,querySelector:()=>null,querySelectorAll:()=>[],elementFromPoint:()=>field};
 let model=0,seq=0;
 const ctx=vm.createContext({document,HTMLTextAreaElement:Area,Event,InputEvent:Event,crypto:require('node:crypto').webcrypto,
  innerWidth:800,innerHeight:700,addEventListener:listen,MutationObserver:class{observe(){}},
  webkit:{messageHandlers:{letterFormFields:{postMessage:m=>messages.push(structuredClone(m))}}},
  $:k=>nodes[k],previewSync:{read:e=>e.value,composing:()=>false},formatUI:{bodyStyled:()=>false,fieldStyled:()=>false},
  projectUI:{active:other,stamp:0,kind:other?'对外通知':'工作联系函'},letterIdentity:Symbol(),revision:0,
  photoDrafts:{checkWriter(){}},pending:0,activeSaves:0,dispatchHub:{},wordSession:{},filing:{},letterGuide:{},
  requestAnimationFrame:f=>jobs.push(f),setTimeout:f=>jobs.push(f),clearTimeout(){},clearInterval(){}});
 const actual=catalog.runInNewContext({});
 ctx.letterCompletionPolicy={...actual,resolveInline(kind,line){lookups.push(line);return actual.resolveInline(kind,line)}};
 ctx.window=ctx;code.runInContext(ctx);
 ctx.letterCompletion.registerProvider({enabled(){model++;return true},suggest(){model++}});
 fire('click',{isTrusted:true,button:0,detail:1});
 const {session}=messages.shift();assert(session);
 function send(value,start=value.length,length=0){
  const input={session,seq:++seq,value,start,length,action:'change'};
  assert(ctx.letterFormFields.apply(input));assert.equal(field.value,value);return input;
 }
 function flush(){
  while(jobs.length)jobs.shift()(); // cancelled callbacks must also be harmless
  assert.equal(model,0);
  return messages.splice(0).filter(m=>m.op==='suggest');
 }
 function check(suffix,alternatives){
  const expected={op:'suggest',session,seq,start:field.selectionStart,suffix};
  if(alternatives)expected.alternatives=alternatives;
  assert.deepEqual(flush(),[expected]);
 }
 return {field,ctx,lookups,edits,send,flush,check,fire};
}
const tail='\n姓名：合成甲，编号：SYNTH-0001\n😀e\u0301\n给排';
for(const id of ['body','docBody']){
 const fresh=mount(id);
 fresh.send('给排'+tail,2);assert.deepEqual(fresh.flush(),[]); // bulk insertion
 fresh.send('给'+tail,1);fresh.send('给排'+tail,2);fresh.check('水');
 const head='合成😀\n',left=head+'给排',v=left+tail,pos=left.length;
 const t=mount(id,head+'给'+tail);
 t.field.setSelectionRange(pos-1,pos-1);
 const input=t.send(v,pos);t.check('水');assert.deepEqual(t.lookups,['给排']);
 assert.equal(t.field.value,v);assert.equal(t.field.selectionStart,pos);
 // Replay a single native insertion then its undo through the same apply path.
 const inserted=v.slice(0,input.start)+'水'+v.slice(input.start);
 t.send(inserted,pos+1);
 assert.equal(t.field.value.slice(pos+1),tail);
 const [original,caret]=t.edits.at(-1);t.send(original,caret);t.flush();
 assert.equal(t.edits.length,3);assert.equal(t.field.value,v);
 assert.equal(t.field.value.slice(t.field.selectionStart),tail);
 assert(!t.ctx.letterFormFields.apply(input));assert.equal(t.edits.length,3);
 t.send('施工'+tail,2);t.check('',['单位','人员','现场','方案','方']);
 t.send('车道反'+tail,3);t.check('光',['光道钉','光镜']);
 t.send('车道反'+tail,2,1);t.check('');
 assert.deepEqual(t.lookups,['给排','给排','施工','车道反']);
 for(const right of ['水','。',' ','\t','\u3000','😀','\u2028','\u2029']){
  t.send(left+right+tail,pos);assert.deepEqual(t.flush(),[]);
 }
 t.send(left+tail,pos,1);assert.deepEqual(t.flush(),[]);
 t.send(head+tail,head.length);assert.deepEqual(t.flush(),[]);
 const exact='甲'.repeat(117)+'，给排';
 t.send(head+exact+tail,head.length+120);t.check('水');
 t.send(head+'甲'+exact+tail,head.length+121);t.check('');
 assert.deepEqual(t.lookups,['给排','给排','施工','车道反',exact]);
 t.send('联 系 人：给排'+tail,'联 系 人：给排'.length);assert.deepEqual(t.flush(),[]);
 const full=mount(id,'给'+tail,2+tail.length);
 full.send('给排'+tail,2);assert.deepEqual(full.flush(),[]);
 const narrow=mount(id,'施'+tail,3+tail.length);
 narrow.send('施工'+tail,2);assert.deepEqual(narrow.flush(),[]);
}
for(const stop of [t=>t.field.setSelectionRange(0,0),t=>t.field.setSelectionRange(1,2),
 t=>t.ctx.letterIdentity=Symbol(),t=>t.fire('focusout'),t=>t.fire('compositionstart'),
 t=>t.ctx.previewSync.imePending=true,t=>t.ctx.projectUI.stamp++]){
 const t=mount('body','给'+tail);t.send('给排'+tail,2);stop(t);assert.deepEqual(t.flush(),[]);
}
for(const id of ['subject','docTitle']){
 const old='关于原事项的通知',t=mount(id,old,180);
 t.send('关于给排');t.check('水');assert.deepEqual(t.edits,[[old,0,old.length]]);
 t.send('关于给排的通知',4);t.check(''); // same line, never replace the existing ending
 t.send('关于消防');t.send('关于施工单');t.check('位');
 t.send(old,0,old.length);t.check('');assert.equal(t.field.value,old);
 if(id==='subject'){
  const m=mount(id,'关于给'+tail,180);m.send('关于给排'+tail,4);assert.deepEqual(m.flush(),[]);
 }
}
console.log('PASS native LF boundary, UTF-16, privacy, length, undo replay, stale selection and existing titles');
