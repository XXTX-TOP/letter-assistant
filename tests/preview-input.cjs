// No imports or captured variables. Called in the actual page context by
// Playwright and embedded only in the temporary native WebKit test harness.
'use strict';
async function previewInput({id,label,hidden=false}){
 const field=document.getElementById(id),paper=document.getElementById('sheets');
 field.focus();
 const send=(type,opts={})=>field.dispatchEvent(new InputEvent(type,{bubbles:true,...opts}));
 const value=text=>{field.value=text;field.setSelectionRange(text.length,text.length)};
 const shown=()=>paper.textContent.replace(/\s/g,'');
 const check=(text,where)=>{
  if(!shown().includes(text)||document.activeElement!==field||field.selectionStart!==text.length)
   throw Error(id+' '+where+' stale page or lost focus/selection');
 };
 // Hidden WKWebView deliberately suspends animation frames. Chromium still
 // has to meet the original next-frame assertion. Use a real timer for the
 // same edits in an offscreen view without asking the editor to repaint.
 const frame=hidden?()=>new Promise(resolve=>setTimeout(resolve,100)):()=>new Promise(requestAnimationFrame);
 const before=performance.now();
 for(let i=0;i<12;i++){value(label+'即时'+i);send('input')}
 await frame();check(label+'即时11',hidden?'offscreen update':'next frame');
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
}
if(typeof module!=='undefined')module.exports=previewInput;
