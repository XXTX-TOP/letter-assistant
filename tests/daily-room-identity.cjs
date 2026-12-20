'use strict';
// Single small fixture derived from tests/daily-ledger.cjs. Each variant
// changes just the room cell of the non-urgent issue still awaiting review.
// Run directly with node tests/daily-room-identity.cjs. No files are read from user storage.
const assert = require('node:assert/strict');
const test = require('node:test');
const docs = require('../src/project.js');
const daily = require('../src/daily.js');
const ledger = require('../src/daily-ledger.js');
const {roomKey} = require('../src/letter.js');
const archive = require('../src/register.js');

const project = '合成区';
const register = room => [
  [...ledger.headings,'楼栋','单元','项目'].join('\t'),
  'U1\t101室\t已售\t是\t甲\t强电\t已销项\t1栋\t2单元\t'+project,
  'U2\t'+room+'\t已售\t否\t甲\t弱电\t已返单待复查\t1栋\t2单元\t'+project,
  'U3\t1栋3单元101室\t未售\t是\t乙\t门窗\t已销项\t1栋\t3单元\t'+project
].join('\n');
const parse = room => ledger.parse(register(room),project);
function report(scan) {
  const source = docs.blank(daily.kind);
  Object.assign(source.daily,{project,month:'12',day:'31',passed:'1',added:'0',urgentToday:'1',plan:'2'});
  const saved = JSON.stringify(source);
  const result = docs.normalize(ledger.propose(source,scan).next).daily;
  assert.equal(JSON.stringify(source),saved,'review must not mutate the old draft');
  return result;
}

function checkHouseholds(q) {
  assert.deepEqual([q.homes,q.full,q.partial],['2','1','1'],'a pending issue must stay attached to its household');
  assert.deepEqual([q.urgentTotal,q.urgentClosed,q.urgentRate],['2','2','100%']);
  assert.deepEqual([q.urgentHomes,q.urgentFull,q.urgentPartial,q.urgentHomeRate],['2','1','1','50%']);
  assert.deepEqual([q.total,q.closed,q.open,q.rate],['3','2','1','66.67%']);
  assert.deepEqual([q.soldRate,q.unsoldRate],['50%','100%']);
}

test('a non-urgent pending issue keeps the urgent household open across year end',()=>{
  const q=report(parse('2单元101室'));
  checkHouseholds(q);
  assert.equal(q.waiting,'1');
  assert.deepEqual(q.workRates.map(r=>[r.company,r.trade,r.total,r.closed]),[
    ['甲','强电','1','1'],['甲','弱电','1','0'],['乙','门窗','1','1']
  ]);
  assert.equal(daily.workStats(q.workRates).sums[0].rate,'50%');
  const saved=JSON.stringify(q);
  const next=daily.nextDay(q,'2026-12-31');
  assert.equal(JSON.stringify(q),saved);
  checkHouseholds(next);
  assert.deepEqual([next.month,next.day,next.previous.date],['1','1','2026-12-31']);
  assert.deepEqual(next.workRates,q.workRates);
  for(const k of ['added','passed','urgentToday','waiting','plan'])assert.equal(next[k],'',k);
  const missing=daily.calculate({...next,soldClosed:''});
  assert.deepEqual([missing.soldRate,missing.closed,missing.rate],['','','']);
  assert.equal(missing.unsoldRate,'100%');
  assert.equal(daily.calculate({...missing,soldClosed:'0'}).soldRate,'0%');
});

test('a repeated unit shorthand must not silently create a fully closed household',()=>{
  let scan;
  try {
    scan=parse('2-101');
  } catch(e) {
    // A targeted ambiguity error is also safe. Do not force unlike room names to merge.
    assert.match(e.message,/第\s*3\s*行.*(房号|单元|楼栋)/);
    return;
  }
  checkHouseholds(report(scan));
});

test('a full room number that contradicts the explicit unit must be rejected before counting',()=>{
  // Row 3 has unit 2 in its column but unit 3 in the full room identifier.
  // Unit 3 is already represented by a different household in the next row.
  assert.throws(()=>parse('1-3-101'),/第\s*3\s*行.*(房号|单元|楼栋)/);
});

test('archive and daily reports distinguish signed floors, including in the paste worker',()=>{
  const negative='8栋2单元-2层108室', positive='8栋2单元2层108室';
  const entry=room=>({kind:'合成',project,room});
  const workerKey=require('node:vm').runInNewContext('('+roomKey.toString()+')');
  const pair=(first,second)=>[
    [...ledger.headings,'楼栋','单元','项目'].join('\t'),
    'A\t'+first+'\t已售\t是\t甲\t强电\t已销项\t8栋\t2单元\t'+project,
    'B\t'+second+'\t已售\t是\t乙\t门窗\t已返单待复查\t8栋\t2单元\t'+project
  ].join('\n');
  const counts=(a,b)=>{
    const q=report(ledger.parse(pair(a,b),project));
    return [q.homes,q.urgentHomes,q.urgentFull,q.urgentHomeRate];
  };
  const separate=['2','2','1','50%'];
  assert.deepEqual(counts(negative,positive),separate);
  assert.throws(()=>archive.checkSnapshot(entry(negative),entry(positive)),/首次归档/);
  assert.equal(roomKey(positive),workerKey('8-2-2层-108'));
  for(const alias of ['８栋２单元－２楼１０８室','8幢2单元负二层108室','8-2--2层-108']){
    assert.equal(workerKey(alias),roomKey(negative));
    archive.checkSnapshot(entry(negative),entry(alias));
    assert.deepEqual(counts(negative,alias),['1','1','0','0%']);
  }
  assert.deepEqual(counts('−2层108室','2层108室'),separate);
  assert.deepEqual(counts('8栋-2层108室',positive),separate);
  assert.deepEqual(counts('负二层0108室',negative),separate);
  assert.throws(()=>ledger.parse(pair('待确认',positive),project),/第\s*2\s*行.*房号/);
});
