// Single synthetic completion, no UI, storage or elapsed-time threshold.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const start=Date.UTC(2027,0,1,12),marker='PRIVATE_TEST_ONLY';
let wall=start,mono=10,idle=null,allowed=true;
const ctx=vm.createContext({navigator:{},document:{addEventListener(){}},window:{addEventListener(){}},
 crypto:require('node:crypto').webcrypto,letterPersonal:{enabled:()=>allowed},
 Date:class extends Date{static now(){return wall}},performance:{now:()=>mono},
 setTimeout:()=>1,clearTimeout(){},
 requestIdleCallback(fn){assert.equal(idle,null);idle=fn;return 1},cancelIdleCallback(){idle=null}});
const src=fs.readFileSync('src/diagnostics.js','utf8'),anchor=" add('START');connect();";
assert.equal(src.split(anchor).length,2);
// Count scheduler entries, not elapsed time. No hooks in shipped code.
vm.runInContext(src.replace(anchor,anchor+`
 globalThis.inspect={backlog,events,schedules:0};
 const scheduleOnce=scheduleBatch;
 scheduleBatch=()=>{globalThis.inspect.schedules++;scheduleOnce()};
`),ctx);
vm.runInContext(fs.readFileSync('src/log-trace.js','utf8'),ctx);
const {letterLog:log,inspect:{backlog,events}}=ctx;
const tick=()=>{wall++;mono+=.25};
const stages=['CP_INPUT','CP_REQUEST','CP_CONTEXT','CP_ROUTE','CP_GENERATE','CP_RANK','CP_SHOWN'];
(async()=>{
 log.configure(1,'补全');
 const trace=ctx.letterCompletionLog.begin('body');
 tick();trace.request();
 tick();trace.step('CP_CONTEXT',undefined,undefined,0);
 tick();trace.route('dictionary',.5);
 tick();trace.step('CP_GENERATE',undefined,1,.5);
 tick();trace.step('CP_RANK',undefined,1,.25);
 tick();trace.shown(1);
 assert.deepEqual(Array.from(backlog,e=>e.code),stages);
 const schedules=ctx.inspect.schedules;
 const nested=backlog.filter(e=>Object.values(e).some(v=>v&&typeof v==='object')).length;
 assert.equal(events().filter(e=>e.trace).length,0);
 const run=idle;idle=null;wall+=50;mono+=50;run();
 const rows=events().filter(e=>e.trace);
 const payloads=new Set(rows.map(e=>e.values)).size;
 const report=log.report();
 assert.deepEqual(Array.from(report.proof,e=>e.code),stages);
 assert.deepEqual(Array.from(report.proof,e=>e.ms),[0,.25,0,.5,.5,.25,1.5]);
 assert.deepEqual(Array.from(report.proof,e=>[e.time,e.mono]),stages.map((_,i)=>[start+i,10+i*.25]));
 assert.deepEqual(Array.from(report.proof,e=>e.values.source),[0,0,0,2,2,2,2]);
 assert.deepEqual(Array.from(report.proof,e=>e.values.count),[undefined,undefined,undefined,undefined,1,1,1]);
 assert(report.proof.every(e=>e.trace&&e.trace===report.proof[0].trace&&e.repeat===1));
 assert.equal(report.metrics.length,6);
 assert.deepEqual(Array.from(report.activity.counts,e=>e.n),Array(7).fill(1));
 report.proof[4].values.count=99;
 assert.equal(report.proof[5].values.count,1);
 assert.equal(log.events().at(-3).values.count,1);
 // Never admit caller-owned objects. Missing, zero and the upper bound are distinct.
 const other=log.beginActivity('form');
 for(const count of [marker,0,65535,65536,{marker}])other.step('CP_GENERATE','rule',marker,count,0);
 other.step('CP_FAULT','rule','error',undefined,4);
 other.step('CP_FAULT','rule','error',undefined,4);
 assert(!JSON.stringify(backlog).includes(marker));
 const next=log.report();
 assert.deepEqual(Array.from(next.proof.slice(7),e=>e.values.count),[undefined,0,65535,undefined,undefined,undefined]);
 assert(!Object.hasOwn(next.proof[7].values,'count'));
 assert.equal(next.incident.at(-1).code,'CP_FAULT');
 assert.equal(next.activity.discarded,1);
 assert.equal(next.activity.counts.find(e=>e.code==='CP_FAULT').n,2);
 assert(!JSON.stringify([next,await log.history()]).includes(marker));
 other.step('CP_CACHE','rule','miss');
 const revoked=idle;allowed=false;log.configure(0);allowed=true;
 log.configure(1,'补全');revoked();
 assert(!log.events().some(e=>e.code==='CP_CACHE'));
 const last=log.beginActivity('body');
 last.step('CP_INPUT','unknown','ime');const stale=idle;
 await log.clear();stale();last.step('CP_REQUEST','rule');
 assert.equal(idle,null);assert.equal(backlog.length,0);
 const empty=log.report();
 for(const list of [empty.events,empty.proof,empty.incident,empty.metrics,empty.activity.counts,(await log.history()).days])
  assert.equal(list.length,0);
 console.log('7 stages, 6 timings; scheduler entries:',schedules,'nested payloads:',nested,'stored field objects:',payloads);
 assert.equal(schedules,1,'one scheduling call for one pending batch');
 assert.equal(nested,0,'do not allocate nested records on the input path');
 assert.equal(payloads,3,'reuse only identical adjacent fields in one request');
 assert(rows.every(e=>Object.isFrozen(e.values)));
 console.log('PASS clocks, fields, independent reads, failure deduplication, privacy, revocation and clear');
})().catch(error=>{console.error(error);process.exitCode=1});
