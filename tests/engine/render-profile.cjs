// Disposable hosted diagnostic. Use the same isolated synthetic fixture, never
// the release verdict. No clock instrumentation goes in the editor or gate.
'use strict';
require('../hosted-only.cjs');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const source=path.resolve(__dirname,'../layout-paired-perf.cjs');
const probe=['syncMetrics','getDraft','resumePoint','plainLetterKey','sameBlockLayout','editPlainLine','plainParagraphNode','letterHeight','needsCaretFollow','patchParagraphText','followInput','countPages'];
const finer=`
 const draftTime=(k,start)=>{(steps[k]??=[]).push(performance.now()-start)};
 const savedCollect=formatUI.collect;
 getDraft=function(){
  let st=performance.now();
  const form=$('entry'),group=form?.elements?.namedItem?.('level');
  draftTime('lookup',st);
  st=performance.now();
  const level=(group?.length>1&&group.value)||(form?.querySelector?.('[name=level]:checked')||document.querySelector('[name=level]:checked')).value;
  draftTime('selected',st);
  st=performance.now();
  const d={version:1,embed:$('embed').checked,level,sync:$('sync').checked,blocks};
  for(const k of ids)if(k!=='body')d[k]=previewSync.read($(k));
  draftTime('nonbody',st);
  st=performance.now();d.body=previewSync.read($('body'));draftTime('body',st);
  st=performance.now();const out=savedCollect(d,false);draftTime('collect',st);return out;
 };
`;
const start='const timings=[],original=render;';
const meter='const steps={};const timed=(key,fn)=>function(...args){const t=performance.now();const out=fn.apply(this,args);(steps[key]??=[]).push(performance.now()-t);return out};'+
 probe.map(k=>k+'=timed("'+k+'",'+k+');').join('');
const read=fs.readFileSync(source,'utf8').split('(async()=>{\n const [oldPath')[0].replace(start,meter+start).replace('return {pages:pages.length','return {steps,pages:pages.length');
function compile(read){return Function('require',read+'\nreturn measure')(require('node:module').createRequire(source));}
const measure=compile(read);
function report(tag,q){
 const results={};
 for(const [key,t] of Object.entries({...q.steps,total:q.samples})){
  const a=t.slice(-q.samples.length).sort((a,b)=>a-b);
  const at=n=>Number(a[Math.ceil(n*a.length)-1].toFixed(4));
  results[key]=[a.length,at(.5),at(.95),at(.99)];
 }
 console.log('Synchronous n p50 p95 p99',tag,JSON.stringify(results));
}
(async()=>{
 const html=fs.readFileSync('dist/LetterAssistant.html','utf8');
 const slice=html.replace('if(source.startsWith(old.slice(0,p.offset)))','if(source.slice(0,p.offset)===old.slice(0,p.offset))');
 if(slice===html)throw Error('Missing prefix probe');
 const selector=slice.replace(/const form=\$\('entry'\),group=form[\s\S]*?\.value;\n const d=\{version:1,embed:/,"const level=$('entry').querySelector('[name=level]:checked').value;\n const d={version:1,embed:");
 if(selector===slice)throw Error('Missing form selector');
 const run=compile(read.replace('const steps={};','const steps={};'+finer));
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  report('parts',await run(browser,html));
  for(const [key,content] of [['original',html],['selector',selector],['selector',selector],['original',html]]){
   report(key,await measure(browser,content));
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(String(e).slice(0,350));process.exitCode=1});
