const assert = require('node:assert/strict');
const {prepare}=require('../src/engine.cjs');
const {today}=require('../src/letter.js');
const input={to:'示例单位',subject:'主题：测试',body:'正文',seq:'12'};
const issued={...input,date:'2026-12-13'};
const manual={...issued,numberYear:'2025',numberMonth:'7'};
assert.equal(prepare(input).d.date,today());
assert.deepEqual(prepare({...input,format:'letter-assistant/v1'}).d,prepare(input).d);
assert.equal(prepare(issued).m.no,'BFWY/HN-2026-12-012');
assert.equal(prepare(manual).m.no,'BFWY/HN-2025-07-012');
assert.equal(prepare(manual).m.stamp,'2026.12.13');
assert.equal(prepare(manual).m.sign.at(-1),'2026年12月13日');
assert.equal(prepare({...manual,signDate:'2026-12-15'}).m.sign.at(-1),'2026年12月15日');
assert.equal(prepare({...issued,numberYear:'2024'}).m.no,'BFWY/HN-2024-12-012');
assert.equal(prepare({...manual,seq:''}).m.no,'BFWY/HN-2025-07-___');
for(const override of [{numberYear:'20'},{numberMonth:'00'},{numberMonth:'13'},{date:'2026-02-29'},{seq:'x'},{to:''},{to:undefined},{signDate:'2024-13-01'},{blocks:[{problem:'问题'}]},{other:1}])
 assert.throws(()=>prepare({...issued,...override}));
const original=prepare(manual).d;
assert.deepEqual(prepare(original).d,original);
const {letterModel}=require('../src/letter.js');
const cleared={...original,date:'',signDate:'',numberYear:'',numberMonth:''};
const blankDate=letterModel(cleared);
assert.equal(blankDate.no,'BFWY/HN-____-__-012');
assert.equal(blankDate.stamp,'____.__.__');
assert.equal(blankDate.sign.at(-1),'____年__月__日');
assert.equal(letterModel({...original,date:''}).no,'BFWY/HN-2025-07-012');
assert.equal(letterModel({...original,sync:false,signDate:''}).sign.at(-1),'____年__月__日');
assert.equal(letterModel({...cleared,sync:false,signDate:'2026-12-15'}).sign.at(-1),'2026年12月15日');
assert.throws(()=>prepare(cleared),/日期/);
assert.throws(()=>prepare({...original,signDate:'',sync:false}),/日期/);
console.log('Offline engine numbering, dates, validation and round-trip OK');
const layout=require('../src/layout.js');
assert.equal(layout.characters('甲🌲\t🌲 乙　\n'),4);
for(const s of ['','项目整改记录','甲🌲乙爨丙','\uD83D甲\uDD00']){
 const cursor=layout.cursor(s),chars=Array.from(s);
 assert.equal(cursor.count,chars.length);
 assert.deepEqual(chars.map((_,i)=>s.slice(cursor.at(i),cursor.at(i+1))),chars);
}
assert.equal(layout.units.emu(1440),914400);
assert.equal(layout.units.mm(1440),25.4);
assert.equal(layout.units.px(1440),96);
assert.throws(()=>prepare({...issued,template:'invalid'}));
for(const template of Object.keys(layout.profiles)){
 for(let n=25;n<=176;n++){
  const subject='关于'+'复'.repeat(n)+'的函';
  const m=prepare({...issued,template,subject}).m;
  assert.equal(m.subjectLines.join(''),'主题：'+subject);
  assert.ok(m.subjectLines.every(t=>t.length>=3&&t.length*280<=m.geo.width));
 }
}
console.log('Page dimensions and title integrity OK');
