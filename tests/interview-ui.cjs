'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.argv[3]||'chrome'});
 try{
  const p=await browser.newPage({offline:true,acceptDownloads:true,colorScheme:'dark',viewport:{width:1198,height:796}});
  p.setDefaultTimeout(10000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.on('dialog',d=>d.accept());
  await p.goto(pathToFileURL(path.resolve(process.argv[2])).href);
  const data=()=>p.evaluate(()=>projectDocs.normalize(projectUI.get()).sheet);
  await p.waitForSelector('#wfOutline');
  assert.equal(await p.locator('#quickTypes').getByRole('button',{name:'约谈记录表'}).count(),1);
  await p.selectOption('#wfOutline','保安服务');await p.click('#wfAppend');
  assert.equal((await data()).entries.length,4);
  const fill=(k,v)=>p.locator('#sheetFields [data-sheet="'+k+'"]').first().fill(v);
  await fill('project','示例园区');await fill('subject','服务管理专题');
  await fill('day','2024-02-29');await fill('time','09:20');await fill('venue','多功能厅');await fill('target','示例单位');
  await fill('issue','需核对的记录');await fill('reply','待核 甲\n待核 乙');await fill('owner','责任人甲');
  await fill('background','逐条核对记录\n第二段'+('测试内容 A <示例> 🌲。').repeat(45));
  await p.click('#wfAddRow');assert.equal((await data()).entries.length,5);
  await p.click('#wfDelete1');const saved=await data();
  assert.equal(saved.entries.length,4);assert.equal(saved.entries[0].issue,'需核对的记录');
  assert.equal(saved.subject,'服务管理专题');
  await p.waitForFunction(()=>document.querySelectorAll('#sheets .paper').length>1);
  const pages=p.locator('#sheets .paper');
  assert.equal(await p.locator('#sheets .interviewHead').count(),await pages.count());
  assert.equal(await p.locator('#sheets .workTable').getByText('被约谈方（签字或盖章）',{exact:true}).count(),1);
  assert((await pages.last().innerText()).includes('被约谈方（签字或盖章）'));
  assert(await pages.evaluateAll(ps=>ps.every(p=>p.scrollHeight<=p.clientHeight+1)));
  const wait=p.waitForEvent('download');
  await p.click('#export');
  const file=await wait;
  assert(file.suggestedFilename().includes('约谈记录表'));
  await p.setInputFiles('#pickWord',await file.path().then(async f=>({name:'约谈记录表.docx',buffer:await require('node:fs/promises').readFile(f),mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})));
  await p.waitForFunction(()=>!$('importWord').disabled&&!$('wordPanel').hidden);
  assert.match(await p.innerText('#toForm'),/约谈记录表/);
  await p.click('#toForm');await p.waitForSelector('#wordPanel',{state:'hidden'});
  saved.entries.pop(); // the unused, trailing blank card is not a recorded issue
  assert.deepEqual(await data(),saved);
  await p.click('#wfBulk summary');
  const header='问题及依据\t被约谈方说明\t整改要求\t责任单位或责任人\t完成时限';
  const detail='"问题一\n问题二"\t"说明 ""甲""\n续行"\t"核对\t整改"\t"甲\n班组"\t';
  const broken=[header,detail,'"未结束'].join('\n');
  await p.fill('#wfPaste',broken);await p.click('#wfApplyRows');
  assert.match(await p.innerText('#flash'),/第 6 行.*引号/);
  assert.equal(await p.inputValue('#wfPaste'),broken);
  assert.deepEqual(await data(),saved);
  await p.fill('#wfPaste',[header,detail].join('\n'));await p.click('#wfApplyRows');
  assert.deepEqual((await data()).entries,[...saved.entries,{
   issue:'问题一\n问题二',reply:'说明 "甲"\n续行',action:'核对 整改',owner:'甲 班组',deadline:''
  }]);
  assert.deepEqual(errors,[]);
  console.log('Offline interview entry, add/remove, Word download and editable re-import passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
