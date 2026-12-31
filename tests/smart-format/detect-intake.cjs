'use strict';
const assert=require('node:assert/strict');
require('../../src/smart-format/source.js');
const {detect}=require('../../src/smart-format/detect.js');
globalThis.letterFormatDetect=detect;
require('../../src/smart-format/engine.js');
const intake=text=>globalThis.letterSmartFormat.text(text);
const cases=[
 ['工作联系函：关于补交电气检测报告\r\n主送：设备工程部\r\n请汇总本周记录。\r\n设施管理处\r\n2027年6月3日',
  'letter','title recipient body signer date'],
 ['通知: 地库出入口分段维护\n各位车主：\n请依次通行。','notice','title recipient body'],
 ['通知：请尽快提交巡检报告','unknown','body?'],
 ['请示：补发设备移交文件\n妥否，请批复。','request','title body']
];
const docs=cases.map(([text])=>intake(text));
const results=docs.map(({blocks,prediction,profileId},i)=>{
 const [text,expectedKind,roles]=cases[i];
 assert.equal(blocks.map(b=>b.text+b.eol).join(''),text);
 assert.deepEqual(prediction.rows.map(r=>r.id),blocks.map(b=>b.id));
 return {text,expectedKind,kind:prediction.kind,profileId,expected:roles.split(' '),
  actual:prediction.rows.map(r=>r.role+(r.uncertain?'?':'')),alternatives:prediction.alternatives.map(a=>a.id)};
});
const manual=detect(docs[0].blocks,'notice');
const signed=intake('通知: 地库出入口分段维护\n文件状态：已签发');
const paper=intake('报告：动力设备运行分析\n摘要：比较分时负荷。\n关键词：能耗');
if(process.argv.includes('--evidence'))console.log(JSON.stringify({
 results,manual,signed:signed.prediction,paper:paper.prediction,profile:paper.profileId
},null,2));
for(const r of results){
 assert.equal(r.kind,r.expectedKind,r.text);
 assert.deepEqual(r.actual,r.expected,r.text);
 assert.equal(r.profileId,'office');
}
assert.deepEqual(results[2].alternatives,['notice']);
assert.equal(manual.kind,'notice');
assert.deepEqual(manual.alternatives.map(a=>a.id),['letter']);
assert.equal(manual.rows[0].uncertain,true);
assert.ok(signed.guarded&&signed.blocks.every(b=>b.locked));
assert.deepEqual(signed.prediction.rows.map(r=>r.role),['protected','protected']);
assert.equal(paper.prediction.kind,'academic');
assert.equal(paper.profileId,'paper');
assert.deepEqual(paper.prediction.rows.map(r=>r.role),['title','abstract','keywords']);
assert.equal(paper.prediction.rows[0].uncertain,true);
if(!process.argv.includes('--evidence'))console.log('PASS plain intake with a document type before the colon');
