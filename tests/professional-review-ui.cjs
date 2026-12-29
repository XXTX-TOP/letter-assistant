'use strict';
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
 const launch=process.env.PROFESSIONAL_CHROMIUM?{executablePath:process.env.PROFESSIONAL_CHROMIUM,headless:true,args:['--no-sandbox']}:{channel:'chrome',headless:true};
 const browser=await chromium.launch(launch);
 try{
  const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:940}});
  const errors=[],external=[],dialogs=[];let rejectHard=false;
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',q=>{if(/^https?:/.test(q.url()))external.push(q.url())});
  p.on('dialog',async d=>{dialogs.push(d.message());if(rejectHard)await d.dismiss();else await d.accept()});
  await p.goto(pathToFileURL(path.resolve(process.argv[2]||'dist/LetterAssistant.html')).href+'#editor');
  await p.evaluate(async()=>{await songReady;await document.fonts.ready;});
  const body='本次事项尚未整理具体清单，对接安排及时间均待核实。\n请相关单位尽快协助处理。';
  await p.evaluate(body=>{
   projectUI.choose('工作联系函');
   restore({...defaults(),org:'虚构甲单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',subject:'合成推敲验收',date:'2027-02-03',signDate:'2027-02-03',seq:'007',body,embed:false});render();
  },body);
  const first=await p.evaluate(async()=>{await $('review').onclick();return {text:$('report').textContent,advice:documentCheck.review(getDraft(),model()).filter(r=>r.advisory),body:$('body').value}});
  assert.equal(first.body,body);assert.equal(first.advice.length,3,first.text);
  assert.match(first.text,/仅供人工核对，不影响导出/);
  const button=p.locator('#report .reviewLink').filter({hasText:'原文仍称具体协调事项待明确'});
  assert.equal(await button.count(),1);
  const a=first.advice.find(x=>x.label.includes('具体协调事项')).evidence;
  for(let i=0;i<a.length;i++){
   await button.click();
   const located=await p.evaluate(()=>({start:$('body').selectionStart,end:$('body').selectionEnd,text:$('body').value.slice($('body').selectionStart,$('body').selectionEnd)}));
   assert.deepEqual(located,{start:a[i].start,end:a[i].end,text:a[i].quote});
  }
  // Simulate a changed document while a stale review link is still present.
  await p.evaluate(()=>{$('body').value='新合成原文。'+$('body').value});
  await button.click();assert.match(await p.innerText('#report'),/正文已变动，请重新检查/);
  await p.evaluate(body=>{$('body').value=body;changed('body');},body);
  await p.evaluate(async()=>{await $('review').onclick()});
  const n=dialogs.length;
  const out=path.resolve(process.argv[3]||'professional-review-proof');
  await fs.mkdir(out,{recursive:true});
  const download=p.waitForEvent('download');await p.click('#export');const file=await download;await file.saveAs(path.join(out,'letter.docx'));
  assert.equal(dialogs.length,n,'advisory introduced export confirmation');
  assert.equal(await p.inputValue('#body'),body);
  await p.evaluate(()=>{window.print=()=>{window.reviewPrintReady=true}});
  await p.click('#printPdf');await p.waitForFunction(()=>window.reviewPrintReady===true);
  assert.equal(dialogs.length,n,'advisory introduced print confirmation');
  await p.pdf({path:path.join(out,'letter.pdf'),preferCSSPageSize:true,printBackground:true});
  assert.equal(await p.inputValue('#body'),body);
  const docBytes=Array.from(await fs.readFile(path.join(out,'letter.docx')));
  const xml=await p.evaluate(async bytes=>{
   const zip=await wordArchive.open(new File([Uint8Array.from(bytes)],'synthetic.docx'));
   return new TextDecoder().decode(zip.read('word/document.xml'));
  },docBytes);
  for(const line of body.split('\n'))assert(xml.includes(line),line);
  assert(!xml.includes('推敲建议')&&!xml.includes('原文仍称'));
  const pdf=await fs.readFile(path.join(out,'letter.pdf'));assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  const printed=(await p.textContent('#sheets')).replace(/\s+/g,'');
  for(const line of body.split('\n'))assert(printed.includes(line),line);
  assert(!printed.includes('推敲建议')&&!printed.includes('原文仍称'));
  // Preserve existing hard confirmation gate on an actual earlier-number conflict.
  await p.evaluate(()=>{const m=model();localStorage.setItem('bfwy.document.numbers.1',JSON.stringify([[m.no,'其他合成标题']]));});
  rejectHard=true;
  const hard=await p.evaluate(()=>documentCheck.inspect(getDraft(),model(),true));
  rejectHard=false;
  assert.equal(hard,false);assert.match(dialogs.at(-1),/该编号曾用于其他标题/);
  assert(!dialogs.at(-1).includes('推敲建议'));assert.equal(await p.inputValue('#body'),body);
  await p.evaluate(()=>localStorage.removeItem('bfwy.document.numbers.1'));
  // Exercise actual project-document body separately; no model or editing.
  await p.evaluate(()=>{projectUI.choose('报告');const d=projectDocs.blank('报告');d.title='合成状态复核报告';d.issuer='虚构部门';d.to='虚构接收单位';d.body='设备调试尚未完成。\\n设备调试已完成。'.replace(/\\n/g,'\n');d.embed=false;d.branding=false;projectUI.openDraft(d,true);});
  await p.evaluate(async()=>{await $('review').onclick()});
  const project=await p.evaluate(()=>({body:$('docBody').value,rows:documentCheck.review(projectUI.get(),projectDocs.prepare(projectUI.get()).m),report:$('report').textContent}));
  assert(project.rows.some(r=>r.advisory&&r.label.includes('状态在正文中前后不同')),project.report);
  assert.equal(project.body,'设备调试尚未完成。\n设备调试已完成。');
  const loc=p.locator('#report .reviewLink').filter({hasText:'状态在正文中前后不同'});
  await loc.click();let select=await p.evaluate(()=>$('docBody').value.slice($('docBody').selectionStart,$('docBody').selectionEnd));assert.equal(select,'设备调试尚未完成');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Actual offline browser advisory anchors, stale selection, DOCX download, print/PDF path, project body unchanged PASS; no added confirmations or network');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
