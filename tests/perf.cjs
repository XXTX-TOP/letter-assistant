// Use the Letter layout and performance workflow on GitHub.
// One browser, fresh offline contexts, synthetic data. No network, no user profile.
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:process.argv[3] || undefined,headless:true});
 const result={version:browser.version(),startup:[]};
 try{
 let page;
 for(let i=0;i<3;i++){
  page=await browser.newPage({offline:true,viewport:{width:1380,height:900}});
  page.on('pageerror',err=>{console.error(err.message);process.exitCode=1});
  await page.goto(pathToFileURL(process.argv[2]).href+'#editor');
  await page.waitForSelector('.paper');
  result.startup.push(await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);return Math.round(performance.now())}));
  if(i<2)await page.close();
 }
 const cdp=await page.context().newCDPSession(page);
 const heap=async()=>{await cdp.send('HeapProfiler.collectGarbage');return (await cdp.send('Runtime.getHeapUsage')).usedSize};
 result.idleJsBytes=await heap();
 const metrics=await page.evaluate(async baseline=>{
  const frame=()=>new Promise(requestAnimationFrame);
  const stats=a=>{const sorted=a.slice().sort((x,y)=>x-y),p=n=>+sorted[Math.ceil(sorted.length*n)-1].toFixed(2);return {p50:p(.5),p95:p(.95),max:p(1)}};
  const out={};
  const input=document.querySelector('#body'),desk=document.querySelector('#desk');
  document.querySelector('#subject').value='关于开展现场复核的函（性能测试）';
  const content=n=>Array.from({length:n},(_,i)=>String(i+1).padStart(4,'0')+'项请核实现场情况。').join('\n');
  async function exercise(key,body){
    const start=performance.now();input.value=body;render('body');const load=performance.now()-start;
    const pages=document.querySelectorAll('.paper').length;
    await frame();
    const handlers=[];
    const latencies=[],renders=[],retained=[];
    const previous=render;
    render=(...args)=>{const t=performance.now();previous(...args);renders.push(performance.now()-t)};
    for(let i=0;i<24;i++){
      const last=document.querySelector('.paper');
      const t=performance.now();input.setRangeText(i%2?'甲':'乙',body.length-1,body.length,'end');
      input.dispatchEvent(new Event('input',{bubbles:true}));
      handlers.push(performance.now()-t);
      await frame();
      const elapsed=performance.now()-t;
      latencies.push(elapsed);
      retained.push(last===document.querySelector('.paper'));
    }
    render=previous;
    const text=[...document.querySelectorAll('.paper [data-offset]')].map(n=>n.textContent).join('');
    if(text!==input.value.replace(/\n/g,''))throw Error('lost text');
    out[key]={pages,chars:input.value.length,loadMs:+load.toFixed(2),inputHandlerMs:stats(handlers),syncRenderMs:stats(renders),eventToPreviewMs:stats(latencies),retained:retained.filter(Boolean).length};
    if(key==='ten'){
      out.exportMs=[];
      for(let i=0;i<3;i++){const t=performance.now();const blob=await docx(model());out.exportMs.push(Math.round(performance.now()-t));if(blob.size<1e6)throw Error('no fonts')}
    }
    if(key==='hundred'){
      const times=[];for(let i=0;i<=60;i++){desk.scrollTop=i*62;times.push(await frame())}
      out.scrollRafHz=+(60000/(times[60]-times[0])).toFixed(1);
    }
  }
  await exercise('one',content(6));
  await exercise('three',content(65));
  await exercise('ten',content(250));
  await exercise('hundred',content(2770));
  const fake='data:image/jpeg;base64,'+btoa(atob(logo.split(',')[1])+'a'.repeat(576*1024));
  // Use a valid JPEG with padding after the EOI to stress data-URL traffic without private photos.
  const pic={url:fake,w:247,h:71};
  blocks=Array.from({length:4},()=>({kind:'photo',caption:'附图',pics:[pic]}));
  await exercise('photos',content(30));
  blocks=[];
  await exercise('singleParagraph','请核实现场情况。'.repeat(1500));
  const draft={subject:'示例函',body:content(6)};
  restore(draft);
  const saves=[],opens=[],modes=[];
  for(let i=0;i<20;i++){
   $('seq').value=String(i+1);revision++;
   let time=performance.now();remember();saves.push(performance.now()-time);
   time=performance.now();restore(validDraft(localStorage.getItem(KEY)));opens.push(performance.now()-time);
   time=performance.now();$('mode').value=i%2?'both':'one';render('mode');modes.push(performance.now()-time);
  }
  out.saveMs=stats(saves);out.openMs=stats(opens);out.modeMs=stats(modes);
  const cached=[];
  const n=baseline?3:100;
  const batch=performance.now();
  for(let i=0;i<n;i++){
   $('seq').value=String(i+1);
   const t=performance.now();const file=await docx(model());
   if(file.size<1e6)throw Error('incomplete');
   cached.push(performance.now()-t);
  }
  out.batch={count:n,ms:Math.round(performance.now()-batch),singleMs:stats(cached)};
  const start=performance.now();
  for(let i=0;i<1000;i++){restore({subject:'测试',body:content(15)});restore({})}
  out.cycles={ms:Math.round(performance.now()-start),pages:document.querySelectorAll('.paper').length,dom:document.querySelectorAll('*').length};
  return out;
 },!!process.env.LETTER_BASELINE);
 result.endJsBytes=await heap();
 result.pageEdit=await page.evaluate(require('./page-edit.cjs'));
 Object.assign(result,metrics);assert.equal(result.cycles.pages,1);
 console.log(JSON.stringify(result));
 if(!process.env.LETTER_BASELINE){
  for(const [key,n] of Object.entries({one:1,three:3,ten:10,hundred:100})){
   assert.equal(result[key].pages,n,key);
   assert.ok(result[key].inputHandlerMs.p95<=30,key+' input slow');
   assert.ok(result[key].syncRenderMs.p95<=100,key+' preview slow');
  }
  assert.equal(result.hundred.retained,24);
  assert.ok(result.batch.ms<=15000&&result.batch.singleMs.p95<=300,'warm DOCX slow');
  assert.ok(result.ten.loadMs<=500&&result.hundred.loadMs<=2000,'load slow');
  assert.ok(result.openMs.p95<=100&&result.saveMs.p95<=50&&result.modeMs.p95<=200,'draft slow');
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
