// A timing-independent control after the primary loop. No application code,
// stored documents, connections or reused page. Never erase real undo history.
'use strict';
const assert=require('node:assert/strict');

async function lastEdit(page,before,after) {
 const field=page.locator('#body');
 await field.focus();
 const input=await field.inputValue()===after;
 await page.keyboard.press('ControlOrMeta+z');
 const undo=await field.inputValue()===before;
 await page.keyboard.press('ControlOrMeta+Shift+z');
 const redo=await field.inputValue()===after;
 return {input,undo,redo};
}

async function reference(browser,initial,checkpoints,replace,inventory) {
 require('../hosted-only.cjs');
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(process.platform,'linux');
 const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false});
 try {
  let requests=0,errors=0;
  context.on('request',()=>requests++);
  const page=await context.newPage();
  page.on('pageerror',()=>errors++);
  await page.setContent('<!doctype html><meta charset=utf-8><textarea id=body></textarea>');
  const cdp=await context.newCDPSession(page);
  const field=page.locator('#body'),samples=[];
  await field.fill(initial);
  const sample=async cycle=>{
   await cdp.send('HeapProfiler.collectGarbage');
   await cdp.send('HeapProfiler.collectGarbage');
   const {editCounts,sizes}=await inventory(cdp,true);
   const editing=sizes.native?.groups?.editing||{bytes:0,nodes:0};
   assert.equal(Object.values(editCounts).reduce((a,b)=>a+b,0),editing.nodes);
   samples.push({cycle,editCounts,editing});
  };
  await sample(0);
  const count=checkpoints.at(-1);
  let previous=initial,current=initial;
  for(let i=1;i<=count;i++){
   previous=current;
   current=replace(current,i);
   await field.press('Control+End');
   await page.keyboard.press('Shift+ArrowLeft');
   await page.keyboard.insertText(current.at(-1));
   if(checkpoints.includes(i)){
    assert.equal(await field.inputValue()===current,true,'Different control input');
    await sample(i);
   }
  }
  const history=await lastEdit(page,previous,current);
  assert.equal(requests,0);
  assert.equal(errors,0);
  return {scope:'Unpaced plain textarea, same browser and replacement keys. Counts only, no latency or memory baseline.',
   samples,history,requests,errors};
 } finally {await context.close()}
}
module.exports={lastEdit,reference};
