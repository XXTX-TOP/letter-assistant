// Single synthetic committed edits through the same local paths as an AppKit field.
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const ask=require('./query-mac-continuation.cjs');
test('prefer the concrete object just mentioned over a generic verb guess',()=>{
 for(const [prior,typing,suffix] of [
  ['设备间需要设置临时防护。','请补充临时防','护'],
  ['请复核表计倍率以及原始读数。','另一个回路也要保留原','始读数'],
  ['回路标识与图纸不符。','请更新回','路标识'],
  ['请追查设备巡检记录。','请补交设备巡','检记录'],
  ['纪要需列明责任分工和办理时限。','建议列明办理时','限'],
  ['培训签到表由各组保管。','请附上培','训签到表'],
  ['保洁作业应避开早高峰。','明天的保','洁作业'],
  ['出入口标识需要调整。','请检查出入','口标识'],
  ['门禁系统和消防系统需要联调。','请单独测试门','禁系统'],
  ['核对竣工图纸与移交清单。','请补交竣','工图纸'],
  ['跟踪检查防火卷帘。','请再检查防火卷','帘'],
  ['本周要复查电缆桥架。','请在图纸上标注电缆桥','架'],
  ['本次核对水泵运行记录。','请一并提交水泵运','行记录']
 ]){
  for(const join of ['','\n']){
   const query=prior+join+typing;
   const result=ask(query);
   assert.equal(result.primary,suffix,query+' '+JSON.stringify(result.options));
   assert.ok(result.options.length<=5&&new Set(result.options).size===result.options.length);
  }
 }
});
test('resolve a shared start from this title and this document alone',()=>{
 const query='请补交设备巡';
 assert.equal(ask(query,{heading:'关于设备巡检记录的函'}).primary,'检记录');
 assert.equal(ask(query,{heading:'关于设备巡检计划的函'}).primary,'检计划');
 assert.notEqual(ask(query).primary,'检计划');
 assert.equal(ask('培训签到表有缺页。\n请补交培',{kind:'报告'}).primary,'训签到表');
 assert.notEqual(ask('培训签到表有缺页。\n请补交培',{room:2}).primary,'训签到表');
});
test('never repeat draft strings or borrow sensitive or superseded context',()=>{
 for(const prefix of ['联系人培训签到表','不要提供培训签到表','已办结培训签到表','暂缓补交培训签到表','不涉及培训签到表']){
  assert.ok(!ask(prefix+'。\n请补交培').options.includes('训签到表'),prefix);
 }
 for(const item of ['未公开单位','秋云新村','蓝桥服务处','一零二室','研发丙组','张三']){
  const input='本次需要提交'+item+'。\n请提交'+item[0];
  assert.ok(!ask(input).options.some(x=>x.startsWith(item.slice(1))),item);
 }
 assert.ok(!ask('核对培训签到表。另一个议题是车位收费。\n请提交培').options.includes('训签到表'));
 assert.ok(!ask('培训签到表由各组保管。\n不要提交培').options.includes('训签到表'));
});
