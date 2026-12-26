// All fixtures here are synthetic. Do not commit local documents or screenshots.
'use strict';
require('./hosted-only.cjs');
require('./handover.cjs');
require('./dispatch-notice.cjs');
const groupReportSample=require('./group-report.cjs');
{
 const crc=require('../src/docx.js').crc;
 for(const count of [0,1,2,3,6,7,8,9,15,16,31,256,1033,99999]){
  const data=Buffer.alloc(count+9).map((_,i)=>((i*191)^i>>>5)&255).subarray(9);
  let check=-1;
  for(const byte of data){check^=byte;for(let i=0;i<8;i++)check=(check&1?0xedb88320:0)^(check>>>1)}
  if(crc(data)!==check)throw Error('DOCX checksum mismatch '+count);
  let partial=-1;
  for(let i=0;i<data.length;i+=733)partial=crc(data.subarray(i,i+733),partial);
  if(partial!==check)throw Error('DOCX incremental checksum mismatch '+count);
 }
 if((~crc(Buffer.from('123456789'))>>>0)!==0xcbf43926)throw Error('CRC32 vector mismatch');
}
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const p=require('../src/project.js'),rect=require('../src/rectification.js'),work=require('../src/maintenance.js');
const req=require('../src/request.js');
const {prepare,render}=require('../src/engine.cjs');
// Overlay touches each range a bounded number of times, even if two
// heavily marked sets interleave. No timing assertion depends on the runner.
{
 const {overlay,format}=require('../src/marks');
 const base=[[0,8,1,'','fang'],[10,12,2,'112233']];
 const top=[[0,2,2,'FF0000'],[3,6,4,''],[6,11,9,'001122'],[12,14,2,'112233']];
 const before=JSON.stringify([base,top]);
 assert.deepEqual(overlay(base,top),[
  [0,2,3,'FF0000','fang'],[2,3,1,'','fang'],[3,6,4,'','fang'],[6,8,9,'001122','fang'],
  [8,11,9,'001122'],[11,14,2,'112233']
 ]);
 assert.equal(format('甲乙丙丁',base,s=>s,v=>'['+v+']',7),'[甲]乙丙[丁]');
 assert.equal(JSON.stringify([base,top]),before);
 const size=4000;
 let touches=0;
 const runs=(delta,flag)=>new Proxy(Array.from({length:size},(_,i)=>[3*i+delta,3*i+delta+2,flag,'']),{
  get(a,k){if(k!=='length')touches++;return a[k]}
 });
 const combined=overlay(runs(0,1),runs(1,2));
 assert.equal(combined.length,3*size);
 assert.ok(touches<=size*8,'formatting should stay linear in range count');
 assert.deepEqual(combined.at(-2),[3*size-2,3*size-1,3,'']);
}
const {groups,items,standards,layouts}=p.catalog;
assert.equal(groups.size,13);
assert.deepEqual(groups.get('公文范本'),['印发通知']);
assert.deepEqual(groups.get('员工考核'),['考核单','警告通知书']);
assert.deepEqual(groups.get('电梯安全管理'),require('../src/forms.js').elevator);
assert.equal(items.size,148);
assert.equal(p.catalog.pins.length,54);
assert(p.catalog.pins.includes('工程整改进度汇报（集团版）'));
assert(p.catalog.pins.includes('承接查验及整改进度汇报'));
assert.equal(groups.get('标准公文').length,15);
assert.equal(new Set([...groups.values()].flat()).size,items.size);
const base={title:'项目文件 & 校验 <样本>',issuer:'示例项目服务中心',dept:'项目部',to:'示例单位',
 date:'2024-02-29',body:'一、事项\n## 第二层\n工序 A & B <测试> 请核对。\n1.25 倍。',number:'第 2 号',embed:false};
function sample(kind){
 const d={...p.blank(kind),...base};
 if(d.dispatch)Object.assign(d,{number:'示办〔2024〕2号',title:'示例管理办法'});
 if(d.sheet){const raw=p.blank(kind);raw.embed=false;return raw}
 if(d.contract){const raw=p.blank(kind);raw.embed=false;raw.contract.project='测试园区';return raw}
 if(d.handover){const raw=p.blank(kind);raw.embed=false;Object.assign(raw.handover,{project:'示例园区',total:'9',closed:'0'});return raw}
 if(d.daily){const raw=p.blank(kind);raw.embed=false;Object.assign(raw.daily,{project:'样本',month:'2',day:'29',total:'9',closed:'0'});return raw}
 if(p.isMeeting(d))Object.assign(d,{venue:'一楼',attendees:'甲\n乙',host:'甲',recorder:'乙',confirmation:'请另行签名。',box:'normal',rows:[['核对资料','例会小组','另行安排']]});
 if(d.rect)Object.assign(d.rect,{room:'1-101',actions:'核对记录',due:'约定时间内',serial:'8',receipt:'both',log:true});
 if(d.request)Object.assign(d,{title:'关于示例园区采购固定资产的请示',number:'',dept:'示例分公司',issuer:'示例公司',body:'请复核现场需求。',
  request:{...d.request,category:'固定资产采购',project:'示例园区',serial:'7',terms:'费用待核。',decision:'申请核定采购事项。'}});
 if(d.job)Object.assign(d,{title:'样本'+kind,to:'',number:'',issuer:'',dept:'',body:'核对：请核对。',job:{project:'样本',areas:[
  {name:'分区甲',range:'甲楼',total:'8',closed:'2',progress:'示例：检查\n> 次项\n复查：计划'},
  {name:'分区乙',total:'0',closed:'0',progress:'本期未登记'}]}});
 return d;
}
const meeting=sample('会议纪要');
assert.equal(p.cnDate(meeting.date,true),'2024年2月29日星期四');
assert.ok(p.filenameWarning('20260302.草稿.json',meeting.date));
assert.equal(p.filenameWarning('样本20240229.docx',meeting.date),'');
const meetingModel=prepare(meeting).m;
assert.equal(meetingModel.items[0].rows[0][1],meeting.title);
assert.equal(meetingModel.items.at(-1).height,4735);
assert.equal(prepare({...meeting,box:'large'}).m.items.at(-1).height,8606);
assert.ok(!prepare({...meeting,box:'none'}).m.items.some(it=>it.type==='signBox'));
for(const invalid of [{date:'2025-02-29'},{title:' '},{venue:''},{number:7},{embed:1},{rows:[['','','时限']]},{rows:[['x']]},{rows:Array(201).fill(['x','',''])},{recordCode:'无效'.repeat(12)},{grid:'X'},{standard:'custom',size:18,leading:14},{family:'bogus'},{layout:'bogus'},{kind:'工作联系函'},{unknown:null}]){
 assert.throws(()=>prepare({...meeting,...invalid}),JSON.stringify(invalid).slice(0,40));
}
const warm=sample('温馨提示');warm.showDate=false;warm.body='## 材料说明\n型材：样品 1.8mm。\n玻璃：测试 6+12A+6 Low-E。';
const warmItems=prepare(warm).m.items;
assert(warmItems.some(i=>i.strong));
assert(!warmItems.at(-1).text.includes('2024'));
const rectDraft=sample(rect.kind);rectDraft.number='';
const fix=prepare(rectDraft).m;
assert.equal(fix.subject,base.title+'（1-101室）');
assert.equal(fix.no,'【示例项目服务中心】整字〔2024〕第0008号');
assert.equal(fix.items.filter(x=>x.role==='receipt').length,1);
assert(!fix.items.some(x=>/拒签|视为同意/.test(x.text)));
assert.equal(fix.items.at(-2).together,true);assert(fix.items.at(-2).keep);
assert.throws(()=>prepare({...rectDraft,rect:{...rectDraft.rect,due:''}}));
const mock=fix.items.map(b=>b.text).join('\n');
const rpt=rect.parse(mock,p.blank(rect.kind));
assert.equal(rpt.rect.receipt,'both');assert.equal(rpt.rect.log,true);
assert.equal(rpt.rect.room,'1-101室');
assert.throws(()=>rect.parse(mock.replace('1栋101室','2栋101室'),p.blank(rect.kind)));
assert.throws(()=>rect.parse(mock.replace('施工方负责人签收：____________','施工方负责人签收：甲'),p.blank(rect.kind)));
assert(rect.notes('拒绝签字，视为同意').some(s=>s.includes('拒签')));
const job=prepare(sample(work.kind)).d;
const summary=work.summary(job,p.cnDate);
assert(summary[0].includes('25.0%'));assert(summary[2].includes('闭环率—'));
assert.equal(work.stats(job.job,job.date).closed,2);
const original=prepare(job).m.items.map(i=>(i.list?i.list.n+'. ':'')+i.text).join('\n').replace('25.0%','24.9%');
const imported=work.parse(original,p.blank(work.kind));
assert(work.notes(original,'20240302.docx').length===2);
assert.equal(prepare(imported).m.items[2].text.includes('24.9%'),true);
assert.equal(imported.job.areas[0].progress,job.job.areas[0].progress);
imported.job.areas[0].closed='3';
assert(!prepare(imported).d.job.keepSource);
assert(prepare(imported).m.items[2].text.includes('37.5%'));
for(const n of ['9','-1','1.0','','NaN']){imported.job.areas[0].closed=n;assert.throws(()=>prepare(imported))}
assert.throws(()=>prepare({...job,job:{...job.job,areas:[job.job.areas[0],job.job.areas[0]]}}));
assert.throws(()=>prepare({...job,job:{...job.job,areas:[]}}));
assert.equal(work.stats({areas:[{total:'16',closed:'1'}],precision:'1'}).rate,'6.3%');
const q=sample(req.kind),form=prepare(q).m;
assert.equal(form.no,'示例分公司示例园区[2024]007号');
assert.equal(form.subject,req.title(q.request));
assert.equal(form.items.at(-1).text,'示例公司\n示例分公司\n示例园区客户服务中心\n2024年2月29日');
assert.equal(form.items.at(-1).align,'center');
assert.equal(form.items.at(-1).together,true);
assert(form.items.at(-2).keep&&form.items.at(-3).keep);
assert.deepEqual([form.geo.w,form.geo.h],[10320,12940]);
const custom={...q,number:'自定字〔09〕',branding:false,request:{...q.request,paper:'a4',center:'示例项目部'}};
assert.equal(prepare(custom).m.no,custom.number);
assert.deepEqual([prepare(custom).m.geo.w,prepare(custom).m.geo.h],[11906,16838]);
assert.equal(prepare(custom).m.geo.width,form.geo.width);
assert.equal(prepare(custom).m.geo.l,prepare(custom).m.geo.r);
assert.equal(form.items.find(i=>i.field==='body').align,'both');
assert.equal(prepare(custom).m.items.find(i=>i.field==='body').align,'left');
const retitled=category=>req.title({...q.request,category,project:'青松花园项目'});
assert.equal(retitled('定制物料采购'),'关于青松花园项目定制物料采购的请示');
assert.equal(retitled('其他事项'),'');
assert.equal(Object.keys(req.presets).length,7);
for(const category of Object.keys(req.presets)){
 const item={...q,request:{...q.request,category,serial:'007',year:'2023'}};
 item.title=req.title(item.request)||'关于示例园区现场复核的请示';
 const m=prepare(item).m,round=req.parse(m.items.map(i=>i.text).join('\n'),p.blank(req.kind),m.no);
 assert.equal(round.title,item.title);assert.equal(round.date,item.date);assert.equal(round.body,item.body);
 assert.deepEqual(round.request,item.request);
 assert.equal(round.closing,item.closing);
 assert(req.notes(round).some(t=>t.includes('年份')));
 const clean=p.nextRequest({...item,contact:'甲',number:'旧号',attachments:'旧附件',to:'原主送'});
 assert.deepEqual(clean.request,{...req.blank(),project:item.request.project,category});
 assert(!clean.number&&!clean.body&&!clean.contact&&!clean.attachments);
 assert.equal(clean.to,'分公司领导');
 assert.equal(clean.date,p.blank(req.kind).date);
}
const noSerial=req.parse(form.items.map(i=>i.text).join('\n'),p.blank(req.kind),form.no.replace('007','___'));
assert(!noSerial.request.serial&&!noSerial.number);
assert.equal(req.number(noSerial),'示例分公司示例园区[2024]___号');
assert(req.notes(noSerial).some(t=>t.includes('文号留空')));
assert.equal(req.filenameWarning('公文-007-示例.docx',form.no),'');
assert(req.filenameWarning('公文-009-示例.docx',form.no));
assert.equal(req.serialKey(' 〔2026〕 004号'),'[2026]004号');
assert.equal(req.notes({...q,body:'该项该项费用（见附件。'}).length,3);
assert.throws(()=>req.parse(form.items.map(i=>i.text).join('\n').replace('2月29日','2月30日'),p.blank(req.kind)));
for(const invalid of [{project:''},{decision:''},{category:'无效'},{paper:'A3'},{serial:'09x'},{serial:'0012'},{year:'2'},
 {project:'项目'.repeat(21)},{terms:33},{center:'中心\n落款'},{unknown:1}]){
 assert.throws(()=>prepare({...q,request:{...q.request,...invalid}}));
}
for(const invalid of [{layout:'red'},{standard:'official'},{to:''},{rows:[['明细','','']]},{body:''},{request:null}]){
 assert.throws(()=>prepare({...q,...invalid}));
}
for(const kind of p.catalog.pins.slice(1)){
 const input=sample(kind),before=JSON.stringify(input);
 const {d,m}=p.emptyForm(input);
 assert.equal(JSON.stringify(input),before);
 assert(!d.date&&!d.body&&!d.rows.length);
 assert(!JSON.stringify(m,(k,v)=>typeof v==='number'?0:v).match(/1-101|2024|第 2 号|项目文件|工序 A|样本例会|核对记录|示例：检查/));
 if(m.record)assert(m.items.find(b=>b.type==='grid').rows.slice(1).every(row=>row.slice(1).every(x=>x==='')));
 if(d.job)assert(d.job.areas.every(g=>!g.total&&!g.closed&&!g.progress));
 if(d.request){
  assert(!d.request.terms&&!d.request.decision&&!d.request.serial&&!d.request.year);
  assert(!JSON.stringify(m).match(/费用待核|现场需求|申请核定/));
  assert.equal(m.header.code,'示例分公司示例园区[____]___号');
  assert(m.items.at(-1).text.endsWith('______年____月____日'));
 }
}
// Exercise the original text with missing blanks, auto-derived rates and multiple contractors.
const daily=require('../src/daily.js');
{
 const a=Object.assign(daily.blank(),{month:'12',day:'31',project:'示例园区',closed:'1',total:'9',full:'1',homes:'4',urgentTotal:'4',urgentClosed:'0',added:'2',checked:'2',waiting:'1'});
 a.firms[0].name='保留单位';a.firms[0].total='3';a.firms[0].dueDay='3';
 const b=daily.nextDay(a,'2024-12-31',true);
 assert.deepEqual([b.month,b.day,b.total,b.closed,b.open,b.partial,b.urgentOpen,b.added,b.checked,b.waiting],['1','1','9','1','8','3','4','','','']);
 assert.equal(b.firms[0].name,'保留单位');assert.equal(b.firms[0].total,'');assert.equal(b.firms[0].dueDay,'');
 assert.equal(daily.comparison(b).changes.length,0);b.added='0';b.passed='1';b.urgentToday='1';
 assert.deepEqual(daily.comparison(b).changes.map(r=>[r.key,r.expected]),[['closed','2'],['urgentClosed','1']]);
 assert.equal(daily.comparison({...b,project:'其它园区'}).blocked,true);
 assert.equal(daily.plusDay('2024-02-29'),'2024-03-01');
 assert.throws(()=>daily.plusDay('2025-02-29'));
 assert.throws(()=>daily.nextDay(a,'2025-02-28'));
 assert.equal(a.added,'2');
 assert.equal(p.prepare({...p.blank(daily.kind),daily:b}).d.daily.previous.date,'2024-12-31');
 assert(!daily.plain(b).includes('2024-12-31'));
}
const paper=p.blank(daily.kind);
paper.embed=false;paper.daily.project='示例一期';
// A sales split partitions the ledger. Urgency and contractors are overlapping views.
{
 const workRates=daily.parseWork('施工单位\t工种\t累计问题\t正式销项\r\n施工单位甲\t强电\t１０\t８\r\n施工单位甲\t弱电\t2\t1\r\n施工单位乙\t门窗\t8\t4\r\n');
 const seed={"project":"示例园区","month":"2","day":"29","homes":"10","full":"4","soldTotal":"12","soldClosed":"9","unsoldTotal":"8","unsoldClosed":"4","urgentHomes":"5","urgentFull":"2","urgentTotal":"10","urgentClosed":"6","urgentToday":"1","affected":"1","added":"2","checked":"3","passed":"2","failed":"1","returnedFirms":"2","returned":"5","unassigned":"1","assigned":"2","waiting":"3","rework":"1","plan":"2","planCheck":"3","firms":[]};
 const q=report({...seed,workRates,urgentHomeRate:'92%',soldRate:'42%'}).d.daily;
 assert.deepEqual([q.total,q.closed,q.open,q.rate,q.salesAuto],['20','13','7','65%',true]);
 assert.deepEqual([q.soldOpen,q.soldRate,q.unsoldOpen,q.unsoldRate],['3','75%','4','50%']);
 assert.deepEqual([q.urgentOpen,q.urgentRate,q.urgentPartial,q.urgentHomeRate],['4','60%','3','40%']);
 assert.deepEqual(daily.workStats(q.workRates),{sums:[{name:'施工单位甲',total:'12',closed:'9',open:'3',rate:'75%'}],notes:[]});
 assert.deepEqual(daily.reconcile(q,true),{notes:[],filled:0});
 const review=patch=>daily.reconcile({...q,...patch}).notes.join(' ');
 assert.match(review({full:'11',homes:'12',closed:'5',salesAuto:false}),/整户销项户数超过累计正式销项条数/);
 assert.match(review({homes:'12'}),/未整户销项户数超过尚未销项条数/);
 assert.match(review({full:'9'}),/加急未整户销项户数超过总体未整户销项户数/);
 assert.doesNotMatch(review({closed:'',salesAuto:false}),/户数超过累计正式销项条数/);
 const grid=p.model({...paper,daily:q}).items.find(b=>b.rateGrid);
 assert.deepEqual(grid.rows[1],['1','施工单位甲','强电','10','8','2','80%']);
 assert.deepEqual(grid.rows[4],['小计','施工单位甲','—','12','9','3','75%']);
 const text=daily.plain(q);
 for(const s of ['整体销项率65%','加急销项率60%','加急销户率40%','已售房源：累计12条','未售房源：累计8条','单位小计｜施工单位甲：累计12条，正式销项9条，未销项3条，销项率75%'])assert(text.includes(s),s);
 assert.deepEqual(p.prepare(daily.parse(text,paper)).d.daily,q);
 for(const bad of ['销项率80%','加急销项率60%','加急销户率40%','销项率75%','销项率50%'])assert.throws(()=>daily.parse(text.replace(bad,'销项率21%'),paper));
 assert.throws(()=>daily.parse(text.replace('单位小计｜施工单位甲','单位小计｜乙'),paper));
 const next=daily.nextDay(q,'2024-02-29');
 assert.equal(next.day,'1');assert.equal(next.month,'3');
 assert.equal(next.urgentFull,'2');assert.equal(next.urgentToday,'');assert.equal(next.added,'');
 assert.equal(next.affected,'');assert.equal(next.waiting,'');
 assert.deepEqual(next.workRates,workRates);next.workRates[0].closed='7';assert.equal(q.workRates[0].closed,'8');
 next.soldClosed='10';daily.calculate(next);assert.equal(next.rate,'70%');
 next.soldClosed='';daily.calculate(next);assert.equal(next.rate,'');assert.equal(next.closed,'');
 const old=report({total:20,closed:13,urgentHomes:5,affected:1,urgentTotal:10,urgentClosed:6}).d.daily;
 assert.equal(old.urgentHomeRate,'');assert.equal(old.urgentPartial,'');
 const legacy=daily.plain(old).replace('整体销项率','销项率').replace(/\n加急销项率[^\n]*/,'');
 assert.deepEqual(p.prepare(daily.parse(legacy,paper)).d.daily,old);
 const manual=report({...seed,total:22,closed:14,salesAuto:true}).d.daily;
 assert.equal(manual.salesAuto,false);assert.equal(manual.rate,'63.64%');
 assert(daily.reconcile(manual).notes.some(n=>n.includes('与总体')));
 const zeros=report({soldTotal:0,soldClosed:0,unsoldTotal:3,unsoldClosed:0,urgentHomes:0,urgentFull:0,urgentTotal:0,urgentClosed:0}).d.daily;
 assert.deepEqual([zeros.rate,zeros.soldRate,zeros.unsoldRate,zeros.urgentRate,zeros.urgentHomeRate],['0%','—','0%','—','—']);
 assert.deepEqual(p.prepare(daily.parse(daily.plain(zeros),paper)).d.daily,zeros);
 const unknown=report({soldTotal:3,soldClosed:'',urgentHomes:4,urgentFull:0,workRates:daily.parseWork('施工单位甲\t强电\t3\t')}).d.daily;
 assert.deepEqual([unknown.rate,unknown.soldRate,unknown.soldOpen,unknown.urgentHomeRate],['','','','0%']);
 assert.deepEqual(p.prepare(daily.parse(daily.plain(unknown),paper)).d.daily,unknown);
 const dup=daily.workStats([...workRates,{...workRates[0],company:'施 工单位甲'}]);
 assert.equal(dup.sums.length,0);assert(dup.notes.some(n=>n.includes('重复')));
 assert.equal(daily.workStats([workRates[0],{...workRates[1],closed:''}]).sums.length,0);
 const bad=report({...seed,urgentFull:6,soldClosed:13,workRates:[{company:'甲',trade:'弱电',total:2,closed:3}]}).d.daily;
 assert.equal(bad.urgentHomeRate,'—');assert.equal(bad.soldRate,'—');
 for(const phrase of ['整户销项超过累计加急','已售房源销项超过','销项超过该工种'])assert(daily.reconcile(bad).notes.some(n=>n.includes(phrase)));
 for(const invalid of ['甲\t强电\t-1\t1','甲\t强电\t3','甲\t\t3\t1','甲\t电气\t1.5\t0'])assert.throws(()=>daily.parseWork(invalid));
 assert.throws(()=>report({workRates:[{subtotal:3}]}));
 assert.throws(()=>report({workRates:Array.from({length:daily.maxRows+1},()=>({}))}));
 for(const special of [false,true]){
  const extra=special?{trades:[daily.trade('弱电')],urgentUnits:[daily.urgentUnit()]}:{};
  const brief=report({...extra,...seed,omitCoordination:true}).d.daily;
  const body=daily.plain(brief);
  assert(!body.includes('地产协调'));assert(body.includes((special?'六':'五')+'、下一步安排'));
  assert.deepEqual(p.prepare(daily.parse(body,paper)).d.daily,brief);
 }
 assert.throws(()=>report({omitCoordination:true,firms:[{name:'保留单位'}]}));
 const wiped=p.emptyForm({...paper,daily:q}).d.daily;
 assert.deepEqual(wiped.workRates,workRates.map(()=>daily.workRate()));
 assert(!JSON.stringify(wiped).includes('施工单位甲'));
 assert.deepEqual(p.prepare(daily.parse(daily.plain(wiped),paper)).d.daily,wiped);
}
// Synthetic mixed numbering. Current detail counts are independent of cumulative totals.
{
 const urgentUnits=daily.parseDetails('1. A-601（3条）：门窗。\n2.B-701 (１条):待复查。\n3、Ｃ栋802室 （2条）：收口。');
 const trades=daily.parseDetails('地坪漆（2条）｜B1：局部起皮。\n进展及下一步：待复查。\n弱电（____条）：按点位复核。',true);
 assert.equal(urgentUnits[1].room,'B-701');
 assert.deepEqual(daily.unitStats(urgentUnits),{homes:'3',total:'6',notes:[]});
 assert.equal(trades[1].count,'');
 assert.equal(trades[0].progress,'待复查。');
 assert.deepEqual(daily.missingTrades(trades).map(r=>r.trade),['燃气','消防','强电']);
 const {d,m}=report({month:'2',day:'29',urgentUnits,trades,total:30,closed:5,urgentHomes:9,urgentTotal:12,urgentClosed:3});
 const printed=daily.plain(d.daily);
 assert.equal(m.items.map(b=>b.text).join('\n'),printed.replace(/\n\n/g,'\n'));
 assert.match(printed,/共3户、6条/);
 assert.match(printed,/五、分专业整改进度\n1\. 地坪漆（2条）｜B1：局部起皮。\n进展及下一步：待复查。/);
 assert.match(printed,/六、需地产协调的施工单位及原因[\s\S]*七、下一步安排/);
 assert.deepEqual(p.prepare(daily.parse(printed,paper)).d.daily,d.daily);
 assert.throws(()=>daily.parse(printed.replace('共3户、6条','共4户、6条'),paper));
 assert.throws(()=>daily.parse(printed.replace('1. A-601','无效明细\n1. A-601'),paper));
 assert.equal(d.daily.urgentHomes,'9');assert.equal(d.daily.urgentOpen,'9');assert.equal(d.daily.open,'25');assert.equal(d.daily.affected,'');
 assert.deepEqual(daily.reconcile(d.daily,true),{filled:0,notes:[]});
 const next=daily.nextDay(d.daily,'2024-02-29',false,true);
 assert.equal(next.urgentUnits[1].count,'');assert.equal(next.trades[0].area,'B1');
 assert.equal(next.trades[0].progress,'');assert.equal(next.trades[0].count,'');
 assert.equal(daily.nextDay(d.daily,'2024-02-29').urgentUnits,undefined);
 const blank=p.emptyForm(d).d.daily;
 assert(blank.urgentUnits.every(r=>!r.room&&!r.pending&&!r.count));assert.deepEqual(blank.trades,[daily.trade('地坪漆'),daily.trade('弱电')]);
 assert.deepEqual(p.prepare(daily.parse(daily.plain(blank),paper)).d.daily,blank);
 const dup=urgentUnits.concat({room:'C-802',count:'2',pending:'同户'});
 const stats=daily.unitStats(dup);
 assert.equal(stats.homes,'3');assert.equal(stats.total,'');assert.match(stats.notes.join(''),/同一户/);
 const partial=report({urgentUnits:[{room:'D-100',pending:'问题'}]}).d.daily;
 assert.match(daily.plain(partial),/共1户、____条/);
 assert.equal(partial.urgentHomes,'');assert.equal(partial.urgentTotal,'');
 assert(!daily.plain(paper.daily).includes('当前无加急户待整改'));
 const none=report({urgentUnits:[]}).d.daily;
 assert.match(daily.plain(none),/当前无加急户待整改。/);
 assert.deepEqual(p.prepare(daily.parse(daily.plain(none),paper)).d.daily,none);
 assert.equal(daily.unitStats([{room:'D-100',count:'0',pending:'核对'}]).total,'0');
 assert.throws(()=>report({urgentUnits:[{room:'Z',count:-1}]}));
 assert.throws(()=>report({trades:[{trade:'自填',count:'1.5'}]}));
 assert.throws(()=>report({trades:[{trade:'自填',note:'未识别的字段'}]}));
 assert.throws(()=>report({urgentUnits:Array.from({length:daily.maxRows+1},daily.urgentUnit)}));
 const markDoc=report({trades:[{trade:'自定义',area:'2',pending:'2',count:2}]}).d;
 markDoc.marks={'daily.trades.0.pending':[[0,1,1,'C00000']]};
 const entry=p.model(markDoc).items.find(item=>item.field==='dailyTrade0');
 assert.equal(entry.marks[0][0],entry.text.lastIndexOf('2'));
}
const blankText=daily.plain(paper.daily);
const raw=blankText.replace('、____条','、条').replace('率____%','率%')
 .replace('________，____条；________，____条','_，条；，条').replace('涉及户数：____户；问题合计：____条','涉及户数：户；问题合计：条');
assert.deepEqual(p.prepare(daily.parse(raw,paper)).d.daily,paper.daily);
function report(fields){
 return p.prepare({...paper,daily:{...paper.daily,...fields}});
}
for(const [total,closed,expected] of [
 ['','',''],['',0,''],[3,'',''],[3,0,'0%'],[0,0,'—'],[1,5,'—'],[10,10,'100%'],[3,1,'33.33%'],
 [3,2,'66.67%'],['３２','１','3.13%'],[100,53,'53%'],[99999999,50000000,'50%']
]){
 const {d,m}=report({total,closed,rate:'99.999%'});
 assert.equal(d.daily.rate,expected);
 assert.equal(m.items.map(b=>b.text).join('\n'),daily.plain(d.daily).replace(/\n\n/g,'\n'));
 assert.ok(m.items[2].text.includes('销项率'+(expected||'____%')+'。'));
 assert.deepEqual(p.prepare(daily.parse(daily.plain(d.daily),paper)).d.daily,d.daily);
}
const demo=report({total:3,closed:1,open:2,homes:'2',full:'1',partial:'1',month:'2',day:'29',
 returned:100,passed:1,failed:0,checked:1,assigned:1,unassigned:0,waiting:0,rework:1,
 urgentTotal:2,urgentOpen:2,urgentClosed:0,urgentToday:0,sourceRate:'',
 firms:[{name:'示例甲',issues:[{label:'示例问题；待查',count:0}],homes:'1',reason:'示例原因',request:'核实进度',dueHour:0},
  {name:'示例乙',range:'示例楼栋',issues:[{label:'甲，内容',count:1},{label:'乙',count:2}]}]}).d;
const checkedText=daily.plain(demo.daily);
assert.equal(demo.daily.rate,'33.33%'); // neither returned nor urgent is added to the numerator
assert.deepEqual(daily.reconcile(demo.daily),{notes:[],filled:0});
const mismatch=p.prepare(daily.parse(checkedText.replace('33.33%','86%'),paper)).d.daily;
assert.equal(mismatch.rate,'33.33%');assert.equal(mismatch.sourceRate,'86%');
assert(daily.reconcile(mismatch).notes.some(n=>n.includes('86%')));
assert.deepEqual(p.prepare(daily.parse(checkedText,paper)).d.daily,demo.daily);
assert.deepEqual(p.emptyForm(demo).d.daily,paper.daily);
assert(!JSON.stringify(p.emptyForm(demo)).includes('示例甲'));
const inconsistent=report({...demo.daily,open:'10',partial:'',checked:'',urgentOpen:'',day:'30',urgentToday:'5',waiting:'1'}).d.daily;
const suggested=daily.reconcile(inconsistent,true);
assert.equal(suggested.filled,3);
assert.equal(inconsistent.open,'2');
assert.equal(inconsistent.sourceOpen,'10');
assert.equal(inconsistent.partial,'1');assert.equal(inconsistent.checked,'1');assert.equal(inconsistent.urgentOpen,'2');
assert.deepEqual(inconsistent.firms.map(f=>f.total),['0','3']);
for(const s of ['月、日','四种','原稿未销项条数','加急销项'])assert(suggested.notes.some(n=>n.includes(s)));
const migrated=report({total:12331,closed:123,open:123,homes:200,full:199,partial:3,urgentTotal:50,urgentClosed:10,urgentOpen:9}).d;
assert.deepEqual([migrated.daily.open,migrated.daily.partial,migrated.daily.urgentOpen,migrated.daily.rate],['12208','1','40','1%']);
assert.deepEqual([migrated.daily.sourceOpen,migrated.daily.sourcePartial,migrated.daily.sourceUrgentOpen],['123','3','9']);
assert.deepEqual(p.prepare(migrated).d,migrated);
assert(!daily.plain(migrated.daily).includes('尚未销项123条'));
for(const [a,b,expected] of [['','',''],['','1',''],['4','',''],['8','9',''],['0','0','0'],['３','２','1'],['99999999','0','99999999']]){
 const result=report({total:a,closed:b,homes:a,full:b,urgentTotal:a,urgentClosed:b}).d.daily;
 assert.deepEqual([result.open,result.partial,result.urgentOpen],Array(3).fill(expected));
}
const zero=report({total:0,closed:0,firms:[]}).d;
assert.match(daily.plain(zero.daily),/销项率—。/);
assert.match(daily.plain(zero.daily),/今日无须地产协调。/);
for(const s of ['标题',raw+'\n额外内容',raw.replace('三、',''),raw.replace('加急','紧急')])assert.throws(()=>daily.parse(s,paper));
for(const data of [{day:'1a'},{total:-1},{closed:'1%'},{plan:'3.1'},{firms:null},{firms:[{issues:[]}]},
 {firms:Array(31).fill({})},{firms:[{request:'换\n行'}]},{bad:1}]){
 assert.throws(()=>report(data));
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'doc-catalog-'));
 try{
  let index=0;
  const generate=async d=>{
   const dir=path.join(tmp,String(index++));fs.mkdirSync(dir);
   await render(d,dir,{portable:true});
   const checked=JSON.parse(fs.readFileSync(path.join(dir,'draft.json'),'utf-8'));
   assert.deepEqual(prepare(checked).d,checked);
  };
  for(const [name,c] of items)await generate(c.privateLetter?{subject:'项目测试',to:'示例单位',body:'第一段',embed:false}:sample(name));
  for(const standard of Object.keys(standards))for(const layout of Object.keys(layouts)){
   const d={...sample('公告'),layout,standard,venue:'一楼',pageStyle:'dash',branding:false};
   const s=p.style(d);
   if(standard==='official'){assert.equal(s.geo.width,Math.round(156*1440/25.4));assert.equal(s.size,16)}
   await generate(d);
  }
  await generate({...sample('通知'),title:'关于巡查的通知',number:'国办发（２０２５）第００４１号'});
  const dispatch=sample('印发通知');
  dispatch.dispatch.note=true;
  await generate({...dispatch,layout:'red',dept:''});
  await generate(warm);await generate(rectDraft);await generate(custom);await generate(groupReportSample);
  for(const d of [demo,paper,zero,report({total:32,closed:1}).d])await generate(d);
  execFileSync(process.platform==='win32'?'python':'python3',['-B',path.join(__dirname,'project-files.py'),tmp,String(index)],{stdio:'inherit'});
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
