'use strict';
// Paired regression on a hosted, disposable Linux runner. It never opens
// an installed editor or user profile.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const variants=['off','normal','diagnostic'];
const orders=[[0,1,2],[2,1,0],[1,2,0],[0,2,1],[2,0,1],[1,0,2]];
const journal=fs.readFileSync(path.join(__dirname,'../src/diagnostics.js'),'utf8').trimEnd();
function off(html){
 // Remove exactly the compiled journal. The existing trace/UI modules then
 // exit via their production !journal guards. Never edit the source file.
 const first=journal.split('\n')[0],last=journal.slice(journal.lastIndexOf('\n add('));
 const start=html.indexOf(first),stop=html.indexOf(last,start);
 assert(start>=0&&stop>start&&html.indexOf(first,start+1)<0&&html.indexOf(last,stop+1)<0);
 const end=stop+last.length,actual=html.slice(start,end);
 const normalized=actual.replace(/version='\d+\.\d+\.\d+',commit='(?:[a-f0-9]{40}|unknown)'/,
  "version='%%VERSION%%',commit='%%DIAGNOSTIC_COMMIT%%'");
 assert.equal(normalized===journal,true,'built journal and tested checkout differ');
 return html.slice(0,start)+';\n'+html.slice(end);
}
const q=(values,p)=>values.slice().sort((x,y)=>x-y)[Math.ceil(values.length*p)-1];
const median=values=>{const a=values.slice().sort((x,y)=>x-y);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2};
function summary(rows){
 assert(rows.length===orders.length);
 const data={};
 for(const k of ['startup','preUIHeap','driverHeap','initialHeap','warmHeap','logicalBytes','dbBytes','allocatedBytes']){
  const v=rows.map(r=>r[k]);assert(v.every(x=>Number.isFinite(x)&&x>=0),k);
  data[k]=median(v);
 }
 const all=rows.flatMap(r=>r.warm);assert.equal(all.length,12*orders.length);
 for(const k of ['handlerMs','actualTimerMs','scheduleToHintMs','eventToHintMs','eventToFrameMs']){
  const ns=all.map(x=>x[k]);assert(ns.every(x=>Number.isFinite(x)&&x>=0),k);
  for(const p of [50,95,99])data[k+'P'+p]=q(ns,p/100);
 }
 data.coldP95=q(rows.map(r=>r.cold.eventToHintMs),.95);
 data.rounds=rows.map(r=>({preUIHeap:r.preUIHeap,driverHeap:r.driverHeap,initialHeap:r.initialHeap,
  cold:r.cold.eventToHintMs,warm:r.warm.map(v=>[v.actualTimerMs,v.scheduleToHintMs,v.eventToHintMs,v.eventToFrameMs])}));
 return data;
}
function compare(samples){
 const failures=[];
 for(const m of variants.slice(1))for(const k of ['startup','preUIHeap','initialHeap','warmHeap','eventToHintMsP95']){
  assert(samples.off[k]>0&&samples[m][k]>0);
  if(samples[m][k]>samples.off[k]*1.15)failures.push(m+'/'+k);
 }
 return failures;
}
function measureDirectory(directory){
 let raw=0,allocated=0;
 function walk(root){
  for(const entry of fs.readdirSync(root,{withFileTypes:true})){
   const name=path.join(root,entry.name);
   if(entry.isDirectory())walk(name);
   else if(entry.isFile()){const st=fs.lstatSync(name);raw+=st.size;allocated+=st.blocks*512}
  }
 }
 if(fs.existsSync(directory))walk(directory);
 return {dbBytes:raw,allocatedBytes:allocated};
}
async function heap(page){
 const probe=await page.context().newCDPSession(page);
 try{
  for(let i=0;i<2;i++)await probe.send('HeapProfiler.collectGarbage');
  return (await probe.send('Runtime.getHeapUsage')).usedSize;
 }finally{await probe.detach()}
}
function selfTest(){
 const compiled=journal.replace('%%VERSION%%','1.6.18').replace('%%DIAGNOSTIC_COMMIT%%','f'.repeat(40));
 assert.equal(off('before\n'+compiled+'\nafter'),'before\n;\n\nafter');
 assert.throws(()=>off(compiled+compiled));assert.throws(()=>off(compiled.replace('const schema=1','const schema=2')));
 const datum={eventToHintMs:20,eventToFrameMs:25,handlerMs:3,actualTimerMs:10,scheduleToHintMs:7};
 const rows=orders.map(()=>({startup:125,preUIHeap:900,driverHeap:980,initialHeap:1000,warmHeap:2000,logicalBytes:0,dbBytes:10,
  allocatedBytes:20,cold:datum,warm:Array.from({length:12},()=>datum)}));
 const a=summary(rows);
 const data={off:a,normal:{...a},diagnostic:{...a}};
 assert.equal(compare(data).length,0);
 data.normal.initialHeap=1151;data.diagnostic.eventToHintMsP95=24;
 assert.deepEqual(compare(data),['normal/initialHeap','diagnostic/eventToHintMsP95']);
 data.normal.preUIHeap=1036;
 assert.deepEqual(compare(data),['normal/preUIHeap','normal/initialHeap','diagnostic/eventToHintMsP95']);
 assert.equal(a.rounds.flatMap(r=>r.warm).length,72);
 assert.throws(()=>summary(rows.map((r,i)=>i?r:{...r,warm:r.warm.slice(1)})));
 console.log('PASS fixture-only controls, order, aggregation, 15% negative controls. No browser ran.');
}
async function inspect(mode){
 const journal=globalThis.letterLog;
 if((mode==='off')!==(!journal))return {valid:false};
 if(journal){journal.flush();await journal.history()}
 const dbs=(await indexedDB.databases()).map(x=>x.name);
 if(!journal)return {valid:!dbs.some(name=>name.startsWith('letter.diagnostics')),logicalBytes:0};
 const read=async(name,table)=>{
  if(!dbs.includes(name))return [];
  const db=await new Promise((ok,bad)=>{
   const open=indexedDB.open(name);open.onsuccess=()=>ok(open.result);open.onerror=bad;
  });
  try{return await new Promise((ok,bad)=>{
   const tx=db.transaction(table),q=tx.objectStore(table).getAll();
   tx.oncomplete=()=>ok(q.result);tx.onabort=bad;
  })}finally{db.close()}
 };
 const sessions=await read('letter.diagnostics','sessions'),days=await read('letter.diagnostics.daily','days');
 const payload=JSON.stringify([sessions,days]);
 const current=journal.report(),summed=await journal.history();
 const shown=summed.total.counts.filter(row=>row.code==='CP_SHOWN');
 const detailed=current.proof.some(e=>e.code==='CP_SHOWN'&&e.trace);
 const unexpectedModel=summed.total.counts.some(c=>['CP_TOKEN','CP_HAN','CP_INFER'].includes(c.code));
 const valid=journal.storage==='本机'&&summed.local&&sessions.length>0&&days.length>0&&
  sessions.every(s=>JSON.stringify(s).length<=524288)&&days.every(d=>JSON.stringify(d).length<=32768)&&
  shown.length>0&&shown.every(x=>x.source>0&&x.source<8)&&!unexpectedModel&&
  (mode==='diagnostic'?detailed:current.proof.length===0)&&
  !/虚构提示延迟验收|变频恒压供水|请协助明确异常|值守交接清/.test(payload);
 return {valid,logicalBytes:new TextEncoder().encode(payload).byteLength};
}
async function once(folder,file,mode,api){
 const profile=fs.mkdtempSync(path.join(folder,'profile-'));
 const context=await api.chromium.launchPersistentContext(profile,{...api.launch,
  headless:true,offline:true,serviceWorkers:'block',acceptDownloads:false,viewport:{width:1420,height:960}});
 let result;
 try{
  let errors=0,external=0;
  const page=context.pages()[0]||await context.newPage();
  page.on('pageerror',()=>errors++);page.on('request',r=>{if(/^https?:/.test(r.url()))external++});
  page.on('dialog',d=>d.dismiss());
  await page.addInitScript(api.observeCommitTimers);
  await page.goto(pathToFileURL(file).href+'#editor');
  const startup=await page.evaluate(async()=>{
   await songReady;await document.fonts.ready;return performance.now();
  });
  await page.evaluate(()=>{
   restore({...defaults(),org:'虚构甲单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',
    subject:'虚构提示延迟验收',date:'2027-02-03',signDate:'2027-02-03',seq:'007',embed:false});
   render();
  });
  // Playwright lazily installs its selector helpers on first use. Measure
  // before injection, then give *every* variant an identical real locator
  // check. The diagnostic panel itself still counts against initialHeap.
  const preUIHeap=await heap(page);
  const body=page.locator('#body');
  await body.waitFor({state:'visible'});
  assert(await body.isEditable());
  const driverHeap=await heap(page);
  if(mode==='diagnostic'){
   await page.click('#logButton');
   await page.selectOption('#logMode','1');await page.selectOption('#logScope','补全');
   // Observe the actual dialog close event, including its cleanup. A
   // Playwright waitForFunction here installs an entire second copy of
   // its selector engine in the main world of only this variant.
   await page.evaluate(()=>{
    const panel=document.getElementById('logCenter');
    if(!panel?.open)throw Error('Diagnostic panel did not open');
    window.__journalClosed=new Promise(resolve=>panel.addEventListener('close',()=>resolve(true),{once:true}));
   });
   await page.click('#logClose');
   assert.equal(await page.evaluate(async()=>{
    try{
     return await new Promise(resolve=>{
      const timeout=setTimeout(()=>resolve(false),5000);
      window.__journalClosed.then(()=>{clearTimeout(timeout);resolve(true)});
     });
    }finally{delete window.__journalClosed}
   }),true);
  }
  const state=await page.evaluate(()=>[globalThis.letterLog?.mode??-1,globalThis.letterLog?.scope??'',
   !!document.getElementById('logCenter')?.open]);
  assert.deepEqual(state,[{off:-1,normal:0,diagnostic:1}[mode],mode==='diagnostic'?'补全':'',false]);
  const initialHeap=await heap(page);
  const cases=[['变频恒压供水',/开放术语：机组/],['现场核查，值守交接清',/开放术语：单/],
   ['请协助明确异常事项的后续处理及反',/常用表达：馈安排。/]];
  const cold=await api.probe(page,0,...cases[0]),warm=[];
  for(let i=0;i<12;i++)warm.push(await api.probe(page,0,...cases[i%cases.length]));
  assert(warm.every(r=>r.edition===cold.edition));
  const warmHeap=await heap(page);
  const disk=await page.evaluate(inspect,mode);
  assert(disk.valid,'missing storage or unexpected origin/trace');
  assert.equal(errors,0);assert.equal(external,0);
  result={startup,preUIHeap,driverHeap,initialHeap,warmHeap,logicalBytes:disk.logicalBytes,cold,warm};
 }finally{await context.close()}
 return {...result,...measureDirectory(path.join(profile,'Default','IndexedDB'))};
}
async function hosted(){
 if(process.platform!=='linux'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'){
  console.error('仅限 GitHub 托管 Linux。');process.exitCode=2;return;
 }
 require('./hosted-only.cjs');
 const {chromium}=require('playwright-core');
 const api={chromium,...require('./inline-completion-latency-ui.cjs'),
  launch:process.env.LETTER_GENERAL_TEST_CHROMIUM?{executablePath:process.env.LETTER_GENERAL_TEST_CHROMIUM}:{channel:'chrome'}};
 const html=fs.readFileSync(path.join(__dirname,'../dist/LetterAssistant.html'),'utf8');
 const baseline=off(html);
 const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'letter-log-check-'));
 try{
  // Same page filename, build, offline dependencies and completion controller.
  const file=path.join(root,'LetterAssistant.html'),data={off:[],normal:[],diagnostic:[]};
  for(const order of orders)for(const i of order){
   const mode=variants[i];
   fs.writeFileSync(file,mode==='off'?baseline:html);
   data[mode].push(await once(root,file,mode,api));
  }
  const totals=Object.fromEntries(variants.map(k=>[k,summary(data[k])]));
  const failures=compare(totals);
  // One small line per round keeps all 216 observations readable in CI.
  for(const mode of variants){
   const perRound=totals[mode].rounds;delete totals[mode].rounds;
   perRound.forEach((r,index)=>console.log(JSON.stringify({mode,index,...r})));
  }
  console.log(JSON.stringify({rounds:orders.length,warmPerRound:12,totals,failures,realModelCalls:0,
   warmColumns:['actualTimerMs','scheduleToHintMs','eventToHintMs','eventToFrameMs'],
   disk:'logical journal JSON and whole disposable IndexedDB directory after profile close',
   boundaries:'offline Chromium, synthetic inputs, no physical IME or native paint timing'}));
  if(failures.length)process.exitCode=1;
 }finally{fs.rmSync(root,{recursive:true,force:true})}
}
if(process.argv[2]==='--check-plan')selfTest();
else hosted().catch(e=>{
 const location=String(e?.stack||'').match(/(?:log-overhead|inline-completion-latency)-ui\.cjs:\d+:\d+/)?.[0];
 console.error('Diagnostic comparison incomplete. No result.',location||'no location');
 process.exitCode=1;
});
