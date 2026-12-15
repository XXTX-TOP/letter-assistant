'use strict';
// Single focused smoke test. Two independent, synthetic journals and one
// private encrypted folder. No account login, GUI, UI automation or iCloud.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {environment}=require('./restart-host.cjs');
const {withHost}=require('./store-host.cjs');
const {draft,sha}=require('./fixtures.cjs');

async function exercise({postMessage,folder,restart,operations}){
 const a=environment(),b=environment(),report=[];
 const digestFiles=()=>Object.fromEntries(fs.readdirSync(folder).filter(k=>/\.(lar|lad)$/.test(k)).sort()
  .map(name=>{
   const file=path.join(folder,name),{ino,mtimeNs}=fs.statSync(file,{bigint:true});
   return [name,[ino,mtimeNs,sha(fs.readFileSync(file))]];
  }));
 let old=null,lease=null,refused=0,one,two,versions,manifests=0,forced=0;
 const options={probe:'process-recovery-probe.js',session:true,async invoke(m){
  const reply=await postMessage(m);
  if(m.op==='connect'&&reply.authorized){
   lease={scope:reply.scope,lease:reply.lease};
   if(old){
    assert.equal(old.scope,lease.scope);assert.notEqual(old.lease,lease.lease);
    // A captured synthetic stale command must not read or release a new
    // connection even with the same library and protocol version.
    for(const payload of [{op:'list',force:true,cursor:''},{op:'disconnect'}]){
     const answer=await postMessage({space:'personal/v1',...old,...payload});
     assert.deepEqual(answer,{error:'disconnected'});refused++;
    }
    old=null;
   }
  }
  if(m.op==='write'&&m.index)manifests++;
  return reply;
 }};
 try{
  const p=await a.processRun(options,page=>page.evaluate(d=>recoveryProcess.initial(d),draft()));
  const first=digestFiles();assert.equal(Object.keys(first).length,6);
  let previousCommits;
  for(const point of ['download','prepared','committed']){
   const state=await b.processRun({...options,interrupt:true},page=>
    page.evaluate(payload=>recoveryProcess.stopAt(payload),{point,p}));
   assert.equal(state.actual,point);
   assert.equal(state.versions,point==='committed'?2:0);
   old=lease;
   await restart();forced++;
   assert.deepEqual(await postMessage({space:'personal/v1',op:'status'}),{connected:false,savedFolder:false});
   const snapshot=digestFiles();
   for(const [key,value] of Object.entries(first))assert.deepEqual(snapshot[key],value);
   if(point==='committed'){
    assert.equal(Object.keys(snapshot).length,8);
    assert.match(state.changed,/^[a-f0-9]{64}$/);
    p.changed=state.changed;previousCommits=snapshot;
   }else assert.deepEqual(snapshot,first);
   report.push({point,localVersions:state.versions,directoryManifests:manifests});
  }
  assert.equal(manifests,2);
  p.latest=await b.processRun(options,page=>page.evaluate(p=>recoveryProcess.resume(p),p));
  assert.equal(manifests,3);
  const commits=operations.commit;
  versions=await a.processRun(options,page=>page.evaluate(p=>recoveryProcess.receive(p),p));
  assert.equal(versions,3);assert.equal(operations.commit,commits);
  const after=digestFiles();
  assert.equal(manifests,3);assert.equal(Object.keys(after).length,10);
  for(const [key,value] of Object.entries(previousCommits))assert.deepEqual(after[key],value);
  assert.equal(refused,6);
 }finally{one=a.finish();two=b.finish()}
 assert.equal(forced,3);assert.equal(two.forced,3);assert.equal(one.forced,0);assert.ok(one.removed&&two.removed);
 return {test:'LA-05 / 加密目录进程与页面同时中断',browser:one.version,profiles:2,
  browserStarts:one.generations+two.generations,forcedBrowser:two.forced,forcedNative:forced,report,
  refusedStaleCommands:refused,reconciled:1,newOfflineRevision:1,manifests,versions,photos:4,
  originalCiphertextUnchanged:8,realICloud:'未验证'};
}
withHost(exercise).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{
 console.error(e.stack);process.exitCode=1;
});
