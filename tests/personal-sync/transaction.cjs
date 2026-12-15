'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {environment}=require('./restart-host.cjs');
const {withHost}=require('./store-host.cjs');
const {draft}=require('./fixtures.cjs');
async function run(){
 return withHost(async({postMessage,folder})=>{
  const first=environment(),second=environment();
  let manifests=0,one,two,absent,versions;
  const opts={probe:'transaction-probe.js',session:true,invoke:m=>{
   if(m.op==='write'&&m.index)manifests++;
   return postMessage(m);
  }};
  try{
   const p=await first.processRun({...opts,interrupt:true},page=>page.evaluate(x=>transactionProbe.seed(x),draft()));
   assert.equal(manifests,1);
   absent=await second.processRun(opts,page=>page.evaluate(x=>transactionProbe.receive(x),p));
   assert.equal(absent,5);assert.equal(manifests,1);
   versions=await first.processRun(opts,page=>page.evaluate(x=>transactionProbe.reconcile(x),p));
   assert.equal(manifests,2);
   assert.equal(fs.readdirSync(folder).filter(name=>name.endsWith('.lar')).length,2);
  }finally{one=first.finish();two=second.finish()}
  assert.ok(one.removed&&two.removed&&one.forced===1);
  return {test:'LA-05 / 实际入库事务撤权',browser:one.version,adapter:'d406d9d',profiles:2,
   processes:one.generations+two.generations,forced:one.forced,aborted:['versions.put','objects.add'],
   unstoredObjects:absent,versions,manifestAttempts:manifests,realICloud:'未验证'};
 });
}
if(require.main===module)run().then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{
 console.error(e.stack);process.exitCode=1;
});
module.exports={run};
