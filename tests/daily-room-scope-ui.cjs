'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),{pathToFileURL}=require('node:url'),{readFile}=require('node:fs/promises');
const project='合成区甲',room='2栋2单元一层101室';
const rows=[
 ['问题编号','房号','销售状态','是否加急','施工单位','工种','销项状态','楼栋','单元','楼层','项目'],
 ['LA26C-1','101室','已售','是','甲','门窗','正式销项','2栋','1单元','−1层',project],
 ['LA26C-2','２栋１单元－１楼１０１室','已售','是','甲','门窗','正式销项','2栋','1单元','负一层',project],
 ['LA26C-3','1-101','已售','否','甲','门窗','已返单待复查','2栋','1单元','-1',project],
 ['LA26C-4','101','已售','是','甲','门窗','正式销项','2栋','1单元','1层',project],
 ['LA26C-5','2单元101室','已售','是','甲','门窗','已返单待复查','2栋','2单元','1',project]
];
const table=data=>data.map(r=>r.join('\t')).join('\n');
const expected={project,month:'12',day:'26',added:'2',total:'5',closed:'3',open:'2',rate:'60%',waiting:'2',
 homes:'3',full:'1',partial:'2',urgentTotal:'4',urgentClosed:'3',urgentOpen:'1',urgentRate:'75%',
 urgentHomes:'3',urgentFull:'1',urgentPartial:'2',urgentHomeRate:'33.33%'};
function check(q){
 for(const [key,value] of Object.entries(expected))assert.equal(q[key],value,key);
 assert.deepEqual(q.urgentUnits,[{room,count:'1',pending:'现场复核'}]);
 assert.deepEqual(q.workRates.map(r=>[r.company,r.trade,r.total,r.closed]),[['甲','门窗','5','3']]);
 assert.doesNotMatch(JSON.stringify(q),/LA26C-/);
}
const daily=p=>p.evaluate(()=>projectDocs.normalize(projectUI.get()).daily);
async function verify(p){
 await p.waitForFunction(()=>$('sheets').textContent.includes('加急销户率33.33%'));
 const q=await daily(p);
 check(q);
 assert.deepEqual(await p.evaluate(()=>['Rate','UrgentRate','UrgentHomeRate'].map(k=>$('daily'+k).textContent)),['60%','75%','33.33%']);
 const preview=await p.textContent('#sheets'),plain=await p.evaluate(()=>dailyReport.plain(projectUI.get().daily));
 for(const s of ['整体销项率60%','加急销项率75%','加急销户率33.33%','现场复核'])assert(preview.includes(s)&&plain.includes(s),s);
 assert.equal(await p.inputValue('#dailyUnitsList [data-daily="room"]'),room);
 return q;
}
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.argv[3]||'msedge'});
 try{
  const errors=[];
  async function open(){
   const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1280,height:900}});
   p.on('pageerror',e=>errors.push(e.message));
   p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
   await p.goto(pathToFileURL(process.argv[2]).href);
   await p.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame)});
   assert.equal(await p.evaluate(()=>projectUI.kind),'户内整改日报');
   return p;
  }
  const p=await open(),fill=(k,v)=>p.fill('#dailyFields [data-daily="'+k+'"]',v);
  await fill('project','');await p.click('#dailyReadLedger');
  assert.equal(await p.locator('#ledgerDialog').count(),0);
  assert.match(await p.textContent('#flash'),/请先填写项目名称/);
  for(const k of ['project','month','day','added'])await fill(k,expected[k]);
  await p.click('#dailyUnitsAdd');
  for(const [k,v] of Object.entries({room,count:'1',pending:'现场复核'}))await p.fill('#dailyUnitsList [data-daily="'+k+'"]',v);
  const before=await daily(p);
  const review=async data=>{await p.fill('#ledgerRaw',table(data));await p.click('#ledgerCheck');assert(await p.isDisabled('#ledgerUse'))};
  await p.click('#dailyReadLedger');
  await review(rows.map((r,i)=>i===1?[...r.slice(0,-1),'']:r));
  assert.match(await p.innerText('#ledgerStatus'),/项目/);
  assert(await p.isHidden('#ledgerReview'));
  await review(rows.map(r=>r.slice(0,-1)));
  assert.match(await p.innerText('#ledgerNotes'),/没有项目列/);
  await p.click('#ledgerCancel');assert.deepEqual(await daily(p),before);
  await p.click('#dailyReadLedger');await review(rows);
  const cells=id=>p.locator(id+' tr').evaluateAll(rs=>rs.slice(1).map(r=>Array.from(r.cells,c=>c.textContent)));
  assert.deepEqual((await cells('#ledgerSummary')).slice(-2),[['加急','4','3','1','75%'],['加急户','3','1','2','33.33%']]);
  await p.click('#ledgerHomes summary');
  // Both urgent basement issues are closed. One ordinary issue still blocks the household.
  assert.deepEqual((await cells('#ledgerRooms')).map(r=>r.slice(1)),[
   ['2','2','100%','1','未销户'],['1','1','100%','0','已销户'],['1','0','0%','1','未销户']]);
  assert.deepEqual(await daily(p),before);
  await p.check('#ledgerReady');await p.click('#ledgerUse');await p.waitForFunction(()=>!$('ledgerDialog'));
  const written=await verify(p);
  const [file]=await Promise.all([p.waitForEvent('download'),p.click('#save')]);
  const buffer=await readFile(await file.path());
  assert.doesNotMatch(buffer.toString(),/LA26C-/);
  assert.deepEqual(JSON.parse(buffer.toString()).daily,written);
  await p.reload();assert.deepEqual(await verify(p),written);
  // A separate browser context must restore from the file alone.
  const fresh=await open();
  assert.notEqual((await daily(fresh)).project,project);
  await fresh.setInputFiles('#load',{name:file.suggestedFilename(),mimeType:'application/json',buffer});
  assert.deepEqual(await verify(fresh),written);
  await fresh.fill('#dailyFields [data-daily="urgentFull"]','0');
  await fresh.waitForFunction(()=>$('sheets').textContent.includes('加急销户率0%'));
  assert.equal(await fresh.textContent('#dailyUrgentRate'),'75%');
  assert.deepEqual(await daily(p),written);
  assert.deepEqual(errors,[]);
  console.log('Daily room scope, review, local reload and isolated draft reopen OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
