'use strict';
require('../hosted-only.cjs');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{resolve}=require('node:path');
const {observe}=require('./preview-attribution.cjs');
// Real Chromium editing transactions in the actual bundled editor. No file
// dialogs, user profiles, installed IMEs, private fonts or machine content.
// The compositor sends PNG frames for the pixel run only. Retain no images.
// Use an independent, untapped run for timings without screencast overhead.
async function keyboard(browser,mode,round,count,capture){
 const page=await browser.newPage({offline:true,viewport:{width:1380,height:900},deviceScaleFactor:1});
 const cdp=await page.context().newCDPSession(page);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.name));
 page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected HTTP')});
 await page.addInitScript(observe,{disable:mode.endsWith('-off'),trace:capture});
 const dir=mode.replace('-off','');
 await page.goto(pathToFileURL(resolve(dir,'dist/LetterAssistant.html')).href+'#editor');
 await page.waitForSelector('.paper');
 const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))));
 const state=await page.evaluate(async()=>{
  if(typeof letterDocumentCore!=='undefined')await letterDocumentCore.prepare();
  const frame=()=>new Promise(requestAnimationFrame);
  const root=$('sheets'),input=$('body'),desk=$('desk');
  const rows=Array.from({length:2770},(_,i)=>String(i+1).padStart(4,'0')+'项请核实现场情况。');
  restore({subject:'关于核对现场情况的函',body:rows.join('\n')});
  await document.fonts.ready;await frame();
  const papers=[...root.querySelectorAll('.paper')];
  if(papers.length!==100)throw Error('fixture length');
  const paragraphs=[...papers[79].querySelectorAll('[data-offset]')];
  const selected=paragraphs[Math.floor(paragraphs.length/2)],start=Number(selected.dataset.offset)+7;
  input.focus({preventScroll:true});
  desk.scrollTop+=selected.getBoundingClientRect().top-desk.getBoundingClientRect().top-desk.clientHeight/2;
  const original=input.value;
  input.setSelectionRange(start,start+1);await frame();await frame();
  const rect=selected.getBoundingClientRect();
  if(rect.top<0||rect.bottom>innerHeight||rect.left<0||rect.right>innerWidth||!rect.width)throw Error('paragraph not in view');
  const crop=[Math.ceil(rect.left),Math.ceil(rect.top),Math.floor(rect.width)-1,Math.floor(rect.height)-1];
  let tick,expected;
  const times=[];
  input.addEventListener('beforeinput',e=>{
   if(!expected)return;
   if(!e.isTrusted||e.inputType!=='insertText'||e.data!==expected)throw Error('not committed input');
   tick={start:performance.now()};
   times.push(tick);
  });
  input.addEventListener('input',e=>{
   if(!expected)return;
   if(!e.isTrusted||!tick||e.data!==expected||e.isComposing)throw Error('unexpected edit');
   tick.event=performance.now();
   requestAnimationFrame(()=>{if(tick)tick.frame=performance.now()});
  });
  const changes=new MutationObserver(()=>{
   if(tick&&selected.firstChild.data[7]===expected&&!tick.dom)tick.dom=performance.now();
  });
  changes.observe(selected,{characterData:true,subtree:true,childList:true});
  globalThis.__drive={
   select(c){input.setSelectionRange(start,start+1);expected=c;tick=null},
   check(){
    if(!tick?.dom||!tick.frame||selected.textContent[7]!==expected||getDraft().body!==input.value||
       input.value!==original.slice(0,start)+expected+original.slice(start+1)||
       papers.some((p,i)=>root.children[i].firstElementChild!==p))throw Error('inconsistent page 80');
    expected=null;tick=null;
   },
   report(){return times},
   verifyUndo(previous){
    if(input.value!==original.slice(0,start)+previous+original.slice(start+1)||
       selected.textContent[7]!==previous||getDraft().body!==input.value)throw Error('undo on page 80');
    const markup=root.innerHTML;
    restore(getDraft());
    if(markup!==root.innerHTML)throw Error('unequal cold render');
   }
  };
  return {crop,origin:performance.timeOrigin,width:innerWidth,height:innerHeight,abi:__abi};
 });
 const frames=[];
 if(capture){
  cdp.on('Page.screencastFrame',event=>{
   cdp.send('Page.screencastFrameAck',{sessionId:event.sessionId}).catch(()=>{});
   if(frames.length<140)frames.push([1000*event.metadata.timestamp-state.origin,event.data]);
  });
  await cdp.send('Page.startScreencast',{format:'png',everyNthFrame:1,maxWidth:1380,maxHeight:900});
  await frame();await frame();
 }
 const sequence='计划核查整改清单消防水泵运行记录客梯维保情况反馈';
 let phase=0;
 for(const c of sequence.slice(0,count)){
  await page.evaluate(c=>__drive.select(c),c);
  const delay=[0,4,8,12][(phase++ + round)%4];
  if(delay)await page.waitForTimeout(delay);
  await page.keyboard.insertText(c);
  await frame();
  await page.evaluate(()=>__drive.check());
 }
 if(capture){
  await frame();await frame();
  await cdp.send('Page.stopScreencast');
 }
 const {times,abi}=await page.evaluate(()=>({times:__drive.report(),abi:__abi}));
 assert.equal(times.length,count);
 await page.keyboard.press('Control+z');
 await frame();
 await page.evaluate(previous=>__drive.verifyUndo(previous),sequence[count-2]);
 assert.deepEqual(errors,[]);
 const numbers=times.map(t=>['start','event','dom','frame'].map(key=>Math.round(1000*(key==='start'?t.start:t[key]-t.start))));
 console.log('KEYS '+JSON.stringify({mode,round,capture,numbers,crop:state.crop,abi,undo:true}));
 if(capture){
  // Compare just the visible 80th-page line, not the caret in the editor,
  // compositor timestamps, toolbar, scrollbars or async UI.
  const pixelSeries=await page.evaluate(async({frames,crop,width,height})=>{
   const [x,y,w,h]=crop;
   const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext('2d',{willReadFrequently:true});
   let prev=null;const updates=[];
   for(const [ts,data] of frames){
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    const b=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    if(b.width!==width||b.height!==height)throw Error('unexpected screencast scale');
    ctx.drawImage(b,x,y,w,h,0,0,w,h);b.close();
    const pix=ctx.getImageData(0,0,w,h).data;
    let n=0;
    if(prev)for(let i=0;i<pix.length;i+=4)if(Math.abs(prev[i]-pix[i])>8)n++;
    if(!prev||n>0)updates.push([ts,n]);
    prev=pix;
   }
   return updates;
  },{frames,crop:state.crop,width:state.width,height:state.height});
  frames.length=0;
  const pixels=times.map((t,i)=>{
   const match=pixelSeries.filter(([ts,n])=>n>0&&ts>=t.dom&&ts<(times[i+1]?.start??Infinity));
   return match.length===1?Math.round(1000*(match[0][0]-t.start)):null;
  });
  console.log('PIXEL '+JSON.stringify({mode,round,pixels,pixelSeries}));
 }
 if(mode==='fixed'||mode==='joint'){
  const touch=await page.evaluate(async()=>{
   await letterDocumentCore.prepare();
   const before=structuredClone(__abi),body='甲 𠀀'.repeat(1024);
   const chars=northLayout.characters(body),lines=northLayout.title('物业服务'.repeat(16),{width:7840});
   return {before,after:__abi,chars,lines:lines.map(l=>l.length)};
  });
  console.log('BOUNDARY '+JSON.stringify({mode,round,...touch}));
  assert.equal(touch.chars,2048);
  assert.ok(touch.lines.length>1);
  assert.equal(touch.after.calls.characters.n,1);
 }
 await page.context().close();
}
(async()=>{
 const modes=['stable','joint','fixed'];
 const limit=Number(process.argv[2]||3),bad=[];
 for(let round=0;round<limit;round++){
  const order=modes.map((_,i)=>modes[(round+(i%2?(i+1)/2:modes.length-i/2))%modes.length]);
  if(round>=3)order.reverse();
  for(const mode of order){
   const browser=await chromium.launch({channel:'chrome',headless:true});
   if(!round)console.log('CHROME '+browser.version());
   try{await keyboard(browser,mode,round,24,true)}
   catch(e){console.error('INVALID',mode,round,e.message.slice(0,240));bad.push([mode,round])}
   finally{await browser.close()}
  }
 }
 assert.deepEqual(bad,[]);
})().catch(e=>{console.error(e);process.exitCode=1});
