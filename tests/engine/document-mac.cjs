'use strict';
// Exercise the actual Mac vocabulary modules. No model, system input,
// permissions, account or private source documents are involved here.
require('../hosted-only.cjs');
const vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const assert=require('node:assert/strict');
const bytes=fs.readFileSync('src/rust/document.wasm');
const payload=fs.readFileSync('src/document-core.js','utf8').replace('%%DOCUMENT_WASM%%',bytes.toString('base64'))
 .replace('%%DOCUMENT_DIGEST%%',crypto.createHash('sha256').update(bytes).digest('hex'));
const mac=require('../load-mac-context.cjs')
 .replace('const letterCollocations=(()=>{','const letterCollocations=globalThis.coll=(()=>{')
 .replace('const letterWordPrediction=(()=>{','const letterWordPrediction=globalThis.slot=(()=>{')
 .replace('return Object.freeze({suggest,resolve});','return Object.freeze({suggest,resolve,prefixTerms,dict:()=>index??=prepare()});');
const code=mac.replace(/(const letterWordPrediction=[\s\S]*?)return Object\.freeze\(\{suggest\}\);/,'$1return Object.freeze({suggest,prepare,latest});');
function load(enabled){
 const idle=[],traps=new Set();
 let api;
 const wasm={...WebAssembly,compile:WebAssembly.compile,Module:WebAssembly.Module,Instance:class{
  constructor(m){
   api=new WebAssembly.Instance(m).exports;
   this.exports={...api};
   for(const name of ['cue','stems'])this.exports[name]=(...args)=>{
    if(traps.has(name))throw Error('interrupted');
    return api[name](...args);
   };
  }
 }};
 const ctx=vm.createContext({from64:s=>Buffer.from(s,'base64'),crypto:crypto.webcrypto,
  WebAssembly:wasm,requestIdleCallback:f=>idle.push(f)});
 vm.runInContext((enabled?payload:'')+'\n'+code,ctx);
 const calls=arg=>JSON.stringify([ctx.coll.resolve(arg),ctx.slot.suggest(arg)]);
 return {ctx,idle,traps,calls,api:()=>api};
}
const next=()=>new Promise(r=>setImmediate(r));
// Timings include the JS bridge. The guard verifies that each timed batch
// consumed the same result, independently of the full correctness checks.
function paired(name,f,g){
 const rows=[[],[]];
 const n=1000;
 for(let r=0;r<11;r++){
  const results=[];
  for(const i of (r%2?[1,0]:[0,1])){
   const func=i?g:f;
   const start=process.hrtime.bigint();
   let sum=0;
   for(let k=0;k<n;k++)sum+=func(k);
   if(r>=2)rows[i].push(Number(process.hrtime.bigint()-start)/1e6);
   results.push(sum);
  }
  assert.equal(results[0],results[1]);
 }
 console.log('PAIR',name,n,'ms',...rows.map(row=>row.sort((a,b)=>a-b)[4]));
}
const samples=[
 ['档案中有消防水泵运行记录。','请调取消防水泵'],
 ['各部门请配合安排。','请归档'],
 ['园区将分区消杀。','请提前告知'],
 ['本次议题是排班。','请申请换'],
 ['属于售后事项。','请申请换'],
 ['现场电梯出现异响。','请提供'],
 ['档案中有停水通知。','另请整理发言']
].map(([prior,clause])=>({history:[prior],heading:'',clause,room:32,title:false,allowGeneral:true}));
function heap(){global.gc?.();return process.memoryUsage().heapUsed}
(async()=>{
 const t=load(true),js=load(false);
 const d=t.ctx.coll.dict(),w=t.ctx.slot.prepare();
 const plain=js.ctx.coll.dict(),topics=js.ctx.slot.prepare();
 for(const a of samples)assert.equal(t.calls(a),js.calls(a));
 await vm.runInContext('letterDocumentCore.prepare()',t.ctx);
 assert.equal(t.idle.length,3);
 const initial=heap();
 t.idle.splice(0).forEach(f=>f());await next();
 const ready=heap();
 assert(d.scan&&d.cue&&w.scan,'all three Mac indexes must be live');
 assert.equal(d.complete.size+d.starts.size,0);
 // Independent original prefix-expansion oracle, including the period
 // before module readiness and the path used after an exception.
 const expanded=new Map();
 for(const word of plain.complete)for(let i=2;i<word.length;i++){
  const key=word.slice(0,i);
  if(!expanded.has(key))expanded.set(key,[]);
  expanded.get(key).push(word);
 }
 assert(plain.starts.size<expanded.size);
 let stems=0,cues=0;
 for(const word of [...plain.complete,...expanded.keys()]){
  const s='甲'+word,hit=d.scan(s);
  let depth=0;
  for(let n=2;n<=Math.min(plain.longestWord,s.length);n++)if(plain.complete.has(s.slice(-n)))depth=n;
  assert.equal(hit.depth,depth);
  for(let n=Math.max(2,depth);n<=Math.min(10,plain.longestWord-1,s.length);n++){
   const rows=expanded.get(s.slice(-n));
   assert.equal(JSON.stringify(js.ctx.coll.prefixTerms(plain.starts,s.slice(-n))),JSON.stringify(rows));
   assert.equal(JSON.stringify(hit.get(n)),JSON.stringify(rows));
   if(rows)stems++;
  }
 }
 for(const [pool,width,fn,max] of [[plain.byCue,plain.longestCue,d.cue,72],[topics.cues,topics.maxCue,w.scan,64]]){
  for(const word of pool.keys())for(const end of ['','出现异响','甲'.repeat(max)]){
   const text='电梯'+word+end,lo=Math.max(0,text.length-max);
   let expected=null;
   for(let e=text.length;e>lo+1&&!expected;e--)for(let n=Math.min(width,e-lo);n>=2;n--){
    if(pool.has(text.slice(e-n,e))){expected={end:e,n};break}
   }
   assert.equal(JSON.stringify(fn(text)),JSON.stringify(expected));
   assert.equal(t.ctx.slot.latest(text,w),js.ctx.slot.latest(text,topics));
   cues++;
  }
 }
 for(const a of samples)assert.equal(t.calls(a),js.calls(a));
 const contexts=samples.map(a=>'近期本部门正在整理此前的资料，另有日常任务需沟通协调，'+a.history[0]);
 paired('cue',i=>js.ctx.slot.latest(contexts[i%contexts.length],topics).length,
              i=>t.ctx.slot.latest(contexts[i%contexts.length],w).length);
 paired('collocations',i=>js.ctx.coll.resolve(samples[i%samples.length]).terms.length,
                       i=>t.ctx.coll.resolve(samples[i%samples.length]).terms.length);
 const api=t.api();
 assert(new Uint16Array(api.memory.buffer,api.input(),api.capacity()).every(x=>!x));
 t.traps.add('cue');t.traps.add('stems');
 for(const a of samples)assert.equal(t.calls(a),js.calls(a));
 assert(!t.ctx.coll.dict().scan&&!w.scan);
 assert(new Uint16Array(api.memory.buffer,api.input(),api.capacity()).every(x=>!x));
 console.log('PASS Mac public prefix order, latest topic, recovery',
  {terms:plain.complete.size,buckets:expanded.size,coldBuckets:plain.starts.size,stems,cues,initial,ready,linear:api.memory.buffer.byteLength});
})().catch(e=>{console.error(e);process.exitCode=1});
