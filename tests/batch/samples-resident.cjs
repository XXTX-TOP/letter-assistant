// GitHub-hosted Linux only. No files written, no ledger and no dispatch.
;(()=>{
 'use strict';
 if(process.platform!=='linux')throw Error('Use GitHub-hosted Linux');
 require('../hosted-only.cjs');
 const assert=require('node:assert/strict');
 const {execFileSync}=require('node:child_process');
 const forms=require('../../src/forms.js'),R=forms.resident;
 Object.assign(globalThis,{
  documentCatalog:require('../../src/catalog.js'),workForms:forms,
  projectDocs:require('../../src/project.js'),letterTools:require('../../src/letter.js'),
  dailyReport:require('../../src/daily.js'),rectification:require('../../src/rectification.js'),
  documentCRC:require('../../src/docx.js').crc
 });
 for(const name of ['samples-resident','catalog','resident','dispatch','reports','records','sheet-writer'])
  require('../../src/batch/'+name+'.js');
 const C=letterBatchCatalog,sample=letterBatchSamplesResident;

 // Read real XLSX cells independently. Compare cell addresses as well as values:
 // empty optional columns must not shift the following cells.
 const readWorkbook=String.raw`
import io, json, sys, zipfile
import xml.etree.ElementTree as ET
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as book:
    assert book.testzip() is None
    def rows(n):
        doc=ET.fromstring(book.read("xl/worksheets/sheet%d.xml"%n))
        assert doc.find(".//{*}f") is None
        result=[]
        for i,row in enumerate(doc.findall("./{*}sheetData/{*}row"),1):
            values=[]
            for j,c in enumerate(row.findall("{*}c")):
                assert j<26 and c.get("r")==chr(65+j)+str(i)
                assert c.get("t")=="inlineStr"
                if i==2:
                    assert c.get("s")=="1"
                values.append(c.find("./{*}is/{*}t").text or "")
            result.append(values)
        return result
    names=[s.get("name") for s in ET.fromstring(book.read("xl/workbook.xml")).findall("./{*}sheets/{*}sheet")]
    assert names==["数据","填写说明","示范表"]
    print(json.dumps([rows(1),rows(3)]))
`;
 async function check(t,index){
  const original=JSON.stringify(t);
  const row=Object.freeze(sample(t)),keys=t.fields.map(f=>f.key);
  assert.equal(t.numbered,false);
  assert.equal(row.recordId,'EXAMPLE-001');
  assert.deepEqual(Object.keys(row),keys);
  assert.notStrictEqual(sample(t),row);
  assert.deepEqual(sample(t),row);
  assert.match(row.sheet_issuer,/虚构/);
  assert.match(row.sheet_salutation,/虚构/);
  assert.equal(row.sheet_phone??'','');
  assert.equal(row.sheet_issued,'2032-04-01');
  assert.equal(row.sheet_items.split('\n').length,2);
  for(const f of t.fields){
   const value=row[f.key];
   assert.equal(typeof value,'string',f.key);
   assert.equal(value,value.trim());
   if(f.required)assert.ok(value,f.label);
   if(f.choices.length&&value)assert.ok(f.choices.includes(value),f.label);
   if(f.format==='date')assert.ok(letterTools.dateOK(value),f.label);
   else assert.equal(f.format,'text','住户通知不含金额或数值列');
  }
  const fields=t.fields.map(f=>({...f,example:row[f.key]}));
  const xlsx=await letterBatchWorkbook.create({...t,fields});
  const read=JSON.parse(execFileSync('python3',['-I','-S','-c',readWorkbook],
   {input:Buffer.from(await xlsx.arrayBuffer()),encoding:'utf8'}));
  const labels=t.fields.map(f=>f.label);
  assert.deepEqual(read,[[labels],[labels,keys.map(k=>row[k])]]);
  const record=Object.fromEntries(keys.map((k,i)=>[k,read[1][1][i]]));
  const realigned={...record,recordId:'SYNTH-RESIDENT-'+String(index+1).padStart(3,'0')};
  const {items:[demo,entry]}=await letterBatchRecords.plan({template:t,rows:[
   {line:2,values:record},{line:3,values:realigned}
  ]});
  assert.equal(demo.action,'skip');assert.equal(demo.reason,'example');
  assert.equal(entry.action,'create',entry.issues.join(' '));
  assert.equal(entry.docNo,'');
  assert.deepEqual(entry.values,realigned);
  const {d}=C.prepare(t,entry.values,entry.values.docNo||''),q=d.sheet;
  assert.equal(d.kind,t.title);assert.equal(d.branding,false);assert.equal(d.embed,false);
  assert.deepEqual(d.noticeLogos,{left:'none',right:'none'});
  assert.deepEqual(R.issues(t.title,q).problems,[]);
  assert.deepEqual(R.visibleItems(t.title,q).map(id=>q[id]),row.sheet_items.split('\n'));
  for(const f of t.fields){
   if(f.key==='recordId'||f.key==='sheet_items')continue;
   const key=f.key.slice(6);
   assert.equal(R.choices[key]?.[q[key]]??q[key],row[f.key],f.key);
  }
  if(t.title===R.decor){assert.equal(q.room,'00-0008');assert.deepEqual(q.photos,[])}
  if(t.title===R.lift){
   assert.equal(q.start,'08:05');assert.equal(q.end,'09:35');assert.equal(q.reserve,'custom');
   assert.throws(()=>C.prepare(t,{...realigned,sheet_access:''}),/通行安排/);
   assert.throws(()=>C.prepare(t,{...realigned,sheet_end:'07:00'}),/结束时间/);
  }
  if(t.title===R.pest){
   assert.equal(q.phase,'planned');assert.equal(q.bait,'pending');
   assert.throws(()=>C.prepare(t,{...realigned,sheet_bait:R.choices.bait.yes}),/作业前通知/);
  }
  if(t.title===R.pause){
   assert.equal(q.staffed,'pending');
   assert.throws(()=>C.prepare(t,{...realigned,sheet_lastDay:'2032-04-05'}),/末日/);
  }
  assert.throws(()=>C.prepare(t,{...realigned,sheet_issued:''}),/发布日期/);
  assert.throws(()=>C.prepare(t,{...realigned,sheet_items:'甲\n\n乙'}),/第 2 项/);
  assert.throws(()=>C.prepare(t,{...realigned,sheet_issued:20320401}),/按文本/);
  assert.equal(JSON.stringify(t),original,'目录字段发生变化');
 }
 async function run(){
  const catalog=C.list(),templates=catalog.filter(t=>t.mode==='Resident');
  assert.equal(templates.length,23);
  assert.deepEqual(templates.map(t=>t.title).sort(),[...R.kinds].sort());
  for(const t of catalog)if(t.mode!=='Resident')assert.equal(sample(t),null);
  const one=templates[0];
  for(const change of [{custom:true},{blocked:'未开放'},{numbered:true},{mode:'general'},
   {id:'catalog/未知'},{fields:[...one.fields,{key:'sheet_unknown'}]}])
   assert.equal(sample({...one,...change}),null);
  for(const [i,t] of templates.entries())await check(t,i);
  console.log('PASS Resident: 23 template samples, XLSX isolation, example skip, synthetic draft and invalid rows');
 }
 run().catch(e=>{console.error(e);process.exitCode=1});
})();
