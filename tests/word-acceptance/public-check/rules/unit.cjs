'use strict';
// Narrow, in-memory rule checks only. No runner, Office or imported business files.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {inspect} = require('./index');
const {fromPrepared} = require('./prepared');
const {company,request,joint,report,seal} = require('./examples');

function run(doc, pages = false) {
  const prior = JSON.stringify(doc);
  const result = inspect(doc,{pagination:pages});
  assert.equal(result.readOnly,true);
  assert.equal(JSON.stringify(doc), prior, 'Review must not change the input');
  for (const row of result.issues) {
    assert.ok(row.location.field);
    for (const key of ['code','current','suggested','basis','message']) assert.equal(typeof row[key],'string',key);
    assert.ok(['difference','manual','unverified'].includes(row.level));
  }
  return result.issues;
}
const codes = (doc, pages) => run(doc,pages).map(i=>i.code);
const at = (doc, code, pages) => {
  const row = run(doc,pages).find(x=>x.code===code);
  assert.ok(row,code);
  return row;
};

test('profile is explicit and company and official numbers remain distinct',()=>{
  assert.throws(()=>inspect({kind:'请示'}),/profile/);
  assert.throws(()=>inspect({profile:'company',kind:'请示'}),/工作联系函/);
  const c = company(), d = request();
  assert.deepEqual(codes(c),[]);
  assert.deepEqual(codes(d),[]);
  d.fields.number.text='第一示请【2026】第007号';
  assert.equal(at(d,'number.format').suggested,'第一示请〔2026〕7号');
  d.fields.number.text=c.fields.number.text;
  assert.deepEqual(codes(d),['number.official']);
  c.fields.number.text='LAB/HN-2026-13-___';
  assert.deepEqual(codes(c),['number.company']);
  c.fields.number.text='LAB-2026-12-\n009';
  c.fields.date.endParagraph=20;
  assert.deepEqual(codes(c),['number.break','date.break']);
});

test('calendar, separate issue date, and distribution recipient exceptions',()=>{
  const d = request();
  d.fields.date.text='2026年2月29日';
  assert.deepEqual(codes(d),['date.calendar']);
  d.fields.date.text='2024年02月29日';
  assert.equal(at(d,'date.format').suggested,'2024年2月29日');
  d.fields.date.text='2024年2月29日';
  d.fields.recipient={placement:'distribution',text:'主送：示例主管局。',paragraph:23};
  assert.deepEqual(codes(d),[]);
  d.fields.recipient.text='主送：示例主管局：';
  assert.equal(at(d,'recipient.format').location.paragraph,23);
  d.fields.recipient.text='主送：。';
  assert.deepEqual(codes(d),['recipient.empty']);
  const c = company();
  c.singleRow=false; c.fields.recipient='其他处';
  assert.deepEqual(codes(c),['recipient.mismatch']);
  c.fields.greeting='致：';
  assert.deepEqual(codes(c),['greeting.empty']);
});

test('multiple sending authorities do not imply multiple primary recipients',()=>{
  const d=joint();
  assert.deepEqual(codes(d),[]);
  d.fields.number.text='示协请〔2026〕7号';
  d.fields.date.text='2026年2月6日';
  d.signers.reverse();
  assert.deepEqual(codes(d),['joint.number','joint.date','joint.order','joint.order']);
  assert.equal(at(d,'joint.date').suggested,'2026年2月8日');
  delete d.issuers[0].signedAt;
  assert.equal(at(d,'joint.date').level,'unverified');
  d.fields.recipient.text='甲局、乙局：';
  assert.equal(at(d,'recipient.multiple').level,'manual');
  d.signers=[];
  assert.equal(at(d,'signer.missing').level,'difference');
  delete d.signers;
  assert.equal(at(d,'signer.unknown').level,'unverified');
});

test('outline scope resets, decimals and quotations stay prose',()=>{
  const d=request();
  d.body=['一、核实','（一）说明','1.明细','（1）记录','1.5米','2026.12.16','二、结论','（一）复查',
    {role:'quote',text:'八、引文'}];
  assert.deepEqual(codes(d),[]);
  d.body.push({text:'（三）归档',paragraph:33});
  const item=at(d,'heading.sequence');
  assert.deepEqual([item.suggested,item.location.paragraph,item.level],['（二）',33,'manual']);
  d.body=['一、甲','1.乙'];
  assert.deepEqual(codes(d),['heading.jump']);
});

test('semantic prompts are manual only, including scope of negation and quotes',()=>{
  const d=report();
  assert.equal(at(d,'report.approval').level,'manual');
  d.body=['不申请审批。','本次无需报请批准。','请核对审批记录。','引用“请予批准”。','曾经提请审定。'];
  assert.deepEqual(codes(d),[]);
  d.body.push({text:'无需补印，请批准调整目录。',paragraph:24});
  assert.equal(at(d,'report.approval').location.paragraph,24);
  d.body=['资料已核对。'];
  d.fields.closing={text:'妥否，请批示。',paragraph:25};
  assert.deepEqual(at(d,'report.approval').location,{field:'closing',paragraph:25});
  d.body=[];
  assert.deepEqual(codes(d),['report.approval','body.missing']);
  const a=request();
  a.body=['一、申请增补图册。','二、申请另购档案柜。','妥否，请批示。'];
  assert.deepEqual(run(a).map(x=>x.level),['manual','manual']);
  a.body=['申请补齐图册。','一、测算数量','二、安排印刷','妥否，请批示。'];
  assert.deepEqual(codes(a),[]);
});

test('annex sequence, style, unseen inventory, misordered titles and detached files',()=>{
  const d=request(), a=d.annexes;
  a.listed[0].text='附件：1.2026年资料目录'; a.actual[0].text='2026年资料目录';
  assert.deepEqual(codes(d),[]);
  a.listed[0].text='附件：1、2026年资料目录';
  assert.equal(at(d,'annex.marker').suggested,'附件：1.2026年资料目录');
  a.actual.reverse();
  assert.equal(run(d).filter(x=>x.code==='annex.name').length,2);
  a.complete=false;
  assert.deepEqual(codes(d),['annex.marker','annex.inventory']);
  a.actual=[]; a.complete=true;
  assert.deepEqual(codes(d),['annex.marker','annex.count']);
  a.listed=[{text:'附件：1.2号楼资料'}];
  a.actual=[{text:'1.2号楼资料',detached:true,number:'示协发〔2026〕8号'}];
  assert.deepEqual(codes(d),['annex.number']);
});

test('a simulated split or stale record cannot count as a verified real page',()=>{
  const d=seal();
  assert.deepEqual(codes(d,true),['signature.split','seal.split']);
  assert.equal(inspect(d).evidence.source,'simulated');
  d.evidence.signature.to=1;
  assert.deepEqual(codes(d,true),['seal.position']);
  d.evidence.source='word-pdf';
  d.evidence.docxSHA256='1'.repeat(64); d.evidence.pdfSHA256='2'.repeat(64);
  d.docxSHA256='3'.repeat(64);
  assert.deepEqual(codes(d,true),['pages.unbound']);
  assert.equal(inspect(d).evidence.source,'unknown');
  assert.equal(inspect(d,{pagination:false}).evidence.source,'not-requested');
});

test('original order, original images and package evidence are independently required',()=>{
  const d=company(), a={sha256:'a'.repeat(64),caption:'图 1 入口'},b={sha256:'b'.repeat(64),caption:'图 2 中庭'};
  d.photos=[b,a]; d.expected={onlyDate:true,oldDate:'2026年12月15日',photos:[a,b],
    fields:{date:d.fields.date,number:'LAB/HN-2026-11-008'},body:['不同的正文']};
  assert.deepEqual(codes(d),['photo.image','photo.caption','photo.image','photo.caption',
    'original.changed','original.body','original.package']);
  d.photos=[{...a,sha256:''},b];
  assert.equal(at(d,'photo.digest').level,'unverified');
});

test('raw omission and explicit blank department are distinct; output is not edited',()=>{
  const source={standard:'official',kind:'请示',issuer:'示例资料处',showDate:true};
  const item=(field,text)=>({field,type:'p',text});
  const model = {d:{...source,dept:'示例默认部'},m:{project:true,items:[
    item('issuer','示例资料处\n示例默认部\n2026年2月8日'),item('body','请核对资料。')]}};
  const doc=fromPrepared(model,{source});
  assert.equal(at(doc,'issuer.inherited').suggested,'示例资料处');
  assert.equal(doc.fields.issuer,'示例资料处\n示例默认部');
  assert.ok(!codes(fromPrepared(model)).includes('issuer.inherited'));
  assert.ok(!codes(fromPrepared(model,{source:{...source,dept:'示例默认部'}})).includes('issuer.inherited'));
  model.d.dept='';
  model.m.items[0].text='示例资料处\n2026年2月8日';
  assert.ok(!codes(fromPrepared(model,{source:{...source,dept:''}})).includes('issuer.inherited'));
});

test('date comparison never borrows mismatched page records or calls a layout change harmless',()=>{
  const d=company();
  const source='a'.repeat(64), target='b'.repeat(64);
  d.docxSHA256=target;
  d.expected={onlyDate:true,oldDate:'2026年12月15日',sourceSHA256:source,fields:{date:d.fields.date},
    annexes:d.annexes.listed.map(p=>p.text)};
  d.comparison={beforeSHA256:source,afterSHA256:target,from:d.expected.oldDate,to:d.fields.date.text,
    checked:'document-xml-and-other-parts',onlyDate:true};
  const before={source:'simulated',version:'fixture',docxSHA256:source,pdfSHA256:'c'.repeat(64),count:1,
    signature:{from:1,to:1}};
  d.evidence={...before,docxSHA256:target,pdfSHA256:'d'.repeat(64),count:2,signature:{from:2,to:2},
    labels:[{page:1,text:'第 1 页 共 2 页'},{page:2,text:'第 2 页 共 2 页'}],before};
  assert.deepEqual(codes(d,true),['pages.countChanged','pages.signatureMoved']);
  before.version='another';
  assert.deepEqual(codes(d,true),['pages.previous']);
  d.comparison.onlyDate=false;
  d.annexes.listed[0].text='附件：1、另一个名称';
  assert.deepEqual(codes(d),['annex.name','original.annex','original.extraChange']);
});
