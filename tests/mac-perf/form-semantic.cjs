'use strict';
// node tests/mac-perf/form-semantic.cjs (repo root). No AppKit/model/IO bridge.
// Reuse only the synthetic form host; run real controllers with a virtual clock.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {webcrypto}=require('node:crypto'),{test}=require('node:test');
const host=fs.readFileSync(__dirname+'/form-fields.cjs','utf8');
const end=host.indexOf('\n{\n const t=fixture()');assert.ok(end>0);
const fixture=vm.runInNewContext(host.slice(0,end)+'\nfixture',{require,crypto:webcrypto,Event});
const scripts=['phrase-index','general-office-lexicon','professional-word-candidates','original-office-completion',
 'completion-policy','inline-completion','semantic-completion'].map(name=>
 new vm.Script(fs.readFileSync('src/'+name+'.js','utf8'),{filename:name+'.js'}));
const text='请复核现场记录', answer='并反馈结果。';
const contextScript=new vm.Script(require('../load-mac-context.cjs'));
function page({local=false,id='body',enabled=true,foreign=false,kind,limit=50000,initial=''}={}){
 const t=fixture(),c=t.ctx,queue=[],requests=[],replies=[];
 let now=0,seq=0;
 Object.assign(c,{AbortController,HTMLTextAreaElement:class{},window:{addEventListener(){}},
  setTimeout(fn,ms){const timer={fn,time:now+ms};queue.push(timer);return timer},
  clearTimeout(timer){if(timer)timer.cancel=true},clearInterval(){}});
 c.document.body.classList={contains:()=>false};
 c.webkit.messageHandlers.letterSemantic={postMessage(m){
  requests.push({...m});
  if(m.action==='suggest')return new Promise(done=>replies.push(done));
 }};
 const other=id==='docBody'||id==='docTitle';
 if(other)c.projectUI={active:true,kind:kind||'对外通知',stamp:4};
 // The one-row letter subject is a textarea. The document title is an input.
 const multi=id==='body'||id==='docBody'||id==='subject';
 const el=t.element(id,initial,{maxLength:limit,selectionStart:initial.length,selectionEnd:initial.length,
  ...(multi?{tagName:'TEXTAREA',type:'textarea'}:{}),
  ...(other?{form:t.project,dataset:{doc:multi?'body':'title'}}:{})});
 if(multi)Object.setPrototypeOf(el,c.HTMLTextAreaElement.prototype);
 let foreignCalls=0;
 for(const script of scripts){
  script.runInContext(c);
  if(foreign&&c.letterCompletion&&!c.letterSemanticCompletion){
   assert(c.letterCompletion.registerProvider(Object.freeze({enabled(){foreignCalls++;return true},
    suggest(){foreignCalls++;return answer}})));
  }
 }
 if(local)contextScript.runInContext(c);
 if(enabled)c.letterSemanticCompletion.setReady(true);
 el.focus();t.click(el);assert.equal(t.messages[0]?.op,'open');
 function advance(ms){
  const to=now+ms;
  for(;;){
   queue.sort((a,b)=>a.time-b.time);
   if(!queue.length||queue[0].time>to)break;
   const next=queue.shift();now=next.time;if(!next.cancel)next.fn();
  }
  now=to;
 }
 const edit=(value=text,extra={})=>assert.equal(t.send({value,start:value.length,seq:++seq,...extra}),true);
 const hints=()=>t.messages.filter(x=>x.op==='suggest');
 async function reply(value=answer){assert.ok(replies.length);replies.shift()(value);await new Promise(done=>setImmediate(done))}
 return {...t,c,el,edit,advance,requests,reply,hints,foreignCalls:()=>foreignCalls};
}
test('opt-in body only, bounded left context, next event turn, display only',async()=>{
 for(const id of ['body','docBody']){
  const right='\n右文不发送',p=page({id,initial:right});
  const value='前段核对。\n'+text;
  p.element(id==='body'?'subject':'docTitle','标题不发送',{isConnected:true,form:p.el.form});
  p.edit(value+right,{start:value.length});assert.equal(p.requests.length,0);
  p.advance(0);assert.equal(p.requests.length,1);
  const req=p.requests[0];
  assert.match(req.id,/^[0-9a-f]{32}$/);
  assert.deepEqual(req,{action:'suggest',id:req.id,kind:id==='body'?'工作联系函':'对外通知',prefix:text,recent:'前段核对。'});
  const before=[p.el.value,p.events.length,p.c.revision,p.c.projectUI.stamp];
  await p.reply();
  assert.deepEqual(Array.from(p.hints(),m=>({...m})),[{op:'suggest',session:p.messages[0].session,
   seq:1,start:value.length,suffix:answer}]);
  assert.deepEqual([p.el.value,p.events.length,p.c.revision,p.c.projectUI.stamp],before);
  p.c.letterSemanticCompletion.setReady(false);assert.equal(p.hints().at(-1).suffix,'');
 }
});
test('no consent, competing provider, non-body, protected or ambiguous input: no bridge call',()=>{
 for(const [opts,value,extra] of [[{enabled:false}],[{foreign:true}],[{id:'subject'}],[{id:'docTitle'}],[{id:'closing'}],
  [{id:'docBody',kind:'纪要'}],[{},'联系人：甲\n'+text],[{},'电话 '+text],[{},'单位代码：测试\n'+text],
  [{},'人 名：合成\n'+text],[{},'单位编　号：测试\n'+text],[{},'证件编号：测试\n'+text],
  [{},'手机\u200b号码\n'+text],[{},'社会信用代码：测试\n'+text],
  [{},'工'.repeat(121)],[{},text+'A'],[{},text,{start:4}],[{},text,{start:4,length:1}],[{limit:text.length}]]){
  const p=page(opts);p.edit(value,extra);p.advance(2000);
  assert.equal(p.requests.length,0,JSON.stringify([opts,value,extra]));assert.equal(p.foreignCalls(),0);
 }
 const p=page({enabled:false});p.edit();p.c.letterSemanticCompletion.setReady(true);
 p.advance(600);assert.equal(p.requests.length,0);
});
test('instant choices and words take precedence, old offer cannot clear a new delayed reply',async()=>{
 const p=page();
 p.c.letterContextCompletion={suggest:()=>({suffix:'',alternatives:['甲项','乙项']})};
 p.edit();p.advance(75);assert.deepEqual([...p.hints()[0].alternatives],['甲项','乙项']);
 p.advance(600);assert.equal(p.requests.length,0);
 p.c.letterContextCompletion.suggest=()=>null;
 p.edit('现场施工单');p.advance(75);assert.equal(p.hints().at(-1).suffix,'位');
 p.advance(600);assert.equal(p.requests.length,0);
 p.edit();p.advance(600);assert.equal(p.hints().length,2);
 await p.reply();assert.equal(p.hints().at(-1).seq,3);assert.equal(p.hints().at(-1).suffix,answer);
});
test('pending and in-flight requests close on cancellation; late replies stay invisible',async()=>{
 for(const stop of [
  p=>{p.c.document.hidden=true;p.fire('visibilitychange');p.c.document.hidden=false},
  p=>p.fire('keydown',p.el,{key:'Escape'}),
  p=>{p.el.selectionStart=1;p.fire('selectionchange');p.el.selectionStart=text.length},
  p=>assert.equal(p.c.letterFormFields.cancelHint(p.messages[0].session,1),true),
  p=>p.fire('blur'),p=>p.fire('focusout',p.el),p=>p.fire('compositionstart',p.el),
  p=>p.fire('pagehide'),p=>p.c.letterCompletion.clear(),p=>p.c.letterSemanticCompletion.setReady(false),
  p=>p.c.letterFormFields.release(p.messages[0].session),p=>p.edit(text,{action:'done'}),
  p=>p.edit(text,{start:1}),p=>p.edit(text,{action:'cancel'})
 ]){
  for(const wait of [null,0,30,599,600]){
   const p=page();p.edit();if(wait!==null)p.advance(wait);stop(p);p.advance(601);
   if(wait!==null){
    assert.equal(p.requests[0].action,'suggest');
    assert.deepEqual(p.requests[1],{action:'cancel',id:p.requests[0].id});
    await p.reply();
   }else assert.equal(p.requests.length,0);
   assert.equal(p.hints().length,0);
  }
 }
});
test('revalidate context both before request and after reply',async()=>{
 for(const change of [
  p=>p.c.webkit.messageHandlers.letterSemantic={postMessage(){p.requests.push('wrong bridge')}},
  p=>p.c.revision++,p=>p.c.projectUI.stamp++,p=>p.c.letterIdentity=Symbol(),
  p=>p.c.projectUI.kind='公告',p=>p.c.document.activeElement=null,p=>p.c.document.hidden=true,
  p=>p.el.marked=true,p=>p.el.selectionStart=1,p=>p.el.value+='甲',p=>p.c.styles=true,
  p=>p.c.conflict=true,p=>p.c.hit=null,p=>p.c.modal=true,p=>p.c.previewSync.imePending=true
 ])for(const after of [false,true]){
  const p=page();p.edit();if(after)p.advance(0);change(p);
  if(after)await p.reply();else{p.advance(1);assert.equal(p.requests.length,0)}
  assert.equal(p.hints().length,0);
 }
});
test('new edit invalidates old result, no over-limit or malformed suffix',async()=>{
 const p=page();p.edit();p.advance(0);p.edit(text+'。');p.advance(0);await new Promise(done=>setImmediate(done));
 assert.deepEqual(p.requests.map(x=>x.action),['suggest','cancel','suggest']);
 await p.reply('旧结果');assert.equal(p.hints().length,0);
 await p.reply();assert.equal(p.hints().at(-1).seq,2);
 for(const value of [answer,'甲1','甲\n乙',null]){
  const q=page({limit:text.length+1});q.edit();q.advance(600);await q.reply(value);
  assert.equal(q.hints().length,0);
 }
});

test('real local cross-sentence choices win; no current match allows fallback',async()=>{
 const p=page({local:true});
 p.edit('现场墙面有渗漏。');p.advance(75);
 assert.ok(p.hints()[0].alternatives.length>1);p.advance(525);assert.equal(p.requests.length,0);
 const plain='现场复查工作已经完成。';
 p.edit(plain);p.advance(600);
 assert.equal(p.requests[0].prefix,plain);
 assert.equal(p.c.letterFormFields.cancelHint(p.messages[0].session,1),false);
 assert.equal(p.c.letterFormFields.cancelHint('stale',2),false);
 await p.reply();assert.equal(p.hints().at(-1).suffix,answer);
});
test('bridge timeout and permission reset never revive an old request',async()=>{
 for(const timeout of [true,false]){
  const p=page();p.edit();p.advance(600);
  if(timeout)p.advance(1700);
  else{p.c.letterSemanticCompletion.setReady(false);p.c.letterSemanticCompletion.setReady(true)}
  assert.deepEqual(p.requests.map(r=>r.action),['suggest','cancel']);
  await p.reply();assert.equal(p.hints().length,0);
 }
});

function grantPrediction(p){
 const a=p.c.letterSemanticCompletion;
 const id=a.registration();
 assert.ok(id);
 assert.equal(a.beginPrediction('0'.repeat(32)),null);
 assert.equal(a.beginPrediction(id),id);
 return id;
}
test('Qwen3 registration alone and revoked grants keep local words and manual input',()=>{
 const p=page({id:'body',local:true,enabled:false}),provider=p.c.letterSemanticCompletion;
 const pending=provider.registration();
 assert.ok(pending);assert.equal(provider.predictor(),null);
 p.edit('请检查消');p.advance(0);
 assert.equal(p.hints().at(-1).suffix,'防设施');
 assert.equal(p.hints().at(-1).prediction,undefined);
 provider.setReady(false);
 assert.equal(provider.beginPrediction(pending),null);
 const granted=grantPrediction(p);
 p.edit('请检查消防');p.advance(0);
 assert.equal(p.hints().at(-1)?.prediction?.grant,granted);
 const old=provider.predictor();
 provider.setReady(false);
 assert.equal(old('工作联系函','body','请检查消防',5),null);
 p.edit('请检查消');p.advance(0);
 assert.equal(p.hints().at(-1).suffix,'防设施');
 assert.equal(p.hints().at(-1).prediction,undefined);
 assert.equal(p.el.value,'请检查消');assert.equal(p.requests.length,0);
});
test('Qwen3 dispatch retains only the current committed edit and checks focus before handoff',()=>{
 for(const id of ['body','docTitle']){
  const ready=page({id,local:true,enabled:false}),grant=grantPrediction(ready);
  ready.edit('请');ready.edit('请核');ready.advance(0);
  const sent=Array.from(ready.hints().filter(h=>h.prediction),h=>[h.prediction.prefix,h.prediction.grant]);
  assert.deepEqual(sent,[['请核',grant]]);
  for(const change of [
   p=>p.c.document.activeElement=null,p=>p.fire('blur'),p=>p.fire('compositionstart',p.el),
   p=>p.el.selectionStart=0,p=>p.c.letterIdentity=Symbol('other'),p=>p.c.letterSemanticCompletion.setReady(false)
  ]){
   const p=page({id,local:true,enabled:false});grantPrediction(p);
   p.edit('请核');change(p);p.advance(0);
   assert.equal(p.hints().some(h=>h.prediction),false,id+' '+change);
   assert.equal(p.el.value,'请核');assert.equal(p.requests.length,0);
  }
 }
});
test('Qwen3 predicts every committed single Han in the native title and body only',()=>{
 for(const id of ['subject','docTitle','body','docBody']){
  const p=page({id,local:true,enabled:false});
  const grant=grantPrediction(p);
  const field=id==='subject'||id==='docTitle'?'title':'body';
  assert.equal(p.messages[0].predictionField,field);
  assert.equal(p.messages[0].kind,id==='docTitle'?'text':'multiline');
  const kind=id.startsWith('doc')?'对外通知':'工作联系函';
  for(const value of ['我','关','关于','关于消防','关于消防设']){
   p.edit(value);p.advance(0);
   assert.deepEqual({...p.hints().at(-1)?.prediction},{field,kind,prefix:value,grant},id+' '+value);
   assert.equal(p.el.value,value);
  }
  assert.equal(p.requests.length,0);
  p.edit('关于消防设备');p.c.letterSemanticCompletion.setReady(false);p.advance(0);
  assert.ok(!p.hints().some(x=>x.prediction?.prefix==='关于消防设备'));
 }
});
test('Qwen3 preserves local candidates, checks privacy before taking only the last line, and never sends right text',()=>{
 const p=page({id:'body',local:true,enabled:false,initial:'\n右文'});
 grantPrediction(p);
 const left='档案中有消防水泵运行记录。\n请先调取消防水泵';
 p.edit(left+'\n右文',{start:left.length});p.advance(0);
 const hit=p.hints().at(-1);
 assert.equal(hit.suffix,'运行记录');
 assert.equal(hit.prediction.prefix,'请先调取消防水泵');
 const previous=p.hints().length;
 p.edit(left+'水\n右文',{start:left.length});p.advance(0);
 assert.equal(p.hints().slice(previous).filter(m=>m.prediction).length,0);
 const armed=p.c.letterSemanticCompletion.predictor();
 for(const v of ['身份证是什么','账号相关','二十元','商户电话\n请提供','明天三时','请不要办理','已完成整改。\n请','甲'.repeat(121),'请复查123']){
  assert.equal(armed('工作联系函','body',v,v.length),null,v);
 }
 for(const field of ['to','detail','topic','level','attachment','closing'])
  assert.equal(armed('工作联系函',field,'请',1),null);
 p.c.letterSemanticCompletion.setReady(false);
 assert.equal(armed('工作联系函','body','请',1),null);
});
test('reference route uses the prior paragraph locally and sends only the current line',()=>{
 const history='档案中有消防水泵运行记录。\n';
 const p=page({id:'body',local:true,enabled:false}),grant=grantPrediction(p);
 let prefix='';
 function commit(word){
  const n=p.hints().length;
  prefix+=word;
  p.edit(history+prefix);p.advance(0);
  assert.equal(p.el.value,history+prefix);
  return p.hints().slice(n);
 }
 assert.ok(commit('').every(h=>!h.prediction));
 for(const [part,suffix] of [['请先调取','消防水泵运行记录'],['消防','水泵运行记录'],['水泵','运行记录']]){
  const offers=commit(part).filter(h=>h.prediction);
  assert.equal(offers.length,1);
  assert.equal(offers[0].suffix,suffix);
  assert.deepEqual({...offers[0].prediction},{field:'body',kind:'工作联系函',prefix,grant});
 }
 assert.ok(commit('运行记录').every(h=>!h.prediction&&!h.suffix&&!h.alternatives));
 assert.equal(p.requests.length,0);
});
