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
const failures=[];
function check(kind,line,expected){
 const actual=inline(kind,line)?.suffix??null;
 if(actual!==expected)failures.push({kind,line,expected,actual});
}
// The user manually entered one more character of the existing suggestion.
for(const [kind,line,tail] of [
 [letter,'排烟','系统'],[letter,'现场检查门禁','系统'],['整改通知书','整改','措施'],
 ['纪要','核实移交','清单'],['报告','核实查验','记录'],['报告','现场核查防雷','装置']
]){
 assert.equal(inline(kind,line).suffix,tail);
 check(kind,line+tail[0],tail[1]);
}
for(const [kind,line,tail] of [
 ['工作报告','特此报','告。'],['项目请示','经核实，请予批','示。'],
 [letter,'现场核查电缆桥','架'],[letter,'核实线缆敷','设']
])check(kind,line,tail);
for(const line of ['联系人，消','邮箱：烦请贵中心','收件人：请协助核实','联 系 人，消','金　额，烦请贵中心'])check(letter,line,null);
assert.deepEqual(failures,[]);
// Keep longer alternatives, topic ambiguity and existing full-phrase authority.
for(const [line,suffix] of [['现场核查电缆桥','架支吊架'],['核实线缆敷','设路径']]){
 assert.equal(policy.resolve(letter,line).suffix,suffix);
 assert(inline(letter,line).alternatives.includes(suffix));
}
for(const line of ['检查供水管','消防设']){
 const result=inline(letter,line);
 assert.equal(result.type,'choices');
 assert.equal(result.suffix,null);
}
assert.equal(inline(letter,'请协助确认具备验收条').suffix,'件的时间。');
assert.equal(inline('请示','是否可行，请予批').suffix,'示。');
assert.equal(inline('通知','请勿在不具备').suffix,'安全条件时开展相关作业。');
for(const [kind,line] of [
 ['通知','特此报'],['报告','请予批'],['报告','非特此报'],['请示','请予批示。'],
 ['报告','金额，特此报'],['请示','联　系人：请予批'],[letter,'电表编号，排烟系'],
 [letter,'帐号，现场检查门禁系'],[letter,'金 额，核实移交清'],[letter,'无需 检查排烟系'],
 ['未知','排烟系'],[letter,'库存排烟系'],[letter,'现场检查门禁系统'],
 [letter,'不要检查排烟系'],[letter,'无需核实整改措'],[letter,'合同编号，检查排烟系'],
 [letter,'金额，核实移交清'],[letter,'账号，核实查验记'],[letter,'电话，排烟系'],
 [letter,'编号A01，门禁系'],[letter,'甲'.repeat(121)+'，排烟系'],['报告','承诺付款金额，特此报']
])assert.equal(inline(kind,line),null,line);
// A newly recovered line-end candidate must not opt in to mid-line insertion.
for(const line of ['排烟系','现场检查门禁系','核实移交清','核实线缆敷'])
 assert.equal(policy.shortWord(letter,line),null);
console.log('PASS reviewed continuations, closings, alternatives, boundaries and privacy');
