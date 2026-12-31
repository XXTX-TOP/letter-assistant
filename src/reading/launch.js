// Keep the existing API for callers in the editor and the document centre.
// Each trusted module uses the same inert DOM import as Home. Capture it
// before any user file opens. The getter has no code, URL or path parameter.
;(()=>{
 'use strict';
 // Retain only the inert script and fixed names per getter. Allocate the
 // deletion/validation list on first use, not for every idle tool group.
 function expose(key,moduleScript,names){
  if(Object.hasOwn(globalThis,key))throw Error('Duplicate document tool: '+key);
  Object.defineProperty(globalThis,key,{configurable:true,get(){
   const keys=names?names.split(' '):[key];
   // Clear sibling accessors before running the trusted module.
   for(const name of keys)delete globalThis[name];
   const script=document.importNode(moduleScript,true);
   try{document.body.append(script)}finally{script.remove()}
   for(const name of keys)if(!Object.hasOwn(globalThis,name))throw Error('Document tool unavailable: '+name);
   return globalThis[key];
  }});
 }
 function register(names,sourceId){
  const source=document.getElementById(sourceId);
  if(!(source instanceof HTMLTemplateElement))throw Error('Missing document tool: '+sourceId);
  const moduleScript=source.content.firstElementChild;
  if(source.content.childElementCount!==1||moduleScript?.localName!=='script'||moduleScript.attributes.length)
   throw Error('Unexpected document tool: '+sourceId);
  // The retained script need not keep its parent template fragment alive.
  moduleScript.remove();
  source.remove();
  if(!names.includes(' '))return expose(names,moduleScript);
  for(const key of names.split(' '))expose(key,moduleScript,names);
 }
 /*LETTER_TOOL_GROUPS*/
 let translated=false;
 // Once translated, keep refreshing even when switching back to Chinese.
 function needsLabels(){
  if(translated)return true;
  const locale=globalThis.letterAppLocale?.get?.()?.ui;
  translated=!!locale&&locale!=='zh-Hans-CN';
  return translated;
 }
 function translate(...targets){
  if(!needsLabels())return;
  for(const el of targets)if(el)globalThis.letterWorkbenchLabels.apply(el);
 }
 // Explicit view lifetimes only. Do not observe or scan editor text.
 globalThis.letterWorkbenchRefresh=translate;
 const refresh=()=>needsLabels()&&translate(...document.querySelectorAll(
  '#laWriting,#laWritingProject,#formatLaunch,#formatProject,#formatOriginal,#batchLaunch,.lc-commands,.tool.laReadTool,'+
  '#laToolbox[open],#laTextReview[open],#formatDialog[open],#letterWordBatch[open],dialog.lt-work[open],dialog.lt-question[open]'));
 document.addEventListener('la-locale-change',refresh);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh,{once:true});
 else refresh();
 document.getElementById('batchLaunch')?.addEventListener('click',()=>letterBatchUI.open());
})();
