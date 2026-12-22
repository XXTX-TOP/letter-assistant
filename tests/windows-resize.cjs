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
 assert.deepEqual(await page.evaluate(()=>[document.getElementById('body').value,
  document.getElementById('sheets').textContent,document.querySelectorAll('.paper').length]),snapshot);
 console.log('PASS Edge editor after resize: button hits, fit, manual zoom, selection, content and A4 count');
};
