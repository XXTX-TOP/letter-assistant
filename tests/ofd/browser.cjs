const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
 const context=await browser.newContext({offline:true}),page=await context.newPage(),errors=[],network=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url())});
 await page.goto(pathToFileURL(path.resolve('dist/macos/OFDReader.html')).href);
 const file=page.locator('#file'),status=page.locator('#status');
 const open=async(n)=>{await file.setInputFiles(path.resolve(process.argv[2],n+'.ofd'));await page.waitForFunction(()=>!document.querySelector('#file').disabled)};
 await open('valid');assert.match(await status.innerText(),/已显示第 1 页/);
 assert.equal(await page.locator('#page').innerText(),'1 / 2');
 const pixels=async()=>page.locator('#paper').evaluate(c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let red=0,dark=0;for(let i=0;i<p.length;i+=4){if(p[i]>220&&p[i+1]<30&&p[i+2]<30)red++;if(p[i]<80&&p[i+1]<80&&p[i+2]<80&&p[i+3]>200)dark++}return {red,dark,w:c.width,h:c.height}});
 const a=await pixels();console.log(a);assert(a.red>100&&a.dark>100,'actual image and text pixels needed');
 await page.locator('#query').fill('文件测试');await page.locator('#search').click();await page.waitForFunction(()=>!document.querySelector('#search').disabled);assert.match(await page.locator('#results').innerText(),/匹配 1 次/);
 await page.locator('#next').click();await page.waitForFunction(()=>!document.querySelector('#file').disabled);assert.equal(await page.locator('#page').innerText(),'2 / 2');
 await page.locator('#zoom').selectOption('1.5');await page.waitForFunction(()=>!document.querySelector('#file').disabled);assert((await pixels()).w>a.w);
 await page.locator('#close').click();await page.waitForFunction(()=>!document.querySelector('#file').disabled);
 // Real baseline and progressive JPEGs must render actual red and text pixels.
 for(const name of ['valid-jpeg','progressive-jpeg']){
  await open(name);assert.match(await status.innerText(),/已显示第 1 页/);
  assert.equal(await page.locator('#page').innerText(),'1 / 2');
  const p=await pixels();assert(p.red>100&&p.dark>100,name+' must really render image and text');
  await page.locator('#next').click();await page.waitForFunction(()=>!document.querySelector('#file').disabled);
  const q=await pixels();assert.equal(await page.locator('#page').innerText(),'2 / 2');assert(q.red>100&&q.dark>100,name+' must render page two');
  await page.locator('#close').click();await page.waitForFunction(()=>!document.querySelector('#file').disabled);
 }
 for(const [name,expected] of [['jpeg-pixels',/图片像素超限/],['jpeg-segments',/普通 JPEG/],['jpeg-no-sof',/普通 JPEG/],['png-signature',/支持的 PNG/]]){
  await open(name);assert.match(await status.innerText(),/无法阅读/);assert.match(await status.innerText(),expected);
  assert.equal(await page.locator('#paper').isVisible(),false);console.log(name,await status.innerText());
 }
 for(const name of ['traversal','entity','external','signed','action','bomb','encrypted']){await open(name);assert.match(await status.innerText(),/无法阅读/);assert.equal(await page.locator('#paper').isVisible(),false);console.log(name,await status.innerText())}
 assert.deepEqual(errors,[]);assert.deepEqual(network,[]);console.log('PASS real offline two-page OFD, text/image canvas pixels, page/zoom/search, PNG and baseline/progressive JPEG, 11 hostile fixtures, no network');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
