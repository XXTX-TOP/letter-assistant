'use strict';
// Small explicit cloud fixture; ordinary CI uses the hosted-only guard.
const cloud=process.argv[3]==='cloud-chromium';
if(!cloud)require('./hosted-only.cjs');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch(cloud?{executablePath:process.env.LETTER_CLOUD_CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']}:{channel:process.argv[3]||'chrome',headless:true});
 try{
  const context=await browser.newContext({offline:true,acceptDownloads:false,viewport:{width:1440,height:900}});
  const p=await context.newPage(),errors=[];let downloads=0,network=0,dialogs=0;
  p.on('pageerror',()=>errors.push('page error'));p.on('download',()=>downloads++);
  p.on('request',r=>{if(/^https?:/.test(r.url()))network++});p.on('dialog',async d=>{dialogs++;await d.dismiss()});
  await p.goto(pathToFileURL(path.resolve(process.argv[2])).href+'#editor');await p.waitForSelector('.paper');
  await p.evaluate(async()=>{await songReady;await document.fonts.ready});
  const result=await p.evaluate(async()=>{
   const execute=route=>localFunctionDispatch.execute(route);
   // The actual existing check button, not a replacement implementation.
   const check=$('review'),original=check.onclick;let called=0;
   check.onclick=async function(){called++;return await original.call(this)};
   $('subject').value='示例公文';$('body').value='合成测试内容。';
   const draftBefore=JSON.stringify(getDraft());
   const denied=[];
   for(const route of [{action:'send'},{action:'check_current',script:'alert(1)'},{action:'archive_stat',metric:'title'},
     {action:'recommend_template',kind:'未知'},{action:'recommend_template',kind:'函',apply:'true'},{action:'delete'},
     {action:'archive_stat',metric:'past',q:'*'},{action:'unsupported'},{action:'approve'},{action:'export'},
     {action:'check_current',kind:'请示'},{action:'archive_stat',metric:'waiting',write:true}])denied.push((await execute(route)).message);
   const checkResult=await execute({action:'check_current'});
   const draftAfterCheck=JSON.stringify(getDraft());
   const templates=[];
   for(const kind of ['请示','报告','通知','函'])templates.push({kind,message:(await execute({action:'recommend_template',kind})).message,
      guide:documentCatalog.items.get(kind).guide});
   const afterTemplates=JSON.stringify(getDraft());
   // Fixtures are seeded through the real IndexedDB filing APIs.
   const a=await filing.manual({kind:'函',title:'合成标题勿返回',number:'DEMO-1',project:'示例'});
   const b=await filing.manual({kind:'函',title:'第二份合成标题',number:'DEMO-2',project:'示例'});
   await filing.append(a.id,{action:'dispatch',actor:'合成经办',recipient:'合成接收方',proof:'合成凭据',channel:'当面',when:'2020-01-01T08:00',due:'2020-01-02'},a.events);
   const oldRows=JSON.stringify(await filing.summary());
   const waiting=await execute({action:'archive_stat',metric:'waiting'});
   const past=await execute({action:'archive_stat',metric:'past'});
   const sent=await execute({action:'archive_stat',metric:'sent'});
   const unchanged=oldRows===JSON.stringify(await filing.summary());
   return {denied,called,checkResult,unchangedDraft:draftBefore===draftAfterCheck&&draftAfterCheck===afterTemplates,
    templates,waiting,past,sent,unchanged,report:$('report').textContent.length};
  });
  assert(result.denied.every(msg=>msg.includes('未执行')));
  assert.equal(result.called,1);
  assert.match(result.checkResult.message,/已调用现有排版与内容检查/);
  assert(result.report>0);
  assert(result.unchangedDraft,'routing must not change original draft');
  for(const {kind,message,guide} of result.templates){assert(message.includes(kind));assert(message.includes(guide));assert.match(message,/人工确认/)}
  for(const [key,label] of [['waiting','待跟进'],['past','逾期'],['sent','有效发出']]){
   assert.match(result[key].message,new RegExp(label+'：1 份'));
   assert.doesNotMatch(result[key].message,/合成标题|DEMO|接收方|经办/);
  }
  assert(result.unchanged,'read-only ledger query must not mutate rows');
  assert.deepEqual(errors,[]);assert.equal(downloads,0);assert.equal(network,0);assert.equal(dialogs,0);
  console.log('PASS actual offline editor check button, catalog guides, readonly archive stats and rejected operations; no model inference');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
