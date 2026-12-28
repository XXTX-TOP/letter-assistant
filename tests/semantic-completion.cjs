'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'../src/semantic-completion.js'),'utf8');
(async()=>{
 let provider,changes=0,calls=[],reply;
 const context={letterCompletion:{registerProvider(p){if(provider)return false;provider=p;return true},providerChanged(){changes++}},
  webkit:{messageHandlers:{letterSemantic:{postMessage(m){calls.push(JSON.parse(JSON.stringify(m)));return m.action==='suggest'?new Promise(r=>reply=r):Promise.resolve(true)}}}},
  crypto:webcrypto,setTimeout,clearTimeout,Promise,Uint8Array,AbortController};
 vm.runInNewContext(source,context);
 assert(provider);assert(!provider.enabled());
 const good=Object.freeze({kind:'函',prefix:'关于事项，'});
 assert.equal(await provider.suggest(good,new AbortController().signal),null);assert.equal(calls.length,0);
 context.letterSemanticCompletion.setReady(true);assert(provider.enabled());assert.equal(changes,1);
 for(const invalid of [{kind:'未知',prefix:'关于事项，'},{kind:'函',prefix:'2026年事项，'},{kind:'函',prefix:'房号待核对，'},
   {kind:'函',prefix:'关于事项，',document:'Forbidden'},{kind:'函',prefix:'字'.repeat(121)}]){
  assert.equal(await provider.suggest(invalid,new AbortController().signal),null);
 }
 assert.equal(calls.length,0);
 let signal=new AbortController(),pending=provider.suggest(good,signal.signal);
 assert.deepEqual(Object.keys(calls[0]).sort(),['action','id','kind','prefix']);
 assert.equal(calls[0].prefix,good.prefix);assert.match(calls[0].id,/^[0-9a-f]{32}$/);
 reply('请协助核实。');assert.equal(await pending,'请协助核实。');
 pending=provider.suggest(good,new AbortController().signal);reply('新增2026号');assert.equal(await pending,null);
 signal=new AbortController();pending=provider.suggest(good,signal.signal);const id=calls.at(-1).id;signal.abort();
 assert.equal(await pending,null);assert.deepEqual(calls.at(-1),{action:'cancel',id});reply('请协助核实。');
 // The controller supplies only its bounded committed left window. Identical
 // current clauses receive different prior public topic context.
 const prefix='有关事项，敬请',make=context.letterSemanticCompletion.contextFor;
 const prior='此前待整理。当前事项待明确。现场渗漏。排水需要检查。';
 const wrapped=make('函',prefix,prior+'\n'+prefix);
 assert.equal(wrapped.prefix,prefix);assert(wrapped.recent.includes('排水'));
 assert(!wrapped.recent.includes('此前待整理'));
 const different=make('函',prefix,'配电设施待检查。\n'+prefix);
 assert.notEqual(wrapped.recent,different.recent);
 let n=calls.length;
 for(const prior of ['房号待核实。','2026年排水。']){
  assert.equal(await provider.suggest(make('函',prefix,prior+'\n'+prefix),new AbortController().signal),null);
 }
 assert.equal(calls.length,n);
 // Block the same sensitive labels before either a portable provider or
 // the native bridge can observe them. Fixtures contain no real identifiers.
 const gate=context.letterSemanticCompletion.providerContext;
 assert.deepEqual(gate('函',prefix,prior+'\n'+prefix),wrapped);
 assert.equal(gate('函',prefix,'甲'.repeat(240-prefix.length)+prefix,'乙'),null);
 assert.deepEqual(gate('函',prefix,'前文。'+prefix,'乙'),make('函',prefix,prefix));
 for(const marker of ['账号','密 钥','账户','密码','银行卡','合同编号','金额','单价','邮箱','验证码','联系人','设备编号']){
  const text=marker+'待核实。';
  assert.equal(gate('函',text,text),null,'protected current line');
  assert.equal(gate('函',prefix,text+'\n'+prefix),null,'protected recent context');
  for(const ctx of [{kind:'函',prefix:text},{...good,recent:text}]){
   const rejected=provider.suggest(ctx,new AbortController().signal);
   assert.equal(calls.length,n,'no protected request may reach the bridge');
   assert.equal(await rejected,null);
  }
 }
 assert.equal(gate('函',prefix,'密\n钥待核实。\n'+prefix),null);
 pending=provider.suggest(wrapped,new AbortController().signal);
 assert.deepEqual(Object.keys(calls.at(-1)).sort(),['action','id','kind','prefix','recent']);
 assert.equal(calls.at(-1).recent,wrapped.recent);
 reply('排查渗漏原因。');assert.equal(await pending,'排查渗漏原因。');
 const minutes=make('纪要',prefix,'消防联动需要核对。\n'+prefix);
 pending=provider.suggest(minutes,new AbortController().signal);assert.equal(calls.at(-1).kind,'纪要');reply('核实联动情况。');assert.equal(await pending,'核实联动情况。');
 signal=new AbortController();pending=provider.suggest(different,signal.signal);const contextualID=calls.at(-1).id;signal.abort();
 assert.equal(await pending,null);assert.deepEqual(calls.at(-1),{action:'cancel',id:contextualID});
 reply('核实配电设施。');
 pending=provider.suggest(good,new AbortController().signal);context.letterSemanticCompletion.setReady(false);reply('请协助核实。');
 assert.equal(await pending,null);assert(!provider.enabled());assert.equal(changes,2);
 // Simulate a manual tool pause and resume before the old worker replies.
 context.letterSemanticCompletion.setReady(true);
 pending=provider.suggest(good,new AbortController().signal);const oldReply=reply,oldID=calls.at(-1).id;
 context.letterSemanticCompletion.setReady(false);
 assert.equal(await pending,null);assert(calls.some(c=>c.action==='cancel'&&c.id===oldID));
 const beforeResume=calls.length;
 context.letterSemanticCompletion.setReady(true);
 assert.equal(calls.length,beforeResume,'resume must not initiate inference');
 oldReply('请协助核实。');
 pending=provider.suggest(good,new AbortController().signal);reply('请协助核实。');
 assert.equal(await pending,'请协助核实。');
 context.letterSemanticCompletion.setReady(false);
 // Portable startup must not claim the shared slot without a real capability.
 let late,attempts=0,lateChanges=0,lateCalls=0;
 const lateContext={letterCompletion:{registerProvider(p){attempts++;if(late)return false;late=p;return true},providerChanged(){lateChanges++}},crypto:webcrypto,setTimeout,clearTimeout,Promise,Uint8Array,AbortController};
 vm.runInNewContext(source,lateContext);assert.equal(attempts,0);assert.equal(late,undefined);
 lateContext.letterSemanticCompletion.setReady(true);assert.equal(attempts,0);assert.equal(lateChanges,0);
 lateContext.webkit={messageHandlers:{letterSemantic:{}}};lateContext.letterSemanticCompletion.setReady(true);assert.equal(attempts,0);
 lateContext.webkit.messageHandlers.letterSemantic={postMessage(){lateCalls++;return Promise.resolve(null)}};
 lateContext.letterSemanticCompletion.setReady(false);assert.equal(attempts,0,'late disabled bridge does not claim slot');
 lateContext.letterSemanticCompletion.setReady(true);assert.equal(attempts,1);assert(late.enabled());assert.equal(lateCalls,0);
 lateContext.letterSemanticCompletion.setReady(false);assert(!late.enabled());
 lateContext.letterSemanticCompletion.setReady(true);assert.equal(attempts,1,'same provider only');assert.equal(lateCalls,0);
 // A preexisting provider owns the slot; the native adapter cannot replace it,
 // mark itself ready or cause a cancellation of an unrelated provider.
 let rejected=0,foreignChanges=0;
 const occupied={...lateContext,letterCompletion:{registerProvider(){rejected++;return false},providerChanged(){foreignChanges++}}};
 vm.runInNewContext(source,occupied);assert.equal(rejected,1);occupied.letterSemanticCompletion.setReady(true);assert.equal(rejected,2);assert.equal(foreignChanges,0);assert.equal(lateCalls,0);

 // A capability receipt is not a grant. Only the same editor, provider
 // and bridge can use it after a delayed worker startup or tool pause.
 for(const refused of [false,undefined,1,()=>{throw Error('registration rejected')}]){
  const blocked={...context,letterCompletion:{registerProvider(){return typeof refused==='function'?refused():refused}}};
  vm.runInNewContext(source,blocked);
  assert.equal(blocked.letterSemanticCompletion.registration(),null);
 }
 const missing={};vm.runInNewContext(source,missing);assert.equal(missing.letterSemanticCompletion,undefined);
 assert.equal(occupied.letterSemanticCompletion.registration(),null);assert.equal(foreignChanges,0);
 for(const replace of ['controller','adapter','handler','method','register']){
  let p,release,registrations=0;
  const sent=[],handler={postMessage(m){
   sent.push(m);return m.action==='suggest'?new Promise(r=>release=r):Promise.resolve(true)
  }};
  const local={...context,letterCompletion:{registerProvider(v){registrations++;p=v;return true}},
   webkit:{messageHandlers:{letterSemantic:handler}}};
  vm.runInNewContext(source,local);
  const api=local.letterSemanticCompletion,id=api.registration();
  assert.match(id,/^[0-9a-f]{32}$/);assert.equal(api.registration(),id);assert(!p.enabled());
  assert.equal(api.setReady(true,'invalid'),null);assert(!p.enabled());
  assert.equal(api.setReady(true,id),id);assert(p.enabled());assert.equal(sent.length,0);
  const before=p.suggest(good,new AbortController().signal),old=release;
  api.setReady(false,id);assert.equal(await before,null);assert(!p.enabled());
  assert.equal(api.registration(),id);assert.equal(api.setReady(true,id),id);
  old('请协助核实。');assert.deepEqual(sent.map(v=>v.action),['suggest','cancel']);
  const current=p.suggest(good,new AbortController().signal);
  const foreign=()=>assert.fail('must not forward to replacement');
  switch(replace){
   case 'controller':local.letterCompletion={registerProvider:foreign};break;
   case 'adapter':local.letterSemanticCompletion={};break;
   case 'handler':local.webkit.messageHandlers.letterSemantic={postMessage:foreign};break;
   case 'method':handler.postMessage=foreign;break;
   case 'register':local.letterCompletion.registerProvider=foreign;break;
  }
  assert.equal(api.setReady(true,id),null,replace);
  release('请协助核实。');assert.equal(await current,null);assert(!p.enabled());
  assert.equal(await p.suggest(good,new AbortController().signal),null);
  assert.deepEqual(sent.map(v=>v.action),['suggest','cancel','suggest','cancel']);
  assert.equal(sent[2].id,sent[3].id);assert.equal(registrations,1);
  assert.notEqual(api.registration(),id);assert(!p.enabled());
 }
 const key=context.letterSemanticCompletion.registration();
 context.letterSemanticCompletion.setReady(false);
 assert.equal(context.letterSemanticCompletion.setReady(true,key),null);assert(!provider.enabled());
 console.log('PASS live editor receipt, explicit grant, pause, stop, bridge and controller replacement');
 console.log('PASS shared semantic provider opt-in, bounded context, stale/cancel, no arbitrary suffix data');
})().catch(e=>{console.error(e);process.exitCode=1});
