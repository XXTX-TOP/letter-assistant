'use strict';
// One real non-numbered template. Inspect the saved rules without executing workbook formulas.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const dailyReport=require('../../src/daily.js'),kind=dailyReport.kind;
const item=require('../../src/catalog.js').items.get(kind);
const env=vm.createContext({Blob,Uint8Array,TextEncoder,dailyReport,documentCatalog:{items:new Map([[kind,item]])},
 projectDocs:require('../../src/project.js'),documentCRC:require('../../src/docx.js').crc});
for(const file of ['catalog','reports','samples-special','sheet-writer']){
 vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../../src/batch',file+'.js'),'utf8'),env,{filename:file+'.js'});
}
async function run(){
 const catalog=env.letterBatchCatalog,[t]=catalog.list();
 assert.equal(t.id,'catalog/户内整改日报');
 assert.equal(t.numbered,false);
 assert.ok(t.fields.length>26&&!t.fields.some(f=>f.key==='docNo'));
 const input={recordId:'00091',project:'合成街区',month:'02',day:'29',homes:'0',total:'0',closed:'0',full:'0'};
 assert.throws(()=>catalog.prepare(t,{...input,day:'30'}),/月、日超出范围/);
 const accepted=catalog.prepare(t,input).d.daily;
 assert.equal(+accepted.day,29);
 assert.equal(accepted.total,'0');
 const bytes=Buffer.from(await (await env.letterBatchWorkbook.create(t)).arrayBuffer());
 if(process.argv[2])fs.writeFileSync(process.argv[2],bytes,{flag:'wx'});
 const read=String.raw`
from io import BytesIO
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile
w='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
with ZipFile(BytesIO(sys.stdin.buffer.read())) as z:
    sheet=ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
header,=sheet.find(w+'sheetData')
rules=sheet.find(w+'dataValidations')
if len(header)!=len(rules):
    raise ValueError('Missing cell validation')
import json
print(json.dumps([[''.join(cell.itertext()),cell.get('r'),rule.get('sqref'),rule.get('prompt'),
                   rule.findtext(w+'formula1')] for cell,rule in zip(header,rules)]))
`;
 const data=JSON.parse(execFileSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),
  ['-I','-S','-c',read],{input:bytes,encoding:'utf8'}));
 assert.equal(data.length,t.fields.length);
 const column=i=>i<26?String.fromCharCode(65+i):column(Math.floor(i/26)-1)+column(i%26);
 const formulas={};
 t.fields.forEach(({key,label,required},i)=>{
  const [title,cell,range,prompt,formula]=data[i],c=column(i);
  assert.equal(title,label);
  assert.equal(cell,c+'1');
  assert.equal(range,c+'2:'+c+'1048576');
  assert.ok(prompt.startsWith(required?'必填':'选填'));
  assert.ok(formula.length<=255);
  formulas[key]=formula;
 });
 assert.match(formulas.recordId,/ISTEXT\(A2\)/);
 assert.match(formulas.total,/ISNUMBER/);
 assert.ok(!formulas.total.includes('CHOOSE('));
 for(const [key,c,limit] of [['month','C',12],['day','D',31]]){
  const f=formulas[key];
  assert.ok(f.includes('COUNTA($A2:$'+column(data.length-1)+'2)=0'),f);
  assert.ok(f.includes('--'+c+'2>=1')&&f.includes('--'+c+'2<='+limit),f);
  assert.ok(f.includes('TEXT(--'+c+'2,"00")'),f);
  assert.ok(f.includes('IF(OR($C2="",$D2=""),TRUE,--$D2<=CHOOSE(--$C2,31,29,31,30,31,30,31,31,30,31,30,31))'),f);
 }
 console.log('PASS: '+kind+' A–'+column(data.length-1)+'; report model accepts 02/29 and zero counts, rejects 02/30; both exported date rules checked');
}
run().catch(e=>{console.error(e);process.exitCode=1});
