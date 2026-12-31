'use strict';
// Locally render a single anonymous annual draft. The other variants are hosted only.
const assert=require('node:assert/strict');
const hosted=process.argv.includes('--hosted');
if(hosted){
 assert.equal(process.platform,'linux','Additional contract variants require hosted Linux.');
 require('../hosted-only.cjs');
}
const {inflateRawSync}=require('node:zlib');
const makeDocx=require('../../src/docx.js');
const A=globalThis.projectContract=require('../../src/contract.js');
globalThis.projectDocs=require('../../src/project.js');
globalThis.letterTools=require('../../src/letter.js');
globalThis.documentCRC=makeDocx.crc;
if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto;
require('../../src/batch/contract.js');
const B=globalThis.letterBatchContract;
assert.ok(Object.isFrozen(B));
for(const name of ['合同','协议书','工作联系函'])assert.equal(B.define(name),null);
require('../../src/batch/catalog.js');
require('../../src/batch/records.js');
require('../../src/batch/sheet-writer.js');
const write=makeDocx(letterTools,{projectWriter:require('../../src/project-docx.js')});
const t={...B.define(A.kind),title:A.kind,id:'catalog/'+A.kind,version:letterBatchCatalog.revision};
const norm=s=>s.normalize('NFC').replace(/[\s\u3000\u200b]/gu,'');

// Only inspect the project's in-memory writer output, not arbitrary ZIP files.
async function part(blob,filename){
 const b=Buffer.from(await blob.arrayBuffer());
 for(let p=0;b.readUInt32LE(p)===0x04034b50;){
  const name=p+30,end=name+b.readUInt16LE(p+26),start=end+b.readUInt16LE(p+28);
  const next=start+b.readUInt32LE(p+18);
  if(b.toString('utf8',name,end)===filename){
   const raw=b.subarray(start,next),data=b.readUInt16LE(p+8)===8?inflateRawSync(raw):raw;
   assert.equal((~makeDocx.crc(data))>>>0,b.readUInt32LE(p+14));
   return data.toString('utf8');
  }
  p=next;
 }
 assert.fail('Missing generated part '+filename);
}
function readText(xml){
 // This fixture has only text, line breaks and table cells. Compare actual w:t
 // in document order with the same whitespace convention as batch/render.js.
 const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
 return norm(Array.from(xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g),
  m=>m[1].replace(/&(amp|lt|gt|quot|apos);/g,(_,k)=>entities[k])).join(''));
}
const common={recordId:'00073',contractNo:'0008',aName:'合成委托单位甲',bName:'合成服务单位乙',
 project:'模拟街区',address:'合成东区',tax:'3',invoice:'待核票种',payment:'按拟定付款条件复核。',
 copiesA:'2',copiesB:'1',effective:'以另行填写的约定为准。',draftBasis:'按委托稿起草，乙方全称作收款户名'};
const annual={...common,type:'年度清掏',start:'2024-02-29',end:'2025-02-28',workTime:'按清单核对时段',
 cycle:'按拟定周期',instalments:'7',sumpScope:'包含',sumpPrice:'单独计费',sumpDetail:'模拟范围及频次',sumpFee:'100.00',
 quotes:'化粪池测试项｜按次｜10｜2｜500.00\n管路测试项｜包干｜2000.00',points:'3｜P01｜北点\n7｜P02｜南点',
 term_scope:'服务范围按模拟清单核对。',term_quality:'合成条文甲 & 乙\n复核清单顺序。',attachments:'模拟附件名称'};
async function roundTrip(values){
 const row={line:2,values,issues:[]};
 const {items:[item]}=await letterBatchRecords.plan({template:t,rows:[row]});
 assert.equal(item.action,'create');assert.equal(item.id,values.recordId);assert.equal(item.docNo,'');
 const before=JSON.stringify(item.values);
 const {d,m}=B.prepare(t,item.values,item.docNo);
 const blob=await write(m),full=readText(await part(blob,'word/document.xml'));
 const saved=JSON.stringify(d),round=projectDocs.prepare(JSON.parse(saved));
 assert.equal(JSON.stringify(round.d),saved);assert.deepEqual(round.m.items,m.items);
 assert.equal(B.verify(t,round.d,round.m,full,item.values),true);
 assert.equal(JSON.stringify(item.values),before);
 const q=d.contract;
 for(const k of ['date','number','issuer','dept','effective','recordCode'])assert.equal(d[k],'');
 for(const side of [q.a,q.b]){
  for(const k of Object.keys(A.party))if(k!=='name')assert.equal(side[k],'');
 }
 for(const k of Object.keys(A.types[q.type].terms)){
  assert.equal(q.terms[k],values['term_'+k]||'');
  if(!q.terms[k])assert.ok(!full.includes(norm(A.types[q.type].terms[k].value)));
 }
 assert.ok(!q.watermark&&!d.branding&&!m.embed&&!d.showDate);
 assert.doesNotMatch(await part(blob,'word/header1.xml'),/w:drawing|北方物业/);
 assert.equal((full.match(/日期：______年____月____日/g)||[]).length,2);
 assert.ok(full.includes('合同编号：0008')&&full.includes('甲方（盖章）：授权代表：'));
 assert.doesNotMatch(full,/00073|已审批|已签署|已付款|验收通过/);
 assert.throws(()=>B.verify(t,d,m,full.replace('授权代表：','授权代表：合成签名'),values),/成品/);
 return {d,m,full,item,bytes:blob.size};
}
async function run(){
 assert.equal(t.mode,'Contract');assert.ok(t.manualOnly&&!t.blocked);
 const other=B.define(A.kind);
 other.fields[0].label='另一张表';other.fields.find(f=>f.key==='type').choices.length=0;
 assert.deepEqual(B.define(A.kind).fields,t.fields);
 assert.equal(t.fields[0].key,'recordId');assert.equal(t.fields[0].example,'EXAMPLE-001');
 for(const prop of ['label','key'])assert.equal(new Set(t.fields.map(f=>f[prop])).size,t.fields.length);
 assert.ok(t.fields.slice(1).every(f=>!f.example&&!/docNo|signDate|account|bank|rep$|phone|seal/i.test(f.key)));
 const sheet=await part(await letterBatchWorkbook.create(t),'xl/worksheets/sheet1.xml');
 const cells=sheet.match(/<sheetData>([\s\S]+)<\/sheetData>/)[1];
 assert.equal((cells.match(/<row /g)||[]).length,1);
 assert.ok(t.fields.length<=256&&t.fields.every(f=>cells.includes('>'+f.label+'<')));
 const reject=(change,error)=>assert.throws(()=>B.prepare(t,{...annual,...change},''),error);
 reject({recordId:'EXAMPLE-001'},/示例/);
 reject({contractNo:'LH-2024-02-008'},/工作联系函/);
 reject({docNo:'008'},/公文文号/);
 assert.throws(()=>B.prepare({...t,series:{start:1}},annual,''),/自动流水/);
 assert.throws(()=>B.prepare(t,annual,'008'),/公文文号/);
 reject({signDate:'2024-02-29'},/签章/);
 reject({bAccount:'000001'},/账户/);
 reject({draftBasis:'按委托稿起草，不列收款户名'},/收款户名/);
 reject({term_scope:'____'},/范围/);
 reject({start:'2023-02-29'},/日期/);
 reject({sumpPrice:''},/集水井/);
 reject({points:'9｜P01｜北点'},/不一致/);
 reject({quotes:'服务项｜包干｜1.001'},/两位小数/);
 reject({term_reduction:'其他模板条款'},/不适用/);
 const {d,m,full,item,bytes}=await roundTrip(annual);
 assert.throws(()=>B.verify(t,{...d,issuer:'模拟署名'},m,full,item.values),/草稿/);
 const totals=A.calculate(d.contract).totals;
 assert.deepEqual([totals.gross,totals.net,totals.tax,totals.each,totals.last],['12100.00','11747.57','352.43','1728.57','1728.58']);
 for(const s of ['2024年2月29日','2025年2月28日','化粪池测试项102500.0010000.00','管路测试项包干——2000.00',
  'P01北点','P02南点','合成条文甲&乙','复核清单顺序。','乙方收款户名：合成服务单位乙',totals.upper,totals.tax,totals.last])assert.ok(full.includes(s),s);
 for(const s of ['10000.00','P02南点','合成条文甲&乙',totals.last,'合同编号：0008']){
  assert.throws(()=>B.verify(t,d,m,full.replace(s,''),item.values),/成品/);
 }
 assert.throws(()=>B.verify(t,d,m,full,{...item.values,contractNo:'0009'}),/草稿/);
 const previous=[{id:item.id,templateId:t.id,hash:item.hash,state:'signed',docNo:''}];
 const {items:[old]}=await letterBatchRecords.plan({template:t,previous,rows:[{line:2,values:{...annual,contractNo:'0009'},issues:[]}]});
 assert.equal(old.action,'blocked');assert.match(old.issues.join(''),/禁止覆盖/);
 console.log('PASS annual: '+t.fields.length+' XLSX columns, '+bytes+' DOCX bytes, 12100.00 gross, 1728.58 final instalment, draft reopen, blank signatures, protected history, rejected edits');
 if(hosted)await extra();
}
async function extra(){
 const job={...common,job:'合成工程项目',term:'按拟定期限核对'};
 const sump={...job,type:'集水井清掏',qty:'3',unit:'110.10',basis:'不含税',term_scope:'模拟集水井范围'};
 assert.throws(()=>B.prepare(t,{...sump,basis:''}),/单价口径/);
 const service=await roundTrip(sump);
 assert.ok(service.full.includes('不含税单价110.10元')&&service.full.includes('340.21'));
 const pump={...job,type:'水泵采购安装',draftBasis:'按委托稿起草，不列收款户名',gross:'100.03',firstRate:'30',
  firstName:'约定首款',paidTo:'95',acceptRule:'请按另附条件书面确认。',equipment:'模拟设备甲一台',term_content:'施工内容待核'};
 assert.throws(()=>B.prepare(t,{...pump,paidTo:'20'}),/不能低于/);
 assert.throws(()=>B.prepare(t,{...pump,job:''}),/工程名称/);
 const build=await roundTrip(pump);
 for(const s of ['30.01','95.03','65.02','5.00',pump.equipment])assert.ok(build.full.includes(s));
 assert.ok(!build.full.includes('乙方收款户名'));
 console.log('PASS hosted: sump net pricing and pump payment ratios, both draft and DOCX');
}
run().catch(error=>{console.error(error);process.exitCode=1});
