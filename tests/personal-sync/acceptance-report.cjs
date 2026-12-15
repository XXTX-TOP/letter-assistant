'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {checks,evaluate,report}=require('./acceptance.cjs');
const {html}=require('./report.cjs');
// Synthetic receipts exercise the reporter only. They never count as sync runs.
const meta={startedAt:'2026-01-01T00:00:00.000Z',durationMs:16,node:'<script>',platform:'test'};
const ids=checks.map(c=>c.id);
function tap(done=ids,fail=false){
 const stdout=['TAP version 13',(fail?'not ':'')+'ok 1 - synthetic',
  ...done.map(id=>'# LA05 PASS '+id),'1..1','# tests 1','# pass '+Number(!fail),
  '# fail '+Number(fail),'# cancelled 0','# skipped 0','# todo 0'].join('\n');
 return {status:Number(fail),stdout};
}
test('只有单项测试完整通过并按顺序提交全部回执才可通过',()=>{
 const ok=tap(),last=ids.at(-1);
 assert.equal(evaluate(ok).status,'passed');
 for(const result of [
  {status:0,stdout:''},{...ok,status:1},{...ok,status:null,signal:'SIGTERM'},
  {status:0,stdout:ok.stdout.replace('# skipped 0','# skipped 1')},
  {status:0,stdout:ok.stdout.replace('# cancelled 0','# cancelled 1')},
  {status:0,stdout:ok.stdout.replace('# todo 0','# todo 1')},
  {status:0,stdout:ok.stdout.replace('1..1','1..2')},
  {status:0,stdout:ok.stdout.replace('# skipped 0','# skipped ')},
  tap(ids.slice(0,-1)),tap(ids.toReversed()),tap([...ids,last]),tap(['unknown',...ids])
 ]){
  const outcome=evaluate(result);
  assert.equal(outcome.status,'blocked');assert.equal(outcome.completed,0);
  assert.ok(report(meta,outcome).checks.every(s=>s.result==='unverified'));
 }
});
test('失败在第几步就停在哪一步，跳过的内容不写成事实',()=>{
 const data=report(meta,evaluate(tap(ids.slice(0,2),true)));
 assert.equal(data.status,'failed');
 assert.deepEqual(data.checks.slice(0,4).map(c=>c.result),['passed','passed','failed','unverified']);
 assert.ok(!html(data).includes('393,244'));
 assert.equal(evaluate(tap(ids,true)).status,'failed');
 assert.equal(evaluate({status:1,stdout:'# mount NSCocoaErrorDomain 512\n'+tap([],true).stdout}).status,'blocked');
});
test('离线报告不带主动内容或原始日志，本机通过时真机仍待验',()=>{
 const input=tap();input.stdout+='\n# /private/Account-Secret';
 const data=report(meta,evaluate(input)),page=html(data);
 assert.equal(data.realICloudTested,false);assert.equal(data.realTwoMacTested,false);
 assert.equal(data.storeAppTested,false);assert.equal(data.authorization,'mock');
 assert.match(page,/两台 Mac 联机验收 <small>待验证/);
 assert.match(page,/&lt;script&gt;/);
 assert.doesNotMatch(page,/<script|\b(?:href|src)=|Account-Secret/i);
 assert.ok(!JSON.stringify(data).includes('Account-Secret'));
 assert.equal(page.match(/scope="row"/g).length,ids.length);
});
