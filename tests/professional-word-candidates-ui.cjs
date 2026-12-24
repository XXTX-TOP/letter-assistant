'use strict';
// New small, independently runnable synthetic fixture; no user files or network.
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const html=process.argv[2],channel=process.argv[3]||'chrome';

 const options={headless:true};
 if(process.env.LETTER_GENERAL_TEST_CHROMIUM){options.executablePath=process.env.LETTER_GENERAL_TEST_CHROMIUM;options.args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']}
 else options.channel=channel;
 const browser=await chromium.launch(options);
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1420,height:960}}),errors=[],requests=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push('external')});p.on('dialog',d=>d.accept());
  await p.goto(pathToFileURL(require('node:path').resolve(html)).href);
  await p.evaluate(async()=>{await songReady;await document.fonts.ready;restore({...defaults(),org:'虚构甲单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',subject:'虚构术语验证函',date:'2027-02-03',signDate:'2027-02-03',seq:'007',embed:false});render()});
  const field=p.locator('#body'),hint=p.locator('#body+.letterCompletion');
  const say=async text=>{await field.fill('');await field.focus();await p.keyboard.insertText(text)};
  assert.equal(await p.evaluate(()=>letterGeneralOfficeLexicon.stats().loaded),false);
  await say('消');await hint.waitFor({state:'visible'});
  assert.equal(await field.inputValue(),'消');
  assert.equal(await hint.getAttribute('data-candidate-source'),'word');
  assert.match(await hint.innerText(),/专业联想：防/);
  assert.equal(await hint.locator('.letterCompletionAlternatives button').count(),3);
  assert.equal(await p.evaluate(()=>letterGeneralOfficeLexicon.stats().loaded),false,'single Han must not initialize general dictionary');
  const singleSaved=await p.evaluate(async()=>{const b=await docx(model());const doc=await wordSource.open(new File([b],'虚构单字.docx'));try{return doc.body.map(x=>x.text()).join('\n')}finally{wordLetter.release(doc)}});
  assert(singleSaved.includes('消')&&!singleSaved.includes('消防')&&!singleSaved.includes('消除'));
  const singlePrinted=execFileSync('pdftotext',['-','-'],{input:await p.pdf({format:'A4',printBackground:true}),maxBuffer:1048576}).toString().replace(/\s/g,'');
  assert(singlePrinted.includes('消')&&!singlePrinted.includes('消防')&&!singlePrinted.includes('消除'));
  await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'消防');
  await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');assert.equal(await field.inputValue(),'消');
  await say('消');await hint.waitFor({state:'visible'});
  await hint.getByRole('button',{name:'采纳备选文字 除'}).click();assert.equal(await field.inputValue(),'消除');
  await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');assert.equal(await field.inputValue(),'消');
  await say('渗');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/专业联想：漏/);
  await p.keyboard.press('Escape');assert(await hint.isHidden());
  for(const text of ['你','消息消','姓名消','2027消']){await say(text);await p.waitForTimeout(200);assert(await hint.isHidden(),text)}
  await field.fill('');await field.focus();
  await field.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''})));
  await p.keyboard.insertText('消');await p.waitForTimeout(250);assert(await hint.isHidden());
  await field.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'消'})));
  await hint.waitFor({state:'visible'});assert.equal(await hint.getAttribute('data-candidate-source'),'word');
  await say('消防');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/系统/);assert.equal(await hint.getAttribute('data-candidate-source'),'dictionary');
  // Existing two-character professional term has strict precedence even after general lookup.
  await say('绩效考核制');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/开放术语：度/);assert.equal(await hint.getAttribute('data-candidate-source'),'general');
  assert.equal(await field.inputValue(),'绩效考核制');
  assert.doesNotMatch(await p.textContent('#sheets'),/绩效考核制度/);
  const saved=await p.evaluate(async()=>{
   const b=await docx(model());const doc=await wordSource.open(new File([b],'虚构术语.docx'));
   try{return doc.body.map(x=>x.text()).join('\n')}finally{wordLetter.release(doc)}
  });
  assert(saved.includes('绩效考核制'));assert(!saved.includes('绩效考核制度'));
  const pdf=await p.pdf({format:'A4',printBackground:true});
  const printed=execFileSync('pdftotext',['-','-'],{input:pdf,maxBuffer:1024*1024}).toString().replace(/\s/g,'');
  assert(printed.includes('绩效考核制'));assert(!printed.includes('绩效考核制度'));
  await say('消防联动控制');await hint.waitFor({state:'visible'});
  assert.match(await hint.innerText(),/开放术语：盘/);assert.equal(await hint.getAttribute('data-candidate-source'),'general');
  await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'消防联动控制盘');
  await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');assert.equal(await field.inputValue(),'消防联动控制');
  await say('系统管');await p.waitForTimeout(400);assert(await hint.isHidden(),'ambiguous generic prefix must not guess');
  await say('绩效');await p.waitForTimeout(400);assert(await hint.isHidden(),'general two-character prefix must not guess');
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  console.log('Actual offline editor: single Han alternatives, Tab/click/Esc/undo, synthetic composition gating, rejected sensitive prefixes, existing professional/general candidates and Word/PDF exclusion PASS');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
