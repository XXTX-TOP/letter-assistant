'use strict';
// One synthetic register. The ordinary pending issue blocks closure of
// the basement household, even though both of its urgent issues are closed.
const assert=require('node:assert/strict');
const vm=require('node:vm');
const docs=require('../src/project.js'),daily=require('../src/daily.js');
const ledger=require('../src/daily-ledger.js'),tools=require('../src/letter.js');
const project='合成区甲',draft=docs.blank(daily.kind);
const rows=[
 [...ledger.headings,'楼栋','单元','楼层','项目'],
 ['X1','101室','已售','是','甲','门窗','正式销项','2栋','1单元','−1层',project],
 ['X2','２栋１单元－１楼１０１室','已售','是','甲','门窗','正式销项','2栋','1单元','负一层',project],
 ['X3','1-101','已售','否','甲','门窗','已返单待复查','2栋','1单元','-1',project],
 ['X4','101','已售','是','甲','门窗','正式销项','2栋','1单元','1层',project],
 ['X5','2单元101室','已售','是','甲','门窗','已返单待复查','2栋','2单元','1',project]
];
const table=lines=>lines.map(row=>row.join('\t')).join('\n');
const raw=table(rows),scan=ledger.parse(raw,project);
const detail=room=>({room,count:'1',pending:'现场复核'});
Object.assign(draft.daily,{project,month:'12',day:'26',urgentUnits:[detail('2栋2单元一层101室')]});
const original=JSON.stringify(draft);
const plan=ledger.propose(draft,scan),q=docs.normalize(plan.next).daily;
assert.deepEqual([q.total,q.closed,q.homes,q.full,q.waiting],['5','3','3','1','2']);
assert.deepEqual([q.urgentTotal,q.urgentClosed,q.urgentRate],['4','3','75%']);
assert.deepEqual([q.urgentHomes,q.urgentFull,q.urgentPartial,q.urgentHomeRate],['3','1','2','33.33%']);
assert.deepEqual(scan.urgent.map(r=>[r.total,r.closed,r.open]),[[2,2,1],[1,1,0],[1,0,1]]);
assert.deepEqual(q.urgentUnits,draft.daily.urgentUnits);
assert(!plan.notes.some(s=>s.includes('与本次待销项数不同')));
assert(!JSON.stringify(q).includes('X1'));
// Mirror the worker's source serialization without a browser or a real file.
const isolated=vm.runInNewContext([
 'const scan='+ledger.scan, 'const key='+tools.roomKey, 'const records='+tools.pastedRows,
 'const projectKey='+tools.projectKey, 'const uncertainRoom='+tools.uncertainRoom,
 '(s,p,h,n,r)=>scan(s,p,key,h,n,r,records)'
].join(';\n'));
const worker=isolated(raw,project,ledger.headings,ledger.limit,daily.maxRows);
assert.deepEqual(JSON.parse(JSON.stringify(worker)),scan);

const issue=(i,room,...columns)=>[rows[i][0],room,...rows[i].slice(2,7),...columns];
const pair=(a,b)=>ledger.parse(table([
 [...ledger.headings,'楼栋','单元'],issue(1,a,'2栋','1单元'),issue(3,b,'2栋','1单元')
]),project).counts.homes;
assert.equal(pair('2栋-1层101室','2栋1层101室'),'2');
assert.equal(pair('2栋−1层101室','2栋负一层101室'),'1');
assert.equal(pair('负一层0101室','−1层101室'),'2');
assert.equal(pair('1单元101室','1-101'),'1');
// An explicit unit without a building column goes after the building
// already in the room cell. Never turn 2栋3单元 into 3栋2单元.
const byUnit=(room,unit)=>ledger.parse(table([
 [...ledger.headings,'单元'],issue(1,'2栋101室','3'),issue(3,room,unit)
]),project).counts.homes;
assert.equal(byUnit('3栋2单元101室','2'),'2');
assert.equal(byUnit('2栋3单元101室','3'),'1');
assert.equal(byUnit('2-3-101','3'),'1');
assert.deepEqual(daily.unitStats([detail('2栋-1层101室'),detail('2栋1层101室')]),{homes:'2',total:'2',notes:[]});
assert.equal(daily.unitStats([detail('2栋−1层101室'),detail('2栋负一层101室')]).total,'');
assert.throws(()=>ledger.parse(raw.replace('1-101','2-2-101'),project),/第 4 行.*单元/);
assert.throws(()=>ledger.parse(raw.replace('负一层','1层'),project),/第 3 行.*楼层/);
assert.throws(()=>ledger.parse(raw.replace(project,''),project),/第 2 行.*项目/);
assert.throws(()=>ledger.parse(raw.replace(project,'合成区乙'),project),/第 2 行.*项目/);
assert.throws(()=>ledger.parse(raw.replace('项目','所属项目').replace(project,'合成区乙'),project),/第 2 行.*项目/);
const unscoped=table(rows.map(r=>r.slice(0,-1)));
assert.throws(()=>ledger.parse(unscoped,''),/项目/);
assert.throws(()=>ledger.parse(unscoped,'待确认'),/项目/);
const review=ledger.parse(unscoped,project);
assert.equal(review.checkedProject,false);
assert(ledger.propose(draft,review).notes.some(s=>s.includes('没有项目列')));
assert.throws(()=>ledger.propose({...draft,daily:{...draft.daily,project:''}},scan),/项目/);
assert.throws(()=>ledger.propose({...draft,daily:{...draft.daily,project:'合成区乙'}},scan),/项目/);
assert.throws(()=>ledger.propose({...draft,daily:{...draft.daily,project:'合成区乙'}},review),/项目/);
assert.equal(JSON.stringify(draft),original);
assert.equal(table(rows),raw);
console.log('Daily register: 5 issues, 3 homes, urgent closure 3/4 issues and 1/3 homes; project and worker checks OK');
