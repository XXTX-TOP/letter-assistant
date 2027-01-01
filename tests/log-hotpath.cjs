// Run as a standalone Node process. One synthetic completion, no UI, database or benchmark.
'use strict';
const assert=require('node:assert/strict');
let wall=Date.now(),mono=11,allowed=true,idle,reads=0;
const start=wall;
globalThis.window=globalThis.document={addEventListener(){}};
if(!globalThis.navigator)globalThis.navigator={};
Object.defineProperty(globalThis,'performance',{value:{now:()=>{reads++;return mono}},configurable:true});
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
 const beforeRequest=reads;
 trace.request();
 assert.equal(reads-beforeRequest,1,'CP_REQUEST shares one monotonic sample for elapsed and detail');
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
 mono+=2;wall+=2;
 const beforeShown=reads;
 trace.shown(1);
 assert.equal(reads-beforeShown,1,'CP_SHOWN shares one monotonic sample for elapsed and detail');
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
 // Reuse code, never the state of a different keystroke. Interleave two
 // surfaces, close one and receive its delayed reply after a document change.
 const a=letterCompletionLog.begin('body'),b=letterCompletionLog.begin('form');
 assert.notEqual(a,b);
 assert(Object.isFrozen(Object.getPrototypeOf(a)));
 assert(Object.isFrozen(Object.getPrototypeOf(log.beginActivity('form'))));
 assert.equal(JSON.stringify(a),'{}');
 for(const method of ['step','end','route','request','shown','native','modelAction','localAction','queued','late','undo']){
  assert.equal(typeof a[method],'function');
  assert.equal(a[method],b[method],'shared handler '+method);
 }
 const ticket={};a.wait(ticket);assert.equal(letterCompletionLog.read(ticket),a);
 a.route('word');b.route('context');a.shown(1);a.end('CP_ACCEPT','explicit');b.shown(2);
 a.undo();a.undo();b.end('CP_REJECT','explicit');
 log.newDocument();assert(!a.active()&&!b.active());a.late();b.late();
 const added=log.events().filter(e=>e.trace&&e.trace!==rows[0].trace);
 assert.deepEqual(added.map(e=>[e.code,e.values.surface,e.values.source]),[
  ['CP_INPUT',0,0],['CP_INPUT',1,0],['CP_ROUTE',0,3],['CP_ROUTE',1,5],
  ['CP_SHOWN',0,3],['CP_ACCEPT',0,3],['CP_SHOWN',1,5],['CP_UNDO',0,3],['CP_REJECT',1,5]
 ]);
 assert.notEqual(added[0].trace,added[1].trace);
 assert(added.every(e=>e.trace===added[e.values.surface].trace));
 const proof=log.report().proof.slice(rows.length);
 assert.deepEqual(proof,[...added.filter(e=>e.values.surface===0),...added.filter(e=>e.values.surface===1)]);
 console.log('PASS shared handlers and independent routing, undo and late-reply state');
})().catch(e=>{console.error(e);process.exitCode=1});
