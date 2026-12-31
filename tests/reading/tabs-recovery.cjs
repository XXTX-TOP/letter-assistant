'use strict';
// One isolated browser context, one synthetic announcement and two competing editors.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const docs=require('../../src/project.js');
const src=name=>fs.readFileSync(path.join(__dirname,'../../src',name),'utf8');
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
const body=p=>p.locator('.lt-body:visible');
const toggle=p=>p.locator('.lt-resume').click();
const message=(p,pattern)=>p.locator('.lt-foot [role=status]').filter({hasText:pattern}).waitFor();
async function stored(page,damage=false){
 return page.evaluate(damage=>new Promise((resolve,reject)=>{
  const request=indexedDB.open('letter.tabs.recovery.v1');
  request.onsuccess=()=>{
   const db=request.result,tx=db.transaction('session',damage?'readwrite':'readonly');
   const store=tx.objectStore('session'),get=store.get('workspace');
   get.onsuccess=()=>{if(damage)store.put({...get.result,text:'{'},'workspace')};
   tx.oncomplete=()=>{db.close();resolve(get.result)};
   tx.onabort=()=>reject(tx.error);
  };
 }),damage);
}
async function test(browser){
 const context=await browser.newContext({acceptDownloads:true});
 context.setDefaultTimeout(3200);
 const errors=[];
 context.on('weberror',e=>errors.push(e.error().message));
 await context.route('**/*',route=>route.fulfill({contentType:'text/html',body:
  '<style>'+src('document-center/chrome.css')+src('reading/tabs.css')+'</style>'+
  '<body class="laHome"><div id="documentRoot"></div></body>'}));
 async function start(){
  const p=await context.newPage();
  await p.goto('https://tabs.invalid/');
  await p.addScriptTag({content:src('document-center/launch.js')});
  await p.addScriptTag({content:src('reading/tabs.js')});
  await p.evaluate(()=>{window.showSaveFilePicker=undefined;letterTabs.open()});
  return p;
 }
 async function restore(){
  const p=await start();
  await toggle(p);await click(p,'恢复并继续自动保存');
  await message(p,/已从本机恢复/);
  return p;
 }
 const data=docs.normalize({...docs.blank('公告'),title:'演示区公告',body:'旧正文',issuer:'虚构项目',
  number:'001',attachments:'附件一',rows:[['样例','甲','下周']],marks:{title:[[0,1,1,'']]}});
 const p=await start();
 async function choose(d){
  const chooser=p.waitForEvent('filechooser');
  await click(p,'打开草稿');
  await (await chooser).setFiles({name:'sample.草稿.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(d))});
 }
 await choose({...data,signed:true});
 await message(p,/仅支持完整/);
 assert.equal(await p.locator('.lt-tab').count(),1);
 await choose(data);
 await p.locator('.lt-tab').nth(1).waitFor();
 assert.equal(await p.locator('.lt-subject:visible').isEditable(),false);
 await body(p).fill('待恢复');
 await body(p).evaluate(n=>n.setSelectionRange(2,2));
 await click(p,'固定');
 assert.equal(await p.evaluate(async()=> (await indexedDB.databases()).length),0);
 await toggle(p);await click(p,'同意并开启');
 await message(p,/已开启本机恢复/);
 await click(p,'‹ 文档中心');await click(p,'保留并退出');
 await p.locator('.lt-work').waitFor({state:'detached'});
 await p.close();
 const a=await restore(),b=await restore();
 // Switch to the editor in use. A background tab may have no paint frames
 // while Playwright waits for two consecutive stable toolbar positions.
 await a.bringToFront();
 assert.equal(await body(a).inputValue(),'待恢复');
 assert.equal(await body(a).evaluate(n=>n.selectionStart),2);
 await click(a,'撤销');assert.equal(await body(a).inputValue(),data.body);
 await click(a,'重做');assert.equal(await body(a).inputValue(),'待恢复');
 await body(a).fill('甲窗口改稿');
 // Verify the idle autosave, not just the explicit exit path.
 let saved;
 for(let i=0;i<15;i++){
  saved=await stored(a);
  if(saved.text.includes('甲窗口改稿'))break;
  await new Promise(done=>setTimeout(done,150));
 }
 assert.ok(saved.text.includes('甲窗口改稿'),'autosave must commit before the stale window attempts a write');
 const downloaded=a.waitForEvent('download');
 await click(a,'另存草稿');
 const copy=JSON.parse(fs.readFileSync(await (await downloaded).path()));
 assert.deepEqual(copy,{...data,body:'甲窗口改稿'});
 assert.deepEqual(docs.normalize(copy),copy);
 await b.bringToFront();
 await body(b).fill('乙窗口改稿');
 await toggle(b);await click(b,'立即保存恢复点');await message(b,/其他窗口已更新/);
 assert.equal(await body(b).inputValue(),'乙窗口改稿');
 assert.deepEqual(await stored(b),saved);
 await toggle(b);await click(b,'关闭并清除');
 await b.locator('.lt-resume:enabled').waitFor();
 assert.deepEqual(await stored(a),saved);
 await a.bringToFront();
 await body(a).fill('无效\u0001文字');
 await toggle(a);await click(a,'立即保存恢复点');
 await message(a,/恢复点不可用/);
 assert.deepEqual(await stored(a),saved);
 await click(a,'撤销');
 await toggle(a);await click(a,'关闭并清除');await message(a,/已删除/);
 assert.equal(await stored(a),undefined);
 assert.equal(await body(a).inputValue(),'甲窗口改稿');
 await toggle(a);await click(a,'同意并开启');await message(a,/已开启本机恢复/);
 await click(a,'‹ 文档中心');await click(a,'保留并退出');
 await a.locator('.lt-work').waitFor({state:'detached'});
 await stored(a,true);
 await a.evaluate(()=>letterTabs.open());
 await toggle(a);await a.getByText(/恢复点损坏/).waitFor();
 assert.equal(await body(a).inputValue(),'');
 assert.equal((await stored(a)).text,'{');
 await click(a,'删除恢复点');await click(a,'确认删除');await message(a,/已删除/);
 assert.equal(await stored(a),undefined);
 assert.deepEqual(errors,[]);
 console.log('PASS autosave, invalid edit rollback, opt-in, announcement, protected fields, restart, cursor, undo, v1 round-trip, concurrent write/delete refused, disable and corrupt recovery');
}
(async()=>{
 if(!process.argv[2])throw Error('Pass an installed headless shell');
 const browser=await chromium.launch({headless:true,executablePath:process.argv[2]});
 try{await test(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
