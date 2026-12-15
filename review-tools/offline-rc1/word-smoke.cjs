'use strict';
const { chromium }=require('playwright-core'), fs=require('node:fs'), path=require('node:path');
const assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{pathToFileURL}=require('node:url');
const sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const evidence='proof-files', exe=fs.realpathSync(process.env.LA_HEADLESS_SHELL);
assert.match(path.basename(exe),/^(chrome-headless-shell|headless_shell)$/);
const file='dist/LetterAssistant-1.6.12-rc.1-Offline.html',url=pathToFileURL(path.resolve(file)).href;
const draft='input/four.json';
assert.equal(sha(file),'48e0f3e0005b4b5201b54c7ffe2ff79657b9fc5c421b6c6f33a1d01c99bc20d2');
assert.equal(sha(draft),'8f3028c7b7573ea4b07431dca46b0233822ba309e15dc0d6c472288540cf8d09');
const proof={htmlSHA256:sha(file),fixture:sha(draft),errors:[],external:[],dialog:[],download:[]};
async function main(){
 fs.mkdirSync(evidence,{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:exe,args:['--disable-background-networking','--disable-component-update','--no-first-run']});
 try{
  proof.engine=browser.version();
  const context=await browser.newContext({offline:true,acceptDownloads:true,permissions:[],locale:'zh-CN',viewport:{width:1440,height:960},serviceWorkers:'block'});
  await context.route('**/*',r=>{
   const x=r.request().url();
   if(x===url||x.startsWith('blob:')||x.startsWith('data:'))return r.continue();
   proof.external.push(r.request().resourceType());return r.abort();
  });
  const page=await context.newPage();
  const old={'letter.notice.fonts':'synthetic_old_A','letter.notice.version':'synthetic_old_B','letter.word.subset.1':'yes','bfwy.letter.draft.1':JSON.stringify({subject:'OLD DEMO ONLY',version:1}),'bfwy.draft.recent.1':'[]','bfwy.document.numbers.1':'[]'};
  await page.addInitScript(values=>{
   for(const [k,v] of Object.entries(values)) localStorage.setItem(k,v);
   window.__probeKeys=[];
   for(const op of ['getItem','removeItem','setItem','clear']){
    const real=Storage.prototype[op];
    Storage.prototype[op]=function(k,...args){if(this===localStorage)window.__probeKeys.push([op,k]);return real.apply(this,[k,...args])};
   }
  },old);
  page.setDefaultTimeout(8000);
  page.on('dialog',async d=>{
   proof.dialog.push(d.message().slice(0,110));
   if(d.type()==='confirm'&&/使用内置备用|继续导出吗|发文前请核对|当前草稿/.test(d.message()))await d.accept();
   else await d.dismiss();
  });
  page.on('pageerror',e=>proof.errors.push(e.message.slice(0,125)));
  page.on('worker',()=>proof.workers=(proof.workers||0)+1);
  await page.goto(url);await page.evaluate(()=>document.fonts.ready.then(()=>true));
  proof.fresh=await page.evaluate(()=>({title:document.title,issuer:document.getElementById('org').value,recipient:document.getElementById('to').value,stem:document.getElementById('stem').value,subject:document.getElementById('subject').value}));
  assert.match(proof.fresh.title,/1\.6\.12-rc\.1/);
  assert.deepEqual([proof.fresh.issuer,proof.fresh.recipient,proof.fresh.stem,proof.fresh.subject],['','','LH','']);
  await page.locator('#wordSize').click();
  assert.equal(await page.locator('input[name=wordMode]:checked').inputValue(),'full');
  await page.locator('#sizeSave').click();
  const [p]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#open').click()]);
  await p.setFiles(draft);
  await page.waitForFunction(()=>document.querySelectorAll('#sheets .picblock img').length===4);
  const download=async (button,dest)=>{
   const [d]=await Promise.all([page.waitForEvent('download'),page.locator(button).click()]);
   await d.saveAs(evidence+'/'+dest);
   proof.download.push([dest,sha(evidence+'/'+dest)]);
  };
  proof.preview=await page.evaluate(()=>({sheets:document.querySelectorAll('#sheets .paper').length,pictures:document.querySelectorAll('#sheets .picblock img').length}));
  await download('#export','from-ui.docx');
  await download('#save','from-ui.json');
  proof.storage=await page.evaluate(async()=>({keys:Object.keys(localStorage).sort(),dbNames:(await indexedDB.databases()).map(d=>d.name).sort()}));
  const trace=await page.evaluate(()=>window.__probeKeys);
  proof.oldReadsOrWrites=trace.filter(([,k])=>!/^la1612rc1\./i.test(k));
  assert.deepEqual(proof.oldReadsOrWrites,[]);
  proof.oldValuesUnchanged=await page.evaluate(o=>Object.entries(o).every(([k,v])=>localStorage.getItem(k)===v),old);
  assert.equal(proof.oldValuesUnchanged,true);
  assert.ok([...proof.storage.keys.filter(k=>!Object.hasOwn(old,k)),...proof.storage.dbNames].every(s=>/^la1612rc1\./i.test(s)));
  for(const s of ['notice.fonts','notice.version','word.subset.1'])assert.ok(proof.storage.keys.includes('la1612rc1.'+s));
  assert.deepEqual(proof.errors,[]);assert.deepEqual(proof.external,[]);
  proof.ok=true;
 }finally{fs.writeFileSync(evidence+'/ui-proof.json',JSON.stringify(proof,null,2)+'\n');await browser.close()}
}
main().catch(e=>{console.error(e.message.slice(0,175));process.exitCode=1});
