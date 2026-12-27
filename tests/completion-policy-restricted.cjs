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
