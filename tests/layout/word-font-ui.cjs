'use strict';
require('../hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');

(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'chrome'});
 try{
  const p=await browser.newPage({offline:true,colorScheme:'dark',viewport:{width:1320,height:900}});
  p.setDefaultTimeout(12000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',async d=>{errors.push('unexpected dialog');await d.dismiss()});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  await p.goto(pathToFileURL(process.argv[2]).href+'#editor');
  await p.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   restore({subject:'合成检查',body:'内部样稿正文不要复制。',org:'示例单位',to:'示例收文单位',embed:false});
   const pkg=await wordArchive.open(new File([await docx(model())],'sample.docx'));
   async function file(name,face){
    const xml=pkg.source.replaceAll('仿宋_GB2312',face).replaceAll('宋体','FixtureLibrary');
    return new File([await pkg.write(xml,()=>{})],name);
   }
   const a=await file('older.docx','FixtureOldFace'),b=await file('current.docx','Fixture&lt;img src=x&gt;');
   const qa=window.fontQA={pending:[],copied:[],files:[a,b]};
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
    async writeText(text){qa.copied.push(text);if(qa.deny)throw Error('fixture')}
   }});
   fontAvailability.check=async names=>{
    if(names.includes('FixtureOldFace'))await new Promise(done=>qa.pending.push(done));
    return new Map(names.map(name=>[name,qa.system?'system':name==='FixtureLibrary'?'library':
      name.startsWith('Fixture')?'unconfirmed':'system']));
   };
   await importFiles(qa.files);
  });
  const release=()=>p.evaluate(async()=>{fontQA.pending.shift()();await new Promise(requestAnimationFrame)});
  const waiting=()=>p.waitForFunction(()=>fontQA.pending.length===1&&!wordSession.busy);
  const ready=()=>p.waitForFunction(()=>$('sourceName').textContent==='current.docx'&&!$('wordFontRetry').disabled);
  await waiting();
  assert.equal(await p.evaluate(()=>$('wordFonts').open),false);
  await p.selectOption('#batchFile','1');await ready();await release();
  assert.match(await p.textContent('#wordFontSummary'),/字库来源待核实 2 款/);
  assert.doesNotMatch(await p.textContent('#wordFonts'),/FixtureOldFace/);
  await p.click('#wordFonts summary');
  const list=await p.textContent('#wordFontList');
  assert.match(list,/当前环境无法确认字库/);
  assert.match(list,/助手已核验本地字库，系统未核实/);
  assert.match(list,/桌面接口确认字名，版本待核/);
  assert.match(list,/Fixture<img src=x>/);
  assert.equal(await p.locator('#wordFonts img').count(),0);
  const note=await p.inputValue('#wordFontNote');
  assert.match(note,/FixtureLibrary/);
  assert.doesNotMatch(note,/本机|助手字库|FixtureOldFace|current.docx|内部样稿/);
  assert.deepEqual(await p.evaluate(()=>fontQA.copied),[]);
  await p.click('#wordFontCopy');
  await p.waitForFunction(()=>$('wordFontCopied').textContent.includes('已复制'));
  assert.deepEqual(await p.evaluate(()=>fontQA.copied),[note]);
  await p.evaluate(()=>{fontQA.deny=true;document.execCommand=()=>false});
  await p.click('#wordFontCopy');
  await p.waitForFunction(()=>$('wordFontCopied').textContent.includes('手动复制'));
  assert(await p.evaluate(()=>document.activeElement===$('wordFontNote')&&$('wordFontNote').selectionEnd===$('wordFontNote').value.length));
  await p.click('#wordFontManage');
  assert(await p.isVisible('#fontPanel'));
  await p.click('#fontDismiss');
  const color=()=>p.evaluate(()=>getComputedStyle($('wordFontSummary')).color);
  const dark=await color();
  await p.evaluate(()=>{document.documentElement.dataset.theme='light';fontQA.system=true});
  assert.notEqual(dark,await color());
  await p.click('#wordFontRetry');await ready();
  assert.match(await p.textContent('#wordFontSummary'),/收件人需核对/);
  assert.equal(await p.inputValue('#wordFontNote'),note);
  assert.equal(await p.textContent('#changedOnly'),'已改 0');
  assert.equal(await p.evaluate(async()=>(await filing.summary()).length),0);
  await p.setViewportSize({width:375,height:800});
  assert(await p.evaluate(()=>['wordFonts','wordFontList','wordFontNote'].every(id=>$(id).scrollWidth<=$(id).clientWidth+1)));
  await p.setViewportSize({width:1320,height:900});
  await p.selectOption('#batchFile','0');await waiting();
  await p.click('#backDraft');await release();
  assert(await p.evaluate(()=>$('wordFonts').hidden&&!$('wordFontList').childElementCount&&
   !$('wordFontSummary').textContent&&!$('wordFontNote').value&&!$('wordFontCopied').textContent));
  assert.deepEqual(errors,[]);
  console.log('Offline Word font notice, delayed switch, source privacy, clipboard fallback, themes and close passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
