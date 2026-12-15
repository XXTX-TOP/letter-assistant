'use strict';
const assert=require('node:assert/strict');
const {environment}=require('./restart-host.cjs');
const {withHost}=require('./store-host.cjs');
const {draft}=require('./fixtures.cjs');

async function run({postMessage,operations}){
 const a=environment(),b=environment(),requested=[];
 let first,second,info,measuring=false;
 const opts={session:true,probe:'transaction-probe.js',invoke:m=>{
  if(measuring&&m.op==='open'&&!m.index)requested.push(m.token);
  return postMessage(m);
 }};
 try{
  const p=await a.processRun({...opts,probe:'process-recovery-probe.js'},page=>page.evaluate(d=>recoveryProcess.initial(d),draft()));
  const writes=operations.write,commits=operations.commit;
  await b.processRun(opts,page=>page.evaluate(p=>transactionProbe.partial(p),p));
  measuring=true;
  info=await b.processRun(opts,page=>page.evaluate(p=>transactionProbe.refill(p),p));
  assert.deepEqual(requested,[p.last,p.last],'只允许撤权前后各获取一次同一张缺图');
  assert.equal(operations.write,writes);assert.equal(operations.commit,commits);
  assert.equal(info.photos,4);assert.equal(info.repaired,1);
 }finally{first=a.finish();second=b.finish()}
 assert.ok(first.removed&&second.removed);
 return {test:'LA-05 / 已收稿件的单图恢复',version:second.version,profiles:2,
  processes:first.generations+second.generations,distinctOriginalsRequested:new Set(requested).size,
  fetchesIncludingRevoke:requested.length,additionalDirectoryWrites:0,...info,realICloud:'未验证'};
}
withHost(run).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{
 console.error(e.stack);process.exitCode=1;
});
