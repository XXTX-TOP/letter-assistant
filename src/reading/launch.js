// Keep the existing API for callers in the editor and the document centre.
// Registering names is cheap. A production click evaluates one factory once.
;(()=>{
 'use strict';
 function register(names,install){
  const keys=names.split(' ');
  function load(){
   // The modules define their own globals. Clear the entire group's pending
   // accessors first so module-to-module references cannot re-enter the loader.
   for(const key of keys)delete globalThis[key];
   install();
   for(const key of keys)if(!Object.hasOwn(globalThis,key))throw Error('Document tool unavailable: '+key);
  }
  for(const key of keys){
   if(Object.hasOwn(globalThis,key))throw Error('Duplicate document tool: '+key);
   Object.defineProperty(globalThis,key,{configurable:true,get(){load();return globalThis[key]}});
  }
 }
 /*LETTER_TOOL_GROUPS*/
 document.getElementById('batchLaunch')?.addEventListener('click',()=>letterBatchUI.open());
})();
