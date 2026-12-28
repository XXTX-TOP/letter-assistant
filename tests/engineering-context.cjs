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

test('typing the next Han character keeps a reviewed choice available',()=>{
 const missing=[];
 for(const [line,choice] of [
  ['请维保单位检查整改','措施'],['请工程部核实移交','清单'],
  ['请秩序部配合工程部排查消防','通道'],
  ['请客服部协助工程部检查电梯','调试'],
  ['请客服部配合工程部检查工程','整改'],['请联系维保单位核查工程','进度']
 ]){
  assert(inline(letter,line)?.alternatives.includes(choice),line);
  const more=line+choice[0];
  if(inline(letter,more)?.suffix!==choice[1])missing.push(more);
 }
 assert.deepEqual(missing,[]);
});

test('long neutral leads reuse the built engineering and office anchors',()=>{
 for(const [lead,word] of [
  ['施工期间，请物业服务中心协调工程部逐项复核','门禁系统'],
  ['请工程部配合维保单位核验','排烟系统'],
  ['请客服部配合工程部复核','监控系统'],
  ['请工程部复核','防烟设施'],['请工程部复核','桥架支吊架'],
  ['请工程部复核','签收记录'],['请客服部复核','施工单位']
 ]){
  for(let n=2;n<word.length;n++){
   const line=lead+word.slice(0,n),d=inline(letter,line);
   assert(d?.alternatives.includes(word.slice(n)),line);
   if(n>2)assert.equal(d.suffix,word.slice(n),line);
   assert(d.alternatives.every(x=>policy.validSuffix(x)&&x.length<=3),line);
  }
 }
 assert.equal(inline('对外通知','请工程部配合客服部落实整改措')?.suffix,'施');
 assert.deepEqual([...inline(letter,'请工程部复核成品保').alternatives],['护']);
 assert.equal(inline(letter,'工程整')?.suffix,'改');
 assert.equal(inline(letter,'工程进')?.suffix,'度');
});

test('no new default for ambiguous anchors or changes to earlier decisions',()=>{
 const d=inline(letter,'请工程部复核防烟');
 assert.equal(d?.type,'choices');
 assert.equal(d.suffix,null);
 assert.deepEqual([...d.alternatives],['分区','设施']);
 assert.deepEqual([...inline(letter,'工程').alternatives],['整改','验收','移交','进度','资料']);
 assert.equal(inline(letter,'请工程部核实整改计').suffix,'划跟进');
 assert.equal(inline(letter,'请维保单位检查消防设').type,'choices');
 assert.equal(inline(letter,'请工程部核实电梯井').type,'shared');
 assert.equal(policy.shortWord(letter,'请工程部复核门禁系'),null);
 assert.equal(policy.resolve(letter,'请工程部复核门禁系'),null);
});

test('require the whole context and an unfinished term',()=>{
 for(const lead of ['未知','张工，','李小雨，','翠林路，','地址：','楼栋三，','项目编号甲，','现场A区，',
  '设备１２，','2月，','三万元，','预算，','未','不','不必','承诺，','保证，','责任人，','限期，',
  '药品库存，','软件开发部，','甲'.repeat(112)]){
  for(const fragment of ['门禁系','工程整','消防通','签收记'])
   assert.equal(inline(letter,lead+'请工程部复核'+fragment),null,lead+fragment);
 }
 for(const line of ['请工程部复核门禁系统','请工程部复核排烟系统','请工程部复核工程整改',
  '请工程部复核需蓄电','请工程部复核门禁号','请工程部复核验收合','请工程部复核往后继','请工程部复核未登记'])
  assert.equal(inline(letter,line),null,line);
 for(const kind of ['未知','请示','纪要'])assert.equal(inline(kind,'请工程部复核门禁系'),null,kind);
});
