'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'../src/semantic-completion.js'),'utf8');
(async()=>{
 let provider,changes=0,calls=[],reply;
 const context={letterCompletion:{registerProvider(p){assert(!provider);provider=p},providerChanged(){changes++}},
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
 pending=provider.suggest(good,new AbortController().signal);context.letterSemanticCompletion.setReady(false);reply('请协助核实。');
 assert.equal(await pending,null);assert(!provider.enabled());assert.equal(changes,2);
 console.log('PASS shared semantic provider opt-in, bounded context, stale/cancel, no arbitrary suffix data');
})().catch(e=>{console.error(e);process.exitCode=1});
