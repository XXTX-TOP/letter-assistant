'use strict';
// Two real editing contexts in the same local store. Nothing is sent over the network.
require('../hosted-only.cjs');
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url'),path=require('node:path');
assert.equal(process.platform,'linux');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
const start=pathToFileURL(path.resolve('dist/LetterAssistant.html')).href;
async function setup(context,errors){
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('outbound')});
 await page.goto(start);
 await page.locator('[data-lc-action=batch]').first().click();
 await page.locator('#bxKind').waitFor();
 await page.evaluate(()=>{
  globalThis.propose=async(title,input,opts={})=>{
   const t=letterBatchCatalog.list().find(t=>t.title===title),flow=letterBatchFlow;
   const headers=t.fields.map(f=>f.label);
   const rows=input.map((patch,i)=>({line:i+2,issues:[],
    cells:t.fields.map(f=>Object.hasOwn(patch,f.key)?patch[f.key]:f.example)}));
   return flow.plan(t,{headers,rows},flow.autoMap(t,headers),opts);
  };
 });
 return page;
}
async function lastNumber(page){
 const result=await page.evaluate(async()=>{
  const opts={series:{prefix:'QA-2026-12-',start:999,width:3}};
  const input=[
   {recordId:'late',docNo:''},{recordId:'early',docNo:'',date:'2027-01-01'},
   {recordId:'example-new',docNo:''},{recordId:'EXAMPLE-003',docNo:''}
  ];
  const p=await propose('工作联系函',input,opts);
  const {completed,failures}=await letterBatchFlow.run(p);
  const again=await propose('工作联系函',input.slice().reverse(),opts);
  return {actions:p.items.map(m=>m.action),numbers:p.items.map(m=>m.docNo),
   message:p.items[1].issues.join(' '),completed,failures,
   retained:again.items.find(m=>m.id==='late').action};
 });
 assert.deepEqual(result.actions,['create','blocked','skip','skip']);
 assert.deepEqual(result.numbers,['QA-2026-12-999','','','']);
 assert.match(result.message,/年月不一致/);
 assert.deepEqual([result.completed,result.failures,result.retained],[1,0,'keep']);
}
async function contracts(left,right){
 const duplicate=await left.evaluate(async()=>{
  const p=await propose('项目合同',[{recordId:'A-001'},{recordId:'B-001',contractNo:'０００８'}]);
  return p.items.map(x=>[x.action,x.issues.join(' ')]);
 });
 assert.equal(duplicate.length,2);
 for(const [action,msg] of duplicate){assert.equal(action,'blocked');assert.match(msg,/合同编号重复/)}
 const windows=[left,right];
 const initiatives=await Promise.all(windows.map((page,i)=>page.evaluate(async i=>{
  const plan=globalThis.batchPlan=await propose('项目合同',[{recordId:i?'B-001':'A-001'}]);
  return plan.items[0].action;
 },i)));
 assert.deepEqual(initiatives,['create','create']);
 const result=await Promise.all(windows.map(page=>page.evaluate(async()=>{
  const summary=await letterBatchFlow.run(batchPlan);
  const [row]=letterBatchFlow.report(batchPlan).rows;
  return {...summary,...row};
 })));
 assert.equal(result.filter(r=>r.completed===1).length,1,JSON.stringify(result));
 const win=result.find(r=>r.completed),loss=result.find(r=>r.failures);
 assert.equal(win.contractNo,'0008');assert.equal(win.docNo,'');assert.match(loss.errors.join(' '),/合同编号/);
 const decisions=await right.evaluate(async ({win,loss})=>{
  const one=async fields=>(await propose('项目合同',[fields])).items[0];
  const taken=await one({recordId:loss,contractNo:'０００８'});
  const retained=await one({recordId:win,contractNo:''});
  const altered=await one({recordId:win,contractNo:'0009'});
  const changed=await propose('项目合同',[{recordId:win,contractNo:'',payment:'按虚构示例修订第二条。'}]);
  const [item]=changed.items;
  const r=await letterBatchFlow.run(changed);
  const prior=await letterBatchLedger.revision(item.head,1);
  const latest=await letterBatchLedger.files(item.head);
  await letterBatchLedger.guard(item.head,'archived');
  const guard=await one({recordId:win});
  return [taken.action,retained.action,altered.action,item.action,r.completed,prior.contractNo,latest.contractNo,
   latest.version,prior.sha!==latest.sha,guard.action];
 },{win:win.recordId,loss:loss.recordId});
 assert.deepEqual(decisions,['blocked','keep','blocked','update',1,'0008','0008',2,true,'blocked']);
 await right.selectOption('#bxKind','catalog/项目合同');
 await right.click('#bxHistory');
 await right.locator('#bxScroll tbody button').first().waitFor();
 assert.equal(await right.locator('#bxScroll tbody tr').count(),1);
 assert.match(await right.locator('#bxScroll').innerText(),/0008/);
 assert.equal(await right.locator('#bxAuto').isVisible(),false);
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const errors=[],context=await browser.newContext({offline:true});
  const a=await setup(context,errors),b=await setup(context,errors);
  await lastNumber(a);
  await contracts(a,b);
  assert.deepEqual(errors,[]);
  console.log('PASS: rejected year leaves final serial available, two-window contract claim, exact history, update and archive');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
