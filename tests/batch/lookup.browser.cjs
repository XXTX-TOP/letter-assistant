'use strict';
// Exercise the actual offline tool. Only a generated workbook is opened here.
require('../hosted-only.cjs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
async function run(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'la-select-'));
 const file=name=>path.join(root,name);
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,channel:'chrome',args:['--disable-background-networking']});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1000,height:760}});
  const errors=[],prompts=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(/^https?:/i.test(req.url()))errors.push('unexpected external request')});
  page.setDefaultTimeout(10000);
  const $=s=>page.locator(s),click=s=>$(s).first().click(),kind=$('#bxKind'),q=$('#bxQuery');
  let allow=false;
  page.on('dialog',d=>{
   prompts.push([d.type(),d.message()]);
   return allow&&d.type()==='confirm'&&d.message()==='切换模板后要重新选择数据文件。继续吗？'?d.accept():d.dismiss();
  });
  await page.goto(pathToFileURL(path.resolve('dist/LetterAssistant.html')).href);
  await page.waitForSelector('.la-center[aria-busy="false"]');
  await click('[data-lc-action=batch]');
  await page.waitForSelector('#batchDialog[open]');
  const base='catalog/工作联系函',result=id=>$('#bxMatches button[data-template="'+id+'"]');
  assert.equal(await kind.inputValue(),base);
  assert.equal(await $('#bxKind option[value^="region/"]').count(),0);
  assert.match(await $('#bxNotice').innerText(),/148\/148/);
  await click('#bxLookup');
  // Keep the current template while composing. The committed text alone must
  // refresh lookup, even if WebKit delivers no more input events.
  await q.evaluate(el=>{
   el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
   el.value='会议纪要';
   el.dispatchEvent(new InputEvent('input',{bubbles:true,data:el.value,isComposing:true}));
  });
  assert.equal(await $('#bxMatches button').count(),0);
  await q.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:el.value})));
  assert.equal(await $('#bxMatches button').count(),2);
  assert.equal(await $('#bxMatches button').first().getAttribute('data-template'),'catalog/会议纪要');
  assert.equal(await kind.inputValue(),base);
  await q.fill('澳门');
  assert.equal(await $('#bxMatches button').count(),5);
  assert.deepEqual((await $('#bxNotice').innerText()).match(/\d+/g),['148','20','168']);
  assert.equal(await kind.inputValue(),base);
  assert.equal(await $('#bxKind option[value^="region/"]').count(),0);
  await q.fill('Oficio');assert.equal(await result('region/oficio').count(),1);
  await q.fill('dotx');assert.equal(await result('custom').count(),1);
  await q.fill('我的模板');assert.equal(await result('preset').count(),1);
  await q.fill('<svg/onload=window.unsafe=1>');
  assert.equal(await $('#bxMatches button').count(),0);
  assert.equal(await page.evaluate(()=>!!window.unsafe),false);
  await q.press('Escape');
  assert.ok(await $('#batchDialog[open]').isVisible());
  assert.equal(await $('#bxLookup').getAttribute('aria-expanded'),'false');
  const [dn]=await Promise.all([page.waitForEvent('download'),click('#bxDownload')]);
  await dn.saveAs(file('blank.xlsx'));
  execFileSync('python3',['-IBS','tests/batch/region-package.py','populate',root,'00007']);
  await page.setInputFiles('#bxBook',file('input.xlsx'));
  await page.waitForSelector('#bxPlan:enabled');
  const mapping=()=>$('#bxScroll select').evaluateAll(nodes=>nodes.map(n=>n.value));
  const saved=await mapping();assert.ok(saved.length>=4);
  const unchanged=async()=>{
   assert.equal(await kind.inputValue(),base);
   assert.equal(await $('#bxInputName').textContent(),'input.xlsx');
   assert.deepEqual(await mapping(),saved);
   assert.ok(await $('#bxPlan').isEnabled());
  };
  await click('#bxLookup');await q.fill('工作联系函');
  await result(base).click();await unchanged();
  assert.equal(prompts.length,0);
  await kind.selectOption('regional');await unchanged();
  assert.equal(prompts.length,1);
  await click('#bxLookup');await q.fill('澳门 信件');
  assert.equal(await $('#bxMatches button').count(),1);
  await q.press('ArrowDown');await page.keyboard.press('Enter');
  await unchanged();assert.equal(prompts.length,2);assert.ok(await q.isVisible());
  allow=true;
  await result('region/carta').click();
  assert.deepEqual(prompts,Array(3).fill(['confirm','切换模板后要重新选择数据文件。继续吗？']));
  assert.equal(await kind.inputValue(),'region/carta');
  assert.equal(await $('#bxKind option[value^="region/"]').count(),20);
  assert.equal(await $('#bxInputName').textContent(),'');
  assert.ok(await $('#bxPlan').isDisabled());
  assert.ok(await q.isHidden());
  assert.deepEqual(errors,[]);
  console.log('PASS offline search, 148+20, accented name, custom and preset, keyboard, two cancellations and confirmed reset');
 }finally{await browser.close();fs.rmSync(root,{recursive:true,force:true})}
}
run().catch(e=>{console.error(e);process.exitCode=1});
