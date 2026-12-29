'use strict';
// Count the existing, non-stateful tests in a private copy of the rule module.
// No timing threshold, global prototype changes or product instrumentation.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../src/professional-review.js'),'utf8');
const reads={historical:0,quotes:0,conditional:0};
function watch(rules){
 for(const [name,re] of Object.entries(rules)){
  assert.ok(!re.global&&!re.sticky);
  const test=re.test.bind(re);
  re.test=value=>{reads[name]++;return test(value)};
 }
}
const end='return Object.freeze({review,labels});';
assert.ok(source.includes(end));
const review=vm.runInNewContext(source.replace(end,'watch({historical,quotes,conditional});'+end)+
 '\nprofessionalReview.review',{watch},{timeout:500});
const rows=['😀 测试说明','交接台账尚未确认','交接台账已经确认',
 '施工申请尚未审批','此前施工申请已经审批','施工申请已经审批',
 '维修项目尚未开展','“维修项目已经开展”','维修项目已经开展',
 '具体协调事项尚未明确','请相关单位协助处理','详见附件'];
const body=rows.join('。 \n')+'。';
const input={kind:'工作联系函',body,attachments:[]},result=review(input);
assert.equal(JSON.stringify(result),JSON.stringify(require('../src/professional-review.js').review(input)));
assert.deepEqual(Array.from(result,r=>r.id),['REQ','STATUS','ATT']);
assert.deepEqual(Array.from(result[1].evidence,a=>a.quote),[rows[1],rows[2]]);
for(const {evidence} of result){
 assert.ok(Object.isFrozen(evidence));
 for(const a of evidence){
  assert.ok(Object.isFrozen(a));
  assert.deepEqual(Object.keys(a),['start','end','quote']);
  assert.equal(body.slice(a.start,a.end),a.quote);
 }
}
console.log(JSON.stringify({clauses:rows.length,reads}));
assert.equal(reads.historical,rows.length);
assert.equal(reads.quotes,rows.length-1);
assert.equal(reads.conditional,rows.length-2);
// Excluded clauses still break the pair, even if the facts on either
// side would conflict. The first STATUS in the long sample is deduplicated.
assert.equal(review({kind:'函',body:rows.slice(6,9).join('。')}).length,0);
assert.equal(review({kind:'函',body:'维修项目尚未开展。若条件允许再安排。维修项目已经开展。'}).length,0);
// Removing a historical sentence makes both approvals adjacent. No state
// survives the review or leaks into the next document's locators.
const edited=body.replace(rows[4],'');
const changed=review({kind:'工作联系函',body:edited,attachments:['附件清单']});
assert.deepEqual(Array.from(changed,r=>r.id),['REQ','STATUS','APPROVAL']);
assert.deepEqual(Array.from(changed[2].evidence,a=>edited.slice(a.start,a.end)),[rows[3],rows[5]]);
console.log('PASS review clause reuse, adjacent status boundaries and UTF-16 evidence');
