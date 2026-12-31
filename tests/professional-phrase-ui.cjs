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
  await page.goto(pathToFileURL(path.resolve(process.argv[2])).href+'#editor');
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

  // Real multiline ghost coordinates: same short anchor in first and fourth
  // logical lines, including a blank line, must differ by actual line height.
  await page.evaluate(()=>{const e=$('body');e.style.height='250px';e.style.width='100%';});
  await body.scrollIntoViewIfNeeded();
  const geometry=()=>page.evaluate(()=>{
   const e=$('body'),g=document.querySelector('.letterCompletionGhost');
   const a=e.getBoundingClientRect(),b=g.getBoundingClientRect(),cs=getComputedStyle(e);
   return {x:b.left-a.left,y:b.top-a.top,bottom:b.bottom-a.top,line:parseFloat(cs.lineHeight),scale:a.width/e.offsetWidth,
    scroll:e.scrollTop,clientHeight:e.clientHeight,offsetHeight:e.offsetHeight,visible:!g.hidden,
    contentBottom:(e.clientTop+e.clientHeight-parseFloat(cs.paddingBottom))*a.height/e.offsetHeight,
    mirrorEmpty:document.querySelector('.letterCompletionMirror').textContent===''};
  });
  await type('消防');await overlay.waitFor({state:'visible'});const first=await geometry();
  const earlier='示例业务协调事项。\n\n现请协助核实相关情况。\n';
  await type(earlier+'消防');await overlay.waitFor({state:'visible'});
  const fourth=await geometry();assert.equal(await overlay.textContent(),'系统');
  assert(Math.abs(fourth.x-first.x)<2,JSON.stringify({first,fourth}));
  assert(Math.abs(fourth.y-first.y-3*fourth.line*fourth.scale)<3,JSON.stringify({first,fourth}));
  assert(fourth.mirrorEmpty&&fourth.bottom<fourth.offsetHeight);
  const multiPDF=await savePDF('multi-before.pdf');assert(multiPDF.includes('消防'));assert(!multiPDF.includes('消防系统'));
  // The previous edit also ended in 消防. Prove which revision was printed.
  assert(multiPDF.includes(earlier.replace(/\s/g,'')+'消防'),'printed a stale multiline revision');
  const multiWord=await saveWord('multi-before.docx');assert(multiWord.includes('消防'));assert(!multiWord.includes('消防系统'));
  // Caret before an existing paragraph, not at the end of the full document.
  await body.fill(earlier+'\n后续事项另行说明。');await body.focus();
  await body.evaluate((e,pos)=>e.setSelectionRange(pos,pos),earlier.length);
  await page.keyboard.insertText('消防');await overlay.waitFor({state:'visible'});
  assert.equal(await overlay.textContent(),'系统');const beforeNext=await geometry();
  assert(Math.abs(beforeNext.y-fourth.y)<3,JSON.stringify({beforeNext,fourth}));
  await page.keyboard.press('Tab');assert.equal(await body.inputValue(),earlier+'消防系统\n后续事项另行说明。');
  // Soft wrapping above the active line, followed by a scrolled long body.
  await page.evaluate(()=>{const e=$('body');e.style.width='240px';e.style.height='190px'});
  await body.scrollIntoViewIfNeeded();
  // Focus and insertText need not autoscroll in every browser. Explicitly
  // put the terminal caret in the textarea viewport before asserting ghost.
  await page.evaluate(()=>{
   const original=Element.prototype.getBoundingClientRect, range=Range.prototype.getBoundingClientRect;
   window.__ghostGeometry=[];
   const changes=new MutationObserver(()=>{});
   window.__ghostProbe={read:0,writes:0,clip:0};
   const field=$('body'),scroll=Object.getOwnPropertyDescriptor(Element.prototype,'scrollLeft');
   let measuredSuffix=false;
   // A clipping read after the mirror has already been emptied would
   // invalidate the geometry produced by the suffix width measurement.
   Object.defineProperty(field,'scrollLeft',{...scroll,get(){
    if(measuredSuffix){
     measuredSuffix=false;
     window.__ghostProbe.clip++;
     window.__ghostProbe.writes+=changes.takeRecords().length;
    }
    return scroll.get.call(this);
   }});
   Element.prototype.getBoundingClientRect=function(){
    if(this.classList?.contains('letterCompletionMirror')){
     measuredSuffix=false;
     changes.disconnect();
     changes.observe(this,{childList:true,subtree:true,characterData:true,attributes:true});
    }else if(this.parentElement?.classList.contains('letterCompletionMirror')){
     window.__ghostProbe.read++;
     measuredSuffix=this===this.parentElement.lastElementChild;
     window.__ghostProbe.writes+=changes.takeRecords().length;
    }
    const r=original.call(this);
    if(this.classList?.contains('letterCompletionMirror')||this.parentElement?.classList.contains('letterCompletionMirror'))
     window.__ghostGeometry.push([this.tagName,r.x,r.y,r.width,r.height]);
    return r;
   };
   Range.prototype.getBoundingClientRect=function(){
    const r=range.call(this);
    if(this.startContainer.parentElement?.parentElement?.classList.contains('letterCompletionMirror'))
     window.__ghostGeometry.push(['range',r.x,r.y,r.width,r.height]);
    return r;
   };
   window.__restoreGhostGeometry=()=>{
    delete field.scrollLeft;
    changes.disconnect();Element.prototype.getBoundingClientRect=original;Range.prototype.getBoundingClientRect=range;
    const probe=window.__ghostProbe;
    delete window.__ghostProbe;delete window.__ghostGeometry;delete window.__restoreGhostGeometry;
    return probe;
   };
  });
  await type('合成文字用于验证自动换行。'.repeat(8)+'\n消防');
  await hint.waitFor({state:'visible'});await body.evaluate(e=>{e.scrollTop=e.scrollHeight});
  let probe;
  try{await overlay.waitFor({state:'visible',timeout:5000});}
  catch(error){console.log('Synthetic scrolled caret geometry',JSON.stringify(await page.evaluate(()=>{
   const e=$('body'),r=e.getBoundingClientRect(),cs=getComputedStyle(e);
   return {clientWidth:e.clientWidth,clientHeight:e.clientHeight,scrollHeight:e.scrollHeight,scrollTop:e.scrollTop,line:cs.lineHeight,rect:[r.x,r.y,r.width,r.height],mirror:window.__ghostGeometry};
  })));throw error;}
  finally{probe=await page.evaluate(()=>window.__restoreGhostGeometry());}
  assert(probe.read>=2&&probe.writes===0,'a layout write between ghost geometry reads '+JSON.stringify(probe));
  assert(probe.clip>0,'did not check the measured candidate against the scrolled field');
  const scrolled=await geometry();assert(scrolled.scroll>0&&scrolled.mirrorEmpty,JSON.stringify(scrolled));
  await body.evaluate(e=>{e.scrollTop=0});await page.waitForFunction(()=>document.querySelector('.letterCompletionGhost').hidden);
  assert.equal(await hint.getAttribute('data-presentation'),'strip');
  await body.evaluate(e=>{e.scrollTop=e.scrollHeight});await overlay.waitFor({state:'visible'});
  await page.keyboard.press('Escape');assert(await hint.isHidden());
  // At 120% zoom the last half CSS pixel of the scroll range may be
  // unreachable. Keep the line inside the content rect without ever
  // pulling a genuinely scrolled-off candidate into view.
  const oldStyle=await body.evaluate(e=>e.style.cssText);
  const edge='班组核对运行台账。\n'.repeat(16)+'变频恒压供水';
  try{
   await body.evaluate(e=>{
    Object.assign(e.style,{height:'170px',width:'254px',lineHeight:'28px',padding:'10px 12px',
     fontSize:'19px',letterSpacing:'1.1px',zoom:'1.2'});
    e.scrollIntoView({block:'center'});
   });
   await type(edge);
   await body.evaluate(e=>{e.scrollTop=e.scrollHeight});
   await overlay.waitFor({state:'visible'});
   const atEnd=await geometry();
   assert(atEnd.scroll>0&&atEnd.mirrorEmpty&&atEnd.bottom<=atEnd.contentBottom+.1,
    'fractional end position '+JSON.stringify(atEnd));
   assert.equal(await overlay.textContent(),'机组');
   await body.evaluate(e=>{e.scrollTop-=3});
   await page.waitForFunction(()=>document.querySelector('.letterCompletionGhost').hidden);
   assert.equal(await hint.getAttribute('data-presentation'),'strip');
   await body.evaluate(e=>{e.scrollTop=e.scrollHeight});
   await overlay.waitFor({state:'visible'});
   assert.equal(await body.inputValue(),edge);
   await page.keyboard.press('Escape');assert(await hint.isHidden());
   assert.equal(await body.inputValue(),edge);
  }finally{await body.evaluate((e,style)=>{e.style.cssText=style},oldStyle)}
  // A candidate that cannot fit horizontally stays in the strip rather
  // than overwriting text on the next visual row.
  await page.evaluate(()=>{const e=$('body');e.style.width='90px';e.style.height='200px'});
  await type(prefix);await hint.waitFor({state:'visible'});
  assert.equal(await hint.getAttribute('data-presentation'),'strip');assert(await overlay.isHidden());
  // CSS zoom is representative of enlarged UI density; coordinate scale
  // must track the field, not a fixed unscaled first-line offset.
  await page.evaluate(()=>{const e=$('body');e.style.width='100%';e.style.height='240px';e.style.zoom='1.2'});
  await body.scrollIntoViewIfNeeded();await type('消防');await overlay.waitFor({state:'visible'});const zFirst=await geometry();
  await type(earlier+'消防');await overlay.waitFor({state:'visible'});const zFourth=await geometry();
  assert(Math.abs(zFourth.x-zFirst.x)<3&&Math.abs(zFourth.y-zFirst.y-3*zFourth.line*zFourth.scale)<4,JSON.stringify({zFirst,zFourth}));
  assert(zFourth.mirrorEmpty);await page.keyboard.press('Tab');assert.equal(await body.inputValue(),earlier+'消防系统');
  const multiAfter=await saveWord('multi-after.docx');assert(multiAfter.includes('消防系统'));
  const multiPDFAfter=await savePDF('multi-after.pdf');assert(multiPDFAfter.includes('消防系统'));
  await page.evaluate(()=>{const e=$('body');e.style.width='';e.style.height='';e.style.zoom=''});
  console.log('PASS multiline, empty line, nonterminal caret, soft wrap, vertical scroll, CSS zoom, clipping fallback and Word/PDF isolation');
  assert.deepEqual(errors,[]);
  console.log('PASS actual offline expanded phrase, real Word/PDF before and after explicit acceptance, sensitive token and Escape');
 }finally{await browser.close();await fs.rm(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
