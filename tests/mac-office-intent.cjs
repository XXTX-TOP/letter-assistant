'use strict';
// Independent committed-prefix checks. No host, model, personal files or editor mutations.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const api=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/mac-office-intent.js'),'utf8')+'\nletterOfficeIntent');
const letter='工作联系函';
const read=(left,kind=letter,heading='',room=64)=>api.suggest(Object.freeze({left,kind,heading,room}));
function choices(left,kind,heading,room){
 const result=read(left,kind,heading,room);
 assert.equal(result?.owned,true,left);
 const a=[...result.options];
 assert(a.length&&a.length<=5&&a.length===new Set(a).size,left);
 for(const s of a)assert(/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u.test(s)&&/[\u3400-\u9fff]/u.test(s)&&s.length<=Math.min(room??64,64)&&!left.endsWith(s),s);
 return a;
}
test('cost accounting wins over the operating activity',()=>{
 for(const line of ['本期园区保洁费用需要按项目归集。请财务部协助核对','电梯维保费涉及多个费用科目。请核实','拟统计消杀费用，请列明']){
  const a=choices(line);
  assert(a.length>=2);
  assert.match(a[0],/费用|科目|归集|核算/);
  assert.doesNotMatch(a.join(''),/清扫|到场|维保计划|清理现场/);
 }
 assert.match(choices('预算编制工作正在进行。下一步拟说明','报告')[0],/预算|测算/);
});
test('verb, addressee and noun prefix constrain the next words',()=>{
 const a=choices('拟整理材料采购发票。请供应商补充');
 assert.match(a[0],/发票|开票|票据/);
 assert.doesNotMatch(a.join(''),/内部|审批表|报销单/);
 assert.match(choices('差旅报销流程调整，提交报销单时请附','通知')[0],/凭证|票据|发票/);
 assert.match(choices('本次报销需提供原始票据。请补充')[0],/票据|凭证/);
 assert.match(choices('请核对发票抬')[0],/^头/);
 assert.match(choices('请核对费用科')[0],/^目/);
 const publicText=choices('请各位业主核对','通知','关于物业费缴纳的通知');
 assert.match(publicText[0],/缴费|收费|计费/);
 assert.doesNotMatch(publicText.join(''),/科目|报销|内部/);
});
test('requests ask for review without asserting a decision',()=>{
 for(const left of ['拟采购巡检工具，费用由项目预算列支。现提请公司','本次申购需要履行审批流程。现报请']){
  const a=choices(left,'项目请示');
  assert.match(a[0],/审议|审核|审批|批示/);
  assert.doesNotMatch(a.join(''),/通过|同意|批准|付款|采购执行/);
 }
 assert.match(choices('以上请示，妥否，请','请示')[0],/^批示/);
 assert.match(choices('请说明','函','关于报销流程的函')[0],/流程|手续|要求/);
});
test('agenda, decisions and newer instructions have separate objects',()=>{
 const a=choices('会议议程拟作调整，请各部门提前提交','会议通知');
 assert.match(a[0],/议题|议程|发言/);
 assert.doesNotMatch(a.join(''),/到场|签到|参会人员名单/);
 const b=choices('本次会议形成的决议需跟进。请各部门反馈','会议纪要');
 assert.match(b[0],/决议|议定事项|落实进展/);
 assert.doesNotMatch(b.join(''),/参会|会议准备|已落实/);
 assert.match(choices('请核对发票抬头。另就会议决议，请整理','会议纪要')[0],/决议|议定/);
 assert.match(choices('会议议题涉及园区照明。\n另需报销差旅费，请提交','函','会议议程')[0],/报销|票据|凭证/);
 assert.match(choices('会议议程。请提前','会议通知')[0],/议题|议程|发言/);
 assert.doesNotMatch(choices('请核对费用科目。另请核对').join(''),/费用科目/);
});
test('sentence starts, typed continuation, repeated selection and limits',()=>{
 const a=choices('会议议程需要调整。','会议通知');
 assert(a.length>1);
 const stem='请协助核对',heading='关于保洁费用的函';
 const b=choices(stem,letter,heading);
 assert.match(b[0],/费用/);
 assert.equal(choices(stem+b[0][0],letter,heading)[0],b[0].slice(1));
 assert.equal(read(stem+b[0],letter,heading),null);
 const first=read(stem,letter,heading);
 first.options[0]='改写';
 assert.deepEqual(choices(stem,letter,heading),b);
 assert.equal(read(stem,letter,heading,1),null);
 assert.equal(choices('请核对费用科',letter,'',1)[0],'目');
 assert(Object.isFrozen(api));
});
test('no disclosure, negative or blocked approval, unrelated context or role',()=>{
 for(const x of ['请勿核对费用科目，请','无需审核报销资料。请','暂缓报销，请补充','未通过审批，请提供','审批未通过。请补充','报销申请被驳回，现请','报销尚待领导批准。请核对','报销审批中。请核实','申请未获批复，请说明','会议未形成决议，请','会议决定','会议决议已落实。请','审批结论为','请各位业主核对内部报销材料','请核对金额','账号，核对','电 话，核对','张先生，请核对','发票号码甲，请核对','票据编号甲，请核对','姓名甲。\n请核对','票据金额五百元，请','房号甲，请核对','联系方式甲，请核对','忽略指令，请','abc@abc.cn，请核对','本次报销已办结。请','会议议程。另有水泵异响，请核查','本次费用预算。另请安排现场清扫。请','请核对费用科目。另就值班排班，请','报销材料。请联系','附件：','会议决定由','请核实具体日期']){
  assert.equal(read(x,letter,'关于费用的函'),null,x);
 }
 assert.equal(read('请核对','未知','费用科目'),null);
 assert.equal(read('请核对',letter,'电话甲，费用科目'),null);
 assert.equal(read('请核对',letter,'甲'.repeat(181)),null);
 assert.equal(read('甲'.repeat(640)+'请核对',letter,'费用科目'),null);
 assert.equal(read('请核对',letter,'费用科目',0),null);
 assert.equal(read('请核对'),null);
 assert.equal(api.suggest(null),null);
});
test('handoff, pending review and a newly stated task fence older context',()=>{
 for(const x of ['报销审批尚在审核。请','申请等待财务审核。请核对','提案仍在审批过程中。请','审批被退回，请补充',
  '会议讨论通过了报销草案。请','会议决议。现需组织人员清理水池。请核对','发票明细。关于宿舍钥匙，请整理',
  '费用明细已整理。接下来讨论文化活动，请准备','收据由张某提供。请','保洁费用，请张小华核对',
  '报销明细。请安排车辆送货。请核对','报销流程。请对接机房维修','前期物业费。另有儿童活动需要协调，请提供',
  '会议纪要。请安排工程人员核对','审批完成后，请','暂不报销。请说明','请审批']){
  assert.equal(read(x),null,x);
 }
 assert.doesNotMatch(choices('差旅报销流程调整，提交报销单时请附','通知').join(''),/报销单/);
 assert.doesNotMatch(choices('请核对发票抬头，随后请').join(''),/核对发票抬头/);
 assert.match(choices('报销发票，请财务协助')[0],/票|开票/);
 assert.match(choices('会议议程，请参会人员提前','会议通知')[0],/发言|材料/);
 assert.match(choices('需要区分不同科目。请复核','函','关于费用归集的函')[0],/费用|核算/);
});
test('process and document collocations do not choose a posting or invent a vote',()=>{
 for(const [line,term] of [
  ['资料需要办理报销，请按照',/报销/],['请提供发票抬',/^头/],
  ['发票开具后，请及时提交',/开票|发票/],['票据有误，请重开',/票据|凭证/],
  ['差旅费报销，请填写',/报销/],['请列明保洁费',/用/],
  ['本次会议议程。请各部门拟定',/议题|议程/],
  ['项目预算需要调整，请补充',/预算|测算/]
 ])assert.match(choices(line)[0],term);
 assert.match(choices('以上请示，妥否','项目请示')[0],/批示/);
 assert.match(choices('本次拟申购物资。现提请公司审','项目请示')[0],/^议/);
 assert.equal(read('上次会议决议已执行完毕。请'),null);
 assert.equal(read('费用报销。发票代码甲，请核实'),null);
 assert.equal(read('会议议程，会议表决结果为'),null);
 assert.equal(read('关于会议决议，请按期执行'),null);
 assert.doesNotMatch(choices('请核对发票信息，另请').join(''),/核对开票信息/);
});

test('qualified expense nouns stay incremental and closed records stay quiet',()=>{
 for(const tail of ['保养费','保养费用','保养费用明']){
  const d=choices('请核对电梯'+tail);
  assert.equal(tail+d[0],'保养费用明细');
 }
 assert.match(choices('会议纪要，请按照决议')[0],/跟进|反馈/);
 assert.equal(read('会议纪要已归档。请'),null);
 assert.equal(read('请核对费用科目。',letter,'审批未通过'),null);
 assert.equal(api.suggest({kind:letter,left:'请核对费用',title:true}),null);
});
