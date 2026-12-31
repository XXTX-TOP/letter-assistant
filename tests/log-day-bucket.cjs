// Count only same-day aggregate lookups. No elapsed-time assertions or real storage.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const first=new Date(2027,0,1,12).valueOf(),second=new Date(2027,0,2,12).valueOf();
let wall=first,allowed=true,hits=0,dayReads=0,binReads=0;
class Clock extends Date{static now(){return wall}}
class ObservedMap extends Map{
 get(key){
  const row=super.get(key);
  if(row&&row.date===key&&row.counts instanceof Map&&row.bins instanceof Map)hits++;
  if(Array.isArray(row)&&row[0]?.startsWith?.('CP_'))dayReads++;
  if(typeof key==='string'&&key.startsWith('CP_')&&Array.isArray(row))binReads++;
  return row;
 }
}
const ctx=vm.createContext({Map:ObservedMap,Date:Clock,navigator:{},performance:{now:()=>1},
 crypto:require('node:crypto').webcrypto,letterPersonal:{enabled:()=>allowed},
 window:{addEventListener(){}},document:{addEventListener(){}},setTimeout:()=>1,clearTimeout(){}});
for(const name of ['diagnostics','log-trace'])vm.runInContext(fs.readFileSync('src/'+name+'.js','utf8'),ctx);
(async()=>{
 const log=ctx.letterLog;
 assert.equal(log.mode,0);
 assert.equal(log.events()[0].code,'START');
 hits=0;
 const t=ctx.letterCompletionLog.begin('body');
 t.request();t.step('CP_CONTEXT',undefined,undefined,0);
 t.route('dictionary',0.1);t.step('CP_GENERATE',undefined,1,0.1);
 t.step('CP_RANK',undefined,1,0);t.shown(1);
 assert.equal(hits,0,'a warmed day was looked up again before the hint');
 const codes=['CP_INPUT','CP_REQUEST','CP_CONTEXT','CP_ROUTE','CP_GENERATE','CP_RANK','CP_SHOWN'];
 const report=log.report();
 assert.deepEqual(Array.from(report.activity.counts,c=>c.code),codes);
 assert.equal(report.proof.length,0);
 wall=second;t.end('CP_REJECT','explicit');
 wall=first;allowed=false;t.step('CP_CACHE','hit');allowed=true;
 log.beginActivity('body').step('CP_INPUT','rule');
 wall=second;
 const {days,total}=await log.history();
 const stages=row=>Array.from(row.counts,c=>c.code).filter(k=>k.startsWith('CP_'));
 assert.equal(days.length,2);
 assert.deepEqual(stages(days[0]),['CP_REJECT']);
 assert.deepEqual(stages(days[1]),[...codes,'CP_INPUT']);
 assert.equal(total.metrics.filter(m=>m.name.startsWith('CP_')).length,6);
 await log.clear();
 t.step('CP_INPUT','ime');
 log.beginActivity('body').step('CP_SHOWN','rule',undefined,1,1);
 assert.deepEqual(stages((await log.history()).total),['CP_SHOWN']);
 await log.clear();
 const next=()=>{
  const active=ctx.letterCompletionLog.begin('body');
  active.request();active.step('CP_CONTEXT',undefined,undefined,0);
  active.route('dictionary',.1);active.step('CP_GENERATE',undefined,1,.1);
  active.step('CP_RANK',undefined,1,0);active.shown(1);
 };
 next();dayReads=binReads=0;next();
 console.log('second identical route: daily count and histogram lookups',dayReads,binReads);
 assert.equal(dayReads,0);assert.equal(binReads,0);
 const row=log.beginActivity('form');
 row.step('CP_SHOWN','word','explicit',1,NaN);
 row.step('CP_SHOWN','word','explicit',1,.25);
 row.step('CP_SHOWN','word','explicit',1,.5);
 allowed=false;row.step('CP_SHOWN','word','explicit',1,1);allowed=true;
 next();wall=first;next();next();wall=second;next();
 const view=await log.history();
 const shown=d=>Array.from(d.counts).filter(c=>c.code==='CP_SHOWN').map(c=>[c.surface,c.source,c.n]);
 assert.deepEqual(shown(view.days[0]),[[0,2,4],[1,3,3]]);
 assert.deepEqual(shown(view.days[1]),[[0,2,2]]);
 assert.deepEqual(shown(log.report().activity),[[0,2,6],[1,3,3]]);
 assert.equal(view.total.metrics.find(m=>m.name==='CP_SHOWN').count,8);
 assert.equal(log.report().proof.length,0);
 await log.clear();next();
 assert.deepEqual(shown((await log.history()).total),[[0,2,1]]);
 console.log('PASS 7 ordered events, no repeated day lookup, 6 timings, rollover, clock reversal, opt-out and clear');
})().catch(e=>{console.error(e);process.exitCode=1});
