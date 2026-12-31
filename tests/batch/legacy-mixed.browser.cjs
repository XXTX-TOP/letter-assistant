'use strict';
// Only the old writer is simulated. Use the built app and native IndexedDB in
// two pages of one throwaway, offline profile. One collision plus a cache primer.
const assert=require('node:assert/strict');
assert.equal(process.platform,'linux');
require('../hosted-only.cjs');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url'),path=require('node:path');
const start=pathToFileURL(path.resolve('dist/LetterAssistant.html')).href;

async function setup(context,errors){
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('outbound')});
 await page.goto(start);
 await page.locator('[data-lc-action=batch]').first().click();
 await page.locator('#bxKind').waitFor();
 await page.evaluate(()=>{
  const t=letterBatchCatalog.list().find(x=>x.title==='通知'),flow=letterBatchFlow;
  const headers=t.fields.map(f=>f.label);
  globalThis.mixedPlan=ids=>flow.plan(t,{headers,rows:ids.map((id,i)=>({line:i+2,issues:[],
   cells:t.fields.map(f=>f.key==='recordId'?id:f.key==='docNo'?'':f.example)}))},flow.autoMap(t,headers));
  globalThis.withV1=async(mode,body)=>{
   const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('letter.post1619.batch.v1',1);
    req.onupgradeneeded=()=>req.transaction.abort(); // Must already exist in this origin.
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
   });
   try{
    return await new Promise((resolve,reject)=>{
     const tx=db.transaction(['heads','versions','claims'],mode);
     tx.onabort=()=>reject(tx.error||Error('fixture aborted'));
     const requests=body(name=>tx.objectStore(name));
     tx.oncomplete=()=>resolve(requests.map(r=>r.result));
    });
   }finally{db.close()}
  };
 });
 return page;
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const errors=[],context=await browser.newContext({offline:true});
  const current=await setup(context,errors),old=await setup(context,errors);
  const plain='A-0001',dirty='A-\u20600001';
  const first=await current.evaluate(async id=>{
   const p=globalThis.mixedBatch=await mixedPlan(['primer',id]);
   // Run only row one; the pending row keeps the original template object and stamp.
   const warm=await letterBatchFlow.run({...p,items:[p.items[0]]});
   return [p.items.map(i=>[i.action,i.docNo]),warm.completed,p.items[0].failure||''];
  },plain);
  assert.deepEqual(first,[[['create',''],['create','']],1,'']);

  const inserted=await old.evaluate(async id=>{
   const p=await mixedPlan([id]),item=p.items[0],templateId=p.template.id;
   if(item.action!=='create'||item.id!==id||item.docNo)throw Error('unexpected fixture');
   const made=await letterBatchRender.render(p.template,item,1,p.mask,1);
   const head={id,templateId,version:1,templateVersion:p.template.version,hash:item.hash,
    docNo:'',state:'draft',manual:true,token:'legacy',stamp:'v1',at:1,filename:made.root+'.docx',
    bytes:made.bytes,sha:made.sha,draftBytes:made.draft.size,draftSha:await letterBatchRender.fingerprint(made.draft)};
   const version={...head,values:item.values,docx:made.docx,draft:made.draft};
   // v1's unnumbered write: both rows, no identity claim. Wait for transaction completion.
   await withV1('readwrite',s=>[s('heads').add(head),s('versions').add(version)]);
   return withV1('readonly',s=>[s('heads').count(),s('versions').count(),s('claims').count()]);
  },dirty);
  assert.deepEqual(inserted,[2,2,1]);

  const proof=await current.evaluate(async([plain,dirty])=>{
   const p=mixedBatch,item=p.items[1],L=letterBatchLedger;
   const result=await letterBatchFlow.run({...p,items:[item]});
   const counts=await withV1('readonly',s=>[s('heads').count(),s('versions').count(),s('claims').count()]);
   const fresh=(await mixedPlan([plain])).items[0];
   const original=await L.latest(p.template.id,dirty);
   const saved=await L.files(original);
   return {result,reason:item.failure||'',counts,refresh:fresh.action,issues:fresh.issues,
    duplicate:!!await L.latest(p.template.id,plain),original:[saved.id,original.token,original.manual,saved.version]};
  },[plain,dirty]);
  assert.equal(proof.refresh,'blocked');
  assert.match(proof.issues.join(' '),/不可见/);
  assert.deepEqual(proof.result,{completed:0,failures:1,stopped:false},JSON.stringify(proof));
  assert.match(proof.reason,/不可见/);
  assert.deepEqual(proof.counts,inserted);
  assert.equal(proof.duplicate,false);
  assert.deepEqual(proof.original,[dirty,'legacy',true,1]);
  assert.deepEqual(errors,[]);
  console.log('PASS mixed v1 late insert, stale commit rejected, fresh preview blocked, old revision preserved');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
