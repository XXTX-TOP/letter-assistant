'use strict';
// Paired, offline pages. JS heap and Wasm linear capacity are distinct
// readings; neither is an estimate of the total macOS process footprint.
require('../hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
async function run(browser,version,index){
 const page=await browser.newPage({offline:true,viewport:{width:1440,height:900}});
 page.on('pageerror',error=>{console.error(error);process.exitCode=1});
 page.on('dialog',d=>d.dismiss());
 await page.addInitScript(()=>{
  const original=WebAssembly.Instance;
  window.linear=0;
  WebAssembly.Instance=class extends original{constructor(m){super(m);if(this.exports.lookup)linear+=this.exports.memory.buffer.byteLength}};
 });
 await page.goto(pathToFileURL(resolve(version==='base'?process.argv[2]:'dist/LetterAssistant.html')).href+'#editor');
 await page.evaluate(async()=>{await songReady;await document.fonts.ready});
 const cdp=await page.context().newCDPSession(page);
 async function heap(){
  await cdp.send('HeapProfiler.collectGarbage');
  const {usedSize,backingStorageSize}=await cdp.send('Runtime.getHeapUsage');
  return {usedSize,backingStorageSize};
 }
 const cold=await heap();
 const field=page.locator('#body');
 await field.fill('烦请贵单位协助核实');
 const first=await page.evaluate(async()=>{
  const s=letterCompletionPolicy.resolve('工作联系函','烦请贵单位协助核实');
  const t=letterGeneralOfficeLexicon.resolve('消防联动控制');
  await letterDocumentCore.prepare();
  await new Promise(r=>requestIdleCallback(()=>r()));
  await new Promise(r=>requestIdleCallback(()=>r()));
  northLayout.characters('项目𠀀 行A1\t复核😊　'.repeat(3000));
  return [s,t];
 });
 assert.equal(first[0]?.suffix,'相关情况。');assert.equal(first[1]?.suffix,'盘');
 const ready=await heap();
 const bench=await page.evaluate(()=>{
  const lines=['烦请贵单位协助核实','请协助核实相关情况，','建议贵单位结合实际','近期正在开展设备维修工作请按要求提交材料'];
  const words=['消防联动控制','变频恒压供水','系统管','现场核对消防联动控制','无其他需要处理','检查验收记录完成','设备运行情况'];
  const paragraph='本次测试使用虚构文稿记录现场设备检测情况'.repeat(80);
  const updated=paragraph.slice(0,-10)+'更'+paragraph.slice(-9);
  const longText='项目𠀀 行A1\t复核😊　'.repeat(3000);
  const geo={width:6720},row=i=>Math.floor(i/30);
  const key='关于加强设备维护和管理工作的通知及进一步开展园区设备整改检查的有关要求';
  function measure(f,n=1000){
   let k=0,times=[];
   for(let i=0;i<13;i++){
    const start=performance.now();
    for(let j=0;j<n;j++)k+=f(j)||0;
    if(i>=4)times.push(performance.now()-start);
   }
   return [k,+times.sort((a,b)=>a-b)[4].toFixed(4)];
  }
  return {linear,phrase:measure(i=>letterCompletionPolicy.resolve('工作联系函',lines[i%lines.length])?.suffix?.length),
   office:measure(i=>letterGeneralOfficeLexicon.resolve(words[i%words.length])?.count),
   window:measure(()=>northLayout.lineWindow(paragraph,updated,row)?.end),
   cursor:measure(()=>northLayout.cursor(longText).at(21731),40),
   title:measure(()=>northLayout.title(key,geo)[0].length),
   last:[letterCompletionPolicy.resolve('工作联系函',lines[0]),letterGeneralOfficeLexicon.resolve(words[0])]};
 });
 assert.deepEqual(first,bench.last);delete bench.last;
 const warm=await heap();
 await page.close();
 console.log('RESIDENT '+JSON.stringify({version,index,cold,ready,warm,...bench}));
 return bench;
}
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(let i=0;i<5;i++){
   const results={};
   for(const version of (i%2?['next','base']:['base','next']))results[version]=await run(b,version,i);
   for(const k of ['phrase','office','window','title','cursor'])assert.equal(results.base[k][0],results.next[k][0]);
   assert.equal(results.next.linear,262144);
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
