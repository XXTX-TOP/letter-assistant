// Journal protocol checks with no browser profile, system logs or real filesystem data.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const code=fs.readFileSync('src/diagnostics.js','utf8')
 .replace('%%VERSION%%','1.6.14').replace('%%DIAGNOSTIC_COMMIT%%','a'.repeat(40));
const timers=new Map(),handlers={},ctx={
 crypto:require('node:crypto').webcrypto,performance,navigator:{platform:'MacIntel'},
 window:{addEventListener:(k,fn)=>{handlers[k]=fn}},document:{addEventListener:()=>{}},
 indexedDB:{open(){throw Error('simulated no storage')}},
 setTimeout:(fn,delay)=>{timers.set(delay,fn);return delay},clearTimeout:id=>timers.delete(id)
};
vm.runInNewContext(code,ctx);
const log=ctx.letterLog;
assert.equal(log.storage,'仅内存');
assert.equal(log.mode,0);
const secret='SYNTHETIC-SECRET';
const attack={count:1,bytes:secret,stack:'/Users/'+secret,value:secret,text:secret,path:secret};
log.add('constructor',attack);
log.add(secret,attack);
assert.equal(log.add('EDIT'),0);
handlers.error({target:ctx.window,message:secret,error:attack});
handlers.unhandledrejection({reason:secret});
const after=log.report();
assert.equal(after.summary.length,2);
assert(!JSON.stringify(after).includes(secret));
log.configure(1,'排版');assert(!log.enabled('输入'));
log.add('PAGE',attack);
assert.equal(log.events().at(-1).values.count,1);
assert(!JSON.stringify(log.report()).includes(secret));
log.add('MARK');
for(let i=0;i<512;i++)log.add('PAGE',{page:i});
assert.equal(log.events().length,256);
assert.equal(log.events()[0].values.page,256);
assert.equal(log.incident().at(-1).values.page,15);
assert(log.incident().some(r=>r.code==='MARK'));
assert(!log.events().some(r=>r.code==='MARK'));
assert.throws(()=>log.report({...after,schema:2}));
const reopened=log.report({...after,events:[{...after.events[0],values:attack,evil:secret}]});
assert(!JSON.stringify(reopened).includes(secret));
assert.throws(()=>log.report({...after,session:secret}));
for(let i=1;i<=300;i++)log.sample('RENDER',i);
const m=log.stats()[0];assert.deepEqual([m.count,m.p50,m.p95,m.p99,m.max],[300,172,288,298,300]);
timers.get(600000)();assert.equal(log.mode,0);
log.clear();assert.equal(log.events().length+log.stats().length+log.incident().length,0);
const s=performance.now();
for(let i=0;i<100000;i++)log.add('PAGE');
const elapsed=performance.now()-s;
assert.equal(log.events().length,0);
assert.equal(timers.size,0);
console.log(JSON.stringify({checks:'journal privacy, retention, protocol, mode expiry, quantiles and fallback',ignored100kMs:elapsed}));
