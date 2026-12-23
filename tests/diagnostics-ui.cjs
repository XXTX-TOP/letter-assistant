require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs/promises');
const {pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'chrome',headless:true});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1240,height:780}});
  const failures=[],external=[];
  p.on('pageerror',e=>failures.push(e.name));
  p.on('request',q=>{if(/^https?:/.test(q.url()))external.push('network')});
  p.on('dialog',d=>d.accept());
  const url=pathToFileURL(process.argv[2]).href;
  await p.goto(url);
  await p.waitForFunction(()=>globalThis.letterLog?.storage==='本机');
  await p.evaluate(async()=>{await songReady;await document.fonts.ready});
  await p.click('#logButton');
  await p.selectOption('#logMode','3');await p.click('#logClose');
  const privacy='FAKE_CUSTOMER_TOKEN_XY';
  // Batched reads must count as actual measurements exactly once.
  // Run the same render again to distinguish new geometry from cache hits.
  const cache=await p.evaluate(secret=>{
   function record(){
    previewSync.request(render,'');previewSync.flush();
    const {hit,miss}=letterLog.events().findLast(e=>['RENDER','DELAY'].includes(e.code)).values;
    return [hit,miss,heights.size];
   }
   return [0,6,35].map(n=>{
    restore({subject:secret,body:Array.from({length:n},(_,i)=>'合成复核'+(i%5)).join('\n')});
    resetMetrics();
    return [record(),record()];
   });
  },privacy);
  for(const [[hits,misses,unique],[warmHits,warmMisses,warmSize]] of cache){
   assert(misses===unique&&misses>0,'newly measured blocks counted as hits');
   assert.equal(warmSize,unique);
   assert.equal(warmMisses,0);
   assert.equal(warmHits,hits+misses);
  }
  assert(cache[2][0][0]>0,'repeat paragraphs must hit within one batch');
  const result=await p.evaluate(async secret=>{
   const el=$('body');
   restore({subject:secret,body:Array.from({length:86},(_,i)=>'复核 '+i+secret).join('\n')});
   const old=el.value;
   el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
   el.value=old+'拼';el.dispatchEvent(new CompositionEvent('compositionend',{data:'拼',bubbles:true}));
   await new Promise(resolve=>setTimeout(resolve,10));previewSync.flush();
   const matches=Array.from($('sheets').querySelectorAll('[data-offset]')).at(-1).textContent.endsWith('拼');
   const edited=el.value;
   const event=letterLog.events().findLast(e=>['RENDER','DELAY'].includes(e.code));
   letterLog.add('WRITE',{message:secret,path:'/private/'+secret});
   const report=letterLog.report();
   return {matches,edited:edited.length,ok:!!event&&event.values.rendered===revision&&event.values.ime!=null,
    codes:report.events.map(e=>e.code),safe:!JSON.stringify(report).includes(secret)};
  },privacy);
  assert(result.matches&&result.ok&&result.safe,JSON.stringify(result));
  for(const key of ['REQUEST','IME','EDIT','WAIT','WRITE'])assert(result.codes.includes(key),key);
  assert(result.codes.some(k=>['PAGE','SPLIT','SIGN'].includes(k)));
  await p.click('#logButton');
  await p.click('#logDiff');assert.match(await p.innerText('#logFeedback'),/一致/);
  await p.click('#logMark');await p.click('[data-logtab=events]');
  await p.selectOption('#logLevel','ERROR');await p.fill('#logFind','WRITE');
  assert.match(await p.innerText('#logList'),/草稿保存失败/);
  await p.click('[data-logtab=profile]');assert.match(await p.innerText('#logList'),/P95/);
  await p.click('[data-logtab=issues]');
  for(const id of ['logExport','logSummary']){
   const [file]=await Promise.all([p.waitForEvent('download'),p.click('#'+id)]);
   const text=await fs.readFile(await file.path(),'utf8');
   assert(!text.includes(privacy));assert.match(text,/WRITE/);
   if(id==='logExport')assert.equal(JSON.parse(text).schema,1);
  }
  await p.keyboard.press('Escape');
  assert.equal((await p.inputValue('#body')).length,result.edited);
  // Emulate an interrupted edit after the asynchronous batch commit. Validate
  // reopening, rotation and deletion without relying on an unload transaction.
  await p.evaluate(async()=>{
   const log=letterLog;log.flush();
   const db=await new Promise((ok,bad)=>{const r=indexedDB.open('letter.diagnostics');r.onsuccess=()=>ok(r.result);r.onerror=bad});
   const tx=db.transaction('sessions','readwrite'),store=tx.objectStore('sessions'),data=log.report();
   for(let i=1;i<=11;i++)store.put({...data,date:Date.now()-1000*i,session:i.toString(16).padStart(16,'0')});
   await new Promise((ok,bad)=>{tx.oncomplete=ok;tx.onabort=bad});db.close();
  });
  await p.addInitScript(()=>{
   window.historyReads=0;
   const open=IDBIndex.prototype.openCursor;
   IDBIndex.prototype.openCursor=function(...args){
    if(this.objectStore.transaction.db.name==='letter.diagnostics')window.historyReads++;
    return open.apply(this,args);
   };
  });
  await p.reload();
  await p.waitForFunction(()=>letterLog.storage==='本机');
  assert.equal(await p.evaluate(()=>window.historyReads),0,'eager event history load');
  await p.waitForFunction(()=>letterLog.archives().length===7);
  assert.equal(await p.evaluate(()=>window.historyReads),1,'redundant event history loads');
  await p.click('#logButton');await p.selectOption('#logSession','1');await p.click('[data-logtab=issues]');
  assert.match(await p.innerText('#logList'),/WRITE/);
  await p.click('#logClose');
  await p.waitForFunction(()=>$('logSession').options.length===1);
  await p.click('#logButton');
  await p.waitForFunction(()=>$('logSession').options.length===8);
  assert.equal(await p.evaluate(()=>window.historyReads),2,'stale history retained on close');
  await p.click('#logClear');await p.waitForFunction(()=>$('logFeedback').textContent.includes('已清空'));
  assert(await p.evaluate(()=>!letterLog.archives().length&&!letterLog.incident().length));
  assert.deepEqual(failures,[]);assert.deepEqual(external,[]);
  console.log('Offline log panel: composition, render, pagination, filters, privacy, local exports, history rotation and cleanup passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
