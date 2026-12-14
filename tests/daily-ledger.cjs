'use strict';
require('./hosted-only.cjs');
const assert=require('node:assert/strict');
const docs=require('../src/project.js'),api=require('../src/daily-ledger.js'),daily=require('../src/daily.js');
const head=api.headings.join('\t'),project='测试区';
const rows=['A001\t1栋1单元101室\t已售\t是\t甲\t弱电\t正式销项',
 'A002\t1-1-101\t已售\t否\t甲\t强电\t已返单待复查',
 'A003\t1-2-101\t未售\t是\t乙\t消防\t已销项',
 'A004\t2-3-101\t已售\t否\t乙\t地坪漆\t退回返修'];
const parse=lines=>api.parse([head,...lines].join('\r\n'),project);
const original=docs.blank(daily.kind);
Object.assign(original.daily,{project,full:'2',total:'9',closed:'6',day:'31',month:'1',added:'2',affected:'0',urgentUnits:[{room:'1-1-101',count:'1',pending:'人工备注'}],
 workRates:[daily.workRate({company:'甲',trade:'强电',total:2,closed:1})]});
original.marks={'daily.workRates.0.trade':[[0,2,1,'']],'daily.urgentUnits.0.pending':[[0,2,2,'']]};
const d=docs.normalize(original),before=JSON.stringify(d),result=parse(rows),plan=api.propose(d,result);
const next=docs.normalize(plan.next),q=next.daily;
assert.equal(JSON.stringify(d),before);
assert.equal(q.sourceOpen,'');
assert.equal(q.added,'2');
assert.deepEqual(q.urgentUnits,d.daily.urgentUnits);
assert.deepEqual(next.marks['daily.workRates.1.trade'],[[0,2,1,'']]);
assert.deepEqual(next.marks['daily.urgentUnits.0.pending'],[[0,2,2,'']]);
assert.equal(q.homes,'3');
assert.deepEqual([q.unassigned,q.assigned,q.waiting,q.rework],['0','0','1','1']);
assert.deepEqual(daily.ratios.map(([k])=>q[k]),['50%','100%','50%','33.33%','100%']);
assert.deepEqual(result.urgent.map(r=>[r.total,r.closed,r.open]),[[1,1,1],[1,1,0]]);
assert.deepEqual(daily.workStats(q.workRates).sums.map(r=>r.rate),['50%','50%']);
assert(!JSON.stringify(next).includes('A001'));
assert.equal(daily.parse(daily.plain(q),docs.blank(daily.kind)).daily.total,'4');
const reordered=['楼栋\t单元\t问题ID\t房号\t项目\t销售情况\t是否加急户\t工种\t责任单位\t是否销项\t说明',
 '01栋\t1单元\tA\t0101室\t测试区\t已售\t是\t强电\t甲\t是\t"第一行\n""第二行"""',
 '01\t1\tB\t0101\t测试区\t已售\t是\t强电\t甲\t否\t备注'].join('\r\n');
const b=api.parse(reordered,project);
assert.deepEqual(daily.parseWork('\ufeff"施工""甲""\n一部"\t"门\t窗"\t１０\t\r\n'),[
 {company:'施工"甲" 一部',trade:'门 窗',total:'10',closed:''}
]);
assert.throws(()=>daily.parseWork('甲\t强电\t"1\n2"\t1'),/第 1 行/);
assert.throws(()=>daily.parseWork('"甲\n公司"\t强电\t3\t1\n"坏记录'),/第 3 行.*引号/);
assert.equal(b.counts.homes,'1');assert.equal(b.checkedProject,true);
assert.equal(b.unknown,1);assert.equal(b.counts.waiting,undefined);
assert.equal(api.propose(d,b).next.daily.unsoldRate,'—');
for(const [row,pat]of [
 [rows[0],/编号重复/],[rows[1].replace('已售','未售'),/同一户/],[rows[1].replace('待复查','已完成'),/状态不明确/],
 [rows[1].replace('已返单待复查','已整改'),/状态不明确/],[rows[2].replace('未售',''),/销售状态/],
 [rows[1].replace('A002',''),/编号/],[rows[1].replace('强电',''),/工种/],['A003\t1-2-101',/列数/],
 [rows[1].replace('否','不确定'),/加急栏/],['"broken',/引号/]
])assert.throws(()=>parse([rows[0],row]),pat);
assert.throws(()=>api.parse(reordered.replace('测试区','其他区'),project),/项目/);
assert.throws(()=>api.parse(reordered.replace('\t是\t强电','\t否\t强电'),project),/标记不一致/);
assert.throws(()=>api.parse(head+'\t责任单位\n'+rows[0]+'\t丙',project),/两列/);
assert.throws(()=>api.parse(head+'\t问题条数\n'+rows[0]+'\t3',project),/数量/);
assert.throws(()=>parse([]),/仅有表头/);
const bulk=Array.from({length:12331},(_,i)=>[i+1,'楼-'+(i>>1),'已售',i%2?'否':'是','甲','水电',i<123?'已销项':'未销项'].join('\t'));
const t=performance.now(),large=api.propose(d,parse(bulk)).next.daily;
assert.deepEqual([large.total,large.closed,large.open,large.rate,large.urgentFull],['12331','123','12208','1%','61']);
assert.equal(large.homes,'6166');
console.log('Single-pass register grouping, 12331 issues,',Math.round(performance.now()-t),'ms incl. normalization');
assert.throws(()=>parse([...bulk,...bulk.map(s=>'z'+s)]),/20000 条/);
