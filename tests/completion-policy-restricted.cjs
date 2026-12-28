'use strict';
// Deterministic input only. Embed the same reviewed dictionaries as the editor.
const assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm');
const source=require('node:child_process').execFileSync('python3',['-B','-c',`
from pathlib import Path
from completion_catalog import embed_completion
parts=['phrase-index','general-office-lexicon','professional-word-candidates','original-office-completion','completion-policy']
print(embed_completion(chr(10).join(Path('src',p+'.js').read_text(encoding='utf8') for p in parts),Path('.')))
`],{cwd:path.resolve(__dirname,'..'),encoding:'utf8',maxBuffer:2*1024*1024});
const policy=vm.runInNewContext(source+'\nletterCompletionPolicy');
const inline=policy.resolveInline,letter='工作联系函';
const {test}=require('node:test');
for(const [kind,input,suffix] of [
 [letter,'未取得检测结论前不宜直接认定故障原','因。'],
 ['通知','暂未确认的事项请勿作为已完成事项登','记。']
])test('whole reviewed warning: '+input,()=>{
 const d=inline(kind,input);
 assert.equal(d?.source,'dictionary');
 assert.equal(d.type,'unique');
 assert.equal(d.suffix,suffix);
 assert.deepEqual([...d.alternatives],[suffix]);
 assert.equal(inline(kind,input+suffix),null);
 assert.equal(inline(kind,'前文，'+input),null);
});

for(const [input,want] of [
 ['不涉及底坑积水，核查电梯','井道'],['尚未安排保养计划，核查电梯','井道'],
 ['暂缓联动试验，核查消防','系统'],['未计划集水井，核查排水','管道'],
 ['不再实施堵漏方案，核查渗漏','水'],['暂缓移交清单，核查工程','整改'],
 ['未安排进度汇报，核查整改','措施']
])test('separate inspection keeps neutral order: '+input,()=>{
 const d=inline(letter,input);
 assert.equal(d?.suffix,want);
 assert.deepEqual(d,inline(letter,input.slice(input.indexOf('，')+1)));
 assert.equal(policy.shortWord(letter,input),null);
});

test('no invented conclusion, unrelated tail, negated action, private or malformed input',()=>{
 for(const input of [
  '未取得检测结论前不宜直接认定故障原因。','未取得检测结论前不宜直接确认故障原',
  '不涉及底坑积水，电梯','不涉及底坑积水，核查电','不涉及底坑积水，核查需水',
  '不涉及底坑积水，不要核查电梯','不涉及底坑积水，未安排核查电梯','无需核查电梯',
  '禁止施工，核查电梯','请勿核查消防','不涉及消防','不涉及底坑积水，核查验收合',
  '不涉及底坑积水，核查整改措','不涉及底坑积水，核查施工','不涉及底坑暂缓，核查电梯',
  '不涉及报修人，核查电梯','未安排验收结论，核查工程','暂缓签字，核查整改',
  '不涉及联系 人，核查电梯','未安排设备编号，核查电梯','暂缓三月检修，核查电梯',
  '不涉及底坑积水\n核查电梯','不涉及底坑积水，核查电\u200b梯','不涉及底坑积水，核查电ti'
 ])assert.equal(inline(letter,input),null,input);
 assert.equal(inline('通知','未取得检测结论前不宜直接认定故障原'),null);
 assert.equal(inline('未知','暂缓联动试验，核查消防'),null);
 assert.equal(inline(letter,'底坑积水，核查电梯')?.suffix,'底坑');
});

test('scope qualifier: keep the independent inspection neutral, not the negated topic',()=>{
 for(const [input,expected] of [
  ['目前不要求进度汇报，仅核查相关情况，检查整改','措施'],
  ['本次不要求底坑积水记录，只复查现场情况，核实电梯','井道'],
  ['未要求联动试验；仅检查实际情况；复查消防','系统'],
  ['不要求集水井资料，排查排水','管道']
 ]){
  const d=inline(letter,input);
  assert.equal(d?.suffix,expected,input);
  assert.equal(d.type,'unique',input);
  assert.deepEqual(d,inline(letter,input.split(/[，；。]/u).pop()),input);
  assert.equal(policy.shortWord(letter,input),null,input);
 }
});

test('scope qualifier: do not drop a veto, private field, result or incomplete input',()=>{
 for(const input of [
  '目前不要进度汇报，仅核查相关情况，检查整改','不要求检查整改','未要求核查电梯',
  '不要求进度汇报，仅核查相关情况，不要检查整改','不要求进度汇报，暂缓核查，检查整改',
  '不要求进度汇报，仅核查验收结论，检查整改','不要求进度汇报，仅核查联系人，检查整改',
  '不要求进度汇报，仅核查报修人，检查整改','不要求进度汇报，已完成，检查整改',
  '不要求进度汇报，另有事项，仅核查相关情况，检查整改','不要求进度汇报，，检查整改',
  '不要求进度汇报，仅核查相关情况，检查整','不要求进度汇报，仅核查相关情况，检查整gai',
  '不要求进度汇报，仅核查相关情况，检查整改措','不要求进度汇报，仅核查相关情况，检查整改\n'
 ])assert.equal(inline(letter,input),null,input);
});

test('scope spacing: accept ordinary and full-width padding only at clause separators',()=>{
 for(const [input,want] of [
  ['不要求保养计划， 仅复查现场情况， 核查电梯','井道'],
  ['本次未要求联动试验　；　只核实情况。　检查消防','系统'],
  ['尚未安排堵漏方案，　检查渗漏','水'],
  ['不涉及底坑积水 ，核查电梯','井道'],
  ['暂缓移交清单， 复查工程','整改'],
  ['目前不要求进度汇报，　仅核查相关情况， 检查整改','措施']
 ]){
  const actual=inline(letter,input);
  assert.equal(actual?.suffix,want,input);
  assert.deepEqual(actual,inline(letter,input.split(/[，；。]/u).pop().trimStart()),input);
  assert.equal(policy.shortWord(letter,input),null,input);
 }
 for(const input of [
  '不 要求消防试验， 核查消防','不涉及底坑积水， 核查 电梯',
  '未要求整改记录， 仅核实现场情况， 检查整改措','暂缓移交清单，　未核查工程',
  '不要求保养计划， 只核查报修人，检查电梯','不要求保养计划， 　， 核查电梯',
  '目前不要求进度汇报，　仅核查相关情况， 检查整改　',
  ...['\n','\t','\u200b','\u00a0'].map(space=>'不涉及底坑积水，'+space+'核查电梯')
 ])assert.equal(inline(letter,input),null,input);
});

test('a contextual veto also stops the short-word fallback',()=>{
 const query=require('./query-mac-continuation.cjs');
 for(const line of [
  '不同意核查电梯','暂不安排核查电梯','不建议检查整改','未同意复查消防','不核查电梯',
  '报修人，核查电梯','申请人，检查整改','审批结果，检查工程',
  '税号，核查电梯','开户行，核查电梯','卡号，核查电梯'
 ]){
  assert.equal(inline(letter,line),null,line);
  assert.deepEqual(query(line).options,[],line);
 }
 assert.equal(query('目前不要求进度汇报，仅核查相关情况，检查整改').primary,'措施');
 assert.equal(query('不涉及底坑积水，核查电梯').primary,'井道');
});

test('a rejected plan cannot announce an outage, even across a field or sentence boundary',()=>{
 const query=require('./query-mac-continuation.cjs');
 const notice={kind:'通知',heading:'关于停水的通知'};
 for(const outcome of ['审批未通过','未获批准','已被否决','被驳回','尚未获批']){
  for(const join of ['，','。','。\n']){
   const left='停水方案'+outcome+join+'请';
   assert.deepEqual(query(left,notice).options,[],left);
  }
 }
 assert.match(query('停水方案已公布。请',notice).primary,/水/u);
});
