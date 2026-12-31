'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(require.resolve('../../src/'+p+'.js'),'utf8');
const source=read('reading/clean');
function load(shared){
 const host=vm.createContext({});
 if(shared)vm.runInContext(read('smart-format/source'),host);
 vm.runInContext(source,host);
 return host.letterClean.scan;
}
const standalone=load(false),integrated=load(true);
function scan(text,kind){
 const rows=JSON.parse(JSON.stringify(integrated(text,{kind})));
 assert.deepEqual(rows,JSON.parse(JSON.stringify(standalone(text,{kind}))));
 let boundary=0;
 for(const r of rows){
  assert.ok(Number.isInteger(r.start)&&Number.isInteger(r.end)&&r.start>=boundary&&r.end>r.start&&r.end<=text.length);
  assert.equal(text.slice(r.start,r.end),r.original);
  assert.equal(typeof r.suggestion,'string');
  assert.ok(['warning','tip'].includes(r.level)&&r.reason&&r.rule&&r.source&&r.scope);
  assert.equal(typeof r.safe,'boolean');
  if(r.safe)assert.notEqual(r.original,r.suggestion);
  for(const pos of [r.start,r.end]){
   assert.ok(!(text[pos-1]==='\r'&&text[pos]==='\n'));
   assert.ok(!/[\udc00-\udfff]/.test(text.charAt(pos)));
  }
  boundary=r.end;
 }
 return rows;
}
function accept(text,rows){
 for(const r of rows.slice().reverse())if(r.safe){
  assert.equal(text.slice(r.start,r.end),r.original);
  text=text.slice(0,r.start)+r.suggestion+text.slice(r.end);
 }
 return text;
}
const sample='园区值班👩🏽‍🔧\r\n\u00a0\u00a0请核\u200b对,及时反馈。\r\n\r\n \r\n\r\n　　现场复核﹐请留存照片！';
const items=scan(sample,'letter');
assert.deepEqual(items.filter(r=>r.safe).map(r=>[r.original,r.suggestion]),[
 ['\u00a0\u00a0',''],['\u200b',''],[',','，'],[' \r\n\r\n',''],['﹐','，']
]);
assert.equal(items[0].start,sample.indexOf('\u00a0'));
assert.equal(accept(sample,[items[1]]),sample.replace('\u200b',''));
const clean=accept(sample,items);
assert.equal(clean,'园区值班👩🏽‍🔧\r\n请核对，及时反馈。\r\n\r\n　　现场复核，请留存照片！');
assert.deepEqual(scan(clean,'letter'),[]);
const sensitive=[
 '　　正文首行缩进。','  故意留白。','\t列甲\t列乙','材料  单价  备注','名称｜项目｜数量',
 '　　一、工程,管理','（二）材料\u200b检查','　　① 签收﹐核对','附件：照片,记录','图一 施工,位置',
 '文件编号：ＡＢ－１２３','预约时间 09:30，金额￥1,234.50。','２３：３０ 至 ０１：３０','账户 ６２２２ １２３４',
 'https://example.invalid/a,b?q=字段,名称','用户+tag@example.invalid','Hello, world!','cafe\u0301',
 '👨‍👩‍👧‍👦 1️⃣ ❤️','العمل 中文,内容','עברית,中文','\u2067方向,文字\u2069','签章：工程,办公室',
 '代码示例','\u0060\u0060\u0060','\u00a0示意,代码','\u0060\u0060\u0060'
].join('\n');
const notices=scan(sensitive);
assert.ok(notices.some(r=>r.original==='\u2067'&&!r.safe));
assert.ok(notices.every(r=>!r.safe));
assert.equal(accept(sensitive,notices),sensitive);
const intentional='　　段落开始。\n\n　　下一段。\r\r签名：________\u2028\u2028\u2028日期：________';
assert.equal(accept(intentional,scan(intentional)),intentional);
const stray='\ufeff正文起始。\r普通段落;后续安排。\n　　\u00a0请回复。';
assert.equal(accept(stray,scan(stray)), '正文起始。\r普通段落；后续安排。\n　　请回复。');
const prefix='\u00a0\u00a0　　原本有缩进。\n　\u00a0　保留行首空格。';
assert.equal(accept(prefix,scan(prefix)),'　　原本有缩进。\n　　保留行首空格。');
const continuation='附件：\n　　\u00a0材料,说明。\n　　图纸,清单。\n一、准备事项\n    复核,签收。\n清单\n甲　乙,丙';
assert.equal(accept(continuation,scan(continuation)),continuation);
assert.ok(scan('文字中有零\u200d宽连接符。').some(r=>!r.safe));
assert.deepEqual(scan('👩🏽‍🔧👨‍👩‍👧‍👦'),[]);
assert.ok(scan('设备型号为Ａ型。').some(r=>!r.safe&&r.original==='Ａ'));
assert.equal(accept(sample,scan(sample,'table')),sample);
const mixed='段落一。\r\n\n\n段落二。';
assert.ok(scan(mixed).some(r=>r.rule==='blank'&&!r.safe));
assert.equal(accept(mixed,scan(mixed)),mixed);
assert.deepEqual(scan(''),[]);
assert.throws(()=>integrated({text:'正文'}),/纯文本/);
console.log('PASS clean: plain JS + shared splitter, UTF-16 ranges, selective edits and protected content');
