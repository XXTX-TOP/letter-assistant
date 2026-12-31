// A synthetic completion burst, with a frozen clock and no persistent storage.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const noon=new Date(2027,0,1,12).valueOf();
let allowed=true,idle,wall=noon+12*3600000-10,mono=100;
const ctx=vm.createContext({
 navigator:{},document:{addEventListener(){}},window:{addEventListener(){}},
 crypto:require('node:crypto').webcrypto,letterPersonal:{enabled:()=>allowed},
 performance:{now:()=>mono},Date:class extends Date{static now(){return wall}},
 setTimeout:()=>1,clearTimeout(){},
 requestIdleCallback(fn){assert(!idle);idle=fn;return 1},cancelIdleCallback(){idle=null}
});
const source=fs.readFileSync('src/diagnostics.js','utf8');
const anchor=" add('START');connect();";
assert.equal(source.split(anchor).length,2);
vm.runInContext(source.replace(anchor,anchor+'globalThis.status=()=>[backlog.length,counts.size];'),ctx);
vm.runInContext(fs.readFileSync('src/log-trace.js','utf8'),ctx);
const log=ctx.letterLog,stages=r=>Array.from(r.counts,c=>c.code).filter(c=>c.startsWith('CP_'));
const count=(r,code)=>r.counts.filter(c=>c.code===code).reduce((s,c)=>s+c.n,0);
const ms=(r,code)=>r.metrics.find(x=>x.name===code)?.count;
const drain=()=>{const f=idle;idle=null;f()};
(async()=>{
 log.configure(1,'补全');
 const t=ctx.letterCompletionLog.begin('body',true);
 t.request();t.step('CP_CONTEXT',undefined,undefined,0);t.route('dictionary',.25);
 wall+=20;mono+=20;t.step('CP_GENERATE',undefined,1,1);t.step('CP_RANK',undefined,1,.5);t.shown(1);
 // No extra buffer, no per-event counter writes on the detailed input path.
 assert.deepEqual(Array.from(ctx.status()),[7,0]);
 const first=await log.history();
 assert.deepEqual(Array.from(ctx.status()),[7,7]);
 assert.equal(first.days.length,2);
 assert.deepEqual(stages(first.days[1]),['CP_INPUT','CP_REQUEST','CP_CONTEXT','CP_ROUTE']);
 assert.deepEqual(stages(first.days[0]),['CP_GENERATE','CP_RANK','CP_SHOWN']);
 assert.equal(ms(first.total,'CP_CONTEXT'),1);
 assert.equal(log.events().filter(e=>e.trace).length,0);
 const marker='SYNTHETIC_PRIVATE';
 t.step('CP_CONTEXT',undefined,undefined,{marker});
 t.step('CP_CONTEXT',undefined,undefined,NaN);
 t.step('CP_CONTEXT',undefined,undefined,600001);
 t.step('CP_FAULT','error',undefined,0);
 t.step('CP_FAULT','error',undefined,0);
 t.step('CP_STALE','changed');
 drain();
 const report=log.report(),again=await log.history();
 assert.equal(count(report.activity,'CP_CONTEXT'),4);
 assert.equal(count(again.total,'CP_CONTEXT'),4);
 assert.equal(ms(again.total,'CP_CONTEXT'),1);
 assert.equal(count(again.total,'CP_FAULT'),2);
 assert.equal(count(report.activity,'CP_FAULT'),2);
 assert.equal(report.proof.filter(e=>e.code==='CP_FAULT').length,1);
 assert.equal(report.activity.discarded,1);
 assert(!JSON.stringify([report,again]).includes(marker));
 assert.deepEqual(stages(report.activity).slice(-2),['CP_FAULT','CP_STALE']);
 // Saturated detail still counts every aggregate. Reserved fault slots still work.
 await log.clear();mono+=2000;log.configure(1,'补全');
 const burst=log.beginActivity('body');
 for(let i=0;i<124;i++)burst.step('CP_GENERATE','dictionary',undefined,1,10);
 burst.step('CP_FAULT','rule','error',undefined,100);
 assert.equal(ctx.status()[0],121);
 log.newDocument();assert.equal(idle,null);
 burst.step('CP_GENERATE','dictionary',undefined,1,20);
 const full=log.report(),saved=await log.history();
 assert.equal(full.activity.discarded,4);
 assert.equal(count(saved.total,'CP_GENERATE'),124);
 assert.equal(count(full.activity,'CP_GENERATE'),124);
 assert.equal(ms(saved.total,'CP_GENERATE'),124);
 assert.equal(count(saved.total,'CP_FAULT'),1);
 assert.equal(count(full.activity,'CP_FAULT'),1);
 // A dismissed diagnostic session must not carry queued payload to the next document.
 await log.clear();log.configure(1,'补全');
 const old=log.beginActivity('body');
 old.step('CP_SHOWN','rule',undefined,1,10);
 const cancelled=idle;allowed=false;log.configure(0);allowed=true;cancelled();old.step('CP_SHOWN','rule',undefined,1,10);
 assert.equal(count((await log.history()).total,'CP_SHOWN'),0);
 log.configure(1,'补全');
 const next=log.beginActivity('body');
 next.step('CP_SHOWN','rule',undefined,1,10);
 const stale=idle;await log.clear();stale();
 assert.equal(count((await log.history()).total,'CP_SHOWN'),0);
 assert.deepEqual(Array.from(ctx.status()),[0,0]);
 console.log('PASS 7 pending stages at midnight, ordered read before idle, invalid timings, full buffer, fault reserve, revocation and clear');
})().catch(e=>{console.error(e);process.exitCode=1});
