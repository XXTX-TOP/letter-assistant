// Only display strings are localised. Word's language, proofing settings and document stay separate.
globalThis.letterWordLabels=(()=>{
 'use strict';
 // Source-only previews do not include the catalogue assembled by the packager.
 if(typeof letterLocale==='undefined'||typeof letterLocaleUI==='undefined')return;
 let ui='zh-Hans-CN',bound=false;
 function bind(context,root){
  // Bind once before the pane creates editable controls or changes status text.
  if(bound)return;
  const state=letterLocale.resolveOffice(context,{ui:'auto'});
  ui=state.ui;
  letterLocaleUI.updateLabels(root,ui);
  root.documentElement.lang=ui;
  bound=true;
 }
 function copy(key,previous){
  const value=letterLocale.text(ui,key);
  return value===key?previous:value;
 }
 function title(name){
  return typeof name==='string'?letterLocale.templateName(name,ui,name):'';
 }
 function count(total){
  if(ui==='zh-Hans-CN')return total?'共 '+total+' 个模板':'没有匹配的模板。请换个关键词。';
  return total?copy('office.templates','文书模板')+' · '+letterLocale.formatNumber(total,ui):
   copy('status.noResults','没有匹配的模板。请换个关键词。');
 }
 return Object.freeze({bind,copy,title,count});
})();
