// MAC-COMP-C: run node --test --test-reporter=tap tests/native-choices-review.cjs
// Actual embedded catalogues, inline controller and JS bridge. Synthetic fields,
// clock and host edits only. No real IME, AppKit, provider, preference or draft.
'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const policy=require('node:child_process').execFileSync('python3',['-B','-c',[
 'from pathlib import Path',
 'from completion_catalog import embed_completion',
 'names="phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy".split()',
 'print(embed_completion(chr(10).join(Path("src",n+".js").read_text(encoding="utf8") for n in names),Path(".")))'
].join('\n')],{cwd:root,encoding:'utf8',maxBuffer:3*1024*1024});
const program=new vm.Script([policy,...['inline-completion','mac-form-fields'].map(n=>
 fs.readFileSync(path.join(root,'src',n+'.js'),'utf8'))].join('\n'));
class Input {}
class Area {}
function fixture(id='body'){
 const other=id.startsWith('doc'), title=id==='docTitle'||id==='subject', single=id==='docTitle';
 const timers=new Map(),events=new Map(),hints=[],invalid=[],counts={before:0,input:0,provider:0,dom:0};
 let session,seq=0,serial=0,last,opened;
 function delay(fn){timers.set(++serial,fn);return serial}
 function settle(){
  for(let i=0;i<60&&timers.size;i++){
   const [key,fn]=timers.entries().next().value;timers.delete(key);fn();
  }
  assert.equal(timers.size,0);
 }
 function on(key,fn){if(!events.has(key))events.set(key,[]);events.get(key).push(fn)}
 function emit(type,props={}){
  const e={type,target:field,preventDefault(){this.defaultPrevented=true},...props};
  for(const fn of events.get(type)||[])fn(e);
  return !e.defaultPrevented;
 }
 const form={contains:el=>el===field,querySelector:()=>field};
 const field=Object.assign(single?new Input():new Area(),{
  form,id,dataset:other?{doc:title?'title':'body'}:{},tagName:single?'INPUT':'TEXTAREA',
  ...(id==='subject'?{rows:1}:{}),
  type:single?'text':'textarea',maxLength:title?180:50000,isConnected:true,
  value:'',selectionStart:0,selectionEnd:0,setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
  contains:el=>el===field,closest:()=>null,matches:q=>q.startsWith('textarea'),
  getClientRects:()=>[{}],getBoundingClientRect:()=>({x:20,y:20,width:460,height:60}),
  dispatchEvent(e){
   if(!emit(e.type))return false;
   if(e.type==='beforeinput')counts.before++;
   if(e.type==='input'){counts.input++;if(other)ctx.projectUI.stamp++;else ctx.revision++}
   return true;
  }
 });
 const nodes={[id]:field,[other?'docEditor':'entry']:form};
 const document={activeElement:field,body:{classList:{contains:()=>false},matches:()=>false},
  documentElement:{matches:()=>false},addEventListener:on,elementFromPoint:()=>field,
  querySelector:()=>null,querySelectorAll:()=>[],execCommand(){counts.dom++;return false},
  createElement(){counts.dom++;throw Error('unexpected second UI')}};
 // Collect first, validate outside postMessage: the bridge deliberately catches
 // host exceptions. Never retain the open message's field value in test logs.
 function postMessage(m){
  if(m.op==='open'){session=m.session;seq=0;opened={kind:m.kind,limit:m.limit}}
  if(m.op==='suggest')hints.push(structuredClone(m));
  if(m.op==='invalidate')invalid.push(m.session);
 }
 const ctx={HTMLTextAreaElement:Area,HTMLInputElement:Input,document,Event,InputEvent:Event,
  crypto:require('node:crypto').webcrypto,addEventListener:on,MutationObserver:class{observe(){}},
  innerWidth:900,innerHeight:700,webkit:{messageHandlers:{letterFormFields:{postMessage}}},
  $:k=>nodes[k],setTimeout:delay,clearTimeout:k=>timers.delete(k),clearInterval(){},requestAnimationFrame:delay,
  previewSync:{read:e=>e.value,composing:()=>false},formatUI:{bodyStyled:()=>false,fieldStyled:()=>false},
  photoDrafts:{checkWriter(){}},pending:0,activeSaves:0,wordSession:{},letterGuide:{},dispatchHub:{},filing:{},
  revision:0,letterIdentity:Symbol(),projectUI:{active:other,kind:other?'对外通知':'工作联系函',stamp:0}};
 ctx.window=ctx;program.runInNewContext(ctx);
 const api=ctx.letterFormFields;
 assert(ctx.letterCompletion.registerProvider({enabled(){counts.provider++;return true},suggest(){counts.provider++}}));
 function open(){
  const previous=session;emit('click',{isTrusted:true,button:0,detail:1});
  assert(session&&session!==previous&&api.owns(field),'synthetic field was not mounted');
  if(title)assert.deepEqual(opened,{kind:single?'text':'multiline',limit:180});
 }
 open();
 function edit(value,start=value.length,length=0){
  last={session,seq:++seq,value,start,length,action:'change'};
  assert.equal(api.apply(last),true,'committed edit rejected');
 }
 function check(value,n){
  assert.equal(field.value,value);
  assert.equal(other?ctx.projectUI.stamp:ctx.revision,n);
  assert.deepEqual(counts,{before:n,input:n,provider:0,dom:0});
 }
 function hint(suffix,allowed){
  const m=hints.at(-1);
  assert(m&&m.seq===seq,'no suggestion message for current sequence');
  assert.equal(m.suffix,suffix,'unexpected default or shared portion');
  const expected={op:'suggest',session,seq,start:field.selectionStart,suffix};
  if(allowed){
   const a=m.alternatives;
   assert(Array.isArray(a)&&a.length>=2&&a.length<=5,'expected 2–5 full alternatives');
   assert.equal(new Set(a).size,a.length,'duplicate alternatives');
   for(const x of a){
    assert(allowed.includes(x)&&x.startsWith(suffix),'unexpected or partial alternative');
    assert(m.start+x.length<=field.maxLength);
   }
   expected.alternatives=a;
  }
  assert.deepEqual(m,expected);
  return m;
 }
 return {api,ctx,field,emit,edit,settle,open,check,hint,hints,invalid,last:()=>last};
}
const choices=['单位','人员','现场','方案','方'];
const shared=['理','理文件','理模式'];
test('review anchors actually exist in the compiled policy',()=>{
 const p=vm.runInNewContext(policy+'\nletterCompletionPolicy');
 for(const k of ['工作联系函','对外通知']){
  const get=text=>p.resolveInline(k,text);
  assert.equal(get('关于给排').suffix,'水');
  assert.equal(get('施工').type,'choices');assert.equal(get('施工').suffix,null);
  assert.deepEqual([...get('施工').alternatives].sort(),[...choices].sort());
  assert.equal(get('系统管').type,'shared');assert.equal(get('系统管').suffix,'理');
  assert.deepEqual([...get('系统管').alternatives].sort(),[...shared].sort());
 }
});
for(const id of ['subject','docTitle']){
 test(id+' | title kind, line breaks and 180 UTF-16 unit limit',()=>{
  const f=fixture(id);
  const message=value=>({session:f.last().session,seq:f.last().seq+1,action:'change',value,start:value.length,length:0});
  const full='甲'.repeat(178)+'😀';
  f.edit(full);f.settle();f.check(full,1);
  assert.equal(f.api.apply(message(full+'乙')),false);f.check(full,1);
  const split='合成标题\n给排';
  assert.equal(f.api.apply(message(split)),id==='subject');f.settle();
  if(id==='subject')f.check(split,2);else f.check(full,1);
  // A multiline subject may abstain from offering a completion.
 });
}
for(const id of ['body','docBody','subject','docTitle']){
 test(id+' | unique completion retains original wire shape',()=>{
  const f=fixture(id);f.edit('关于给排');f.settle();f.check('关于给排',1);
  assert.equal(f.hints.length,1,'missing unique hint or duplicate delivery');f.hint('水');
 });
}
for(const id of ['body','docBody']){
 test(id+' | shared portion only on Tab; complete alternatives on expansion',()=>{
  const f=fixture(id);f.edit('系统管');f.settle();f.check('系统管',1);
  assert.equal(f.hints.length,1);f.hint('理',shared);
 });
 test(id+' | ambiguous choice has no automatic suffix; explicit choice then undo',()=>{
  const f=fixture(id);f.edit('施工');f.settle();f.check('施工',1);
  assert(!f.hints.some(m=>m.suffix),'ambiguous default must not be insertable');
  const m=f.hint('',choices);
  assert(f.emit('keydown',{key:'Tab'}),'DOM must not consume native Tab');f.check('施工',1);
  // Synthetic explicit selection by the host, not an AppKit menu test.
  const picked='施工'+m.alternatives[1];f.edit(picked);const accepted=f.last();
  assert.equal(f.api.apply(accepted),false);f.check(picked,2);
  f.edit('施工');f.settle();f.check('施工',3);
  assert.equal(f.api.apply(accepted),false);f.check('施工',3);
 });
}
test('withdrawal has neither alternatives nor text; empty choice is distinct',()=>{
 const f=fixture();f.edit('施工');f.settle();f.hint('',choices);
 f.emit('focusout');f.settle();assert.equal(f.hints.length,2);f.hint('');f.check('施工',1);
});
test('single offer to ambiguous: no sticky default; explicit host write is reversible',()=>{
 const f=fixture();f.edit('给排');f.settle();f.hint('水');
 f.edit('施工');f.settle();f.check('施工',2);
 const m=f.hints.at(-1);assert.equal(m.seq,2);assert.equal(m.suffix,'');
 assert(f.emit('keydown',{key:'Tab'}));f.check('施工',2);
 // Independently exercise ordinary host writes even if the menu is missing.
 f.edit('施工人员');const accepted=f.last();f.settle();f.check('施工人员',3);
 assert(!f.api.apply(accepted));f.edit('施工');f.settle();
 assert(!f.api.apply(accepted));f.check('施工',4);
});
test('old window cannot write into new session with matching seq and caret',()=>{
 const a=fixture(),b=fixture();a.edit('给排');b.edit('给排');a.settle();b.settle();
 a.hint('水');b.hint('水');assert.notEqual(a.last().session,b.last().session);
 a.edit('给排水');assert.equal(b.api.apply(a.last()),false);b.check('给排',1);
 b.edit('给排水');const accepted=b.last();b.edit('给排');b.settle();
 assert.equal(b.api.apply(accepted),false);b.check('给排',3);
});
test('visible suggestion is withdrawn on draft invalidation; old edit refused',()=>{
 const f=fixture();f.edit('给排');f.settle();f.hint('水');const old=f.last();
 f.ctx.letterIdentity=Symbol();f.emit('resize');f.settle();
 assert.deepEqual(f.invalid,[old.session]);f.hint('');f.open();
 assert.equal(f.api.apply({...old,seq:2,value:'给排水',start:3}),false);f.check('给排',1);
});
test('no pending hint escapes a switch or a superseding nonempty selection',()=>{
 for(const switchDraft of [true,false]){
  const f=fixture();f.edit('给排');
  if(switchDraft)f.ctx.letterIdentity=Symbol();else f.edit('给排',0,2);
  f.settle();assert.equal(f.hints.length,0);f.check('给排',1);
 }
});
test('right content, line break and surrogate pairs survive caret-only updates',()=>{
 for(const [left,right] of [['给排','水'],['施工','单位'],['系统管','理文件'],['给排','\n合成段'],['施工','😀']]){
  const f=fixture();f.edit(left+right,left.length);f.settle();
  // Original native policy abstains in the middle. An empty withdrawal is safe.
  assert(!f.hints.some(m=>m.suffix||m.alternatives));f.check(left+right,1);
  assert.equal(f.field.selectionStart,left.length);
 }
});
test('cancelled composition silences pending and retracts visible hints',()=>{
 for(const visible of [false,true]){
  const f=fixture();f.edit('给排');if(visible){f.settle();f.hint('水')}
  const old=f.last();f.emit('compositionstart');
  f.emit('input',{isComposing:true,inputType:'insertCompositionText',data:'shui'});
  f.emit('compositionend',{data:''});f.settle();
  assert.deepEqual(f.invalid,[old.session]);if(visible)f.hint('');else assert.equal(f.hints.length,0);
  assert.equal(f.api.apply({...old,seq:2,value:'给排水',start:3}),false);f.check('给排',1);
 }
});
test('reject over-limit payloads, avoid truncating long lines and cap the suffix',()=>{
 const f=fixture();f.edit('给排');f.settle();f.hint('水');
 assert.equal(f.api.apply({...f.last(),seq:2,value:'甲'.repeat(50001),start:50001}),false);f.check('给排',1);
 for(const text of ['甲'.repeat(121)+'，给排','甲'.repeat(49997)+'\n给排']){
  const x=fixture();x.edit(text);x.settle();assert.equal(x.hints.length,0);x.check(text,1);
 }
});
for(const label of ['姓名','联　系 人','人名','单位编号','单 位 编 号','单\u200b位编号','证件编号','社会信用代码','设备编号']){
 test('protected label | '+label,t=>{
  let failures=0;
  for(const text of [label+'：给排',label+'：施工',label+'：系统管']){
   const f=fixture();f.edit(text);f.settle();f.check(text,1);
   if(f.hints.some(m=>m.suffix||m.alternatives))failures++;
  }
  t.diagnostic('unwanted local offers='+failures+'/3');
  assert.equal(failures,0,'unexpected local suggestion in protected field');
 });
}
