// Keep the editor responsive without initialising proofreading or its dialogs.
;(()=>{
 'use strict';
 for(const [anchor,name] of [['formatLaunch','laWriting'],['formatProject','laWritingProject']]){
  const owner=document.getElementById(anchor);if(!owner)continue;
  const b=document.createElement('button');
  b.type='button';b.textContent='文书工具';b.className='link lt-trigger';
  b.onclick=()=>globalThis.letterWritingTools.open();
  b.id=name;b.setAttribute('aria-haspopup','dialog');owner.after(b);
 }
 // Starting at Home must never force the hidden editor to measure its pages.
 function mount(){
  if(document.body.classList.contains('laHome'))return;
  observer.disconnect();
  letterSpread.mount();
 }
 const observer=new MutationObserver(mount);
 observer.observe(document.body,{attributes:true,attributeFilter:['class']});
 requestAnimationFrame(mount);
})();
