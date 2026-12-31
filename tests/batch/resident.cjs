// Run with Node 22+. One synthetic record through planning, draft and DOCX output.
;(()=>{
 'use strict';
 const assert=require('node:assert/strict');
 const makeDocx=require('../../src/docx.js');
 const letter=require('../../src/letter.js');
 globalThis.workForms=require('../../src/forms.js');
 globalThis.projectDocs=require('../../src/project.js');
 require('../../src/batch/resident.js'); // catalog must be resolved at call time
 require('../../src/batch/catalog.js');
 require('../../src/batch/records.js');
 const api=globalThis.letterBatchResident,R=workForms.resident;
 async function check(){
  assert.equal(api.define('工作联系函'),null);
  assert.equal(R.kinds.length,23);
  const title=R.lift;
  const template={id:'catalog/'+title,title,version:letterBatchCatalog.revision,...api.define(title)};
  assert.equal(template.mode,'Resident');
  assert.equal(template.fields[0].key,'recordId');
  assert.equal(template.fields.some(f=>f.key==='docNo'),false);
  const items=['合成甲','合成乙','合成丙','合成丁','合成戊','追加事项'];
  const values=Object.freeze({
   recordId:'TEST-007',sheet_issued:'2031-04-01',sheet_workDate:'2031-04-02',
   sheet_start:'09:10',sheet_end:'10:20',sheet_place:'测试楼甲',sheet_company:'虚构维保组',
   sheet_salutation:'测试住户您好',sheet_items:items.join('\r\n'),sheet_issuer:'虚构通知组',sheet_thanks:'测试结束语'
  });
  const {items:[row]}=await letterBatchRecords.plan({template,rows:[{line:2,values}]});
  assert.equal(row.action,'create',row.issues.join(' '));
  const {d,m}=api.prepare(template,Object.freeze(row.values),row.docNo);
  assert.deepEqual(d.noticeLogos,{left:'none',right:'none'});
  assert.equal(d.branding,false);
  assert.equal(d.embed,false);
  assert.equal(d.sheet.reserve,'pending');
  assert.deepEqual(R.visibleItems(title,d.sheet).map(k=>d.sheet[k]),items);
  const reopened=projectDocs.prepare(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(reopened.d,d);
  assert.deepEqual(reopened.m.items,m.items);
  assert.throws(()=>api.prepare(template,{...values,sheet_issued:''},''),/发布日期/);
  assert.throws(()=>api.prepare(template,{...values,sheet_end:'08:00'},''),/结束时间/);
  assert.throws(()=>api.prepare(template,{...values,sheet_items:'甲\n\n乙'},''),/第 2 项/);
  let parts;
  const writer=makeDocx(letter,{projectWriter:require('../../src/project-docx.js'),inspect:files=>{parts=new Map(files)}});
  const blob=await writer(reopened.m);
  assert.ok(blob.size>0);
  assert.ok(![...parts.keys()].some(k=>/^word\/(?:header|media|fonts)/.test(k)));
  const xml=parts.get('word/document.xml');
  assert.doesNotMatch(xml,/融泽府|紫境雅苑|已协调|保留一部|14:00|16:00/);
  // Only this plain-text synthetic fixture. Read the real writer's bookmark payloads.
  const rows=Array.from(xml.matchAll(/<w:bookmarkStart [^>]*w:name="LA_Lift_(\w+)"\s*\/>([\s\S]*?)<w:bookmarkEnd/g),
   ([,id,body])=>[id,body.replace(/<[^>]*>/g,'')]);
  assert.deepEqual(rows[0],['title','关于电梯例行保养的通知']);
  assert.deepEqual(rows,R.lines(title,d.sheet).map(p=>[p.id,p.text]));
  assert.deepEqual(R.read(title,rows,[]),d.sheet);
  console.log('PASS Resident: one synthetic lift notice, 6 ordered items, draft reopen, DOCX bookmarks and negative guards');
 }
 check().catch(err=>{console.error(err);process.exitCode=1});
})();
