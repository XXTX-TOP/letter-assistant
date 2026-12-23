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
  await page.goto(pathToFileURL(process.argv[2]).href);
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
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
