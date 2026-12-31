'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const path=require.resolve('../../src/smart-format/detect.js');
const {detect}=require(path);
const web={};
vm.runInNewContext(fs.readFileSync(path,'utf8'),web);
assert.equal(web.letterFormatDetect,web.letterFormatDetect.detect);
assert.deepEqual(detect([{kind:'paragraph',id:'locked',locked:true,get text(){throw Error('locked text read')}}]).rows.map(r=>r.role),['protected']);
let checks=0;
function check(input,kind,roles){
 const blocks=Object.freeze(input.map((x,i)=>Object.freeze({id:'b'+i,kind:'paragraph',locked:false,
  ...(typeof x==='string'?{text:x}:x)})));
 const result=detect(blocks);
 assert.deepEqual(JSON.parse(JSON.stringify(web.letterFormatDetect.detect(blocks))),result);
 assert.equal(result.kind,kind);
 assert.deepEqual(result.rows.map(r=>r.id),blocks.map(b=>b.id));
 assert.deepEqual(result.rows.map(r=>r.role+(r.level||'')+(r.uncertain?'?':'')),roles.split(' '));
 for(const r of result.rows){
  assert.equal(typeof r.uncertain,'boolean');
  assert.ok(r.reason&&!('text' in r));
 }
 for(const a of result.alternatives)assert.ok(a.reason&&a.id!==kind);
 checks++;
 return result;
}
check(['工作联系函','主题：雨棚复查','致：工程部','一、现场情况','（一）检查范围',
 {numbering:'１．',text:'构件检查'},'(1) 节点位置','① 接缝','附件：复查清单','工程服务中心','2028年2月29日'],
 'letter','title body recipient heading1 heading2 heading3 heading4 heading5 attachment signer date');
check(['示例办〔2027〕3号','关于阅览室开放的通知','各位读者：','开放安排如下：','1. 请按顺序入场。',
 '图1所示为入口。','图 1-2 入口位置',{kind:'image',text:''},'表一 开放时段',{kind:'table',text:'关于申请的请示'},'','综合办公室','2027-03-01'],
 'notice','body title recipient body body? body figureCaption protected tableCaption protected blank signer date');
check(['关于增设阅览座位的请示','主送：管理处','拟增设座位。','妥否，请批示。','后勤管理处','2027.3.2','附件一：平面图'],
 'request','title recipient body body signer date attachment');
check(['通风试验报告','2027年3月1日','1.25万元','1.2 米','2.35%','3.14','运行时间为2027年3月1日。','记录人：甲乙','2027年2月29日'],
 'report','title body? body body body body body body body?');
check(['照度与阅读体验研究','摘要：本文比较不同照度。','关键词：照度；阅读','1 引言','1.1 样本',
 '1.1.1 选取依据','1.1.1.1 复核','1.1.1.1.1 附加条件','参考文献','1. 示例文献','[2] 研究报告'],
 'academic','title abstract keywords heading1 heading2 heading3 heading4 heading5 references body body');
check(['Study of airflow','Abstract: A simulation.','Keywords: air; flow','Figure 2. Simulation','References'],
 'academic','title abstract keywords figureCaption references');
check([{kind:'protected',text:'通知'},{locked:true,text:'关于维修的请示'},{locked:true,text:''},'  ','这是一段普通文字。','陈小禾','2027/3/1'],
 'unknown','protected protected protected blank body body? body?');
check(['工作报告',{level:2,text:'试验方法'},{level:4,text:'一、试验范围'}, {level:8,text:'附加说明'},
 '1.2.3.4.5.6 超出层级','附件已提交。','费用合计：','合计三万元。'],'report','title heading2 heading4? body? body? body body body');
const conflict=check(['关于场地调整的通知','请按新安排执行。','妥否，请批示。'],'notice','title? body body');
assert.deepEqual(conflict.alternatives.map(a=>a.id),['request']);
check(['请审阅设备运行报告','1. 已修复两台水泵','2. 进水压力为 2 MPa','一、已完成水泵测试','与设备公司','2027-12-13'],
 'unknown','body body? body? body? body body?');
check(['甲乙丙','摘要：文字','关键词：文字','1.2研究现状','表 1 所示为数据','1.2.3.4.5检验记录'],
 'academic','body? abstract keywords heading2 body heading5');
check(['关于调整作业时间的通知','业主朋友们：','现场检查由工程部','综合办公室','2028-11-06'],
 'notice','title recipient body signer date');
check(['函','收文单位：工程管理处','请协调处理。','2027年10月1日'],'letter','title recipient body date?');
check(['检测报告','（二）通风情况','1. 本项已处理','设备于2026年5月2日进场。','项目部','２０２７年４月２日'],
 'report','title heading2 body? body signer date');
assert.deepEqual(detect([]),{kind:'unknown',alternatives:[],rows:[]});
console.log('PASS',checks,'synthetic documents + empty input, CommonJS and browser VM');
