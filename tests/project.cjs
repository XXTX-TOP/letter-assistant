// All fixtures here are synthetic. Do not commit local documents or screenshots.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const p=require('../src/project.js'),rect=require('../src/rectification.js'),work=require('../src/maintenance.js');
const {prepare,render}=require('../src/engine.cjs');
const {groups,items,standards,layouts}=p.catalog;
assert.equal(groups.size,8);
assert.equal(items.size,102);
assert.equal(groups.get('标准公文').length,15);
assert.equal(new Set([...groups.values()].flat()).size,items.size);
const base={title:'项目文件 & 校验 <样本>',issuer:'示例项目服务中心',dept:'项目部',to:'示例单位',
 date:'2024-02-29',body:'一、事项\n## 第二层\n工序 A & B <测试> 请核对。\n1.25 倍。',number:'第 2 号',embed:false};
function sample(kind){
 const d={...p.blank(kind),...base};
 if(p.isMeeting(d))Object.assign(d,{venue:'一楼',attendees:'甲\n乙',host:'甲',recorder:'乙',confirmation:'请另行签名。',box:'normal',rows:[['核对资料','例会小组','另行安排']]});
 if(d.rect)Object.assign(d.rect,{room:'1-101',actions:'核对记录',due:'约定时间内',serial:'8',receipt:'both',log:true});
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
for(const kind of p.catalog.pins.slice(1)){
 const input=sample(kind),before=JSON.stringify(input);
 const {d,m}=p.emptyForm(input);
 assert.equal(JSON.stringify(input),before);
 assert(!d.date&&!d.body&&!d.rows.length);
 assert(!JSON.stringify(m).match(/1-101|2024|第 2 号|项目文件|工序 A|样本例会|核对记录|示例：检查/));
 if(m.record)assert(m.items.find(b=>b.type==='grid').rows.slice(1).every(row=>row.slice(1).every(x=>x==='')));
 if(d.job)assert(d.job.areas.every(g=>!g.total&&!g.closed&&!g.progress));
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
  await generate(warm);await generate(rectDraft);
  execFileSync(process.platform==='win32'?'python':'python3',['-B',path.join(__dirname,'project-files.py'),tmp,String(index)],{stdio:'inherit'});
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
