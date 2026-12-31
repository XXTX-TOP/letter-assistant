// Keep the existing API for callers in the editor and the document centre.
// Each trusted module uses the same inert DOM import as Home. Capture it
// before any user file opens. The getter has no code, URL or path parameter.
;(()=>{
 'use strict';
 function register(names,sourceId){
  const keys=names.split(' ');
  const source=document.getElementById(sourceId);
  if(!(source instanceof HTMLTemplateElement))throw Error('Missing document tool: '+sourceId);
  const moduleScript=source.content.firstElementChild;
  if(source.content.childElementCount!==1||moduleScript?.localName!=='script'||moduleScript.attributes.length)
   throw Error('Unexpected document tool: '+sourceId);
  source.remove();
  function load(){
   // The modules define their own globals. Clear the entire group's pending
   // accessors first so module-to-module references cannot re-enter the loader.
   for(const key of keys)delete globalThis[key];
   const script=document.importNode(moduleScript,true);
   try{document.body.append(script)}finally{script.remove()}
   for(const key of keys)if(!Object.hasOwn(globalThis,key))throw Error('Document tool unavailable: '+key);
  }
  for(const key of keys){
   if(Object.hasOwn(globalThis,key))throw Error('Duplicate document tool: '+key);
   Object.defineProperty(globalThis,key,{configurable:true,get(){load();return globalThis[key]}});
  }
 }
 /*LETTER_TOOL_GROUPS*/
 let translated=false;
 function translate(...targets){
  if(!translated){
   const locale=globalThis.letterAppLocale?.get?.()?.ui;
   if(!locale||locale==='zh-Hans-CN')return;
   translated=true;
  }
  for(const el of targets)if(el)globalThis.letterWorkbenchLabels.apply(el);
 }
 // Explicit view lifetimes only. Do not observe or scan editor text.
 globalThis.letterWorkbenchRefresh=translate;
 const refresh=()=>translate(...document.querySelectorAll(
  '#laWriting,#laWritingProject,#formatLaunch,#formatProject,#formatOriginal,#batchLaunch,.lc-commands,.tool.laReadTool,'+
  '#laToolbox[open],#laTextReview[open],#formatDialog[open],#letterWordBatch[open],dialog.lt-work[open],dialog.lt-question[open]'));
 document.addEventListener('la-locale-change',refresh);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh,{once:true});
 else refresh();
 document.getElementById('batchLaunch')?.addEventListener('click',()=>letterBatchUI.open());
})();
