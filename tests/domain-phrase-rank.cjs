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
// These are internal decisions, not wire messages. A choices row has no Tab
// default; only the common portion of shared rows may be accepted directly.
function expect(kind,input,suffix,options){
 const d=inline(kind,input);
 assert(d,'no decision for '+input);
 const type=options.length===1?'unique':suffix?'shared':'choices';
 assert.equal(d.type,type,input);
 assert.equal(d.suffix,suffix,input);
 assert.equal(d.count,options.length);
 assert.deepEqual([...d.alternatives],options);
 assert(d.alternatives.every(x=>policy.validSuffix(x)&&x.startsWith(suffix||'')));
 assert.equal(new Set(d.alternatives).size,d.count);
 assert.equal(d.source,{unique:'word',choices:'general-choices',shared:'general-shared'}[type]);
}
for(const [line,common,options] of [
 ['墙脚返',null,['潮','碱']],['施工离场清',null,['理','单']],
 ['同口径能','耗',['耗对照','耗统计']],['表计倍率复',null,['核','查']],
 ['计量边界核',null,['对','实','查']]
])test(line,()=>expect(letter,line,common,options));
test('neutral letter context, aliases and short endings',()=>{
 const first=inline(letter,'墙脚返');
 assert(first);first.alternatives.pop();
 expect(letter,'墙脚返',null,['潮','碱']);
 expect('整改函','现场发现墙脚返',null,['潮','碱']);
 expect('协调函','请协助核实计量边界核',null,['对','实','查']);
 expect(letter,'经现场核实，请安排施工离场清',null,['理','单']);
 expect(letter,'按同口径能','耗',['耗对照','耗统计']);
 expect(letter,'工程整改通','知',['知单','知书']);
 for(const [line,tail] of [['组织交付验','收'],['开展渗漏排','查'],['屋面渗漏排','查'],['请协助开展屋面渗漏排','查'],
  ['请跟进清场移','交'],['通知催','办'],['催办通','知']])expect('催办函',line,tail,[tail]);
});
test('no completion for private, scoped, contradictory or unsupported input',()=>{
 for(const input of ['墙脚','屋面通知催','倍率复','计量边','通知催办','表计倍率复核','墙脚返碱','施工离场清单',
  '计量边界核对','交付验收','同口径能耗','同口径能否','无关墙脚返','库存清场移','并非墙脚返',
  '无需，交付验','请 勿开展渗漏排','不涉及，通知催','金额，表计倍率复','联系人，施工离场清',
  '密　钥，墙脚返','设备A12，计量边界核','电话，清场移','一万元，同口径能','责任人，交付验',
  '承诺，交付验','限期，施工离场清','姓名，表计倍率复','已确认，墙脚返','楼栋\n交付验',
  '甲'.repeat(117)+'，交付验'])assert.equal(inline(letter,input),null,input);
 for(const kind of ['未知','会议通知','纪要','请示'])assert.equal(inline(kind,'墙脚返'),null,kind);
});
test('preserve existing domain choices, longer matches and right-hand gate',()=>{
 assert.equal(inline(letter,'核').suffix,'实');
 assert.equal(inline(letter,'工程整改复').type,'choices');
 assert.equal(inline(letter,'外墙渗漏排').suffix,'查');
 assert.equal(inline(letter,'施工整改复').suffix,'核');
 assert.equal(inline(letter,'请协助确认具备验收条').suffix,'件的时间。');
 for(const line of ['墙脚返','施工离场清','同口径能','表计倍率复','计量边界核'])
  assert.equal(policy.shortWord(letter,line),null,line);
});
