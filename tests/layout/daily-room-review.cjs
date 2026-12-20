'use strict';
require('../hosted-only.cjs');
// One offline, synthetic UI journey. Use the desktop HTML, not the daily-only build.
// HEADLESS_SHELL is optional. Run: node tests/layout/daily-room-review.cjs LetterAssistant.html
const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

const kind = '户内整改日报';
const raw = room => [
  '问题编号\t房号\t销售状态\t是否加急\t施工单位\t工种\t销项状态\t楼栋\t单元\t项目',
  'U1\t101室\t已售\t是\t甲\t强电\t已销项\t1栋\t2单元\t合成区',
  'U2\t'+room+'\t已售\t否\t甲\t弱电\t已返单待复查\t1栋\t2单元\t合成区',
  'U3\t1栋3单元101室\t未售\t是\t乙\t门窗\t已销项\t1栋\t3单元\t合成区'
].join('\n');
const fill = (p,k,v) => p.fill('#dailyFields [data-daily="'+k+'"]',v);
const rates = p => Promise.all(['Rate','SoldRate','UnsoldRate','UrgentRate','UrgentHomeRate'].map(k=>p.textContent('#daily'+k)));
const expected = ['66.67%','50%','100%','100%','50%'];
const diagnostic = /第\s*3\s*行.*(房号|楼栋|单元)/;

async function review(p, room) {
  await p.click('#dailyReadLedger');
  await p.fill('#ledgerRaw',raw(room));
  await p.click('#ledgerCheck');
  await p.waitForFunction(()=>!document.getElementById('ledgerReview').hidden || !document.getElementById('ledgerCheck').disabled);
  assert(await p.isDisabled('#ledgerUse'),'review must require confirmation');
  if (await p.isHidden('#ledgerReview')) return {blocked:await p.innerText('#ledgerStatus')};
  const table = id => p.locator(id+' tr').evaluateAll(rows=>rows.slice(1).map(r=>Array.from(r.cells,c=>c.textContent)));
  return {scope:await p.innerText('#ledgerScope'), summary:await table('#ledgerSummary'),
    rooms:await table('#ledgerRooms'), work:await table('#ledgerRates'), notes:await p.textContent('#ledgerNotes')};
}

async function snapshot(p, date) {
  await p.waitForFunction(date=>{
    const text=document.getElementById('sheets').textContent.replace(/\s+/g,'');
    return !pending && text.includes(date+'户内整改进度汇报') && text.includes('加急销户率');
  },date);
  const state=await p.evaluate(()=>{
    const q=projectUI.get().daily;
    const keys=['project','month','day','homes','full','partial','total','closed','open','urgentHomes','urgentFull',
      'urgentPartial','waiting','added','passed','urgentToday','plan','workRates'];
    const text=document.getElementById('sheets').textContent.replace(/\s+/g,'');
    return {...Object.fromEntries(keys.map(k=>[k,q[k]])), previous:q.previous?.date,
      previewDate:text.match(/(\d+月\d+日)户内整改进度汇报/)?.[1],
      previewHomeRate:text.match(/加急销户率(\d+(?:\.\d+)?%)/)?.[1], review:document.getElementById('dailyReview').innerText};
  });
  return {...state,rates:await rates(p)};
}

async function journey(p) {
  const out={};
  await p.waitForFunction(()=>typeof projectUI!=='undefined' && !pending && document.querySelector('#sheets .paper'));
  if (await p.isVisible('#railShow')) await p.click('#railShow');
  const shortcut = p.locator('#quickTypes').getByRole('button',{name:kind,exact:true});
  if (await shortcut.isVisible()) await shortcut.click();
  else {
    await p.click('#chooseType');
    await p.fill('#typeFilter',kind);
    await p.locator('#typeList').getByRole('button',{name:kind,exact:true}).click();
  }
  await p.waitForFunction(k=>projectUI.kind===k,kind);
  for (const [k,v] of Object.entries({project:'合成区',month:'12',day:'31',added:'0',passed:'1',urgentToday:'1',plan:'2'})) await fill(p,k,v);
  const daily = () => p.evaluate(()=>projectUI.get().daily);
  const before = await daily();
  out.control = await review(p,'2单元101室');
  await p.click('#ledgerCancel');
  assert.deepEqual(await daily(),before);
  out.conflict = await review(p,'1-3-101');
  await p.click('#ledgerCancel');
  assert.deepEqual(await daily(),before);
  out.short = await review(p,'2-101');
  if ('blocked' in out.short) {
    await p.click('#ledgerCancel');
    assert.deepEqual(await daily(),before);
    await review(p,'2单元101室');
  }
  await p.check('#ledgerReady');
  await p.click('#ledgerUse');
  await p.waitForSelector('#ledgerDialog',{state:'detached'});
  out.today = await snapshot(p,'12月31日');
  if (!await p.isVisible('#dailyRollYear')) await p.click('#dailyCarryCaption');
  await p.fill('#dailyRollYear','2026');
  await p.click('#dailyContinue');
  await p.waitForFunction(()=>projectUI.get().daily?.previous?.date==='2026-12-31');
  out.tomorrow = await snapshot(p,'1月1日');
  await fill(p,'soldClosed','');
  out.blank = await rates(p);
  await fill(p,'soldClosed','0');
  out.zero = await rates(p);
  return out;
}

function verify({control,conflict,short,today,tomorrow,blank,zero}) {
  assert.deepEqual(control.summary.map(row=>row.at(-1)),expected);
  assert.deepEqual(control.rooms.map(r=>r.slice(-2)),[['1','未销户'],['0','已销户']]);
  assert.deepEqual(control.work.map(r=>[r[1],r[2],r.at(-1)]),[
    ['甲','强电','100%'],['甲','弱电','0%'],['乙','门窗','100%'],['甲','—','50%']
  ]);
  assert.deepEqual([today.previewDate,tomorrow.previewDate],['12月31日','1月1日']);
  assert.deepEqual([today.waiting,today.added,today.passed,today.urgentToday,today.plan],['1','0','1','1','2']);
  assert.deepEqual([tomorrow.month,tomorrow.day,tomorrow.previous],['1','1','2026-12-31']);
  for (const k of ['waiting','added','passed','urgentToday','plan']) assert.equal(tomorrow[k],'',k);
  assert.deepEqual(tomorrow.workRates,today.workRates);
  for (const k of ['project','total','closed','open','homes','full','partial','urgentHomes','urgentFull','urgentPartial']) {
    assert.equal(tomorrow[k],today[k],k);
  }
  assert.deepEqual(blank.slice(0,3),['待计算','待计算','100%']);
  assert.deepEqual(zero.slice(0,3),['33.33%','0%','100%']);
  const problems=[];
  if (!diagnostic.test(conflict.blocked)) problems.push('conflicting unit was not flagged at row 3');
  if ('blocked' in short) {
    if (!diagnostic.test(short.blocked)) problems.push('ambiguous room must identify row 3');
  } else if (short.summary.at(-1).at(-1)!=='50%' || short.rooms[0]?.at(-1)!=='未销户') {
    problems.push('wrong household status or rate in register review');
  }
  for (const [day,q] of Object.entries({today,tomorrow})) {
    if (q.homes!=='2'||q.full!=='1'||q.urgentFull!=='1') problems.push(day+': pending household counted as closed');
    if (q.previewHomeRate!=='50%') problems.push(day+': wrong household rate in A4 preview');
    if (q.rates.some((r,i)=>r!==expected[i])) problems.push(day+': incorrect rate in editor');
  }
  assert.deepEqual(problems,[],'all household counts and rates should agree');
}

(async()=>{
  assert(process.argv[2],'Supply the local desktop HTML path');
  const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.HEADLESS_SHELL||undefined});
  try {
    const p=await browser.newPage({offline:true,serviceWorkers:'block',viewport:{width:1440,height:960}});
    const errors=[];
    p.setDefaultTimeout(6500);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(/^https?:/.test(r.url())) errors.push('Unexpected remote request')});
    p.on('dialog',d=>d.accept());
    await p.goto(pathToFileURL(resolve(process.argv[2])).href);
    const result=await journey(p);
    console.log(JSON.stringify({...result,errors},null,2));
    assert.deepEqual(errors,[]);
    verify(result);
  } finally {
    await browser.close();
  }
})().catch(e=>{console.error(e); process.exitCode=1});
