'use strict';
// Never launch a desktop application. Use a previously installed standalone headless shell only.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {pathToFileURL}=require('node:url'),{createHash}=require('node:crypto');
const {chromium}=require('playwright-core');
const resolve=name=>path.join(__dirname,name);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=name=>fs.readFileSync(resolve(name));
async function fileButton(page,button,name){
 const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator(button).click()]);
 await picker.setFiles(resolve('input/'+name));
}
async function main(){
 const html=path.resolve(process.argv[2]),url=pathToFileURL(html).href;
 const executablePath=fs.realpathSync(process.env.LA_HEADLESS_SHELL);
 assert.match(path.basename(executablePath),/^(chrome-headless-shell|headless_shell)(\.exe)?$/);
 const draft=read('input/demo.json'),sample=JSON.parse(draft);
 assert.equal(sha(draft),'2059c123c11551635f9fa2eeb47c44fd54e43f7f82ebe81e7ab0d50c1b3011b5');
 const browser=await chromium.launch({headless:true,executablePath,
   args:['--disable-background-networking','--disable-component-update','--no-first-run']});
 try{
  const errors=[],page=await browser.newPage({viewport:{width:1460,height:980},offline:true,
   acceptDownloads:false,serviceWorkers:'block',locale:'zh-CN'});
  page.setDefaultTimeout(6500);
  page.on('dialog',async dialog=>{errors.push(dialog.type());await dialog.dismiss()});
  page.on('pageerror',err=>errors.push(err.message.slice(0,140)));
  page.on('download',x=>{errors.push('unexpected download');x.cancel().catch(()=>{})});
  await page.route('**/*',route=>{
   const u=route.request().url();
   if(u===url||u.startsWith('data:')||u.startsWith('blob:'))return route.continue();
   errors.push('unexpected URL');return route.abort();
  });
  await page.goto(url,{waitUntil:'load'});
  await fileButton(page,'#open','demo.json');
  await page.locator('#sheets .paper .subject').filter({hasText:sample.subject}).waitFor();
  await page.evaluate(async()=>{
   await document.fonts.ready;
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  assert.equal(await page.locator('#sheets .paper').count(),1);
  assert.equal(await page.locator('#body').inputValue(),sample.body);
  const visible=await page.locator('#sheets .paper').textContent();
  const fixture=read('input/fixture.json');
  assert.equal(sha(fixture),'2c005e81e422e4b6bede9366f72261160cdf0e4c485e9b3f6ed53e78e7aa23a5');
  const expected=JSON.parse(fixture);
  const normalized=s=>s.normalize('NFC').replace(/\s+/g,'');
  assert.equal(normalized(visible),normalized(expected.pages[0].text));
  const entry=page.locator('#layoutProofButton');
  assert.equal((await entry.innerText()).trim(),'精准校验');
  await entry.click();
  await page.locator('#layoutLab[open]').waitFor();
  assert.equal((await page.locator('#proofJson').innerText()).trim(),'导入校验报告');
  await fileButton(page,'#proofJson','fixture.json');
  await page.locator('#layoutProofButton[data-state="done"], #layoutProofButton[data-state="warn"]').waitFor();
  const state=await page.locator('#proofState').innerText();
  const result={
    input:'synthetic-paper-1',draftSHA256:sha(draft),reportSHA256:sha(fixture),
    htmlSHA256:sha(fs.readFileSync(html)),renderedTextSHA256:sha(Buffer.from(normalized(visible))),
    engine:'isolated chrome-headless-shell '+browser.version(),
    mode:'offline',hostVerified:false,pdfKitCapture:false,appInstalled:false,
    path:['打开草稿','精准校验','导入校验报告'],
    entry:await entry.innerText(),badge:await entry.getAttribute('data-state'),
    state,level:await page.locator('#proofState').getAttribute('data-level'),
    warnings:await page.locator('#proofResult li').allTextContents(),
    summary:await page.locator('#proofResult small').allTextContents(),
    pageDetails:await page.locator('#proofResult summary').allTextContents(),
    previewUnchanged:visible===await page.locator('#sheets .paper').textContent(),
    bodyUnchanged:sample.body===await page.locator('#body').inputValue(),errors};
  console.log(JSON.stringify(result,null,2));
  assert.deepEqual(errors,[]);
  assert(result.previewUnchanged && result.bodyUnchanged);
  assert.match(state,/逐页文字相符/);
  const phase=process.argv[3];
  assert(['before','after'].includes(phase));
  if(phase==='before'){
   assert.deepEqual([result.entry,result.badge,result.level],['查看结果','done','good']);
   assert.equal(result.warnings.length,0);
  }else{
   assert.deepEqual([result.entry,result.badge,result.level],['查看差异','warn','warn']);
   assert.equal(result.warnings.length,1);
   assert.match(result.warnings[0],/1 行混用.*PingFangSC-Regular.*核实/);
   assert.doesNotMatch(result.warnings[0],/缺字|𠮷|U\+20BB7|已替换/);
   assert.match(state,/请看第 1 页/);
  }

 }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
