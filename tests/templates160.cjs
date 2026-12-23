'use strict';
const assert=require('node:assert/strict');
const ct=require('../src/contract.js'),forms=require('../src/forms.js');
const marks=require('../src/marks.js'),p=require('../src/project.js');
const q=ct.blank('service');
q.tax='3';q.instalments='7';
Object.assign(q.quotes[0],{price:'500',times:'2',count:'10'});
q.quotes[1].price='2000';
assert(!ct.calculate(q).totals.gross);
q.sumpScope='no';
let result=ct.calculate(q);assert.deepEqual(result.errors,[]);
for(const [name,value] of Object.entries({gross:'12000.00',net:'11650.49',tax:'349.51',each:'1714.28',last:'1714.32'}))assert.equal(result.totals[name],value);
q.sumpFee='100';assert(ct.calculate(q).errors.length);
q.sumpScope='yes';q.sumpPrice='extra';assert.equal(ct.calculate(q).totals.gross,'12100.00');
q.sumpPrice='';assert(ct.calculate(q).errors.length);
q.sumpFee='';q.quotes.push(ct.quote('集水井'));assert(ct.calculate(q).errors.some(x=>x.includes('集水井')));
const sump=Object.assign(ct.blank('sump'),{qty:'3',unit:'110.10',tax:'3'});
assert(!ct.calculate(sump).totals.gross);
sump.basis='net';assert.equal(ct.calculate(sump).totals.gross,'340.21');
const pump=Object.assign(ct.blank('pump'),{gross:'100.03',tax:'3',firstRate:'30',paidTo:'95'});
const t=ct.calculate(pump).totals;
assert.deepEqual([t.first,t.balance,t.hold],['30.01','65.02','5.00']);
pump.paidTo='20';assert(ct.calculate(pump).errors.length);
pump.firstRate='-1';assert(ct.calculate(pump).errors.length);
const raw=p.blank('户内整改日报');
raw.daily.firms[0].name='  模拟单位  ';
raw.marks={'daily.firms.0.name':[[2,6,3,'FF0000','kai']]};
assert.deepEqual(p.normalize(raw).marks['daily.firms.0.name'],[[0,4,3,'FF0000','kai']]);
assert.equal(raw.marks['daily.firms.0.name'][0][0],2);
const q50=p.blank('质保金退款申请表');
q50.sheet.due='10.40';q50.sheet.paid='10.41';assert.throws(()=>p.prepare(q50));
q50.sheet.paid='10.00';assert(forms.issues(forms.records.get(q50.kind),q50.sheet).notes.length);
const txt='重复行。重复行。';
const color=marks.set([],4,7,'color','FF0000');
assert.deepEqual(marks.edit(color,txt,'重复行。',null,[0,4]),[[0,3,0,'FF0000']]);
assert.deepEqual(marks.edit(color,txt,'重复行。',null,[4,8]),[]);
assert.throws(()=>marks.validate({body:'💬消息',marks:{body:[[1,2,1,'']]}}));
assert.throws(()=>marks.validate({body:'文字',marks:{body:[[0,2,1,'','unknown']]}}));
// Without an explicit selection a change past the last formatted scalar
// cannot affect earlier ranges. Verify the guarded shortcut against explicit
// edits and keep ambiguous repeated text at the boundary selection-sensitive.
{
 const start=Object.freeze([Object.freeze([0,2,3,'FF0000'])]);
 const text='甲甲甲甲𠮷丙丁戊';
 for(const [a,b,s] of [[4,4,'🌿'],[4,6,'𠮸'],[6,8,'甲'],[7,9,''],[9,9,'甲']]){
  const next=text.slice(0,a)+s+text.slice(b);
  assert.equal(marks.edit(start,text,next),start);
  assert.deepEqual(marks.edit(start,text,next),marks.edit(start,text,next,null,[a,b]));
 }
 assert.deepEqual(marks.edit(start,text,'甲'+text,null,[2,2]),[[0,3,3,'FF0000']]);
 assert.deepEqual(marks.edit(start,text,'甲'+text,null,[0,0]),[[1,3,3,'FF0000']]);
 assert.deepEqual(marks.edit(start,text,'乙'+text),[[1,3,3,'FF0000']]);
 assert.deepEqual(marks.edit(start,text,text+'甲',[0,1,2,''],[9,9]),[[0,2,3,'FF0000'],[9,10,2,'']]);
}
// Edits can share untouched ranges, but must not mutate an undo snapshot.
{
 const old='甲乙丙丁戊己庚辛壬癸';
 const keep=Object.freeze([[0,2,1,''],[3,5,2,''],[5,7,3,'C00000'],[8,9,1,'']].map(r=>Object.freeze(r)));
 const moved=marks.edit(keep,old,old.slice(0,5)+'🌿'+old.slice(5),null,[5,5]);
 assert.deepEqual(moved,[[0,2,1,''],[3,7,2,''],[7,9,3,'C00000'],[10,11,1,'']]);
 assert.equal(moved[0],keep[0]);
 assert.equal(marks.edit(keep,old,old+'新'),keep);
 const merged=marks.set(keep,2,3,'bold');
 assert.deepEqual(merged[0],[0,3,1,'']);
 assert.equal(merged.at(-1),keep.at(-1));
 assert.deepEqual(marks.edit(keep,old,old.slice(0,3)+'改'+old.slice(6),null,[3,6]),
  [[0,2,1,''],[4,5,3,'C00000'],[6,7,1,'']]);
 assert.deepEqual(marks.edit([],old,'新'+old,[0,1,1,'C00000'],[0,0]),[[0,1,1,'C00000']]);
}
// Fixed-seed edit sequence compared to a simple per-character representation.
let seed=1909,spans=[],plain=new Array(80).fill(0);
const next=()=>{seed=(1664525*seed+1013904223)>>>0;return seed};
for(let step=0;step<1500;step++){
 const a=next()%80,b=a+1+next()%(80-a);
 const cmd=['bold','underline','clear'][next()%3],bit=cmd==='bold'?1:2;
 const toggle=!plain.slice(a,b).every(n=>n&bit);
 for(let i=a;i<b;i++)plain[i]=cmd==='clear'?0:toggle?plain[i]|bit:plain[i]&~bit;
 spans=marks.set(spans,a,b,cmd);
 const cells=new Array(80).fill(0);
 for(const [lo,hi,f] of spans)cells.fill(f&3,lo,hi);
 assert.deepEqual(cells,plain);
}
console.log('Contract cents, refund, whitespace, editing repeated text and 1500 range operations passed');
