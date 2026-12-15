// Optional long test in an isolated, offline browser. No file downloads or private inputs.
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {setTimeout:wait}=require('node:timers/promises');
const assert=require('node:assert/strict');
(async()=>{
 const minutes=Number(process.argv[4]||120);
 assert([30,60,120,240].includes(minutes));
 const browser=await chromium.launch({channel:process.argv[3]||'msedge'});
 try{
  const page=await browser.newPage({offline:true});
  const cdp=await page.context().newCDPSession(page);
  page.on('request',r=>{if(/^https?:/.test(r.url()))process.exitCode=1});
  page.on('pageerror',e=>{console.error(e);process.exitCode=1});
  await page.goto(pathToFileURL(process.argv[2]).href);
  await page.evaluate(async()=>{await songReady;await document.fonts.ready});
  const start=Date.now(),end=start+minutes*60000;
  let pass=0,initial=0,high=0;
  do{
   const result=await page.evaluate(async n=>{
    for(let i=0;i<10;i++){
     restore({subject:'示例',seq:String(n%1000),body:'现场复核。\n'.repeat(100)+i});
     if(reviewLayout(model()).length)throw Error('layout');
     if(!i){
      const pkg=await wordArchive.open(new File([await docx(model())],'letter.docx'));
      if(!pkg.source.includes('现场复核')||pkg.paths.some(p=>p.startsWith('word/fonts/')))throw Error('incorrect letter or font payload');
     }
     restore({});
    }
    return [document.querySelectorAll('.paper').length,photoURLs.size];
   },++pass);
   assert.deepEqual(result,[1,0]);
   await cdp.send('HeapProfiler.collectGarbage');
   const {usedSize}=await cdp.send('Runtime.getHeapUsage');
   initial ||= usedSize;
   high=usedSize>initial+8*1024*1024?high+1:0;
   console.log(JSON.stringify({elapsed:Date.now()-start,pass,usedSize,initial}));
   assert.ok(high<5,'JS heap investigation required');
   await wait(Math.max(0,Math.min(60000,end-Date.now())));
  }while(Date.now()<end);
  console.log(JSON.stringify({complete:true,elapsed:Date.now()-start,pass,docs:10*pass,word:pass}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
