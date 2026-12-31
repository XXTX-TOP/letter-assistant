'use strict';
// One offline synthetic notice. Compare exactly the replacements enabled by default.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'../../src',f),'utf8');
const env=vm.createContext({});
for(const f of ['layout','word-review','smart-format/source','smart-format/detect','smart-format/engine','reading/clean','reading/checks']){
 vm.runInContext(read(f+'.js').replace("'%%PRINT_RULES%%'",()=>read('print-rules.json')),env,{filename:f});
}
const text=[
 '关于核对资料的通知','📎请核对下列资料。',
 '编号：演示〔2026〕第0007号，日期 2026-02-28，时间 08:30，金额 1,234.50 元。',
 '网址 https://example.invalid/请查,收件?a=1&b=2，邮箱 qa+case@example.invalid。',
 '通知写明“先复\u200b核,再反馈”，请留档,备查。',
 '请参照《巡查,记录》。','上次记录为“设备,待复核。','','','\u00a0现场,待确认。\u2028后续;待安排”。请跟进,反馈。',
 '原文如下：','请登记,留存。','',
 '引用：请复查,保留。','原句,请保留。','',
 '按三:二配料,请核查。','预算为一﹒五万元。','三月十五日,上午九时检查。',
 '请核对,补录。','','','请更新;反馈。'
].join('\r\n');
const expected=text.replace('留档,备查','留档，备查').replace('跟进,反馈','跟进，反馈')
 .replace('配料,请核查','配料，请核查').replace('核对,补录','核对，补录').replace('更新;反馈','更新；反馈');
function accept(api){
 const edits=api.scan(text,{kind:'通知'}).filter(r=>r.safe);
 let result=text,limit=text.length;
 for(const r of edits.reverse()){
  assert.ok(r.start>=0&&r.start<r.end&&r.end<=limit);
  assert.equal(r.original,text.slice(r.start,r.end));
  result=result.slice(0,r.start)+r.suggestion+result.slice(r.end);
  limit=r.start;
 }
 return result;
}
const clean=accept(env.letterClean),checked=accept(env.letterChecks);
assert.equal(clean,expected.replace('补录。\r\n\r\n\r\n请更新','补录。\r\n\r\n请更新'));
assert.equal(checked,expected);
console.log('PASS preserve-facts: quoted text, numeric facts, links, EOLs and ordinary edits');
