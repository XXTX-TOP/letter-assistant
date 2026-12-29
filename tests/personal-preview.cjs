'use strict';
// Local fixtures only. The ordinary app never loads the private preview script.
const vm=require('node:vm'), assert=require('node:assert/strict'), path=require('node:path'),fs=require('node:fs');
const {webcrypto}=require('node:crypto');
const read=key=>fs.readFileSync(path.join(__dirname,'..',key),'utf8');
const options=read('packaging/personal-options.js');
function fixture({store=new Map(),protocol='file:',other=false,blocked=false}={}){
 const events={},changes=[],work=new Map();
 let id=0;
 const storage={
  getItem(k){if(blocked)throw Error('quota');return store.get(k)??null},
  setItem(k,v){if(blocked)throw Error('quota');store.set(k,v)}
 };
 const e={location:{protocol},localStorage:storage,
  setTimeout(f){work.set(++id,f);return id},clearTimeout(i){work.delete(i)},
  addEventListener:(name,f)=>{events[name]=f},letterLog:{configure:m=>changes.push(m)},
  document:{hidden:false,getElementById:()=>null,addEventListener:(name,f)=>{events[name]=f}},
  projectUI:{cancelPendingSave(){changes.push('cancel')},flush(){changes.push('flush')}},
  revision:0,savedRevision:0,storeTimer:0};
 e.top=other?{}:e;
 vm.runInNewContext(options,e);
 return {api:e.letterPersonal,changes,work,events};
}
const state=new Map(),a=fixture({store:state});
for(const k of ['review','log','explore','save','restore']){
 assert.equal(a.api.enabled(k),true);
 assert.equal(a.api.apply(k,0),false);
 assert.equal(a.api.apply(k,false),true);
}
assert.equal(a.api.apply('__proto__',true),false);
assert.deepEqual(a.changes,[0,'cancel']);
const b=fixture({store:state});
for(const k of ['review','log','explore','save','restore'])assert.equal(b.api.enabled(k),false);
assert.equal(b.api.apply('review',true),true);
assert.equal(b.work.size,1);
b.events.compositionstart();assert.equal(b.work.size,0);
assert.equal(fixture({other:true}).api,undefined);
assert.equal(fixture({protocol:'https:'}).api,undefined);
assert.equal(fixture({blocked:true}).api.enabled('log'),false);
let learns=0;const api={setEnabled:()=>{++learns;return true}};
a.api.bindLearning(api,false);b.api.bindLearning(api,false);
assert.equal(learns,1);
fixture().api.bindLearning(api,true);assert.equal(learns,1);
fixture({blocked:true}).api.bindLearning(api,false);assert.equal(learns,1);
console.log('PASS private preferences, retained off, storage refusal, composition and first-visit scope');
const connector=read('src/semantic-completion.js');
for(const variant of ['display','withdraw','endpoint']){
 const e={crypto:webcrypto,letterCompletion:{registerProvider(){return true},providerChanged(){}},
  webkit:{messageHandlers:{letterSemantic:{postMessage(){assert.fail('unexpected inference')}}}}};
 vm.runInNewContext(connector,e);
 const a=e.letterSemanticCompletion,token=a.registration();
 assert.equal(a.predictor(),null);
 if(variant==='withdraw')a.setReady(false);
 if(variant==='endpoint')e.webkit.messageHandlers.letterSemantic={postMessage(){}};
 assert.equal(a.beginPrediction(token)===token,variant==='display');
 assert.equal(!!a.predictor(),variant==='display');
}
console.log('PASS no premature requests, revoked or changed endpoint remains off');
