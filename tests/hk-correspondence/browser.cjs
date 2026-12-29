// Standalone synthetic round-trip. Use a new directory; no user browser profile.
const {chromium}=require('playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const d=require('./sample.cjs');
const out=path.resolve(process.argv[2]);
fs.mkdirSync(out);
const file=name=>path.join(out,name);
fs.writeFileSync(file('hk.html'),require('../../src/hk-correspondence/build.cjs')());
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.HK_HEADLESS_EXECUTABLE||undefined});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1460,height:1050}});
  const errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected request')});
  p.on('dialog',x=>x.accept());
  async function download(id,name){
   const [job]=await Promise.all([p.waitForEvent('download'),p.click('#'+id)]);
   await job.saveAs(file(name));
  }
  await p.goto(pathToFileURL(file('hk.html')).href);
  await p.evaluate(d=>fill(d),d);
  await download('save','sample.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(file('sample.json'))),d);
  await p.fill('#body','待替換');
  await p.setInputFiles('#file',file('sample.json'));
  await p.waitForFunction(expected=>document.querySelector('#body').value===expected,d.body);
  await p.uncheck('#enabled');assert(await p.isDisabled('#word'));
  assert.equal(await p.locator('.paper').count(),0);
  await p.check('#enabled');assert.equal(await p.inputValue('#body'),d.body);
  await p.evaluate(()=>document.fonts.ready);
  for(const name of ['test','multi']){
   if(name==='multi')await p.fill('#body',Array.from({length:14},(_,i)=>'測試記錄'+(i+1)+'。'+d.body.split('\n')[1]).join('\n'));
   const pages=await p.locator('.paper').allTextContents();
   assert.equal(await p.textContent('#message'),'');
   assert.equal(pages.length,name==='test'?1:2);
   assert(pages.at(-1).endsWith('二零二六年十二月二十八日'));
   assert.equal(pages.join('').split(d.department).length,3);
   fs.writeFileSync(file(name+'.pages.json'),JSON.stringify(pages));
   await p.pdf({path:file(name+'-preview.pdf'),preferCSSPageSize:true});
   await download('word',name+'.docx');
   console.log('PASS offline editor',name,pages.length);
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
