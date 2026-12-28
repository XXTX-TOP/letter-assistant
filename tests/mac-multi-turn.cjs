'use strict';
// Main entry, real embedded data, synthetic committed text. No model or GUI.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const query=require('./query-mac-continuation.cjs');

function first(text,desired,settings){
 const q=query(text,settings);
 assert.equal(q.primary,desired,text+' '+JSON.stringify(q.options));
 assert.ok(!desired||q.options.includes(desired));
 return q.options;
}
test('the same verb can name classroom, team or service follow-up work',()=>{
 first('办公室发来工作群消息，请查看置','顶消息');
 first('员工参加完岗前培训。\n请提交学','习心得');
 first('各班准备召开家长会。\n请各位家长填写参','会回执');
 first('车辆在入口排队，请保持通','道畅通');
 first('请核对电子发票的票据类','型');
 first('表计倍率复','核');
 first('请提交费用报','销');
 first('请准备合同复','印件');
 first('请查看航班起','飞时间');
 assert.ok(!query('请查看航班发').options.includes('车时间'));
 first('请给新生办理入','学手续');
 first('请给新员工办理入','职手续');
});
test('follow the current subject and action without forcing a noun from the previous one',()=>{
 for(const mark of ['。','。\n','，']){
  const before='供水泵有异响'+mark;
  assert.deepEqual(first(before+'请调取','运行记录'),['运行记录','巡检记录','维保记录']);
  assert.deepEqual(first(before+'请记录','进水压力'),['进水压力','出水压力','运行参数']);
  first(before+'请记录进水','压力');
 }
 first('现场发现外墙渗漏情况。请标注','渗漏部位');
 first('供水泵异响。设备已停运，另就会议讨论。\n请记录','会议纪要');
 assert.doesNotMatch(query('供水泵异响。另就食堂安排。\n请记录').options.join(' '),/泵|水压|运行参数/);
 first('隐蔽工程验收记录尚缺。\n请补齐隐蔽工','程验收记录');
 first('公共能耗分摊明细附后。\n请复核公共能','耗分摊明细');
 first('现有生活水箱清洗消毒记录。\n请调取生活水','箱清洗消毒记录');
});
test('retain short and long choices for common stems and finish compounds before moving on',()=>{
 const choices=first('关于施工','',{heading:'关于施工单位'});
 assert.deepEqual(choices.slice(0,3),['单位','人员','现场']);
 assert.deepEqual(first('请派员排查管道渗','漏原因').slice(0,2),['漏原因','漏']);
 assert.ok(first('请安排维','修').includes('保'));
 first('请安排电梯维','保');
 first('开关跳闸，请检查电','源');
 assert.match(query('客梯有异响，请检查电').primary,/^梯/u);
 first('排班，请申请换','班');
 first('售后，请申请换','货');
 first('请物业服务','中心');
 first('请缴纳物业服务','费');
 const heading='关于施工单位';
 const contact=first('请联系物业服务','中心',{heading});
 assert.ok(!contact.includes('工单')&&!contact.includes('费'));
 first('请缴纳物业服务','费',{heading});
 first('档案中有消火栓测试记录。\n请及时调取消火','栓测试记录');
});
test('document retrieval is distinct from cancellation even across a modifier',()=>{
 const context='档案中有消防水泵运行记录。\n';
 for(const lead of ['请','请及时','请贵单位','请各部门']){
  first(context+lead+'调取消','防水泵运行记录');
  first(context+lead+'调取消防','水泵运行记录');
 }
 for(const veto of ['请取消','请取消消防','请勿调取消防','请协调取消','已协调取消。请调取','空调取消。请核对']){
  assert.deepEqual(query(context+veto).options,[],veto);
 }
 for(const done of [context+'请调取消防水泵运行记录','请贵单位协助整理消防联动测试记录'])
  assert.doesNotMatch(query(done).options.join(' '),/运行参数|供水压力|水位变化|设备状态/u);
});

test('keep the subject for an actual equipment failure but never a revoked document',()=>{
 for(const join of ['。','，','。\n']){
  assert.match(query('屋面防水层失效'+join+'建议').primary,/渗漏|渗水|防水/u);
  assert.equal(query('屋面防水层失效的通知已失效'+join+'建议').options.length,0);
 }
});

test('specific topic objects keep the applicable alternatives from the ordinary form path',()=>{
 first('园区将分区消杀。请提前告知','消杀时间');
 first('书展打算重新布展。请提供','展品清单');
 first('近期准备组织读书会。烦请整理','阅读笔记');
 first('下月准备签订合同。请复核','合同内容');
 const speech=first('本次议题涉及业态调整。请整理发言','摘要');
 for (const choice of ['提纲','材料']) assert.ok(speech.includes(choice));
 const billing=first('有几张票据需要补开。请梳理开票','信息');
 for (const choice of ['申请','资料','要求','流程']) assert.ok(billing.includes(choice));
});

test('fire-water equipment needs an actual leak clue and retrieval stops only at the full name',()=>{
 for(const term of ['消防水箱','消防水泵','消防水泵运行记录']){
  const choices=query('档案里有'+term+'。\n请').options;
  assert.doesNotMatch(choices.join(' '),/渗漏|渗水|防水层/u);
 }
 assert.match(query('消防水泵出现渗水。\n请').primary,/渗漏|渗水/u);
 first('请及时调取消防水泵运行记录。\n请核对','消防水泵运行记录');
 first('档案里有消防水泵运行记录表。\n请调取消防水泵运行记录','表');
});

test('construction recipients do not create a service ticket across word boundaries',()=>{
 first('外墙渗水，请施工单位尽快','排查渗漏原因。');
 first('地下室外墙有渗水痕迹，请施工单位尽快排','查渗漏原因。');
 first('电梯运行异响，请施工单位尽快','安排电梯维保人员到场检查。');
 first('收到维修工单，请贵单位','核实业主反映的问题。');
});

test('open verb tails rely on the nearest safe clause and keep specific menus intact',()=>{
 const rain='屋面防水层起鼓，顶楼住户反映雨后漏水。请贵司尽快查';
 assert.ok(first(rain,'明渗漏原因').includes('找漏水点'));
 first(rain,'明',{room:1});
 first('本季度预算执行进度偏慢。请各部门认真分','析预算执行偏差');
 first('项目会议材料已汇总，请办公室及时印','发会议材料');
 first('请维保单位按期保养电梯。请各位业主乘梯时注','意');
 first('请维保单位按期保养电梯。请各位业主乘梯时注意','安全');
 assert.ok(first('请相关单位做好现场','管理').includes('安全防护'));
 assert.deepEqual(first('请做好施工现场',''),['协调','围护']);
 for(const text of ['屋面漏水。会议改期。请贵司尽快查','屋面漏水。另请办公室尽快查'])
  assert.ok(!query(text).options.some(x=>/漏|渗/u.test(x)));
 for(const text of ['请勿尽快查','请勿认真分','请不要尽快查'])
  assert.deepEqual(query(text).options,[]);
});

test('a complete assignee keeps the requested work through every committed Han',()=>{
 for(const [prefix,work] of [
  ['电梯运行有异响。请贵单位安排人员','到场核查电梯运行情况'],
  ['车库照明故障，建议安排维修人员','排查照明线路及灯具'],
  ['地下室漏水。请贵单位安排人员','排查渗漏原因']
 ]){
  for(let i=0;i<work.length;i++)
   first(prefix+work.slice(0,i),work.slice(i)+'。');
  assert.equal(query(prefix+work).options.filter(Boolean).length,0);
 }
 first('电梯运行有异响。请贵单位安排人','员');
 assert.ok(first('请安排人员','到场').includes('检查'));
 first('车库出入口停车受阻。请贵单位安排人员','核实车辆通行条件。');
 first('地下车库门禁故障，请贵单位安排人员','检查相关设备和线路。');
 first('地下室漏水，建议安排维修人员','排查渗漏原因。');
 for(const prefix of ['电梯异响。请不要安排人员','车库照明已经修复。请贵单位安排人员'])
  assert.deepEqual(query(prefix).options,[]);
 assert.ok(!query('电梯异响。另请安排人员').options.some(x=>/电梯/.test(x)));
});
