// Additional attribution only. No duration claim, original 100-cycle check
// and 30-minute endurance workflow are unchanged.
'use strict';
require('../hosted-only.cjs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const {openFixture,elapsed,checkDraft,sample,inventory}=require('../document-center/performance.cjs');
const {reference,lastEdit}=require('../document-center/edit-history-control.cjs');
const steps=[20,60,120];
const replace=(value,i)=>value.slice(0,-1)+(i%2?'甲':'乙');

async function measure(label){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const url=pathToFileURL(resolve(label,'dist/LetterAssistant.html')).href;
  const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false,
   locale:'zh-CN',viewport:{width:1440,height:960}});
  const events={network:0,webSockets:0,workers:0,dialogs:0,downloads:0,errors:0,popups:0};
  context.on('request',r=>{if(!/^(file|data|blob|about):/i.test(r.url()))events.network++});
  const page=await context.newPage();
  for(const [k,e] of Object.entries({webSockets:'websocket',workers:'worker',downloads:'download',errors:'pageerror',popups:'popup'}))
   page.on(e,()=>events[k]++);
  page.on('dialog',async d=>{events.dialogs++;await d.dismiss()});
  const cdp=await context.newCDPSession(page);
  const {draft,panel}=await openFixture(page,url,events,20);
  const initial=draft.body;
  let documentId;
  for(let i=1;i<=steps.at(-1);i++){
   draft.body=replace(draft.body,i);
   assert.equal(draft.body.length,initial.length);
   await page.locator('#body').press('Control+End');
   await page.keyboard.press('Shift+ArrowLeft');
   await page.evaluate(line=>window.__letterCycleProbe.arm(line),draft.body.split('\n').at(-1));
   await page.keyboard.insertText(draft.body.at(-1));
   await elapsed(page,'edit');
   await page.locator('#laGoHome').click();
   await elapsed(page,'home');
   const id=await checkDraft(page,draft,true);
   documentId??=id;
   assert.equal(documentId,id);
   await panel.locator('[data-lc-action="resume"]').click();
   await elapsed(page,'resume');
   await checkDraft(page,draft,false);
   if(i%20===0){
    const s=await sample(page,cdp,i);
    const extra=steps.includes(i)?await inventory(cdp,true):{};
    console.log('FIXED '+JSON.stringify({label,cycle:i,heap:s.usedBytes,backing:s.backingStorageSize,
     docs:s.documents,nodes:s.nodes,listeners:s.jsEventListeners,panels:s.panelAges,
     edits:extra.editCounts,types:extra.sizes,retention:extra.retention}));
   }
  }
  assert.equal(page.url(),url);
  const history=await lastEdit(page,replace(initial,steps.at(-1)-1),draft.body);
  await context.close();
  for(const [k,v] of Object.entries(events))if(k!=='workers')assert.equal(v,0,k);
  const plain=await reference(browser,initial,steps,replace,inventory);
  console.log('PLAIN '+JSON.stringify({label,history,events,plain}));
  assert.deepEqual(history,{input:true,undo:true,redo:true});
  assert.deepEqual(plain.history,history);
 }finally{await browser.close()}
}
(async()=>{await measure('baseline');await measure('joint')})().catch(e=>{console.error(e);process.exitCode=1});
