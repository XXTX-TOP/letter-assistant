'use strict';
// One synthetic workspace, no live files or network.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const src=name=>fs.readFileSync(path.join(__dirname,'../../src',name),'utf8');
async function test(browser){
 const context=await browser.newContext({acceptDownloads:false});
 const errors=[];
 context.on('weberror',e=>errors.push(e.error().message));
 await context.route('**/*',r=>r.fulfill({contentType:'text/html',body:
  '<style>'+src('document-center/chrome.css')+src('reading/tabs.css')+'</style>'+
  '<body class="laHome"><div id="documentRoot"></div></body>'}));
 const page=await context.newPage();
 page.setDefaultTimeout(3400);
 await page.goto('https://tabs.invalid/');
 await page.addScriptTag({content:src('document-center/launch.js')});
 await page.addScriptTag({content:src('reading/tabs.js')});
 const click=(name,p=page)=>p.getByRole('button',{name,exact:true}).click();
 const body=p=>p.locator('.lt-body:visible');
 const tabs=page.locator('.lt-tab');
 const capture=p=>body(p).evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection,el.scrollTop]);
 const text='测试正文\n'.repeat(60);
 const points={};
 await page.evaluate(()=>letterTabs.open());
 await body(page).fill(text);
 await body(page).evaluate(el=>{el.setSelectionRange(41,44,'backward');el.scrollTop=198});
 points.initial=await capture(page);
 await body(page).press('Control+n');
 await body(page).fill('乙稿');
 await tabs.first().click();
 points.switched=await capture(page);
 // Simulate host refusals on the same draft, then hand off to a real popup.
 await page.evaluate(()=>{
  const open=window.open;
  const denied=[null,{closed:true,close(){}},{get document(){throw new DOMException('denied','SecurityError')},close(){}}];
  window.open=()=>{
   const result=denied.shift();
   if(!denied.length)window.open=open;
   return result;
  };
 });
 for(const kind of ['blocked','closed','inaccessible']){
  await click('分离窗口');await click('分离');
  assert.match(await page.locator('.lt-foot').innerText(),/无法分离/);
  assert.equal(await body(page).inputValue(),text);
  points[kind]=await capture(page);
 }
 await click('分离窗口');
 const pending=page.waitForEvent('popup');
 await click('分离');
 const child=await pending;
 child.setDefaultTimeout(3400);
 points.split=await capture(child);
 await body(child).press('X');
 assert.equal(await body(child).inputValue(),text.slice(0,41)+'X'+text.slice(44));
 await tabs.last().click();
 await click('收回主窗口',child);
 await click('撤销');
 assert.equal(await body(page).inputValue(),text);
 points.undo=await capture(page);
 await page.locator('.lt-resume').click();
 await click('同意并开启');
 await page.locator('.lt-foot').filter({hasText:'已开启本机恢复'}).waitFor();
 await click('‹ 文档中心');await click('保留并退出');
 await page.locator('.lt-work').waitFor({state:'detached'});
 await page.evaluate(()=>letterTabs.open());
 await page.locator('.lt-resume').click();
 await click('恢复并继续自动保存');
 points.reopened=await capture(page);
 await click('重做');
 assert.equal(await body(page).inputValue(),text.slice(0,41)+'X'+text.slice(44));
 await tabs.last().click();
 assert.equal(await body(page).inputValue(),'乙稿');
 console.log(points);
 assert.deepEqual(errors,[]);
 for(const point of Object.values(points))assert.deepEqual(point,[41,44,'backward',198]);
}
(async()=>{
 const executablePath=process.env.CHROMIUM_FOR_TEST||process.argv[2];
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(executablePath?{executablePath}:{})});
 try{await test(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
