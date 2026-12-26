// Runs in the existing Windows workflow against its installed, offline editor.
require('./hosted-only.cjs');
const assert=require('node:assert/strict');
module.exports=async function resize(page,resizeViewport=size=>page.setViewportSize(size),sizes={
 manual:[[1000,690],[795,610],[1590,950],[1280,800]],
 narrow:{width:945,height:705},restored:{width:1280,height:800}
}){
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
 for(const [width,height] of sizes.manual){
  await resizeViewport({width,height});
  const state=await geometry();
  assert.deepEqual(state.hits,[],'moved or blocked actions at '+width);
  assert.deepEqual(state.selection,[true,3,7]);
  assert.equal(state.label,manual.label);
  assert.equal(state.width,manual.width);
 }
 await page.evaluate(()=>document.getElementById('fit').click());
 await fit('restore');
 await resizeViewport(sizes.narrow);await fit('resize');
 // A resized inspector or a native scrollbar can change the workspace without window.resize.
 await page.evaluate(()=>document.querySelector('.view').style.width='86%');
 await fit('container-only');
 await page.evaluate(()=>document.querySelector('.view').style.removeProperty('width'));
 await resizeViewport(sizes.restored);await fit('restore split');
 const failed=await testInnerWidth(page);
 if(await testCapture(page))failed.push('capture');
 assert.deepEqual(failed,[],'fit must settle after changing only the inside of the preview');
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
   return {outer:desk.offsetWidth,inner,height:desk.scrollHeight,overflow:desk.scrollHeight>desk.clientHeight,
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
   // Change padding without moving the pane. Then induce overflow by height alone.
   desk.style.paddingRight='32px';await wait();out.padded=read();
   desk.style.paddingRight='';fit.click();await wait();
   const chrome=desk.offsetHeight-desk.clientHeight;
   const setHeight=h=>{desk.style.height=(chrome+Math.floor(h))+'px'};
   // A very tall fixture can give the host document its own scrollbar.
   desk.style.width=out.start.outer+'px';desk.style.flex='none';desk.style.overflowY='auto';
   setHeight(out.bar.height-60);await wait();out.short=read();
   setHeight(out.start.height+60);await wait();out.tall=read();
   // The wide paper would overflow, while fitting around a scrollbar removes it.
   const middle=(out.bar.height+out.start.height)/2;
   setHeight(middle);out.first=read();
   const watch=async()=>{
    let writes=0;
    const changes=new MutationObserver(records=>writes+=records.length);
    for(const node of [desk,document.getElementById('sheets')])changes.observe(node,{attributeFilter:['style']});
    const frames=[];
    try{for(let i=0;i<6;i++){await wait(1);frames.push(read())}}finally{changes.disconnect()}
    return {frames,writes};
   };
   await wait(7);out.edge=await watch();
   // Even the first frame of a small height change must keep the settled fit.
   setHeight(middle+5);out.near=await watch();
   setHeight(out.start.height+60);await wait();out.tallAgain=read();
   desk.style.cssText=original[0];desk.style.overflowY='hidden';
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
 const {start,show,bar,hide,padded,short,tall,first,edge,near,tallAgain,zero,recover,burst,manual,manualBar,manualWide,resizes}=result;
 const boundary=[...edge.frames,...near.frames];
 console.log('INNER-WIDTH bar',JSON.stringify([start,show,bar,hide].map(s=>[s.outer,s.inner,s.target,s.actual])));
 console.log('INNER-WIDTH restore',zero,recover.target,recover.actual,'burst',burst.target,burst.actual,
  'manual',manual.zoom,manualBar.zoom,manualWide.zoom,'window events',resizes);
 console.log('INNER-WIDTH padding',padded.target,padded.actual,'heights',start.height,bar.height,
  'short/tall',short.inner,tall.inner,tallAgain.inner,'boundary',boundary.map(s=>s.inner).join(','),'writes',edge.writes,near.writes);
 console.log('INNER-WIDTH settled paper',edge.frames[0].target,edge.frames[0].actual,near.frames[0].target,near.frames[0].actual);
 assert.equal(resizes,0);
 assert.equal(zero,0);
 assert.ok([start,show,bar,hide].every(s=>s.outer===start.outer&&s.overflow),'fixture must keep a fixed overflowing desk');
 assert.ok(start.inner>show.inner&&bar.inner===show.inner&&hide.inner===start.inner,'expected a real non-overlay scrollbar');
 assert.ok(padded.inner===start.inner&&padded.target<start.target,'padding must change only content width');
 assert.ok(start.height>bar.height&&short.overflow&&!tall.overflow,'expected a natural scroll threshold');
 assert.deepEqual([short.inner,tall.inner,tallAgain.inner],[bar.inner,start.inner,start.inner]);
 assert.ok(boundary.every(s=>s.outer===start.outer)&&first.inner===bar.inner,'threshold must start with an actual scrollbar');
 const frames={start,show,bar,hide,padded,short,tall,tallAgain,recover,burst,edge:edge.frames[0],near:near.frames[0]};
 assert.ok([...Object.values(frames),...boundary,manual,manualBar,manualWide].every(s=>s.selection),'lost editor selection');
 for(const state of [manualBar,manualWide]){
  assert.equal(state.actual,manual.actual);assert.equal(state.zoom,manual.zoom);
 }
 const failed=Object.entries(frames).filter(([,s])=>Math.abs(s.target-s.actual)>=1);
 if([edge,near].some(t=>t.writes||new Set(t.frames.map(s=>[s.inner,s.actual].join('/'))).size>1))failed.push(['scrollbar feedback']);
 return failed.map(([name])=>name);
}

// Exercise the real capture lifecycle without printing a file or invoking a dialog.
async function testCapture(page){
 const capture=await page.evaluate(async()=>{
  const root=document.getElementById('sheets');
  const scale=()=>[root.style.getPropertyValue('--paper-scale'),document.getElementById('zoom').textContent];
  const before=scale();
  // A frame queued just before capture must not fit to the temporary PDF surface.
  window.dispatchEvent(new Event('resize'));
  let dims,during;
  try{
   dims=await beginPDF(true);
   for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
   during=scale();
  }finally{finishPDF(false)}
  return {before,during,after:scale(),dims,expected:[root.childElementCount,595,842]};
 });
 console.log('INNER-WIDTH capture',JSON.stringify(capture));
 assert.deepEqual(capture.dims,capture.expected);
 assert.deepEqual(capture.after,capture.before);
 return capture.before[0]!==capture.during[0]||capture.before[1]!==capture.during[1];
}
