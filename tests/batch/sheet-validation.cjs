'use strict';
// One synthetic template. Pass a new .xlsx path to keep the inspected file.
// --hosted uses a 128-column contract-shaped stress fixture instead.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const hosted=process.argv[2]==='--hosted';
if(hosted){
 assert.equal(process.platform,'linux');
 require('../hosted-only.cjs');
}
const browser=vm.createContext({Blob,TextEncoder,Uint8Array,crypto:require('node:crypto').webcrypto});
for(const name of ['docx.js','batch/sheet-writer.js','batch/records.js']){
 vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../../src',name),'utf8'),browser,{filename:name});
}

// Inspect the saved parts with a different ZIP and XML parser. Do not evaluate
// spreadsheet formulas or rely on validation strings in the writer source.
const inspect=String.raw`
from io import BytesIO
from zipfile import ZipFile
from xml.etree import ElementTree as ET
import sys, json
if not __debug__:
    raise RuntimeError("assertions disabled")
t=json.loads(sys.argv[1])
fields=t['fields']
wide=len(fields)==128
end='DX' if wide else 'K'
with ZipFile(BytesIO(sys.stdin.buffer.read())) as z:
    assert z.testzip() is None
    assert all(n.endswith(('.xml','.rels')) and 'externalLinks' not in n for n in z.namelist())
    xml={n:ET.fromstring(z.read(n)) for n in z.namelist()}
w='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
for part in xml.values():
    assert all(e.get('TargetMode')!='External' and e.tag!=w+'f' for e in part.iter())
book=xml['xl/workbook.xml']
assert [s.get('name') for s in book.find(w+'sheets')]==['数据','填写说明','示范表']
data,notes,example=[xml['xl/worksheets/sheet%d.xml'%i] for i in (1,2,3)]
def rows(sheet):
    return [[c.findtext(w+'is/'+w+'t') for c in row] for row in sheet.find(w+'sheetData')]
labels=[f['label'] for f in fields]
assert rows(data)==[labels]
assert rows(example)==[labels,[f.get('example','') for f in fields]]
assert rows(notes)[0]==['文书模板',t['title'],'模板标识',t['id'],'版本 '+t['version']]
assert data.find('.//'+w+'pane').get('topLeftCell')=='A2'
styles=xml['xl/styles.xml']
assert all(styles.find(w+'cellXfs')[int(c.get('style'))].get('numFmtId')=='49' for c in data.find(w+'cols'))
cf,=data.findall(w+'conditionalFormatting')
assert cf.get('sqref').split()==[c+'2:'+c+'2001' for c in 'ABCDE']+(['DW2:DW2001'] if wide else [])
rule,=cf
assert rule.get('dxfId')=='0' and len(styles.find(w+'dxfs'))==1
assert rule.findtext(w+'formula').startswith('AND(COUNTA($A2:$'+end+'2)>0,NOT(LEN(TRIM(')
assert 'A2,' in rule.findtext(w+'formula')
checks=data.find(w+'dataValidations')
assert len(checks)==len(fields)==int(checks.get('count'))
def column(n):
    return (chr(64+(n-1)//26) if n>26 else '')+chr(65+(n-1)%26)
assert [x.get('sqref') for x in checks]==[column(i)+'2:'+column(i)+'1048576' for i in range(1,len(fields)+1)]
for f,x in zip(fields,checks):
    assert x.get('showInputMessage')==x.get('showErrorMessage')=='1' and x.get('errorStyle')=='stop'
    assert x.get('prompt').startswith('必填' if f.get('required') else '选填') and x.get('error')
    assert len(x.get('prompt'))<=255 and len(x.get('promptTitle'))<=32
form=[x.findtext(w+'formula1') for x in checks]
assert all(0<len(s)<=255 and '1048576' not in s and 'INDIRECT' not in s for s in form)
for i in [0,1,2,4]:
    assert checks[i].get('allowBlank')=='0'
    assert form[i].startswith('OR(COUNTA($A2:$'+end+'2)=0,')
assert 'ISTEXT(A2)' in form[0] and 'EXACT(A2,$A$2:$A$2001)' in form[0] and 'ROW($A$2:$A$2001)<>ROW()' in form[0]
assert 'ISTEXT(B2)' in form[1] and 'EXACT' not in form[1]
assert 'TRIM(' in form[2] and 'CLEAN(' in form[2]
name,=book.find(w+'definedNames')
assert checks[3].get('type')=='list' and form[3]==name.get('name')=='_LAChoices4'
assert name.text=="'填写说明'!$B$%d:$B$%d"%(len(fields)+5,len(fields)+6)
assert [row[1] for row in rows(notes)[-2:]]==fields[3]['choices']
assert 'DATE(' in form[4] and '1900-02-29' in form[4]
assert 'TIME(' in form[5] and 'ISBLANK(F2)' in form[5] and 'hh:mm' in form[5]
assert checks[6].get('type')=='textLength'
assert '0123456789' in form[7] and '<=13' in form[7] and '<=2)' in form[7]
if wide:
    assert '--DW2<=100' in form[-2] and '--DX2>0' in form[-1]
else:
    assert 'LEFT(I2)="-"' in form[8] and '"."' in form[8]
    assert 'LEFT(J2)="-"' in form[9] and '"."' not in form[9]
assert '原文 & <字段>' in checks[10].get('prompt')
print('PASS XLSX: %d columns; headers, metadata, examples, bounded missing/ID rules, choices, types, no cell formulas or external links'%len(fields))
`;
async function run(){
 const fields=[
  {key:'recordId',label:'记录ID',required:true,example:'EXAMPLE-0001'},
  {key:'docNo',label:'文号',required:true,example:'000012'},
  {key:'subject',label:'核对主题',required:true,example:'设备编号核对'},
  {key:'level',label:'办理类别',required:true,choices:['核对','复核'],example:'核对'},
  {key:'date',label:'登记日期',required:true,format:'date',example:'2028-02-29'},
  {key:'when',label:'汇总时间',help:'24 小时制 HH:MM。',example:'09:05'},
  {key:'clock',label:'到场时间说明',example:'下午到场'},
  {key:'sheet_paid',label:'已付金额',format:'decimal',example:'123456789012.30'},
  {key:'difference',label:'调整差额',format:'decimal',example:hosted?'2.50':'-2.506'},
  {key:'change',label:'数量变动',format:'number',example:hosted?'3':'-3'},
  {key:'note',label:'备注',help:'原文 & <字段>',example:'=1+2'}
 ];
 if(hosted){
  while(fields.length<126)fields.push({key:'note'+fields.length,label:'说明'+fields.length});
  fields.push({key:'tax',label:'税率',format:'decimal',required:true},{key:'qty',label:'数量',format:'number'});
 }
 const template={id:hosted?'catalog/项目合同':'synthetic',title:'合成登记校验表',version:'v1',fields};
 const file=await browser.letterBatchWorkbook.create(template);
 const bytes=Buffer.from(await file.arrayBuffer());
 const dest=hosted?null:process.argv[2];
 if(dest)fs.writeFileSync(dest,bytes,{flag:'wx'});
 const result=execFileSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),
  ['-I','-S','-c',inspect,JSON.stringify(template)],{input:dest?fs.readFileSync(dest):bytes});
 process.stdout.write(result);
 // Excel paste can bypass data validation. Recheck the original import guard
 // with sparse lines, including a duplicate beyond the highlighted window.
 const sample={subject:'合成',date:'2028-02-29',level:'核对',...(hosted?{tax:'0'}:{})};
 const row=(line,recordId,docNo,extra)=>({line,values:{...sample,recordId,docNo,...extra}});
 const {items}=await browser.letterBatchRecords.plan({template,rows:[
  {line:2,values:{}},row(3,'001','0001'),row(4,'1','0002'),row(5,'a*','0003'),
  row(6,7,8,{subject:' ',level:'其他',date:'2027-02-29'}),row(2002,'a*','0004')
 ]});
 assert.equal(items[0].reason,'empty');
 assert.equal(items[1].action,'create');
 assert.equal(items[1].docNo,'0001');
 assert.equal(items[2].action,'create');
 for(const i of [3,5])assert.ok(items[i].action==='blocked'&&items[i].issues.includes('记录 ID 重复。'));
 assert.equal(items[4].action,'blocked');
 for(const label of ['记录ID','文号','核对主题','办理类别','登记日期'])assert.ok(items[4].issues.some(s=>s.includes(label)),label);
 console.log('PASS import: empty row skipped, text IDs distinct, duplicate blocked on both rows, invalid values rejected');
}
run().catch(e=>{console.error(e);process.exitCode=1});
