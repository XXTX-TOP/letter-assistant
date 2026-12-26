'use strict';
// The ordinary generated pages with a synthetic Mac bridge. Real TextKit and
// undo are exercised by the separate native-body-window.js disposable VM test.
require('../hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.argv[2]||'chrome'});
 const failures=[];
 try{
  for(const [file,capable,expected] of [
   ['dist/LetterAssistant.html',true,false],
   ['dist/macos/LetterAssistant.html',false,false],
   ['dist/macos/LetterAssistant.html',true,true]
  ]){
   const p=await browser.newPage({offline:true,viewport:{width:1460,height:980}});
   p.setDefaultTimeout(6000);
   p.on('pageerror',e=>failures.push(e.message));
   p.on('request',r=>{if(/^https?:/.test(r.url()))failures.push('external request')});
   if(capable)await p.addInitScript(()=>{
    window.opens=[];
    window.webkit={messageHandlers:{letterDesktop:{postMessage(){}},nativeBody:{
     postMessage(msg){window.opens.push(msg);return Promise.resolve(true)}
    }}};
   });
   await p.goto(pathToFileURL(path.resolve(file)).href);
   await p.evaluate(async()=>{await songReady;await document.fonts.ready});
   assert.deepEqual(await p.evaluate(()=>[!!window.letterNativeBody,
    document.querySelectorAll('#nativeBodyOpen,#nativeDocBodyOpen').length]),[expected,expected?2:0]);
   assert.deepEqual(failures,[]);
   if(!expected){await p.close();continue}
   await p.evaluate(()=>{
    restore({...defaults(),subject:'原生输入复验',to:'单位甲',org:'单位乙',body:'甲𠮷旧稿乙',embed:false});
    remember();render();
   });
   const body=p.locator('#body'),doc=p.locator('#docBody');
   const select=field=>field.evaluate(el=>{el.focus();el.setSelectionRange(3,5)});
   const edit=id=>p.evaluate(id=>letterNativeBody.apply({key:'edit',id,revision:1,baseRevision:0,beforeLength:6,
    location:3,removed:'旧稿',inserted:'新',length:5,start:4,count:0}),id);
   const finish=id=>p.evaluate(id=>letterNativeBody.finish(id,1,4,0),id);
   const saved=async other=>p.waitForFunction(other=>{
    const key=other?'bfwy.project.document.1.公告':KEY;
    return $('sheets').textContent.replace(/\s/g,'').includes('甲𠮷新乙')&&
           JSON.parse(localStorage.getItem(key)||'null')?.body==='甲𠮷新乙';
   },other);
   for(const other of [false,true]){
    if(other){
     assert(await p.evaluate(()=>projectUI.choose('公告')));
     await p.fill('#topicName','合成事项');
     await doc.fill('甲𠮷旧稿乙');
    }
    const field=other?doc:body,id=other?2:1;
    const button=p.locator(other?'#nativeDocBodyOpen':'#nativeBodyOpen');
    await select(field);
    if(!other)await button.click();
    else{
     assert(await button.isVisible());
     assert(await p.evaluate(()=>letterNativeBody.openCurrent()));
     assert(!await p.evaluate(()=>letterNativeBody.openCurrent()));
    }
    assert.deepEqual(await p.evaluate(()=>window.opens.at(-1)),{key:'open',id,text:'甲𠮷旧稿乙',start:3,count:2});
    assert(await edit(id));assert(!await edit(id));
    await saved(other);
    assert(await finish(id));
    assert.deepEqual(await field.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart]),[true,'甲𠮷新乙',4]);
   }
   await doc.fill('甲𠮷旧稿乙');
   await select(doc);await p.click('#nativeDocBodyOpen');
   assert.equal(await p.evaluate(()=>window.opens.length),3);
   await doc.fill('甲𠮷新稿乙');
   assert(!await edit(3));
   assert(await p.evaluate(()=>letterNativeBody.detach(3)));
   assert.equal(await doc.inputValue(),'甲𠮷新稿乙');
   await select(doc);await p.evaluate(()=>formatUI.command('bold'));
   const ranges=await p.evaluate(()=>projectUI.get().marks?.body);
   assert(ranges?.length);
   await p.click('#nativeDocBodyOpen');
   assert.equal(await p.evaluate(()=>window.opens.length),3);
   assert.deepEqual(await p.evaluate(()=>projectUI.get().marks.body),ranges);
   assert.equal(await body.inputValue(),'甲𠮷新乙');
   assert.deepEqual(failures,[]);
   await p.close();
  }
  console.log('PASS generated pages: Mac capability only, letter and announcement draft/preview, caret, duplicate, stale and formatted body guards');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
