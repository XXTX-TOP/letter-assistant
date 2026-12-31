// Attached on the trusted static page before original editor startup. The
// regional editor can read the language selection synchronously during startup.
Object.assign(window,{letterLocale,letterLocaleUI,letterLocaleCoverage,letterLocaleDocument});
(()=>{
 'use strict';
 const doc=window.document,byID=id=>doc.getElementById(id);
 const l=letterLocale,base='zh-Hans-CN',storeKey='letter.assistant.languages.v1';
 const trigger=byID('laLocaleButton'),dialog=byID('laLocaleDialog');
 const warning=byID('laLocaleProblem'),close=byID('laLocaleClose');
 const aliases=new Map([['常用文书','library.common'],['通知与提示','surface.notices'],
  ['工程与报事','surface.engineering'],['突发事件','surface.incident'],
  ['承接查验汇报','surface.handover'],['集团整改汇报','surface.group']]);
 // Only an unsaved language token crosses the lazy shell boundary, never a draft.
 const session=byID('documentRoot')?.dataset;
 let composing=false,prior=null,unavailable=!!session?.laPendingUi;
 const uiValue=tag=>tag==='auto'?'auto':l.normalize(tag);
 function read(){
  // Existing installations open in the same language as before, even when
  // the host application is set to another language. System matching is opt-in.
  let stored={};
  try{
   stored=JSON.parse(window.localStorage.getItem(storeKey)||'{}')||{};
  }catch{unavailable=true}
  return {
   ui:uiValue(session?.laPendingUi??stored.ui)||base,document:l.normalize(stored.document)||base,
   region:l.regionIds.includes(stored.region)?stored.region:'CN',
   paper:['A4','Letter'].includes(stored.paper)?stored.paper:'auto'
  };
 }
 const snapshot=({ui,document,region,paper})=>Object.freeze({ui,document,region,paper});
 const initial=read();
 let current=snapshot(l.resolve(initial));
 function text(key,fallback='',values={}){
  if(typeof key!=='string')return fallback;
  const result=l.text(current.ui,key,values);
  return result===key?fallback:result;
 }
 function templateName(id,ui=current.ui){
  if(typeof id!=='string')return '';
  const key=aliases.get(id);
  if(key)return l.text(ui,key);
  // A readable legacy ID is already a usable label. Internal adapter IDs
  // are never shown if an optional regional resource isn't present.
  return l.templateName(id,ui,/[\u3400-\u9fff]/u.test(id)?id:'');
 }
 function keywords(id,group){
  return templateName(id)+' '+templateName(group);
 }
 function updatePanel(){
  const title=text('menu.settings','语言与地区');
  dialog.lang=current.ui;
  byID('laLocaleLabel').textContent=title;
  byID('laLocaleTitle').textContent=title;
  trigger.title=title+' · '+l.languageName(current.ui);
  close.setAttribute('aria-label',text('menu.close','关闭'));
  byID('laLocaleHelp').textContent=text('surface.scope','切换界面语言会保留原稿。');
  warning.textContent=unavailable?text('error.storage','设置未保存，当前窗口仍可使用。'):'';
  warning.hidden=!unavailable;
 }
 function changed(state){
  current=snapshot(state);
  const log=globalThis.letterLog?.operation?.('UI_LANGUAGE','web','write');
  // Persist only recognised preference tokens, never document data or a
  // translated label. The explicit "auto" setting must survive a restart.
  try{
   window.localStorage.setItem(storeKey,JSON.stringify({
    ui:state.uiSetting,document:state.document,region:state.region,paper:state.paperSetting
   }));
   unavailable=false;
   log?.ok();
  }catch{unavailable=true;log?.fail('write')}
  if(session){
   if(unavailable)session.laPendingUi=state.uiSetting;
   else delete session.laPendingUi;
  }
  updatePanel();
  chrome.apply();
  doc.dispatchEvent(new CustomEvent('la-locale-change',{detail:current}));
 }
 function busy(){
  return composing||Boolean(typeof previewSync!=='undefined'&&previewSync.imePending);
 }
 function open(){
  if(dialog.open)return true;
  if(busy()||doc.querySelector('dialog[open]'))return false;
  picker();
  const active=doc.activeElement;
  prior=active&&active!==doc.body?active:trigger;
  dialog.showModal();
  return true;
 }
 function dismiss(){
  // A dialog can collapse the DOM selection during its native focus return.
  // Use the current range only for this synchronous close, never the opening range.
  const field=prior;
  const range=typeof field?.setSelectionRange==='function'&&Number.isInteger(field.selectionStart)&&Number.isInteger(field.selectionEnd)
   ?[field.selectionStart,field.selectionEnd,field.selectionDirection]:null;
  const value=range&&field.value;
  dialog.close();
  restore();
  if(range&&field===doc.activeElement&&field.value===value&&
     (field.selectionStart!==range[0]||field.selectionEnd!==range[1]||field.selectionDirection!==range[2])){
   field.setSelectionRange(...range);
  }
 }
 function restore(){
  if(dialog.open)return;
  const field=prior;
  prior=null;
  if(field?.isConnected&&[doc.body,trigger].includes(doc.activeElement)){
   field.focus({preventScroll:true});
  }
 }
 // Resolving an existing language does not require building all four menus.
 // In automatic mode install the languagechange listener from the outset.
 let choices;
 function picker(){
  return choices??=letterLocaleUI.mount(byID('laLocaleChoices'),{initial,onChange:changed});
 }
 if(initial.ui==='auto')picker();
 // Resolve only the diagnostic panel's fixed labels. Keep the persisted
 // event codes, counters, filter values and evidence language independent.
 let journalKeys;
 function journalLabel(label,values){
  if(typeof label!=='string')return label;
  if(current.ui===base)return values?label.replace(/\{([A-Za-z]+)\}/gu,(token,k)=>
   Object.prototype.hasOwnProperty.call(values,k)?String(values[k]):token):label;
  if(!journalKeys)journalKeys=letterLocaleResources.journalKeys();
  return text(journalKeys.get(label),label,values);
 }
 const api=Object.freeze({get:()=>current,open,refreshTitle:()=>chrome.applyTitle(),setUI:tag=>picker().setUI(tag),text,templateName,keywords,journalLabel,
  meter:(id,raw)=>chrome.meter(id,raw),hasStatus:(el,raw)=>chrome.hasStatus(el,raw),
  draftNotice:(node,note)=>chrome.draftNotice(node,note)});
 const chrome=bindLocaleChrome(doc,letterLocaleResources,api);
 Object.defineProperty(window,'letterAppLocale',{value:api});
 doc.addEventListener('compositionstart',()=>{composing=true},true);
 doc.addEventListener('compositionend',()=>{composing=false},true);
 trigger.addEventListener('mousedown',e=>e.preventDefault());
 trigger.addEventListener('click',open);
 close.addEventListener('click',dismiss);
 dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
 dialog.addEventListener('close',restore);
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 updatePanel();
 if(!doc.readyState||doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',chrome.start,{once:true});
 else queueMicrotask(chrome.start);
})();
