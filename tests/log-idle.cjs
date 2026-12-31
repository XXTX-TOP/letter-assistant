// Minimal fake event loop. No browser, physical storage or private inputs.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync('src/diagnostics.js','utf8');
const turns=new Map(),timers=new Map(),cancelled=[];
let id=0,t=10,wall=Date.now(),allowed=true;
const context=vm.createContext({
 crypto:require('node:crypto').webcrypto,
 performance:{now:()=>t},Date:class extends Date{static now(){return wall}},
 navigator:{},document:{addEventListener(){}},window:{addEventListener(){}},
 letterPersonal:{enabled:()=>allowed},
 setTimeout(cb,delay){timers.set(++id,{cb,delay});return id},clearTimeout(k){timers.delete(k)},
 requestIdleCallback(cb,{timeout}){assert.equal(timeout,120);turns.set(++id,cb);return id},
 cancelIdleCallback(k){cancelled.push(turns.get(k));turns.delete(k)}
});
vm.runInContext(code,context);
const log=context.letterLog,step=()=>log.beginActivity('body').step('CP_INPUT','rule');
function run(){
 assert.equal(turns.size,1);const [k,fn]=turns.entries().next().value;turns.delete(k);fn();
}
const count=()=>log.events().filter(e=>e.code==='CP_INPUT').length;
(async()=>{
 log.configure(1,'补全');
 step();step();step();
 assert.equal(turns.size,1);assert.equal(count(),0);
 t+=40;wall+=40;run();
 assert.equal(count(),3);
 assert.equal(log.events().at(-1).time,wall-40);
 step();log.newDocument();
 assert.equal(count(),4);assert.equal(turns.size,0);
 step();cancelled.at(-1)();
 assert.equal(count(),4);assert.equal(turns.size,1);
 log.flush();assert.equal(count(),5);assert.equal(turns.size,0);
 step();allowed=false;log.configure(0);allowed=true;log.configure(1,'补全');
 cancelled.at(-1)();assert.equal(count(),5);
 step();await log.clear();cancelled.at(-1)();
 assert.equal(count(),0);assert.equal(turns.size,0);
 log.configure(1,'补全');
 const begin=wall,previous=log.beginActivity('body');
 wall=log.until;
 assert.equal(log.enabled('补全',begin),false,'a caller cannot backdate permission');
 previous.step('CP_INPUT','rule');
 assert.equal(previous.active(),false);
 assert.equal(turns.size,0,'no trace at the expiry boundary');
 assert.equal(count(),0);
 log.configure(1,'补全');
 context.requestIdleCallback=()=>{throw Error('idle unsupported')};
 step();
 const due=Array.from(timers.values()).filter(x=>x.delay===24);
 assert.equal(due.length,1);due[0].cb();assert.equal(count(),1);
 console.log('PASS one idle batch, original capture times, immediate flush, switch, opt-out, stale callback, purge and timer fallback');
})().catch(err=>{console.error(err);process.exitCode=1});
