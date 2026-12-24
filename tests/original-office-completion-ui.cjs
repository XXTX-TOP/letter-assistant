'use strict';
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const options={headless:true};if(process.env.LETTER_GENERAL_TEST_CHROMIUM){options.executablePath=process.env.LETTER_GENERAL_TEST_CHROMIUM;options.args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']}else options.channel=process.argv[3]||'chrome';
 const browser=await chromium.launch(options);
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1420,height:960}}),errors=[],requests=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push('external')});p.on('dialog',d=>d.accept());
  await p.goto(pathToFileURL(path.resolve(process.argv[2])).href);
  await p.evaluate(async()=>{await songReady;await document.fonts.ready;restore({...defaults(),org:'虚构甲单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',subject:'虚构原创补全验收',date:'2027-02-03',signDate:'2027-02-03',seq:'007',embed:false});render()});
  const field=p.locator('#body'),hint=p.locator('#body+.letterCompletion');
  const say=async(text,f=field)=>{await f.fill('');await f.focus();await p.keyboard.insertText(text)};
  const undo=async()=>p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');
  await say('变频恒压供水');await hint.waitFor({state:'visible'});
  assert.match(await hint.innerText(),/开放术语：机组/);
  assert.equal(await field.inputValue(),'变频恒压供水');assert.doesNotMatch(await p.textContent('#sheets'),/变频恒压供水机组/);
  const saved=await p.evaluate(async()=>{const b=await docx(model());const doc=await wordSource.open(new File([b],'虚构补全.docx'));try{return doc.body.map(x=>x.text()).join('\n')}finally{wordLetter.release(doc)}});
  assert(saved.includes('变频恒压供水')&&!saved.includes('变频恒压供水机组'));
  const printed=execFileSync('pdftotext',['-','-'],{input:await p.pdf({format:'A4',printBackground:true}),maxBuffer:1048576}).toString().replace(/\s/g,'');
  assert(printed.includes('变频恒压供水')&&!printed.includes('变频恒压供水机组'));
  await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'变频恒压供水机组');await undo();assert.equal(await field.inputValue(),'变频恒压供水');
  await say('现场核查，值守交接清');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/开放术语：单/);
  assert.doesNotMatch(await p.textContent('#sheets'),/值守交接清单/);await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'现场核查，值守交接清单');await undo();
  await say('请协助明确异常事项的后续处理及反');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/常用表达：馈安排。/);await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'请协助明确异常事项的后续处理及反馈安排。');await undo();
  await say('作业审批记');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/开放术语：录/);await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'作业审批记录');await undo();
  await say('账号密码：作业审批记');await p.waitForTimeout(300);assert(await hint.isHidden(),'approval term does not relax account privacy');
  await say('现场发现，地坪漆起');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/开放术语：皮/);
  assert.doesNotMatch(await p.textContent('#sheets'),/地坪漆起皮/);await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'现场发现，地坪漆起皮');await undo();
  await say('请协助协调相关专业人员开展现');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/常用表达：场核验。/);await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'请协助协调相关专业人员开展现场核验。');await undo();
  await say('施工方案交');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/开放术语：底/);await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'施工方案交底');await undo();
  await say('消防电话分');await p.waitForTimeout(300);assert(await hint.isHidden(),'telephone privacy remains conservative');
  await say('建议根据核查结果完善后续工');await hint.waitFor({state:'visible'});
  assert.match(await hint.innerText(),/常用表达：作安排。/);await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'建议根据核查结果完善后续工作安排。');await undo();
  await say('馈');await hint.waitFor({state:'visible'});assert.equal(await hint.getAttribute('data-candidate-source'),'general-choices');assert(await hint.getByRole('button',{name:'采纳共同文字'}).isHidden());
  assert.deepEqual(new Set(await hint.locator('.letterCompletionAlternatives button').allTextContents()),new Set(['线','电']));
  await hint.getByRole('button',{name:'采纳备选文字 线'}).click();assert.equal(await field.inputValue(),'馈线');await undo();assert.equal(await field.inputValue(),'馈');
  await say('止回');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/开放术语：阀/);await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'止回阀');await undo();
  await field.fill('');await field.focus();await field.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''})));
  await p.keyboard.insertText('馈');await p.waitForTimeout(250);assert(await hint.isHidden());
  await field.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'馈'})));await hint.waitFor({state:'visible'});assert.equal(await hint.getAttribute('data-candidate-source'),'general-choices');
  await p.keyboard.press('Escape');assert(await hint.isHidden());
  for(const line of ['房号：变频恒压供水','姓名馈','金额止回','编号A100，设备维修记','变频恒压供水机组','建议根据核查结果完善后续工作安排。']){await say(line);await p.waitForTimeout(300);assert(await hint.isHidden(),line)}
  await say('消防');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/系统/);assert.equal(await hint.getAttribute('data-candidate-source'),'dictionary');
  await p.evaluate(()=>projectUI.choose('报告'));const body=p.locator('#docBody'),reportHint=p.locator('#docBody+.letterCompletion');await body.waitFor({state:'visible'});await say('拟对未完成事项',body);await reportHint.waitFor({state:'visible'});assert.match(await reportHint.innerText(),/逐项核实并记录。/);await p.keyboard.press('Tab');assert.equal(await body.inputValue(),'拟对未完成事项逐项核实并记录。');
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  console.log('Actual offline Chromium original word/phrase, strong exact prefix, one/two Han alternatives, IME composition, Tab/click/undo, document switch, privacy/completed-term, preview and DOCX/PDF exclusion PASS.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
