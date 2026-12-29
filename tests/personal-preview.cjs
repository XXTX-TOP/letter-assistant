'use strict';
// Local fixtures only. The ordinary app never loads the private preview script.
const vm=require('node:vm'), assert=require('node:assert/strict'), path=require('node:path'),fs=require('node:fs');
const {webcrypto}=require('node:crypto');
const read=key=>fs.readFileSync(path.join(__dirname,'..',key),'utf8');
const options=read('packaging/personal-options.js');
function fixture({store=new Map(),protocol='file:',other=false,blocked=false,home=false,source=options}={}){
 const events={},changes=[],work=new Map();
 let id=0;
 const storage={
  getItem(k){if(blocked)throw Error('quota');return store.get(k)??null},
  setItem(k,v){if(blocked)throw Error('quota');store.set(k,v)}
 };
 const e={location:{protocol},localStorage:storage,
  setTimeout(f){work.set(++id,f);return id},clearTimeout(i){work.delete(i)},
  addEventListener:(name,f)=>{events[name]=f},
  removeEventListener:(name,f)=>{if(events[name]===f)delete events[name]},
  letterLog:{configure:m=>changes.push(m)},
  document:{hidden:false,getElementById:()=>null,addEventListener:(name,f)=>{events[name]=f}},
  projectUI:{cancelPendingSave(){changes.push('cancel')},flush(){changes.push('flush')}},
  revision:0,savedRevision:0,storeTimer:0};
 e.top=other?{}:e;
 if(home){
  e.letterDocumentCenter={state:()=>({home:true,loaded:false})};
  for(const field of ['storeTimer','projectUI','revision','savedRevision'])delete e[field];
 }
 vm.runInNewContext(source,e);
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
// Load exactly the private script that packaging will sign. No hidden editor.
{
 const source=require('node:child_process').execFileSync('python3',['-IB',path.join(__dirname,'../packaging/personal_options.py')],{encoding:'utf8'});
 const {learningIds}=require('../src/professional-word-candidates.js');
 const {KEY,createPreferences}=require('../src/adaptive-completion.js');
 const home=(store,more={})=>fixture({source,store,home:true,...more});
 const data=new Map(),cfg=home(data);
 assert.equal(data.size,0);
 assert.equal(cfg.api.snapshot().learning,true);
 assert.equal(cfg.api.snapshot().learningAvailable,true);
 assert.equal(data.size,0,'opening settings has no side effects');
 for(const key of ['save','restore','review','explore','log','learning']){
  assert.equal(cfg.api.apply(key,false),true);
  assert.equal(cfg.api.snapshot()[key],false);
 }
 assert.equal(cfg.work.size,0);
 assert.deepEqual(cfg.changes,[0]);
 const restart=home(data);
 for(const key of ['save','restore','review','explore','log','learning'])
  assert.equal(restart.api.snapshot()[key],false);
 const prefs=createPreferences(learningIds,{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)});
 restart.api.bindLearning(prefs,true);
 assert.equal(restart.events.storage,undefined);
 assert.equal(restart.api.snapshot().learning,false);
 assert.equal(restart.api.apply('learning',true),true);
 assert.equal(prefs.change(learningIds[0],1),1);
 const changed=home(data);
 assert.equal(changed.api.apply('learning',false),true);
 assert.deepEqual(JSON.parse(data.get(KEY)).counts,[[learningIds[0],1]]);
 const otherWindow=home(data);
 assert.equal(otherWindow.api.snapshot().learningAvailable,true);
 otherWindow.events.storage({key:KEY});
 assert.equal(otherWindow.api.apply('learning',true),false);
 const malformed=new Map([[KEY,'{"enabled":true,"counts":[["private",1]],"v":1}']]);
 const broken=home(malformed);
 assert.equal(broken.api.snapshot().learningAvailable,false);
 assert.equal(broken.api.apply('learning',true),false);
 assert.equal(malformed.size,1);
 assert.equal(home(new Map(),{blocked:true}).api.apply('learning',true),false);
 assert.equal(home(new Map(),{blocked:true}).api.snapshot().available,false);
 assert.equal(home(data,{protocol:'https:'}).api,undefined);
 assert.equal(home(data,{other:true}).api,undefined);
 console.log('PASS signed options input: home only, no drafts, restart, opt-out, retained counters, stale and invalid storage');
}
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
