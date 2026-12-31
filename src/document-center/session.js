// The form, document reader and preview are kept in one live editing session.
// This file is evaluated only after the original editor scripts are ready.
(()=>{
 'use strict';
 const router=window.letterDocumentCenter;
 const letter='工作联系函';
 const reading=()=>document.body.classList.contains('reading');
 const button=$('laGoHome');
 function label(){
  const text=globalThis.letterCenterStrings(globalThis.letterAppLocale?.get().ui).returnCenter;
  button.title=text;button.setAttribute('aria-label',text);
 }
 function canHide(){
  return !document.querySelector('dialog[open]')&&!previewSync.imePending&&!pending&&!activeSaves&&
   !wordSession.busy&&!filing.printing&&!filing.pending&&!proofCenter.busy&&!pdfPosition&&
   !document.body.matches('.preparingPrint,.pdfCapture');
 }
 async function finish(){
  previewSync.flush();
  const message=await window.letterFinishWrites();
  return message||wordSession.unsaved;
 }
 function pause(){
  const native=globalThis.letterFormFields?.beginCenter?.();
  globalThis.letterCompletion?.clear?.();
  globalThis.letterPersonal?.cancelReview?.();
  if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
  if(document.documentElement.classList.contains('macOffice'))$('sheets').setAttribute('data-la-resumed','');
  return native;
 }
 function shown(previous){
  label();
  const field=previous?.isConnected&&!previous.disabled?previous:reading()?$('backDraft'):
   projectUI.active?document.querySelector('#docEditor [data-doc="title"]'):$('subject');
  const start=document.activeElement;
  requestAnimationFrame(()=>{
   if(router.state().home)return;
   if(window.letterRegional?.isOpen()){
    // A regional draft is its own modal. Do not restore a native control
    // underneath it when the centre releases the previously frozen view.
    globalThis.letterFormFields?.endCenter?.(null);
    window.letterRegional.focus();
    return;
   }
   const untouched=document.activeElement===start&&!previewSync.imePending;
   if(untouched)field?.focus({preventScroll:true});
   previewSync.flush();
   if(!reading()){
    zoom();
    const forms=globalThis.letterFormFields;
    const resumed=forms?.endCenter?.(untouched&&field===previous?field:null);
    if(untouched&&!resumed)forms?.enterFromCenter?.(field);
   }else globalThis.letterFormFields?.endCenter?.(null);
  });
 }
 function allowForm(){
  if(!ready(true)||window.letterPeers?.guard()||!canHide())return false;
  if(reading()){
   $('backDraft').click();
   if(reading())return false;
  }
  return true;
 }
 function shortcut(name){
  if(![letter,'通知','请示','报告','函'].includes(name)||!projectDocs.catalog.items.has(name)||
     reading()||dispatchHub.active||letterGuide.active||document.querySelector('.tplBox[open]')||
     !allowForm())return false;
  return projectUI.choose(name)===true;
 }
 function create(name){
  if(!allowForm())return false;
  if(!name||name===letter){
   if(!canReplace()||!projectUI.choose(letter))return false;
   clearTimeout(storeTimer);
   // Nothing is written or deleted until the first user edit. The normal
   // pre-write guard preserves the prior slot, including unopened drafts.
   try{unopenedRecovery=!!(localStorage.getItem(KEY)||photoDrafts.active(letter))}
   catch{unopenedRecovery=true}
   revision=0;restore({});$('state').textContent='本机离线处理';
   return true;
  }
  if(!projectDocs.catalog.items.has(name))return false;
  const draft=projectDocs.blank(name);
  if(!projectUI.mayReplace(name,draft.contract?.type))return false;
  return projectUI.choose(name,draft,false,'',null,null,'new');
 }
 // Only reuse the writer of the exact recovery card. An equal title, a
 // history copy or even an equal payload in another slot is not an identity.
 function sameWriter(row,draft,last){
  if(row.kind!==projectUI.kind||row.pinned||projectUI.unwritten||
     (!projectUI.active&&(unopenedRecovery||!revision||savedRevision!==revision||letterWrite)))return false;
  if(row.source==='photo')return photoDrafts.active(row.kind)===row.version&&photoDrafts.ownsPhoto(row.kind,row.version);
  if(row.source!=='recovery'||!last||last.id!==row.id||last.version!==row.version||
     photoDrafts.active(row.kind))return false;
  photoDrafts.checkWriter(row.kind);
  const live=projectUI.active?projectDocs.normalize(projectUI.get()):getDraft();
  return JSON.stringify(live)===JSON.stringify(draft);
 }
 async function open(draft,row,resume){
  const fromReader=reading();
  if(!allowForm()||!draft)return false;
  if(resume&&!fromReader&&sameWriter(row,draft,resume.last))return 'resume';
  const source=row.source==='photo'&&!row.pinned&&photoDrafts.active(row.kind)===row.version?'activePhoto':row.source;
  if(row.kind===letter&&source==='recovery'){
   // Reject reusing this window's older writer baseline after another window
   // has changed that draft. The normal writer still detects later conflicts.
   photoDrafts.checkWriter(letter);
  }
  const opened=await openValidatedDraft(draft,'',source);
  if(opened&&source==='activePhoto')photoDrafts.bindPhoto(row.kind,row.version);
  return opened;
 }
 async function file(f){
  if(!f||!canHide())return false;
  if(/\.region\.json$/i.test(f.name)&&window.letterRegional?.openDraft)
   return openDraftFile(f,()=>router.state().home&&canHide());
  if(/\.json$/i.test(f.name)&&!/\.模板\.json$/i.test(f.name)){
   if(!allowForm())return false;
   return openDraftFile(f);
  }
  if(/\.模板\.json$/i.test(f.name)&&!allowForm())return false;
  return wordSession.open([f]);
 }
 async function readOffer({transfer,size,name}){
  if(!/^[A-F0-9]{8}-(?:[A-F0-9]{4}-){3}[A-F0-9]{12}$/i.test(transfer)||
     !Number.isInteger(size)||size<1||size>120*1024*1024||typeof name!=='string'||!name||/[\/\\\0]/.test(name))throw Error();
  const response=await fetch('letterfile://local/center/'+transfer,{cache:'no-store',credentials:'omit'});
  if(!response.ok)throw Error();
  const blob=await response.blob();
  if(blob.size!==size)throw Error();
  return new File([blob],name,{type:blob.type});
 }
 async function wordBatch(list){
  if(!canHide()||!await wordSession.open(list))return null;
  return wordSession.currentFile;
 }
 function cover(last,images,previous){
  if(reading()||projectUI.unwritten||previewSync.imePending||photoDrafts.busy||
     (!projectUI.active&&(!revision||savedRevision!==revision)))return;
  const kind=projectUI.kind,version=photoDrafts.active(kind);
  const matches=r=>r.kind===kind&&r.source==='photo'&&!r.pinned&&r.version===version;
  if(version){
   if(!photoDrafts.ownsPhoto(kind,version)||images.cached(previous.find(matches)))return;
  }else if(!last||images.cached(last))return;
  const identity=letterIdentity,rev=revision,stamp=projectUI.stamp;
  const paper=$('desk').querySelector('.frame .paper');
  const publish=paper&&images.prepare(paper);
  if(!publish)return;
  return (rows,receipt)=>{
   const same=rows&&receipt===last&&letterIdentity===identity&&rev===revision&&
    stamp===projectUI.stamp&&kind===projectUI.kind&&version===photoDrafts.active(kind);
   if(!same||(version&&!photoDrafts.ownsPhoto(kind,version)))return publish(null);
   publish(version?rows.find(matches):rows.find(r=>
    r.kind===kind&&r.id===last.id&&r.version===last.version&&r.source==='recovery'));
  };
 }
 function setAppearance(mode){
  const choice=Array.from($('themeMenu').children).find(n=>n.dataset.theme===mode);
  if(choice)choice.click();
 }
 label();
 document.addEventListener('la-locale-change',label);
 // Capture the editor as the return target on a mouse click. Keep keyboard activation intact.
 button.addEventListener('mousedown',e=>{if(e.button===0)e.preventDefault()});
 button.addEventListener('click',()=>void router.home());
 router.initialize({shown,canHide,finish,pause,create,shortcut,open,file,wordBatch,readOffer,cover,setAppearance,
  readPhoto:(id,version)=>photoDrafts.read(id,version),digest:filing.digest});
})();
