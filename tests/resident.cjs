// Generated sample texts only. No historic letters, personal phones or resident data.
'use strict';
const assert=require('node:assert/strict');
const n=require('../src/resident.js'),p=require('../src/project.js');
const {today}=require('../src/letter.js');
const notices=[
 [n.lift,{workDate:'2020-11-20',issued:'2020-11-17',reserve:'one'},'每单元保留一部'],
 [n.pest,{workDate:'2020-10-06',issued:'2020-10-06',phase:'done',bait:'yes'},'已投放'],
 [n.pause,{issued:'2020-09-28',firstDay:'2020-10-01',lastDay:'2020-10-07',staffed:'yes'},'国庆'],
 [n.water,{issued:'2020-07-23'},'渗漏'],
 [n.decor,{issued:'',show2:'no',show4:'no'},'设备平台']
];
for(const kind of n.kinds.slice(5))notices.push([kind,{item4:'新增内容',phone:'000'},'新增内容']);
assert.equal(n.kinds.length,23);assert.equal(new Set(n.codes).size,n.kinds.length);
for(const [kind,fields,keyword] of notices){
 const d=p.blank(kind);
 assert.equal(d.sheet.issued,today());
 const paper=p.emptyForm(d).d;
 assert.equal(paper.sheet.issued,'');assert.equal(paper.sheet.issuer,'');
 const sample=p.normalize({...d,sheet:{...d.sheet,...fields}}).sheet;
 for(const q of [paper.sheet,d.sheet,sample]){
  const rows=n.lines(kind,q).map(l=>[l.id,l.text]);
  const parsed=n.read(kind,rows,[]);
  assert.deepEqual(n.lines(kind,parsed).map(l=>[l.id,l.text]),rows);
  assert(!rows.some(([,s])=>/\p{Extended_Pictographic}/u.test(s)));
  assert.equal(n.issues(kind,q).problems.length,0);
  const {m}=p.prepare({...d,sheet:q});
  assert(m.items.some(x=>x.noticeKey?.startsWith('LA_')));
 }
 assert(n.message(kind,sample).includes(keyword),kind+' '+keyword);
}
const state=(kind,options)=>({...n.blank(kind),...options});
const invalid=(kind,options)=>assert.throws(()=>p.prepare({...p.blank(kind),sheet:state(kind,options)}));
invalid(n.pest,{phase:'done',workDate:''});
invalid(n.pest,{phase:'done',workDate:'2999-01-01'});
invalid(n.pest,{phase:'planned',bait:'yes'});
invalid(n.pause,{firstDay:'2020-10-07',lastDay:'2020-10-01'});
invalid(n.lift,{start:'14:00',end:'14:00'});
invalid(n.lift,{start:'25:00'});
invalid(n.decor,{show1:'no',show2:'no',show3:'no',show4:'no',show5:'no'});
const other=n.centers[0];
assert.equal(n.applyCenter(n.lift,state(n.lift,{reserve:'one'}),other).values.reserve,'pending');
assert.equal(n.applyCenter(n.pause,state(n.pause,{phone:'000',staffed:'yes'}),other).values.phone,'');
assert.equal(n.applyCenter(n.pest,state(n.pest,{phase:'done'}),other).values.phase,'planned');
const alias=state(n.pause,{issuer:'紫樾府客户服务中心',salutation:'尊敬的紫樾府各位业主、住户：',phone:'000',staffed:'yes'});
const otherSite=n.applyCenter(n.pause,alias,n.centers[1]);
assert.deepEqual([alias.phone,alias.staffed],['000','yes']);
assert.deepEqual([otherSite.values.phone,otherSite.values.staffed],['','pending']);
assert.match(otherSite.warnings.join(''),/清空.*热线.*值守.*未确认/);
assert.equal(otherSite.values.salutation,'尊敬的'+n.centers[1].project+'各位业主、住户：');
const sameSite={...alias,...n.applyCenter(n.pause,alias,n.centers[0]).values};
assert.deepEqual([sameSite.phone,sameSite.staffed],['000','yes']);
assert.equal(n.greeting('尊敬的自填项目业主：',other.project),'尊敬的自填项目业主：');
assert(!n.message(n.lift,n.blank(n.lift)).includes('每单元保留一部'));
assert(!n.message(n.pest,n.blank(n.pest)).includes('已投放'));
assert(!n.message(n.pause,n.blank(n.pause)).includes('已确认'));
invalid(n.water,{itemOrder:'item1,item2,item3,item1'});
invalid(n.water,{itemOrder:'item1,constructor'});
const list=state(n.water,{item4:'末尾事项',itemOrder:'item3,item4,item1'});delete list.item2;
assert.deepEqual(n.read(n.water,n.lines(n.water,list).map(x=>[x.id,x.text]),[]).itemOrder,list.itemOrder);
assert.equal(n.message(n.water,list).includes('2. 末尾事项'),true);
console.log('23 resident notices, content roundtrip, explicit confirmation, center changes and date guards passed');
