// One synthetic interview only. No Office client, browser, network or user files.
;(()=>{
 'use strict';
 const assert=require('node:assert/strict'),{inflateRawSync}=require('node:zlib');
 const makeDocx=require('../../src/docx.js');
 const write=makeDocx(require('../../src/letter.js'),{projectWriter:require('../../src/project-docx.js')});
 globalThis.workForms=require('../../src/forms.js');
 globalThis.projectDocs=require('../../src/project.js');
 globalThis.documentCRC=makeDocx.crc;
 require('../../src/batch/interview.js');
 require('../../src/batch/catalog.js');
 require('../../src/batch/records.js');
 require('../../src/batch/sheet-writer.js');
 const api=letterBatchInterview,kind=workForms.interview.kind;
 const norm=s=>s.normalize('NFC').replace(/[\s\u3000\u200b]/gu,'');
 // Read only the two project writers' generated in-memory archives.
 async function xml(blob){
  const b=Buffer.from(await blob.arrayBuffer()),parts=new Map();
  for(let p=0;b.readUInt32LE(p)===0x04034b50;){
   const at=p+30,end=at+b.readUInt16LE(p+26),start=end+b.readUInt16LE(p+28);
   const next=start+b.readUInt32LE(p+18),raw=b.subarray(start,next);
   const data=b.readUInt16LE(p+8)===8?inflateRawSync(raw):raw;
   assert.equal((~makeDocx.crc(data))>>>0,b.readUInt32LE(p+14));
   parts.set(b.toString('utf8',at,end),data.toString('utf8'));
   p=next;
  }
  return parts;
 }
 async function check(){
  assert.ok(Object.isFrozen(api));
  assert.equal(api.define('会议纪要'),null);
  const t={title:kind,id:'catalog/'+kind,version:letterBatchCatalog.revision,...api.define(kind)};
  assert.equal(t.mode,'Interview');
  assert.equal(t.fields[0].key,'recordId');
  assert.ok(t.fields.slice(1).every(f=>!f.example&&f.key!=='docNo'&&!/签章|签字|盖章|审批|处理及考核/.test(f.label)));
  const book=await xml(await letterBatchWorkbook.create(t));
  const table=book.get('xl/worksheets/sheet1.xml').split('<sheetData>')[1].split('</sheetData>')[0];
  assert.equal((table.match(/<row /g)||[]).length,1);
  assert.ok(t.fields.every(f=>table.includes('>'+f.label+'<')));
  const raw=Object.freeze({
   recordId:'SYN-001',sheet_project:'虚构园区',sheet_day:'2032-02-29',sheet_time:'09:30',sheet_venue:'测试室',
   sheet_subject:'虚构巡查事项核对',sheet_mode:'现场',sheet_host:'甲员',sheet_recorder:'乙员',
   sheet_organizer:'合成检查组',sheet_target:'合成服务组',sheet_attendees:'甲员\n乙员',
   sheet_background:'依据虚构清单',sheet_feedback:'核对原始记录',sheet_feedbackBy:'2032-03-05',
   sheet_reviewer:'丙员',sheet_notes:'意见待核',sheet_attachment:'附件甲',
   column_issue:'甲事项\r\n乙事项\r\n丙事项',column_reply:'同一说明\n\n同一说明',
   column_action:'\n核对乙项\n',column_owner:'\n虚构乙组\n',column_deadline:'\n三月二日前\n'
  });
  assert.deepEqual(t.fields.map(f=>f.key).sort(),Object.keys(raw).sort());
  const {items:[item]}=await letterBatchRecords.plan({template:t,rows:[{line:2,values:raw}]});
  assert.equal(item.action,'create',item.issues.join(' '));
  assert.equal(item.docNo,'');
  const v=Object.freeze(item.values),{d,m}=api.prepare(t,v,item.docNo);
  assert.deepEqual(d.sheet.entries.map(e=>Object.values(e)),[
   ['甲事项','同一说明','','',''],['乙事项','','核对乙项','虚构乙组','三月二日前'],['丙事项','同一说明','','','']
  ]);
  assert.ok(!d.branding&&!d.embed&&!d.number&&!d.date&&!d.sheet.effectiveOn&&!d.sheet.disposition);
  const saved=JSON.stringify(d),reopened=projectDocs.prepare(JSON.parse(saved));
  assert.deepEqual(reopened.d,d);
  assert.deepEqual(reopened.m.items,m.items);
  const files=await xml(await write(reopened.m));
  assert.match(files.get('word/header1.xml'),/虚构园区约谈记录表/);
  assert.ok(![...files.keys()].some(k=>/^word\/(?:media|fonts)\//.test(k)));
  const body=norm(files.get('word/document.xml').replace(/<[^>]+>/gu,''));
  assert.match(body,/2032年2月29日09:30/);
  assert.match(body,/书面反馈截止日期：2032年3月5日/);
  assert.match(body,/被约谈方（签字或盖章）日期：年月日约谈方（签字或盖章）日期：年月日$/);
  assert.doesNotMatch(saved+body,/已审批|EXAMPLE-/);
  for(const key of ['project','organizer','target'])assert.equal(d.sheet[key],v['sheet_'+key]);
  const defaults=require('../../src/letter.js').defaults();
  for(const name of [defaults.org,defaults.branch,defaults.to].filter(Boolean))
   assert.equal((saved+body).includes(name),false,'Unexpected organization from template defaults');
  const verify=text=>api.verify(t,reopened.d,reopened.m,text,v);
  verify(body);
  const missingHost=structuredClone(m);
  missingHost.items[0].rows[2].cells[1].paras[0].text='';
  assert.throws(()=>api.verify(t,d,missingHost,body.replace('主持人甲员','主持人'),v),/表头/);
  assert.throws(()=>verify(body.replace('同一说明','')),/成品/);
  assert.throws(()=>verify(body.replace('乙事项','丙事项')),/成品/);
  assert.throws(()=>verify(body.replace('签字或盖章','已签署')),/成品/);
  assert.throws(()=>api.verify(t,d,m,body,{...v,column_reply:'同一说明\n同一说明\n'}),/错位/);
  const reject=(patch,why)=>assert.throws(()=>api.prepare(t,{...v,...patch},''),why);
  reject({column_reply:'说明甲\n说明丙'},/对齐/);
  reject({column_issue:'甲\n\n丙'},/第 2 项/);
  reject({sheet_feedbackBy:'2032-02-28'},/早于/);
  reject({sheet_day:''},/会议日期/);
  reject({sheet_signed:'合成签名'},/代填/);
  reject({recordId:'EXAMPLE-001'},/示例/);
  reject({docNo:'LH-2032-02-001'},/文号/);
  assert.throws(()=>api.prepare({...t,series:{}},v,''),/编号/);
  console.log('PASS Interview: XLSX fields, one unnumbered plan, 3 aligned items, draft reopen, DOCX body/header, blank signatures and rejection checks');
 }
 check().catch(error=>{console.error(error);process.exitCode=1});
})();
