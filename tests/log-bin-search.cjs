// One in-memory daily histogram. Count boundary reads, never wall-clock speed.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('src/diagnostics.js','utf8'),probe={reads:0};
const ctx={probe,navigator:{},window:{addEventListener(){}},document:{addEventListener(){}},
 performance:{now:()=>12},Date:class extends Date{static now(){return Date.UTC(2027,0,1,12)}},
 crypto:require('node:crypto').webcrypto,setTimeout:()=>1,clearTimeout(){}};
// Observe the existing table only inside this isolated context.
const observed=src.replace(/const edges=(\[[^\]]+\]);/,'const edges=new Proxy($1,{' +
 'get(a,k){if(k!=="length")probe.reads++;return a[k]}});' +
 'probe.edges=Array.from(edges);probe.row=()=>lastBucket?.bins.get("CP_CONTEXT");');
assert.notEqual(observed,src);
vm.runInNewContext(observed,ctx);
(async()=>{
 const log=ctx.letterLog,trace=log.beginActivity('body');
 const edges=Array.from(probe.edges),expected=edges.map(()=>0),upper=[];
 let shortMax=0,worst=0;
 function check(ms){
  const index=edges.findIndex(bound=>ms<=bound);
  assert(index>=0);
  probe.reads=0;
  trace.step('CP_CONTEXT','dictionary',undefined,undefined,ms);
  expected[index]++;upper.push(edges[index]);
  assert.deepEqual(Array.from(probe.row()),expected,'wrong bin for '+ms);
  if(ms<=8)shortMax=Math.max(shortMax,probe.reads);
  worst=Math.max(worst,probe.reads);
 }
 for(const bound of edges){
  check(bound);
  if(bound<edges.at(-1))check(bound===0?Number.MIN_VALUE:bound+bound*Number.EPSILON);
 }
 const marker='SYNTHETIC_PRIVATE_VALUE';
 for(const ms of [-1,600001,NaN,Infinity,marker,{marker}])trace.step('CP_CONTEXT','dictionary',undefined,undefined,ms);
 assert.deepEqual(Array.from(probe.row()),expected);
 const history=await log.history(),metric=history.total.metrics.find(m=>m.name==='CP_CONTEXT');
 assert.equal(metric.count,upper.length);
 for(const q of [50,95,99])assert.equal(metric['p'+q],upper[Math.ceil(q*upper.length/100)-1]);
 assert(!JSON.stringify(history).includes(marker));
 await log.clear();assert.equal(probe.row(),undefined);
 console.log('Inclusive edges and just above:',upper.length,'short max:',shortMax,'global max:',worst);
 assert(worst<=6);
 assert(shortMax<=4,'short samples should use at most four boundary reads');
})().catch(error=>{console.error(error);process.exitCode=1});
