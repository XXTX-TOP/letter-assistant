// A small, offline run of the actual event handlers. These are synthetic
// callbacks and a mock bridge, never performance or model/IME evidence.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const read=k=>fs.readFileSync('src/'+k+'.js','utf8')
 .replace('%%VERSION%%','1.6.18').replace('%%DIAGNOSTIC_COMMIT%%','a'.repeat(40));
const policy=execFileSync('python3',['-B','-c',[
 'from completion_catalog import embed_completion','from pathlib import Path',
 "parts=['phrase-index','general-office-lexicon','professional-word-candidates','original-office-completion','completion-policy']",
 "print(embed_completion(chr(10).join(Path('src',p+'.js').read_text(encoding='utf8') for p in parts),Path('.')))"
].join('\n')],{encoding:'utf8',maxBuffer:2*1024*1024});
class Element{
 constructor(){this.listeners={};this.children=[];this.dataset={};this.classList={contains:()=>false,remove(){}}}
 setAttribute(){}
 append(...items){this.children.push(...items)}
 replaceChildren(){this.children=[]}
 addEventListener(k,fn){(this.listeners[k]??=new Set()).add(fn)}
 removeEventListener(k,fn){this.listeners[k]?.delete(fn)}
}
class Area extends Element{
 closest(){return null}
 getClientRects(){return [1]}
 getBoundingClientRect(){return {}}
 insertAdjacentElement(where,panel){this.panel=panel}
}
function fixture(logging=true,native=false,ranker=true){
 const field=Object.assign(new Area(),{id:'body',isConnected:true,maxLength:-1,value:''});
 const document=Object.assign(new Element(),{activeElement:field,body:new Element(),createElement:()=>new Element(),querySelector:()=>null});
 const timers=new Map(),requests=[],desk=new Element();let id=0,t=50;
 const ctx=vm.createContext({AbortController,document,window:new Element(),HTMLTextAreaElement:Area,
  revision:0,projectUI:{active:false},navigator:{platform:'MacIntel'},crypto:require('node:crypto').webcrypto,
  performance:{now:()=>++t/10},previewSync:{request(){}},$:()=>desk,cancelAnimationFrame(){},
  setTimeout(fn,delay){timers.set(++id,{fn,delay});return id},clearTimeout(i){timers.delete(i)},
  setInterval:()=>0,clearInterval(){},getComputedStyle:()=>({direction:'rtl'})});
 if(native)ctx.webkit={messageHandlers:{letterSemantic:{postMessage:m=>{
  if(m.action==='cancel')return true;
  assert.deepEqual(Object.keys(m).sort(),['action','id','kind','prefix']);
  return new Promise((resolve,reject)=>requests.push({resolve,reject}));
 }}}};
 if(ranker===true)vm.runInContext(read('adaptive-completion'),ctx);
 else if(ranker)ctx.letterAdaptiveCompletion=ranker;
 if(logging)vm.runInContext(read('diagnostics')+'\n'+read('log-trace'),ctx);
 vm.runInContext(policy+'\n'+read('inline-completion')+'\n'+read('semantic-completion'),ctx);
 if(native){
  const a=ctx.letterSemanticCompletion,registered=a.registration();
  assert.equal(a.setReady(true,registered,true),registered);assert(registered);
 }
 function send(k,data={}){
  for(const fn of document.listeners[k]||[])fn({target:field,isTrusted:true,preventDefault(){},stopPropagation(){},...data});
 }
 function tick(delay=0){
  for(const [n,v] of [...timers])if(v.delay===delay&&timers.delete(n))v.fn();
 }
 function place(text){field.value=text;field.selectionStart=field.selectionEnd=text.length}
 function type(text,inputType='insertText'){
  place(text);ctx.revision++;send('input',{inputType});tick();
 }
 const key=key=>send('keydown',{key});
 document.execCommand=(cmd,ui,text)=>{
  assert.equal(cmd,'insertText');place(field.value+text);ctx.revision++;
  send('input',{inputType:'insertText'});return true;
 };
 function rows(){tick(24);return Array.from(ctx.letterLog.events().filter(e=>e.code.startsWith('CP_')))}
 return {ctx,log:ctx.letterLog,field,send,type,key,tick,place,rows,requests,advance(){t+=1000}};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function runTyping(mode){
 const f=fixture(mode!==null);
 if(mode)f.log.configure(mode,'补全');
 f.send('compositionstart');f.place('x');f.send('input',{inputType:'insertCompositionText',isComposing:true});f.tick();
 if(f.log)assert.equal(f.rows().length,0);
 f.place('消');f.send('compositionend',{data:'消'});f.tick();f.tick();
 f.key('Tab');assert.equal(f.field.value,'消防');
 f.type('消','historyUndo');f.type('施工单');f.key('Escape');
 assert.equal(f.field.value,'施工单');assert.equal(f.field.panel.hidden,true);
 return f;
}
// Small callback-cost smoke only. This does NOT exercise WebKit, the Mac
// event loop or a real model. The release threshold belongs to hosted QA.
function callbackProbe(){
 const out=[];
 for(const mode of [null,0,1]){
  const f=fixture(mode!==null);
  if(mode)f.log.configure(mode,'补全');
  const samples=[];
  for(let i=0;i<30;i++){
   f.type(i%2?'施工单':'消');f.key('Escape');
   if(f.log)f.rows();f.advance();
  }
  for(let i=0;i<60;i++){
   const start=performance.now();
   f.type(i%2?'施工单':'消');
   const elapsed=performance.now()-start;
   samples.push(elapsed);f.key('Escape');
   if(f.log)f.rows();f.advance();
  }
  samples.sort((a,b)=>a-b);
  const percentile=p=>+samples[Math.ceil(p*samples.length)-1].toFixed(4);
  out.push({mode:mode===null?'absent':mode?'diagnostic':'normal',n:samples.length,
   p50_ms:percentile(.5),p95_ms:percentile(.95),p99_ms:percentile(.99)});
 }
 console.log('INFO synthetic callback + one queued resolution only',JSON.stringify(out));
}

function nativeControllers(kind,logging,invalid=false,direct=false){
 const f=fixture(logging),{ctx,field}=f;
 if(logging)f.log.configure(1,'补全');
 f.place('变频恒压供水');field.maxLength=50000;
 const received=[],active={field,el:field,id:1,session:'mock',seq:3,side:kind==='split',kind:'工作联系函',
  value:field.value,source:field.value,start:field.value.length,limit:50000};
 const body=kind!=='form',contextFor=()=>ctx.resolving?.context||{kind:'工作联系函',title:false,heading:''};
 Object.assign(ctx,{active,resolving:null,apply:()=>true,current:()=>true,contextFor,
  post:m=>received.push(m),role:()=>'body',focused:()=>true,activeSaves:0,photoDrafts:{busy:false},
  explore:false,writer:()=>true,geometry:()=>true,letterFormFields:{owns:()=>true,contextFor}});
 if(invalid)ctx.letterContextCompletion={resolve:()=>({suffix:'\n'})};
 if(direct){
  const base=ctx.letterCompletion;
  const predictor=()=>()=>({field:'body',grant:'fake',kind:'工作联系函',prefix:field.value});
  ctx.letterCompletion=Object.freeze({...base,nativePredictor:predictor,
   ...(direct==='only'?{nativeContinuation:()=>null,nativeOptions:()=>null}:{})});
 }
 const script=read(body?'mac-native-body':'mac-form-fields');
 const from=script.indexOf(body?'function hintReceipt(':'function closingHint(');
 const to=script.indexOf(body?'function finish(id,':'function finish(s)',from);
 assert(from>=0&&to>from);
 vm.runInContext(script.slice(from,to),ctx);
 if(body){
  const result=ctx.applyWithOffer({id:1,revision:3,key:'edit',inserted:'水',location:active.start-1,start:active.start,count:0},true);
  if(!invalid)received.push(result[1]);else assert.equal(result,true);
 }else{
  ctx.queueHint(active,true,0,false);f.tick(ctx.letterCompletion.localDelay);
 }
 if(invalid){
  assert(f.rows().some(e=>e.code==='CP_FILTER'&&e.values.reason===9));
  assert(!f.rows().some(e=>e.code==='CP_OFFER'));return;
 }
 assert.equal(received.length,1);const message=received[0];
 if(direct){
  assert(message&&message.prediction&&message.prediction.prefix===field.value);
  assert.equal(message.suffix==='',direct==='only');
  if(logging){
   assert.equal(message.measure,true);
   const deliver=(code,data=[])=>ctx.hintReceipt(body?1:'mock',3,code,data);
   if(direct!=='only')deliver(1);
   deliver(12);deliver(10,[1,4300]);deliver(11,[1,7300]);
   assert.equal(f.rows().filter(e=>e.code==='CP_SHOWN'&&e.values.source===36).length,0);
   deliver(6);deliver(7);deliver(9);
   const result=require('./log-evidence.cjs').audit(f.log.report());
   assert.equal(result.direct.complete,1,kind+' '+direct);
   assert.equal(result.direct.accepted,1);
   assert.equal(result.direct.undone,1);
   assert.equal(result.completeModelReceipts,0);
   delete message.measure;
  }
  return JSON.stringify(message);
 }
 // An offer does not count as a presentation. The synthetic host confirms it.
 if(logging){
  assert.equal(message.measure,true);
  assert(!f.rows().some(e=>e.code==='CP_SHOWN'));
  ctx.hintReceipt(body?1:'mock',3,1);
  const rows=f.rows(),route=rows.find(e=>e.code==='CP_ROUTE');
  assert.equal(route.values.source,4);
  for(const code of ['CP_INPUT','CP_CONTEXT','CP_GENERATE','CP_SHOWN']){
   assert.equal(rows.find(e=>e.code===code)?.trace,route.trace,kind+' '+code);
  }
  delete message.measure;
 }
 return JSON.stringify(message);
}
for(const kind of ['form','split','window']){
 for(const route of ['only','mixed']){
  assert.equal(nativeControllers(kind,true,false,route),nativeControllers(kind,false,false,route),kind+' '+route);
 }
 assert.equal(nativeControllers(kind,true),nativeControllers(kind,false));
}
nativeControllers('window',true,true);
function checkNativeSources(logging){
 const f=fixture(logging),api=f.ctx.letterCompletion;
 f.ctx.letterFormFields={owns:()=>true,contextFor:()=>({kind:'工作联系函',title:false,heading:''})};
 if(logging)f.log.configure(1,'补全');
 f.place('变频恒压供水');
 const hint=api.nativeOptions(f.field,f.field.value);
 assert(hint);assert.deepEqual(Object.keys(hint),['suffix']);
 assert.equal(api.nativeOrigin(hint),logging?'general':'rule');
 // A stale clone is not evidence of its source. Never tag the outgoing object.
 assert.equal(api.nativeOrigin({...hint}),'rule');
 const value=Object.freeze({suffix:'请协助核实。'});
 f.ctx.letterContextCompletion={resolve:()=>value};
 f.place('现请');
 const context=api.nativeContinuation(f.field,f.field.value.length,60);
 assert.equal(context,value);assert.equal(api.nativeOrigin(context),logging?'context':'rule');
 if(logging){
  const trace=f.ctx.letterCompletionLog.begin('form');trace.route(api.nativeOrigin(hint));trace.shown(1);
  assert.equal(f.rows().find(e=>e.code==='CP_SHOWN').values.source,4);
  assert(!JSON.stringify(f.rows()).includes(hint.suffix));
 }
 return JSON.stringify([hint,context]);
}
(async()=>{
 assert.equal(checkNativeSources(true),checkNativeSources(false));
 console.log('PASS device hints carry no log keys, context and vocabulary sources distinct');
 if(process.argv.includes('--probe'))callbackProbe();
 runTyping(null);
 for(const mode of [0,2,3]){
  const f=runTyping(mode);assert.equal(f.rows().length,0);
  assert(f.log.report().activity.counts.some(r=>r.code==='CP_ACCEPT'));
 }
 const f=runTyping(1),rows=f.rows();
 for(const code of ['CP_INPUT','CP_REQUEST','CP_CONTEXT','CP_ROUTE','CP_GENERATE','CP_RANK','CP_SHOWN','CP_ACCEPT','CP_UNDO','CP_REJECT']){
  assert(rows.some(e=>e.code===code),code);
 }
 const taken=rows.find(e=>e.code==='CP_ACCEPT').trace;
 assert(taken>0&&rows.find(e=>e.code==='CP_UNDO').trace===taken);
 assert.notEqual(rows.find(e=>e.code==='CP_REJECT').trace,taken);
 assert(!rows.some(e=>e.code==='CP_TOKEN'||e.code==='CP_HAN'));
 assert.equal(rows.filter(e=>e.code==='CP_INPUT'&&e.values.reason===1).length,1);
 f.log.configure(1,'排版');const old=f.rows().length;
 f.type('施工单');assert.equal(f.rows().length,old);
 f.log.configure(1);const pending=f.ctx.letterCompletionLog.begin('form');
 f.tick(600000);const before=f.rows().length;pending.shown();
 assert.equal(f.rows().length,before);assert.equal(f.log.mode,0);
 console.log('PASS IME, Tab, immediate undo, Escape, scope, timeout, four modes and disabled parity');
 const noRank=fixture(true,false,null);
 noRank.log.configure(1,'补全');noRank.type('消');
 assert(noRank.rows().some(e=>e.code==='CP_SHOWN'));
 assert(!noRank.rows().some(e=>e.code==='CP_RANK'),'no ranker must not create a rank timing');
 const failedRank=fixture(true,false,{rank(){throw Error('synthetic-ranking-secret')}});
 failedRank.log.configure(1,'补全');failedRank.type('消');
 const recovered=failedRank.rows();
 assert(!recovered.some(e=>e.code==='CP_RANK'));
 assert(recovered.some(e=>e.code==='CP_FALLBACK'&&e.values.reason===12));
 assert(recovered.some(e=>e.code==='CP_SHOWN'));
 assert(!JSON.stringify(failedRank.log.report()).includes('synthetic-ranking-secret'));
 console.log('PASS absent and failed ranking preserve hints without reporting a successful sort');
 const external=fixture();external.log.configure(1,'补全');
 assert(external.ctx.letterCompletion.registerProvider({enabled:()=>true,suggest:async()=>'请协助核实。'}));
 external.type('关于项目事项，');await settle();external.rows();
 assert(!external.field.panel.hidden);
 for(const click of external.field.panel.children.at(-1).listeners.click)click();
 const dismissed=external.rows();
 assert(dismissed.some(e=>e.code==='CP_SHOWN'&&e.values.source===7));
 assert(!dismissed.some(e=>['CP_HAN','CP_TOKEN','CP_INFER'].includes(e.code)));
 assert.equal(dismissed.filter(e=>e.code==='CP_REJECT'&&e.values.source===7).length,1,'close control must match Escape');
 assert(!dismissed.some(e=>e.code==='CP_CANCEL'));
 assert.equal(external.field.value,'关于项目事项，');
 const fast=fixture();fast.log.configure(1,'补全');
 fast.place('消');fast.send('input',{inputType:'insertText'});
 fast.type('消防设');assert(fast.rows().some(e=>e.code==='CP_CANCEL'));
 assert(!fast.rows().some(e=>e.code==='CP_REJECT'));
 console.log('PASS explicit dismiss vs superseded input, external provider produces no model samples');
 const host=fixture(true,true);const {log,requests}=host;
 log.configure(1,'补全');
 const secret='虚构未送出',suffix='请协助核实。',v=[24,1,16,100,150,-1,500,0,0];
 host.type('关于项目事项，');assert.equal(requests.length,1);
 requests.shift().resolve({stages:v,suffix});await settle();
 const one=host.rows();
 const request=one.find(e=>e.code==='CP_REQUEST');assert(request);
 assert(one.every(e=>e.trace===request.trace));assert(one.some(e=>e.code==='CP_TOKEN'&&e.ms===.15));
 assert(!one.some(e=>e.code==='CP_HAN'));assert(one.some(e=>e.code==='CP_SHOWN'&&e.values.source===9));
 const {audit}=require('./log-evidence.cjs');
 const pack=log.report(),metrics=audit(pack);
 assert.equal(metrics.structuralOnly,true);
 assert.equal(metrics.completeModelReceipts,1);
 assert.equal(metrics.firstHan,0);assert.equal(metrics.sampleP50P95P99.hanMs[1],null);
 const rebuilt=(change,remove)=>({schema:1,proof:pack.proof.filter(e=>e.code!==remove).map(e=>change(structuredClone(e)))});
 for(const missing of ['CP_NATIVE','CP_PREP','CP_BRIDGE','CP_TOKEN','CP_SHOWN'])
  assert.equal(audit(rebuilt(e=>e,missing)).completeModelReceipts,0);
 for(const wrong of ['CP_GENERATE','CP_ROUTE','CP_INFER'])
  assert.equal(audit(rebuilt(e=>{if(e.code===wrong)e.values.source=7;return e})).completeModelReceipts,0);
 assert.equal(audit(rebuilt(e=>{if(e.code==='CP_TOKEN')e.ms=999;return e})).completeModelReceipts,0);
 assert.equal(audit(rebuilt(e=>{if(e.code==='CP_SHOWN')e.doc++;return e})).completeModelReceipts,0);
 assert.throws(()=>audit(rebuilt(e=>({...e,raw:secret}))));
 assert.equal(audit(f.log.report()).completeModelReceipts,0);
 const positive=fixture(true,true);
 positive.log.configure(1,'补全');
 positive.type('关于项目事项，');
 positive.requests.shift().resolve({suffix,stages:[42,2,19,123,200,370,750,1,0]});
 await settle();positive.rows();
 positive.key('Tab');positive.type('关于项目事项，','historyUndo');positive.rows();
 const good=audit(positive.log.report());
 assert.equal(good.firstHan,1);assert.equal(good.accepted,1);assert.equal(good.undone,1);
 assert.deepEqual(good.sampleP50P95P99.hanMs,[.37,.37,.37]);
 assert(!JSON.stringify(good).includes(suffix));
 assert.equal(audit({schema:1,proof:[]}).completeModelReceipts,0);
 console.log('PASS offline trace check rejects missing stages, substituted source, impossible times, mixed drafts and extra fields');
 host.key('Escape');host.type('关于项目事项，');assert.equal(requests.length,1);
 const late=requests.shift();host.type('施工单');late.resolve({suffix,stages:v});await settle();
 assert(host.rows().some(e=>e.code==='CP_STALE'));assert.equal(host.field.value,'施工单');
 host.type('关于项目事项，');
 requests.shift().reject(new Error('FAKE-PATH-'+secret));await settle();
 assert(host.rows().some(e=>e.code==='CP_FAULT'));
 host.type('关于项目事项，');host.tick(1700);await settle();
 assert(host.rows().some(e=>e.code==='CP_TIMEOUT'&&e.ms>0),'timeout lost end-to-end duration');
 assert(log.stats().some(m=>m.name==='CP_TIMEOUT'&&m.count===1));
 assert(log.stats().some(m=>m.name==='CP_FAULT'&&m.count===1));
 host.type('账号待核实，');assert(!requests.some((r,i)=>i>0));
 assert(!JSON.stringify(log.report()).includes(secret));
 assert(!JSON.stringify(log.report()).includes('关于项目事项'));
 assert(!JSON.stringify(log.report()).includes(suffix));
 assert(!JSON.stringify(log.report()).includes('FAKE-PATH'));
 assert.equal(log.diagnosticSnapshot().length,0);
 assert(log.stats().find(e=>e.name==='CP_TOKEN'&&e.p99===.15));
 console.log('PASS simulated fixed-index receipt, no synthetic Han, timeout, stale reply and offline rejection');
 const {begin,offered,received}=host.ctx.letterCompletionLog;
 let tr=begin('form');assert(tr.native([0,2,5,6,10,28,42,1,0]));
 const owner={},message={};offered(owner,5,tr,message,3);assert.equal(message.measure,true);
 assert(!host.rows().some(e=>e.code==='CP_SHOWN'&&e.values.source===10));
 received(owner,3,1);received(owner,5,1);received(owner,5,1);received(owner,5,2);received(owner,5,4);
 for(const c of ['CP_HAN','CP_OFFER','CP_SHOWN','CP_ACCEPT','CP_UNDO']){
  assert.equal(host.rows().filter(e=>e.code===c&&e.values.source===10).length,1,c);
 }
 assert(!tr.native([0,2,5,6,15,12,42,1,0]));
 assert(!tr.native([0,2,5,6,1,'FAKE',52,1,0]));
 const calls=host.rows().length;
 tr=begin('window');log.newDocument();tr.shown();
 assert.equal(host.rows().length,calls+1);
 const blob=log.report();
 const restored=log.report({...blob,activity:{counts:[{code:'CP_ACCEPT',source:'poison',reason:1,n:4},{code:'FAKE',n:2}]},
 events:[{...blob.events.find(e=>e.code==='CP_HAN'),values:{source:9999,count:1e6,reason:secret,stack:secret}}]});
 assert.equal(restored.activity.counts.length,0);assert.deepEqual(Object.keys(restored.events[0].values),[]);
 const failure=log.beginActivity('service');
 for(let i=0;i<15;i++)failure.step('CP_FAULT','worker','resource');
 assert.equal(host.rows().filter(e=>e.code==='CP_FAULT'&&e.values.source===12).length,1);
 assert(log.report().activity.discarded>=14);
 await log.clear();failure.step('CP_FAULT');assert.equal(host.rows().length,0);
 console.log('PASS simulated host paint/accept/undo, session rotation, rate limit, archive validation and deletion');
})().catch(e=>{console.error(e);process.exitCode=1});
