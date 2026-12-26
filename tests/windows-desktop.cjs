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

(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:false,args:['--window-position=0,0']});
 try{
  const page=await browser.newPage({offline:true,viewport:null});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(16000);
  await page.goto(pathToFileURL(process.argv[2]).href);
  await page.waitForSelector('#sheets .paper');
  await page.evaluate(async()=>{await songReady;await document.fonts.ready});
  const cdp=await page.context().newCDPSession(page);
  const {windowId,bounds}=await cdp.send('Browser.getWindowForTarget');
  assert.ok(windowId);
  if(bounds.windowState!=='normal'){
   await cdp.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'normal'}});
  }
  const system=await browser.newBrowserCDPSession();
  const processes=await system.send('SystemInfo.getProcessInfo');
  const pid=processes.processInfo.find(p=>p.type==='browser')?.id;
  assert.ok(Number.isSafeInteger(pid)&&pid>0);
  const receipt=[];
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
   const adjust=async()=>{
    const now=await size();
    const outer=(await cdp.send('Browser.getWindowBounds',{windowId})).bounds;
    const invoke=require('node:child_process').execFileSync;
    invoke('python',['-IB',path.join(__dirname,'windows-size-fixture.py'),String(pid),
     String(outer.width+width-now.width),String(outer.height+height-now.height)],{timeout:7000,stdio:'inherit'});
    await paint();
   };
   const fits=({width:w,height:h})=>Math.abs(w-width)<=1&&Math.abs(h-height)<=1;
   // A framed browser may update the available client area on its first resize.
   // Only compensate the measured frame, never accept a clamped viewport.
   await adjust();
   if(!fits(await size()))await adjust();
   const state=await size();
   const actual=(await cdp.send('Browser.getWindowBounds',{windowId})).bounds;
   console.log('Edge window',JSON.stringify({requested:{width,height},actual,state}));
   assert.equal(actual.windowState,'normal');
   assert.ok(Math.abs(state.width-width)<=1&&Math.abs(state.height-height)<=1,'OS window size did not take effect');
   assert.ok(Math.abs(state.top-state.width)<=1,'top bar does not follow viewport');
   receipt.push({requested:{width,height},actual,state});
   if([795,945,1280].includes(width))
    await page.screenshot({path:path.join(output,'width-'+width+'-'+receipt.length+'.png')});
  };
  try{
   await change({width:1280,height:800});
   await page.fill('#subject','虚拟机窗口缩放复核');
   await page.fill('#body',Array.from({length:32},(_,i)=>(i+1)+'、'+'请核对试验图纸与照片。'.repeat(8)).join('\n'));
   await page.waitForFunction(()=>document.querySelectorAll('.paper').length>1);
   await page.focus('#body');
   await page.keyboard.press('Control+End');
   await page.keyboard.insertText('末次编辑已提交');
   await page.waitForFunction(()=>document.querySelector('#sheets').textContent.includes('末次编辑已提交'));
   await require('./windows-resize.cjs')(page,change);
   assert.deepEqual(errors,[]);
   assert.ok(receipt.length>=7);
   console.log('PASS visible Edge: actual window bounds, toolbar, text, selection, manual and automatic fit');
  }catch(e){
   await page.screenshot({path:path.join(output,'failure.png')}).catch(()=>{});
   throw e;
  }finally{
   writeFileSync(path.join(output,'window.json'),JSON.stringify({source:process.env.GITHUB_SHA,version:browser.version(),receipt},null,2));
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
