'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const compiled=require('./load-mac-context.cjs');
const engine=require('node:vm').runInNewContext(compiled+'\nletterContextCompletion',Object.create(null));
function options(left,extra={}){
 const r=engine.suggest({left,kind:'工作联系函',...extra});
 if(!r)return [];
 const all=Array.from(r.alternatives||[r.suffix]);
 assert.equal(all[0],r.suffix);
 assert.ok(all.length<=5);
 assert.ok(all.every(x=>x.length<=Math.min(64,extra.room??64)&&/[\u3400-\u9fff]/u.test(x)));
 assert.equal(new Set(all.map(x=>x.replace(/^[，。；]|[，。；]$/gu,''))).size,all.length,'punctuation-only duplicates');
 return all;
}
test('the same request uses the right object in the active document',()=>{
 const docs=[['配电柜标识不清','回路标识'],['发票信息有差异','开票信息'],
  ['供水水箱需要保洁','清洗记录'],['物业费明细有差异','计费面积']];
 for(const [topic,word] of docs){
  assert.equal(options(topic+'。\n请核对')[0],word);
  assert.equal(options('请核对',{heading:topic})[0],word);
  assert.ok(!options('请核对').includes(word));
  assert.ok(!options(topic+'。\n请核对',{room:1}).includes(word));
 }
 assert.equal(options('电梯维保计划。另需处理发票。\n请核对')[0],'开票信息');
});
test('work in progress, follow-up after repair, and closed requests are distinct',()=>{
 const pending=options('门禁已报修，维修人员尚未到场。\n后续由值班人员');
 const done=options('门禁故障已排除，现场复测正常。\n后续由值班人员');
 assert.match(pending[0],/到场/);
 assert.match(done[0],/复查|记录/);
 assert.doesNotMatch(done.join(''),/报修|故障|到场/);
 assert.deepEqual(options('水泵故障已解决。\n请贵单位'),[]);
 assert.deepEqual(options('此前已经取消电梯检修。\n请贵单位'),[]);
 assert.deepEqual(options('该项方案仍待审批'),[]);
});
test('explicit verbs and follow-up stages take precedence over a broad domain',()=>{
 assert.match(options('电表倍率需要复核。\n请查阅')[0],/台账/);
 assert.match(options('新风系统需检修。\n请检查')[0],/风口|送风/);
 assert.match(options('园林养护费用结算。\n请补充提供')[0],/工程量/);
 assert.match(options('绿化苗木质保期。\n请补充提供')[0],/质保/);
 assert.match(options('楼道堆物占用通道，双方约定清走。\n请于')[0],/^约定时间内/);
 assert.match(options('请于')[0],/^收到本函后/);
 assert.ok(!options('施工尚未结束，雨后复查发现，').length);
});
test('unfinished phrases, compound titles and short alternatives',()=>{
 assert.ok(options('请按区域分').includes('批'));
 assert.ok(options('关于供水水箱清',{kind:'通知',title:true}).includes('洗的通知'));
 assert.equal(options('按计划轮流清')[0],'洗');
 assert.ok(!options('检查管道固定').includes('资产'));
 assert.ok(!options('调整结算天数').includes('据'));
 assert.ok(options('请提前准备相关资').includes('料'));
 assert.deepEqual(options('关于配电柜的',{kind:'通知',title:true,room:0}),[]);
});
test('no reading from protected roles and no transfer of live private tokens',()=>{
 for(const left of ['配电柜运行正常。电话请核对','发票经办人签字','住户姓名请核对','发票号码仍待审批','不需要检查配电柜，建议','严禁申请报销，现请核对']){
  assert.deepEqual(options(left),[],left);
 }
 const s='联系人成某甲，电话12345678901。\n请核对';
 assert.doesNotMatch(options(s).join(''),/某甲|12345678901/);
 assert.deepEqual(options('电梯维保。\n请核对',{kind:'未知'}),[]);
});
