'use strict';
// One process per sample. Synthetic Mac module in Node; no AppKit or model.
require('../hosted-only.cjs');
const path=require('node:path'),{execFileSync}=require('node:child_process');
const vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const assert=require('node:assert/strict');

async function sample(root){
 const read=name=>fs.readFileSync(path.join(root,'src',name));
 const bytes=read('rust/document.wasm');
 const core=read('document-core.js').toString().replace('%%DOCUMENT_WASM%%',bytes.toString('base64'))
  .replace('%%DOCUMENT_DIGEST%%',crypto.createHash('sha256').update(bytes).digest('hex'));
 const ctx=vm.createContext({from64:s=>Buffer.from(s,'base64'),crypto:crypto.webcrypto,requestIdleCallback:f=>idle.push(f)});
 const idle=[];
 const mac=require(path.resolve(root,'tests/load-mac-context.cjs'))
  .replace('const letterCollocations=(()=>{','const letterCollocations=globalThis.coll=(()=>{')
  .replace('const letterWordPrediction=(()=>{','const letterWordPrediction=globalThis.slot=(()=>{');
 vm.runInContext(core+'\n'+mac,ctx);
 const heap=()=>{global.gc();return process.memoryUsage().heapUsed};
 const query=()=>{
  const input={history:['园区将分区消杀。'],heading:'',clause:'请提前告知',room:32,title:false,allowGeneral:true};
  return JSON.stringify([ctx.coll.resolve(input),ctx.slot.suggest(input)]);
 };
 const initial=heap(),beforeKiB=process.resourceUsage().maxRSS;
 const a=process.hrtime.bigint(),first=query();
 const startMs=Number(process.hrtime.bigint()-a)/1e6;
 const preGCHeld=process.memoryUsage().heapUsed,firstKiB=process.resourceUsage().maxRSS;
 const cold=heap();
 await vm.runInContext('letterDocumentCore.prepare()',ctx);
 const tasks=idle.length;
 idle.splice(0).forEach(f=>f());
 await new Promise(r=>setImmediate(r));
 assert.equal(query(),first);
 const warm=heap();
 return {first,initial,beforeKiB,preGCHeld,firstKiB,cold,warm,startMs,tasks};
}
if(process.argv[3]==='one')sample(process.argv[2]).then(row=>console.log(JSON.stringify(row)));
else{
 let expected;
 const results={base:[],next:[]};
 for(let i=0;i<5;i++)for(const name of (i%2?['next','base']:['base','next'])){
  const root=name==='base'?process.argv[2]:'.';
  const row=JSON.parse(execFileSync(process.execPath,['--expose-gc',__filename,root,'one']));
  expected??=row.first;assert.equal(expected,row.first);
  if(name==='next')assert.equal(row.tasks,3);
  delete row.first;
  results[name].push(row);
 }
 for(const [name,rows] of Object.entries(results)){
  const med=property=>rows.map(r=>r[property]).sort((a,b)=>a-b)[2];
  console.log('MAC HEAP',name,JSON.stringify({initial:med('initial'),beforeKiB:med('beforeKiB'),preGCHeld:med('preGCHeld'),firstKiB:med('firstKiB'),cold:med('cold'),warm:med('warm'),startMs:med('startMs'),rows}));
 }
}
