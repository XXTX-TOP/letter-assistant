'use strict';
// One synthetic offline page in a disposable profile. No application or draft API.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');
const read = name => fs.readFileSync(path.join(__dirname,'../../src',name),'utf8');
const css = read('header.html').split('<style>')[1].split('</style>')[0]
 .replace('%%WORKSPACE_CSS%%',read('workspace.css')).replace(/%%[A-Z_]+%%/g,'');
const html = '<!doctype html><meta charset="utf-8"><style>'+css+'\n'+read('document-center/style.css')+
 '</style><div id="centre"></div><script>'+read('document-center/strings.js')+'\n'+
 read('document-center/view.js')+'</script>';
const key = 'bfwy.document.center.view.1';

async function check(page) {
 const button = name => page.locator('[data-lc-action="'+name+'"]');
 const field = name => page.locator('[data-lc-input="'+name+'"]');
 const snapshot = () => page.evaluate(() => ({...localStorage}));
 const mount = () => page.evaluate(() => {
  window.centreView?.destroy();
  const thumbnail = async row => {
   const canvas = document.createElement('canvas');
   canvas.width=420;
   canvas.height=row.id==='letter'?594:420;
   const ctx=canvas.getContext('2d');
   ctx.fillStyle='#fff';
   ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.strokeStyle='#254f85';
   ctx.lineWidth=12;
   ctx.strokeRect(8,8,canvas.width-16,canvas.height-16);
   return canvas.toDataURL();
  };
  window.centreView=mountLetterCenter(document.getElementById('centre'),{action(){},thumbnail});
  const now=Date.now();
  const base={project:'示例园区',kind:'工作联系函',format:'json',accessed:now,version:'v1'};
  centreView.update({ui:'zh-Hans-CN',rows:[
   {...base,title:'关于示例园区第二批设备与第一批资料联合移交的函',id:'letter',modified:now-1000},
   {...base,title:'示例园区另一份文件',id:'square',modified:now,accessed:now-1000}
  ]});
 });
 async function verify(mode,sort) {
  assert.equal(await page.locator('.lc-items').getAttribute('data-layout'),mode);
  assert.equal(await button(mode).getAttribute('aria-pressed'),'true');
  assert.equal(await field('sort').inputValue(),sort);
  assert.equal(await field('search').inputValue(),'');
  assert.equal(await field('project').inputValue(),'');
 }
 async function measure(width) {
  await page.setViewportSize({width,height:920});
  await page.locator('[data-lc-row="square"] img').waitFor();
  const result = await page.locator('[data-lc-row]').evaluateAll(tiles => tiles.map(tile => {
   const rect = n => n.getBoundingClientRect();
   const image = tile.querySelector('img');
   const photo = rect(image), star = rect(tile.querySelector('.lc-favorite'));
   const scale = Math.min(photo.width/image.naturalWidth,photo.height/image.naturalHeight);
   const w = scale*image.naturalWidth, h = scale*image.naturalHeight;
   const label = tile.querySelector('.lc-file');
   return {
    w:Math.floor(w),h:Math.floor(h),fit:getComputedStyle(image).objectFit,
    overlap:photo.x+(photo.width+w)/2>star.left && photo.y+(photo.height-h)/2<star.bottom,
    lines:Math.round(rect(label).height/parseFloat(getComputedStyle(label).lineHeight))
   };
  }));
  console.log('Grid',width,result);
  assert.equal(result.length,2);
  for (const sheet of result) {
   assert.equal(sheet.fit,'contain');
   assert.ok(!sheet.overlap,'Favourite button covers the paper');
  }
  if (width===360) assert.equal(result[0].lines,2);
 }
 await mount();
 await verify('grid','accessed');
 await field('search').fill('设备');
 await button('filters').click();
 await field('project').selectOption('示例园区');
 assert.deepEqual(await snapshot(),{});
 await button('list').click();
 await field('sort').selectOption('modified');
 assert.deepEqual(await snapshot(),{[key]:'list:modified'});
 await mount();
 await verify('list','modified');
 assert.equal(await page.locator('[data-lc-row]').first().getAttribute('data-lc-row'),'square');
 await page.reload();
 await mount();
 await verify('list','modified');
 await field('sort').selectOption('title');
 await button('grid').click();
 await page.reload();
 await mount();
 await verify('grid','title');
 assert.deepEqual(await snapshot(),{[key]:'grid:title'});

 await page.evaluate(k => localStorage.setItem(k,'list:private-path'),key);
 await mount();
 await verify('grid','accessed');
 assert.deepEqual(await snapshot(),{[key]:'list:private-path'});
 await page.evaluate(() => Object.defineProperty(window,'localStorage',{
  get(){ throw new DOMException('Unavailable','SecurityError'); }
 }));
 await mount();
 await verify('grid','accessed');
 await button('list').click();
 await field('sort').selectOption('modified');
 await verify('list','modified');
 await button('grid').click();
 await field('sort').selectOption('accessed');
 await measure(1440);
 await measure(360);
}

(async () => {
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'centre-display-'));
 const file=path.join(folder,'display.html');
 let browser;
 try {
  fs.writeFileSync(file,html);
  browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.LA_CHROME||undefined,
   args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run']});
  const page=await browser.newPage({offline:true,acceptDownloads:false,locale:'zh-CN'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url())) errors.push('External request');});
  page.setDefaultTimeout(3000);
  await page.goto(pathToFileURL(file).href);
  await check(page);
  assert.deepEqual(errors,[]);
  console.log('Display preferences and thumbnail clearance passed.');
 } finally {
  await browser?.close();
  if (fs.existsSync(file)) fs.unlinkSync(file);
  fs.rmdirSync(folder);
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
