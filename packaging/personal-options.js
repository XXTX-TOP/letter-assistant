// Loaded only by the private, signed preview via its trusted main document.
// No IPC accepting document text, no external requests and no draft data here.
;(()=>{
 'use strict';
 if(location.protocol!=='file:' || globalThis!==globalThis.top || globalThis.letterPersonal)return;
 const prefix='letter.personal.v1.',keys=['save','restore','review','log','explore'];
 const flags=Object.create(null);
 const storage=(()=>{try{return globalThis.localStorage}catch{return null}})();
 function read(key){
  try{
   if(!storage)return false;
   const v=storage.getItem(prefix+key);
   return v===null||v==='1';
  }catch{return false}
 }
 for(const key of keys)flags[key]=read(key);
 let timer=0,liveEdit=0,learn=null;
 const clearWarning=()=>{document.getElementById('letterLiveRule')?.remove()};
 function cancelReview(){
  ++liveEdit;clearTimeout(timer);timer=0;clearWarning();
 }
 // Never call the interactive/export validator. Reuse its read-only rule set.
 // Pause while marked text, print mode or an open/import operation owns the editor.
 function queueReview(){
  cancelReview();
  if(!flags.review||document.hidden)return;
  const ticket=liveEdit;
  const show=()=>{
   if(ticket!==liveEdit||!flags.review||document.hidden)return;
   try{
    if(pending||activeSaves||document.body.matches('.reading,.preparingPrint')||
       filing.printing||document.querySelector('dialog[open]'))return;
    const project=projectUI.active;
    const d=project?projectUI.get():getDraft();
    const model=project?projectDocs.model(projectDocs.normalize(d)):letterModel(d);
    const issues=documentCheck.review(d,model);
    if(!issues?.length||ticket!==liveEdit)return;
    const anchor=document.getElementById('report');
    if(!anchor||!anchor.hidden)return;
    const tip=document.createElement('div');
    tip.id='letterLiveRule';tip.role='status';
    tip.style.cssText='margin:4px 0 8px;padding:7px 10px;border-radius:6px;background:rgba(215,143,10,.11);font-size:13px;line-height:1.45;overflow-wrap:anywhere';
    tip.textContent='检查提醒 · '+issues[0].label+(issues.length>1?'  另有 '+(issues.length-1)+' 项，可点检查查看。':'');
    anchor.after(tip);
   }catch{} // Unfinished drafts must never block input or alter export checks.
  };
  timer=setTimeout(()=>{
   if(ticket!==liveEdit)return;
   if(typeof requestIdleCallback==='function')requestIdleCallback(show,{timeout:1000});else show();
  },500);
 }
 // The legacy learning store already validates every public ID, count and version.
 // Install a one-way first-visit marker so quota recovery cannot re-enable it.
 function bindLearning(api,explicit){
  if(learn)return;
  learn=api;
  try{
   if(!storage||storage.getItem(prefix+'initialized')!==null)return;
   storage.setItem(prefix+'initialized','1');
   if(!explicit)api.setEnabled(true);
  }catch{}
 }
 function snapshot(){
  return {...flags,learning:learn?.enabled()===true,available:!!storage,
          learningAvailable:learn?.available()===true};
 }
 function apply(key,value){
  if(typeof value!=='boolean')return false;
  if(key==='learning')return learn?.setEnabled(value)===true;
  if(!keys.includes(key)||!storage)return false;
  // Never record a change to logging itself, the key or the user's choice.
  const log=key==='log'?null:globalThis.letterLog?.operation?.('PREVIEW_PREF','mac','write');
  try{
   storage.setItem(prefix+key,value?'1':'0');
   if(read(key)!==value){log?.fail('write');return false}
  }catch{log?.fail('write');return false}
  log?.ok();
  flags[key]=value;
  if(key==='log'&&!value)globalThis.letterLog?.configure(0);
  if(key==='explore')globalThis.letterFormFields?.applyExplore(value);
  if(key==='review')queueReview();
  if(key==='save') {
   clearTimeout(storeTimer);projectUI.cancelPendingSave?.();
   if(value){if(revision)remember();projectUI.flush()}
   else if((revision&&savedRevision!==revision)||projectUI.unwritten)showPendingDraft();
  }
  return true;
 }
 Object.defineProperty(globalThis,'letterPersonal',{value:Object.freeze({
  enabled:key=>flags[key]===true,apply,snapshot,bindLearning,cancelReview,queueReview
 })});
 document.addEventListener('compositionstart',cancelReview,true);
 globalThis.addEventListener('beforeprint',cancelReview);
 globalThis.addEventListener('pagehide',cancelReview);
 document.addEventListener('DOMContentLoaded',()=>{
  const style=document.createElement('style');
  style.textContent='@media print{#letterLiveRule{display:none!important}}body.preparingPrint #letterLiveRule,body.reading #letterLiveRule{display:none!important}';
  document.head.append(style);
 },{once:true});
})();
