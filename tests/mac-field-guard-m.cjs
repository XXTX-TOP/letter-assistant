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

// Exercise the full form bridge, including its 640-unit window and stale replies.
{
 const anchor='展厅小册进入二校。\n请起草';
 const letter='工作联系函',notice='对外通知';
 function padded(n,tail=anchor){
  const size=n-tail.length-1;assert.ok(size>0,'bad synthetic length');
  return '卷首预留图版位置。'.repeat(Math.ceil(size/9)).slice(0,size)+'\n'+tail;
 }
 const segment=padded(640),long='附'+segment;
 assert.ok(segment.length===640&&long.length===641&&long.slice(-640)===segment,'boundary setup');
 const keep='\n下一段仅作右文，不可改写。';
 const safeText=s=>typeof s==='string'&&s.length<=64&&/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]*$/u.test(s);
 function wire(messages,open,start){
  const result=[];
  for(const m of messages){
   if(m.op!=='suggest')continue;
   assert.ok(m.session===open.session&&m.seq===1&&m.start===start,'stale or wrong offer');
   assert.ok(safeText(m.suffix),'malformed primary');
   const alt=m.alternatives;
   if(alt!==undefined){
    assert.ok(Array.isArray(alt)&&alt.length>=2&&alt.length<=5&&new Set(alt).size===alt.length&&alt.every(t=>t&&safeText(t)),'malformed menu');
    assert.ok(m.ranked===undefined?alt.every(x=>x.startsWith(m.suffix)):m.ranked===true&&!!m.suffix&&alt[0]===m.suffix,'invalid prefix');
   }else assert.ok(m.ranked===undefined,'rank without menu');
   if(m.previewChoices!==undefined)assert.ok(m.previewChoices===true&&!m.suffix&&!!alt&&!m.ranked,'invalid preview');
   if(m.suffix||alt)result.push({primary:m.suffix,menu:alt||[m.suffix],preview:!!m.previewChoices});
  }
  return result;
 }

 async function edit(left,options={}){
  const {kind=letter,enabled=true,after='',bulk=false,selection=0,ime=false,title='',privacy=false}=options;
  const f=fixture(kind),toggle=addExperiment(f);
  if(enabled)toggle.change(true);
  assert.ok(f.bridge.experimentEnabled()===enabled,'preference readback');
  if(privacy){f.semantic.setReady(true);assert.ok(typeof f.api.nativeFallback()==='function','semantic sink not armed')}
  const field=f.body,value=left+after,start=left.length-selection;
  const before=Array.from(left).slice(0,-1).join('')+(bulk?'':after);
  field.value=before;field.setSelectionRange(left.length-1,left.length-1);
  f.title.value=title;f.open();
  const open=f.messages.at(-1);
  assert.ok(open?.op==='open'&&open.value===before&&open.start===left.length-1&&open.length===0,'initial host state');
  assert.ok(open.kind==='multiline'&&open.limit===50000&&f.bridge.owns(field),'wrong body field');
  assert.ok(f.bridge.apply({action:'change',session:open.session,seq:1,value,start,length:selection,nativeFocused:true})===true,'commit rejected');
  if(ime)f.emit('compositionstart',field,{isComposing:true,data:''});
  function intact(){
   assert.ok(field.value===value&&field.selectionStart===start&&field.selectionEnd===start+selection,'unexpected text or caret');
   assert.ok(f.title.value===title&&f.bridge.experimentEnabled()===enabled,'unrequested title or preference change');
   assert.ok(f.payloads().length===0,'unexpected semantic request');
  }
  intact();await f.advance(0);intact();
  const initial=wire(f.messages,open,start);
  await f.advance(1100);intact();
  const final=wire(f.messages,open,start);
  assert.ok(initial.length===final.length&&final.length<=1,'duplicate or delayed offer');
  const invalid=f.messages.filter(m=>m.op==='invalidate');
  if(ime)assert.ok(invalid.length===1&&invalid[0].session===open.session&&!f.bridge.owns(field),'missing IME invalidation');
  else assert.ok(!invalid.length&&f.bridge.owns(field),'lost editor');
  if(final.length)assert.ok(f.messages.filter(m=>m.op==='suggest').length===1,'offer withdrawn');
  return final[0]||null;
 }
 function active(o,scope){
  assert.ok(!!o&&o.menu.length>=2&&o.preview&&o.primary==='','no unselected live menu at '+scope);
  return o;
 }
 function equivalent(a,b,scope){
  active(a,'matched short control');active(b,scope);
  assert.deepEqual(a,b,'unmatched continuation at '+scope);
 }
 async function silent(left,options,label){
  const o=await edit(left,options);
  assert.ok(o===null,'unexpected visible candidate at '+label);
 }
 const memo=new Map();
 async function once(k,fn){if(!memo.has(k))memo.set(k,fn());return memo.get(k)}
 function short(){return once('short',async()=>active(await edit(anchor),'short'))}
 function live(){return once('live',async()=>active(await edit(long),'641'))}
 const tests={
  async edge(){
   const s=await short();
   await silent(long,{enabled:false},'disabled');
   equivalent(s,await edit(segment),'640');
   equivalent(s,await live(),'641');
  },
  async surrogate(){
   const subject='𠮷'+padded(639);
   assert.ok(subject.length===641&&[...subject].length===640&&subject.charCodeAt(1)>=0xdc00,'UTF-16 setup');
   equivalent(await edit(anchor,{kind:notice}),await edit(subject,{kind:notice}),'notice at split surrogate');
  },
  async line(){
   equivalent(await short(),await edit(padded(1830),{after:keep}),'pre-existing newline');
  },
  async unbounded(){
   // A comma alone in a truncated sentence must never create trusted history.
   await silent('拟'.repeat(777)+'，请起草',{},'clipped sentence');
  },
  async detached(){
   const tail='。下一项议题为图书编排。\n请起草',rows='夜间照明巡查。\n'.repeat(100);
   const draft=first=>'前'+first+rows.slice(0,640-first.length-tail.length)+tail;
   const clean=draft('适用说明。'),marked=draft('电话占位。');
   assert.equal(clean.length,641);
   equivalent(await edit(clean),await edit(marked),'unrelated discarded heading');
   await silent('拟'.repeat(640)+'座机电话零零零零零零零零。请起草',{},'same row with telephone');
  },
  async phone(){
   const row='座机电话零零零零零零零零，请起草';
   await silent(padded(1027,row),{privacy:true},'synthetic telephone');
  },
  async money(){
   const row='留档金额贰仟叁佰元整，请起草';
   await silent(padded(2510,row),{privacy:true},'synthetic amount');
  },
  async withdraw(){
   await silent(padded(2048,'编印通知已撤回。\n请核对'),{privacy:true},'revoked task');
  },
  async fresh(){
   const now='下一项议题为图书编排。\n请起草';
   const old='前一议题涉及消防水泵检测。\n';
   const a=await edit(now),b=await edit(padded(3140,old+now),{title:'关于消防巡检的函'});
   equivalent(a,b,'fresh topic');
   assert.ok(!b.menu.some(s=>/消防|水泵|巡检|检测/u.test(s)),'prior topic resurfaced');
  },
  async selection(){await silent(long,{selection:1},'selection');await live()},
  async middle(){await silent(long,{after:'后一小句仍在原处。'},'inside line');await live()},
  async bulk(){await silent(long,{after:keep,bulk:true},'newly inserted newline');await live()},
  async ime(){await silent(long,{ime:true},'marked text');await live()}
 };
 for(const [name,run] of Object.entries(tests))test('clipped experiment / '+name,run);
}

for(const prefix of ['请先调取消防验收底稿，','请调取传感器失效报告：']){
 test('semantic disambiguation keeps the exact committed prefix '+prefix,async()=>{
  const f=fixture(),id=f.semantic.registration();
  assert.match(id,/^[0-9a-f]{32}$/);
  const context=()=>f.semantic.providerContext('工作联系函',prefix,prefix);
  assert.equal(context(),null); // registration alone cannot enable this route
  assert.equal(f.semantic.setReady(true,id),id);
  f.open();f.edit(prefix,prefix.length,true);await f.advance(0);
  assert.deepEqual(f.offers(),[]);
  assert.deepEqual(f.payloads(),[{prefix,recent:undefined}]);
  const recent='图样另附。';
  assert.equal(f.semantic.providerContext('工作联系函',prefix,recent+'\n'+prefix)?.recent,recent);
  assert.equal(f.body.value,prefix);
  f.semantic.setReady(false,id);
  assert.equal(context(),null);
  assert.equal(f.requests.at(-1).action,'cancel');
  assert.equal(f.requests.at(-1).id,f.requests[0].id);
 });
}
test('semantic disambiguation preserves real stops, private fields and cut word boundaries',()=>{
 const f=fixture(),kind='工作联系函',gate=f.semantic.providerContext;
 f.semantic.setReady(true,f.semantic.registration());
 for(const prefix of ['请先协调取消防汛安排，','空调取消防冻设置，','请勿调取消防验收底稿，',
  '请调取消防底稿，取消报送，','请调取消','请调取消火','传感器失效，原函已失效。',
  '设备失效，通知已作废。','联系人姓名待核，请调取消防底稿，','请调取传感器失效报告，金额待核，',
  '收件人待核，请调取消防验收底稿，','请勿先调取消防验收底稿，']){
  assert.equal(gate(kind,prefix,prefix),null,prefix);
 }
 for(const prefix of ['请先调取消防验收底稿，','请调取传感器失效报告：']){
  assert.equal(gate(kind,prefix,'原任务已取消。\n材料另附。\n'+prefix),null);
 }
 const cut='调取消防汛安排，';
 assert.equal(gate(kind,cut,'请协调取消防汛安排，'),null);
});

test('semantic intent cannot mask document status split by whitespace',()=>{
 const f=fixture(),kind='工作联系函',gate=f.semantic.providerContext;
 f.semantic.setReady(true,f.semantic.registration());
 for(const prefix of ['请调取消防底稿，原通知已撤 回。','传感器失效，相关函件已作　废。',
  '消防检查已取消，请调取消防底稿，','请调取消防报告，原安排已终 止。',
  '请调 取消防汛安排，传感器失效。']){
  assert.equal(gate(kind,prefix,prefix),null,prefix);
 }
});

test('semantic intent keeps just the explicit new assignment after revocation',()=>{
 const f=fixture(),kind='工作联系函',gate=f.semantic.providerContext;
 f.semantic.setReady(true,f.semantic.registration());
 for(const prefix of ['另就本项请先调取消防验收底稿，','现改为查验传感器失效原因，']){
  const left='原停水通知已撤回。\n'+prefix;
  const offer=gate(kind,prefix,left);
  assert.equal(offer?.prefix,prefix);
  assert.equal(offer.recent,undefined);
  assert.equal(gate(kind,prefix,'原联系人姓名已撤回。\n'+prefix),null);
 }
});
test('maintenance checks show useful choices without inserting or importing a purchase list',async()=>{
 const f=fixture('工作联系函');addExperiment(f).change(true);f.open();
 for(const left of ['关于本次检修，我们将继续核对','本次检修。请核对','设备检修\n请核对',
                     '采购物资。另有一事，关于本次检修，我们将继续核对']){
  f.messages.length=0;f.edit(left);await f.advance(0);
  const options=f.offers();
  assert.ok(options.includes('检修记录')&&options.length>=2,left);
  assert.ok(!options.some(x=>/物资名称|供货数量|报价明细|装箱清单/u.test(x)));
  assert.equal(f.body.value,left);
  assert.equal(f.body.selectionStart,left.length);
  assert.equal(f.body.selectionEnd,left.length);
  assert.equal(f.payloads().length,0);
 }
 for(const [left,expected] of [['采购设备。请核对','报价明细'],['关于电梯检修，请核对','维保记录'],
  ['变压器检修。请核对','铭牌参数'],['防火门检修。请核对','门体标识']]){
  f.messages.length=0;f.edit(left);await f.advance(0);
  assert.ok(f.offers().includes(expected),left);
 }
 f.messages.length=0;f.edit('设备检修，暂缓核对');await f.advance(0);
 assert.deepEqual(f.offers(),[]);
});

test('center entry offers only the current, focused, editable title or body to AppKit',()=>{
 for(const kind of ['工作联系函','对外通知']){
  for(const name of ['title','body']){
   const f=fixture(kind),el=f[name],{env,bridge,messages}=f;
   env.document.hasFocus=()=>true;
   env.document.activeElement=el;
   const openFromCenter=()=>bridge.enterFromCenter(el);
   assert.equal(openFromCenter(),false,'no direct-editor auto attachment');
   env.letterDocumentCenter={state:()=>({active:true,loaded:true,home:true})};
   assert.equal(openFromCenter(),false);
   env.letterDocumentCenter.state=()=>({active:true,loaded:true,home:false});
   f.emit('compositionstart',el);
   assert.equal(openFromCenter(),false);
   f.emit('compositionend',el);
   env.document.hasFocus=()=>false;
   assert.equal(openFromCenter(),false);
   env.document.hasFocus=()=>true;
   env.document.activeElement=null;
   assert.equal(openFromCenter(),false);
   env.document.activeElement=el;
   el.styled=true;assert.equal(openFromCenter(),false);
   el.styled=false;
   env.activeSaves=1;assert.equal(openFromCenter(),false);env.activeSaves=0;
   assert.equal(messages.length,0);
   el.value='复核施工安排';el.setSelectionRange(2,4);
   assert.equal(openFromCenter(),true);
   assert.equal(messages[0].predictionField,name);
   assert.equal(messages[0].start,2);assert.equal(messages[0].length,2);
   assert.equal(openFromCenter(),false);
   assert.equal(messages.length,1);
  }
 }
});

test('cold center activation waits for the real vault status and drops stale focus requests',async()=>{
 const source=require('node:fs').readFileSync(path.join(root,'src/mac-vault.js'),'utf8');
 for(const race of ['before','during','ime','move','revision','focus','click','tab','leave','save','failed']){
  const {env,title,bridge,advance,emit,messages}=fixture();
  let done,home=false;
  const ops=[];
  env.webkit.messageHandlers.letterVault={postMessage({op}){
   ops.push(op);
   return new Promise(resolve=>{done=resolve});
  }};
  vm.runInNewContext(source,env);
  env.document.hasFocus=()=>true;
  env.document.activeElement=title;
  env.letterDocumentCenter={state:()=>({active:true,loaded:true,home})};
  if(race==='during')await advance(32);
  title.value='设备维护';title.setSelectionRange(2,2);
  assert.equal(bridge.enterFromCenter(title),false,'do not open ahead of status');
  if(race!=='during')await advance(32);
  assert.deepEqual(ops,['status']);
  assert.equal(env.letterVault.busy,true);
  assert.equal(messages.length,0);
  if(race==='ime'){emit('compositionstart',title);emit('compositionend',title)}
  if(race==='move')title.setSelectionRange(3,3);
  if(race==='revision')env.revision++;
  if(race==='focus'){emit('focusout',title);emit('focusin',title)}
  if(race==='click')emit('pointerdown',title);
  if(race==='tab')emit('keydown',title,{key:'Tab'});
  if(race==='leave')home=true;
  if(race==='save')env.activeSaves++;
  done(race==='failed'?{error:'offline'}:{connected:false});
  await advance(32);
  assert.equal(env.letterVault.busy,false);
  assert.equal(title.value,'设备维护');
  assert.equal(messages.length,['before','during','failed'].includes(race)?1:0,race);
  if(messages.length)assert.deepEqual([messages[0].op,messages[0].start,messages[0].length],['open',2,0]);
 }
});

test('center keeps an attached vault editable while waiting for its first reconciliation',async()=>{
 const {env,body,bridge,advance,messages}=fixture();
 const ops=[];
 let finish;
 Object.assign(env.filing,{flush:async()=>{},summary:async()=>[]});
 env.webkit.messageHandlers.letterVault={postMessage({op}){
  ops.push(op);
  if(op==='status')return {connected:true,id:'fake'};
  return new Promise(resolve=>{finish=resolve});
 }};
 vm.runInNewContext(require('node:fs').readFileSync(path.join(root,'src/mac-vault.js'),'utf8'),env);
 env.document.hasFocus=()=>true;
 env.document.activeElement=body;
 env.letterDocumentCenter={state:()=>({active:true,loaded:true,home:false})};
 assert.equal(bridge.enterFromCenter(body),false);
 await advance(35);
 assert.deepEqual(ops,['status']);
 assert.equal(messages.length,0);
 await advance(60);
 assert.deepEqual(ops,['status','list']);
 assert.equal(messages.length,0);
 assert.equal(env.letterVault.busy,true);
 finish({cursor:'empty',added:[],removed:[]});
 await advance(1);
 assert.equal(env.letterVault.busy,false);
 assert.equal(messages.length,1);
 assert.equal(messages[0].predictionField,'body');
});

test('clicking a partly visible body can expose it without accepting a clipped overlay',()=>{
 for(const kind of ['工作联系函','对外通知']){
  for(const scenario of ['bottom','top','no room','still clipped','obscured','other focus','typing','selection','outside','zoomed','read-only','held','other writer']){
   const {env,emit,body,messages}=fixture(kind);
   const rect={x:25,y:scenario==='top'?42:380,width:286,height:125};
   const port={top:100,bottom:460,left:10,right:350};
   if(scenario==='no room')port.top=355;
   let moves=0;
   const panel={clientHeight:port.bottom-port.top,scrollHeight:930,getBoundingClientRect:()=>port};
   body.closest=q=>q==='section.editor'?panel:null;
   body.getBoundingClientRect=()=>({...rect,top:rect.y,bottom:rect.y+125});
   body.scrollIntoView=o=>{
    moves++;
    assert.equal(o.block,'nearest');
    assert.equal(o.behavior,'instant');
    if(scenario==='still clipped')return;
    rect.y=scenario==='top'?121:321;
    if(scenario==='selection')body.setSelectionRange(0,1);
   };
   body.value='甲𠮷乙';body.setSelectionRange(3,3);
   env.document.activeElement=scenario==='other focus'?null:body;
   env.document.elementFromPoint=(_,y)=>y>=port.top&&y<=port.bottom&&
     (scenario!=='obscured'||y<400)?body:null;
   if(scenario==='zoomed')env.visualViewport={scale:2};
   if(scenario==='typing')emit('compositionstart',body);
   if(scenario==='held')env.photoDrafts.busy=true;
   if(scenario==='other writer')env.photoDrafts.checkWriter=()=>{throw Error('other writer')};
   if(scenario==='read-only')body.matches=q=>q.startsWith('textarea')||q.includes('readonly');
   emit('click',body,{clientX:42,clientY:scenario==='top'?124:scenario==='outside'?517:418});
   const valid=['top','bottom'].includes(scenario);
   assert.equal(moves,Number(valid||['still clipped','selection'].includes(scenario)),scenario);
   assert.equal(messages.length,Number(valid),scenario);
   if(valid){
    assert.equal(messages[0].op,'open');
    assert.equal(messages[0].start,3);
    assert.equal(messages[0].rect.y,rect.y);
    assert.equal(messages[0].value,body.value);
   }
  }
 }
});

test('center focus arriving behind WebKit visibility can attach only the untouched control',async()=>{
 for(const event of ['focus','vault','repeat','timeout','blur','hide','inactive','edit','selection','revision','draft','field','home','marked','tap','typing','stale','fake','disabled','save']){
  const {env,title,body,bridge,emit,advance,messages}=fixture(event==='vault'?'对外通知':'工作联系函');
  let front=false,home=false,afterStatus,handlers=new Set();
  const orig=env.addEventListener;
  env.addEventListener=(key,fn)=>key==='focus'?handlers.add(fn):orig(key,fn);
  env.removeEventListener=(key,fn)=>{if(key==='focus')handlers.delete(fn)};
  const focus=(isTrusted=true)=>{for(const h of [...handlers])h({isTrusted})};
  const el=event==='vault'?body:title;
  env.letterDocumentCenter={state:()=>({active:true,loaded:true,home})};
  env.document.activeElement=el;env.document.hasFocus=()=>front;
  el.value='检修记录';el.setSelectionRange(2,3);
  if(event==='vault')env.letterVault={deferStartup(fn){if(afterStatus)return false;afterStatus=fn;return true}};
  assert.equal(bridge.enterFromCenter(el),false);
  if(event==='repeat')assert.equal(bridge.enterFromCenter(el),false);
  assert.equal(messages.length,0);
  await advance(event==='timeout'?1500:72);
  if(event==='blur')emit('window:blur',env);
  if(event==='hide'){env.document.hidden=true;emit('visibilitychange',env.document);env.document.hidden=false}
  if(event==='edit')el.value='设备记录';
  if(event==='selection')el.setSelectionRange(1,2);
  if(event==='revision')env.revision++;
  if(event==='draft')env.letterIdentity=Symbol();
  if(event==='field')env.document.activeElement=body;
  if(event==='home')home=true;
  if(event==='marked'){emit('compositionstart',el);emit('compositionend',el)}
  if(event==='tap')emit('pointerdown',el);
  if(event==='typing')emit('keydown',el,{key:'a'});
  if(event==='disabled')bridge.setEnabled(false);
  if(event==='save')env.activeSaves=1;
  front=event!=='inactive';
  focus(event!=='fake');
  if(event==='stale')emit('focusout',el);
  await advance(1);
  if(event==='vault'){assert.equal(messages.length,0);assert.equal(typeof afterStatus,'function');afterStatus()}
  await advance(10);
  const ok=['focus','vault','repeat'].includes(event);
  assert.equal(messages.length,Number(ok),event);
  if(ok)assert.deepEqual([messages[0].op,messages[0].start,messages[0].length],['open',2,1]);
  await advance(1500);
  assert.equal(handlers.size,0,event+' focus listener released');
  front=true;focus();await advance(10);
  assert.equal(messages.length,Number(ok),event+' no replay');
 }
});
