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
  const url=pathToFileURL(process.argv[2]).href+'#editor';
  // Observe the very first daily cleanup. Keep no strong handles to the
  // request, store or transaction. This is outside all timed comparisons.
  await p.addInitScript(()=>{
   const proto=IDBObjectStore.prototype,original=proto.openKeyCursor;
   proto.openKeyCursor=function(...args){
    const req=Reflect.apply(original,this,args);
    if(this.transaction.db.name==='letter.diagnostics.daily'){
     window.__dailyRelease=[new WeakRef(req),new WeakRef(this.transaction)];
     proto.openKeyCursor=original;
    }
    return req;
   };
  });
  await p.goto(url);
  await p.waitForFunction(()=>globalThis.letterLog?.storage==='本机');
  await p.evaluate(async()=>{await songReady;await document.fonts.ready});
  assert(await p.evaluate(async()=>{const h=await letterLog.history();return h.local&&h.days.length>0}));
  const tools=await p.context().newCDPSession(p);
  try{
   await tools.send('HeapProfiler.collectGarbage');
   await tools.send('HeapProfiler.collectGarbage');
   assert.deepEqual(await p.evaluate(()=>window.__dailyRelease?.map(ref=>!!ref.deref())),[false,false],
    'Daily timer retained the completed IndexedDB cursor or transaction');
  }finally{await tools.detach()}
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
  // Genuine diagnostic panel and current-session whitelist; local AI bridge
  // is synthetic, never invokes an actual model or reads private data.
  await p.click('[data-logtab=diagnosis]');
  assert.match(await p.innerText('#logList'),/固定排查建议/);
  assert(await p.locator('#logAIEnable').isDisabled());
  await p.evaluate(secret=>{
   window.diagCalls=[];window.diagResolve=null;
   window.webkit={messageHandlers:{letterDiagnosticAI:{postMessage(message){
    window.diagCalls.push(message);if(message.op==='cancel')return Promise.resolve({ok:true});
    return new Promise(resolve=>window.diagResolve=resolve);
   }}}};
   letterLog.add('JS',{message:secret,path:'/private/'+secret,token:secret},999);
   letterLog.add(secret,{message:secret},1);
  },privacy);
  await p.click('[data-logtab=diagnosis]');
  assert.equal(await p.evaluate(()=>diagCalls.filter(x=>x.op==='review').length),0);
  await p.check('#logAIEnable');
  await p.waitForFunction(()=>diagCalls.some(x=>x.op==='review'));
  const payload=await p.evaluate(()=>diagCalls.find(x=>x.op==='review'));
  assert.deepEqual(Object.keys(payload).sort(),['events','op']);
  assert(payload.events.every(e=>Object.keys(e).sort().join(',')==='code,count,latency'));
  assert(payload.events.some(e=>e.code==='WRITE')&&payload.events.some(e=>e.code==='JS'));
  assert(!JSON.stringify(payload).includes(privacy));
  await p.click('#logAICancel');
  await p.evaluate(()=>diagResolve({ok:true,text:'取消后不得显示'}));
  await p.waitForFunction(()=>$('logList').textContent.includes('已取消'));
  assert(!(await p.innerText('#logList')).includes('取消后不得显示'));
  // Different severe code only; simulate elapsed throttle window.
  await p.evaluate(()=>{window.originalDiagnosticNow=Date.now;Date.now=()=>window.originalDiagnosticNow()+61000;letterLog.add('DIFF')});
  await p.waitForFunction(()=>diagCalls.filter(x=>x.op==='review').length===2);
  // A malicious or stale/free-text model response is never displayed.
  await p.evaluate(()=>diagResolve({ok:true,text:'清理缓存并删除文件'}));
  await p.waitForFunction(()=>$('logList').textContent.includes('本地模型未就绪'));
  assert(!(await p.innerText('#logList')).includes('清理缓存并删除文件'));
  await p.evaluate(()=>{const now=Date.now;Date.now=()=>now()+61000;letterLog.add('FILE_FAIL')});
  await p.waitForFunction(()=>diagCalls.filter(x=>x.op==='review').length===3);
  await p.evaluate(()=>{const r=diagCalls.filter(x=>x.op==='review').at(-1);diagResolve({ok:true,order:r.events.map(e=>e.code).reverse()})});
  await p.waitForFunction(()=>$('logList').textContent.includes('实验排查顺序'));
  assert.match(await p.innerText('#logList'),/并非根因或操作建议/);
  await p.uncheck('#logAIEnable');
  // Only the cooldown scenario uses an advanced clock. Never persist that
  // simulated future date on the interrupted sessions used after reload.
  await p.evaluate(()=>{
   Date.now=window.originalDiagnosticNow;
   delete window.originalDiagnosticNow;
  });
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
   store.put({...data,date:Date.now()+3600000,session:'ffffffffffffffff'});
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
  assert(await p.evaluate(()=>letterLog.archives().every(r=>r.session!=='ffffffffffffffff'&&r.date<=Date.now()+60000)));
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
  await p.click('#logClose');
  await p.fill('#body','测试稿件暂存');
  // The browser closes a dialog synchronously but dispatches its "close"
  // event later. Keep newer user focus and don't tear down a reopened panel.
  await p.click('#logButton');
  const focusAfterClose=await p.evaluate(async()=>{
   const panel=document.getElementById('logCenter'),editor=document.getElementById('body');
   const closed=()=>new Promise(ok=>panel.addEventListener('close',()=>ok(),{once:true}));
   const next=closed(),text=editor.value,start=Math.min(2,text.length),end=Math.min(4,text.length);
   document.getElementById('logClose').click();
   editor.focus();editor.setSelectionRange(start,end,'backward');
   await next;
   const retained=document.activeElement===editor&&editor.value===text&&
    editor.selectionStart===start&&editor.selectionEnd===end&&editor.selectionDirection==='backward';
   showLetterLog();
   const old=closed();panel.close();showLetterLog();
   document.getElementById('logFind').value='CP_INPUT';
   await old;
   const reopened=panel.open&&document.getElementById('logFind').value==='CP_INPUT'&&
    document.getElementById('logList').childElementCount>0;
   const last=closed();panel.close();await last;
   return {retained,reopened,restored:document.activeElement===editor,
    cleared:document.getElementById('logFind').value===''&&!panel.open};
  });
  assert.deepEqual(focusAfterClose,{retained:true,reopened:true,restored:true,cleared:true});
  assert.deepEqual(failures,[]);assert.deepEqual(external,[]);
  console.log('Offline log panel: composition, render, pagination, filters, privacy, local exports, history rotation and cleanup passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
