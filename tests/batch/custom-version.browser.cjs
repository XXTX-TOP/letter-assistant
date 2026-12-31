'use strict';
// Hosted Ubuntu only. Run from the repository root after building the real entry.
if(process.platform!=='linux'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Use hosted Linux');
require('../hosted-only.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright-core');
const start=pathToFileURL(path.resolve('dist/LetterAssistant.html')).href;
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function scenario(page,root){
 const local=name=>path.join(root,name);
 const py=(task,n)=>JSON.parse(execFileSync('python3',['-I','-B','-S',path.join(__dirname,'custom-version.py'),
  task,root,String(n)],{encoding:'utf8'}));
 const a=py('make',1),b=py('make',2);
 assert.equal(a.tag,b.tag);
 assert.notEqual(a.version,b.version);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('unexpected network request')});
 page.setDefaultTimeout(15000);
 const el=s=>page.locator(s),note=()=>el('#bxNotice').innerText();
 const idle=()=>page.waitForSelector('#batchDialog[aria-busy="false"]');
 const click=async s=>{await el(s).click();await idle()};
 async function download(button,name){
  const [file]=await Promise.all([page.waitForEvent('download'),button.click()]);
  await file.saveAs(local(name));await idle();
  return sha(local(name));
 }
 async function open(){
  if(page.url()===start)await page.reload();else await page.goto(start);
  await page.waitForSelector('.la-center[aria-busy="false"]');
  await el('[data-lc-action=batch]').first().click();
  await page.selectOption('#bxKind','custom');
  await page.fill('#bxTag',a.tag);
 }
 async function load(n){
  await page.setInputFiles('#bxDoc',local('template'+n+'.docx'));
  await click('#bxReadDoc');
  assert.ok(await el('#bxDownload').isEnabled(),await note());
  assert.equal(await el('#bxTag').inputValue(),a.tag);
  assert.equal(await el('#bxRevised').isChecked(),false);
  assert.equal(await el('#bxAuto').isChecked(),false);
 }
 async function input(n,fixture){
  await download(el('#bxDownload'),'blank'+n+'.xlsx');
  py('fill',n);
  await page.setInputFiles('#bxBook',local('data'+n+'.xlsx'));await idle();
  const mapping=await el('#bxScroll tbody select').evaluateAll(nodes=>nodes.map(node=>[
   node.closest('tr').cells[0].textContent.replace(/\s+\*$/,''),Number(node.value)]));
  assert.equal(mapping.length,5,await note());
  assert.deepEqual(Object.fromEntries(mapping),Object.fromEntries(fixture.columns.map((key,i)=>[key,i])));
  assert.equal(await el('#bxIgnoreBox').isVisible(),false);
 }
 async function row(state){
  const rows=el('#bxScroll tbody tr');
  assert.equal(await rows.count(),1,await note());
  assert.equal(await rows.getAttribute('data-state'),state,await rows.innerText());
  assert.equal(await rows.locator('td').nth(1).textContent(),'00091');
  assert.equal(await rows.locator('td').nth(3).textContent(),a.values.文号);
 }
 async function details(label){
  await click('#bxScroll tbody button');
  const table=el('#bxDetails table[aria-label="'+label+'"]');
  assert.ok(await table.isVisible(),await note());
  return table.locator('tbody tr').evaluateAll(rows=>rows.map(r=>Array.from(r.cells,c=>c.textContent)));
 }
 async function history(){
  await click('#bxHistory');await row('keep');
  const pairs=await details('本机草稿内容');
  assert.equal(pairs.length,5);
  return Object.fromEntries(pairs);
 }
 async function generate(n){
  assert.equal(await el('#bxConfirm').isChecked(),false);
  assert.ok(await el('#bxRun').isDisabled());
  await el('#bxConfirm').check();
  await click('#bxRun');
  assert.match(await note(),/本次保存 1 份，失败 0 份/);
  const button=el('#bxDeliver button').filter({hasText:'ZIP'});
  assert.equal(await button.count(),1);
  await download(button,'out'+n+'.zip');
  return py('check',n);
 }
 await open();await load(1);await input(1,a);
 await click('#bxPlan');await row('create');
 const first=await generate(1);
 await open();await load(2);await input(2,b);
 await click('#bxPlan');await row('blocked');
 assert.match(await el('#bxScroll').innerText(),/模板内容已变化/);
 assert.ok(await el('#bxRun').isHidden()&&await el('#bxRun').isDisabled());
 assert.ok(await el('#bxConfirm').isHidden());
 // The old values must still be labelled correctly while the *new* template
 // is selected. Reading only with the original template would miss this bug.
 const old=await history();
 assert.equal(await download(el('#bxDetails').getByRole('button',{name:'取回 v1 Word',exact:true}),
  'before.docx'),first.wordSha256);
 await click('#bxBack');
 await el('#bxRevised').check();
 await click('#bxPlan');await row('update');
 const delta=await details('字段变化');
 const byLabel=rows=>rows.slice().sort(([x],[y])=>x.localeCompare(y));
 assert.deepEqual({old,changes:byLabel(delta)},{
  old:a.values,changes:byLabel([['模板版本',a.version,b.version],['发方',a.values.发方,b.values.发方]])
 });
 const second=await generate(2);
 assert.notEqual(second.wordSha256,first.wordSha256);
 assert.notEqual(second.draftSha256,first.draftSha256);

 await open();await load(2);
 assert.deepEqual(await history(),b.values);
 const panel=el('#bxDetails'),button=name=>panel.getByRole('button',{name,exact:true});
 assert.equal(await download(button('取回 v2 文件包'),'recover2.zip'),sha(local('out2.zip')));
 assert.equal(await download(button('取回 v2 Word'),'current.docx'),second.wordSha256);
 assert.equal(await download(button('下载草稿'),'current.json'),second.draftSha256);
 const prior=panel.locator('select[aria-label="历史版本"]');
 assert.deepEqual(await prior.locator('option').allTextContents(),['v1']);
 await prior.selectOption('1');
 assert.equal(await download(button('取回历史版本'),'prior.docx'),first.wordSha256);
 assert.equal(await download(button('取回所选版本文件包'),'recover1.zip'),sha(local('out1.zip')));
 // Check the draft separately against the immutable entry in IndexedDB.
 const priorDraft=await page.evaluate(async tag=>{
  const head=await letterBatchLedger.latest('word/'+tag,'00091');
  const entry=await letterBatchLedger.revision(head,1);
  return letterBatchRender.fingerprint(entry.draft);
 },a.tag);
 assert.equal(priorDraft,first.draftSha256);
 // Simulate corruption in this disposable browser's own synthetic v2 draft.
 // The UI must report it, keep v1 available and never roll back the head.
 await page.evaluate(async ({tag,digest})=>{
  const head=await letterBatchLedger.latest('word/'+tag,'00091');
  if(head?.version!==2||head.sha!==digest)throw Error('Wrong synthetic head');
  await new Promise((resolve,reject)=>{
   const request=indexedDB.open('letter.post1619.batch.v1');
   request.onerror=()=>reject(request.error);
   request.onsuccess=()=>{
    const db=request.result,tx=db.transaction('versions','readwrite'),store=tx.objectStore('versions');
    tx.oncomplete=()=>{db.close();resolve()};
    tx.onabort=()=>{db.close();reject(tx.error||Error('Unexpected version'))};
    const entry=store.get([head.templateId,head.id,head.version]);
    entry.onsuccess=()=>{
     if(entry.result?.sha!==digest)return tx.abort();
     store.put({...entry.result,draft:new Blob(['damaged fixture'])});
    };
   };
  });
 },{tag:a.tag,digest:second.wordSha256});
 await open();await load(2);
 await click('#bxHistory');await row('keep');await click('#bxScroll tbody button');
 assert.match(await note(),/本机文件与记录不一致/);
 for(const label of ['取回 v2 文件包','取回 v2 Word','下载草稿'])assert.equal(await button(label).count(),0);
 assert.deepEqual(await prior.locator('option').allTextContents(),['v1']);
 await prior.selectOption('1');
 assert.equal(await download(button('取回所选版本文件包'),'intact.zip'),sha(local('out1.zip')));
 assert.equal(await download(button('取回历史版本'),'intact.docx'),first.wordSha256);
 assert.deepEqual(await page.evaluate(async tag=>{
  const head=await letterBatchLedger.latest('word/'+tag,'00091');
  return [head.version,head.sha];
 },a.tag),[2,second.wordSha256]);
 console.log('PASS damaged v2 in IndexedDB: old ZIP and Word exact, current v2 still protected');
 for(const [n,fixture] of [[1,a],[2,b]])assert.equal(sha(local('template'+n+'.docx')),fixture.version);
 assert.deepEqual(errors,[]);
 console.log('PASS custom Word: text 00091, reordered fields and columns, consent gate, exact diff, retained number, v1/v2 pairs and originals');
}

(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'la-custom-version-'));
 try{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
   const context=await browser.newContext({offline:true,locale:'zh-CN',acceptDownloads:true,viewport:{width:1440,height:960}});
   try{await scenario(await context.newPage(),root)}finally{await context.close()}
  }finally{await browser.close()}
 }finally{fs.rmSync(root,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
