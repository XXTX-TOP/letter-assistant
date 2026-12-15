'use strict';
require('./hosted-only.cjs');
const r=require('../src/register.js'),assert=require('node:assert/strict');
{
 const facts=r.snapshotFacts({kind:'约谈记录表',sheet:{project:'乙工程',target:'乙组'}},true);
 const legacy=Object.freeze({kind:facts.kind});
 r.checkSnapshot(legacy,facts);r.checkSnapshot(facts,legacy);
 for(const field of ['project','recipient']){
  for(const name of ['-1层','－１层值班组','甲组-待核-夜班','甲工程-']){
   const other={...facts,[field]:name};
   assert.throws(()=>r.checkSnapshot(other,facts),/首次归档/);
   assert.throws(()=>r.checkSnapshot(facts,other),/首次归档/);
  }
  for(const name of ['','—','____','待核实','待确认']){
   const unknown={...facts,[field]:name};
   r.checkSnapshot(unknown,facts);r.checkSnapshot(facts,unknown);
  }
 }
 assert.throws(()=>r.checkSnapshot({...facts,project:'待核',recipient:'-1层值班组'},facts),/首次归档/);
 r.checkSnapshot({...facts,project:'－１层',recipient:'００１ 组'},{...facts,project:'-1层',recipient:'001组'});
 r.checkSnapshot({...facts,project:'紫樾府'},{...facts,project:'紫境雅苑'});
 assert.throws(()=>r.checkSnapshot({...facts,project:'-1层'},{...facts,project:'1层'}),/首次归档/);
 const unit={...facts,room:'2栋1201室'};
 r.checkSnapshot({...unit,room:'2-1201'},unit);r.checkSnapshot({...unit,room:'2栋待核'},unit);
 assert.throws(()=>r.checkSnapshot({...unit,room:'2-1202'},unit),/首次归档/);
 assert.throws(()=>r.checkSnapshot({...unit,project:'甲工程'},unit),/首次归档/);
 r.checkSnapshot({...unit,room:'2栋负一层101室'},{...unit,room:'2栋－１层-101'});
 r.checkSnapshot({...unit,room:'2栋待核单元1201室'},{...unit,room:'2-1-1201'});
 for(const [left,right] of [['-1层','1层'],['-1层101室','-1层102室'],['2栋-1层','2栋1层'],
  ['1栋待核','2栋1201室'],['2栋待核单元1201室','2-1-1202'],['2栋1单元待核','2栋2单元1201室']]){
  const a={...unit,room:left},b={...unit,room:right};
  assert.throws(()=>r.checkSnapshot(a,b),/首次归档/);
  assert.throws(()=>r.checkSnapshot(b,a),/首次归档/);
 }
}
const now='2026-07-25T17:00';
const draft={kind:'整改通知书',title:'装修整改通知书',issuer:'紫樾府客户服务中心',date:'2026-07-01',rect:{room:'5栋704室',serial:'1',due:'2026年7月10日前'}};
const row={...r.extract(draft),id:'a',family:'a',mode:'generated',created:now};
assert.equal(row.project,'紫樾府');assert.equal(row.due,'2026-07-10');
assert(!r.day('2025-02-29'));assert(r.day('2024-02-29'));
const send={action:'dispatch',when:'2026-07-02T09:30',recipient:'示例收件方',channel:'现场',actor:'甲',proof:'样本 001'};
const step=(t,action,more)=>r.reduce(t,r.event(t,{...send,action,...more},now));
assert.throws(()=>step(row,'received'));
assert.throws(()=>step(row,'dispatch',{proof:''}));
assert.throws(()=>step(row,'dispatch',{when:'2026-08-01T00:00'}));
assert.throws(()=>step(row,'dispatch',{recipient:''}));
assert(!r.overdue(row,'2026-07-20'));assert(!r.pending(row));
const sent=step(row,'dispatch'),other={...sent,project:'紫境雅苑',room:'5-704',family:'b'};
assert.equal(r.stats([sent,other],now.slice(0,10)).households,1);
assert.equal(r.stats([sent,other,{...other,project:'融泽府'}]).households,2);
assert.equal(r.stats([sent,{...other,room:''}]).unknown,1);
assert.equal(r.stats([sent,{...other,room:'5栋1单元704室'}]).households,2);
const unknownHomes=r.stats([sent,{...other,room:'待核'},{...other,room:'5栋待核单元704室'},
 {...other,room:'____栋____室'},{...other,project:'未确认'}]);
assert.deepEqual([unknownHomes.households,unknownHomes.unknown],[1,4]);
const serialA={...sent,number:'A-01'},serialB={...other,number:'Ａ －０１'};
const clash=r.catalog([serialA,serialB]);
assert(clash.duplicate(serialA)&&clash.duplicate(serialB));
assert.equal(serialB.number,'Ａ －０１');
assert(!r.catalog([serialA,{...serialB,family:serialA.family}]).duplicate(serialA));
assert(!r.catalog([serialA,{...serialB,kind:'工作联系函'}]).duplicate(serialA));
assert(!r.catalog([serialA,{...serialB,number:'A-1'}]).duplicate(serialA));
assert(r.overdue(sent,'2026-07-11'));assert(!r.overdue(sent,'2026-07-10'));
// A Word advisory used to disappear from the rectification ledger on reply.
const advisory={...sent,...r.extract({},{publicKind:'整改告知书'},'核对稿.docx'),project:'测试项目',room:'5栋704室'};
const answered=step(advisory,'reply');
assert.equal(r.pending(answered),true);assert.equal(r.stats([answered]).households,1);
assert.deepEqual(r.list([answered],{scope:'rect'}),[answered]);
assert(!r.actions(answered).includes('close'));
assert.equal(r.state(step(step(answered,'passed'),'close')),'已销项');
assert(!r.pending(step({...advisory,kind:'对外通知'},'reply')));
const addresses=['5栋704室','15栋704室','5栋7041室','5栋1单元704室'].map(room=>({...advisory,room}));
const found=room=>r.catalog(addresses).list({room}).map(row=>row.room);
assert.deepEqual(found('５－７０４'),['5栋704室']);
assert.deepEqual(found('5栋'),['5栋704室','5栋7041室','5栋1单元704室']);
assert.deepEqual(found('5-1-704'),['5栋1单元704室']);
assert.deepEqual(found('704室'),['5栋704室','15栋704室','5栋1单元704室']);
const signed=step(step(sent,'delivered'),'received');
assert.equal(r.state(signed),'已签收');assert(r.pending(signed));assert(!signed.closed);
assert.throws(()=>step(signed,'close'));
assert.throws(()=>step(signed,'failed',{when:'2026-06-30T01:00'}));
const failed=step(step(signed,'inspect'),'failed');assert(r.pending(failed));
const pass=step(step(step(failed,'rework'),'inspect'),'passed');
assert(!pass.closed);assert.throws(()=>step(pass,'close',{proof:' '}));
const done=step(pass,'close');assert.equal(r.state(done),'已销项');assert(!r.pending(done));
const back=step(done,'reopen');assert.equal(back.returns,1);assert(r.pending(back));assert(!back.closed);
const withdrawn=step(sent,'withdraw');assert.equal(r.stats([withdrawn]).sent,0);assert.throws(()=>step(withdrawn,'dispatch'));
assert.equal(r.list([sent,other],{project:'紫樾府',room:'5-704',state:'逾期'},'2026-07-13').length,2);
assert.equal(r.list([row,sent],{by:'dispatch',from:'2026-07-02',to:'2026-07-02'}).length,1);
assert.equal(r.list([row,other],{from:'2026-07-26'}).length,0);
const letter=step({...row,kind:'工作联系函'},'dispatch');
assert(!r.pending(step(letter,'reply')));assert.throws(()=>step(letter,'close'));
const csv=r.csv([{...sent,title:' =30+1\n"说明"',number:'@test'}]);
assert(csv.startsWith('\ufeff'));assert(csv.includes("' =30"));assert(csv.includes("'@test"));
assert(!csv.includes('示例收件方'));assert(!csv.includes('样本 001'));
// The queue uses only effective dispatches. A reply on a rectification
// is not a closure, and a signed receipt is independent of later review.
const receipt=step(step(answered,'received'),'inspect');
assert.equal(r.state(receipt),'待复查');
assert.deepEqual(r.list([receipt,letter],{state:'有签收记录'}),[receipt]);
assert.deepEqual(r.list([receipt,letter],{state:'有回复记录'}),[receipt]);
assert.deepEqual(r.list([receipt,letter,row,withdrawn],{state:'未登记签收'}),[letter]);
assert.deepEqual(r.list([receipt,letter,row,withdrawn],{state:'未登记回复'}),[letter]);
assert.deepEqual(r.list([receipt,letter],{state:'已签收'}),[],'current state stays distinct from history');
const cutoff='2026-12-31';
const deadline=(due,base=letter)=>Object.freeze({...base,due});
const early=deadline('2026-07-05'),late=deadline('2026-12-30',back),today=deadline(cutoff,receipt),
 tomorrow=deadline('2027-01-01'),week=deadline('2027-01-07',pass),later=deadline('2027-01-08');
const noDue=deadline('',answered);
const pool=Object.freeze([row,later,noDue,week,late,withdrawn,early,today,tomorrow,done,step(letter,'reply')]);
const tasks=r.followList(pool,cutoff);
assert.deepEqual(tasks.counts,{late:2,today:1,soon:2,missing:1,later:1});
assert.deepEqual(tasks.items,[early,late,today,tomorrow,week,noDue,later]);
assert.deepEqual(r.followList(pool,cutoff,'soon'),{items:[tomorrow,week],counts:tasks.counts});
assert.equal(r.period(week,'2027-01-08'),'late');
assert.equal(r.period(deadline('2028-03-01'),'2028-02-23'),'soon');
assert.equal(r.period(deadline('2028-03-02'),'2028-02-23'),'later');
assert.equal(r.period(step(letter,'reply'),cutoff),'');
assert.deepEqual(r.list(pool,{by:'due',from:cutoff,to:'2027-01-01',scope:'pending'}),[today,tomorrow]);
assert.deepEqual(r.list([noDue],{by:'due'}),[noDue]);
assert.deepEqual(r.list([noDue],{by:'due',to:cutoff}),[]);
const scoped=r.catalog([sent,other,{...other,project:'紫境雅苑二期'}]);
assert.deepEqual(scoped.list({project:'紫境雅苑'}),[sent,other]);
assert.equal(scoped.list({project:'紫樾府二期'}).length,1);
assert.equal(scoped.list({q:'紫樾府'}).length,3);
const people=r.catalog([sent,{...sent,sender:'经办甲'},{...sent,sender:'甲',room:'15-704'}]);
assert.deepEqual(people.list({sender:' 甲 ',project:'紫境雅苑',room:'5-704',scope:'pending'}),[sent]);
const report=r.followCsv([{...today,title:'隐私标题',sha:'文件摘要',number:'＝A1',sender:'经办甲'},withdrawn,done],cutoff);
assert.equal(report.trim().split('\r\n').length,2);
assert(report.startsWith('\ufeff')&&report.includes('今天到期')&&report.includes('待复查')&&report.includes("'＝A1"));
for(const text of ['隐私标题','文件摘要','经办甲','样本 001','示例收件方'])assert(!report.includes(text));
// Existing dispatch summaries must stay byte-for-field equivalent to replay.
assert.deepEqual(sent,{...row,events:1,last:'dispatch',latest:send.when,sent:send.when,
 channel:send.channel,recipient:send.recipient,sender:send.actor});
{
 const V=require('../src/version-diff.js');
 const first={...row,id:'v1',sha:'doc1',output:'Word',version:1,number:'A-7',room:'5栋1单元704室'};
 const next={...first,id:'v2',sha:'doc2',version:2,date:'2026-07-02'};
 const a={date:first.date,signDate:first.date,body:'首段\n旧表述',blocks:[{caption:'旧图注',pics:[{url:'old-photo-ref'}]}],
  noticeLogos:{left:'north',right:'key'},sheet:{token:'old-secret'}};
 const b={...a,date:next.date,signDate:next.date};
 const source=JSON.stringify(a);
 assert.equal(V.compare(first,next,a,b).onlyDate,true);
 assert.equal(V.compare(first,{...next,number:'A-8'},a,b).onlyDate,false);
 assert.equal(V.compare(first,next,a,null).missing,true);
 assert.equal(V.compare(first,next,a,null).onlyDate,false);
 assert.equal(V.compare(first,next,a,a).onlyDate,false);
 const changed=V.compare(first,{...next,number:'A-8'},a,{...b,body:'首段\n新表述',to:'接收方',
  blocks:[{caption:'新图注',pics:[{url:'new-photo-ref'}]}],noticeLogos:{left:{url:'data:image/png;base64,example'},right:'key'},
  sheet:{token:'new-secret'}});
 for(const k of ['编号','图注','图片','正文','日期','字段','页眉'])assert(changed.groups[k],k);
 assert.equal(changed.changes.find(c=>c.group==='正文').line,2);
 assert.equal(changed.onlyDate,false);
 assert.doesNotMatch(JSON.stringify(changed),/photo-ref|base64|secret|token/);
 assert.doesNotMatch(V.excerpt('API_KEY=example-credential'),/credential/);
 assert.equal(JSON.stringify(a),source);
 const other={...next,family:'separate',project:'紫境雅苑',room:'5-1-704'};
 assert.equal(V.relation(first,other),'possible');
 const toA={...first,recipient:'甲单位'},toB={...other,recipient:'乙单位'};
 assert.equal(V.relation(toA,toB),'');
 assert.equal(V.relation(toA,{...toB,family:toA.family}),'');
 assert.equal(V.relation(toA,{...toB,family:toA.family,events:1}),'family');
 assert.throws(()=>V.compare(toA,toB,a,b),/无法比较/);
 assert.equal(V.relation(first,{...other,room:'5-2-704'}),'');
 assert.equal(V.relation(first,{...other,project:'示例二期'}),'');
 assert.equal(V.relation(first,{...other,mode:'manual'}),'');
 assert.throws(()=>V.compare(first,first,a,a),/无法比较/);
}
console.log('Ledger issue, delivery, evidence, correction, return, dispatch date, project and household checks passed');
