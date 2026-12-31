'use strict';
const assert=require('node:assert/strict');
const {fromText}=require('../../src/smart-format/source.js');
const {detect}=require('../../src/smart-format/detect.js');

// Only plain text. A trailing ? means the row must stay out of automatic formatting.
const examples=[
 ['letter',[
  '澄川设备管理处文件','澄设〔２０２７〕 ６ 号','关于泵房停机复核的函','各项目负责人：',
  '一、复核范围','（一）供水设备','１． 水泵','(1) 启停测试','① 回水阀',
  '2. 2027年4月9日前交回记录','（2）备件费1,260.00元','1.25万元用于更换阀门',
  '回执已送至运维服务中心','设备管理处','安全工作组','2027年4月2日','附件 1 复核清单'
 ].join('\r\n'),'body body title recipient heading1 heading2 heading3 heading4 heading5 body? body? body body signer signer date attachment'],
 ['academic',[
  '泵房夜间能耗分析','【摘 要】比较机组夜间负荷。','【关 键 词】机组；负荷',
  '1 采样方案','1.2 元件选型','表 2-1 分时负荷','表 2-1 列明了分时差异',
  '图2给出了测点位置','图 2-2 中央机房布点','参 考 文 献','1. 夜间运行分析'
 ].join('\n'),'title abstract keywords heading1 heading2 tableCaption body body figureCaption references body'],
 ['unknown',[
  '现已收到设备检测报告','附件1 已另行发出','请查阅澄设〔2027〕6号','签章：'
 ].join('\n'),'body body body protected'],
 ['notice',[
  '关于照明移交的通知','（一）年度移交计划','（二）预付人民币叁仟元整','3. 于2027-06-15前交接',
  '工程移交管理部','2027年5月8日','附件 １ 应急照明清单'
 ].join('\n'),'title heading2 body? body? signer date attachment']
];
const actual=examples.map(([kind,text,roles])=>{
 const blocks=Object.freeze(fromText(text).blocks.map(b=>Object.freeze(b)));
 const result=detect(blocks);
 assert.deepEqual(result.rows.map(r=>r.id),blocks.map(b=>b.id));
 assert.equal(blocks.map(b=>b.text+b.eol).join(''),text);
 const expected=roles.split(' ');
 assert.equal(expected.length,blocks.length);
 return {kind:result.kind,expectedKind:kind,lines:result.rows.map((r,i)=>({
  input:blocks[i].text,role:r.role+(r.level||'')+(r.uncertain?'?':''),expected:expected[i],reason:r.reason
 }))};
});
if(process.argv.includes('--evidence'))console.log(JSON.stringify(actual,null,2));
for(const {kind,expectedKind,lines} of actual){
 assert.equal(kind,expectedKind);
 for(const {input,role,expected} of lines)assert.equal(role,expected,input);
}
if(!process.argv.includes('--evidence'))console.log('PASS plain-text structure boundaries');
