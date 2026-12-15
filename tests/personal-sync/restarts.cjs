'use strict';
// Targeted restart probe. No iCloud account, system dialogs, real data or network.
const assert=require('node:assert/strict');
const {environment,replica}=require('./restart-host.cjs');
const {draft,picture,templates,memory,filing,photoSource,sha}=require('./fixtures.cjs');
const sync=require('../../src/personal-sync.js');

async function run(){
 const lab=environment(),servers=new Map(),report=[];
 function server(scope){
  if(!servers.has(scope))servers.set(scope,replica(lab.dir,scope));
  return servers.get(scope);
 }
 const opts={probe:'restart-probe.js',invoke:(scope,...params)=>{
  assert.ok(servers.has(scope));return servers.get(scope).invoke(...params);
 }};
 const other=sha('LA05:synthetic:other'),decoy=server(other);
 const plans=[];
 let sentinel,environmentResult;
 try{
  for(const kind of ['download','prepared','committed']){
   const scope=sha('LA05:synthetic:'+kind),disk=server(scope);
   const lib=sync.open({scope,store:memory(),filing,photoSource,templates});
   const value=draft(),include=(await lib.attachments(value)).map(p=>p.id);
   const root=await lib.save({type:'draft',title:'同名合成稿',value,include});
   assert.equal((await lib.sync(disk)).written,1);
   const p={kind,scope,id:root.id,base:root.rev,groups:root.groups,other,first:!plans.length};
   await lab.processRun({...opts,interrupt:true},async page=>{
    const sample=await page.evaluate(data=>restart.prepare(data),p);
    if(p.first)sentinel=sample;
    assert.ok(sentinel);p.sentinel=sentinel;
    if(kind!=='committed'){
     const next=await lib.restore(p.id);
     next.value.body='迟到的异端改稿';
     next.value.blocks[3].pics[0]=picture(9);
     next.include=(await lib.attachments(next.value)).map(p=>p.id);
     p.newPhoto=next.include[3];
     assert.ok(!include.includes(p.newPhoto));
     p.remote=(await lib.save(next)).rev;
     assert.equal((await lib.sync(disk)).written,1);
    }
    Object.assign(p,await page.evaluate(data=>restart.interrupt(data),p));
    const tokens=(await disk.list()).added;
    assert.equal(tokens.length,2);
    assert.ok(tokens.includes(sha(scope+(p.uploaded||p.remote))));
    assert.equal(disk.counts.manifests,2);
   });
   plans.push(p);
  }
  await lab.processRun(opts,async page=>{
   for(const p of plans){
    const disk=server(p.scope),committed=p.kind==='committed';
    Object.assign(p,await page.evaluate(data=>restart.resume(data),p));
    assert.deepEqual([p.before,p.after],committed?[3,3]:[2,4]);
    assert.equal(disk.counts.manifests,p.after);
    assert.equal((await disk.list()).added.length,p.after);
   }
  });
  await lab.processRun(opts,async page=>{
   for(const p of plans){
    const disk=server(p.scope),before={...disk.counts};
    const verified=await page.evaluate(data=>restart.verify(data),p);
    assert.deepEqual(disk.counts,before);
    assert.deepEqual(verified,{heads:1,photos:4});
    report.push({breakpoint:p.kind,localBefore:p.before,localAfter:p.after,
     published:disk.counts.manifests,received:p.received,conflicts:p.conflicts,
     replayWrites:disk.counts.attempts-before.attempts,...verified});
   }
  });
  assert.deepEqual(decoy.counts,{attempts:0,manifests:0});
 }finally{environmentResult=lab.finish()}
 assert.equal(environmentResult.forced,3);assert.equal(environmentResult.removed,true);
 return {test:'LA-05 / 强制重启，真实 IndexedDB 与隔离模拟目录',...environmentResult,
  foreignWrites:decoy.counts.attempts,report,realICloud:'未验证'};
}
if(require.main===module)run().then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{
 console.error(e.stack);process.exitCode=1;
});
module.exports={run};
