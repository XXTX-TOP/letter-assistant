'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');

(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:900}});
  const downloaded=[],errors=[];
  page.setDefaultTimeout(20000);
  page.on('dialog',d=>d.accept());
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network request')});
  page.on('download',d=>downloaded.push(d.suggestedFilename()));
  // Hold only the real worker's final DOCX, never resource messages. This
  // makes the ordering independent of the speed of the machine running CI.
  await page.addInitScript(()=>{
   const NativeWorker=window.Worker;
   window.__done=[];
   window.Worker=class extends NativeWorker{
    constructor(url,options){
     super(url,options);
     if(options?.name==='Office DOCX')this.addEventListener('message',ev=>{
      if(!ev.data?.file)return;
      ev.stopImmediatePropagation();
      window.__done.push(()=>this.onmessage({target:this,data:ev.data}));
     });
    }
   };
  });
  await page.goto(pathToFileURL(process.argv[2]).href+'#editor');
  await page.waitForSelector('.paper');
  await page.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   restore({subject:'关于甲区合成复核的函',to:'示例部门',seq:'5',body:'请核对甲区资料。',embed:false});
   if(revision!==0)throw Error('the restored fixture must start at revision zero');
  });
  const begin=async()=>{
   await page.click('#export');
   await page.waitForFunction(()=>window.__done.length===1);
  };
  const deliver=()=>page.evaluate(()=>window.__done.shift()());
  const settled=()=>page.waitForFunction(()=>!$('export').disabled);
  const rows=()=>page.evaluate(async()=>{await filing.flush();return filing.summary()});
  await begin();
  await page.click('#fresh');
  assert.equal(await page.inputValue('#subject'),'');
  assert.equal(await page.evaluate(()=>revision),0);
  await deliver();await settled();
  assert.deepEqual(await rows(),[],'a reply for the replaced draft was archived');
  assert.deepEqual(downloaded,[]);
  await page.fill('#subject','关于乙区合成复核的函');
  await page.fill('#to','示例部门');await page.fill('#seq','6');
  await page.fill('#body','请核对乙区资料。');
  await page.evaluate(()=>{$('embed').checked=false});
  await begin();await page.click('#cancelWordBuild');await settled();
  await deliver();assert.deepEqual(await rows(),[]);
  await page.fill('#body','请复核乙区现场记录。');
  await begin();
  const pending=page.waitForEvent('download');
  await deliver();await settled();
  const file=await pending,stream=await file.createReadStream();
  const sum=createHash('sha256');for await(const chunk of stream)sum.update(chunk);
  const saved=await rows();
  assert.equal(saved.length,1);
  assert.equal(saved[0].title,'关于乙区合成复核的函');
  assert.equal(saved[0].sha,sum.digest('hex'));
  assert.deepEqual(downloaded,[file.suggestedFilename()]);
  assert.deepEqual(errors,[]);
  console.log('PASS real DOCX across new draft, cancellation, fresh edit, download and matching archive');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
