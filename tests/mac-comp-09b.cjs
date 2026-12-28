// MAC-COMP-09B. Actual JS controllers and compiled local catalogues.
// Fake DOM, virtual time, in-memory host and revision sink. No WebKit/AppKit.
// node --test --test-reporter=tap tests/mac-comp-09b.cjs
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const policy=require('node:child_process').execFileSync('python3',['-B','-c',[
 'from pathlib import Path',
 'from completion_catalog import embed_completion',
 'names="phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy".split()',
 'print(embed_completion(chr(10).join(Path("src",n+".js").read_text(encoding="utf8") for n in names),Path(".")))'
].join('\n')],{cwd:root,encoding:'utf8',maxBuffer:3*1024*1024});
const js=new vm.Script([policy,...['inline-completion','mac-form-fields'].map(n=>
 fs.readFileSync(path.join(root,'src',n+'.js'),'utf8'))].join('\n'));
class Area {}
function fixture(other=false){
 let time=0,id=0,session,seq=0,offer='',tracking=false,last,undo=null;
 const timers=new Map(),handlers=new Map(),offers=[],counts={before:0,input:0,change:0,model:0,dom:0};
 function delay(fn,n){timers.set(++id,{at:time+n,fn});return id}
 function tick(ms=500){
  const end=time+ms;
  for(let i=0;i<60;i++){
   const t=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
   if(!t||t[1].at>end){time=end;return}
   timers.delete(t[0]);time=t[1].at;t[1].fn();
  }
  assert.fail('unexpected timer loop');
 }
 function listen(name,fn){if(!handlers.has(name))handlers.set(name,[]);handlers.get(name).push(fn)}
 function fire(type,props={}){
  const e={type,target:field,preventDefault(){this.defaultPrevented=true},...props};
  for(const fn of handlers.get(type)||[])fn(e);
  return !e.defaultPrevented;
 }
 const form={contains:e=>e===field,querySelector:()=>field};
 const field=Object.assign(new Area(),{form,id:other?'docBody':'body',dataset:other?{doc:'body'}:{},
  isConnected:true,tagName:'TEXTAREA',type:'textarea',value:'',maxLength:50000,selectionStart:0,selectionEnd:0,
  closest:()=>null,matches:q=>q.startsWith('textarea'),contains:e=>e===field,getClientRects:()=>[{}],
  getBoundingClientRect:()=>({x:10,y:10,width:390,height:150}),
  setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
  dispatchEvent(e){
   if(!fire(e.type))return false;
   if(e.type==='beforeinput')counts.before++;
   if(e.type==='input'){counts.input++;if(other)ctx.projectUI.stamp++;else ctx.revision++}
   if(e.type==='change')counts.change++;
   return true;
  }});
 const nodes={[other?'docEditor':'entry']:form,[field.id]:field};
 const document={activeElement:field,addEventListener:listen,querySelector:()=>null,querySelectorAll:()=>[],
  body:{matches:()=>false,classList:{contains:()=>false}},documentElement:{matches:()=>false},
  elementFromPoint:()=>field,execCommand(){counts.dom++;return false},createElement(){counts.dom++;throw Error('second UI')}};
 // Simulate the native owner. Only a matching tracked reply becomes visible.
 // Replaying an undo, pressing Escape or beginning composition clears tracking.
 function discard(){tracking=false;offer=''}
 function receive(m){
  if(m.op==='open'){session=m.session;seq=0;discard();undo=null;return}
  if(m.op==='invalidate'&&m.session===session){discard();return}
  if(m.op!=='suggest')return;
  assert.deepEqual(Object.keys(m).sort(),['op','seq','session','start','suffix']);
  offers.push(m);
  if(tracking&&m.session===session&&m.seq===seq&&m.start===field.selectionStart&&
     field.selectionEnd===m.start)offer=m.suffix;
 }
 const ctx={HTMLTextAreaElement:Area,document,Event,InputEvent:Event,crypto:require('node:crypto').webcrypto,
  addEventListener:listen,MutationObserver:class{observe(){}},innerWidth:800,innerHeight:640,
  webkit:{messageHandlers:{letterFormFields:{postMessage:receive}}},$:id=>nodes[id],
  setTimeout:delay,clearTimeout:key=>timers.delete(key),clearInterval(){},requestAnimationFrame:f=>delay(f,16),
  previewSync:{read:e=>e.value,composing:()=>false},formatUI:{bodyStyled:()=>false,fieldStyled:()=>false},
  photoDrafts:{checkWriter(){}},pending:0,dispatchHub:{},filing:{},letterGuide:{},wordSession:{},activeSaves:0,
  letterIdentity:Symbol(),revision:0,projectUI:{active:other,stamp:0,kind:other?'对外通知':'工作联系函'}};
 ctx.window=ctx;js.runInNewContext(ctx);
 const bridge=ctx.letterFormFields;
 assert(ctx.letterCompletion.registerProvider({enabled(){counts.model++;return true},suggest(){counts.model++}}));
 function open(){
  const old=session;fire('click',{isTrusted:true,button:0,detail:1});
  assert(session&&session!==old&&bridge.owns(field));
 }
 open();
 function send(value,start=value.length,length=0,action='change',replay=false){
  discard();tracking=!replay&&action==='change'&&value!==field.value&&!length&&start>0;
  last={action,session,seq:++seq,value,start,length};
  return bridge.apply(last);
 }
 function tab(){
  if(!offer)return false;
  const old=field.value,pos=field.selectionStart,suffix=offer;
  undo={old,pos};return send(old.slice(0,pos)+suffix+old.slice(pos),pos+suffix.length);
 }
 function back(){
  const item=undo;undo=null;
  return !!item&&send(item.old,item.pos,0,'change',true);
 }
 function check(expected,n){
  assert.equal(field.value,expected);
  assert.equal(other?ctx.projectUI.stamp:ctx.revision,n);
  assert.deepEqual([counts.input,counts.before,counts.dom,counts.model],[n,n,0,0]);
 }
 return {field,ctx,open,send,fire,tick,offers,counts,bridge,receive,discard,tab,back,check,
  last:()=>last,session:()=>session,offer:()=>offer};
}
for(const [other,prefix,suffix] of [[false,'合成𠮷😀\n设备故','障'],[true,'感谢您的理解','与配合。']]){
 test((other?'notice':'letter')+' single native offer, one Tab write and one undo write',tcase=>{
  const t=fixture(other);
  assert(t.send(prefix));t.tick();t.check(prefix,1);
  assert.equal(t.offers.length,1);
  assert.deepEqual({...t.offers[0]},{op:'suggest',session:t.session(),seq:1,start:prefix.length,suffix});
  assert.equal(t.offer(),suffix);
  assert(t.fire('keydown',{key:'Tab'}));t.check(prefix,1); // no parallel DOM accept
  assert(t.tab());const accepted=t.last();assert(!t.bridge.apply(accepted));
  assert(!t.tab());t.tick();t.check(prefix+suffix,2);
  assert.equal(t.field.selectionStart,(prefix+suffix).length);
  assert(t.back());assert(!t.back());assert(!t.bridge.apply(accepted));
  t.tick();t.check(prefix,3);assert.equal(t.field.selectionStart,prefix.length);
  tcase.diagnostic('post-undo JS nonempty suggestions='+t.offers.filter(m=>m.seq===3&&m.suffix).length+
    ', simulated visible='+Number(!!t.offer())+', input count='+t.counts.input);
  assert.equal(t.offer(),'');assert(!t.tab());
  assert(t.send(prefix,prefix.length,0,'done'));t.tick();t.check(prefix,3);
  assert.equal(t.counts.change,1);assert(!t.bridge.owns(t.field));
 });
}
test('right text or selection: no native hint or silent replacement',()=>{
 for(const [text,start,length] of [['消防系统。',1,0],['给排\n合成尾段',2,0],['给排😀',2,0],['给排',0,2]]){
  const t=fixture();assert(t.send(text,start,length));t.tick();
  assert.equal(t.offers.length,0);assert(!t.tab());t.check(text,1);
  assert.deepEqual([t.field.selectionStart,t.field.selectionEnd],[start,start+length]);
 }
});
test('selection-only change retracts the offer and does not create an edit',()=>{
 const t=fixture();assert(t.send('给排'));t.tick();assert.equal(t.offer(),'水');
 assert(t.send('给排',0,2));t.tick();
 assert.equal(t.offers.at(-1).suffix,'');assert(!t.tab());t.check('给排',1);
});
test('discard while typing marked text; no provisional message or stale repaint on cancellation',()=>{
 const t=fixture();assert(t.send('设备故'));
 t.discard(); // simulated native marked text never travels through apply
 t.tick();assert.equal(t.offers.length,1);assert(!t.tab());t.check('设备故',1);
 t.fire('compositionstart');t.fire('compositionend',{data:''});t.tick();
 assert(!t.bridge.owns(t.field));assert(!t.send('设备故障'));t.check('设备故',1);
});
test('new draft rejects the old Tab even when both drafts have identical prefixes',()=>{
 const t=fixture();assert(t.send('给排'));t.tick();const old=t.offers[0];assert.equal(t.offer(),'水');
 t.ctx.letterIdentity=Symbol();assert(!t.tab());t.check('给排',1);assert(!t.bridge.owns(t.field));
 const stale=t.last();t.open();assert(t.send('设备故'));t.tick();assert.equal(t.offer(),'障');
 t.receive(old);assert(!t.bridge.apply(stale));assert(t.tab());t.check('设备故障',3);
});
test('switch before debounce and reject out-of-order writes',()=>{
 const t=fixture();assert(t.send('消'));const m=t.last();
 assert(!t.bridge.apply({...m,seq:3,value:'消防',start:2}));
 t.ctx.letterIdentity=Symbol();t.tick();assert.equal(t.offers.length,0);
 assert(!t.send('消防'));t.check('消',1);
});
test('same session and caret, different sequence: discard stale replies without double insertion',()=>{
 const t=fixture();assert(t.send('给排'));t.tick();
 const old=t.offers[0];assert.equal(t.offer(),'水');
 assert(t.send('配电'));assert(t.send('施工单'));assert(t.send('设备故'));t.tick();
 assert.equal(t.offers.length,2);assert.equal(t.offer(),'障');
 assert(t.send('给排'));t.tick();assert.equal(t.offer(),'水');
 const fresh=t.offers.at(-1);
 assert.equal(old.start,fresh.start);assert.notEqual(old.seq,fresh.seq);
 assert(!t.bridge.apply({...t.last(),seq:old.seq+1,value:'给排水',start:3}));
 t.check('给排',5);assert(t.tab());t.receive(fresh);assert(!t.tab());t.check('给排水',6);
});
test('same-length replacement before acceptance: a late offer cannot win',()=>{
 const t=fixture();assert(t.send('故'));t.tick();const old=t.offers[0];
 assert(t.send('消'));t.tick();t.receive(old);
 assert.equal(t.offer(),'防');assert(t.tab());t.check('消防',3);
});
for(const event of ['focusout','blur']){
 test(event+' cancels queued and withdraws visible offers',()=>{
  for(const shown of [false,true]){
   const t=fixture();assert(t.send('消'));if(shown){t.tick();assert.equal(t.offer(),'防')}
   t.fire(event,event==='blur'?{target:t.ctx}:{});t.tick();
   assert.deepEqual(t.offers.map(x=>x.suffix),shown?['防','']:[]);
   assert(!t.tab());t.check('消',1);
  }
 });
}
test('Escape hides offer, cancel closes session; releasing a pending session silences it',()=>{
 const t=fixture();assert(t.send('消'));t.tick();assert.equal(t.offer(),'防');
 t.discard();t.tick();assert(!t.tab());t.check('消',1);
 assert(t.send('消',1,0,'cancel'));assert(!t.bridge.owns(t.field));
 assert(t.bridge.setEnabled(false));t.fire('click',{isTrusted:true,button:0,detail:1});
 assert(!t.bridge.owns(t.field));assert(t.bridge.setEnabled(true));t.open();
 assert(t.send('给排'));const n=t.offers.length;
 assert(t.bridge.release(t.session()));t.tick();assert.equal(t.offers.length,n);t.check('给排',2);
});
test('no private field, ambiguous term or long-line fragment as an offer',()=>{
 const t=fixture();let edits=0;
 for(const text of ['联系　人：消','验证 码：故','施工','虚'.repeat(120)+'消']){
  assert(t.send(text));t.tick();t.check(text,++edits);assert(!t.tab());
 }
 assert.equal(t.offers.length,0);
});
