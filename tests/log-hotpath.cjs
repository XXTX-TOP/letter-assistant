// Run as a standalone Node process. One synthetic completion, no UI, database or benchmark.
'use strict';
const assert=require('node:assert/strict');
let wall=Date.now(),mono=11,allowed=true,idle;
const start=wall;
globalThis.window=globalThis.document={addEventListener(){}};
if(!globalThis.navigator)globalThis.navigator={};
Object.defineProperty(globalThis,'performance',{value:{now:()=>mono},configurable:true});
Date.now=()=>wall;
globalThis.letterPersonal={enabled:()=>allowed};
globalThis.setTimeout=()=>1;
globalThis.clearTimeout=()=>{};
globalThis.requestIdleCallback=cb=>{assert(!idle);idle=cb;return 1};
globalThis.cancelIdleCallback=()=>{idle=null};
require('../src/diagnostics.js');
require('../src/log-trace.js');
(async()=>{
 const log=globalThis.letterLog;
 log.configure(1,'补全');
 const trace=globalThis.letterCompletionLog.begin('body',true);
 wall++;mono++;
 trace.request();
 trace.step('CP_CONTEXT',undefined,undefined,0);
 // Count operations only during the synchronous steps. No duration thresholds.
 const finite=Number.isFinite,indexOf=Array.prototype.indexOf;
 let checks=0,scans=0;
 try{
  Number.isFinite=n=>{if(n===1.25)checks++;return finite(n)};
  Array.prototype.indexOf=function(...args){
   if(args[0]==='general'&&this[0]==='unknown')scans++;
   return indexOf.apply(this,args);
  };
  trace.route('general',1.25);
  trace.step('CP_GENERATE',undefined,2,600000);
  trace.step('CP_RANK',undefined,2,0.5);
 }finally{Number.isFinite=finite;Array.prototype.indexOf=indexOf}
 assert.equal(checks,1,'share duration validation between bins and detail');
 assert.equal(scans,1,'reuse only the current fixed source index');
 const marker='SYNTHETIC_PRIVATE_09';
 trace.route(marker,600001);
 trace.step('CP_CONTEXT',marker,marker,marker);
 trace.route('dictionary',NaN);
 trace.step('CP_FILTER','filtered',1,42);
 mono+=2;wall+=2;trace.shown(1);
 assert.equal(log.events().filter(e=>e.trace).length,0);
 assert.equal(typeof idle,'function');
 const pending=idle;idle=null;mono+=12;wall+=12;pending();
 allowed=false;trace.step('CP_CACHE','hit');allowed=true;
 log.newDocument();trace.step('CP_STALE','changed');
 assert.equal(trace.active(),false);
 const report=log.report(),daily=(await log.history()).total;
 assert(!JSON.stringify([report,daily]).includes(marker));
 const rows=report.proof;
 assert.deepEqual(rows.map(e=>e.code),['CP_INPUT','CP_REQUEST','CP_CONTEXT','CP_ROUTE','CP_GENERATE','CP_RANK',
  'CP_ROUTE','CP_CONTEXT','CP_ROUTE','CP_FILTER','CP_SHOWN']);
 assert.deepEqual(rows.map(e=>e.ms),[0,1,0,1.25,600000,0.5,0,0,0,0,3]);
 assert.deepEqual(rows.map(e=>e.values.source),[0,0,0,4,4,4,0,0,2,2,2]);
 assert.equal(rows[0].values.reason,1);
 assert.deepEqual(rows[7].values,{surface:0,source:0,reason:0});
 assert(rows[0].trace&&rows.every(e=>e.trace===rows[0].trace));
 assert.deepEqual(rows.map(e=>[e.time-start,e.mono]),[[0,11],...Array(9).fill([1,12]),[3,14]]);
 assert.equal(report.activity.counts.reduce((n,r)=>n+r.n,0),rows.length);
 assert.equal(daily.counts.filter(r=>r.code.startsWith('CP_')).reduce((n,r)=>n+r.n,0),rows.length);
 for(const list of [report.metrics,daily.metrics]){
  assert.deepEqual(Object.fromEntries(list.map(r=>[r.name,r.count])),
   {CP_REQUEST:1,CP_CONTEXT:1,CP_ROUTE:1,CP_GENERATE:1,CP_RANK:1,CP_SHOWN:1});
 }
 console.log('PASS one synthetic trace: 11 rows, 6 timing samples, 1 duration check, 1 route lookup across 3 steps, original clocks, privacy and invalidation');
})().catch(e=>{console.error(e);process.exitCode=1});
