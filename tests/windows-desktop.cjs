// Use a visible top-level window on an isolated Windows runner. No personal profile.
'use strict';
require('./hosted-only.cjs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {mkdirSync,writeFileSync}=require('node:fs');
const path=require('node:path');
assert.equal(process.platform,'win32');
const output=path.join(process.env.RUNNER_TEMP,'edge-window');
mkdirSync(output,{recursive:true});
const wide=process.argv[3]==='wide';
const label=wide?'wide':'native';

(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:false,args:[
  '--window-position=0,0',...(wide?['--force-device-scale-factor=0.5']:[])]});
 try{
  const page=await browser.newPage({offline:true,viewport:null});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(16000);
  await page.goto(pathToFileURL(process.argv[2]).href+'#editor');
  await page.waitForSelector('#sheets .paper');
  await page.evaluate(async()=>{await songReady;await document.fonts.ready});
  const cdp=await page.context().newCDPSession(page);
  const {windowId,bounds}=await cdp.send('Browser.getWindowForTarget');
  assert.ok(windowId);
  if(bounds.windowState!=='normal'){
   await cdp.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'normal'}});
  }
  const receipt=[];
  const desktop=await page.evaluate(()=>({w:screen.width,h:screen.height,dpr:devicePixelRatio}));
  console.log('VM desktop',label,desktop);
  assert.equal(desktop.dpr,wide?0.5:1);
  const size=()=>page.evaluate(()=>({width:innerWidth,height:innerHeight,
   paper:document.querySelector('.paper').getBoundingClientRect().width,
   top:document.querySelector('.top').getBoundingClientRect().width,
   zoom:document.querySelector('#zoom').textContent}));
  const paint=async()=>{
   await page.evaluate(async()=>{for(let i=0;i<4;i++)await new Promise(requestAnimationFrame)});
  };
  const change=async({width,height})=>{
   // Frame/border sizes depend on the VM. Compute the delta from the live
   // top-level window, leaving the browser's own resize and layout path intact.
   for(let attempt=0;attempt<2;attempt++){
    const a=await size();
    const b=(await cdp.send('Browser.getWindowBounds',{windowId})).bounds;
    const target={left:0,top:0,width:b.width+width-a.width,height:b.height+height-a.height};
    await cdp.send('Browser.setWindowBounds',{windowId,bounds:target});
    await paint();
    const now=await size();
    if(Math.abs(now.width-width)<=1 && Math.abs(now.height-height)<=1)break;
   }
   const state=await size();
   const actual=(await cdp.send('Browser.getWindowBounds',{windowId})).bounds;
   console.log('Edge window',JSON.stringify({requested:{width,height},actual,state}));
   assert.equal(actual.windowState,'normal');
   assert.ok(Math.abs(state.width-width)<=1&&Math.abs(state.height-height)<=1,'OS window size did not take effect');
   assert.ok(Math.abs(state.top-state.width)<=1,'top bar does not follow viewport');
   receipt.push({requested:{width,height},actual,state});
   if([795,945,1280,1000].includes(width))
    await page.screenshot({path:path.join(output,'width-'+width+'-'+receipt.length+'.png')});
  };
  try{
   await change(wide?{width:1280,height:800}:{width:980,height:640});
   await page.fill('#subject','虚拟机窗口缩放复核');
   await page.fill('#body',Array.from({length:32},(_,i)=>(i+1)+'、'+'请核对试验图纸与照片。'.repeat(8)).join('\n'));
   await page.waitForFunction(()=>document.querySelectorAll('.paper').length>1);
   await page.focus('#body');
   await page.keyboard.press('Control+End');
   await page.keyboard.insertText('末次编辑已提交');
   await page.waitForFunction(()=>document.querySelector('#sheets').textContent.includes('末次编辑已提交'));
   if(wide){
    await require('./windows-resize.cjs')(page,change);
   }else{
    // VM display is 1024x768. Cover both sides of the 900 and 975 CSS
    // breakpoints at 100% and check all original dimensions in the wide lane.
    await require('./windows-resize.cjs')(page,change,{
     manual:[[1000,664],[795,610],[912,635],[985,660]],
     narrow:{width:945,height:632}, restored:{width:1000,height:665}
    });
   }
   assert.deepEqual(errors,[]);
   assert.ok(receipt.length>=7);
   console.log('PASS visible Edge: actual window bounds, toolbar, text, selection, manual and automatic fit');
  }catch(e){
   await page.screenshot({path:path.join(output,'failure.png')}).catch(()=>{});
   throw e;
  }finally{
   writeFileSync(path.join(output,'window.json'),JSON.stringify({source:process.env.GITHUB_SHA,version:browser.version(),desktop,receipt},null,2));
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
