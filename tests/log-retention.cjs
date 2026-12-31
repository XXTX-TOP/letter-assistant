// Small asynchronous IndexedDB boundary fixture. No browser, OS storage,
// production profile or model. Separate hosted-only stress path below.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const js=fs.readFileSync('src/diagnostics.js','utf8').replace('%%VERSION%%','1.6.18').replace('%%DIAGNOSTIC_COMMIT%%','a'.repeat(40));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const stress=process.argv.includes('--stress');
if(stress){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.platform!=='linux')
  throw Error('10 万阶段只在 GitHub 托管 Linux 上执行');
 require('./hosted-only.cjs');
}
const day=86400000;
let wall=new Date(2026,5,1,10).valueOf(),mono=1;
class Clock extends Date{static now(){return wall}}
function makeDB(){
 const stores=new Map();
 let fail='',committed=0;
 function open(name){
  const req={},fresh=!stores.has(name);
  if(fresh)stores.set(name,new Map());
  const store=stores.get(name),daily=name.endsWith('.daily');
  req.result={close(){},createObjectStore(){return {createIndex(){}}},transaction(_,mode){
   const queue=[],data=new Map(store);
   function schedule(run){const r={};queue.push(()=>run(r));return r}
   function cursor(values){
    const r={};
    function next(){
     const pair=values.shift(),key=pair?.[0],value=pair?.[1];
     r.result=pair?{primaryKey:key,key:value.date,value:structuredClone(value),continue:()=>queue.push(next)}:null;
     r.onsuccess?.({target:r});
    }
    queue.push(next);return r;
   }
   function keys(){return cursor([...data].sort((a,b)=>b[1].date-a[1].date))}
   const table={
    index:()=>({openCursor:keys,openKeyCursor:keys}),openKeyCursor:keys,
    put(row){const copy=structuredClone(row);schedule(()=>data.set(daily?copy.date:copy.session,copy))},
    clear:()=>schedule(()=>data.clear()),delete:key=>schedule(()=>data.delete(key)),
    get:key=>schedule(r=>{r.result=structuredClone(data.get(key));r.onsuccess?.()}),
    getAll:()=>schedule(r=>{r.result=structuredClone([...data.values()]);r.onsuccess?.()})
   };
   const tx={objectStore:()=>table};
   queueMicrotask(()=>{
    if(mode==='readwrite'&&fail===name){tx.onabort?.(new Error('FAKE-disk'));return}
    while(queue.length)queue.shift()();
    if(mode==='readwrite'){committed++;store.clear();for(const [k,v] of data)store.set(k,v)}
    tx.oncomplete?.();
   });
   return tx;
  }};
  queueMicrotask(()=>{if(fresh)req.onupgradeneeded?.();req.onsuccess?.()});return req;
 }
 return {open,stores,fail:name=>{fail=name},writes:()=>committed};
}
function fixture(indexedDB){
 const timers=new Map();let id=0;
 const ctx=vm.createContext({Date:Clock,indexedDB,crypto:require('node:crypto').webcrypto,
  performance:{now:()=>mono},navigator:{platform:'MacIntel'},window:{addEventListener(){}},document:{addEventListener(){}},
  setTimeout(fn,delay){timers.set(++id,{fn,delay});return id},clearTimeout:i=>timers.delete(i)});
 vm.runInContext(js,ctx);
 return {log:ctx.letterLog,run(delay){for(const [k,v] of [...timers])if(v.delay===delay&&timers.delete(k))v.fn()}};
}
async function test(){
 const memory=makeDB(),a=fixture(memory),j=a.log;
 await tick();assert.equal(j.storage,'本机');assert.equal(memory.writes(),1);
 assert(!memory.stores.has('letter.diagnostics.daily'));
 j.configure(1,'补全');
 const until=j.until;
 for(let i=1;i<=5;i++){assert(j.extend());assert.equal(j.until,until+i*600000)}
 assert(!j.extend()&&!j.canExtend);
 const trials=stress?25000:105;
 for(let i=0;i<trials;i++){
  mono+=25;wall+=25;
  const t=j.beginActivity('body');
  t.step('CP_INPUT','rule');t.step('CP_ROUTE','dictionary','none',1,2);
  t.step('CP_SHOWN','dictionary','none',1,i===1?130:9);
  if(!i)t.step('CP_TIMEOUT','choose','inference',undefined,1500);
  else t.step('CP_ACCEPT','dictionary','explicit');
  a.run(24);
 }
 assert.equal(j.events().length,256);assert.equal(memory.writes(),1);
 const r=j.report();
 assert(!r.events.some(e=>e.code==='CP_TIMEOUT'));
 assert(r.proof.some(e=>e.code==='CP_TIMEOUT'));assert(r.proof.some(e=>e.ms===130));
 assert.equal(new Set(r.proof.map(e=>e.trace)).size,64);assert(r.incident.some(e=>e.code==='CP_TIMEOUT'));
 assert(r.proof.every(e=>e.trace&&e.code.startsWith('CP_')));
 assert.equal(r.metrics.find(m=>m.name==='CP_SHOWN').count,trials);
 const load=await j.history();
 assert.equal(load.days.length,1);assert.equal(load.retention,30);assert(load.local);
 assert.equal(load.total.counts.find(c=>c.code==='CP_INPUT').n,trials);
 assert.equal(load.total.metrics.find(m=>m.name==='CP_SHOWN').p99,12);
 const daily=memory.stores.get('letter.diagnostics.daily');
 assert(!/session|revision|trace|prompt|draft|suffix|path|document/.test(JSON.stringify([...daily.values()])));
 assert([...daily.values()].every(d=>JSON.stringify(d).length<=32768));
 j.flush();await tick();
 const store=memory.stores.get('letter.diagnostics');
 assert.equal(store.size,1);
 assert([...store.values()].every(s=>JSON.stringify(s).length<=524288));
 const previous=[...store.values()][0];
 const legacy=structuredClone(previous);delete legacy.proof;delete legacy.activity;
 legacy.session='000000000000abcd';store.set(legacy.session,legacy);
 const b=fixture(memory);await tick();
 assert.equal(b.log.archives().length,0);await tick();
 assert.equal(b.log.archives().length,2);
 assert.equal(b.log.report(legacy).proof.length,0);
 assert(b.log.report(previous).proof.some(e=>e.code==='CP_TIMEOUT'));
 const resumed=await b.log.history();
 assert.equal(resumed.total.counts.find(x=>x.code==='CP_INPUT').n,trials);
 assert((await b.log.retainDays(60))&&!(await b.log.retainDays(10000)));
 console.log('PASS '+trials*4+' synthetic stages, ring, protected trails, extension cap, lazy v1 migration and restart');
 wall+=35*day;
 const c=fixture(memory);await tick();const restart=await c.log.history();
 assert.equal(restart.retention,60);assert.equal(restart.days.length,2);
 assert.throws(()=>c.log.report(previous));
 assert(await c.log.retainDays(7));assert.equal((await c.log.history()).days.length,1);
 assert.equal(daily.size,2); // preference and the current day
 const fresh=c.log.beginActivity('body');
 const stale=c.log.history();
 assert(await c.log.clear());
 assert.equal(await stale,null);
 fresh.step('CP_ACCEPT','dictionary');
 assert.equal(c.log.events().length,0);assert.equal(store.size,0);assert.equal(daily.size,1);
 assert.equal((await c.log.history()).days.length,0);
 console.log('PASS expiry, shorter retention, clear during read, and old edit cannot repopulate');
 const d=fixture(memory);await tick();
 memory.fail('letter.diagnostics.daily');d.log.beginActivity('form').step('CP_CACHE','choose','reuse');
 const local=await d.log.history();assert(!local.local);assert(local.total.counts.some(r=>r.code==='CP_CACHE'));
 assert(!JSON.stringify(local).includes('FAKE-disk'));
 assert.equal(await d.log.clear(),false);
 memory.fail('letter.diagnostics');d.log.add('WRITE');d.log.flush();await tick();
 assert.equal(d.log.storage,'仅内存');assert(d.log.events().some(e=>e.code==='WRITE'));
 console.log('PASS quota/abort, memory fallback and no false clear confirmation');
 const e=fixture(makeDB());await tick();e.log.configure(1,'补全');
 for(let i=0;i<180;i++)e.log.beginActivity('body').step('CP_REQUEST','rule','none',1,3);
 e.log.service('CP_FAULT','start',102);
 assert.equal(e.log.report().activity.discarded,60);
 assert(e.log.events().some(t=>t.code==='CP_FAULT'));
 e.log.configure(0);e.log.beginActivity('body').step('CP_ACCEPT','word');
 assert.equal(e.log.report().proof.filter(v=>v.code==='CP_ACCEPT').length,0);
 assert((await e.log.history()).total.counts.some(v=>v.code==='CP_ACCEPT'));
 console.log('PASS bounded queue reserves fault slots, normal mode only aggregates');
 // A window can stay open while the Mac sleeps. Configuration callbacks
 // may be suspended. Never re-expose expired samples on the next read.
 const f=fixture(makeDB());await tick();
 f.log.configure(1,'补全');
 const work=f.log.beginActivity('body');work.step('CP_REQUEST','rule','none',undefined,2);
 const old=f.log.report();
 assert(old.proof.length&&old.events.length);
 wall+=8*day;mono+=8*day;
 assert(!f.log.enabled('补全'),'expired diagnostic scope still enabled after suspension');
 assert.equal(f.log.events().length,0,'expired live ring was still readable');
 assert.equal(f.log.incident().length,0);
 assert.equal(f.log.report().proof.length,0);
 assert.throws(()=>f.log.report({...old,date:wall+day}));
 assert.equal(b.log.archives().length,0,'cached old sessions survived their retention');
 assert((await f.log.history()).total.counts.some(c=>c.code==='CP_REQUEST'));
 f.log.add('JS');assert.equal(f.log.events().length,1);
 const idle=makeDB(),standby=fixture(idle);await tick();
 standby.log.add('JS');standby.log.flush();await tick();
 const current=idle.stores.get('letter.diagnostics');assert(current.size);
 const midnight=new Date(wall);midnight.setHours(24,0,0,0);
 const wake=midnight.valueOf()-wall+100;
 wall+=9*day;mono+=9*day;standby.run(wake);await tick();
 assert.equal(current.size,0,'expired disk session after delayed midnight maintenance');
 assert.equal(standby.log.incident().length,0);
 console.log('PASS suspended/editor open past expiry, cached sessions, daily aggregate still available');
 // Consecutive success rows can reuse the current numeric counters only
 // until the batch is swapped. Each read commits another batch on this day.
 const archive=makeDB(),writer=fixture(archive).log;await tick();
 const output=writer.beginActivity('form');
 for(const n of [2,4]){
  output.step('CP_SHOWN','dictionary',undefined,1,.25);
  output.step('CP_SHOWN','dictionary',undefined,1,.5);
  const saved=(await writer.history()).total;
  assert.equal(saved.counts.find(c=>c.code==='CP_SHOWN').n,n);
  assert.equal(saved.metrics.find(m=>m.name==='CP_SHOWN').count,n);
 }
 const reader=fixture(archive).log;await tick();
 const after=(await reader.history()).total;
 assert.equal(after.metrics.find(m=>m.name==='CP_SHOWN').count,4);
 assert.equal(after.counts.find(c=>c.code==='CP_SHOWN').n,4);
 assert.equal(reader.report().proof.length,0);
 console.log('PASS ordinary counts and timings isolated across consecutive writes and a new reader');
}
test().catch(error=>{console.error(error);process.exitCode=1});
