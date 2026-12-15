'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {environment,replica,previous}=require('./restart-host.cjs');
const {draft,picture,sha}=require('./fixtures.cjs');
async function run(){
 const lab=environment(),peer=environment();
 const p={scope:sha('LA05:migration'),draft:draft(),left:picture(6),right:picture(7),wordLogo:picture(8)};
 p.logoHash=sha(Buffer.from(p.wordLogo.url.split(',')[1],'base64'));
 const disk=replica(lab.dir,p.scope),folder=path.join(lab.dir,p.scope);
 let withheld='',waiting=0,out,left,right;
 const options={word:true,probe:'migration-probe.js',invoke:(scope,op,token,...rest)=>{
  assert.equal(scope,p.scope);
  if(op==='read'&&withheld&&token===withheld){withheld='';waiting++;return null}
  return disk.invoke(op,token,...rest);
 }};
 function absent(key){
  assert.ok(!fs.existsSync(path.join(folder,key+'.data')),'未选图被写入');
  for(const file of fs.readdirSync(folder))
   assert.ok(!fs.readFileSync(path.join(folder,file)).includes(key),'未选图的摘要被写入');
 }
 try{
  Object.assign(p,await lab.processRun({...options,old:true},
   page=>page.evaluate(data=>migration.legacy(data),p)));
  absent(p.keys[3]);absent(p.withheld);
  withheld=p.keys[1];
  Object.assign(p,await peer.processRun(options,page=>page.evaluate(data=>migration.peer(data),p)));
  assert.equal(waiting,1);
  assert.ok(fs.existsSync(path.join(folder,p.keys[3]+'.data')));
  withheld=p.keys[3];
  await lab.processRun({...options,interrupt:true},async page=>{
   Object.assign(p,await page.evaluate(data=>migration.upgrade(data),p));
   assert.equal(waiting,2);
   await page.evaluate(data=>migration.afterImport(data),p);
  });
  out=await lab.processRun(options,page=>page.evaluate(data=>migration.reopen(data),p));
  assert.deepEqual(out,{copies:5,photos:4,draftVersions:2,templateVersions:4});
  assert.equal(disk.counts.manifests,9);
  assert.equal((await disk.list()).added.length,9);
  absent(p.withheld);
 }finally{left=lab.finish();right=peer.finish()}
 assert.ok(left.removed&&right.removed&&left.forced===1);
 return {test:'LA-05 / 旧版带图模板与缺图恢复',previous,version:left.version,profiles:2,
  processes:left.generations+right.generations,forcedAfterImport:left.forced,
  delayedPhotos:waiting,unselectedLogoTransmitted:false,dotxBytes:'一致',templateField:'区域名称',
  ...out,manifestWrites:disk.counts.manifests,removed:true,realWord:'未验证',realICloud:'未验证'};
}
if(require.main===module)run().then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{
 console.error(e.stack);process.exitCode=1;
});
module.exports={run};
