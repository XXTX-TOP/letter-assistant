'use strict';
// Independent scoped actual browser proof, no replacement of hosted-only
// diagnostics-ui; native admission responses simulated, not native proof.
const cloud=process.argv[3]==='cloud-chromium';
if(!cloud)require('./hosted-only.cjs');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch(cloud?{executablePath:process.env.LETTER_CLOUD_CHROMIUM,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']}:{channel:process.argv[3]||'chrome',headless:true});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1240,height:780}}),network=[],errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))network.push('request')});p.on('dialog',d=>d.dismiss());
  await p.goto(pathToFileURL(path.resolve(process.argv[2])).href+'#editor');
  await p.waitForFunction(()=>globalThis.letterLog?.storage==='本机');
  const before=await p.locator('#body').inputValue();
  await p.evaluate(()=>{
   window.diagCalls=[];window.diagResolve=null;window.denied=true;window.syntheticNow=Date.now;
   window.webkit={messageHandlers:{letterDiagnosticAI:{postMessage(message){
      diagCalls.push(message);if(message.op==='cancel')return Promise.resolve({ok:true});
      if(denied)return Promise.resolve({ok:false});
      return new Promise(resolve=>window.diagResolve=resolve)
   }}}};
   letterLog.add('WRITE',{message:'SYNTHETIC_DO_NOT_SEND',path:'/synthetic/proof'});
   letterLog.add('JS',{message:'SYNTHETIC_DO_NOT_SEND',token:'SYNTHETIC_SECRET'});
  });
  await p.click('#logButton');await p.click('[data-logtab=diagnosis]');
  assert.match(await p.innerText('#logList'),/固定指导不代表根因，不会自动执行/);
  assert.equal(await p.evaluate(()=>diagCalls.length),0,'default closed');
  await p.check('#logAIEnable');
  await p.waitForFunction(()=>document.getElementById('logList').textContent.includes('本地模型未就绪'));
  const rejected=await p.evaluate(()=>diagCalls.filter(x=>x.op==='review'));
  assert.equal(rejected.length,1);assert.deepEqual(Object.keys(rejected[0]).sort(),['events','op']);
  assert(rejected[0].events.every(e=>Object.keys(e).sort().join(',')==='code,count,latency'));
  assert(!JSON.stringify(rejected).includes('SYNTHETIC'));
  await p.waitForTimeout(250);
  assert.equal(await p.evaluate(()=>diagCalls.filter(x=>x.op==='review').length),1,'busy denial does not immediately retry');
  await p.evaluate(()=>{denied=false;Date.now=()=>syntheticNow()+61000;letterLog.add('DIFF')});
  await p.waitForFunction(()=>diagCalls.filter(x=>x.op==='review').length===2&&typeof diagResolve==='function');
  await p.click('#logAICancel');
  await p.evaluate(()=>diagResolve({ok:true,order:['WRITE','JS','DIFF']}));
  await p.waitForFunction(()=>document.getElementById('logList').textContent.includes('已取消'));
  assert(!(await p.innerText('#logList')).includes('WRITE → JS → DIFF'));
  await p.evaluate(()=>{Date.now=()=>syntheticNow()+122000;letterLog.add('FILE_FAIL')});
  await p.waitForFunction(()=>diagCalls.filter(x=>x.op==='review').length===3);
  await p.evaluate(()=>diagResolve({ok:true,text:'清理缓存并删除文件'}));
  await p.waitForFunction(()=>document.getElementById('logList').textContent.includes('本地模型未就绪'));
  assert(!((await p.innerText('#logList')).includes('清理缓存并删除文件')));
  await p.evaluate(()=>{Date.now=()=>syntheticNow()+183000;letterLog.add('WORD_FAIL')});
  await p.waitForFunction(()=>diagCalls.filter(x=>x.op==='review').length===4);
  await p.evaluate(()=>{const r=diagCalls.filter(x=>x.op==='review').at(-1);diagResolve({ok:true,order:r.events.map(e=>e.code).reverse()})});
  await p.waitForFunction(()=>document.getElementById('logList').textContent.includes('实验排查顺序'));
  await p.uncheck('#logAIEnable');
  await p.evaluate(()=>{Date.now=()=>syntheticNow()+244000;letterLog.add('PROMISE')});
  await p.waitForTimeout(200);
  assert.equal(await p.evaluate(()=>diagCalls.filter(x=>x.op==='review').length),4);
  assert.equal(await p.locator('#body').inputValue(),before);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  console.log('PASS actual diagnostic UI: default off, busy synthetic native refusal no immediate retry, closed sanitized payload, stale cancellation, arbitrary text rejection, exact closed order, opt-out no more requests; original unchanged; native gate pending');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
