'use strict';
require('../hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url'),fs=require('node:fs'),path=require('node:path');
const {candidates,unrolledCRC}=require('./packing.cjs');
const dir=process.argv[2],wasm=fs.readFileSync(path.join(dir,'crc.wasm'));
const html=fs.readFileSync('dist/LetterAssistant.html','utf8');
const code=html.match(/const writeLetter=(makeDocx[^\n]+);/)[1];
if(!html.includes('async function zipPayload(data,compress){'))throw Error('Missing benchmark packing hook');
// Keep this older, independent CRC experiment's JS baseline isolated.
const test=html.replaceAll('const letterDocumentCore=', 'const unusedDocumentCore=')
 .replace("script-src 'unsafe-inline'", "script-src 'unsafe-inline' 'wasm-unsafe-eval'")
 .replaceAll('async function zipPayload(data,compress){','async function zipPayload(data,compress){if(window.variant!=="fast")return window.tryPack(data,compress,window.variant);')
 .replace('</body>', '<script>'+unrolledCRC.toString()+'\n'+candidates.toString()+'\nwindow.benchWriter=()=>'+code+';</script></body>');
const filename=path.join(dir,'packing.html');fs.writeFileSync(filename,test);
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage({offline:true,timezoneId:'UTC'});
 // Hold only the zero-argument Date constructor constant for ZIP headers.
 // Browser clock emulators can move performance.now() backwards relative
 // to the timer callback. Measure on the browser's real monotonic clock.
 await page.addInitScript(()=>{
  window.Date=new Proxy(Date,{
   construct(target,args,newTarget){
    return Reflect.construct(target,args.length?args:[1893456000000],newTarget);
   }
  });
 });
 page.on('pageerror',e=>{console.error(e.message);process.exitCode=1});
 const cdp=await page.context().newCDPSession(page);
 await page.goto(pathToFileURL(filename).href+'#editor');await page.waitForSelector('.paper');
 const crc=await page.evaluate(async bin=>{
  if(new Date().getTime()!==1893456000000)throw Error('Invalid benchmark setup');
  await document.fonts.ready;await candidates(bin);
  const raw=Uint8Array.from({length:8*1024*1024},(_,i)=>i^i>>>4);
  const result={};
  for(const [name,run] of Object.entries(benchMethods)){
   const measured=[];
   for(let i=0;i<11;i++){
    const t=performance.now(),c=run(raw);
    if(i>1)measured.push(performance.now()-t);
    if(c!==benchMethods.fast(raw))throw Error('CRC fixture');
   }
   result[name]=measured.sort((a,b)=>a-b)[4];
  }
  document.querySelector('#subject').value='示例项目测试函';document.querySelector('#body').value=Array.from({length:250},(_,i)=>'核对记录 '+i+' 栋点位。').join('\n');
  document.querySelector('#embed').checked=true;
  // Four distinct valid JPEGs. Padding the same photo four times would
  // let media deduplication turn the 8 MiB benchmark into a 2 MiB export.
  const original=atob(logo.split(',')[1]);
  if(!original.startsWith('\xff\xd8'))throw Error('JPEG fixture required');
  function photo(i){
   const comment='\xff\xfe\xff\xfe'+String.fromCharCode(65+i).repeat(65532);
   const jpeg=original.slice(0,2)+comment.repeat(32)+original.slice(2);
   return {url:'data:image/jpeg;base64,'+btoa(jpeg),w:247,h:71};
  }
  window.synthetic=()=>{const m=model();m.embed=true;return m};
  window.sample=Array.from({length:4},(_,i)=>({kind:'photo',caption:'附图',pics:[photo(i)]}));
  return {times:result,bytes:memoryBytes,load:variantStartup};
 },[...wasm]);
 const med=a=>+a.slice().sort((a,b)=>a-b)[a.length>>1].toFixed(2);
 const rows=[],modes=['simple','fast','rust','gzip'];
 const heap=async()=>{await cdp.send('HeapProfiler.collectGarbage');return cdp.send('Runtime.getHeapUsage')};
 const expected={};
 for(let i=0;i<5;i++)for(let j=0;j<4;j++){
  const mode=modes[(i+j)%4];
  await page.evaluate(()=>{window.writer=null;blocks=[]});
  const base=await heap();
  const {times,digests}=await page.evaluate(async mode=>{
   window.variant=mode;window.writer=benchWriter();
   const times={},digests={};
   for(const [key,photos]of [['cold',false],['warm',false],['photo',true]]){
    blocks=photos?sample:[];
    const m=synthetic(),start=performance.now();
    let last=start,stall=0;const timer=setInterval(()=>{const now=performance.now();stall=Math.max(stall,now-last);last=now},5);
    const doc=await writer(m);
    const end=performance.now();clearInterval(timer);
    times[key]=end-start;times[key+'Stall']=Math.max(stall,end-last);
    if(times[key]<=0||last>end||times[key+'Stall']>times[key]+.001)throw Error('Invalid timing '+mode+' '+key);
    digests[key]=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await doc.arrayBuffer()))).join('-');
   }
   return {times,digests};
  },mode);
  for(const [key,hash] of Object.entries(digests)){
   if(expected[key]&&expected[key]!==hash)throw Error('Full DOCX mismatch '+key+' '+mode);
   expected[key]=hash;
  }
  const after=await heap();
  times.heap=(after.usedSize-base.usedSize)/1048576;
  times.external=(after.backingStorageSize-base.backingStorageSize)/1048576;
  rows.push({mode,...times});
  console.log(mode,i+1,Math.round(times.cold),Math.round(times.warm),Math.round(times.photo));
 }
 const bytes=await page.evaluate(async()=>{
  const doc=await writer(synthetic());return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(doc)});
 });
 fs.writeFileSync(path.join(dir,'example.docx'),Buffer.from(bytes,'base64'));
 const keys=['cold','warm','photo','coldStall','photoStall','heap','external'];
 const summary=['## ZIP and font processing · hosted Chrome '+browser.version(),
  '5 paired rounds. All 60 complete DOCX archives had identical SHA-256 per fixture. ZIP dates held constant. CRC times include copying to Wasm. Heap values represent post-GC deltas, not peak RSS.',
  'Wasm module '+wasm.length+' bytes, linear memory '+crc.bytes+' bytes, compile/init '+crc.load.toFixed(2)+' ms.',
  '| Method | 8 MiB CRC ms | First 10p ms | Repeat ms | 8 MiB photos ms | Cold timer gap ms | Photo timer gap ms | JS heap MiB | Backing storage MiB |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|'];
 for(const m of modes){
  const values=keys.map(k=>med(rows.filter(row=>row.mode===m).map(row=>row[k])));
  summary.push('| '+m+' | '+(m==='gzip'?'included':crc.times[m].toFixed(2))+' | '+values.join(' | ')+' |');
 }
 const output=summary.join('\n')+'\n';
 console.log(output);fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,output);
 fs.writeFileSync(path.join(dir,'metrics.json'),JSON.stringify({crc,rows,version:browser.version(),commit:process.env.GITHUB_SHA},null,2));
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
