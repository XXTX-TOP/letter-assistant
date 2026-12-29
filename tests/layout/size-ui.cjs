'use strict';
require('../hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'chrome'});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1320,height:900}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.on('dialog',async d=>{errors.push(d.type());await d.dismiss()});
  p.setDefaultTimeout(15000);
  await p.goto(pathToFileURL(process.argv[2]).href+'#editor');
  const restoreLetter=embed=>p.evaluate(async embed=>{
   await songReady;
   restore({subject:'关于例行检修的函',org:'示例单位',body:'请核实现场情况。\n测试 123 ABC。',to:'示例收文单位',date:'2026-01-02',embed});render();
  },embed);
  await restoreLetter(true);
  const choice=async value=>{
   await p.click('#wordSize');
   await p.check('input[name="wordMode"][value="'+value+'"]');
   await p.click('#sizeSave');
   assert.equal(await p.getAttribute('#wordSize','data-mode'),value);
  };
  const generate=()=>p.evaluate(async()=>{
   const file=await docx(model());
   const pkg=await wordArchive.open(new File([file],'demo.docx'));
   return {size:file.size,xml:pkg.source};
  });
  const full=await generate();
  assert.ok(full.size>8000000);
  await choice('subset');
  const subset=await generate();
  assert.ok(subset.size<400000&&subset.size>40000);
  assert.ok(full.xml===subset.xml,'subset changed body or layout');
  assert.match(await p.textContent('#wordLastSize'),/精简嵌字/);
  await choice('none');
  const light=await generate();
  assert.ok(light.size<subset.size);
  assert.ok(light.xml===full.xml,'unembedded changed body or layout');
  await p.reload();
  await restoreLetter(false);
  assert.equal(await p.getAttribute('#wordSize','data-mode'),'none');
  await restoreLetter(true);
  assert.equal(await p.getAttribute('#wordSize','data-mode'),'subset');
  await choice('full');
  await p.click('#changesButton');
  assert.match(await p.textContent('#guideDialog article'),/更新日志/);
  await p.click('#guideClose');
  assert.deepEqual(errors,[]);
  console.log('Offline export bytes, full/subset/none',full.size,subset.size,light.size);
 } finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
