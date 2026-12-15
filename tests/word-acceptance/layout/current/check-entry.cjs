'use strict';
// A single synthetic letter, one offline profile, no Office host, downloads or application internals.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {pathToFileURL}=require('node:url'),{createHash}=require('node:crypto');
const {chromium}=require('playwright-core');
const sha=s=>createHash('sha256').update(s).digest('hex');
const read=f=>fs.readFileSync(path.join(__dirname,'input',f));
const draft=read('letter.json'),ref=read('reference.json'),letter=JSON.parse(draft);
assert.equal(sha(draft),'ce9ee593342b8feaf5514d13b202dda1c6feac36c5f59bdaaa7f50e3f1f924d5');
assert.equal(sha(ref),'f240a1c12221b8c53d29c836064d35444b88b0de834397762f7b92c77ffbf708');
const norm=s=>s.normalize('NFC').replace(/\s/g,'');
const reference=JSON.parse(ref).pages.map(p=>norm(p.text));
const initial='2026年12月17日',updated='2026年12月18日';
function report(key){
 const r=JSON.parse(ref),p=r.pages[1];
 if(key==='mixed')p.lines[8].fonts.push('PingFangSC-Regular');
 if(key==='missing')p.lines[8].fonts=[];
 if(key==='footer'){
  // Correct characters, but no page number at the bottom of the second page.
  p.lines.at(-1).y=415;
 }
 if(['newDate','noPages','blankFile','recovery'].includes(key)){
  assert.equal(p.lines.at(-2).text,initial);
  p.lines.at(-2).text=updated;p.text=p.text.replace(initial,updated);
 }
 if(key==='noPages'){r.pageCount=0;r.pages=[]}
 if(key==='blankFile')return Buffer.alloc(0);
 return Buffer.from(JSON.stringify(r));
}
async function test(){
 const html=path.resolve(process.argv[2]),url=pathToFileURL(html).href;
 const executablePath=fs.realpathSync(process.env.LA_HEADLESS_SHELL);
 assert.match(path.basename(executablePath),/^(chrome-headless-shell|headless_shell)(\.exe)?$/);
 const browser=await chromium.launch({headless:true,executablePath,
   args:['--disable-background-networking','--disable-component-update','--no-first-run']});
 try{
  const errors=[],page=await browser.newPage({viewport:{width:1460,height:980},offline:true,
   acceptDownloads:false,serviceWorkers:'block',locale:'zh-CN'});
  page.setDefaultTimeout(6500);
  page.on('dialog',async d=>{errors.push(d.type());await d.dismiss()});
  page.on('pageerror',e=>errors.push(e.message.slice(0,130)));
  page.on('download',d=>{errors.push('unexpected download');d.cancel().catch(()=>{})});
  await page.route('**/*',route=>{
   const u=route.request().url();
   if(u===url||/^(data|blob):/.test(u))return route.continue();
   errors.push('unexpected URL');return route.abort();
  });
  await page.goto(url,{waitUntil:'load'});
  const loc=s=>page.locator(s);
  const put=async(id,name,buffer)=>{
   const [choice]=await Promise.all([page.waitForEvent('filechooser'),loc(id).click()]);
   await choice.setFiles({name,mimeType:'application/json',buffer});
  };
  await put('#open','letter.json',draft);
  await loc('#sheets .paper .subject').filter({hasText:letter.subject}).waitFor();
  await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
  const receipt={htmlSHA256:sha(fs.readFileSync(html)),draftSHA256:sha(draft),reportSHA256:sha(ref),
   shell:browser.version(),hostVerified:false,pdfKitCapture:false,synthetic:true,checks:{},errors};
  let edited=false;
  async function confirmLetter(){
   assert.equal(await loc('#body').inputValue(),letter.body);
   assert.equal(await loc('#date').inputValue(),letter.date);
   assert.equal(await loc('#seq').inputValue(),letter.seq);
   assert.equal(await loc('#signDate').inputValue(),edited?'2026-12-18':letter.signDate);
   const actual=(await loc('#sheets .paper').allTextContents()).map(norm);
   assert.deepEqual(actual,edited?[reference[0],reference[1].replace(initial,updated)]:reference);
   return actual.map(sha);
  }
  const open=async()=>{
   await loc('#layoutProofButton').click();
   await loc('#layoutLab[open]').waitFor();
   assert.equal((await loc('#proofJson').innerText()).trim(),'导入校验报告');
  };
  receipt.before=await confirmLetter();
  await open();
  async function inspect(key){
   const previous=await page.$('#proofResult details');
   const prior=await loc('#proofState').textContent();
   const buffer=report(key);
   await put('#proofJson',key+'.json',buffer);
   if(previous)await page.waitForFunction(el=>!el.isConnected,previous);
   else await page.waitForFunction(old=>document.getElementById('proofState').textContent!==old,prior);
   await loc('#proofResult[aria-busy="false"]').waitFor({state:'attached'});
   const details=loc('#proofResult details'),invalid=['blankFile','noPages'].includes(key);
   if(invalid)await loc('#proofState[data-level="error"]').waitFor();
   else await details.nth(1).locator('summary').waitFor();
   assert.equal(await details.count(),invalid?0:2);
   const opened=await details.evaluateAll(els=>els.map((e,i)=>e.open?i+1:0).filter(Boolean));
   const rows={};
   if(!invalid){
    if(!opened.includes(2))await details.nth(1).locator('summary').click();
    await details.nth(1).locator('.proofRow').first().waitFor();
    Object.assign(rows,await details.nth(1).locator('.proofRow').evaluateAll(list=>
     Object.fromEntries(list.map(row=>[...row.children].map(s=>s.textContent)).filter(([k])=>!['预览','报告'].includes(k)))));
   }else assert.equal((await loc('#proofResult').textContent()).trim(),'');
   const v={inputSHA256:sha(buffer),state:await loc('#proofState').textContent(),level:await loc('#proofState').getAttribute('data-level'),
    warnings:await loc('#proofResult li').allTextContents(),opened,summaries:await details.locator('summary').allTextContents(),
    rows,preview:await confirmLetter()};
   assert(await loc('#proofSaves').isHidden()&&await loc('#proofTrial').isHidden());
   assert.deepEqual(errors,[]);
   receipt.checks[key]=v;
  }
  await inspect('clean');
  await inspect('mixed');
  await inspect('missing');
  await inspect('footer');
  await loc('#proofClose').click();
  await loc('#signDate').fill('2026-12-18');
  edited=true;
  await loc('#sheets .paper .sign').filter({hasText:updated}).first().waitFor();
  receipt.after=await confirmLetter();
  await open();
  await inspect('oldDate');
  await inspect('newDate');
  await inspect('noPages');
  await inspect('blankFile');
  await inspect('recovery');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(receipt,null,2));
 }finally{await browser.close()}
}
test().catch(error=>{console.error(error);process.exitCode=1});
