'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {render}=require('../../src/engine.cjs');
globalThis.projectDocs=require('../../src/project.js');
globalThis.rectification=require('../../src/rectification.js');
require('../../src/batch/dispatch.js');
const D=globalThis.letterBatchDispatch;
assert.ok(Object.isFrozen(D));
assert.equal(D.define('工作联系函'),null);
require('../../src/batch/catalog.js');

async function check(){
 const title='整改通知书',t={title,...D.define(title)};
 assert.equal(t.mode,'Dispatch');
 assert.ok(t.manualOnly&&!t.blocked);
 const v={recordId:'SYN-0001',docNo:'【模拟中心】整字〔2024〕第0008号',date:'2024-02-29',
  title,room:'01-0203',to:'测试收件方',phone:'000123',body:'墙面情况待核。',basis:'按核对清单办理。',
  actions:'请复核点位。',reply:'收件后三日内',due:'收件后七日内',review:'请提供现场记录。',late:'逾期请说明原因。',
  closing:'请联系核对。',attachments:'点位清单',issuer:'模拟中心',dept:'模拟组',contact:'000456'};
 assert.deepEqual(t.fields.map(f=>f.key).sort(),Object.keys(v).sort());
 assert.throws(()=>D.prepare(t,{...v,docNo:'LH-2024-02-008'}),/工作联系函/);
 assert.throws(()=>D.prepare(t,{...v,date:''}),/成文日期/);
 assert.throws(()=>D.prepare(t,v,'其他编号'),/不一致/);
 const {d,m}=D.prepare(t,v,v.docNo);
 assert.equal(m.no,v.docNo);
 assert.ok(!d.rect.seal&&!d.rect.log&&!d.branding&&!d.embed);
 const keep=process.argv[2];
 const dir=fs.mkdtempSync(path.join(keep||os.tmpdir(),'dispatch-'));
 try{
  const out=path.join(dir,'output');
  const result=await render(d,out,{portable:true,wordFonts:'none'});
  assert.equal(result.number,v.docNo);
  assert.equal(fs.statSync(path.join(out,'letter.docx')).size,result.bytes);
  const round=projectDocs.prepare(JSON.parse(fs.readFileSync(path.join(out,'draft.json'),'utf8')));
  assert.deepEqual(round.d,d);
  assert.deepEqual(round.m.items,m.items);
  const text=round.m.items.map(p=>p.text).join('\n');
  for(const [key,value] of Object.entries({...v,date:'2024年2月29日'})){
   if(key!=='recordId')assert.ok(text.includes(value),key);
  }
  assert.doesNotMatch(text,/SYN-0001|盖章|已审批|已送达|此件公开发布/);
  console.log('PASS dispatch: one synthetic rectification DOCX and reopened draft, '+result.bytes+' bytes');
  if(keep)console.log(out);
 }finally{if(!keep)fs.rmSync(dir,{recursive:true,force:true})}
}
check().catch(e=>{console.error(e);process.exitCode=1});
