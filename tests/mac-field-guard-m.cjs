// Mac form regression. Actual JS policies and adapter, synthetic DOM and message sinks.
// node tests/mac-field-guard-m.cjs — no GUI, user drafts, model, storage or network.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path');
const {test}=require('node:test');
const {webcrypto}=require('node:crypto'),{execFileSync}=require('node:child_process');
const docs=require('../src/project.js'),root=path.resolve(__dirname,'..');
const names='phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy adaptive-completion inline-completion context-completion semantic-completion mac-form-fields';
const source=execFileSync('python3',['-B','-c',[
 'from pathlib import Path','import sys','from completion_catalog import embed_completion',
 'print(embed_completion(chr(10).join(Path("src",n+".js").read_text(encoding="utf-8") for n in sys.argv[1].split()),Path(".")))'
].join('\n'),names],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024});
const host=new vm.Script(source);
class Area{} class Input{}
function fixture(kind='工作联系函'){
 const other=kind!=='工作联系函',nodes=new Map(),events=new Map(),tasks=new Map(),messages=[],requests=[],pending=[];
 let time=0,serial=0,session,seq;
 const $=id=>nodes.get(id);
 const later=(f,ms=0)=>{tasks.set(++serial,{f,at:time+ms});return serial};
 async function advance(ms){
  const end=time+ms;
  for(let i=0;i<24;i++){
   await new Promise(r=>setImmediate(r));
   const next=[...tasks].sort((a,b)=>a[1].at-b[1].at)[0];
   if(!next||next[1].at>end){time=end;return}
   tasks.delete(next[0]);time=next[1].at;next[1].f();
  }
  assert.fail('timer loop');
 }
 function listen(k,f){if(!events.has(k))events.set(k,[]);events.get(k).push(f)}
 function emit(type,target,props={}){
  for(const fn of events.get(type)||[])fn({target,type,isTrusted:true,detail:1,button:0,...props});
 }
 const form={elements:[],contains:e=>form.elements.includes(e),
  querySelector:q=>form.elements.find(e=>q==='[data-doc="'+e.dataset.doc+'"]')};
 nodes.set(other?'docEditor':'entry',form);
 const document={addEventListener:listen,activeElement:null,elementFromPoint:()=>document.activeElement,
  body:{classList:{contains:()=>false},matches:()=>false},documentElement:{matches:()=>false},
  querySelector:()=>null,querySelectorAll:()=>[]};
 const letterFormFields={postMessage(m){
  if(m.op==='open'){session=m.session;seq=0}
  messages.push(structuredClone(m));
 }};
 const letterSemantic={postMessage(m){
  requests.push(structuredClone(m));
  if(m.action==='suggest')return new Promise(resolve=>pending.push(resolve));
 }};
 const env={crypto:webcrypto,AbortController,HTMLTextAreaElement:Area,HTMLInputElement:Input,Event,InputEvent:Event,document,$,
  webkit:{messageHandlers:{letterFormFields,letterSemantic}},
  innerWidth:1024,innerHeight:720,MutationObserver:class{observe(){}},addEventListener:(k,f)=>listen('window:'+k,f),
  setTimeout:later,clearTimeout:id=>tasks.delete(id),clearInterval(){},requestAnimationFrame:f=>later(f,16),queueMicrotask,
  projectDocs:docs,documentCatalog:docs.catalog,projectUI:{active:other,kind,stamp:0},letterIdentity:Symbol(),revision:0,
  photoDrafts:{checkWriter(){}},formatUI:{fieldStyled:e=>!!e?.styled,bodyStyled:()=>false},
  previewSync:{read:e=>e.value,composing:()=>false},activeSaves:0,pending:0,wordSession:{},dispatchHub:{},letterGuide:{},filing:{}};
 env.window=env;
 host.runInNewContext(env);
 const bridge=env.letterFormFields,api=env.letterCompletion,semantic=env.letterSemanticCompletion;
 function field(id,key,multi=false){
  const el=Object.assign(multi?new Area():new Input(),{id,form,dataset:other?{doc:key}:{},isConnected:true,
   value:'',type:multi?'textarea':'text',tagName:multi?'TEXTAREA':'INPUT',maxLength:multi?50000:180,
   selectionStart:0,selectionEnd:0,closest:()=>null,matches:q=>q.startsWith('textarea'),
   getClientRects:()=>[{}],getBoundingClientRect:()=>({x:50,y:45,width:320,height:64}),contains:x=>x===el,
   setSelectionRange(a,b){el.selectionStart=a;el.selectionEnd=b},
   dispatchEvent(e){
    emit(e.type,el);
    if(e.type==='input'){if(other)env.projectUI.stamp++;else env.revision++}
    return true;
   }});
  form.elements.push(el);nodes.set(id,el);return el;
 }
 const title=field(other?'docTitle':'subject','title',!other),body=field(other?'docBody':'body','body',true);
 title.maxLength=180;
 function open(el=body){
  const prev=document.activeElement;document.activeElement=el;
  if(prev&&prev!==el)emit('focusout',prev);
  emit('focusin',el);emit('click',el);assert(bridge.owns(el),'not mounted '+el.id);
 }
 function edit(value,start=value.length,nativeFocused){
  assert(bridge.apply({session,seq:++seq,value,start,length:0,nativeFocused,action:'change'}),'edit rejected');
  assert.equal(document.activeElement.value,value);
 }
 const offers=()=>messages.filter(m=>m.op==='suggest').flatMap(m=>m.alternatives||[m.suffix]).filter(Boolean);
 // Observe only the exact JS → native boundary. A suggestion request here
 // is not evidence that Swift accepted or forwarded it to any model.
 const payloads=()=>requests.filter(m=>m.action==='suggest').map(({prefix,recent})=>({prefix,recent}));
 return {env,bridge,api,semantic,title,body,open,edit,emit,advance,offers,requests,payloads,pending,messages};
}

const prose='对方正在梳理这部分';
async function pendingEdit(kind){
 const f=fixture(kind);
 f.semantic.setReady(true);f.open();f.edit(prose);await f.advance(601);
 assert.equal(f.pending.length,1,'control did not actually reach nativeFallback');
 assert.equal(f.requests[0].prefix,prose);
 return f;
}
async function titleThenBody(kind,title,body){
 const f=fixture(kind);
 f.open(f.title);f.edit(title);f.open();f.edit(body);await f.advance(80);
 assert.equal(f.body.value,body);assert.equal(f.title.value,title);
 return f.offers();
}
test('a withdrawn notice title must not supply instructions for residents',async()=>{
 const read=title=>titleThenBody('对外通知',title,'请各位业主提前');
 const current='关于计划停水的通知';
 assert.match((await read(current)).join('|'),/储水|备水|蓄水/);
 assert.doesNotMatch((await read(current+'（已撤回）')).join('|'),/储水|备水|蓄水/);
});
test('a voided subject must not supply the issue after changing to body',async()=>{
 const read=subject=>titleThenBody('工作联系函',subject,'建议');
 const subject='关于地下室渗漏的函';
 assert.match((await read(subject)).join('|'),/渗漏|渗水/);
 assert.doesNotMatch((await read(subject+'（已作废）')).join('|'),/渗漏|渗水/);
});
test('a withdrawal with no new subject stays silent across both fallback routes',async()=>{
 const f=fixture();
 f.semantic.setReady(true);f.open();f.edit('原停水通知已撤回。\n请贵单位协助');await f.advance(601);
 assert.deepEqual(f.offers(),[]);assert.deepEqual(f.payloads(),[]);
});
for(const [position,separator] of [['same line',''],['new paragraph','\n']]){
 test('only the fresh task can cross the semantic bridge on '+position,async()=>{
  const f=fixture(),old='原停水通知已撤回。',task='现改为查验屋面防水层的细部';
  f.semantic.setReady(true);f.open();f.edit(old+separator+task);await f.advance(601);
  assert.equal(f.payloads().length,1,'fresh independent task was suppressed');
  assert.equal(f.payloads()[0].prefix,task);
  for(const {prefix,recent} of f.payloads()){
   assert.doesNotMatch(prefix+'|'+(recent||''),/停水|撤回/);
  }
 });
}
for(const [what,label,sensitive] of [['landline','座机号码','零七三一八八八八八八八八'],['financial amount','工程费用合计','壹仟元']]){
 test(what+' must not reach the adapter in the typed prefix or the recent paragraph',async()=>{
  const text=label+sensitive,exposed=[];
  for(const v of [text,text+'。\n'+prose]){
   const f=fixture();
   f.semantic.setReady(true);f.open();f.edit(v);await f.advance(601);
   for(const p of f.payloads())if([p.prefix,p.recent].some(x=>x?.includes(sensitive)))exposed.push(p);
  }
  assert.deepEqual(exposed,[]);
 });
}
test('context route observes the same written amount veto as the word policy',async()=>{
 const f=fixture(),value='现场费用五百元，核查电梯';
 f.open();f.edit(value);await f.advance(80);
 assert.equal(f.api.nativeOptions(f.body,value),null);
 assert.deepEqual(f.offers(),[]);
});

// Simulate a role transition on the same DOM element, including between
// the committed edit and the next task. No explicit blur or change event.
test('numeric transition before nativeOptions is not a dictionary invitation',async()=>{
 const f=fixture('会议通知');f.open();f.edit('施工单');f.body.inputMode='numeric';
 assert.equal(f.bridge.contextFor(f.body),null);await f.advance(80);
 assert.deepEqual(f.offers(),[]);
});
test('numeric transition while nativeFallback is armed must stop the request',async()=>{
 const f=fixture();f.semantic.setReady(true);f.open();f.edit(prose);
 assert.equal(f.pending.length,0);
 f.body.inputMode='decimal';assert.equal(f.bridge.contextFor(f.body),null);await f.advance(521);
 assert.deepEqual(f.payloads(),[]);
});
test('numeric transition while a semantic response is pending must stop the offer',async()=>{
 const f=await pendingEdit();
 f.body.inputMode='numeric';assert.equal(f.bridge.contextFor(f.body),null);
 f.pending[0]('材料。');await f.advance(0);
 assert.deepEqual(f.offers(),[]);
});
test('direct nativeOptions agrees with the form after focusout, without relying on the timer',async()=>{
 const f=fixture('报告');
 f.open();f.edit('给排');f.env.document.activeElement=null;f.emit('focusout',f.body);await f.advance(80);
 assert.equal(f.bridge.contextFor(f.body),null);assert.deepEqual(f.offers(),[]);
 assert.equal(f.api.nativeOptions(f.body,'给排'),null);
});
test('a delayed meeting body response and a stale cancel cannot target the next field',async()=>{
 const f=await pendingEdit('会议通知'),prior=f.messages[0].session;
 f.open(f.title);f.edit('月度工程例会');assert.equal(f.bridge.cancelHint(prior,1),false);
 f.pending[0]('材料。');await f.advance(601);
 assert.equal(f.requests.length,2);assert.equal(f.requests[1].action,'cancel');
 assert.equal(f.requests[1].id,f.requests[0].id);
 assert.equal(f.bridge.contextFor(f.body),null);assert.equal(f.bridge.contextFor(f.title).title,true);
 assert.equal(f.title.value,'月度工程例会');assert.equal(f.body.value,prose);
 assert(!f.offers().includes('材料。'));
});
for(const saving of [false,true]){
 test('revoking the grant retracts an already visible suggestion '+(saving?'during save':'while idle'),async()=>{
  const f=await pendingEdit();
  f.pending[0]('材料。');await f.advance(0);
  const offer=f.messages.at(-1);assert.equal(offer.op,'suggest');assert.equal(offer.suffix,'材料。');
  const at=f.messages.length;
  if(saving)f.env.activeSaves++;
  f.semantic.setReady(false);await f.advance(0);f.env.activeSaves=0;await f.advance(80);
  assert.equal(f.api.nativeFallback(),null);assert.equal(f.body.value,prose);
  const retired=f.messages.slice(at).some(m=>m.session===offer.session&&(m.op==='invalidate'||
    m.op==='suggest'&&m.seq===offer.seq&&m.start===offer.start&&m.suffix===''&&!m.alternatives));
  assert(retired,'no matching retraction or invalidation after setReady(false)');
 });
}
// The window may resign while its text control remains activeElement. Verify
// both the public helper and the actual offers, which have different guards.
test('window blur with retained activeElement cannot revive direct dictionary candidates',async()=>{
 const f=fixture('报告');f.open();f.edit('给排');
 f.emit('window:blur',f.env);await f.advance(80);
 assert.equal(f.bridge.contextFor(f.body),null);assert.deepEqual(f.offers(),[]);
 assert.equal(f.api.nativeOptions(f.body,'给排'),null);
});
test('cursor selection invalidates the in-flight response without changing committed text',async()=>{
 const f=await pendingEdit();f.body.setSelectionRange(0,2);f.emit('selectionchange',f.body);
 f.pending[0]('材料。');await f.advance(0);
 assert.equal(f.requests.at(-1).action,'cancel');assert.equal(f.requests.at(-1).id,f.requests[0].id);
 assert.deepEqual(f.offers(),[]);assert.equal(f.bridge.contextFor(f.body),null);
 assert.equal(f.body.value,prose);assert.equal(f.body.selectionStart,0);assert.equal(f.body.selectionEnd,2);
});

test('an AppKit first responder can take over after WebKit blurs, for one acknowledged edit only',async()=>{
 const f=fixture();f.open();f.emit('window:blur',f.env);
 f.edit('中国\n设备故',6,true);await f.advance(85);
 assert.equal(f.offers()[0],'障');
 const {session,seq}=f.messages.findLast(x=>x.op==='suggest');
 assert.equal(f.bridge.cancelHint(session,seq-1),false);
 assert.ok(f.bridge.contextFor(f.body));
 assert.equal(f.bridge.cancelHint(session,seq),true);
 assert.equal(f.bridge.contextFor(f.body),null);
 f.edit('中国\n给排');await f.advance(85);
 assert.deepEqual(f.offers(),['障']);
});
test('new blur, a non-key native window and non-boolean focus never authorize a delayed hint',async()=>{
 for(const state of [true,false,'true',1,undefined]){
  const f=fixture();f.open();f.emit('window:blur',f.env);
  f.edit('设备故',3,state);
  if(state===true)f.emit('window:blur',f.env);
  await f.advance(100);
  assert.equal(f.bridge.contextFor(f.body),null);assert.deepEqual(f.offers(),[]);
 }
});
test('native acknowledgement cannot attach an offer to a different active field',async()=>{
 const f=fixture();f.open();f.emit('window:blur',f.env);
 f.edit('设备故',3,true);f.env.document.activeElement=f.title;
 await f.advance(80);assert.equal(f.bridge.contextFor(f.body),null);assert.deepEqual(f.offers(),[]);
});

for(const [topic,text,match] of [
 ['关于屋面防水层失效的函','建议',/渗漏|渗水|防水|闭水|淋水|漏水/],
 ['','现场两台电梯出现异响，建议',/电梯|维保|异响|轿厢/]
]){
 test('local-only first choice stays relevant to '+(topic||text),async()=>{
  const f=fixture();
  if(topic){f.open(f.title);f.edit(topic,topic.length,true)}
  f.open();f.emit('window:blur',f.env);f.edit(text,text.length,true);await f.advance(85);
  const m=f.messages.findLast(m=>m.op==='suggest'&&m.suffix);
  assert.ok(m);assert.match(m.suffix,match);assert.equal(m.ranked,true);
  assert.equal(m.alternatives[0],m.suffix);assert.ok(new Set(m.alternatives).size>=2);
  assert.equal(f.body.value,text);assert.equal(f.title.value,topic);assert.deepEqual(f.payloads(),[]);
 });
}

test('a real document status still wins when its title also describes a failed component',async()=>{
 const f=fixture(),title='关于门禁读卡器失效的函（已失效）';
 f.open(f.title);f.edit(title,title.length,true);f.open();f.edit('建议',2,true);await f.advance(85);
 assert.equal(f.bridge.contextFor(f.body).heading,'');
 assert.doesNotMatch(f.offers().join(' '),/门禁|读卡|检修/);
 assert.equal(f.body.value,'建议');
});
test('a void label cannot revive a real roof problem',async()=>{
 const f=fixture(),title='关于防水层局部失效的函（已作废）';
 f.open(f.title);f.edit(title,title.length,true);f.open();f.edit('建议',2,true);await f.advance(85);
 assert.equal(f.bridge.contextFor(f.body).heading,'');
 assert.doesNotMatch(f.offers().join(' '),/漏水|渗漏|防水|渗水/);
 assert.equal(f.title.value,title);
});
test('an equipment count never masks adjacent protected content or grants model access',async()=>{
 const f=fixture(),value='两台风机费用合计叁仟元，建议';
 f.semantic.setReady(true);f.open();f.edit(value,value.length,true);await f.advance(605);
 assert.deepEqual(f.offers(),[]);assert.deepEqual(f.payloads(),[]);
 assert.equal(f.body.value,value);
 const ordinary='现有两台风机需要重新核对';
 assert.equal(f.semantic.providerContext('工作联系函',ordinary,ordinary),null);
});

// Use the same native bridge and real packed catalogues as the other fields.
// Only the checkbox surface is synthetic; a switch never edits a draft.
function addExperiment(t){
 const byId=new Map();
 function node(tag){
  const listeners={};
  return {tag,children:[],append(...kids){this.children.push(...kids);if(this.id)byId.set(this.id,this);for(const k of kids)if(k.id)byId.set(k.id,k)},
   setAttribute(k,v){this[k]=v},addEventListener(k,fn){listeners[k]=fn},change(checked){this.checked=checked;listeners.change()}};
 }
 const doc=t.env.document;
 doc.createElement=node;doc.createTextNode=text=>({text});
 const dialog=node('dialog');dialog.querySelector=q=>byId.get(q.slice(1));
 t.bridge.mountSuggestionPreferences(dialog);
 t.bridge.mountSuggestionPreferences(dialog);
 assert.equal(dialog.children.length,2);
 const toggle=byId.get('letterExploreToggle');
 assert.equal(toggle.checked,false);
 assert.equal(t.bridge.experimentEnabled(),false);
 return toggle;
}
for(const kind of ['工作联系函','对外通知']){
 test('experimental opt-in fills native gaps immediately and is window-local: '+kind,async()=>{
  const f=fixture(kind),toggle=addExperiment(f),normal=fixture(kind);
  f.open();normal.open();
  const typed='请起草';
  f.edit(typed);await f.advance(0);assert.deepEqual(f.offers(),[]);
  toggle.change(true);
  assert.equal(f.bridge.experimentEnabled(),true);assert.equal(normal.bridge.experimentEnabled(),false);
  assert.equal(f.body.value,typed);
  f.edit('请起');await f.advance(0);
  f.messages.length=0;
  f.edit(typed);normal.edit(typed);await f.advance(0);await normal.advance(0);
  const message=f.messages.find(m=>m.op==='suggest');
  assert.equal(message.suffix,'');assert.equal(message.ranked,undefined);
  assert.equal(message.previewChoices,true);
  assert.equal(message.alternatives[0],kind==='工作联系函'?'工作联系函':'通知正文');
  assert.equal(normal.offers().length,0);assert.equal(f.payloads().length,0);
  assert.equal(f.body.value,typed);
  toggle.change(false);
  assert.equal(f.messages.at(-1).suffix,'');
  f.messages.length=0;f.edit('请起');await f.advance(0);
  assert.deepEqual(f.offers(),[]);assert.equal(f.body.value,'请起');
 });
}
test('experimental alternatives survive a longer word match without displacing its primary',async()=>{
 const f=fixture(),normal=fixture();addExperiment(f).change(true);
 f.open();normal.open();
 const prefix='管道在检查。请核对';
 for(const lead of ['','管','管道','管道接','管道接口']){
  const value=prefix+lead;
  f.messages.length=0;f.edit(value);await f.advance(0);
  if(lead.length<4)assert.ok(f.offers().includes('管道接口'.slice(lead.length)),lead);
  else assert.deepEqual(f.offers(),[]);
  assert.ok(!f.offers().includes('物资名称'));
  if(lead==='管道'){
   normal.edit(value);await normal.advance(0);
   assert.equal(f.offers()[0],normal.offers()[0]);
  }
  assert.equal(f.body.value,value);
 }
});
test('experimental titles keep distinct continuations and respect IME, selection and withdrawal',async()=>{
 const f=fixture();addExperiment(f).change(true);f.open(f.title);f.edit('关于会');await f.advance(0);
 assert.ok(f.offers().includes('议')&&f.offers().includes('计'));
 assert.equal(f.title.value,'关于会');
 f.open();f.messages.length=0;f.edit('请起草');f.emit('compositionstart',f.body);await f.advance(0);
 assert.deepEqual(f.offers(),[]);
 assert.equal(f.bridge.owns(f.body),false);
 f.emit('compositionend',f.body);await f.advance(0);f.open();f.messages.length=0;
 f.edit('请起草',1,true);await f.advance(0);
 assert.deepEqual(f.offers(),[]);
 for(const raw of ['请勿起草','请不要起草','关于周末班车调整通','联系人手机号请起草','发票金额壹万元请起草']){
  f.messages.length=0;f.edit(raw);await f.advance(0);assert.deepEqual(f.offers(),[],raw);
 }
 f.edit('请查阅');f.env.document.activeElement=null;f.emit('focusout',f.body);await f.advance(0);
 assert.deepEqual(f.offers(),[]);
 assert.deepEqual(f.payloads(),[]);
});
// Use a title with an established, identical continuation in both modes.
// Silence in the control would make this a vacuous composition test.
test('title composition cancels an otherwise visible offer in each mode',async()=>{
 const prefix='关于组织开展园区安全隐';
 for(const enabled of [false,true]){
  for(const marked of [false,true]){
   const f=fixture();
   addExperiment(f).change(enabled);
   f.open(f.title);
   const {session}=f.messages.at(-1);
   f.edit(prefix);
   if(marked)f.emit('compositionstart',f.title);
   await f.advance(0);
   if(!marked)assert.equal(f.offers()[0],'患');
   await f.advance(1100);
   if(marked){
    assert.equal(f.bridge.owns(f.title),false);
    assert.deepEqual(f.messages.filter(m=>m.op==='invalidate').map(m=>m.session),[session]);
    assert.deepEqual(f.offers(),[]);
    assert.deepEqual(f.payloads(),[]);
   }else{
    assert.equal(f.bridge.owns(f.title),true);
    assert.equal(f.offers()[0],'患');
   }
   assert.equal(f.title.value,prefix);
   assert.equal(f.title.selectionStart,prefix.length);
   assert.equal(f.title.selectionEnd,prefix.length);
   assert.equal(f.body.value,'');
  }
 }
});
test('experimental Tab preview presents only the common Han prefix',async()=>{
 const f=fixture();addExperiment(f).change(true);f.open();f.edit('为保');await f.advance(0);
 const m=f.messages.find(m=>m.op==='suggest');
 assert.equal(m.suffix,'障');assert.equal(m.ranked,undefined);assert.equal(m.previewChoices,undefined);
 assert.ok(m.alternatives.length>=2&&m.alternatives.every(x=>x.startsWith(m.suffix)));
 assert.equal(f.body.value,'为保');
});
test('experimental opt-out retires a queued offer before its first turn',async()=>{
 const f=fixture(),q=addExperiment(f);q.change(true);f.open();
 f.edit('如有其');q.change(false);await f.advance(0);
 assert.deepEqual(f.offers(),[]);
 q.change(true);f.edit('如有');f.edit('如有其');await f.advance(0);
 assert.deepEqual(f.offers(),['他疑问']);
 assert.equal(f.body.value,'如有其');
});
