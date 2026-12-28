'use strict';
// Run directly with node --test tests/mac-reference-continuation.cjs. No host or model.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../src/mac-reference-continuation.js'),'utf8');
const api=vm.runInNewContext(source+'\nmacReferenceContinuation');
const get=(history,clause,heading='',room=64)=>{
 const out=api.suggest(Object.freeze({clause,history,heading,room}));
 assert.ok(Array.isArray(out)&&out.length<=5);
 assert.equal(new Set(out).size,out.length);
 for(const suffix of out){
  assert.match(suffix,/^[\u3400-\u9fff]+$/u);
  assert.ok(suffix.length<=room);
  assert.doesNotMatch(suffix,/通过验收|合格|确认完成|已完成|已落实|批准|承诺|电话|账号|张某|限期|签字|具体地址/u);
 }
 return [...out];
};

const examples=[
 ['归档目录里有隐蔽工程验收记录。','请补齐','隐蔽工程验收记录'],
 ['这次要查生活水箱清洗消毒记录。','请调取','生活水箱清洗消毒记录'],
 ['技术资料包括二次供水水质检测报告。','请提供','二次供水水质检测报告'],
 ['会议资料中附有电梯限速器校验报告。','请查阅','电梯限速器校验报告'],
 ['现场需要比对公共能耗分摊明细。','请复核','公共能耗分摊明细'],
 ['交接资料含备用钥匙领用登记表。','请核对','备用钥匙领用登记表'],
 ['本次交付涉及承接查验问题清单。','请更新','承接查验问题清单'],
 ['档案中涉及消防联动测试记录。','请贵单位协助整理','消防联动测试记录'],
 ['现场反馈涉及疏散指示标识。','请检查','疏散指示标识'],
 ['档案中附有供水泵运行记录。','请调取','供水泵运行记录'],
 ['图纸中标有排烟风机控制柜。','请现场检查','排烟风机控制柜'],
 ['交接资料包括备品备件出入库明细。','请逐项核对','备品备件出入库明细']
];
test('reconstruct the referenced noun from the first committed character onward',()=>{
 assert.ok(Object.isFrozen(api));
 const failed=[];
 for(const [p,verb,term] of examples){
  for(let n=0;n<=term.length;n++){
   const clause=verb+term.slice(0,n),actual=get(p+'\n',clause);
   if(n===term.length?actual.length:actual[0]!==term.slice(n)){
    failed.push([p,clause,term.slice(n),actual]);break;
   }
  }
 }
 assert.deepEqual(failed,[]);
});
test('a different verb changes the semantic role, not just the prefix',()=>{
 const tasks=[
  ['实际巡查对象为供水泵。','请记录',/压力|读数|运行参数/u,/记录$|报告/u],
  ['实际巡查对象为供水泵。','请调取',/记录|台账/u,/读数$|压力$/u],
  ['检查对象为防火门。','请复查',/门扇|闭门器|门框/u,/台账|清单/u],
  ['本次复测涉及分项计量。','请比对',/读数|用量|倍率/u,/巡查|故障/u],
  ['专题讨论围绕车库排水沟。','请标注',/位置|点位|范围|走向/u,/报告|记录/u],
  ['问题集中在外墙渗水。','请记录',/部位|范围|位置/u,/报告|维修完毕/u],
  ['现场有配电柜运行记录。','请检查',/接线端子|柜体|标识/u,/运行记录$/u],
  ['本次移交涉及竣工图纸。','请核对',/竣工图纸|图纸版本|图纸目录/u,/现场维修/u],
  ['事项涉及备品备件。','请盘点',/备品备件|库存/u,/证件|报告/u],
  ['本段讨论装修报备。','请查阅',/资料|清单|记录/u,/施工|停工/u]
 ];
 for(const [history,clause,want,avoid] of tasks){
  const out=get(history,clause);
  assert.ok(out.length>=2,history+clause);
  assert.match(out[0],want,history+clause);
  assert.ok(out.every(x=>!avoid.test(x)),out.join('/'));
 }
});
test('honor coordinated objects, the current topic and the most specific evidence',()=>{
 const both='需留存供水泵运行记录、供水泵维保记录。';
 const choices=get(both,'请调取供水泵');
 assert.ok(choices.includes('运行记录')&&choices.includes('维保记录'));
 assert.equal(get('这次讨论电梯限速器校验报告。','请调取限速')[0],'器校验报告');
 assert.equal(get('另附隐蔽工程验收资料。','隐蔽工')[0],'程验收资料');
 assert.equal(get('材料中有外墙淋水试验记录。\n请按原件核对。','请补充外墙淋')[0],'水试验记录');
 assert.equal(get('','请调取供水泵运','关于供水泵运行记录的函')[0],'行记录');
 assert.equal(get('原先讨论电梯维保。现需核查生活水箱清洗记录。','请调取','关于电梯检验的函')[0],'生活水箱清洗记录');
 assert.equal(get('报送事项改为供水泵维保记录。','请提供供水')[0],'泵维保记录');
 assert.deepEqual(get('本次交接涉及供水泵运行记录。','请调取供水泵运行记','',1),['录']);
 assert.deepEqual(get('本次交接涉及供水泵运行记录。','请调取供水泵运','',1),[]);
});
test('a withdrawn topic, unsupported facts or a change of task cannot seed a suggestion',()=>{
 const old='档案内有电梯维保记录。';
 for(const addition of ['文件已撤回。','计划取消。','不再提供电梯维保记录。','无须查阅。','暂缓。','待审批。','请勿转发。','尚未确认。','本次验收通过。','本次申请被退回。','接下来改为讨论活动场地。','接下来是员工午餐安排。','特此通知。']){
  assert.deepEqual(get(old+addition,'请调取','关于电梯维保记录的函'),[],addition);
 }
 for(const clause of ['另请核对','下一项请调取','请勿调取','请核对发票抬','请批准','请支付','已调取','请调取电梯维保记录','请调取张','请调取该户地址','请告知具体金额','请提供门禁']){
  assert.deepEqual(get(old,clause),[],clause);
 }
 assert.deepEqual(get('供水泵运行记录。改为查阅电梯维保记录。','请调取供'),[]);
 assert.deepEqual(get('供水泵运行记录。','请调取电梯','关于电梯维保记录的函'),[]);
});
test('no literal copying, numeric data, sensitive fields, links, or persistent context',()=>{
 for(const marker of ['收件人张某','申请人李工','地址为测试路','联系电话','房号','密码','账号','文号','某栋','已同意','金额','本月三日','十八号楼','证件号码','A座','123','http://test.invalid']){
  assert.deepEqual(get(marker+'的供水泵运行记录。','请查阅供水'),[],marker);
 }
 assert.deepEqual(get('匿名项目别称青岚梦境检测凭据。','请调取青岚'),[]);
 const prior=get('供水泵运行记录。','请调取供水泵');
 prior.push('篡改');
 assert.deepEqual(get('','请调取供水泵'),[]);
 assert.ok(!get('供水泵运行记录。','请调取供水泵').includes('篡改'));
 for(const bad of [null,undefined,{}, {clause:'请核对',history:5},{clause:'请核对',history:'电梯维保记录。',heading:{}},
  {clause:'请核对',history:'电梯维保记录。',room:-1},{clause:'请核对',history:'电梯维保记录。',room:NaN},
  {clause:'请核对',history:'甲'.repeat(641)+'电梯维保记录。'}]){
  assert.equal(api.suggest(bad).length,0);
 }
});
test('the most recent operation owns the suggestion, including across lists and disputed statements',()=>{
 const files='本次交接包括供水泵运行记录与供水泵维修报告。';
 const docs=get(files,'请查阅');
 assert.deepEqual(docs.slice(0,2),['供水泵维修报告','供水泵运行记录']);
 assert.ok(!docs.includes('运行记录'));
 const moved='前期报送电梯维保记录，接下来讨论备品备件盘点。';
 assert.deepEqual(get(moved,'请调取电梯'),[]);
 assert.deepEqual(get('供水泵运行记录，另就食堂安排。','请查阅','关于供水泵的函'),[]);
 assert.deepEqual(get('设备档案内有电梯维保记录，后一项是员工午餐安排。','请查阅电梯'),[]);
 assert.deepEqual(get('设备退库手续尚未办结，供水泵运行记录另附。','请查阅'),[]);
 assert.deepEqual(get('供水泵运行记录，合同已撤回。','请核对'),[]);
 assert.deepEqual(get('资料涉及配电柜。','请复核门禁系统'),[]);
 assert.deepEqual(get('此件涉及固定资产。','请检查电梯'),[]);
 assert.ok(!get('供水泵运行记录。','请调取').includes('运行记录'));
});
test('properties follow observed problems, not mere mention of a building part',()=>{
 for(const [subject,action,expected] of [
  ['外墙渗漏','请标注',/渗漏.*(位置|部位)/u],
  ['入户门磕碰','请记录',/磕碰.*(位置|部位)/u],
  ['地坪漆起皮','请复查',/起皮.*(范围|部位|位置)/u],
  ['墙面空鼓','请标明',/空鼓.*(位置|范围|部位)/u],
  ['排水沟积水','请记录',/积水.*(位置|范围|部位)/u]
 ])assert.match(get('近期巡查涉及'+subject+'。',action)[0],expected,subject);
 assert.ok(!get('本次复测的对象是外墙。','请记录').some(t=>/渗水|裂缝|脱落/u.test(t)));
 assert.ok(!get('本次清理排水沟。','请记录').some(t=>/堵塞|积水/u.test(t)));
 assert.ok(!get('本次涉及防火门。','请跟进').some(t=>/返修|故障|更换/u.test(t)));
});
test('recombine neutral components in a new paragraph and follow a stated process',()=>{
 const cases=[
  ['消防联动测试记录留存备查。','请核对消防联','动测试记录'],
  ['排污泵控制柜巡检记录另附。','请查阅排污泵控','制柜巡检记录'],
  ['图纸还标有送风机控制箱。','请检查送风机','控制箱'],
  ['财务将比对物料领用明细表。','请补齐物料领','用明细表'],
  ['交接目录涉及监控系统调试记录。','请查阅监控系','统调试记录'],
  ['本次核实项为屋面闭水试验报告。','请补充屋面闭水','试验报告'],
  ['交付查验问题清单需跟进。','请整理交付查','验问题清单']
 ];
 for(const [history,clause,first] of cases)assert.equal(get(history,clause)[0],first,clause);
 assert.match(get('目前正在整理承接查验问题清单。','请跟进')[0],/复查|整改|查验/u);
 assert.match(get('工作内容涉及供水泵维保。','请反馈')[0],/维保/u);
 assert.match(get('工作内容涉及设备移交。','请跟进')[0],/移交|交接/u);
});
test('a verb boundary cannot turn 调取 + 消防 into 取消',()=>{
 const h='附件目录列有消防水泵运行记录。',term='消防水泵运行记录';
 for(let n=0;n<term.length;n++){
  assert.equal(get(h,'请调取'+term.slice(0,n))[0],term.slice(n));
 }
 assert.equal(get('请调取消防水泵维保记录。','请核对消防')[0],'水泵维保记录');
 assert.deepEqual(get('消防水泵维保工作已取消。','请核实'),[]);
 assert.deepEqual(get(h,'请取消'),[]);
 assert.deepEqual(get(h,'请取消消防'),[]);
 assert.deepEqual(get('该项调取已取消。','请调取','关于消防水泵的函'),[]);
});
test('explicit terms survive verb and compound boundaries without inventing a new topic',()=>{
 for(const [history,clause,want] of [
  ['附表涉及防火门巡检记录。','请查看防火门巡','检记录'],
  ['资料涉及低压配电柜回路标识。','请核对低压配','电柜回路标识'],
  ['核对项为备品备件出库记录。','请查阅备品备','件出库记录'],
  ['上次测量涉及供水泵压力读数。','请记录供水泵压','力读数'],
  ['资料涉及公共能耗分摊表。','请查阅公共能','耗分摊表'],
  ['检查范围包括污水管道。','请检查污水','管道'],
  ['档案内有消防联动测试记录表。','请整理消防联动测','试记录表'],
  ['现需查对电梯维保记录。','请调','取电梯维保记录'],
  ['资料中附有外墙淋水试验报告。','请查','阅外墙淋水试验报告'],
  ['已列明电梯维保。','请跟进电梯维','保进度']
 ])assert.equal(get(history,clause)[0],want,clause);
 assert.deepEqual(get('电梯维保记录，随后处理值班表。','请查阅电梯'),[]);
 assert.deepEqual(get('供应商来函。','请调'),[]);
 assert.deepEqual(get('电梯维保记录。','请批'),[]);
});
test('a comma may introduce a new task; a repeated request does not shrink to a duplicate',()=>{
 for(const next of ['员工名册需另报','现重点讨论停车收费安排','随后要查食堂名单','同时处理采购合同']){
  assert.deepEqual(get('先核对供水泵运行记录，'+next+'。','请查阅供水泵'),[],next);
 }
 assert.equal(get('材料含供水泵运行记录，现需核对原件。','请查阅供水')[0],'泵运行记录');
 assert.ok(!get('请提供电梯维保记录。','请提供').includes('维保记录'));
 assert.equal(get('请提供电梯维保记录。','请提供电梯维')[0],'保记录');
 assert.equal(get('附表列有配电柜回路标识。','请记录配电柜回')[0],'路标识');
 assert.ok(!get('本次涉及电梯维保。','请反馈').some(t=>/平层|精度/u.test(t)));
});
test('public reference grammar extends to records without prescribing work on the object',()=>{
 for(const term of ['设备维修记录','车辆登记清单','消防控制室值班记录','燃气管道巡查记录','园区消杀作业记录','冷却塔清洗记录表']){
  const h='交接目录同时列有'+term+'。';
  assert.equal(get(h,'请提供'+term.slice(0,3))[0],term.slice(3),term);
  assert.deepEqual(get(h,'请检修'),[]);
 }
 assert.deepEqual(get('记录中提到燃气管道。','请检查'),[]);
 assert.deepEqual(get('档案列有车辆登记清单。','请提供车牌'),[]);
 assert.deepEqual(get('资料中有青石滩消防控制室值班记录。','请调取青石'),[]);
});
test('verb boundaries after a term, nested documents and explicit negative observations',()=>{
 for(const [history,clause,want] of [
  ['拟结合监控系统点位清单核实现场情况。','请复核监控系统点','位清单'],
  ['前期资料附有采购合同变更清单。','请提供采购合同变','更清单'],
  ['请参照施工图纸变更记录核查现场。','请查阅施工图纸变更','记录'],
  ['先根据消防控制室值班记录交接。','请调取消防控制室值','班记录']
 ])assert.equal(get(history,clause)[0],want,clause);
 for(const h of ['现场反馈无外墙渗漏。','明确无入户门磕碰。','现场并非排水沟积水。','上述档案已归档。','资料移交已结束。']){
  assert.deepEqual(get(h,'请记录','关于墙面空鼓的函'),[],h);
 }
});
