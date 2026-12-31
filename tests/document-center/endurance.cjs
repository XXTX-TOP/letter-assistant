// Hosted, supplemental endurance evidence. Keep the original 100-round test independent.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {setTimeout:delay}=require('node:timers/promises');
const {createHash}=require('node:crypto');
const {openFixture,elapsed,checkDraft,stats,trend,sample,inventory}=require('./performance.cjs');
const {lastEdit,reference}=require('./edit-history-control.cjs');
const stride=30, minutes=30, count=minutes*stride;
const sameLength=(body,index)=>body.slice(0,-1)+(index%2?'甲':'乙');
const readKiB=(s,key)=>{
  const m=s.match(new RegExp('^'+key+':\\s+(\\d+)\\s+kB\\s*$','m'));
  return m?Number(m[1]):null;
};

// Limit /proc reads to Chrome processes identified by this browser session. Return
// only aggregates. A process that vanished or denied access must not count as 0.
async function processes(root) {
 const {processInfo}=await root.send('SystemInfo.getProcessInfo');
 const ids=new Set(processInfo.map(p=>p.id).filter(id=>Number.isSafeInteger(id)&&id>0));
 let rss=0,pss=0,reportedRSS=0,reportedPSS=0;
 for(const id of ids){
  const dir='/proc/'+id+'/';
  try{
   const v=readKiB(fs.readFileSync(dir+'status','utf8'),'VmRSS');
   if(v!=null){rss+=v;reportedRSS++}
   const p=readKiB(fs.readFileSync(dir+'smaps_rollup','utf8'),'Pss');
   if(p!=null){pss+=p;reportedPSS++}
  }catch(e){if(!['ENOENT','ESRCH','EACCES','EPERM'].includes(e.code))throw e}
 }
 return {processes:ids.size,reportedRSS,reportedPSS,
  rssKiB:ids.size&&reportedRSS===ids.size?rss:null,
  pssKiB:ids.size&&reportedPSS===ids.size?pss:null,
  liveCPUSeconds:processInfo.reduce((total,x)=>total+x.cpuTime,0)};
}
function timing(batch) {
 return Object.fromEntries(['editMs','domMs','homeMs','resumeMs'].map(key=>[key,stats(batch.map(t=>t[key]))]));
}
function fixedControls(){
 assert.equal(sameLength('🧰表',1),'🧰甲');
 assert.equal(sameLength('🧰甲',2),'🧰乙');
 assert.equal(readKiB('Pss_Anon: 23 kB\nPss:  45 kB\n','Pss'),45);
 assert.equal(readKiB('RssAnon: 11 kB\n','VmRSS'),null);
 assert.equal(readKiB('VmRSS:\t 12 kB\nThreads: 3','VmRSS'),12);
 assert.equal(trend([8,9,10,11,12].map(usedBytes=>({usedBytes}))).warning,true);
 assert.equal(timing([{domMs:1,editMs:2,homeMs:3,resumeMs:4}]).homeMs.p95,3);
 console.log('PASS fixed-length inputs, units, missing values and growth warning. No browser launched.');
}
async function run(){
 assert.equal(process.platform,'linux');
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 require('../hosted-only.cjs');
 const {chromium}=require('playwright-core');
 const [input,out]=process.argv.slice(2);
 const url=pathToFileURL(path.resolve(input)).href;
 const htmlSHA256=createHash('sha256').update(fs.readFileSync(input)).digest('hex');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false,
    locale:'zh-CN',viewport:{width:1440,height:960}});
  const events={network:0,webSockets:0,workers:0,dialogs:0,downloads:0,errors:0,popups:0};
  context.on('request',r=>{if(!/^(file|data|blob|about):/i.test(r.url()))events.network++});
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  for(const [key,kind] of Object.entries({webSockets:'websocket',workers:'worker',downloads:'download',errors:'pageerror',popups:'popup'}))
   page.on(kind,()=>events[key]++);
  page.on('dialog',async d=>{events.dialogs++;await d.dismiss()});
  const cdp=await context.newCDPSession(page),root=await browser.newBrowserCDPSession();
  const {coldMs,openMs,draft,panel}=await openFixture(page,url,events,stride);
  const chars=draft.body.length,raw=[],heap=[];
  const initial=draft.body,checkpoints=[stride,count/2,count];
  const inspect=async cycle=>{
   const state=await sample(page,cdp,cycle);
   const os=await processes(root);
   if(checkpoints.includes(cycle))Object.assign(state,await inventory(cdp,true));
   heap.push({...state,os});
   console.log(JSON.stringify({cycle,usedBytes:state.usedBytes,nodes:state.nodes,
    listeners:state.jsEventListeners,panels:state.panelAges,os,
    ...(cycle?timing(raw.slice(-stride)):{})}));
   for(const [k,n] of Object.entries(events))if(k!=='workers')assert.equal(n,0,k);
  };
  await inspect(0);
  const start=performance.now();
  let rowId;
  for(let i=1;i<=count;i++){
   const due=start+i*60000/stride;
   while(performance.now()<due)await delay(Math.max(1,due-performance.now()));
   draft.body=sameLength(draft.body,i);
   assert.equal(draft.body.length,chars);
   await page.locator('#body').press('Control+End');
   await page.keyboard.press('Shift+ArrowLeft');
   await page.evaluate(line=>window.__letterCycleProbe.arm(line),draft.body.split('\n').at(-1));
   await page.keyboard.insertText(draft.body.at(-1));
   const {ms:editMs,domMs}=await elapsed(page,'edit');
   await page.locator('#laGoHome').click();
   const homeMs=await elapsed(page,'home');
   const id=await checkDraft(page,draft,true);
   rowId??=id;
   assert.equal(id,rowId,'A new record replaced the same draft');
   await panel.locator('[data-lc-action="resume"]').click();
   const resumeMs=await elapsed(page,'resume');
   await checkDraft(page,draft,false);
   raw.push({i,editMs,domMs,homeMs,resumeMs});
   if(i%stride===0)await inspect(i);
  }
  const durationMs=performance.now()-start;
  assert.equal(page.url(),url);
  assert.equal(raw.length,count);
  assert.equal(heap.length,minutes+1);
  assert.ok(durationMs>=minutes*60000);
  const longTasks=await page.evaluate(()=>window.__letterCycleProbe.finish());
  // Observe the real last action only after all timing and heap samples.
  const history=await lastEdit(page,sameLength(initial,count-1),draft.body);
  await context.close();
  for(const [k,n] of Object.entries(events))if(k!=='workers')assert.equal(n,0,k);
  const control=await reference(browser,initial,checkpoints,sameLength,inventory);
  const edits=heap.filter(row=>row.editCounts).map(({cycle,editCounts})=>({cycle,editCounts}));
  console.log(JSON.stringify({history,edits,control}));
  assert.deepEqual(history,{input:true,undo:true,redo:true},'Last edit must survive a return home');
  assert.deepEqual(history,control.history,'Plain textarea must support the same single undo and redo');
  const summary={schema:'letter-center-endurance/1',commit:process.env.GITHUB_SHA,htmlSHA256,chromium:browser.version(),
   minutes,count,chars,durationMs,events,coldMs,openMs,full:trend(heap),warm:trend(heap.slice(1)),lastHalf:trend(heap.slice(minutes/2)),
   times:timing(raw),firstMinute:timing(raw.slice(0,stride)),lastMinute:timing(raw.slice(-stride)),
   clock:'Browser DOM and requestAnimationFrame callbacks before physical display',
   scope:'Two requested GC passes each minute. Dedicated Chrome group as seen by the browser. RSS can double-count shared pages. PSS unavailable if any read incomplete. CPU covers live processes only.'};
  fs.writeFileSync(out,JSON.stringify({...summary,heap,raw,longTasks,history,control},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(summary));
  if(summary.full.warning||summary.warm.warning||summary.lastHalf.warning)console.warn('::warning::Inspect sustained post-GC growth including code, editing history and retained panels.');
  if(heap.some(s=>s.panelAges.length>1))console.warn('::warning::Multiple detached centers at one sample.');
 }finally{await browser.close()}
}
if(process.argv.length===3&&process.argv[2]==='--self-test')fixedControls();
else run().catch(e=>{console.error(e);process.exitCode=1});
