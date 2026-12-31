// One isolated journal. Count label construction, not elapsed time or heap bytes.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const button={},built=[];
let allowed=true;
const ctx=vm.createContext({
 navigator:{},performance:{now:()=>1},crypto:require('node:crypto').webcrypto,
 window:{addEventListener(){}},document:{addEventListener(){},getElementById:id=>id==='logButton'?button:null},
 letterPersonal:{enabled:()=>allowed},setTimeout(){return 1},clearTimeout(){},built
});
// Observe the three immutable display arrays only inside this script context.
vm.runInContext(`
 const freeze=Object.freeze;
 Object.freeze=value=>{
  if(Array.isArray(value)&&['网页正文','未确定','无'].includes(value[0]))built.push(value.length);
  return freeze(value);
 };
`,ctx);
for(const file of ['diagnostics','log-trace','log-ui']){
 const source=fs.readFileSync('src/'+file+'.js','utf8').replace('%%VERSION%%','1.2.3')
  .replace('%%DIAGNOSTIC_COMMIT%%','unknown');
 vm.runInContext(source,ctx,{filename:file+'.js'});
}
(async()=>{
 const log=ctx.letterLog;
 assert.deepEqual(Array.from(log.events(),r=>r.code),['START','READY']);
 assert.deepEqual(built,[],'idle journal constructed display labels');
 log.add('SAVE',{source:36});
 log.add('SAVE',{source:37});
 assert.equal(log.events().at(-2).values.source,36);
 assert.equal(log.events().at(-1).values.source,undefined);
 const event=log.beginActivity('mac');
 event.step('CP_SHOWN','prediction','requested',1,1);
 allowed=false;event.step('CP_SHOWN','prediction','requested',1,1);allowed=true;
 assert.deepEqual(built,[],'numeric logging required display labels');
 const history=await log.history();
 const axes=history.axes;
 assert.deepEqual(built,[7,37,43]);
 assert(Object.isFrozen(axes)&&Object.values(axes).every(Object.isFrozen));
 assert.equal(log.axes,axes);
 const report=log.report();
 assert.equal(report.axes,axes);
 assert.match(report.markdown,/Mac 工具 · 逐字模型 · 仅完成请求 × 1/);
 const shown=history.total.counts.find(c=>c.code==='CP_SHOWN');
 assert.deepEqual([shown.surface,shown.source,shown.reason,shown.n],[6,36,42,1]);
 // A restored record must not acquire extra labels from invalid numeric IDs.
 const counts=[shown,{...shown,surface:7},{...shown,source:37},{...shown,reason:43}];
 const restored=log.report({...report,activity:{counts}});
 assert.equal(restored.axes,axes);
 assert.deepEqual(Array.from(restored.activity.counts),[shown]);
 assert.deepEqual(built,[7,37,43],'a subsequent reader rebuilt the labels');
 console.log('PASS idle and numeric logging: 0 label arrays, history + live/saved reports: 1 frozen table (7/37/43); bounds and consent preserved');
})().catch(e=>{console.error(e);process.exitCode=1});
