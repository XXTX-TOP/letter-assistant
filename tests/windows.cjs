require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
(async()=>{
 // A classic Windows scrollbar must consume real space in the offline editor.
 const browser=await chromium.launch({channel:'msedge',headless:true,ignoreDefaultArgs:['--hide-scrollbars']});
 try{
 const p=await browser.newPage({offline:true,viewport:{width:1280,height:800},acceptDownloads:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(pathToFileURL(process.argv[2]).href+'#editor');
 await p.waitForSelector('.paper');await p.evaluate(()=>document.fonts.ready);
 assert.match(await p.innerText('.byline'),/熊世洁/);
 assert.match(await p.innerText('.byline'),/xiongshijie@dotmail\.com/);
 assert.doesNotMatch(await p.innerText('.byline'),/xxtxtop@gmail\.com/);
 assert.doesNotMatch(await p.innerText('#sheets'),/(?:xxtxtop@gmail\.com|xiongshijie@dotmail\.com)/);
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
 await require('./windows-resize.cjs')(p);
 await require('./resize-roundtrip.cjs')(browser,process.argv[2]);
 p.once('dialog',dialog=>{assert.match(dialog.message(),/Letter Song/);return dialog.accept()});
 const file=p.waitForEvent('download');await p.click('#export');await (await file).saveAs('test.docx');
 assert.deepEqual(errors,[]);
 console.log('Offline live preview',await p.innerText('#pages'));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
