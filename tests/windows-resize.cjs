// Runs in the existing Windows workflow against its installed, offline editor.
require('./hosted-only.cjs');
const assert=require('node:assert/strict');
module.exports=async function resize(page){
 const snapshot=await page.evaluate(()=>{
  const body=document.getElementById('body');
  body.focus({preventScroll:true});body.setSelectionRange(3,7);
  return [body.value,document.getElementById('sheets').textContent,document.querySelectorAll('.paper').length];
 });
 const settle=()=>page.evaluate(async()=>{
  for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
 });
 const geometry=async()=>{
  await settle();
  return page.evaluate(()=>{
   const desk=document.getElementById('desk'),paper=document.querySelector('.paper');
   const style=getComputedStyle(desk);
   const target=Math.min(1.14*paper.offsetWidth,desk.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-2);
   const hits=['export','fit','less','plus'].filter(id=>{
    const btn=document.getElementById(id),r=btn.getBoundingClientRect();
    return r.width<1||r.left<0||r.right>innerWidth+0.5||!btn.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   });
   const body=document.getElementById('body');
   return {target,width:paper.getBoundingClientRect().width,label:document.getElementById('zoom').textContent,hits,
    selection:[document.activeElement===body,body.selectionStart,body.selectionEnd]};
  });
 };
 const fit=async description=>{
  const state=await geometry();
  assert.deepEqual(state.hits,[],description+' unreachable actions');
  assert.deepEqual(state.selection,[true,3,7],description+' changed selection');
  assert.ok(Math.abs(state.width-state.target)<1,description+' fit '+JSON.stringify(state));
 };
 await page.evaluate(()=>document.getElementById('plus').click());
 const manual=await geometry();
 for(const [width,height] of [[1000,690],[795,610],[1590,950],[1280,800]]){
  await page.setViewportSize({width,height});
  const state=await geometry();
  assert.deepEqual(state.hits,[],'moved or blocked actions at '+width);
  assert.deepEqual(state.selection,[true,3,7]);
  assert.equal(state.label,manual.label);
  assert.equal(state.width,manual.width);
 }
 await page.evaluate(()=>document.getElementById('fit').click());
 await fit('restore');
 await page.setViewportSize({width:945,height:705});await fit('resize');
 // A resized inspector or a native scrollbar can change the workspace without window.resize.
 await page.evaluate(()=>document.querySelector('.view').style.width='86%');
 await fit('container-only');
 await page.evaluate(()=>document.querySelector('.view').style.removeProperty('width'));
 await page.setViewportSize({width:1280,height:800});await fit('restore split');
 await testInnerWidth(page);
 assert.deepEqual(await page.evaluate(()=>[document.getElementById('body').value,
  document.getElementById('sheets').textContent,document.querySelectorAll('.paper').length]),snapshot);
 console.log('PASS Edge editor after resize: button hits, fit, manual zoom, selection, content and A4 count');
};

async function testInnerWidth(page){
 const result=await page.evaluate(async()=>{
  const desk=document.getElementById('desk'),view=desk.closest('.view'),body=document.getElementById('body');
  const paper=desk.querySelector('.paper'),fit=document.getElementById('fit');
  const sheet=document.createElement('style');
  sheet.textContent='#desk{scrollbar-width:auto!important}#desk::-webkit-scrollbar{width:19px;height:16px}';
  const original=[desk.style.cssText,view.style.cssText];
  const wait=async(n=5)=>{for(let i=0;i<n;i++)await new Promise(requestAnimationFrame)};
  const out={};
  let resizes=0;
  const resized=()=>resizes++;
  const read=()=>{
   const css=getComputedStyle(desk);
   const inner=desk.clientWidth;
   return {outer:desk.offsetWidth,inner,overflow:desk.scrollHeight>desk.clientHeight,
    target:Math.min(paper.offsetWidth*1.14,inner-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-2),
    actual:+paper.getBoundingClientRect().width.toFixed(2),zoom:document.getElementById('zoom').textContent,
    selection:document.activeElement===body&&body.selectionStart===3&&body.selectionEnd===7};
  };
  try{
   document.head.append(sheet);
   desk.style.overflowY='hidden';fit.click();await wait();
   window.addEventListener('resize',resized);
   out.start=read();
   // Do not click Fit or dispatch resize across either transition.
   desk.style.overflowY='auto';await wait();out.show=read();
   fit.click();await wait();out.bar=read();
   desk.style.overflowY='hidden';await wait();out.hide=read();
   fit.click();await wait();
   desk.style.display='none';await wait();out.zero=desk.clientWidth;
   view.style.width='72%';desk.style.display='';await wait();out.recover=read();
   for(const percent of [94,78,95,84,91,70,87,80]){
    view.style.width=percent+'%';await wait(1);
   }
   await wait();out.burst=read();
   document.getElementById('plus').click();await wait();out.manual=read();
   desk.style.overflowY='auto';await wait();out.manualBar=read();
   desk.style.overflowY='hidden';view.style.width='95%';await wait();out.manualWide=read();
   out.resizes=resizes;
   return out;
  }finally{
   window.removeEventListener('resize',resized);
   desk.style.cssText=original[0];view.style.cssText=original[1];sheet.remove();fit.click();await wait();
  }
 });
 const {start,show,bar,hide,zero,recover,burst,manual,manualBar,manualWide,resizes}=result;
 console.log('INNER-WIDTH bar',JSON.stringify([start,show,bar,hide].map(s=>[s.outer,s.inner,s.target,s.actual])));
 console.log('INNER-WIDTH restore',zero,recover.target,recover.actual,'burst',burst.target,burst.actual,
  'manual',manual.zoom,manualBar.zoom,manualWide.zoom,'window events',resizes);
 assert.equal(resizes,0);
 assert.equal(zero,0);
 assert.ok([start,show,bar,hide].every(s=>s.outer===start.outer&&s.overflow),'fixture must keep a fixed overflowing desk');
 assert.ok(start.inner>show.inner&&bar.inner===show.inner&&hide.inner===start.inner,'expected a real non-overlay scrollbar');
 assert.ok([start,show,bar,hide,recover,burst,manual,manualBar,manualWide].every(s=>s.selection),'lost editor selection');
 for(const state of [manualBar,manualWide]){
  assert.equal(state.actual,manual.actual);assert.equal(state.zoom,manual.zoom);
 }
 const failed=Object.entries({start,show,bar,hide,recover,burst}).filter(([,s])=>Math.abs(s.target-s.actual)>=1);
 assert.deepEqual(failed.map(([name])=>name),[],'stale fit after changing only the inside of the preview');
}
