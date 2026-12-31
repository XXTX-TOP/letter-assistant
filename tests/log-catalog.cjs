// Transactions are in memory. Exercise actual add / follow-up / retry and
// template commands. Never open local files, request keys or read live databases.
'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const crypto=require('node:crypto').webcrypto,secret='FAKE-LOCAL-METADATA';
const noop=()=>{},ensure=x=>{if(!x)throw Error(secret)};
const nodes=new Map();
function node(){return {value:'',classList:{contains:()=>false,toggle:noop},showModal(){this.open=true},
 querySelectorAll:()=>[],addEventListener:noop,replaceChildren:noop,setAttribute:noop,append:noop}}
const $=key=>{if(!nodes.has(key))nodes.set(key,node());return nodes.get(key)};
let fault='',record=null;
const indexedDB={open(name){
 assert(['bfwy.outputs','bfwy.wordTemplates'].includes(name));
 const request={result:{close:noop,transaction(keys,mode){
  const work=[];let aborted=false,nextRow=record;
  function read(result){const r={result};work.push(()=>r.onsuccess?.());return r}
  const tx={abort(){aborted=true},objectStore:id=>({
   getAll:()=>read([]),index:()=>({getAll:()=>read([])}),get:()=>read(record),
   add:r=>{if(id==='rows')nextRow=r},put:r=>{if(id==='rows')nextRow=r}
  })};
  queueMicrotask(()=>{
   for(const fn of work)if(!aborted)fn();
   if(aborted||fault){tx.error={name:fault,message:secret};tx.onabort();return}
   if(mode==='readwrite')record=nextRow;tx.oncomplete();
  });
  return tx;
 }}};
 queueMicrotask(()=>request.onsuccess());return request;
}};
const ctx=vm.createContext({performance,crypto,$,navigator:{platform:'Linux'},Blob,CustomEvent:class{},
 window:{addEventListener:noop},document:{addEventListener:noop,body:node(),dispatchEvent:noop},
 setTimeout:()=>0,clearTimeout:noop,notify:noop,wordView:{make:node},makePersonalPresets:noop,
 dispatchRules:{ensure,local:()=>secret,str:x=>x,extract:()=>({title:secret}),event:()=>({note:secret}),
  reduce:r=>({...r,events:r.events+1})}});
const load=k=>vm.runInContext(fs.readFileSync('src/'+k+'.js','utf8'),ctx);
load('diagnostics');
const log=ctx.letterLog;log.configure(1);
Object.assign(ctx.window,{indexedDB,crypto});ctx.indexedDB=indexedDB;
load('filing');load('word-library');
const filing=vm.runInContext('filing',ctx),lib=ctx.makeWordLibrary({guard:()=>true,open:noop});
function check(name,terminal,stage,reason){
 const r=log.report(),last=r.events.at(-1);
 assert(last.trace);assert.deepEqual(Array.from(r.events).filter(e=>e.trace===last.trace).map(e=>e.code),
  [name+'_BEGIN',name+'_'+terminal]);
 assert.equal(r.axes.source[last.values.source],stage);
 assert.equal(r.axes.reason[last.values.reason],reason);
 const raw=JSON.stringify(r);assert(!raw.includes(secret));
 if(record)assert(!raw.includes(record.id));
}
(async()=>{
 const meta={kind:'函',title:secret};
 fault='QuotaExceededError';
 await assert.rejects(filing.manual(meta));await filing.flush();
 check('ARCHIVE_ADD','FAIL','写入','空间不足');
 assert(!record);assert.equal(filing.failures.size,1);
 const id=[...filing.failures.keys()][0];fault='';
 const a=filing.retry(id),b=filing.retry(id);
 assert.equal(a,b);await a;
 check('ARCHIVE_ADD','OK','写入','已完成');
 assert.equal(log.events().filter(e=>e.code==='ARCHIVE_ADD_BEGIN').length,2);
 await filing.append(id,{},0);check('LEDGER_ADD','OK','写入','已完成');
 await assert.rejects(filing.append(id,{},0));check('LEDGER_ADD','FAIL','核对','调用失败');
 assert.equal(record.events,1);
 await lib.store(secret,new Blob([secret]),[secret]);check('LIBRARY_WRITE','OK','写入','已完成');
 fault='ConstraintError';await assert.rejects(lib.store(secret,new Blob([]),[secret]));
 check('LIBRARY_WRITE','FAIL','写入','冲突');
 fault='';await $('wordLibrary').onclick();check('LIBRARY_READ','OK','读取','已完成');
 $('templateLibrary').open=false;fault='InvalidStateError';await $('wordLibrary').onclick();
 check('LIBRARY_READ','FAIL','读取','调用失败');
 console.log('PASS archive abort and coalesced retry, follow-up conflict, template library read/write abort and redaction');
})().catch(e=>{console.error(e);process.exitCode=1});
