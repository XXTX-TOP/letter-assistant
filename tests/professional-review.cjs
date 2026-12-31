'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {review}=require('../src/professional-review.js');
const cases=name=>JSON.parse(fs.readFileSync(path.join(__dirname,'professional-review-'+name+'.json'),'utf8'));
function evaluate(rows){
 const detail=[];let tp=0,fp=0,fn=0,exact=0;
 for(const x of rows){
  const body=x.p.join('\n'),input={kind:x.kind,body,attachments:x.attachments};
  const before=JSON.stringify(input),out=review(input),actual=out.map(x=>x.id).sort(),gold=x.expected.slice().sort();
  assert.equal(JSON.stringify(input),before,'input mutated');
  for(const row of out){
   assert.equal(typeof row.label,'string');assert(row.evidence.length);
   for(const a of row.evidence){assert(Number.isInteger(a.start)&&Number.isInteger(a.end)&&a.start>=0&&a.end<=body.length&&a.end>a.start);assert.equal(body.slice(a.start,a.end),a.quote)}
  }
  const extra=actual.filter(x=>!gold.includes(x)),miss=gold.filter(x=>!actual.includes(x));
  tp+=actual.length-extra.length;fp+=extra.length;fn+=miss.length;exact+=!extra.length&&!miss.length;
  detail.push({id:x.id,extra,miss});
 }
 return {count:rows.length,tp,fp,fn,exact,detail};
}
const old=evaluate(cases('old22')),hold=evaluate(cases('holdout48'));
assert.equal(old.count,22);assert.equal(old.exact,22);assert.equal(old.fp,0);
assert.equal(hold.count,48);assert.equal(hold.fp,0);assert(hold.tp>=15&&hold.exact>=45,JSON.stringify(hold));
assert.deepEqual(review({kind:'合同',body:'请协助处理。具体事项尚未明确。'}),[]);
assert.deepEqual(review({kind:'函',body:'x'.repeat(20001)}),[]);
assert.deepEqual(review({kind:'函',body:'详见附件。',attachments:null}),[]);
const emoji='😀 合成条目。\n交接记录尚未确认。\n交接记录已经确认。';
const r=review({kind:'报告',body:emoji,attachments:[]});
assert.equal(r[0].id,'STATUS');assert.equal(emoji.slice(r[0].evidence[0].start,r[0].evidence[0].end),'交接记录尚未确认');
console.log('Professional review synthetic old22',old.exact+'/'+old.count,'heldout48',hold.exact+'/'+hold.count,'FP',hold.fp,'FN',hold.fn,'UTF16/closed scope PASS');
require('./professional-review-work.cjs');
