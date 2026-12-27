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

// Check actual first and alternate offers after routing. Suppressing the old
// intent alone must not count as a successful change of subject.
const contextSuggest=(()=>{
 const root=path.resolve(__dirname,'..');
 const source=require('node:child_process').execFileSync('python3',['-B','-c',`
from pathlib import Path
from completion_catalog import embed_mac_words
print(embed_mac_words(Path('src/context-completion.js').read_text(encoding='utf8'),Path('.')))
`],{cwd:root,encoding:'utf8',maxBuffer:2*1024*1024});
 return vm.runInNewContext(source+'\nletterContextCompletion.suggest');
})();
test('active site work takes over from accounts, minutes and generic request leads',()=>{
 const failures=[];
 for(const [left,expected,kind=letter] of [
  ['费用凭证正在核对。费用核对后转到现场排查外墙裂缝，请',/破损|裂缝|外墙/u],
  ['支出凭证正在整理。核对票据后检查雨水管，请核对',/排水|管线|管道/u],
  ['物料预算正在复核。核对预算后再检查庭院灯，请核对',/灯位|灯具|照明/u],
  ['车辆费用另行报销。核对发票后转至车库检查道闸，请检查',/闸杆|道闸/u],
  ['请财务核对缴费明细。收费标准公示后转到现场核查积水问题，请安排',/积水|排水/u],
  ['请财务核对维修费用。会议要求清理地下车库排水沟，请',/排水|疏通/u],
  ['请财务部审核维修发票。按会议决议检查屋面防水，请核对',/节点|防水|屋面/u],
  ['请核实保洁费用。根据会议纪要排查空调噪声，请',/噪声|噪音|空调/u],
  ['请核对水电费。按会议决议排查楼道照明问题，请',/照明|灯具/u],
  ['本期维修费用另行报送。报销材料整理后需检查水泵压力，请核对',/压力|测压/u],
  ['材料费用另行核对。对讲设备无法使用，请贵单位',/设备|对讲|线路/u,'项目请示'],
  ['财务部正在复核费用清单。地下车库排水沟积水，请',/排水|积水/u,'项目请示']
 ]){
  const d=contextSuggest({left,kind,room:64});
  const choices=d?.alternatives??[d?.suffix];
  if(!d?.suffix||!expected.test(d.suffix)||choices.some(s=>/票据|报销|费用科目|开票|预算科目|收费标准|议定|决议|会议记录|讨论|审批|审议|批示/u.test(s)))
   failures.push([left,choices]);
 }
 assert.deepEqual(failures,[]);
});
test('preserve the current financial object, minutes, and explicit decision requests',()=>{
 for(const [left,expected,kind=letter] of [
  ['排查照明线路后复核维修费用，请核对',/费用科目/],
  ['核对票据后检查雨水管维修费用，请核实',/费用科目/],
  ['会议要求排查照明问题，请反馈',/决议|议定事项/],
  ['会议要求清理排水沟，请整理',/决议|议定事项/],
  ['核对预算后再检查庭院灯，请财务部核对',/预算科目/],
  ['请核对费用科目。另请核对',/归属|依据|分摊/],
  ['现场发现地下车库积水，现提请公司',/审议/,'项目请示'],
  ['楼道照明损坏需申请维修资金，请',/审议/,'项目请示'],
  ['关于道闸故障的维修预算，请',/审议/,'项目请示']
 ])assert.match(choices(left,kind)[0],expected,left);
});

test('retain the latest action and distinguish a discussion from an inspection',()=>{
 const errors=[];
 // Read through the actual ranker so a fallback to billing or an empty
 // candidate list also fails when a field continuation is warranted.
 for(const [left,first,stale,kind=letter] of [
  ['会议要求先检查空调噪声再检查庭院灯，请核对',/灯位|灯具|照明/u,/噪声|议定/u],
  ['报销流程培训后先排查风机噪声再复测水泵压力，请核对',/压力读数/u,/噪声|报销/u],
  ['请财务复核材料费。机房现场复测水泵压力，请',/压力|测压/u,/费用|停水|恢复供水|供水恢复/u],
  ['会议要求查验排水沟，请',/排水|疏通/u,/决议|议定/u],
  ['发票交接后检查屋面防水，请协助复核',/节点|屋面|防水/u,/开票|发票|票面/u],
  ['会议要求排查空调噪声，请重点核实',/噪声/u,/议定|决议/u],
  ['会议要求排查空调噪声，请贵单位',/噪声/u,/审议|批示|审核/u,'项目请示'],
  ['会议议程拟讨论风机噪声，请核对',/议程|议题|发言/u,/噪声来源|噪声影响/u],
  ['本次会议安排讨论排水沟积水，请核对',/议程|议题|发言/u,/疏通|清理范围/u]
 ]){
  const offer=contextSuggest({left,kind,room:64});
  if(!offer?.suffix||!first.test(offer.suffix)||(offer.alternatives??[offer.suffix]).some(x=>stale.test(x)))
   errors.push([left,offer]);
 }
 assert.deepEqual(errors,[]);
});

test('continue a chosen inspection object one committed character at a time',()=>{
 const errors=[];
 for(const [stem,word] of [
  ['原始票据归档后复测给水管网压力，请','核对压力读数'],
  ['复核预算后排查水泵压力，请核对','测压点位'],
  ['核对报销材料后排查风机噪声，请核对','噪声来源']
 ]){
  for(let n=1;n<word.length;n++){
   const left=stem+word.slice(0,n),suffix=word.slice(n);
   const d=contextSuggest({left,kind:letter,room:64});
   if(d?.suffix!==suffix)errors.push([left,d?.suffix,suffix]);
  }
  assert.equal(read(stem+word),null);
 }
 assert.deepEqual(errors,[]);
});

test('respect topic switches, repeated objects, limits and the original safety gates',()=>{
 const pump='复核预算后排查水泵压力，';
 const fan='会议要求排查风机噪声，';
 const actual=left=>contextSuggest({left,kind:letter,room:64});
 const all=left=>{
  const d=actual(left);
  assert.ok(d?.suffix,left);
  return d.alternatives??[d.suffix];
 };
 // A second character disambiguates 测压 from 测算. Leave a valid
 // instrument completion selectable without displacing a measurement.
 assert.equal(actual(pump+'请核对测算').suffix,'依据');
 assert.ok(all(pump+'请核对压力').includes('表'));
 assert.match(actual(pump+'请财务部核对').suffix,/预算科目/u);
 assert.equal(actual(fan+'请核实噪音影').suffix,'响范围');
 assert.equal(actual(fan+'请核对发票抬').suffix,'头');
 assert.match(actual('发票交接后检查后门庭院灯，请复核').suffix,/灯位|灯具/u);
 assert.match(actual('会议安排中拟讨论风机噪声，请核对').suffix,/议程|议题/u);
 assert.match(actual('票据寄回后发现附件破损，请核对').suffix,/票据|凭证/u);
 assert.doesNotMatch(all('发票寄回后发现纸质联破损，请').join(''),/牢固性|防护措施|破损部位/u);
 for(const end of ['','请安排','请尽快']){
  const options=all(pump+end);
  assert.match(options[0],/压力|测压/u);
  assert.doesNotMatch(options.join(''),/停水|恢复|供水受影响/u);
 }
 for(const [left,expected,excluded] of [
  [pump+'请核对压力读数，另请核对',/测压点位/u,/压力读数|能耗/u],
  [pump+'请核对压力读数，另请',/测压点位/u,/压力读数|能耗/u],
  [fan+'请核实噪音影响范围，另请核实',/噪声来源/u,/影响范围/u]
 ]){
  const options=all(left);
  assert.match(options[0],expected,left);
  assert.doesNotMatch(options.join(''),excluded,left);
 }
 assert.equal(read(pump+'请核对测压点',letter,'',1).options[0],'位');
 assert.equal(read(pump+'请核对测压',letter,'',1),null);
 for(const prefix of ['审批未通过。','请勿办理。','批复待定。','联系人甲。','预计恢复时间。','金额五百元。']){
  assert.equal(read(prefix+pump+'请'),null);
 }
 for(const end of ['请业主核对','请张某检查','请核对金额','请勿检查','请核对审批结论']){
  assert.equal(read(pump+end),null);
 }
});
