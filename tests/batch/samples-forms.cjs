'use strict';
// Local default: one synthetic refund application. All twelve only on hosted Linux.
const assert=require('node:assert/strict');
const hosted=process.argv.includes('--hosted');
if(hosted){
 assert.equal(process.platform,'linux','Full form coverage requires hosted Linux.');
 require('../hosted-only.cjs');
}
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const workForms=require('../../src/forms.js'),projectDocs=require('../../src/project.js');
const refund='质保金退款申请表';
const documentCatalog=hosted?projectDocs.catalog:{items:new Map([[refund,projectDocs.catalog.items.get(refund)]])};
const env=vm.createContext({Blob,Uint8Array,TextEncoder,crypto:require('node:crypto').webcrypto,
 documentCRC:require('../../src/docx.js').crc,letterTools:require('../../src/letter.js'),
 dailyReport:require('../../src/daily.js'),maintenance:require('../../src/maintenance.js'),
 rectification:require('../../src/rectification.js'),projectDocs,documentCatalog,workForms});
for(const file of ['samples-forms','resident','dispatch','reports','catalog','records','sheet-writer'])
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../../src/batch',file+'.js'),'utf8'),env,{filename:file+'.js'});
const C=env.letterBatchCatalog,sample=env.letterBatchSamplesForms;
const list=t=>Array.from(t.fields,f=>f.key);
// Read the two generated inline-string sheets directly from this writer's store-only archive.
function sheet(bytes,n){
 for(let i=0;bytes.readUInt32LE(i)===0x04034b50;){
  assert.equal(bytes.readUInt16LE(i+8),0);
  const name=i+30,end=name+bytes.readUInt16LE(i+26),start=end+bytes.readUInt16LE(i+28);
  i=start+bytes.readUInt32LE(i+18);
  if(bytes.toString('utf8',name,end)!=='xl/worksheets/sheet'+n+'.xml')continue;
  const xml=bytes.toString('utf8',start,i);
  return Array.from(xml.matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g),r=>
   Array.from(r[1].matchAll(/<c [^>]*t="inlineStr"><is><t [^>]*>(.*?)<\/t>/g),c=>
    c[1].replaceAll('&#10;','\n').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&')));
 }
 assert.fail('Missing sheet '+n);
}
async function verify(t){
 const def=workForms.records.get(t.title),before=JSON.stringify(t),s=sample(t);
 assert.ok(s,t.title);
 assert.equal(JSON.stringify(t),before);
 assert.deepEqual(Object.keys(s),list(t));
 assert.equal(s.recordId,'EXAMPLE-001');
 assert.equal(t.numbered,false);
 assert.equal(s.docNo,undefined);
 assert.ok(Object.values(s).some(x=>x.includes('虚构')));
 const labels=Array.from(t.fields,f=>f.label);
 assert.equal(new Set(labels).size,labels.length);
 for(const f of t.fields){
  const v=s[f.key];
  assert.equal(typeof v,'string',f.key);
  if(f.required)assert.ok(v.trim(),f.label);
  if(!v)continue;
  if(f.choices.length)assert.ok(f.choices.includes(v));
  if(f.format==='date')assert.ok(env.letterTools.dateOK(v));
  if(f.format==='decimal'||f.key==='sheet_amount')assert.match(v,/^\d{1,12}\.\d{2}$/);
  if(f.key.startsWith('column_')){
   const key=f.key.slice(7);
   assert.equal(f.label,'明细·'+def.columns[key]);
   for(const part of v.split('\n'))assert.ok(part.length<=workForms.limit(def,key,true));
  }else if(f.key!=='recordId'){
   const key=f.key.slice(6);
   assert.equal(f.label,def.labels[key]);
   assert.ok(v.length<=workForms.limit(def,key));
  }
 }
 const fields=t.fields.map(f=>({...f,example:s[f.key]}));
 const bytes=Buffer.from(await (await env.letterBatchWorkbook.create({...t,fields})).arrayBuffer());
 assert.deepEqual(sheet(bytes,1),[labels]);
 assert.deepEqual(sheet(bytes,3),[labels,Object.values(s)]);
 const values={...s,recordId:'QA-FORM-001'};
 const {items:[skip,create]}=await env.letterBatchRecords.plan({template:t,rows:[{line:2,values:s},{line:3,values}]});
 assert.equal(skip.action,'skip');assert.equal(skip.reason,'example');
 assert.equal(create.action,'create');assert.equal(create.docNo,'');
 for(const key of list(t))assert.equal(create.values[key],values[key],key);
 const {d,m}=C.prepare(t,values,values.docNo||''),q=d.sheet;
 assert.equal(d.kind,t.title);assert.ok(m.items.length);
 assert.ok(!JSON.stringify(m).includes(values.recordId));
 assert.deepEqual(workForms.issues(def,q).problems,[]);
 for(const [key,label] of Object.entries(def.labels)){
  assert.equal(q[key],s['sheet_'+key]||'',label);
  // The work request names the object to be inspected, not an approval.
  if(t.title==='工作报事单'&&key==='verify'){
   assert.equal(label,'需确认符合使用要求的对象');
   assert.equal(q.verify,'标识指向');
   assert.ok(m.items.some(p=>p.text?.includes('确认标识指向符合使用要求')));
  }else if(/签|盖章|审批|确认|验收意见|电话|联系方式|安全管理情况评价|安全员意见|安全总监意见/.test(label)||/Sign$/.test(key))
   assert.equal(q[key],'',label);
 }
 if(def.columns){
  assert.equal(q.entries.length,2);
  for(const [k,label] of Object.entries(def.columns)){
   const expected=(s['column_'+k]||'').split('\n');
   if(expected[0])assert.equal(expected.length,q.entries.length);
   q.entries.forEach((row,i)=>assert.equal(row[k],/签字/.test(label)?'':expected[i]||'',label));
  }
 }
 if(def.id===50){
  assert.equal(q.applicationDate,'2032-02-29');assert.equal(q.acceptanceDate,'2031-02-28');
  assert.equal(q.due,'1200.50');assert.equal(q.paid,'1180.20');
  assert.equal(workForms.refund(q.due).n-workForms.refund(q.paid).n,2030n);
  assert.ok(q.withheld.includes('20.30'));
 }
 if(def.id===21){assert.equal(q.week,'02');assert.equal(q.evaluation,'')}
 if(def.id===22)assert.equal(q.month,'01');
 if(def.id===23){
  assert.equal(q.month,'02');
  assert.deepEqual(workForms.visits(q).rows.map(r=>[r.day,r.i]),[['01',0],['15',0],['29',0],['02',1],['16',1]]);
 }
 if(def.id===12){assert.equal(q.time,'08:05');assert.equal(q.conclusion,'')}
 if(def.id===46){assert.equal(q.opinion,'');assert.equal(q.quality,'')}
 if(def.id===57||def.id===58){
  assert.equal(q.entries[0].model,'示例型 001');
  for(const row of q.entries)assert.equal(row.match,'待核');
  for(const k of ['contractor','center','engineer','quality'])assert.equal(q[k],'');
 }
 if(def.id===59)assert.equal(q.approver,'');
}
(async()=>{
 const forms=C.list().filter(t=>t.mode==='form');
 assert.equal(forms.length,hosted?12:1);
 assert.equal(sample({...forms[0],mode:'other'}),null);
 assert.equal(sample({...forms[0],title:'其他',id:'catalog/其他'}),null);
 for(const t of forms)await verify(t);
 console.log('PASS '+forms.length+' form(s): text cells, example isolation, synthetic ID, form model and blank signatures');
})().catch(e=>{console.error(e);process.exitCode=1});
