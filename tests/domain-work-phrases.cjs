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
// Only the left side of each synthetic sentence goes to the production policy.
function ends(kind,sentence){
 const [left,right]=sentence.split('｜'),d=inline(kind,left);
 assert.equal(d?.suffix,right[0],left);
 assert(policy.validSuffix(d.suffix));
 assert.equal(d.type,'unique');
}
test('engineering letter finishes the word without inventing an outcome',()=>{
 ends(letter,'工程整改存在较大的风险隐｜患。');
 ends(letter,'项目工程整改存在风险隐｜患。');
 ends('整改函','请排查施工现场的安全隐｜患。');
 ends(letter,'请协助落实整改措｜施。');
 ends(letter,'请补充工程验收资｜料。');
 ends(letter,'请核对电梯复查记｜录。');
 ends(letter,'请组织安全隐患排｜查。');
});
test('notice stays short in a sentence',()=>{
 ends('通知','施工期间，请保持消防通｜道畅通。');
 ends('温馨提示','请注意出行安｜全。');
 ends('对外通知','请各施工单位注意施工安｜全。');
});
test('do not infer a missing sign, or silently choose a document type',()=>{
 for(const [left,options] of [['请留意警示标',['志','识','牌']],['请核对材料移交清',['单','册']]]){
  const d=inline('通知',left);
  assert.equal(d?.type,'choices',left);
  assert.equal(d.suffix,null);
  assert.deepEqual([...d.alternatives],options);
  assert.equal(d.count,options.length);
 }
});
test('reject private, time, scope, financial, negative and ambiguous leads',()=>{
 for(const left of ['请协助核对现场工程','核实现场工程','陈小雨，排查安全隐','周工，核实整改措','今晚，保持消防通','星期五，请注意出行安',
  '编号甲，查看警示标','合同编号A，检查消防通','预算两万元，工程存在风险隐','承诺，现场复查记',
  '保证，检查消防通','责任人，核实整改措','未发现安全隐','不是施工安','并无风险隐','不 必检查消防通',
  '本次验收合','请检查安全隐私','请查看信息安全隐','个人出行安','施工现场的风','当前工程整改存在风险',
  '工程整改存在较大的风险隐患','甲'.repeat(118)+'风险隐','现场\n风险隐'])assert.equal(inline(letter,left),null,left);
 for(const kind of ['未知','请示','纪要'])assert.equal(inline(kind,'工程整改存在风险隐'),null,kind);
});
test('retain established completions and choices',()=>{
 assert.equal(inline(letter,'归档资料，检查现场工程').suffix,'资料');
 assert.equal(inline(letter,'核实移交清').suffix,'单');
 assert.equal(inline(letter,'设备移交清').suffix,'册');
 assert.equal(inline(letter,'配电房警示标').suffix,'牌');
 assert.equal(inline(letter,'请协助确认具备验收条').suffix,'件的时间。');
 assert.equal(inline(letter,'工程整改复').type,'choices');
 assert.equal(inline(letter,'现场成品保').type,'shared');
 assert.equal(inline('通知','请勿在不具备').suffix,'安全条件时开展相关作业。');
});

test('negative scopes remain quiet across direct, menu and in-line matches',()=>{
 for(const line of ['本次不涉及消防','本次不 涉及消防','本次不\u200d涉及消防','无需检查配电柜','请勿联系施工','本次未安排施工']){
  assert.equal(inline(letter,line),null,line);
  assert.equal(policy.shortWord(letter,line),null,line);
 }
});
