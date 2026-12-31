'use strict';
// A switch between two small in-memory snippets. No real files are selected.
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
 const output=process.argv[2];assert(output,'Pass an empty output directory');
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_FOR_TEST?
  {executablePath:process.env.CHROMIUM_FOR_TEST,chromiumSandbox:true}:{channel:process.argv[3]||'chrome'})});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:840},offline:true,acceptDownloads:false});
  page.setDefaultTimeout(4500);
  const errors=[],net=[],files=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))net.push('external request')});
  page.on('download',()=>files.push('download'));
  await page.goto(pathToFileURL(path.resolve('dist/LetterAssistant.html')).href+'#editor');
  await page.click('#formatLaunch');
  const first='项目联系情况\r\n内部使用，保留编号 002、3.05 和英文 A/B。';
  const second=['低压配电设备记录的分层方法','摘要：使用合成样本观察分层。','关键词：配电；识别','第一章 方法','数据 A。','参考文献','[1] 虚构材料'].join('\n');
  const one=text=>({name:'同名.txt',mimeType:'text/plain',buffer:Buffer.from(text,'utf8')});
  await page.setInputFiles('#sfFile',[one(first),one(second)]);
  const ready=async index=>page.waitForFunction(i=>{
   const root=document.querySelector('#sfReview');
   return !root.hidden&&document.querySelector('#sfIndex').textContent.includes(i)&&
    root.querySelectorAll('#sfRows [data-row]').length===(i==='1'?2:7);
  },index);
  const roles=()=>page.locator('#sfRows select').evaluateAll(items=>items.map(t=>t.value));
  const kind=()=>page.inputValue('#sfKind');
  const profile=()=>page.inputValue('#sfProfile');
  await ready('1');
  assert.equal(await kind(),'unknown');
  assert(await page.isDisabled('#sfSave'));
  assert.equal(await page.locator('#sfRows input:checked').count(),0);
  await page.selectOption('#sfKind','report');
  await page.selectOption('#sfProfile','custom');
  await page.selectOption('#sfFace','黑体');
  await page.fill('#sfSize','15');await page.press('#sfSize','Tab');
  await page.uncheck('#sfRows [data-row="1"] input');
  // A manually assigned document type alone cannot certify an uncertain title.
  assert(await page.isDisabled('#sfSave'));
  assert.equal(await page.isChecked('#sfRows [data-row="0"] input'),false);
  await page.check('#sfRows [data-row="0"] input');
  assert(await page.isEnabled('#sfSave'));
  await page.click('#sfNext');
  await ready('2');
  assert.equal(await kind(),'academic');
  assert.equal(await profile(),'paper');
  assert.deepEqual(await roles(),['title','abstract','keywords','heading1','body','references','body']);
  assert(await page.isDisabled('#sfUndo'));
  await page.screenshot({path:path.join(output,'academic.png')});
  await page.click('#sfPrev');
  await ready('1');
  assert.equal(await kind(),'report');
  assert.equal(await profile(),'custom');
  assert.equal(await page.inputValue('#sfFace'),'黑体');
  assert.equal(await page.inputValue('#sfSize'),'15');
  assert.equal(await page.isChecked('#sfRows [data-row="1"] input'),false);
  assert.equal(await page.isChecked('#sfRows [data-row="0"] input'),true);
  await page.click('#sfUndo');
  assert(await page.isDisabled('#sfSave'));
  await page.click('#sfUndo');
  assert.equal(await page.isChecked('#sfRows [data-row="1"] input'),true);
  assert((await page.innerText('#sfRows')).includes('002、3.05 和英文 A/B'));
  assert(!(await page.innerText('#sfRows')).includes('分层'));
  await page.click('#sfClose');await page.click('#formatLaunch');
  assert.equal(await page.inputValue('#sfText'),'');
  assert.equal(await page.locator('#sfRows [data-row]').count(),0);
  assert.deepEqual({errors,net,files},{errors:[],net:[],files:[]});
  console.log('PASS ambiguous text, academic labels, manual style, isolation on switching, undo, privacy');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
