'use strict';
// Small synthetic UI proof, not native SQLite or the user's archive.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url'),fs=require('node:fs/promises');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROME_BINARY?{executablePath:process.env.CHROME_BINARY}:{channel:'chrome'}),headless:true});
 try {
  const context=await browser.newContext({offline:true,viewport:{width:1440,height:900}});
  await context.addInitScript(()=>{
   let rows=[],generation='';
   window.semanticFixtureCalls=0;
   window.sqliteFixtureCalls=[];window.sqliteFixtureDelay=0;
   const columns=['date','issuer','number','project','recipient','title'];
   window.webkit={messageHandlers:{
    letterSemantic:{postMessage:async()=>{window.semanticFixtureCalls++;return null}},
    filingSQLiteMetadata:{postMessage:async req=>{
    window.sqliteFixtureCalls.push(req.op);
    if(req.op==='replace'){
     for(const r of req.rows)if(JSON.stringify(Object.keys(r).sort())!==JSON.stringify(['date','id','issuer','number','project','recipient','title']))throw Error('metadata only');
     rows=req.rows;generation=req.generation;return{version:1,generation};
    }
    if(req.op==='clear'){rows=[];generation='';return{version:1}}
    const g=generation,q=req.query,mode=req.mode,ids=rows.filter(r=>mode==='number'?!!q&&r.number===q:!q||columns.some(k=>r[k].includes(q))).map(r=>r.id);
    if(window.sqliteFixtureDelay)await new Promise(res=>setTimeout(res,window.sqliteFixtureDelay));
    if(req.generation!==g)throw Error('stale');
    return {version:1,generation:g,ids};
   }}}};
  });
  const p=await context.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
  p.on('dialog',d=>d.accept());
  const url=pathToFileURL(path.resolve(process.argv[2]||'dist/macos/LetterAssistant.html')).href+'#editor';
  await p.goto(url);await p.waitForSelector('.paper');
  assert.equal(await p.evaluate(()=>!!filing.database),false);
  const ids=await p.evaluate(async()=>{
   const specs=[
    {title:'虚构公变协调函',number:'026',kind:'工作联系函',project:'虚构甲'},
    {title:'虚构公变协调函修订',number:'026',kind:'工作联系函',project:'虚构甲'},
    {title:'虚构工程排班日计划',number:'',kind:'工作计划',project:'虚构甲'},
    {title:'虚构相似编号',number:'0260',kind:'工作联系函',project:'虚构甲'},
    {title:'虚构公变协调函',number:'026',kind:'工作联系函',project:'虚构乙'}];
   for(const item of specs)await filing.manual({...item,recipient:'示例接收'});
   const rows=await filing.summary();const first=rows.find(r=>r.title==='虚构公变协调函'&&r.project==='虚构甲');
   const revision=rows.find(r=>r.title.endsWith('修订'));await filing.transaction(['rows'],s=>s('rows').put({...revision,family:first.family,version:2}),'readwrite');
   return {a:first.id,revision:revision.id,plan:rows.find(r=>r.kind==='工作计划').id,b:rows.find(r=>r.project==='虚构乙').id}
  });
  const original=await p.evaluate(()=>filing.summary());
  await p.click('#filingButton');await p.waitForSelector('#archiveSearch');
  await p.fill('#archiveSearch','公变');await p.waitForFunction(()=>document.querySelectorAll('.archiveRow').length===3);
  assert.equal(await p.evaluate(()=>window.sqliteFixtureCalls.length),0,'ordinary search never invokes bridge');
  await p.fill('#archiveProject','虚构甲');await p.fill('#archiveSearch','026');await p.click('#archiveExactNumber');
  await p.waitForFunction(()=>document.querySelector('.archiveNote').textContent.includes('完整文号精确匹配'));
  let got=await p.locator('.archiveRow').evaluateAll(xs=>xs.map(x=>x.dataset.id));
  assert.deepEqual(new Set(got),new Set([ids.a,ids.revision]));
  const currentIds=()=>p.locator('.archiveRow').evaluateAll(xs=>xs.map(x=>x.dataset.id));
  // Read-only local statistics must neither broaden the exact selection nor call either native bridge.
  const stats=await p.evaluate(async()=>{
   const before=window.sqliteFixtureCalls.length;
   const result=await localFunctionDispatch.execute({action:'archive_stat',metric:'sent'});
   return {message:result.message,queries:window.sqliteFixtureCalls.length-before,semantic:window.semanticFixtureCalls};
  });
  assert.match(stats.message,/有效发出：0 份/);
  assert.equal(stats.queries,0);assert.equal(stats.semantic,0);
  assert.deepEqual(new Set(await currentIds()),new Set([ids.a,ids.revision]));
  await p.click('#archiveReload');
  await p.waitForFunction(()=>!document.querySelector('#archiveExport').disabled);
  assert.deepEqual(new Set(await currentIds()),new Set([ids.a,ids.revision]),'refresh cannot include 0260');
  await p.fill('#archiveProject','');
  assert.deepEqual(new Set(await currentIds()),new Set([ids.a,ids.revision,ids.b]),'changing project preserves exact number');
  await p.click('#archiveBackup');
  assert.equal(await p.inputValue('#packScope'),'filtered','explicit search is scoped even without a project');
  assert.match(await p.locator('#packScope option:checked').textContent(),/3 份/);
  await p.click('#packBack');
  await p.fill('#archiveProject','虚构甲');
  await p.fill('#archiveSearch','排班');await p.click('#archiveMetaSearch');
  await p.waitForFunction(()=>document.querySelector('.archiveNote').textContent.includes('仅标题、编号、项目、收发单位、日期字面匹配')&&document.querySelector('.archiveNote').textContent.includes('SQLite 内存索引'));
  got=await p.locator('.archiveRow').evaluateAll(xs=>xs.map(x=>x.dataset.id));assert.deepEqual(got,[ids.plan]);
  assert.deepEqual(await p.evaluate(()=>window.sqliteFixtureCalls),['replace','search','search']);
  assert.deepEqual(await p.evaluate(()=>filing.summary()),original);
  await p.evaluate(()=>window.sqliteFixtureDelay=250);
  await p.fill('#archiveSearch','公变');await p.click('#archiveMetaSearch');
  await p.fill('#archiveSearch','排班'); // cancel stale advanced query with ordinary search
  await p.waitForTimeout(350);assert(!((await p.locator('.archiveNote').innerText()).includes('SQLite 内存索引')));
  assert.deepEqual(await p.evaluate(()=>filing.summary()),original);
  // The only source mutation is an explicit synthetic IDB fixture update.
  await p.evaluate(async id=>filing.transaction(['rows'],(s,next)=>next(s('rows').get(id),r=>s('rows').put({...r,title:'虚构雨水排班日计划'})),'readwrite'),ids.plan);
  await p.waitForFunction(()=>window.sqliteFixtureCalls.at(-1)==='clear');
  await p.fill('#archiveSearch','雨水');await p.click('#archiveMetaSearch');
  await p.waitForFunction(()=>document.querySelector('.archiveNote').textContent.includes('仅标题、编号、项目、收发单位、日期字面匹配'));
  assert.deepEqual(await p.locator('.archiveRow').evaluateAll(xs=>xs.map(x=>x.dataset.id)),[ids.plan]);
  assert.equal(await p.evaluate(()=>window.sqliteFixtureCalls.filter(x=>x==='replace').length),2);
  const after=await p.evaluate(()=>filing.summary());
  assert.deepEqual(after,original.map(r=>r.id===ids.plan?{...r,title:'虚构雨水排班日计划'}:r));
  await p.fill('#archiveSearch','026');await p.click('#archiveExactNumber');
  await p.waitForFunction(()=>document.querySelector('.archiveNote').textContent.includes('完整文号精确匹配'));
  await p.click('#archiveAction');await p.fill('#archive-actor','虚构填写中');
  // A committed transaction signals both begin and settled during editing.
  const renumber=id=>p.evaluate(async id=>filing.transaction(['rows'],(s,next)=>
   next(s('rows').get(id),r=>s('rows').put({...r,number:'0260'})),'readwrite'),id);
  await renumber(ids.revision);
  assert.equal(await p.inputValue('#archive-actor'),'虚构填写中');
  assert(await p.isDisabled('#archiveExport'));assert(await p.isDisabled('#archiveBackup'));
  await p.locator('#archiveForm').getByRole('button',{name:'返回',exact:true}).click();
  await p.waitForFunction(()=>!document.querySelector('#archiveExport').disabled);
  assert.deepEqual(await currentIds(),[ids.a],'return reloads authoritative rows and keeps the exact query');
  const pendingDownload=p.waitForEvent('download');await p.click('#archiveExport');
  const csv=await fs.readFile(await (await pendingDownload).path(),'utf8');
  assert.equal(csv.trim().split(/\r?\n/).length,2);assert.doesNotMatch(csv,/虚构相似编号|修订/);
  await p.click('#archiveBackup');
  assert.match(await p.locator('#packScope option:checked').textContent(),/1 份/);
  await renumber(ids.a);
  await p.click('#packSave');
  await p.waitForFunction(()=>document.querySelector('#packInfo').textContent.includes('台账已变动'));
  await p.click('#packBack');
  await p.waitForFunction(()=>!document.querySelector('#archiveExport').disabled);
  assert.deepEqual(await currentIds(),[]);
  const final=after.map(r=>[ids.a,ids.revision].includes(r.id)?{...r,number:'0260'}:r);
  await p.click('#archiveClose');await p.waitForFunction(()=>window.sqliteFixtureCalls.at(-1)==='clear');
  assert.deepEqual(await p.evaluate(()=>filing.summary()),final);assert.deepEqual(errors,[]);
  // Project aliases are not aliases for two different document numbers.
  const aNumber='紫樾府〔2026〕017号',bNumber='紫境雅苑〔2026〕017号';
  const aliased=await p.evaluate(async([a,b])=>{
   const add=number=>filing.manual({title:'虚构编号核查',project:'虚构甲',kind:'工作联系函',number});
   return [(await add(a)).id,(await add(b)).id];
  },[aNumber,bNumber]);
  await p.click('#filingButton');await p.waitForSelector('#archiveSearch');
  await p.fill('#archiveProject','虚构甲');await p.fill('#archiveSearch',aNumber);
  await p.click('#archiveExactNumber');
  await p.waitForFunction(()=>document.querySelector('.archiveNote').textContent.includes('完整文号精确匹配'));
  assert.deepEqual(await currentIds(),[aliased[0]]);
  await p.click('#archiveReload');
  await p.waitForFunction(()=>!document.querySelector('#archiveExport').disabled);
  assert.deepEqual(await currentIds(),[aliased[0]],'exact mode survives the fallback refresh');
  await p.click('#archiveBackup');
  // Simulate an older window: valid correction committed without any change event.
  const staleDownloads=[];p.on('download',d=>staleDownloads.push(d.suggestedFilename()));
  await p.evaluate(async id=>{
   const old=await filing.read('rows',id),at=Date.now();
   const event=dispatchRules.event(old,{action:'correct',actor:'虚构经办',project:'虚构乙',note:'虚构更正',when:dispatchRules.local()});
   const row=dispatchRules.reduce(old,event),db=await filing.database;
   await new Promise((ok,fail)=>{
    const tx=db.transaction(['rows','log'],'readwrite');
    tx.oncomplete=ok;tx.onabort=()=>fail(tx.error);
    tx.objectStore('rows').put(row);
    tx.objectStore('log').add({item:id,step:row.events,at,event});
   });
  },aliased[0]);
  await p.click('#packSave');
  await p.waitForFunction(()=>document.querySelector('#packInfo').textContent.includes('台账已变动'));
  await p.click('#packBack');await p.click('#archiveExport');
  await p.waitForFunction(()=>document.querySelector('.archiveNote').textContent.includes('台账已变动'));
  assert.deepEqual(staleDownloads,[]);
  await p.click('#archiveReload');await p.waitForFunction(()=>!document.querySelector('#archiveExport').disabled);
  assert.deepEqual(await currentIds(),[]);await p.click('#archiveClose');
  assert.deepEqual(errors,[]);
  // Portable/older app with no native bridge must retain the ordinary search.
  const plain=await browser.newContext({offline:true,viewport:{width:1440,height:900}});
  const q=await plain.newPage();await q.goto(url);await q.waitForSelector('.paper');
  await q.evaluate(()=>filing.manual({kind:'工作计划',title:'虚构普通排班',project:'虚构甲'}));
  await q.click('#filingButton');await q.waitForSelector('#archiveSearch');assert.equal(await q.isVisible('#archiveAdvanced'),false);
  await q.fill('#archiveSearch','排班');await q.waitForFunction(()=>document.querySelectorAll('.archiveRow').length===1);
  await plain.close();
  console.log('PASS actual browser synthetic archive UI: explicit opt-in, project-scoped exact number, normal search untouched, one replace/two queries, stale/cancel, clear, no primary mutation/network');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
