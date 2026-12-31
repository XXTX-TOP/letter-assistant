'use strict';
if(process.platform!=='linux')throw Error('Use GitHub-hosted Linux');
require('../hosted-only.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function load(names){
 const env=vm.createContext({});
 for(const name of names)vm.runInContext(fs.readFileSync(require.resolve('../../src/'+name+'.js'),'utf8'),env);
 return env.letterQuoteReview.scan;
}
const standalone=load(['reading/quotes']);
const shared=load(['reading/quotes','reading/clean','smart-format/source']);
function check(text,expected){
 const rows=Array.from(shared(text),r=>({...r}));
 assert.deepEqual(rows,Array.from(standalone(text),r=>({...r})));
 const groups=new Set();
 let previous=0;
 assert.equal(rows.length%2,0);
 for(let i=0;i<rows.length;i+=2){
  const a=rows[i],b=rows[i+1];
  assert.ok(a.group&&!groups.has(a.group));
  groups.add(a.group);
  assert.equal(a.group,b.group);
  assert.equal(a.before,b.before);
  assert.equal(a.after+b.after,a.before==='"'?'“”':'‘’');
  assert.doesNotMatch(text.slice(a.start,b.end),/[\r\n\u2028\u2029]/u);
  for(const r of [a,b]){
   assert.ok(Number.isInteger(r.start)&&r.start>=previous&&r.end===r.start+1);
   assert.equal(text.slice(r.start,r.end),r.before);
   previous=r.end;
  }
 }
 function accept(which){
  let result=text;
  for(const r of rows.slice().reverse())if(which.has(r.group))
   result=result.slice(0,r.start)+r.after+result.slice(r.end);
  return result;
 }
 assert.equal(accept(new Set()),text);
 assert.equal(accept(groups),expected);
 return {rows,accept};
}
const prefix='提示📌\r\n　　请核对';
const text=prefix+'"门禁"和"照明"。\u2028请标记\'待复核\'。';
const {rows,accept}=check(text,prefix+'“门禁”和“照明”。\u2028请标记‘待复核’。');
assert.equal(rows[0].start,prefix.length);
assert.equal(accept(new Set([rows[2].group])),prefix+'"门禁"和“照明”。\u2028请标记\'待复核\'。');
const prose='请核对"交接清单"。';
const safe='请核对“交接清单”。';
for(const separator of ['\n','\r','\r\n','\u2028','\u2029']){
 check(prose+separator+'附件：'+separator+prose,safe+separator+'附件：'+separator+prose);
 check('引用如下：'+separator+prose+separator+separator+prose,'引用如下：'+separator+prose+separator+separator+safe);
}
for(const x of [
 '板材为 5\' 8"。','管径为6"或8"。','请核对"１２"。','请标注"三百元"。','请按"八点半"到场。',
 '请在"09:45"到场。','请标注"上午"。','请核对"清单.docx"。','请查看"清单"文件。',
 '请用"Alpha"标示。','See "draft".','请查阅 https://example.invalid/"通知"。','邮箱"test@example.invalid"。',
 'const note = "通知";','{"备注":"核对"}','<标签 名称="示范">','请用\u0060"示范"\u0060。',
 '/*\n'+prose+'\n*/','<!--\n'+prose+'\n-->','<blockquote>\n'+prose+'\n</blockquote>',
 '~~~\n'+prose+'\n~~~','\u0060\u0060\u0060js\n'+prose+'\n\u0060\u0060\u0060','<pre>\n'+prose+'\n</pre>',
 '请对照"名称\'嵌套\'说明"。','请核对“字段"位置"”。','请看“上段\n'+prose+'\n下段”。',
 '请看"未完\n'+prose+'\n后文"。','请看"待核。','请看""。','请看"内"容"重复"。','请看"未完"和"漏项。',
 '一、'+prose,'清单｜条目\n　　'+prose,'工程项\t'+prose,'原文：'+prose,'> '+prose,
 '签发人：示范签发栏\n'+prose,prose+'\n【已签发】',prose+'\n文稿状态：定稿',prose+'\n已归档',
 '请核对"巡查📌"。','请核对"巡\u200b查"。','请核对"指\u2067向"。','请核对"指\u0301向"。'
])check(x,x);
assert.throws(()=>shared(null),/纯文本/);
console.log('PASS quote pairs, UTF-16 selection, protected inputs and source guard');
