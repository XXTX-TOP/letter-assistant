'use strict';
// Hosted only. Two pages share a fresh origin, never a user's browser profile.
require('../hosted-only.cjs');
const assert=require('node:assert/strict');
assert.equal(process.platform,'linux');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url'),path=require('node:path');
const start=pathToFileURL(path.resolve('dist/LetterAssistant.html')).href;

async function setup(context,errors){
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('outbound')});
 await page.goto(start);
 await page.locator('[data-lc-action=batch]').first().click();
 await page.locator('#bxKind').waitFor();
 await page.evaluate(()=>{
  const L=letterBatchLedger;
  const t=id=>({id,version:'1',mode:'general',numbered:false,fields:[{key:'recordId'},{key:'body'}]});
  globalThis.testIdClaimPreview=async(templateId,recordId,body='合成')=>{
   const template=t(templateId),{previous}=await L.snapshot(template);
   const {items:[item]}=await letterBatchRecords.plan({template,previous,rows:[{line:2,values:{recordId,body}}]});
   globalThis.testIdClaimPending={template,item};
   return item.action;
  };
  globalThis.testIdClaimSave=async()=>{
   const {template,item}=testIdClaimPending;
   const docx=new Blob([item.values.body]),draft=new Blob(['{}']);
   const made={docx,draft,bytes:docx.size,root:'sample',sha:await letterBatchRender.fingerprint(docx)};
   try{
    const head=await L.commit(template,item,made,item.previous,crypto.randomUUID());
    return {id:head.id,version:head.version};
   }catch(error){return {error:error.message}}
  };
 });
 return page;
}
async function race(pages,templateId,variant){
 const ids=['A-0001',variant];
 // Neither transaction starts until both previews have completed.
 const plans=await Promise.all(pages.map((p,i)=>p.evaluate(args=>testIdClaimPreview(...args),[templateId,ids[i]])));
 assert.deepEqual(plans,['create','create']);
 const results=await Promise.all(pages.map(p=>p.evaluate(()=>testIdClaimSave())));
 const winners=results.filter(r=>r.version===1);
 assert.equal(winners.length,1,JSON.stringify(results));
 const winner=winners[0].id,loser=ids.find(id=>id!==winner);
 assert.ok(ids.includes(winner));
 assert.match(results.find(r=>r.error).error,/不可见/);
 const state=await pages[0].evaluate(async({templateId,winner,loser})=>{
  const L=letterBatchLedger;
  const {previous,claims}=await L.snapshot({id:templateId,mode:'Contract'});
  const blocked=await testIdClaimPreview(templateId,loser);
  const update=await testIdClaimPreview(templateId,winner,'修订');
  const saved=await testIdClaimSave();
  const head=await L.latest(templateId,winner);
  const first=await L.revision(head,1);
  await L.guard(head,'manual');
  return [previous.map(x=>x.id),claims.length,!!await L.latest(templateId,loser),blocked,
   update,saved.version,first.id,await testIdClaimPreview(templateId,winner,'再次修订')];
 },{templateId,winner,loser});
 assert.deepEqual(state,[[winner],0,false,'blocked','update',2,winner,'blocked']);
}
async function legacy(page){
 // A pre-upgrade writer left a protected head without an identity claim.
 // Insert it after preview in this disposable test database only.
 const result=await page.evaluate(async()=>{
  const templateId='synthetic/legacy',id='A-\u{E0100}0001',L=letterBatchLedger;
  const first=await testIdClaimPreview(templateId,'A-0001');
  await new Promise((resolve,reject)=>{
   const open=indexedDB.open('letter.post1619.batch.v1',1);
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
    const db=open.result,tx=db.transaction('heads','readwrite');
    tx.oncomplete=()=>{db.close();resolve()};
    tx.onabort=()=>{db.close();reject(tx.error)};
    tx.objectStore('heads').add({templateId,id,version:1,state:'draft',manual:true,token:'old'});
   };
  });
  const saved=await testIdClaimSave();
  return [first,saved.error,(await L.latest(templateId,id)).token,!!await L.latest(templateId,'A-0001')];
 });
 assert.equal(result[0],'create');
 assert.match(result[1],/不可见/);
 assert.deepEqual(result.slice(2),['old',false]);
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const errors=[],context=await browser.newContext({offline:true});
  const pages=[await setup(context,errors),await setup(context,errors)];
  await race(pages,'synthetic/joiner','A-\u20600001');
  await race(pages,'synthetic/selector','A-\ufe0f0001');
  await legacy(pages[0]);
  assert.deepEqual(errors,[]);
  console.log('PASS two-window unnumbered ID conflicts, isolated templates, revisions, manual hold, legacy head');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
