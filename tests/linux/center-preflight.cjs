'use strict';
// One synthetic offline path in the exact Linux HTML, without emulating native dialogs.
const { chromium } = require('playwright-core');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const {select} = require('./enter-editor.cjs');

(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,
  ...(process.env.CHROMIUM_FOR_TEST?{executablePath:process.env.CHROMIUM_FOR_TEST}:{channel:'chrome'}),
  args:['--disable-background-networking']});
 const folder=process.argv[2];
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1330,height:872}});
  const faults=[],requests=[];
  const snap=async id=>{if(folder)await page.screenshot({path:path.join(folder,id+'.png')})};
  page.setDefaultTimeout(5500);
  page.on('pageerror',e=>{console.error(e.stack.slice(0,425));faults.push(e.name)});
  page.on('request',r=>{if(/^https?:/i.test(r.url()))requests.push('external')});
  try {
   await page.goto(pathToFileURL(path.resolve('dist/linux/LetterAssistant.html')).href);
   const home=page.locator('#documentRoot .la-center');
   const open=home.locator('[data-lc-action="new"]');
   await open.waitFor();
   assert.equal(await page.locator('#body,#officeFontFang,#officeFontSong').count(),0);
   assert.equal(await page.locator('#laEditorFonts').evaluate(t=>t.content.querySelectorAll('[data-payload="FDF1"]').length),2);
   await snap('initial');
   console.log('PASS empty document centre, 2 packed font sources still inert');
   assert.equal(await page.evaluate(select,{}),'new');
   await page.locator('#body').waitFor();
   const fontState=await page.evaluate(async()=>{
    const names=['Letter Fang','Letter Song'];
    const result=await Promise.all(names.map(face=>document.fonts.load('16px "'+face+'"','公文')));
    return result.map(a=>a.map(f=>f.status));
   });
   assert.deepEqual(fontState,[['loaded'],['loaded']]);
   console.log('PASS decoded and loaded both fonts');
   const title='关于汇总演练资料的函',text='请核对本次演练的设备台账。';
   await page.fill('#subject',title);
   await page.fill('#to','综合管理组');
   await page.fill('#body',text);
   await page.waitForFunction(value=>document.querySelector('#sheets').innerText.includes(value),text);
   await page.waitForFunction(({title,text})=>{
    const stored=JSON.parse(localStorage.getItem('letter.rc2.letter.draft.1'));
    return stored?.body===text&&stored.subject===title;
   },{title,text});
   assert.equal(await page.locator('#body').inputValue(),text);
   await snap('editing');
   console.log('PASS preview and offline Linux slot');
   await page.locator('#laGoHome').click();
   const letter=home.locator('[data-lc-row^="r-"]').filter({hasText:title});
   const card=letter.locator('[data-lc-action="open"]');
   await card.waitFor();
   await letter.locator('[data-lc-action="favorite"]').click();
   await home.locator('[data-lc-action="favorite"][aria-pressed="true"]').first().waitFor();
   await snap('saved');
   await page.reload();
   await card.waitFor();
   assert.equal(await letter.count(),1);
   assert.equal(await letter.locator('[data-lc-action="favorite"]').getAttribute('aria-pressed'),'true');
   assert.equal(await page.evaluate(select,{subject:title}),'reopen');
   await page.locator('#body').waitFor();
   assert.equal(await page.inputValue('#body'),text);
   assert.equal(await page.inputValue('#subject'),title);
   assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('bfwy.'))),false);
   await snap('reopened');
   console.log('PASS saved row, favorite, reload, reopen, original subject and body, isolated Linux keys');
   assert.deepEqual(faults,[]);
   assert.deepEqual(requests,[]);
   console.log('PASS typed text matched preview and local draft, no page errors or network requests');
  }catch(e){
   await snap('blocked');
   console.error('open dialogs',await page.locator('dialog[open]').count());
   throw e;
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,450));process.exitCode=1});
