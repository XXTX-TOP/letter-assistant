// Offline checks for direct predictions. No NSTextView, keyboard, worker or real documents.
'use strict';
const {strict:assert}=require('node:assert');
const {audit}=require('./log-evidence.cjs');
const {readFileSync}=require('node:fs'),vm=require('node:vm');
const src=['diagnostics','log-trace'].map(id=>readFileSync('src/'+id+'.js','utf8')).join('\n');
function fixture(){
 let now=20;const batch=new Map();
 const events={addEventListener(){},removeEventListener(){}};
 const ctx=vm.createContext({document:events,window:events,$:()=>events,navigator:{},previewSync:{request(){}},cancelAnimationFrame(){},
  crypto:require('node:crypto').webcrypto,performance:{now:()=>++now/10},
  setTimeout(fn,ms){batch.set(fn,ms);return fn},clearTimeout(fn){batch.delete(fn)},setInterval(){}});
 vm.runInContext(src,ctx);
 return {ctx,log:ctx.letterLog,rows:()=>{
  for(const [fn,ms] of batch)if(ms===24&&batch.delete(fn))fn();
  return Array.from(ctx.letterLog.events().filter(x=>x.code.startsWith('CP_')));
 }};
}
const sentinel='合成私密前缀不可入库';
function start(surface,withLocal=true,active=true){
 const f=fixture(),{log,rows,ctx}=f;
 if(active)log.configure(1,'补全');
 const pred=log.axes.source.indexOf('逐字模型'),rule=log.axes.source.indexOf('规则');
 assert.equal(pred,36);assert.equal(rule,1);
 const {begin,offered,received}=ctx.letterCompletionLog,owner={},seq=7;
 const message={prediction:{prefix:sentinel},suffix:withLocal?'独有候选明细测试词':''};
 const trace=begin(surface);
 trace.request();trace.step('CP_CONTEXT');trace.route(withLocal?'rule':'prediction');
 if(withLocal)trace.step('CP_GENERATE');
 offered(owner,seq,trace,message,withLocal?1:0);
 const deliver=(n,data=[],target=owner,id=seq)=>received(target,id,n,data);
 return {...f,message,deliver,pred,rule,trace,owner,seq,
  count:(code,which=pred)=>rows().filter(x=>x.code===code&&x.values.source===which).length};
}
for(const surface of ['form','window','split']){
 const f=start(surface),{deliver,count,rule,rows}=f;
 assert.equal(f.message.measure,true);
 deliver(1);deliver(10,[1,6345]);deliver(6);assert.equal(count('CP_SHOWN'),0);
 deliver(12);deliver(12);deliver(10,[1,6345]);deliver(11,[1,10405]);
 assert.equal(count('CP_OFFER',rule),1);
 assert.equal(count('CP_SHOWN',rule),1);
 assert.equal(count('CP_SHOWN'),0);
 assert.equal(count('CP_ACCEPT'),0);
 deliver(7); // Unopened model option cannot be accepted in telemetry.
 assert.equal(count('CP_ACCEPT'),0);
 deliver(6);deliver(6);deliver(7);deliver(7);deliver(2);deliver(9);deliver(9);
 assert.equal(count('CP_SHOWN'),1);
 assert.equal(count('CP_ACCEPT'),1);
 assert.equal(count('CP_UNDO'),1);
 assert.equal(count('CP_ACCEPT',rule),0);
 assert.equal(count('CP_UNDO',rule),0);
 assert.equal(count('CP_CACHE'),1);
 const first=rows().find(e=>e.code==='CP_FIRST_READY');
 const done=rows().find(e=>e.code==='CP_PREDICT_END');
 assert(first&&done);
 assert(Math.abs(first.ms-6.345)<.01&&Math.abs(done.ms-10.405)<.01);
 assert(!JSON.stringify(f.log.report()).includes(sentinel));
 assert(!JSON.stringify(f.log.report()).includes('独有候选明细测试词'));
 const snapshot=f.log.report(),entry=audit(snapshot);
 assert.equal(entry.direct.complete,1);
 assert.equal(entry.direct.sampled.nativeInputs,1);assert.equal(entry.direct.sampled.accepted,1);
 assert.equal(entry.direct.sampled.sent,1);assert.equal(entry.direct.sampled.ended,1);
 assert.equal(entry.direct.cacheReuse,1);
 assert.equal(entry.direct.accepted,1);
 assert.equal(entry.direct.undone,1);
 assert.equal(entry.completeModelReceipts,0);
 for(const code of ['CP_FIRST_READY','CP_SHOWN','CP_PREDICT_END','CP_CACHE']){
  const proof=snapshot.proof.filter(e=>e.code!==code||e.values.source!==f.pred);
  assert.equal(audit({...snapshot,proof}).direct.complete,0,code);
 }
 const corrupt=structuredClone(snapshot);
 corrupt.proof.find(e=>e.code==='CP_PREDICT_END').ms=1;
 assert.equal(audit(corrupt).direct.complete,0);
 const extra=structuredClone(snapshot);
 extra.proof[0].extra=sentinel;
 assert.throws(()=>audit(extra));
 const direct=start(surface,false);
 direct.deliver(1);direct.deliver(12);direct.deliver(10,[0,14022]);direct.deliver(6);direct.deliver(8);direct.deliver(8);
 direct.deliver(7);direct.deliver(11,[0,22301]);
 assert.equal(direct.count('CP_OFFER'),0);
 assert.equal(direct.count('CP_SHOWN'),1);
 assert.equal(direct.count('CP_REJECT'),1);
 assert.equal(direct.count('CP_ACCEPT'),0);
 for(const [code,key] of [[13,'cancelled'],[14,'timeout'],[15,'unavailable'],[16,'writeFailed']]){
  const test=start(surface,false);
  if(code!==16)test.deliver(12);
  test.deliver(code);test.deliver(code);test.deliver(10,[0,1]);test.deliver(6);test.deliver(5);
  test.rows();const {sampled:c}=audit(test.log.report()).direct;
  assert.equal(c.prepared,1);assert.equal(c.sent,code===16?0:1);
  assert.equal(c[key],1);assert.equal(c.shown,0);assert.equal(c.invalid,0);
 }
 const missed=start(surface,false);
 missed.deliver(12);missed.deliver(11,[1,8000]);missed.rows();
 assert.equal(audit(missed.log.report()).direct.sampled.endedWithoutPaint,1);
 missed.deliver(6);missed.deliver(7);missed.rows();
 const later=audit(missed.log.report()).direct;
 assert.equal(later.sampled.shown,1);assert.equal(later.sampled.accepted,1);
 assert.equal(later.sampled.first,0);assert.equal(later.complete,0);
 const hidden=start(surface,false);
 hidden.deliver(12);hidden.deliver(10,[0,400]);hidden.deliver(11,[0,600]);hidden.deliver(5);hidden.rows();
 assert.equal(audit(hidden.log.report()).direct.sampled.endedWithoutPaint,1);
 const lost=start(surface,false);lost.rows();
 assert.equal(audit(lost.log.report()).direct.sampled.unconfirmed,1);
 const original=start(surface);
 original.deliver(1);original.deliver(12);original.deliver(10,[0,450]);original.deliver(6);original.deliver(2);original.deliver(7);original.deliver(4);
 assert.equal(original.count('CP_ACCEPT'),0);
 assert.equal(original.count('CP_ACCEPT',rule),1);
 assert.equal(original.count('CP_UNDO',rule),1);
 const stale=start(surface);
 stale.deliver(12);
 stale.deliver(6,[],{},7);stale.deliver(6,[],stale.owner,6);
 for(const data of [[true,0],[2,23],[1,-3],[1,10000001],[1,1,1],[1,sentinel],null])stale.deliver(10,data);
 assert.equal(stale.count('CP_FIRST_READY'),0);
 stale.deliver(10,[1,400]);stale.deliver(10,[1,410]);stale.deliver(11,[1,399]);stale.deliver(11,[0,501]);
 assert.equal(stale.count('CP_FIRST_READY'),1);
 assert.equal(stale.count('CP_PREDICT_END'),0);
 stale.log.newDocument();stale.deliver(11,[1,500]);stale.deliver(6);
 assert.equal(stale.count('CP_PREDICT_END'),0);assert.equal(stale.count('CP_SHOWN'),0);
 const off=start(surface,false,false);
 assert(!Object.hasOwn(off.message,'measure'));
 off.deliver(10,[0,9222]);off.deliver(6);off.deliver(7);
 assert.equal(off.count('CP_ACCEPT'),0);
}
console.log('PASS synthetic form / window / split receipts, pending, dispatched, no paint, late-only paint, duplicate, other source, undo, expiry, document, invalid metadata and mutually exclusive outcomes');
