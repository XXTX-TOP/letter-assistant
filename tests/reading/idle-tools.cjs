// One synthetic editor start. Use the real bundle registration, but stub script
// insertion and labels. This classifies retained references, not heap bytes.
'use strict';
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const cwd=path.resolve(__dirname,'../..');
if(require.main===module){
 const entry=execFileSync('python3',['-IB','-c',`
from pathlib import Path
import runpy
src = Path('src')
loader = (src/'reading/launch.js').read_text(encoding='utf-8')
entry, _ = runpy.run_path('src/reading/bundle.py')['embed'](
    loader+'\\n%%READING_MODULES%%', src).split('\\n<template ',1)
print(entry)
`],{cwd,encoding:'utf8'});
 const groups=Object.fromEntries([...entry.matchAll(/register\('([^']+)','(laToolModule\d+)'\);/g)]
 .map(([,names,id])=>[id,names.split(' ')]));
 // Preload this fixture before running the unmodified generated entry.
 execFileSync(process.execPath,['--require',__filename,'-'],{cwd,input:entry,
  env:{...process.env,LA_IDLE_FIXTURE:JSON.stringify(groups)},stdio:['pipe','inherit','inherit']});
}else{
 const groups=JSON.parse(process.env.LA_IDLE_FIXTURE);
 const assert=require('node:assert/strict');
 const pending=new Map(),events={},loaded=[],seen=[];
 let scans=0,ui='zh-Hans-CN',opens=0;
 globalThis.letterAppLocale={get:()=>({ui})};
 globalThis.HTMLTemplateElement=class{
  constructor(id){
   const fragment=this.content={childElementCount:1};
   fragment.firstElementChild={id,localName:'script',attributes:[],parentNode:fragment,
    remove(){this.parentNode=null;fragment.firstElementChild=null;fragment.childElementCount=0}};
   this.remove=()=>pending.delete(id);
  }
 };
 for(const id of Object.keys(groups))pending.set(id,new HTMLTemplateElement(id));
 const sources=Array.from(pending.values(),t=>t.content.firstElementChild);
 globalThis.document={
  readyState:'loading',
  getElementById:id=>id==='batchLaunch'?{addEventListener:(e,fn)=>events[e]=fn}:pending.get(id),
  addEventListener:(e,fn)=>events[e]=fn,
  querySelectorAll(){scans++;return [{id:'formatLaunch'}]},
  importNode(node,deep){
   assert(deep&&sources.includes(node));return {id:node.id,remove(){this.removed=true}};
  },
  body:{append(script){
   const names=groups[script.id];loaded.push(names);
   for(const key of names)assert(!Object.hasOwn(globalThis,key));
   for(const key of names)globalThis[key]={apply:()=>seen.push(ui),open:()=>opens++};
  }}
 };
 process.once('beforeExit',()=>{
  events.DOMContentLoaded();
  const cold=k=>typeof Object.getOwnPropertyDescriptor(globalThis,k)?.get==='function';
  assert(Object.values(groups).flat().every(cold));
  assert.equal(loaded.length,0);assert.equal(scans,0);
  assert.equal(pending.size,0);assert(sources.every(node=>node.parentNode===null));
  console.log('Idle groups:',sources.length,'single-export:',Object.values(groups).filter(xs=>xs.length===1).length,
   'getters:',Object.values(groups).flat().length,'attached fragments: 0, executed: 0, queries: 0');
  const locales=['zh-Hant-HK','zh-Hant-MO','zh-Hant-TW','en-GB','en-US','en-SG','pt-MO','zh-Hans-CN'];
  for(ui of locales)events['la-locale-change']();
  assert.deepEqual(seen,locales);assert.deepEqual(loaded,[['letterWorkbenchLabels']]);
  assert(cold('letterBatchUI')&&cold('letterSmartFormat'));
  events.click();events.click();assert.equal(opens,2);
  assert.equal(loaded.length,2);assert(loaded[1].includes('letterBatchUI'));
  assert(loaded[1].every(k=>!cold(k)));
  assert(cold('letterSmartFormat')&&cold('letterTabs')&&cold('letterStyles'));
  console.log('PASS synthetic locale dispatch, return to Chinese, grouped first access and sibling isolation');
 });
}
