'use strict';
// One synthetic file, including the home -> resume transition used by the Mac host.
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_FOR_TEST?
  {executablePath:process.env.CHROMIUM_FOR_TEST}:{channel:'chrome'});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1320,height:810}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(6500);
  page.on('dialog',d=>d.accept());
  await page.goto(pathToFileURL(path.resolve('dist/LetterAssistant.html')).href+'#editor');
  const pages=await page.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   const body=Array.from({length:192},(_,i)=>'第'+(i+1)+'项，请核对设备台账与工作记录。').join('\n');
   restore({template:'november',subject:'关于台账复查的函',body,closing:'特此函达。',
    to:'示例单位',org:'示例物业服务有限公司',branch:'示例分公司',date:'2026-01-02',seq:'003',embed:false});
   render();
   document.documentElement.classList.add('macOffice');
   return $('sheets').children.length;
  });
  assert.ok(pages>=8,'fixture must have both visible and skipped middle pages');
  await page.locator('#laGoHome').evaluate(el=>el.click());
  await page.locator('[data-lc-action="resume"]').first().click();
  await page.waitForFunction(()=>!document.body.classList.contains('laHome'));
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const result=await page.evaluate(()=>{
   const sheets=$('sheets'),frames=sheets.children,desk=$('desk'),m=model();
   const go=index=>{
    desk.scrollTop=index*(frames[0].offsetHeight+22);
    countPages();
    return [2,frames.length-3].map(i=>getComputedStyle(frames[i]).contentVisibility);
   };
   const first=go(2),last=go(frames.length-3);
   const frame=frames[2],paper=frame.querySelector('.paper');
   // Model the missing width WebKit reports on a skipped page only.
   const width=paper.offsetWidth;
   Object.defineProperty(paper,'offsetWidth',{configurable:true,get(){
    return getComputedStyle(frame).contentVisibility==='auto'?0:width;
   }});
   const issues=reviewLayout(m);
   Object.defineProperty(paper,'offsetWidth',{configurable:true,value:0});
   const rejects=reviewLayout(m).includes('页面尺寸异常');
   delete paper.offsetWidth;
   let nested=false,threw=false;
   try{
    withMeasuredSheets(()=>{
     reviewLayout(m);
     nested=sheets.classList.contains('measuringProof');
     throw Error('fixture');
    });
   }catch(e){threw=e.message==='fixture'}
   return {first,last,issues,rejects,nested,threw,restored:!sheets.classList.contains('measuringProof'),
    count:frames.length,unchanged:$('body').value===m.body.join('\n')};
  });
  assert.deepEqual(result,{first:['visible','auto'],last:['auto','visible'],issues:[],rejects:true,
   nested:true,threw:true,restored:true,count:pages,unchanged:true});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(result));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
