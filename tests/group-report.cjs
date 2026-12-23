// Fully synthetic. Private project drafts and fonts must never enter hosted checks.
'use strict';
const assert=require('node:assert/strict');
const project=require('../src/project.js'),h=require('../src/daily.js').handover,g=h.group;
const preset=require('../src/template-preset.js'),register=require('../src/register.js');
const q=Object.assign(g.initial('2024-12-31'),{
 project:'测试街区',department:'示例事业部',homes:'10',full:'2',total:'1234',closed:'1000',added:'0',
 returnedFirms:'2',returned:'5',passed:'4',failed:'1',urgentToday:'1',affected:'1',
 urgentTotal:'13',urgentClosed:'8',urgentHomes:'3',urgentFull:'1',
 companies:[{name:'单位甲',count:'117'}],buildings:[{name:'8',count:'52'}],
 buildingsNote:'待人工核对',priority:[{name:'单位甲',count:'2'}],
 focus:'请核对重点点位。',follow:'按楼栋交接。',safety:'待复查。',support:'待协调。',
 plan:'5',planNote:'下次检查以现场为准。',networkNote:'不同登记口径不能相加。',actions:'检查回执。'
});
q.systems.forEach((r,i)=>Object.assign(r,{detail:i===3?'':'现场记录 '+i,next:'复查 '+i}));
q.systems[4].metrics='公区登记 99 处。';q.systems[4].status='待核实';
q.points[0]={location:'西区',result:'三个点位需复测'};
q.points[1]={location:'东区',result:'尚未测试'};
const d={format:'project-document/v1',kind:g.kind,embed:false,handover:q};
const raw=JSON.stringify(d),{d:doc,m}=project.prepare(d),stats=h.calculate(q);
assert.equal(raw,JSON.stringify(d));assert.deepEqual(stats.notes,[]);
assert.deepEqual([stats.open,stats.partial,stats.rate,stats.homeRate,stats.urgentOpen,stats.urgentPartial,stats.urgentRate,stats.urgentHomeRate],
 ['234','8','81.0%','20.0%','5','2','61.5%','33.3%']);
assert.deepEqual(h.groups.map(k=>stats[k].share),['50.0%','22.2%','40.0%']);
assert.equal(m.header.code,'测试街区  /  12月31日整改进度');
assert.equal(m.groupReport.department,q.department);assert.equal(m.pageStyle,'single');
assert.deepEqual(m.items.filter(it=>it.pageBefore).map(it=>it.text),[3,4,5,6,7].map(g.heading));
assert.equal(m.items.filter(it=>it.shade).length,16);
const grids=m.items.filter(it=>it.groupGrid);
assert.deepEqual(grids.map(b=>b.groupGrid),['totals','intercom']);
assert.deepEqual(grids[0].rows[1],['全部问题','1,234条','1,000条','234条','81.0%']);
assert.deepEqual(grids[1].rows,[g.pointRow,['西区','三个点位需复测'],['东区','尚未测试']]);
assert.equal(grids[1].origins[2][1],'handover.points.1.result');
assert(g.isTitle(m.items[0].text,m.items[1].text));assert(!g.isTitle(m.items[0].text,'普通汇报'));
const plain=h.plain(q);
for(const s of ['8栋52条','占22.2%（待人工核对）','占5条的40.0%','西区\t三个点位需复测','13  承接查验资料移交','公区登记 99 处。'])assert(plain.includes(s),s);
assert.equal(h.plain(project.prepare(JSON.parse(JSON.stringify(doc))).d.handover),plain);
const meta=register.extract(doc,m);
assert.equal(meta.issuer,q.department);assert.equal(meta.date,'2024-12-31');
assert.equal(register.extract({...doc,handover:{...q,year:''}},m).date,'');
const copy=project.prepare({...d,handover:{...q,day:'30'}}).m;
assert.deepEqual(copy.items.map((b,i)=>JSON.stringify(b)===JSON.stringify(m.items[i])?-1:i).filter(i=>i!==-1),[1]);
assert.equal(copy.header.code,'测试街区  /  12月30日整改进度');
assert.deepEqual(copy.groupReport,m.groupReport);
const next=h.nextDay(q);
assert.equal(h.isoDate(next),'2025-01-01');assert.equal(next.total,q.total);
assert.equal(next.department,q.department);assert.equal(next.points[0].location,'西区');
assert(!next.points[0].result&&!next.urgentToday&&!next.buildingsNote&&!next.plan&&!next.systems.some(g.populated));
assert(!JSON.stringify(project.emptyForm(doc)).match(/单位甲|三个点位需复测|东区|按楼栋交接|待人工核对|现场记录/));
const clean=preset.create(doc,'测试集团模板',{organization:false,rows:true});
assert(!JSON.stringify(clean).match(/测试街区|示例事业部|单位甲|西区|现场记录|待人工核对/));
const saved=preset.start(preset.create(doc,'内部模板',{organization:true,rows:true})).handover;
assert(!saved.closed&&!saved.plan&&!saved.points[0].result&&saved.points[0].location==='西区');
assert.equal(saved.systems.length,13);
const check=patch=>h.calculate({...q,...patch});
assert.equal(check({closed:''}).open,'');
assert.equal(check({closed:'0'}).rate,'0.0%');
assert.equal(check({total:'0',closed:'0'}).rate,'—');
assert.equal(check({closed:'1235'}).rate,'');
assert(check({urgentToday:'5'}).notes.some(s=>s.includes('今日加急')));
assert(check({points:[{location:'测试点',result:''}]}).notes.some(s=>s.includes('配对')));
assert(check({buildings:[{name:'2栋',count:'9'},{name:'2',count:'5'}]}).notes.some(s=>s.includes('重复')));
assert.throws(()=>project.prepare({...d,handover:{...q,systems:q.systems.slice(1)}}));
assert.throws(()=>project.prepare({...d,handover:{...q,points:Array.from({length:41},g.point)}}));
assert.throws(()=>project.prepare({...d,handover:{...q,open:'0'}}));
assert.throws(()=>project.prepare({...d,kind:h.kind}));
assert.equal(project.blank(h.kind).handover.edition,undefined);
module.exports=d;
console.log('Group report: two grids, five page starts, 13 subjects, handover rates, privacy and date rollover OK');
