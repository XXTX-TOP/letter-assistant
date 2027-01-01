'use strict';
// Synthetic evidence on the integration branch. Never alter or invoke the regression gate.
require('../hosted-only.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {probe,observeCommitTimers}=require('../inline-completion-latency-ui.cjs');
const journal=fs.readFileSync('src/diagnostics.js','utf8').trimEnd();
const html=fs.readFileSync('dist/LetterAssistant.html','utf8');
const journalStart=journal.split('\n')[0],journalEnd=journal.slice(journal.lastIndexOf('\n add('));
const start=html.indexOf(journalStart),stop=html.indexOf(journalEnd,start);
assert(start>=0&&stop>start);
const off=html.slice(0,start)+';\n'+html.slice(stop+journalEnd.length);
const marks=[
 ['request','trace?.request();\n  const began=trace?.elapsed();'],
 ['field','const s=current(field);'],
 ['context','s.trace=trace;\n  trace?.step(\'CP_CONTEXT\''],
 ['resolve','const decision=(!writing||writing.rootTie'],
 ['phrase','const suggestion=phrases(kind,prefix)'],
 ['original','const originalPhrase=letterOriginalOfficeCompletion.matchPhrase(kind,prefix);'],
 ['query','const general=letterGeneralOfficeLexicon.resolve(prefix);'],
 ['range','let range;\n   if(accelerated){'],
 ['result','range??=jsRange(source,rawTail);'],
 ['lexiconDone','if(general)return generalResult(general);'],
 ['route','const preferShort=writing?.fromSlot'],
 ['admit','if(decision.type===\'unique\')show(s,decision.suffix,decision.source'],
 ['rank','const rankStart=s.trace?.elapsed();'],
 ['panel','const p=panel(s.field);p.text.textContent=(source==='],
 ['ghost','p.el.hidden=false;paintGhost(s);s.trace?.shown(ordered.length);'],
 ['fieldBox','const cs=getComputedStyle(field),rect=field.getBoundingClientRect();'],
 ['scale','const sx=rect.width/field.offsetWidth,sy=rect.height/field.offsetHeight;'],
 ['mirror','mirrorPrefix.textContent=s.value.slice(0,s.pos);'],
 ['mirrorBox','const a=mirror.getBoundingClientRect(),marker=mirrorMarker.getBoundingClientRect()'],
 ['glyph','const glyph=range.getBoundingClientRect();'],
];
function instrument(page){
 for(const [name,prefix] of marks){
  const at=page.indexOf(prefix);
  assert(at>=0&&page.indexOf(prefix,at+1)<0,name);
  page=page.slice(0,at)+'globalThis.markPoint("'+name+'");'+page.slice(at);
 }
 return page.replace('paintGhost(s);s.trace?.shown(ordered.length);',
   'paintGhost(s);markPoint("shown");s.trace?.shown(ordered.length);markPoint("done");');
}
const folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'probe-'));
async function run(browser,pass,mode,rust){
 const file=path.join(folder,'LetterAssistant.html');
 fs.writeFileSync(file,instrument(mode==='off'?off:html));
 const ctx=await browser.newContext({offline:true,viewport:{width:1420,height:960},serviceWorkers:'block'});
 try{
  const p=await ctx.newPage();p.on('pageerror',e=>{console.error(e);process.exitCode=1});
  p.on('dialog',d=>d.dismiss());
  p.setDefaultTimeout(15000);
  await p.addInitScript(observeCommitTimers);
  await p.addInitScript(yes=>{
   if(!yes)window.WebAssembly=undefined;
   window.points=[];window.markPoint=name=>{if(window.__latencyCapture)window.points.push([name,performance.now()])};
  },rust);
  await p.goto(pathToFileURL(file).href+'#editor');
  await p.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   restore({...defaults(),org:'虚构单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',
    subject:'虚构提示核对',date:'2027-02-03',signDate:'2027-02-03',seq:'007',embed:false});render();
  });
  if(mode==='diagnostic'){
   await p.click('#logButton');await p.selectOption('#logMode','1');await p.selectOption('#logScope','补全');
   await p.evaluate(()=>{window.closedLog=new Promise(ok=>document.getElementById('logCenter').addEventListener('close',()=>ok(true),{once:true}))});
   await p.click('#logClose');await p.evaluate(()=>window.closedLog);
  }
  const m=await p.evaluate(()=>globalThis.letterLog?.mode??-1);
  assert.equal(m,{off:-1,normal:0,diagnostic:1}[mode]);
  const session=await ctx.newCDPSession(p);
  for(let i=0;i<2;i++)await session.send('HeapProfiler.collectGarbage');
  for(let i=0;i<4;i++){
   const stats=await probe(p,0,'变频恒压供水',/开放术语：机组/);
   const points=await p.evaluate(()=>window.points.splice(0));
   assert(points.length&&points.at(-1)[0]==='done');
   const delta=Object.fromEntries(points.slice(0,-1).map(([k,v],j)=>[k,+((points[j+1][1]-v).toFixed(3))]));
   console.log('SECTION '+JSON.stringify({pass,mode,rust,i,ms:+stats.eventToHintMs.toFixed(3),delta}));
  }
 }finally{await ctx.close()}
}
(async()=>{
 const b=await chromium.launch({headless:true,channel:'chrome'});
 try{
  const order=['diagnostic','off','normal'];
  for(let i=0;i<4;i++)for(const rust of (i%2?[false,true]:[true,false])){
   for(const mode of order)await run(b,i,mode,rust);
   order.push(order.shift());
  }
 }finally{await b.close();fs.rmSync(folder,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
