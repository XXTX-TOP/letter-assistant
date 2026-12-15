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
 assert.equal(sha(draft),'440e9c4e17d59e415703ca6f43f199bcf190c92930c6f63d05a28c57eef3d226');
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
  assert.equal(await page.locator('#sheets .paper').count(),2);
  assert.equal(await page.locator('#body').inputValue(),sample.body);
  const visible=await page.locator('#sheets .paper').allTextContents();

  const reportBytes=read('input/report.json');
  assert.equal(sha(reportBytes),'b994e6349474adfecb768f64c742da9b4d5613852e01f2425478372904166762');
  const mode=process.argv[3];
  assert(['original','first','detail'].includes(mode));
  const norm=s=>s.normalize('NFC').replace(/\s+/g,'');
  const pages=JSON.parse(reportBytes).pages;
  assert.deepEqual(visible.map(norm),pages.map(p=>norm(p.text)));
  const input=pages[1].lines[8];
  assert.equal(input.text,sample.body.split('\n').at(-1));
  const entry=page.locator('#layoutProofButton');
  assert.equal((await entry.innerText()).trim(),'精准校验');
  await entry.click();
  await page.locator('#layoutLab[open]').waitFor();
  const importButton=page.locator('#proofJson');
  assert.equal((await importButton.innerText()).trim(),'导入校验报告');
  const receipt={mode,htmlSHA256:sha(fs.readFileSync(html)),draftSHA256:sha(draft),
   pagesSHA256:visible.map(v=>sha(Buffer.from(norm(v)))),engine:'Offline headless shell '+browser.version(),
   hostVerified:false,pdfKitCapture:false,installed:false,bodyParagraphs:sample.body.split('\n').length,
   path:['打开草稿','精准校验','导入校验报告','展开页详情'],checks:{}};
  for(const [key,fonts] of Object.entries({mixed:['FangSong_GB2312','PingFangSC-Regular'],
    clean:['FangSong_GB2312'],missing:[]})){
   const input=JSON.parse(reportBytes);
   input.pages[1].lines[8].fonts=fonts;
   const buffer=Buffer.from(JSON.stringify(input));
   const old=await page.$('#proofResult details');
   const [choice]=await Promise.all([page.waitForEvent('filechooser'),importButton.click()]);
   await choice.setFiles({name:'line-'+key+'.json',mimeType:'application/json',buffer});
   if(old)await page.waitForFunction(el=>!el.isConnected,old);
   const details=page.locator('#proofResult details');
   await details.nth(1).locator('summary').waitFor();
   assert.equal(await details.count(),2);
   const opened=await details.evaluateAll(els=>els.map((el,i)=>el.open?i+1:0).filter(Boolean));
   if(!opened.includes(2))await details.nth(1).locator('summary').click();
   await details.nth(1).locator('.proofRow').first().waitFor();
   const rows=await details.nth(1).locator('.proofRow').evaluateAll(list=>
    list.map(el=>[...el.children].map(span=>span.textContent)).filter(([k])=>!['预览','报告'].includes(k)));
   const value={reportSHA256:sha(buffer),lineNames:fonts,autoOpened:opened,entry:await entry.innerText(),
    badge:await entry.getAttribute('data-state'),state:await page.locator('#proofState').innerText(),
    level:await page.locator('#proofState').getAttribute('data-level'),
    warnings:await page.locator('#proofResult li').allTextContents(),
    comparable:await page.locator('#proofResult small').allTextContents(),
    summaries:await details.locator('summary').allTextContents(),expandedPage2:rows};
   receipt.checks[key]=value;
   assert.equal(await page.locator('#body').inputValue(),sample.body);
   assert.deepEqual(await page.locator('#sheets .paper').allTextContents(),visible);
   assert.match(value.state,/逐页文字相符/);
   assert.deepEqual(errors,[]);
  }
  receipt.bodyUnchanged=true;receipt.previewUnchanged=true;receipt.errors=errors;
  console.log(JSON.stringify(receipt));
 }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
