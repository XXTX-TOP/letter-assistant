'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'../src/semantic-completion.js'),'utf8');
(async()=>{
 let provider,changes=0,calls=[],reply;
 const context={letterCompletion:{registerProvider(p){assert(!provider);provider=p;return true},providerChanged(){changes++}},
  webkit:{messageHandlers:{letterSemantic:{postMessage(m){calls.push(JSON.parse(JSON.stringify(m)));return m.action==='suggest'?new Promise(r=>reply=r):Promise.resolve(true)}}}},
  crypto:webcrypto,setTimeout,clearTimeout,Promise,Uint8Array,AbortController};
 for(const controller of [undefined,{},...([false,undefined,1].map(value=>({registerProvider:()=>value})))]){
  const missing={...context,letterCompletion:controller};
  vm.runInNewContext(source,missing);
  assert.equal(missing.letterSemanticCompletion,undefined);
 }
 const offline={...context,letterCompletion:{registerProvider:()=>true},webkit:undefined};
 vm.runInNewContext(source,offline);
 assert.equal(offline.letterSemanticCompletion.available(),false);
 offline.webkit=context.webkit;
 assert.equal(offline.letterSemanticCompletion.available(),true);
 offline.letterCompletion={};
 assert.equal(offline.letterSemanticCompletion.available(),false);
 assert.equal(calls.length,0);
 vm.runInNewContext(source,context);
 assert.equal(context.letterSemanticCompletion.available(),true);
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
 pending=provider.suggest(wrapped,new AbortController().signal);
 assert.deepEqual(Object.keys(calls.at(-1)).sort(),['action','id','kind','prefix','recent']);
 assert.equal(calls.at(-1).recent,wrapped.recent);
 reply('排查渗漏原因。');assert.equal(await pending,'排查渗漏原因。');
 signal=new AbortController();pending=provider.suggest(different,signal.signal);const contextualID=calls.at(-1).id;signal.abort();
 assert.equal(await pending,null);assert.deepEqual(calls.at(-1),{action:'cancel',id:contextualID});
 reply('核实配电设施。');
 pending=provider.suggest(good,new AbortController().signal);context.letterSemanticCompletion.setReady(false);reply('请协助核实。');
 assert.equal(await pending,null);assert(!provider.enabled());assert.equal(changes,2);
 console.log('PASS shared semantic provider opt-in, bounded context, stale/cancel, no arbitrary suffix data');
})().catch(e=>{console.error(e);process.exitCode=1});
