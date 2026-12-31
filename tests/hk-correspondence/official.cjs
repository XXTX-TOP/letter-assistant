// Run with an isolated directory and the synthetic TEST graphic from compare-official.py.
const {chromium}=require('playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const hk=require('../../src/hk-correspondence'),d={...require('./sample.cjs'),font:'PingFang HK'};
const {serve,acquire,inspect,source}=require('../../src/hk-correspondence/official.cjs');
const out=path.resolve(process.argv[2]),file=name=>path.join(out,name);
const gif=fs.readFileSync(file('test.gif'));
const v={...d,standard:hk.verticalId,orientation:'vertical',scene:'individual',numbering:'off',address:'',postal:'',
 organisation:'',position:'',recipient:'例明女士',title:'參觀安排',body:'多謝來函。請參閱附表。\n測試編號 HK-01。',copies:'',archive:'',attachments:'日程一份'};
(async()=>{
 assert.deepEqual(inspect(gif),{width:200,height:197});
 for(const bytes of [gif.subarray(0,100),Buffer.concat([gif,gif]),Buffer.from('<svg/>')])assert.throws(()=>inspect(bytes));
 for(const change of [{numbering:'on'},{dateStyle:'arabic'},{titleStyle:'underline'},{standard:hk.id},{asset:'override'}])assert.throws(()=>hk.model({...v,...change},true));
 const cache=file('cache');
 let calls=0,fail=false;
 const request=async(url,options)=>{
  calls++;assert.equal(url,source);assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
  if(calls!==1)throw Error('unexpected network');
  return new Response(gif,{headers:{'Content-Type':'image/gif'}});
 };
 const {url,server}=await serve(async()=>{
  if(fail)throw Error();
  return acquire(cache,request);
 });
 const browser=await chromium.launch({headless:true,executablePath:process.env.HK_HEADLESS_EXECUTABLE||undefined});
 try{
  assert.equal((await fetch(url+'asset',{method:'POST'})).status,403);
  const p=await browser.newPage({viewport:{width:1460,height:1050}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url())&&(!r.url().startsWith(url)||r.postData()))errors.push('external request or document data')});
  p.on('dialog',x=>x.accept());
  await p.goto(url);
  assert.equal(calls,0);
  async function enter(){
   await p.click('#stationery');
   await p.waitForSelector('.mast img',{timeout:3000});
   assert.equal(calls,1);
  }
  await p.evaluate(d=>fill({...d,body:'\u35e9'}),d);
  assert((await p.textContent('#fonts')).includes('U+35E9'));
  await enter();
  await p.reload();await enter();
  for(const [name,raw] of [['official',{...d,body:d.body+'\n'+d.body}],['vertical',v]]){
   await p.evaluate(d=>fill(d),raw);
   assert.equal(await p.textContent('#message'),'');
   assert.equal(await p.locator('.mast img').count(),1);
   assert.equal(await p.evaluate(()=>JSON.stringify(read())),JSON.stringify(raw));
   await p.evaluate(async()=>{await document.fonts.ready;await document.querySelector('.mast img').decode()});
   const pages=await p.locator('.paper').allTextContents();
   assert.equal(pages.length,name==='vertical'?1:2);
   const cdp=await p.context().newCDPSession(p);
   await cdp.send('DOM.enable');await cdp.send('CSS.enable');
   const {root}=await cdp.send('DOM.getDocument');
   const used=new Set();
   for(const selector of ['.mast section:first-child div','.docP[data-field=body]']){
    const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
    const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
    for(const f of fonts)if(f.glyphCount)used.add(f.postScriptName);
   }
   await cdp.detach();
   console.log('Chromium platform faces',...used);
   assert([...used].some(f=>f.startsWith('PingFangHK'))&&[...used].some(f=>f.startsWith('TimesNewRoman')));
   fs.writeFileSync(file(name+'.fonts.json'),JSON.stringify([...used]));
   await p.pdf({path:file(name+'-preview.pdf'),preferCSSPageSize:true});
   const [job]=await Promise.all([p.waitForEvent('download',{timeout:3500}),p.click('#word')]);
   await job.saveAs(file(name+'.docx'));
   console.log('PASS',name,pages.length,await p.textContent('#fonts'));
  }
  await p.fill('#body','甲'.repeat(1600));
  assert(await p.isDisabled('#word'));assert(await p.isDisabled('#print'));
  await p.evaluate(d=>fill(d),d);
  await p.click('#stationery');
  assert.equal(await p.locator('.mast').count(),0);
  await enter();
  await p.selectOption('#scene','emailReply');
  assert.equal(await p.locator('.mast').count(),0);
  assert(await p.isDisabled('#stationery'));
  await p.selectOption('#scene','mainland');
  assert.equal(await p.locator('.mast').count(),0);
  fail=true;await p.click('#stationery');
  await p.waitForFunction(()=>document.getElementById('message').textContent.includes('無法取得'),null,{timeout:2500});
  assert(await p.isDisabled('#word'));assert(await p.isDisabled('#print'));
  assert.equal(await p.locator('.paper').count(),0);
  await p.click('#stationery');assert(!(await p.isDisabled('#word')));
  fs.writeFileSync(path.join(cache,'emblem01-v1.json'),'{}');
  await assert.rejects(acquire(cache,request));assert.equal(calls,1);
  assert.deepEqual(errors,[]);
  console.log('PASS access, cache, no retry, overflow, invalid drafts, return to plain');
 }finally{server.close();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
