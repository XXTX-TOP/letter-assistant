// No editor internals are called to repaint. Check what the right-hand page actually shows.
'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');

(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1420,height:960}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  await page.goto(pathToFileURL(process.argv[2]).href+'#editor');
  await page.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame)});
  const exercise=async(id,label)=>{
   await page.locator('#'+id).focus();
   const data=await page.evaluate(async({id,label})=>{
    const field=document.getElementById(id),paper=document.getElementById('sheets');
    const send=(type,opts={})=>field.dispatchEvent(new InputEvent(type,{bubbles:true,...opts}));
    const value=text=>{field.value=text;field.setSelectionRange(text.length,text.length)};
    const shown=()=>paper.textContent.replace(/\s/g,'');
    const check=(text,where)=>{
     if(!shown().includes(text)||document.activeElement!==field||field.selectionStart!==text.length)
      throw Error(id+' '+where+' stale page or lost focus/selection');
    };
    const frame=()=>new Promise(requestAnimationFrame);
    const changes=new MutationObserver(()=>{});
    changes.observe(document.getElementById('state'),{childList:true});
    const before=performance.now();
    for(let i=0;i<12;i++){value(label+'即时'+i);send('input')}
    const writes=changes.takeRecords().length;
    changes.disconnect();
    if(writes>1||document.getElementById('state').textContent!=='正在暂存…')
     throw Error(id+' stale or repeatedly rewritten save indicator');
    await frame();check(label+'即时11','next frame');
    const burstMs=performance.now()-before;
    field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    value('jia');send('input',{isComposing:true,inputType:'insertCompositionText'});await frame();
    value(label+'甲方');field.dispatchEvent(new CompositionEvent('compositionend',{data:'甲方',bubbles:true}));
    await new Promise(ok=>setTimeout(ok,0));await frame();check(label+'甲方','compositionend');
    if(shown().includes('jia'))throw Error('uncommitted spelling left on paper');
    // Leave and return before the composition repair task runs. Neither
    // focus nor the pending timer may swallow or duplicate this final edit.
    field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    value('zui');send('input',{isComposing:true,inputType:'insertCompositionText'});await frame();
    let repairs=0;
    const countInput=()=>repairs++;
    field.addEventListener('input',countInput);
    try{
     value(label+'最后一字');
     field.dispatchEvent(new CompositionEvent('compositionend',{data:'最后一字',bubbles:true}));
     field.blur();field.focus({preventScroll:true});
     await new Promise(ok=>setTimeout(ok,0));await frame();
     check(label+'最后一字','compositionend and refocus');
     if(repairs!==1)throw Error(id+' unexpected final edit count '+repairs);
    }finally{field.removeEventListener('input',countInput)}
    const saved=window.requestAnimationFrame;
    let waited;
    try{
     window.requestAnimationFrame=()=>0;
     const start=performance.now();
     value(label+'及时刷新');send('input');
     await new Promise(ok=>setTimeout(ok,100));
     waited=performance.now()-start;
     check(label+'及时刷新','delayed animation frame');
    }finally{window.requestAnimationFrame=saved}
    value(label+'粘贴');send('input',{inputType:'insertFromPaste'});await frame();
    check(label+'粘贴','paste');
    value(label+'撤销');send('input',{inputType:'historyUndo'});await frame();check(label+'撤销','undo');
    value(label+'自动更正');field.dispatchEvent(new Event('change',{bubbles:true}));await frame();
    check(label+'自动更正','change');
    return {id,burstMs,fallbackCheckedMs:waited};
   },{id,label});
   console.log('PASS actual offline preview, synthetic events',data);
  };
  await exercise('body','联系函');
  if(await page.isVisible('#railShow'))await page.click('#railShow');
  await page.locator('#quickTypes').getByRole('button',{name:'公告',exact:true}).click();
  await page.locator('#topicName').evaluate(async field=>{
   const frame=()=>new Promise(requestAnimationFrame),paper=document.getElementById('sheets');
   field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
   field.value='hecheng';field.dispatchEvent(new Event('input',{bubbles:true}));await frame();
   if(paper.textContent.includes('hecheng'))throw Error('published uncommitted notice title');
   field.value='验收安排';
   field.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:field.value}));
   await frame();
   if(!paper.textContent.replace(/\s/g,'').includes('关于验收安排的公告'))throw Error('stale notice title');
  });
  await page.fill('#topicName','合成事项');
  await exercise('docBody','公告');
  assert.doesNotMatch(await page.textContent('#sheets'),/联系函自动更正/);
  const table=await page.evaluate(async()=>{
   const frame=()=>new Promise(requestAnimationFrame);
   const fire=(el,type)=>el.dispatchEvent(new Event(type,{bubbles:true}));
   const shown=()=>document.getElementById('sheets').textContent.replace(/\s/g,'');
   if(!projectUI.choose('会议纪要'))throw Error('open minutes');
   document.getElementById('newRow').click();
   const [work,owner]=document.querySelectorAll('#gridRows input');
   const stamp=projectUI.stamp;
   fire(work,'compositionstart');work.value='fucha';fire(work,'input');
   if(projectUI.stamp!==stamp||projectUI.get().rows[0][0]!=='')throw Error('stored partial table text');
   work.value='复查台账';fire(work,'compositionend');fire(work,'input');fire(work,'change');
   owner.value='工程组';fire(owner,'change');
   await frame();
   if(projectUI.stamp!==stamp+2||!shown().includes('复查台账')||!shown().includes('工程组'))
    throw Error('stale table or duplicate edit');
   if(!projectUI.flush()||!projectUI.choose('公告'))throw Error('save or switch failed');
   work.value='旧窗口';fire(work,'change');
   if(!projectUI.choose('会议纪要'))throw Error('reopen minutes');
   await frame();
   if(!shown().includes('复查台账')||shown().includes('旧窗口'))throw Error('stale table after reopen');
   return projectUI.get().rows[0];
  });
  assert.deepEqual(table,['复查台账','工程组','']);
  console.log('PASS table IME commit, change-only, switch and reopen');
  // Real textarea editing transaction and offline preview, plus explicit
  // synthetic IME / async-provider boundary. No real MLX invocation.
  const field=page.locator('#body'),ghost=page.locator('#body+.letterCompletion');
  const type=async(el,text)=>{await el.fill('');await el.focus();await page.keyboard.insertText(text)};
  await page.evaluate(()=>projectUI.choose('工作联系函'));
  await type(field,'烦请贵中心');
  await ghost.waitFor({state:'visible'});
  assert.match(await ghost.innerText(),/协助核实相关情况/);
  assert.equal(await field.inputValue(),'烦请贵中心');
  assert.doesNotMatch(await page.textContent('#sheets'),/协助核实相关情况/);
  const overlay=page.locator('.letterCompletionGhost');
  await field.scrollIntoViewIfNeeded();await overlay.waitFor({state:'visible'});
  assert.equal(await ghost.getAttribute('data-presentation'),'ghost');
  assert.equal(await overlay.textContent(),'协助核实相关情况。');
  assert.equal(await overlay.getAttribute('aria-hidden'),'true');
  assert(await page.evaluate(()=>{
   const field=$('body').getBoundingClientRect(),el=document.querySelector('.letterCompletionGhost'),g=el.getBoundingClientRect();
   return g.left>field.left&&g.right<=field.right&&g.top>=field.top&&g.bottom<=field.bottom&&getComputedStyle(el).pointerEvents==='none';
  }));
  await page.emulateMedia({media:'print'});assert(await overlay.isHidden());
  await page.emulateMedia({media:'screen'});await type(field,'烦请贵中心');await overlay.waitFor({state:'visible'});
  // Native edit event only: the old preview/autosave and the browser's undo
  // should see the accepted suffix, never the unaccepted row.
  await page.keyboard.press('Tab');
  assert.equal(await field.inputValue(),'烦请贵中心协助核实相关情况。');
  await page.waitForFunction(()=>$('sheets').textContent.includes('协助核实相关情况'));
  await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');
  assert.equal(await field.inputValue(),'烦请贵中心');
  await ghost.waitFor({state:'hidden'});
  await type(field,'烦请贵中心');await ghost.waitFor({state:'visible'});
  await page.keyboard.press('Escape');assert(await ghost.isHidden());
  assert.equal(await field.inputValue(),'烦请贵中心');
  await page.keyboard.press('Tab');assert.notEqual(await page.evaluate(()=>document.activeElement.id),'body');
  // Exercise the WebKit-marked body path using synthetic browser events,
  // including a final composition without an independent input event.
  await field.focus();await page.evaluate(()=>{
   window.webkit={messageHandlers:{letterDesktop:{postMessage(){}}}};
   const el=$('body');el.value='';el.setSelectionRange(0,0);
   el.dispatchEvent(new Event('input',{bubbles:true}));
   el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
   el.value='fanqingguizhongxin';el.setSelectionRange(el.value.length,el.value.length);
   el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,inputType:'insertCompositionText'}));
  });
  await page.waitForTimeout(250);assert(await ghost.isHidden());
  await page.evaluate(()=>{
   const el=$('body');el.value='烦请贵中心';el.setSelectionRange(el.value.length,el.value.length);
   el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'烦请贵中心'}));
  });
  await ghost.waitFor({state:'visible'});assert.equal(await field.inputValue(),'烦请贵中心');
  await page.keyboard.press('ArrowLeft');assert(await ghost.isHidden());
  await page.evaluate(()=>{delete window.webkit;projectUI.choose('请示')});
  const body=page.locator('#docBody'),hint=page.locator('#docBody+.letterCompletion');
  await type(body,'妥否，');await hint.waitFor({state:'visible'});
  assert.match(await hint.innerText(),/请批示/);
  await hint.getByRole('button',{name:'采纳当前文字候选'}).click();
  assert.equal(await body.inputValue(),'妥否，请批示。');
  await page.evaluate(()=>projectUI.choose('报告'));
  await type(body,'现将有关情况');await hint.waitFor({state:'visible'});
  assert.match(await hint.innerText(),/报告如下/);
  await page.evaluate(()=>projectUI.choose('公告'));await hint.waitFor({state:'hidden'});
  await type(body,'现将有关事项');await hint.waitFor({state:'visible'});
  assert.match(await hint.innerText(),/通知如下/);
  await page.keyboard.press('Backspace');assert(await hint.isHidden());
  // Deliberately constrain the content width so the suffix is clipped.
  await body.evaluate(e=>{e.style.width='90px'});
  await type(body,'虚构'.repeat(40)+'现将有关事项');await hint.waitFor({state:'visible'});
  assert.equal(await hint.getAttribute('data-presentation'),'strip');assert(await overlay.isHidden());
  await body.evaluate(e=>{e.style.width=''})
  await page.evaluate(()=>{
   window.completionCalls=[];window.completionEnabled=true;
   letterCompletion.registerProvider({enabled:()=>completionEnabled,suggest:(ctx,signal)=>
     new Promise(resolve=>completionCalls.push({ctx,signal,resolve}))});
   // This listener runs after the editor handled the same committed input.
   // Inspect the next timer turn, independent of wall time on the runner.
   window.firstCommitTurn=null;
   function onInput(event){
    if(event.target!==$('docBody')||event.target.value!=='这是虚构的其他表达')return;
    window.removeEventListener('input',onInput);
    setTimeout(()=>{window.firstCommitTurn=completionCalls.length},0);
   }
   window.addEventListener('input',onInput);
  });
  await type(body,'这是虚构的其他表达');
  await page.waitForFunction(()=>firstCommitTurn!==null);
  assert.equal(await page.evaluate(()=>firstCommitTurn),1);
  assert.equal(await page.evaluate(()=>completionCalls.length),1);
  assert.deepEqual(Object.keys(await page.evaluate(()=>completionCalls[0].ctx)).sort(),['kind','prefix']);
  await page.keyboard.insertText('继续');assert(await page.evaluate(()=>completionCalls[0].signal.aborted));
  await page.evaluate(()=>completionCalls[0].resolve('旧建议。'));
  await hint.waitFor({state:'hidden'});await page.waitForFunction(()=>completionCalls.length===2);
  await page.evaluate(()=>completionCalls[1].resolve('安全建议。'));await hint.waitFor({state:'visible'});
  await page.evaluate(()=>{completionEnabled=false;letterCompletion.providerChanged()});
  assert(await hint.isHidden());assert.doesNotMatch(await body.inputValue(),/安全建议/);
  console.log('PASS actual editor phrase completion, native undo, explicit acceptance, synthetic IME and optional provider cancellation');
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
