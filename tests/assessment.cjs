'use strict';
require('./hosted-only.cjs');
const assert=require('node:assert/strict');
const p=require('../src/project.js'),rules=require('../src/register.js'),{assessment}=require('../src/forms.js');
const info={day:'2024-02-29',employee:'示例甲',department:'工程管理部',employeeId:'000012',position:'员工',maker:'示例乙',
 detail:'示例事项 A\n第二行',basis:'示例条款'};
for(const kind of assessment.kinds){
 const d=p.blank(kind),q=d.sheet,warning=kind==='警告通知书';
 const empty=p.prepare(d).m;
 assert.equal(empty.header.code,warning?'JL-RS-50':'____________');
 assert.equal(empty.header.effective,warning?'25-07-01':'____________');
 assert(!JSON.stringify(empty).includes('√'));
 assert.equal(JSON.stringify(empty).includes('本人同意'),warning);
 assert.equal(empty.no,'');
 assert.equal(empty.separate,false);
 Object.assign(q,info,warning?{level:'首次',times:'2'}:{result:'核对记录',comment:'保留说明'});
 d.marks={'sheet.detail':[[0,2,3,'FF0000']]};
 const model=p.prepare(d).m;
 assert.equal(model.date,info.day);assert(!model.subject.includes(info.employee));
 assert.equal(model.separate,false);
 const copies=model.items.filter(b=>b.type==='sheetPage');
 assert.equal(copies.length,2);assert.deepEqual(copies[0],copies[1]);
 for(const table of copies){
  assert.equal(table.widths.reduce((a,b)=>a+b,0),model.geo.width);
  assert.equal(table.rows[0].cells[7].paras[0].text,'000012');
  assert.deepEqual(table.rows[1].cells[1].paras[0].marks,d.marks['sheet.detail']);
  assert.equal(table.rows.at(-1).cells[0].paras.at(-1).text,'员工签名：');
  if(warning)assert.match(table.rows[3].cells[1].paras[0].text,/首次（√）.*严重（　）.*最后（　）.*警告 2 次/);
 }
 const entry=rules.extract(d,model);
 assert.deepEqual([entry.date,entry.recipient,entry.number],[info.day,info.employee,'']);
 const cleared=p.emptyForm(d);
 assert.deepEqual(cleared.d.sheet,p.blank(kind).sheet);assert(!JSON.stringify(cleared.m).includes('000012'));
 const wrong=patch=>assert.throws(()=>p.prepare({...d,sheet:{...q,...patch}}));
 wrong({employeeId:12});wrong({day:'2023-02-29'});wrong({approval:'已通过'});wrong({detail:'甲\n'.repeat(70)});
 if(warning){wrong({level:'默认'});wrong({times:'0'});wrong({times:'2.5'});wrong({result:'签收'})}
 else{wrong({level:'严重'});wrong({effectiveOn:'2024-13-01'})}
 q.detail='示例长段。\n'.repeat(12)+'末行';
 const longer=p.prepare(d).m;
 assert.equal(longer.separate,true);assert.equal(longer.items.filter(t=>t.pageBefore).length,1);
 assert(!longer.items.some(t=>t.field==='wfcut'));
 assert.equal(longer.items.filter(t=>t.field==='wfmaker').length,2);
}
console.log('Two-copy assessment, unselected warnings, leading zeros, signing space and complete pages OK');
