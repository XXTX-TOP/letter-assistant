'use strict';
// Synthetic committed text only. Compare the intent with the actual Mac ranker.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const direct=vm.runInNewContext(fs.readFileSync(path.join(root,'src/mac-office-intent.js'),'utf8')+'\nletterOfficeIntent.suggest');
const compiled=execFileSync('python3',['-B','-c',`
from pathlib import Path
from completion_catalog import embed_mac_words
print(embed_mac_words(Path("src/context-completion.js").read_text(encoding="utf8"), Path(".")))
`],{cwd:root,encoding:'utf8',maxBuffer:2**22});
const suggest=vm.runInNewContext(compiled+'\nletterContextCompletion.suggest');
const letter='工作联系函';
const data=(left,kind=letter,room=64)=>Object.freeze({left,kind,room});
function options(input){
 const result=suggest(input);
 return result?.alternatives?[...result.alternatives]:result?[result.suffix]:[];
}

const scenarios=[
 ['通知','请各部门提交申报材料。',/留存提交/u,/准备申报|重新提交/u],
 [letter,'提交报销材料后，请',/留存提交/u,/准备报销|办理报销|报销流程/u],
 ['通知','资料提交前，',/核对|检查/u,/留存提交|接收情况/u],
 ['协调函','各专业报送清单后，请及时',/留存报送/u,/催交|提交清单/u],
 ['通知','提交后请',/留存提交/u],
 ['公告','如对公示内容有异议，请及时',/书面|以书面形式/u,/整改|处理进展/u],
 [letter,'如有异议，',/请.*书面/u,/电话|邮箱|热线|日内/u],
 ['会议纪要','若对会议纪要有异议，请',/修改意见|需修改/u,/整理会议记录|跟进进度/u],
 ['会议通知','参会人员请提前阅读会议材料。',/发言|讨论要点/u,/提前准备会议材料|到场/u],
 ['会议通知','请各部门提前报送会议议题，',/议题说明|议题材料/u,/提交会议议题|报送会议议题/u],
 ['会议通知','如需调整参会人员，请',/名单|变更/u,/签到|到场/u],
 ['会议纪要','会后，请',/讨论要点|会议记录/u,/提前|准时|参会准备/u],
 ['会议纪要','请整理会议纪要。',/核对|征求/u,/整理会议纪要/u],
 ['协调函','请各专业协助核对工程量，',/反馈核对结果/u,/工程款|计价依据/u],
 ['催办函','请贵单位反馈整改进度。',/下一步|后续安排/u,/反馈整改进度|逾期|延误/u],
 [letter,'如需其他部门配合，请',/事项|具体需求/u],
 [letter,'请贵单位核实现场情况，',/书面反馈核实结果/u],
 ['通知','报批材料整理完毕后，',/核对.*清单|报审/u,/通过|同意|整理报批材料/u],
 ['项目请示','现将采购方案报请公司审议。',/请批示/u,/同意|通过|供货|付款|交货/u],
 ['回复函','贵单位来函收悉。',/回复如下|答复如下/u,/经核实|已经|查明/u],
 ['通知','请各部门将本通知转发至相关人员。',/接收情况|接收范围/u,/转发|送达完毕/u]
];
test('workflow action follows the immediately preceding stage, including alternate suggestions',()=>{
 const failures=[];
 for(const [kind,left,expected,wrong] of scenarios){
  const input=data(left,kind),list=options(input);
  if(!list.length||!expected.test(list[0])||list.some(t=>wrong?.test(t)))failures.push([left,list]);
  assert.equal(list.length,new Set(list).size);
  assert.ok(list.length<=5);
  for(const suffix of list){
   assert.match(suffix,/^[\u3400-\u9fff，。：]{1,64}$/u);
   assert.doesNotMatch(suffix,/已批准|审批通过|已落实|已完成|视为同意|将于|承诺|工作日|日内|元整|电话|邮箱/u);
  }
 }
 assert.deepEqual(failures,[]);
});
test('punctuation, newlines and additional committed characters do not restart an action',()=>{
 for(const [kind,stem,tail] of [
  [letter,'申报材料提交后，','请留存提交记录。'],
  ['公告','如有异议，','请以书面形式反馈。'],
  ['回复函','来函收悉。\n','现就有关事项回复如下：'],
  ['催办函','请贵单位反馈办理进度。','请说明下一步安排。'],
  ['项目请示','现将采购方案报请公司审议。','妥否，请批示。'],
  ['协调函','如需跨部门协作，请','列明需配合的具体事项。'],
  ['会议通知','如需请假，请','提前说明情况。'],
  [letter,'请核实现场情况，','并书面反馈核实结果。']
 ]){
  for(let n=0;n<tail.length-1;n++){
   const left=stem+tail.slice(0,n);
   assert.equal(suggest(data(left,kind))?.suffix,tail.slice(n),left);
  }
  assert.equal(direct(data(stem+tail.slice(0,-1),kind)),null);
 }
 assert.match(options(data('资料提交后请留'))[0],/^存提交/u);
 assert.match(options(data('如有异议请以书面形','公告'))[0],/^式反馈/u);
 assert.match(options(data('报送材料后，请妥善留存报送记','通知'))[0],/^录/u);
});
test('no old task after a topic switch, no disclosure, automatic approval or directive to the wrong party',()=>{
 for(const left of ['审批未通过。提交材料后，请','请勿提交申报材料。','报批手续暂缓。申报材料提交后，',
  '会议已取消。会后，请','提交资料后请联系张某。','申报材料涉及账号。提交后请','材料提交后，另有门禁故障，请',
  '提交材料后。另就楼道清扫，请','如无异议，请','如有异议，请张先生','来函收悉。特此函复。',
  '请提交材料的原件或副本清单及其他内容供参考。','申报材料提交后，请各位业主','报批材料整理后，请供应商',
  '会议结束后申请人','这段文字仅介绍如何提交材料。','待审批。核对清单后，请','审批完成后，请','代码提交后，请','订单提交前，请','申请核对工程量，',
  '收到邀请后，请','钥匙移交后，请','会议纪要已撤回，请','如有困难，请']){
   assert.equal(direct(data(left)),null,left);
 }
 // A declined office request must not become a generic suggestion in these cases.
 for(const left of ['审批未通过。提交材料后，请','请勿提交申报材料。','会议已取消。会后，请',
  '申报资料涉及账号。提交后请','提交资料后请联系张某。','如无异议，请','代码提交后，请','订单提交前，请']){
  assert.equal(suggest(data(left)),null,left);
 }
 assert.match(options(data('材料提交后，另有门禁故障，请'))[0],/检查|设备|线路/u);
 assert.equal(direct({...data('如有异议，请'),title:true}),null);
 assert.equal(direct(data('提交后请','个人随笔')),null);
 assert.equal(direct({...data('如有异议，请'),heading:'收件人电话'}),null);
 assert.equal(direct(data('请贵单位反馈整改进度。','催办函',1)),null);
});
test('new objects take precedence and a completed request is not repeated',()=>{
 assert.match(options(data('会议纪要已撤回，另请核对发票抬'))[0],/^头/u);
 assert.match(options(data('申报材料提交后，请核对发票抬'))[0],/^头/u);
 assert.match(options(data('如有异议，请核对费用科'))[0],/^目/u);
 assert.match(options(data('请留存提交记录。材料提交后，请'))[0],/副本|接收情况/u);
 assert.doesNotMatch(options(data('请留存提交记录。材料提交后，请')).join(''),/留存提交记录/u);
 assert.match(options(data('采购申请需要报批。现提请公司','项目请示'))[0],/审议|审核|批示/u);
});

test('latest action, audience and phase override prior topics without inventing a decision',()=>{
 const examples=[
  ['采购申请提交后，',letter,/^请留存提交记录/u,/^并|明确请示事项/u],
  ['请各部门整理报批材料后，请','通知',/核对材料清单/u,/整理报批材料|明确请示事项/u],
  ['核对工程量后，请书面反',letter,/^馈核对结果/u,/整改情况/u],
  ['请贵单位协助核查现场情况，请及时反馈',letter,/^核查结果/u,/处理进展/u],
  ['材料提交以后，请','通知',/留存提交/u,/提交材料/u],
  ['工程量核对后，请',letter,/反馈核对结果/u,/核对工程量/u],
  ['请提交申报材料后核对数据，',letter,/反馈核对结果/u,/留存提交/u],
  ['请核对数据后报送明细，',letter,/留存报送记录/u,/反馈核对/u],
  ['请协助核实现场情况，另需报送清单。材料报送前，请','通知',/核对|检查/u,/留存报送/u],
  ['请各项目转发本通知，','通知',/接收情况/u,/转发/u],
  ['会议材料已发送，请','会议通知',/阅读|查阅/u,/提交会议议题|签到/u],
  ['若有其他意见或建议，请','对外通知',/书面|反馈/u,/异议事项/u],
  ['申报资料已提交，请','通知',/留存提交/u,/准备申报/u],
  ['请各部门提交申请表。报批资料已整理完毕，请','通知',/核对材料清单/u,/整理报批材料/u],
  ['现将方案提请公司审议。妥否，','请示',/^请批示/u,/同意|批准|供货/u],
  ['请各部门核对工程量。另请核对发票抬',letter,/^头/u,/核对结果/u]
 ];
 const failures=[];
 for(const [left,kind,expected,wrong] of examples){
  const list=options(data(left,kind));
  if(!list.length||!expected.test(list[0])||wrong.test(list.join('')))failures.push([left,list]);
 }
 assert.deepEqual(failures,[]);
 assert.equal(direct(data('材料提交后，请留存提交记',letter,1))?.options[0],'录');
});

test('handoffs follow the actor, delivery channel and conditional request',()=>{
 const failures=[];
 for(const [left,kind,first,wrong] of [
  ['如需请假，请','会议通知',/说明|请假/u,/准时|签到|到场/u],
  ['会议材料已发送，请提前','会议通知',/^阅读/u,/^提前/u],
  ['请将会议纪要发给与会人员。','会议纪要',/收集|汇总/u,/整理会议记录/u],
  ['请将会议纪要发送给与会人员，请参会人员','会议通知',/核对|反馈/u,/汇总|收集/u],
  ['收到会议纪要后，请','工作联系函',/核对|反馈/u,/征集|发送/u],
  ['请整理会议纪要后，','会议纪要',/核对|征求/u,/整理会议纪要/u],
  ['会议纪要已发出，请与会人员','会议纪要',/核对|反馈/u,/汇总|收集|整理会议记录/u],
  ['会议纪要已发出，请','会议纪要',/汇总|收集/u,/整理会议记录/u],
  ['收到会议材料后，请','会议通知',/阅读|查阅/u,/提交会议议题/u],
  ['请各部门汇总会议议题。','会议通知',/讨论要点|议题清单/u,/附上|提交/u],
  ['请各部门报送会议议题后，','会议通知',/议题说明|讨论的事项/u,/重新提交/u],
  ['请查收会议纪要，','通知',/核对|修改意见/u,/重新发送/u],
  ['请贵单位就整改事项反馈进展，','催办函',/下一步|协调/u,/回复进展/u],
  ['请各部门将申报资料报送至办公室。','通知',/留存报送/u,/重新提交/u],
  ['收到各部门提交的申报资料后，请','通知',/核对|检查/u,/留存提交|重新提交/u],
  ['收到整改报告后，请','催办函',/核对|核查/u,/安排人员到场|上报|提交/u],
  ['如需跨部门协作，请','协调函',/配合|需求/u,/会议|已落实/u],
  ['请将资料移交至办公室，','通知',/留存移交|核对交接/u,/提交|签收完毕/u],
  ['办理过程中如遇困难，请','催办函',/说明|反馈/u,/逾期|未按期/u],
  ['如需协调，请明确','协调函',/需协调|需配合/u,/处理安排/u],
  ['如需协助请','协调函',/配合|需求/u,/议题/u],
  ['请核实现场情况，请将',letter,/核实结果/u,/已处理/u],
  ['如有异议，可','公告',/书面/u,/邮箱|电话/u],
  ['如有异议，请将','公告',/^具体意见/u,/电话|日期/u],
  ['如有异议，请通过书面形式','公告',/^反馈/u,/热线/u],
  ['如有异议，请将书面','公告',/^意见反馈/u,/整改情况/u],
  ['如有异议，请书面','公告',/^反馈/u,/热线/u],
  ['如有异议，请各位业主','公告',/书面/u,/整改|处理进展|核实有关情况/u],
  ['如有异议，请向物业服务中心反','公告',/^馈/u,/电话|时间/u],
  ['如有异议，请向客户服务中心','公告',/反馈/u,/热线|办公时间/u],
  ['请报送核算资料。随后，请',letter,/留存报送/u,/发票抬头/u]
 ]){
  const list=options(data(left,kind));
  if(!list.length||!first.test(list[0])||list.some(t=>wrong.test(t)))failures.push([left,list]);
 }
 assert.deepEqual(failures,[]);
});

test('audience limits inherited finance topics without suppressing the new request',()=>{
 const request=(heading,left)=>options({left,heading,kind:'通知'});
 const expense='关于差旅报销的通知';
 for(const who of ['各位业主','各位住户','广大居民','供应商','各位客户']){
  for(const separator of ['，','：','。\n']){
   const alternatives=request(expense,who+separator+'请核对');
   assert.doesNotMatch(alternatives.join(' '),/差旅|报销|财务|发票|原始凭证/u);
  }
 }
 assert.match(request(expense,'各位同事，请核对')[0],/报销/u);
 assert.match(request(expense,'各位业主，财务部请核对')[0],/报销/u);
 assert.match(request('关于物业费缴费的通知','各位住户，请核对')[0],/缴费|收费|计费/u);
 assert.match(request('关于开票信息的通知','供应商，请核对')[0],/开票|发票/u);
 assert.match(request('关于计划停水的通知','各位住户，请提前')[0],/储水/u);
});

test('a whole action can end a line without closing a partial word or exceeding space',()=>{
 assert.equal(options(data('核查电梯','会议通知',4))[0],'运行情况');
 assert.equal(options(data('核查电梯','会议通知',5))[0],'运行情况。');
 assert.equal(options(data('关于地下车库消防通'))[0],'道');
 assert.equal(options(data('现场发现管道渗漏，建议','工作报告',6))[0],'排查渗漏原因');
 assert.equal(options(data('现场发现管道渗漏，建议','工作报告',7))[0],'排查渗漏原因。');
});
