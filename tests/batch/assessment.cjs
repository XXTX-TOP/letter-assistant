// Default: one synthetic warning. The second template and explicit decisions are hosted only.
;(()=>{
 'use strict';
 const hosted=process.argv.includes('--hosted');
 if(hosted){
  require('../hosted-only.cjs');
  if(process.platform!=='linux'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Use hosted Linux');
 }
 const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const {execFileSync}=require('node:child_process');
 const engine=require('../../src/engine.cjs');
 globalThis.projectDocs=require('../../src/project.js');
 globalThis.workForms=require('../../src/forms.js');
 require('../../src/batch/assessment.js');
 const api=globalThis.letterBatchAssessment;
 assert.equal(api.define('工作联系函'),null);
 require('../../src/batch/catalog.js');
 require('../../src/batch/records.js');

 // Read the final ZIP rather than the writer's expected paragraph list.
 function read(file){
  const raw=execFileSync('python3',['-B','-c',`
import json, sys, zipfile, xml.etree.ElementTree as ET
w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
def text(root):
    return ''.join(n.text or '' for n in root.iter(w+'t'))
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    body=ET.fromstring(z.read('word/document.xml'))
    tables=list(body.iter(w+'tbl'))
    assert len(tables)==2 and text(tables[0])==text(tables[1])
    print(json.dumps([text(body),text(ET.fromstring(z.read('word/header1.xml')))]))
`,file],{encoding:'utf8'});
  return JSON.parse(raw).map(s=>s.normalize('NFC').replace(/[\s\u3000\u200b]/gu,''));
 }
 async function check(title,explicit=false){
  const warning=title==='警告通知书';
  const t={title,id:'catalog/'+title,version:letterBatchCatalog.revision,...api.define(title)};
  assert.equal(t.mode,'Assessment');assert.equal(t.fields[0].key,'recordId');
  assert.ok(t.manualOnly&&t.fields.slice(1).every(f=>!f.example));
  assert.ok(!t.fields.some(f=>['docNo','sheet_maker','sheet_comment','sheet_approval','sheet_sign'].includes(f.key)));
  const values={recordId:'ROW-001',sheet_department:'模拟组',sheet_employee:'合成甲',sheet_position:'测试岗',
   sheet_employeeId:'00027',sheet_detail:'模拟事项 A&B\n补充行',sheet_basis:'模拟条款'};
  if(explicit)Object.assign(values,{sheet_day:'2024-02-29'},warning?
   {sheet_level:'严重',sheet_times:'2'}:{sheet_result:'测试结果待复核'});
  const rows=[{line:2,values}],plan=previous=>letterBatchRecords.plan({template:t,rows,previous});
  const [item]=(await plan([])).items;
  assert.equal(item.action,'create',item.issues.join(' '));
  assert.equal((await plan([{templateId:t.id,id:item.id,state:'signed'}])).items[0].action,'blocked');
  const v=Object.freeze(item.values),{d,m}=api.prepare(t,v,item.docNo);
  assert.equal(m.no,'');assert.equal(d.sheet.maker,'');assert.equal(d.sheet.day,explicit?'2024-02-29':'');
  assert.equal(d.sheet.employeeId,'00027');
  assert.throws(()=>api.prepare(t,v,'LH-2026-12-001'),/编号/);
  assert.throws(()=>api.prepare(t,{...v,sheet_maker:'代签'}),/代填/);
  assert.throws(()=>api.prepare(t,{...v,sheet_day:'2025-02-29'}),/日期/);
  if(warning){
   assert.deepEqual(t.fields.find(f=>f.key==='sheet_level').choices,['首次','严重','最后']);
   assert.throws(()=>api.prepare(t,{...v,sheet_level:'默认'}),/选项/);
   assert.throws(()=>api.prepare(t,{...v,sheet_times:'0'}),/次数/);
  }else{
   assert.equal(d.sheet.comment,'');
   assert.throws(()=>api.prepare(t,{...v,sheet_comment:'自动同意'}),/代填/);
  }
  const keep=process.env.LA_ASSESSMENT_OUTPUT;
  const dir=fs.mkdtempSync(path.join(keep||os.tmpdir(),'assessment-')),out=path.join(dir,'pair');
  try{
   await engine.render(d,out,{portable:true,wordFonts:'none'});
   const round=projectDocs.prepare(JSON.parse(fs.readFileSync(path.join(out,'draft.json'),'utf8')));
   assert.deepEqual(round.d,d);assert.deepEqual(round.m.items,m.items);
   const [full,header]=read(path.join(out,'letter.docx'));
   api.verify(t,round.d,round.m,full,v);
   assert.equal(full.split('00027').length,3);assert.equal(full.split('员工签名：').length,3);
   assert.ok(full.includes('（存根）')&&full.includes('（回执）'));
   assert.equal(full.split('制表：考核：审批：').length,3);
   assert.equal(full.split(explicit?'日期：2024年2月29日':'日期：年月日').length,3);
   if(warning){
    assert.equal(header,'生效时间：25-07-01文件编号：JL-RS-50');
    assert.equal(full.split(explicit?'严重（√）最后（）警告2次':'首次（）严重（）最后（）警告______次').length,3);
   }else{
    assert.equal(header,'生效时间：____________文件编号：____________');
    assert.equal(full.split('员工意见：员工签名：').length,3);
    assert.equal(full.split('测试结果待复核').length,explicit?3:1);
   }
   const last=full.lastIndexOf('00027');
   assert.throws(()=>api.verify(t,d,m,full.slice(0,last)+full.slice(last+5),v),/成品/);
   assert.throws(()=>api.verify(t,d,m,full.replace('审批：','审批：通过'),v),/成品/);
   assert.throws(()=>api.verify(t,d,m,full,{...v,sheet_employee:'替换人'}),/草稿/);
   console.log('PASS',title,explicit?'explicit':'blank decisions','two copies, saved draft and DOCX readback',keep?out:'');
  }finally{if(!keep)fs.rmSync(dir,{recursive:true,force:true})}
 }
 (async()=>{
  await check('警告通知书');
  if(hosted){
   await check('警告通知书',true);
   await check('考核单');
   await check('考核单',true);
  }
 })().catch(error=>{console.error(error);process.exitCode=1});
})();
