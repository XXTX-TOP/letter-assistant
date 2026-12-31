'use strict';
if(process.platform!=='linux')throw Error('Use GitHub-hosted Linux');
require('../hosted-only.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {inflateRawSync}=require('node:zlib');
const dailyReport=require('../../src/daily.js'),catalog=require('../../src/catalog.js');
const reports=['户内整改日报','承接查验及整改进度汇报','工程维改工作报告','工程整改进度汇报（集团版）'];
const numbers=new Map([['印发通知','示办〔2026〕17号'],['整改通知书','【虚构示范中心】整字〔2026〕第0008号'],
 ['项目请示','虚构分公司虚构示范园[2026]013号']]);
const titles=[...reports,...numbers.keys()];
const env=vm.createContext({Blob,Uint8Array,TextEncoder,dailyReport,documentCRC:require('../../src/docx.js').crc,
 documentCatalog:{items:new Map(titles.map(k=>[k,catalog.items.get(k)]))},
 projectDocs:require('../../src/project.js'),letterTools:require('../../src/letter.js'),
 rectification:require('../../src/rectification.js'),maintenance:require('../../src/maintenance.js')});
for(const name of ['reports','dispatch','samples-special','catalog','sheet-writer']){
 vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../../src/batch',name+'.js'),'utf8'),env,{filename:name+'.js'});
}
const C=env.letterBatchCatalog,sample=env.letterBatchSamplesSpecial;

// Only read the two controlled, in-memory worksheets emitted by the project writer.
function rows(bytes,n){
 for(let p=0;bytes.readUInt32LE(p)===0x04034b50;){
  const name=p+30,end=name+bytes.readUInt16LE(p+26),start=end+bytes.readUInt16LE(p+28);
  const next=start+bytes.readUInt32LE(p+18);
  if(bytes.toString('utf8',name,end)==='xl/worksheets/sheet'+n+'.xml'){
   const raw=bytes.subarray(start,next),data=bytes.readUInt16LE(p+8)===8?inflateRawSync(raw):raw;
   const xml=data.toString('utf8').match(/<sheetData>([\s\S]*?)<\/sheetData>/)[1];
   assert.doesNotMatch(xml,/<f\b/);
   return Array.from(xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g),r=>
    Array.from(r[1].matchAll(/<c\b[^>]*t="inlineStr"[^>]*><is><t[^>]*>(.*?)<\/t><\/is><\/c>/gs),c=>c[1].replaceAll('&#10;','\n')));
  }
  p=next;
 }
 assert.fail('Missing sheet '+n);
}
async function check(t){
 const no=numbers.get(t.title)||'',before=JSON.stringify(t),v=sample(t);
 assert.equal(JSON.stringify(t),before);
 assert.equal(t.mode,no?'Dispatch':'Reports');
 assert.equal(t.numbered,!!no);
 assert.equal(v.recordId,'EXAMPLE-001');
 assert.deepEqual(Object.keys(v),Array.from(t.fields,f=>f.key));
 for(const f of t.fields){
  const s=v[f.key];
  assert.equal(typeof s,'string',f.key);
  if(f.required)assert.ok(s.trim(),f.label);
  if(s&&f.choices.length)assert.ok(f.choices.includes(s),f.label);
  if(s&&f.format==='number')assert.match(s,/^\d+$/);
  if(f.format==='date')assert.equal(s,no?'2026-12-29':'2024-02-29');
 }
 assert.throws(()=>C.prepare(t,v,no),/示例行/);
 const fields=Array.from(t.fields,f=>({...f,example:v[f.key]}));
 const bytes=Buffer.from(await (await env.letterBatchWorkbook.create({...t,fields})).arrayBuffer());
 const labels=fields.map(f=>f.label);
 assert.deepEqual(rows(bytes,1),[labels]);
 assert.deepEqual(rows(bytes,3),[labels,Object.values(v)]);
 v.recordId='TEST-SPECIAL-'+String(titles.indexOf(t.title)+1).padStart(3,'0');
 assert.equal(sample(t).recordId,'EXAMPLE-001');
 const {d,m}=C.prepare(t,v,v.docNo||'');
 assert.equal(d.kind,t.title);
 assert.equal(m.no||'',no);
 assert.ok(!JSON.stringify(m).includes(v.recordId));
 if(no){
  assert.ok(t.manualOnly);
  assert.equal(v.docNo,no);
  assert.equal(d.date,v.date);
  assert.equal(d.contact,'');
  if(d.rect){
   assert.equal(d.rect.room,'01-0203');
   assert.equal(d.rect.phone,'');
   assert.equal(d.rect.seal,false);
  }
  if(d.request)assert.equal(d.request.project,v.project);
 }else if(d.daily){
  assert.equal(d.daily.month+'-'+d.daily.day,'2-28');
  assert.equal(d.daily.open,'4');
  assert.equal(d.daily.urgentHomeRate,'50%');
  assert.equal(d.daily.firms[0].dueHour,'15');
  assert.equal(d.daily.workRates[1].closed,'4');
 }else if(d.job){
  assert.equal(d.date,v.date);
  assert.equal(d.job.areas.length,2);
  assert.equal(d.job.areas[1].range,'示范西区');
  assert.equal(d.job.areas[1].closed,'3');
 }else{
  const q=d.handover;
  assert.equal(dailyReport.handover.isoDate(q),v.date);
  if(t.title===reports[3]){
   assert.equal(q.systems.length,13);
   assert.equal(q.systems[0].metrics,'模拟预算：基准金额1200.00元，累计金额400.00元');
   assert.equal(q.systems[0].progress,'模拟预算金额进度：33.33%');
   assert.equal(q.points[1].location,'示范西梯');
   assert.equal(q.points[1].result,'待安排测试');
  }else{
   assert.equal(q.systems.length,2);
   assert.equal(q.systems[1].detail,'门禁点位待查');
  }
 }
}
(async()=>{
 const templates=C.list();
 assert.deepEqual(Array.from(templates,t=>t.title),titles);
 const [t]=templates;
 for(const change of [{custom:true},{blocked:'停用'},{mode:'Dispatch'},{id:'catalog/其他',title:'其他'}])
  assert.equal(sample({...t,...change}),null);
 for(const template of templates)await check(template);
 console.log('PASS 4 Reports + 3 Dispatch: separate XLSX sheets, text cells, reserved IDs and prepared models');
})().catch(error=>{console.error(error);process.exitCode=1});
