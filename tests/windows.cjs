require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const p=await browser.newPage({offline:true,viewport:{width:1280,height:800},acceptDownloads:true});
 const errors=[],dialogs=[];p.on('pageerror',e=>errors.push(e.message));
 p.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('unexpected network request')});
 p.on('dialog',d=>{dialogs.push(d.message());return d.accept()});
 await p.goto(pathToFileURL(process.argv[2]).href);
 await p.waitForSelector('.paper');
 await p.evaluate(async()=>{await songReady;await document.fonts.ready});
 assert.equal(await p.evaluate(()=>model().embed),false,'New letter should not embed fonts');
 assert.deepEqual(await p.evaluate(()=>[...document.fonts].map(f=>f.family).filter(s=>/Letter (Fang|Song)/.test(s))),[]);
 assert.match(await p.innerText('.byline'),/熊世洁/);
 assert.match(await p.innerText('.byline'),/xxtxtop@gmail.com/);
 assert.doesNotMatch(await p.innerText('#sheets'),/xxtxtop@gmail.com/);
 const today=await p.evaluate(()=>today());
 assert.equal(await p.inputValue('#date'),today);
 const number=async value=>p.waitForFunction(n=>document.querySelector('.n').textContent===n,value);
 await p.fill('#seq','12');await p.fill('#date','2026-12-13');
 await p.fill('#numberYear','2025');await number('BFWY/HN-2025-12-012');
 await p.fill('#numberMonth','7');await p.click('#useToday');
 await number('BFWY/HN-2025-07-012');assert.equal(await p.inputValue('#date'),today);
 await p.click('#resetNumber');await number('BFWY/HN-'+today.slice(0,7)+'-012');
 await p.fill('#subject','离线排版测试');
 await p.fill('#body',Array.from({length:32},(_,i)=>(i+1)+'、'+'请核对图纸与照片。'.repeat(8)).join('\n'));
 await p.waitForFunction(()=>document.querySelector('#desk').scrollTop>500 && document.querySelectorAll('.paper').length>1);
 assert.match(await p.innerText('#sheets'),/离线排版测试/);
 const file=p.waitForEvent('download');await p.click('#export');await (await file).saveAs('test.docx');
 assert.deepEqual(dialogs,[],'Default offline export should need no font import or confirmation');
 assert.deepEqual(errors,[]);
 console.log('Offline live preview',await p.innerText('#pages'));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
