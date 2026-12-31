'use strict';
// Use the two user-visible actions. Do not set a hash, call restore() here
// or bypass the Linux package's own first-open draft recovery checks.
async function select({subject='',historical=false}={}){
 const until=performance.now()+14000;
 const wait=async query=>{
  for(;;){
   const out=query();
   if(out)return out;
   if(performance.now()>=until)throw Error('Linux document centre did not finish a selected route');
   await new Promise(resolve=>setTimeout(resolve,32));
  }
 };
 const center=document.getElementById('documentRoot');
 if(!center&&historical&&document.getElementById('body'))return 'legacy';
 if(!center||document.getElementById('body'))throw Error('Expected the unloaded document centre');
 const locate=selector=>{
  const el=center.querySelector(selector);
  return el&&!el.disabled&&el.getClientRects().length?el:null;
 };
 await wait(()=>locate('.la-center[aria-busy="false"]'));
 if(subject){
  const matches=[...center.querySelectorAll('[data-lc-row^="r-"]')].filter(
   row=>row.querySelector('bdi.lc-file')?.textContent===subject);
  if(matches.length!==1)throw Error('Expected a single matching saved letter');
  const open=matches[0].querySelector('[data-lc-action="open"]');
  if(!open||open.disabled||!open.getClientRects().length)throw Error('Saved letter is not available');
  open.click();
 }else{
  (await wait(()=>locate('[data-lc-action="new"]'))).click();
  (await wait(()=>locate('dialog[open] [data-lc-template=""]'))).click();
 }
 await wait(()=>center.hidden&&document.querySelector('#body')?.getClientRects().length&&
  (!subject||document.querySelector('#subject')?.value===subject));
 return subject?'reopen':'new';
}
async function enter(wc,subject=''){
 if(wc.getURL()!=='letterapp://editor/index.html')throw Error('Unexpected installed page');
 const selection={subject,historical:!!process.env.LETTER_LINUX_TAG};
 const result=await wc.executeJavaScript('('+select.toString()+')('+JSON.stringify(selection)+')',true);
 if(result!==(subject?'reopen':'new')&&!(selection.historical&&result==='legacy'))
  throw Error('Unexpected editor launch state');
 console.log('PASS installed entry route',result);
}
module.exports={select,enter};
