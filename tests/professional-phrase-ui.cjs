'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
(async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'phrase-expanded-'));
 const browser=await chromium.launch({channel:process.argv[3]||'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1420,height:960},acceptDownloads:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(pathToFileURL(path.resolve(process.argv[2])).href);
  await page.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame)});
  // Explicit synthetic required fields: the neutral Linux editor does not
  // inherit a company from the branded fixture. Keep the real export gate.
  await page.evaluate(()=>{projectUI.choose('工作联系函');restore({...defaults(),org:'合成单位',branch:'示例部门',stem:'DEMO',subject:'合成检索样稿',to:'示例单位',seq:'007',date:'2026-12-13',signDate:'2026-12-13',body:'',embed:false});revision++;remember()});
  const body=page.locator('#body'),hint=page.locator('#body+.letterCompletion'),overlay=page.locator('.letterCompletionGhost');
  const type=async(t)=>{await body.fill('');await body.focus();await page.keyboard.insertText(t)};
  const prefix='请协助提供拟移交',suffix='资料清单。';
  async function saveWord(name){
   const d=page.waitForEvent('download',{timeout:20000});await page.click('#export');await (await d).saveAs(path.join(tmp,name));
   return execFileSync('python3',['-c','from zipfile import ZipFile; from xml.etree import ElementTree as E; import sys; z=ZipFile(sys.argv[1]); r=E.fromstring(z.read("word/document.xml")); print("".join(t.text or "" for t in r.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t")))',path.join(tmp,name)],{encoding:'utf8'}).replace(/\s/g,'');
  }
  async function savePDF(name){
   const p=path.join(tmp,name);await page.pdf({path:p,printBackground:true,preferCSSPageSize:true});
   return execFileSync('pdftotext',['-raw',p,'-'],{encoding:'utf8'}).replace(/\s/g,'');
  }
  await type(prefix);await hint.waitFor({state:'visible'});
  assert.equal(await body.inputValue(),prefix);assert.match(await hint.innerText(),/资料清单/);
  assert.doesNotMatch(await page.textContent('#sheets'),/资料清单/);
  await body.scrollIntoViewIfNeeded();await overlay.waitFor({state:'visible'});assert.equal(await overlay.textContent(),suffix);
  // Exercise true caret visibility independently of lower textarea rows and
  // preserve the strict fallback when the measured glyph geometry is clipped.
  // No document edit occurs during these synthetic layout variations.
  const editor=page.locator('.editor'),baseline=await editor.evaluate(el=>({maxHeight:el.style.maxHeight,zoom:el.style.zoom}));
  async function strip(){
   await page.waitForFunction(()=>document.querySelector('#body+.letterCompletion')?.dataset.presentation==='strip'&&
      !document.querySelector('.letterCompletionGhost:not([hidden])'));
   assert.equal(await body.inputValue(),prefix);
   assert.match(await hint.innerText(),/资料清单/);
  }
  async function visibleAgain(){
   await body.evaluate(el=>{el.scrollIntoView({block:'center',inline:'nearest'});window.dispatchEvent(new Event('resize'))});
   await overlay.waitFor({state:'visible'});assert.equal(await overlay.textContent(),suffix);
   assert.equal(await body.inputValue(),prefix);
  }
  await editor.evaluate(el=>{el.style.maxHeight='80px';el.scrollTop=0;window.dispatchEvent(new Event('resize'))});
  assert(await body.evaluate(el=>el.getBoundingClientRect().top>=el.closest('.editor').getBoundingClientRect().bottom),'fixture must clip the caret row');
  await strip();
  await editor.evaluate((el,v)=>{el.style.maxHeight=v},baseline.maxHeight);
  await visibleAgain();
  await editor.evaluate(el=>{el.style.zoom='1.25';window.dispatchEvent(new Event('resize'))});
  await strip();
  await editor.evaluate((el,v)=>{el.style.zoom=v},baseline.zoom);
  await visibleAgain();
  const originalWidth=await body.evaluate(el=>{const old=el.style.width;el.style.width='70px';window.dispatchEvent(new Event('resize'));return old});
  assert(await body.evaluate(el=>el.clientWidth<=75),'fixture must force a wrapped prefix');
  await strip();
  await body.evaluate((el,v)=>{el.style.width=v},originalWidth);
  await visibleAgain();
  console.log('PASS caret geometry: clipped row/unknown CSS zoom/wrapped line fallback; visible caret exact ghost restored');
  const pdfBefore=await savePDF('before.pdf');assert(pdfBefore.includes(prefix));assert(!pdfBefore.includes(suffix));
  const wordBefore=await saveWord('before.docx');assert(wordBefore.includes(prefix));assert(!wordBefore.includes(suffix));
  await type(prefix);await hint.waitFor({state:'visible'});await page.keyboard.press('Tab');assert.equal(await body.inputValue(),prefix+suffix);
  await page.waitForFunction(()=>document.getElementById('sheets').textContent.includes('资料清单'));
  const pdfAfter=await savePDF('after.pdf');assert(pdfAfter.includes(suffix));
  const wordAfter=await saveWord('after.docx');assert(wordAfter.includes(suffix));
  await type('房号，'+prefix);await page.waitForTimeout(350);assert(await hint.isHidden());
  await type(prefix);await hint.waitFor({state:'visible'});await page.keyboard.press('Escape');assert(await hint.isHidden());assert.equal(await body.inputValue(),prefix);
  // Two-character high-confidence term anchors, including one-character suffix.
  await type('渗漏');await hint.waitFor({state:'visible'});await overlay.waitFor({state:'visible'});
  assert.equal(await body.inputValue(),'渗漏');assert.equal(await overlay.textContent(),'水');
  const shortBefore=await saveWord('short-before.docx');assert(shortBefore.includes('渗漏'));assert(!shortBefore.includes('渗漏水'));
  await type('渗漏');await hint.waitFor({state:'visible'});await page.keyboard.press('Tab');assert.equal(await body.inputValue(),'渗漏水');
  const shortAfter=await saveWord('short-after.docx');assert(shortAfter.includes('渗漏水'));
  await type('多数渗漏');await page.waitForTimeout(350);assert(await hint.isHidden());
  await type('房号：渗漏');await page.waitForTimeout(350);assert(await hint.isHidden());
  await type('渗漏');await hint.waitFor({state:'visible'});await page.keyboard.press('Escape');assert(await hint.isHidden());assert.equal(await body.inputValue(),'渗漏');
  await body.focus();
  await page.evaluate(()=>{
   const el=$('body');el.value='';el.setSelectionRange(0,0);
   el.dispatchEvent(new Event('input',{bubbles:true}));
   el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
   el.value='shenlou';el.setSelectionRange(el.value.length,el.value.length);
   el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,inputType:'insertCompositionText'}));
  });
  await page.waitForTimeout(250);assert(await hint.isHidden());
  await page.evaluate(()=>{
   const el=$('body');el.value='渗漏';el.setSelectionRange(el.value.length,el.value.length);
   el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'渗漏'}));
  });
  await hint.waitFor({state:'visible'});assert.equal(await body.inputValue(),'渗漏');assert.equal(await overlay.textContent(),'水');
  await page.keyboard.press('Tab');assert.equal(await body.inputValue(),'渗漏水');
  console.log('PASS actual two-Han engineering anchor, one-character ghost, Word before/after, IME and abstention');
  assert.deepEqual(errors,[]);
  console.log('PASS actual offline expanded phrase, real Word/PDF before and after explicit acceptance, sensitive token and Escape');
 }finally{await browser.close();await fs.rm(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
