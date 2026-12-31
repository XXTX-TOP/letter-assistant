'use strict';
// One offline workspace. Close a detached tab with an uncommitted marked range
// while another tab owns the main panel, then reopen the actual checkpoint.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const src=name=>fs.readFileSync(path.join(__dirname,'../../src',name),'utf8');
async function test(browser){
 const context=await browser.newContext({acceptDownloads:false});
 const errors=[];
 context.on('weberror',e=>errors.push(e.error().message));
 await context.route('**/*',route=>route.fulfill({contentType:'text/html',body:
  '<style>'+src('document-center/chrome.css')+src('reading/tabs.css')+'</style>'+
  '<body class="laHome"><div id="documentRoot"></div></body>'}));
 const page=await context.newPage();
 page.setDefaultTimeout(3500);
 await page.goto('https://tabs.invalid/');
 await page.addScriptTag({content:src('document-center/launch.js')});
 await page.addScriptTag({content:src('reading/tabs.js')});
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 const body=page.locator('.lt-body:visible');
 const tabs=page.locator('.lt-tab');
 const open=()=>page.evaluate(()=>letterTabs.open());
 await open();
 await body.fill('甲稿');
 await click('分离窗口');
 const pending=page.waitForEvent('popup');
 await click('分离');
 const child=await pending;
 await click('＋ 新建');
 await body.fill('乙');
 await child.locator('.lt-body').fill('甲稿已改');
 const closed=child.waitForEvent('close');
 await child.locator('.lt-body').evaluate(el=>{
  el.focus();
  el.setSelectionRange(1,2);
  el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
  el.setRangeText('pinyin',1,2,'end');
  el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,inputType:'insertCompositionText'}));
  // The window can disappear before compositionend. Do not commit provisional text.
  window.close();
 });
 await closed;
 await page.locator('.lt-foot').filter({hasText:'稿件已收回'}).waitFor();
 assert.equal(await body.inputValue(),'乙');
 await page.locator('.lt-resume').click();
 await click('同意并开启');
 await page.locator('.lt-foot').filter({hasText:'已开启本机恢复'}).waitFor();
 await click('‹ 文档中心');await click('保留并退出');
 await page.locator('.lt-work').waitFor({state:'detached'});
 await open();
 await page.locator('.lt-resume').click();
 const question=page.locator('.lt-question');
 await question.waitFor();
 assert.match(await question.innerText(),/恢复并继续自动保存/);
 await click('恢复并继续自动保存');
 assert.equal(await body.inputValue(),'乙');
 await tabs.first().click();
 assert.equal(await body.inputValue(),'甲稿已改');
 assert.deepEqual(await body.evaluate(e=>[e.selectionStart,e.selectionEnd]),[1,2]);
 await click('撤销');assert.equal(await body.inputValue(),'甲稿');
 await tabs.last().click();assert.equal(await body.inputValue(),'乙');
 assert.deepEqual(errors,[]);
 console.log('PASS popup closed during simulated IME; recovered both tabs, pre-composition selection 1..2 and independent undo');
}
(async()=>{
 const executablePath=process.env.CHROMIUM_FOR_TEST||process.argv[2];
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(executablePath?{executablePath}:{})});
 try{await test(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
