// One synthetic inspection report. Never read a user's draft or installed fonts.
'use strict';
const assert=require('node:assert/strict');
const project=require('../src/project.js'),daily=require('../src/daily.js'),h=daily.handover;
const templates=require('../src/template-preset.js'),register=require('../src/register.js');
const d=project.blank(h.kind);
d.embed=false;
const q=d.handover=Object.assign(h.fresh('2024-12-31'),{
 project:'示例园区',homes:'8',full:'3',total:'26',closed:'6',added:'1',returnedFirms:'2',returned:'5',
 checked:'3',passed:'2',failed:'1',waiting:'2',focus:'核对收房安排。',review:'退回问题须按原点位复查。',
 companies:[{name:'甲组',count:'5'},{name:'乙组',count:'2'}],buildings:[{name:'2栋',count:'9'}],
 indoor:'核对玻璃更换计划。',follow:'请协调补件。',rush:'核对到场时间。',
 urgentTotal:'10',urgentClosed:'6',urgentHomes:'4',urgentFull:'2',urgentToday:'1',affected:'1',
 priority:[{name:'甲组',count:'3'}],transfer:'资料清单待双方核对。',actions:'逐户复查。\n核对在场记录。',
 plan:'6',planCheck:'4',planNote:'未查不销项。'
});
Object.assign(q.systems[2],{detail:'示例电梯待复查。',next:'复核联络记录。\n电梯五方通话专项：核对回执。'});
Object.assign(q.systems[3],{count:'40',detail:'登记数不等于未销项。',next:'核实点位。'});
const before=JSON.stringify(d),a=h.calculate(q);
assert.deepEqual(a.notes,[]);
assert.deepEqual([a.open,a.partial,a.rate,a.homeRate,a.urgentOpen,a.urgentPartial,a.urgentRate,a.urgentHomeRate],
 ['20','5','23.1%','37.5%','4','2','60.0%','50.0%']);
assert.deepEqual(h.groups.map(k=>[a[k].total,a[k].share]),[['7','35.0%'],['9','45.0%'],['3','75.0%']]);
assert.equal(h.pct('1','16'),'6.3%');
const {d:current,m}=project.prepare(d);
assert.equal(JSON.stringify(d),before);
assert.deepEqual(m.items.filter(x=>x.role==='heading').map(x=>x.text),h.headings);
assert.deepEqual(m.items.filter(x=>x.pageBefore).map(x=>x.text),[h.headings[4]]);
assert(m.items[0].titleRule);assert(m.items.every(x=>x.multiple===312));
assert(m.items.some(x=>x.text.startsWith('1. 电梯系统')&&x.strong&&!x.bold));
assert(m.items.some(x=>x.text.startsWith('电梯五方通话专项')&&x.bold&&x.indent===0));
assert(m.items.some(x=>x.text.startsWith('2. 弱电及智能化系统（登记40条）')&&x.bold));
const text=h.plain(q),parsed=h.parse(text);
assert.equal(parsed.year,'');assert.equal(h.plain(parsed),text);assert.equal(parsed.systems.length,2);
assert.equal(h.plain(project.prepare(JSON.parse(JSON.stringify(current))).d.handover),text);
assert.throws(()=>h.parse(text.replace('23.1%','20.0%')));
assert.throws(()=>h.parse(text.replace('占75.0%','占37.5%')));
assert.throws(()=>h.parse(text.replace('截至12月31日','截至12月30日')));
assert.throws(()=>h.parse(text.replace(h.headings[5],'')));
assert.equal(register.extract(current,m).date,'2024-12-31');
assert.equal(register.extract({...current,handover:parsed},m).date,'');
assert.throws(()=>h.nextDay(parsed));
const changed=project.prepare({...d,handover:{...q,day:'30'}}).m;
assert.deepEqual(changed.items.map((x,i)=>x.text===m.items[i].text?-1:i).filter(i=>i!==-1),[0,2]);
const next=h.nextDay(q);
assert.equal(h.isoDate(next),'2025-01-01');
assert.equal(next.closed,'6');assert.equal(next.urgentFull,'2');assert.equal(next.companies[0].name,'甲组');
assert(!next.companies[0].count&&!next.passed&&!next.plan&&!next.transfer&&!next.urgentToday);
assert(!next.systems.some(h.active));assert.equal(JSON.stringify(d),before);
const empty=project.emptyForm(d);
assert.equal(empty.d.handover.project,q.project);
assert(!empty.d.handover.total&&!empty.d.handover.day&&!empty.d.handover.year);
assert(!/甲组|联络记录|核对收房安排|示例电梯|23\.1%/.test(JSON.stringify(empty)));
const preset=templates.create(current,'示例查验',{organization:false,rows:true});
assert(!/示例园区|甲组|核对回执|到场时间|核对收房安排/.test(JSON.stringify(preset)));
assert(!templates.start(JSON.parse(JSON.stringify(preset))).handover.total);
const stats=change=>h.calculate({...q,...change});
assert.equal(stats({closed:''}).open,'');assert.equal(stats({closed:'0'}).rate,'0.0%');
assert.equal(stats({closed:'0',total:'0'}).rate,'—');
assert.equal(stats({closed:'27'}).open,'');assert(stats({closed:'27'}).notes.length);
assert.equal(stats({companies:[{name:'甲组',count:''}]}).companies.total,'');
assert.equal(stats({companies:[{name:'甲组',count:'21'}]}).companies.share,'');
assert.equal(stats({buildings:[{name:'2',count:'2'},{name:'2栋',count:'3'}]}).buildings.total,'');
assert(stats({checked:'2'}).notes.some(s=>s.includes('复查')));
assert(stats({urgentToday:'3'}).notes.some(s=>s.includes('加急')));
assert(stats({month:'2',day:'30'}).notes.some(s=>s.includes('日期')));
const noCount=project.prepare({...d,handover:{...q,total:0,closed:0}}).d;
assert.equal(noCount.handover.closed,'0');assert.equal(h.calculate(noCount.handover).open,'0');
const numbered={...q,project:'示例园区2',month:'1'};
assert.equal(h.parse(h.plain(numbered)).project,numbered.project);
const styled=project.prepare({...d,marks:{'handover.actions':[[6,8,1,'A10000']]}}).m;
assert.deepEqual(styled.items.find(b=>b.text==='核对在场记录。').marks,[[0,2,1,'A10000']]);
assert.throws(()=>project.prepare({...d,handover:{...q,total:'-1'}}));
assert.throws(()=>project.prepare({...d,handover:{...q,open:'1'}}));
assert.throws(()=>project.prepare({...d,handover:{...q,systems:[{detail:1}]}}));
assert.equal(project.blank(daily.kind).handover,undefined);
console.log('Handover report: totals, date changes, separate public issues, original text, carry-over and clean copies passed');
