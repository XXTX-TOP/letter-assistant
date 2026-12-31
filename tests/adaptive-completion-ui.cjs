'use strict';
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
(async()=>{
 const cloud=process.argv[3]==='cloud-chromium';
 if(!cloud)require('./hosted-only.cjs');
 const browser=await chromium.launch(cloud?{executablePath:process.env.LETTER_CLOUD_CHROMIUM,headless:true,args:['--no-sandbox']}:{channel:process.argv[3]||'chrome',headless:true});
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'adaptive-words-'));
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1420,height:960},acceptDownloads:true});
  let network=0;const errors=[];
  page.on('request',r=>{if(/^https?:/.test(r.url()))network++});page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  const KEY='letter.completion.preferences.v1';
  const stored=()=>page.evaluate(key=>{const r=localStorage.getItem(key);return r?JSON.parse(r):null},KEY);
  const total=async()=>((await stored())?.counts??[]).reduce((n,row)=>n+row[1],0);
  const countIs=n=>page.waitForFunction(({key,n})=>{const raw=localStorage.getItem(key);return (raw?JSON.parse(raw).counts.reduce((s,r)=>s+r[1],0):0)===n},{key:KEY,n},{timeout:6000});
  const waitReady=async()=>{await page.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame)})};
  await page.goto(pathToFileURL(path.resolve(process.argv[2])).href+'#editor');await waitReady();
  const field=page.locator('#body'),hint=page.locator('#body+.letterCompletion');
  const say=async text=>{await field.fill('');await field.focus();await page.keyboard.insertText(text)};
  const options=()=>hint.locator('.letterCompletionAlternatives button').allTextContents();
  const word=async()=>{await say('水');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/专业联想：表/);assert.equal(await hint.getAttribute('data-candidate-source'),'word')};
  const pick=async suffix=>{await hint.getByRole('button',{name:'采纳备选文字 '+suffix}).click();assert.equal(await field.inputValue(),'水'+suffix)};
  const settings=async()=>{await page.click('#letterLearnSettings');await page.locator('#letterLearnDialog').waitFor({state:'visible'})};
  const close=()=>page.click('#letterLearnClose');
  // The hidden settings UI is not constructed or storage initialized at
  // idle. Before first use, a synthetic foreign-window storage event must
  // still invalidate the pending preference session without throwing.
  assert.equal(await page.locator('#letterLearnDialog').count(),0);
  await page.evaluate(key=>window.dispatchEvent(new StorageEvent('storage',{key,newValue:'{"v":1,"enabled":true,"counts":[]}'})),KEY);
  await settings();assert(await page.locator('#letterLearnToggle').isDisabled());assert(!(await page.locator('#letterLearnToggle').isChecked()));
  assert.equal(await stored(),null);await close();await page.reload();await waitReady();
  assert.equal(await page.locator('#letterLearnDialog').count(),0);
  // The storage-session test above deliberately reloads before the original
  // independent writing fixture starts. Establish its complete synthetic
  // document after that reload instead of relying on pending draft autosave.
  await page.evaluate(()=>{projectUI.choose('工作联系函');restore({...defaults(),org:'虚构甲单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',subject:'合成公共词实验',date:'2027-02-03',signDate:'2027-02-03',seq:'007',embed:false});render()});
  // Disabled by default; an actual acceptance never writes a preference.
  assert.equal(await stored(),null);await word();assert.deepEqual(await options(),['泵','管','井','位']);
  await pick('管');await page.waitForTimeout(2200);assert.equal(await stored(),null);
  await settings();assert(!(await page.locator('#letterLearnToggle').isChecked()));await page.check('#letterLearnToggle');await close();
  assert.equal((await stored()).enabled,true);assert.equal(await total(),0);
  // Immediate backspace and immediate real Undo prevent delayed learning.
  await word();await pick('管');await page.keyboard.press('Backspace');await page.waitForTimeout(2200);assert.equal(await total(),0);
  await word();await pick('管');await page.keyboard.press('Control+z');assert.equal(await field.inputValue(),'水');await page.waitForTimeout(2200);assert.equal(await total(),0);
  // One accepted word reaches confirmation, then real native Undo retracts.
  await word();await pick('管');await countIs(1);await page.keyboard.press('Control+z');assert.equal(await field.inputValue(),'水');await countIs(0);
  // Confirmed immediate backspace also retracts, including partial deletion.
  await word();await pick('管');await countIs(1);await page.keyboard.press('Backspace');await countIs(0);
  // Focus and IME cancel any pending record.
  await word();await pick('管');await page.locator('#subject').focus();await page.waitForTimeout(2200);assert.equal(await total(),0);
  await word();await pick('管');await page.evaluate(()=>document.getElementById('body').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true})));await page.waitForTimeout(2200);assert.equal(await total(),0);await page.evaluate(()=>document.getElementById('body').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''})));
  // End with another committed character after confirmed choice, preserving
  // prior record across the next independent synthetic writing action.
  for(let i=1;i<=3;i++){
   await word();await pick('管');await countIs(i);
   await page.keyboard.insertText('。');assert.equal(await total(),i);
  }
  await word();assert.deepEqual(await options(),['管','泵','井','位']);assert.match(await hint.innerText(),/专业联想：表/);
  const preference=await stored();assert.deepEqual(Object.keys(preference).sort(),['counts','enabled','v']);assert.equal(preference.counts.length,1);assert.match(preference.counts[0][0],/^w[0-9a-f]{8}$/);assert.equal(preference.counts[0][1],3);
  assert(!/[\u3400-\u9fff]/.test(JSON.stringify(preference)));assert(!JSON.stringify(preference).includes('time'));
  // Reload restores the explicitly opted-in public counts; no new learning.
  await page.reload();await waitReady();await word();assert.deepEqual(await options(),['管','泵','井','位']);assert.equal(await total(),3);
  await say('房号：水');await page.waitForTimeout(350);assert(await hint.isHidden());
  await say('绩效考核制');await hint.waitFor({state:'visible'});assert.equal(await hint.getAttribute('data-candidate-source'),'general');await page.keyboard.press('Tab');await page.waitForTimeout(2200);assert.equal(await total(),3);
  // Explicit professional context or two competing cues must retain their
  // existing ordering and cannot train the neutral preference.
  await say('水泵运行，检查水');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/专业联想：泵/);
  await hint.getByRole('button',{name:'采纳备选文字 管'}).click();await page.waitForTimeout(2200);assert.equal(await total(),3);
  await say('水泵运行和抄表需核查，检查水');await hint.waitFor({state:'visible'});
  assert.match(await hint.innerText(),/专业联想：表/);assert.deepEqual(await options(),['泵','管','井','位']);
  // Preference transfer: newer repeated selection of 泵 displaces the
  // previous learned backup, but never the original primary 表.
  for(let i=1;i<=4;i++){await word();await pick('泵');await countIs(3+i);await page.keyboard.insertText('。')}
  await word();assert.deepEqual(await options(),['泵','管','井','位']);assert.equal(await total(),7);
  // Actual exports exclude both unaccepted suggestions and preference IDs.
  const down=page.waitForEvent('download',{timeout:20000});await page.click('#export');const doc=path.join(tmp,'synthetic.docx');await (await down).saveAs(doc);
  const docText=execFileSync('python3',['-c','from zipfile import ZipFile; from xml.etree import ElementTree as E; import sys; z=ZipFile(sys.argv[1]); r=E.fromstring(z.read("word/document.xml")); print("".join(t.text or "" for t in r.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t")))',doc],{encoding:'utf8'}).replace(/\s/g,'');
  assert(!docText.includes('水管')&&!docText.includes(preference.counts[0][0]));
  const pdf=path.join(tmp,'synthetic.pdf');await page.pdf({path:pdf,printBackground:true,preferCSSPageSize:true});
  const pdfText=execFileSync('pdftotext',['-raw',pdf,'-'],{encoding:'utf8'}).replace(/\s/g,'');
  assert(!pdfText.includes('水管')&&!pdfText.includes(preference.counts[0][0]));
  await settings();await page.uncheck('#letterLearnToggle');await close();await word();assert.deepEqual(await options(),['泵','管','井','位']);assert.equal(await total(),7);
  await settings();await page.check('#letterLearnToggle');await page.click('#letterLearnClear');await close();await word();assert.deepEqual(await options(),['泵','管','井','位']);assert.equal(await total(),0);
  // Explicit Tab acceptance also learns a public primary without changing it.
  await page.keyboard.press('Tab');assert.equal(await field.inputValue(),'水表');await countIs(1);
  await settings();await page.click('#letterLearnClear');await close();assert.equal(await total(),0);
  // Corrupted/unrecognized local data cannot enable preference; explicit
  // clear is the only recovery, and the restored state remains off.
  await page.evaluate(k=>localStorage.setItem(k,'{"v":1,"enabled":true,"counts":[],"doc":"不应读取"}'),KEY);
  await page.reload();await waitReady();await settings();
  assert(await page.locator('#letterLearnToggle').isDisabled());assert(!(await page.locator('#letterLearnToggle').isChecked()));
  assert(await page.locator('#letterLearnClear').isEnabled());await page.click('#letterLearnClear');assert(await page.locator('#letterLearnToggle').isEnabled());assert(!(await page.locator('#letterLearnToggle').isChecked()));await close();
  assert.equal(await stored(),null);
  assert.deepEqual(errors,[]);assert.equal(network,0);
  console.log('PASS actual editor default off, 2s confirmation, true Undo/backspace, focus/IME cancellation, stable primary+adjacent alternative, persistence reload, disable/clear, private/general/Word/PDF isolation');
 }finally{await browser.close();await fs.rm(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
