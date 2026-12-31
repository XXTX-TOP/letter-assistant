'use strict';
// One synthetic offline scenario. Pass a preinstalled headless shell, never a desktop browser.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {validateDraft}=require('../../src/letter.js');
const src=name=>fs.readFileSync(path.join(__dirname,'../../src',name),'utf8');
async function test(browser){
 const page=await browser.newPage({acceptDownloads:true});
 const errors=[];
 page.context().on('weberror',e=>errors.push(e.error().message));
 page.setDefaultTimeout(2800);
 await page.setContent('<style>'+src('document-center/chrome.css')+src('reading/tabs.css')+'</style>'+
  '<body class="laHome"><div id="documentRoot"><button id="home">首页</button></div></body>');
 await page.addScriptTag({content:src('document-center/launch.js')});
 await page.addScriptTag({content:src('reading/tabs.js')});
 await page.evaluate(()=>{letterTabs.open();letterTabs.open()});
 assert.equal(await page.locator('.lt-work').count(),1);
 const click=(text,p=page)=>p.getByRole('button',{name:text,exact:true}).click();
 const body=page.locator('.lt-body:visible'),title=page.locator('.lt-subject:visible');
 await title.fill('甲稿');
 await body.fill('正文甲');
 await body.evaluate(n=>n.setSelectionRange(1,1));
 await click('＋ 新建');
 await title.fill('乙稿');await body.fill('正文乙');
 await body.press('Control+z');
 assert.equal(await body.inputValue(),'');
 await body.press('Control+Shift+z');
 assert.equal(await body.inputValue(),'正文乙');
 const tab=name=>page.locator('.lt-tab').filter({hasText:name});
 await tab('甲稿').click();
 assert.equal(await body.inputValue(),'正文甲');
 assert.equal(await body.evaluate(n=>n.selectionStart),1);
 await tab('甲稿').dragTo(tab('乙稿'));
 assert.match(await page.locator('.lt-tab').last().innerText(),/甲稿/);
 await click('固定');await click('分组');
 await page.getByLabel('组名').fill('测试组');
 await click('应用');
 assert.equal(await page.locator('.lt-group').innerText(),'测试组');
 await click('关闭标签');await click('取消');
 assert.equal(await body.inputValue(),'正文甲');
 await click('关闭标签');await click('移至最近关闭');
 await click('最近关闭 (1)');
 await page.locator('.lt-question button').filter({hasText:'甲稿'}).click();
 assert.equal(await body.inputValue(),'正文甲');
 await body.evaluate(el=>{
  el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
  el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
 });
 assert.ok(await tab('乙稿').isDisabled());
 await body.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
 const former=await body.elementHandle();
 await click('分离窗口');
 const pending=page.waitForEvent('popup');
 await click('分离');
 const child=await pending;
 child.setDefaultTimeout(2800);
 await child.locator('.lt-body').fill('重写甲');
 assert.equal(await child.evaluate(()=>opener===null&&location.href==='about:blank'),true);
 assert.equal(await body.count(),0);
 await former.evaluate(el=>{
  el.value='过期回调';el.dispatchEvent(new InputEvent('input',{bubbles:true}));
 });
 await tab('乙稿').click();assert.equal(await body.inputValue(),'正文乙');
 await click('收回主窗口',child);
 assert.equal(await body.inputValue(),'重写甲');
 await click('撤销');assert.equal(await body.inputValue(),'正文甲');
 await click('重做');assert.equal(await body.inputValue(),'重写甲');
 await page.evaluate(()=>{window.showSaveFilePicker=undefined});
 const waiting=page.waitForEvent('download');
 await click('另存草稿');
 const download=await waiting;
 const bytes=fs.readFileSync(await download.path());
 const data=validateDraft(JSON.parse(bytes));
 assert.equal(data.subject,'甲稿');assert.equal(data.body,'重写甲');assert.equal(data.to,'');
 assert.ok(!bytes.toString().includes('乙稿'));
 const file={name:'demo.草稿.json',mimeType:'application/json',buffer:bytes};
 async function choose(label,input){
  const waiting=page.waitForEvent('filechooser');
  await click(label);
  await (await waiting).setFiles(input);
 }
 await choose('核对副本',{...file,buffer:Buffer.from('{}')});
 await page.getByText(/副本不一致/).waitFor();
 await choose('核对副本',file);
 await page.getByText(/已核对所选/).waitFor();
 await choose('打开草稿',file);
 await page.locator('.lt-tab').nth(2).waitFor();
 assert.equal(await body.inputValue(),'重写甲');
 await body.fill('副本改动');
 await page.locator('.lt-tab').first().click();
 assert.equal(await body.inputValue(),'重写甲');
 await click('‹ 文档中心');await click('取消');
 assert.equal(await body.inputValue(),'重写甲');
 const other={...data,marks:{subject:[[0,1,1,'']]},blocks:[{
  kind:'photo',caption:'图注 A',trade:'',drawing:'',place:'',problem:'',advice:'',
  pics:[{w:1,h:1,url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}]
 }]};
 await choose('打开草稿',{...file,buffer:Buffer.from(JSON.stringify(other))});
 await page.locator('.lt-tab').nth(3).waitFor();
 assert.equal(await title.isEditable(),false);
 await body.fill('带图稿');
 const second=page.waitForEvent('download');
 await click('另存草稿');
 const result=validateDraft(JSON.parse(fs.readFileSync(await (await second).path())));
 assert.deepEqual(result,{...other,body:'带图稿'});
 await click('‹ 文档中心');await click('放弃修改并退出');
 assert.equal(await page.evaluate(()=>letterTabs.isOpen),false);
 assert.equal(await page.locator('#home').isVisible(),true);
 assert.deepEqual(errors,[]);
 console.log('PASS separate cursors and undo, move/pin/group, close/cancel/reopen, window handoff, v1 download/verify/reopen, IME guard, stale input, marks/photo round trip, exit');
}
(async()=>{
 const executablePath=process.argv[2];
 if(!executablePath)throw Error('Pass the installed headless shell path');
 const browser=await chromium.launch({headless:true,executablePath});
 try{await test(browser)}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
