'use strict';
require('../hosted-only.cjs');
if(process.platform!=='linux'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Use hosted Linux');
const {chromium}=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{performance}=require('node:perf_hooks');
const start=pathToFileURL(path.resolve('dist/LetterAssistant.html')).href;
async function fixture(browser,size,kind){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'batch-scale-'));
 const py=(task,stage)=>execFileSync('python3',['-B','tests/batch/workbook.py',task,root,String(size),stage],{stdio:'inherit'});
 const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1410,height:930}});
 try{
  const page=await context.newPage(),errs=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',err=>{console.error(err);errs.push(err.message)});
  page.on('request',r=>{if(/^https?:/i.test(r.url()))errs.push('HTTP request attempted')});
  const click=s=>page.locator(s).first().click();
  const idle=()=>page.waitForFunction(()=>document.querySelector('#batchDialog').getAttribute('aria-busy')!=='true',null,{timeout:440000});
  const note=()=>page.locator('#bxNotice').innerText();
  const download=async(locator,file)=>{
   const [d]=await Promise.all([page.waitForEvent('download',{timeout:60000}),locator.click()]);
   await d.saveAs(file);await idle();
  };
  async function choose(){
   await page.goto(start);
   await page.waitForSelector('.la-center[aria-busy="false"]');
   await click('[data-lc-action=batch]');
   await page.selectOption('#bxKind','catalog/'+kind);
   assert.equal(await page.locator('#bxDownload').isEnabled(),true);
   assert.equal(await page.locator('#bxAuto').isVisible(),true,kind+' has an optional dedicated series');
  }
  async function input(edit){
   py('make',edit);
   await page.setInputFiles('#bxBook',path.join(root,edit+'.xlsx'));await idle();
   if(!await page.isChecked('#bxAuto')){
    await click('#bxAuto');await page.fill('#bxPrefix',size===1?'QA-2026-12-':size===100?'NOTICE-':'RECT-');
    await page.fill('#bxStart','1');
    if(size!==1)await page.fill('#bxWidth','5');
    await click('#bxComplete');
   }
   assert.ok(await page.locator('#bxPlan').isEnabled(),await note());
   await click('#bxPlan');await idle();
   console.log(kind,edit,await note());
  }
  async function generate(stage,n){
   await click('#bxConfirm');await click('#bxRun');await idle();
   const status=await note();
   console.log(kind,stage,status);
   const hint=(await page.locator('#bxScroll').innerText()).slice(0,235);
   assert.ok(status.includes('本次保存 '+n+' 份，失败 0 份'),hint);
   const bundle=page.locator('#bxDeliver button').filter({hasText:'ZIP'});
   assert.ok(await bundle.count());
   const dir=path.join(root,stage);fs.mkdirSync(dir);
   for(let i=0;i<await bundle.count();i++)await download(bundle.nth(i),path.join(dir,i+'.zip'));
   py('verify',stage);
  }
  const before=performance.now();
  await choose();await download(page.locator('#bxDownload'),path.join(root,'blank.xlsx'));
  await input('initial');
  assert.match(await note(),new RegExp('新增 '+size+'　'));
  const pending=performance.now();
  await generate('initial',size);
  const saved=performance.now();
  await page.reload();await choose();
  await input('reordered');
  assert.ok((await note()).includes('无变化 '+size+'　'));
  assert.ok(await page.locator('#bxRun').isHidden());
  if(size>1){
   await input('missing');
   assert.match(await note(),/缺少 1 条旧记录/);
  }
  await input('edited');
  assert.match(await note(),/另存新版 1　/);
  await generate('edited',1);
  assert.deepEqual(errs,[]);
  console.log(JSON.stringify({kind,size,initialAndMappingMs:Math.round(pending-before),generateDownloadCheckMs:Math.round(saved-pending),
    reorderResyncCheckMs:Math.round(performance.now()-saved)}));
 }finally{await context.close();fs.rmSync(root,{recursive:true,force:true})}
}
async function transactions(browser){
 const page=await browser.newPage({offline:true});
 try{
  await page.goto(start);await page.click('[data-lc-action=batch]');
  const proof=await page.evaluate(async()=>{
   const t=letterBatchCatalog.list().find(x=>x.title==='工作联系函'),api=letterBatchFlow,l=letterBatchLedger;
   const rows=[{line:2,issues:[],cells:t.fields.map(f=>f.key==='recordId'?'00077':f.example)}];
   const headers=t.fields.map(x=>x.label),mapping=api.autoMap(t,headers),series={prefix:'QC-2026-12-',width:3,start:2};
   const make=()=>api.plan(t,{rows,headers},mapping,{series});
   const ok=(v,msg)=>{if(!v)throw Error(msg)};
   // A copied sample number is an explicit value. Exercise both modes:
   // the caller's number wins, and only an empty cell can request allocation.
   const explicit=await make();
   ok(explicit.items[0].action==='create'&&explicit.items[0].docNo==='LH-2026-12-001','typed number replaced');
   rows[0].cells[mapping.docNo]='';
   const first=await make();ok(first.items[0].action==='create',JSON.stringify(first.items[0].issues));
   ok(first.items[0].docNo==='QC-2026-12-002','initial auto number');
   const add=IDBObjectStore.prototype.add;
   let fault=false;
   try{
    IDBObjectStore.prototype.add=function(...args){
     if(this.name==='versions'){fault=true;throw new DOMException('Synthetic write failure','QuotaExceededError')}
     return add.apply(this,args);
    };
    ok((await api.run(first)).failures===1&&fault,'Missed the planned transaction failure');
   }finally{IDBObjectStore.prototype.add=add}
   const empty=await l.snapshot(t);ok(empty.previous.length===0&&!empty.claims.length,'partial transaction');
   const cancel=new AbortController();cancel.abort();
   const resumed=await make();ok(resumed.items[0].docNo==='QC-2026-12-002','lost number');
   ok((await api.run(resumed,{signal:cancel.signal})).stopped,'abort');
   const a=await make(),b=await make();
   const result=await api.run(a);ok(result.completed===1,'restore failed: '+a.items[0].failure);
   const duplicate=await api.run(b);ok(duplicate.failures===1,'stale preview accepted');
   const snapshot=await l.snapshot(t);
   ok(snapshot.claims.length===1&&snapshot.previous.length===1,'issued twice');
   const head=snapshot.previous[0],file=await l.files(head);
   await l.guard(head,'issued');
   rows[0].cells[mapping.body]='已签发后应停止更新。';
   ok((await make()).items[0].action==='blocked','issued record changed');
   const after=await l.latest(t.id,head.id);
   ok(after.version===1&&after.sha===file.sha&&after.state==='issued','revision moved');
   return {rollback:fault,reserved:snapshot.claims.length,cancelled:true,stale:true,issuedProtected:true};
  });
  console.log(proof);
 }finally{await page.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  await transactions(browser);
  for(const [size,kind] of [[1,'工作联系函'],[100,'通知'],[1001,'整改函']])await fixture(browser,size,kind);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
