// One fictional notification. Use the real template opener, mapping and planning code with an in-memory prior row.
;(()=>{
 'use strict';
 const assert=require('node:assert/strict');
 const P=globalThis.templatePreset=require('../../src/template-preset.js');
 const docs=globalThis.projectDocs=require('../../src/project.js');
 globalThis.documentCatalog=docs.catalog;
 globalThis.workForms=require('../../src/forms.js');
 globalThis.letterTools=require('../../src/letter.js');
 globalThis.documentCRC=require('../../src/docx.js').crc;
 if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto;
 const previous=[],old=Object.freeze({contact:'旧稿联系信息'});
 globalThis.filing={flush:async()=>{}};
 globalThis.letterBatchLedger={epoch:()=>0,code:n=>n,snapshot:async()=>({previous,claims:[],reserved:[]}),files:async()=>({values:old})};
 for(const name of ['catalog','render','records','pipeline','preset','mapping'])require('../../src/batch/'+name+'.js');
 const C=letterBatchCatalog,B=letterBatchPreset,F=letterBatchFlow,M=letterBatchMapping;
 const preset=kind=>new Blob([JSON.stringify(P.create(P.fresh(kind),'同名版式'))]);
 async function check(){
  const file=preset('对外通知'),t=await B.importFile(file),base=C.list().find(x=>x.title===t.title);
  const values={recordId:'0007',title:'关于复核的通知',body:'本次待核。',closing:'仅保留这次结语。',
   issuer:'合成发文方',to:'合成收文方',date:'2026-12-15',docNo:'测字〔2026〕7号'};
  const selected=t.fields.filter(f=>Object.hasOwn(values,f.key));
  const before=selected.map(f=>f.label),headers=before.slice().reverse().concat('核对 Café','联系方式');
  const manual=Object.freeze(F.autoMap(t,before)),plan=JSON.parse(JSON.stringify(M.capture(t,before,manual)));
  const reopened=await B.importFile(file);
  const restore=(h=headers,template=reopened)=>M.restore(template,h,plan);
  const map=restore(),cells=selected.slice().reverse().map(f=>values[f.key]).concat('不使用','新列不能自动绑定');
  assert.equal(cells[map.recordId],'0007');
  assert.equal(cells[map.docNo],values.docNo);
  assert.equal(map.contact,-1);
  assert.deepEqual(F.fields(t,{headers},map),['核对 Café','联系方式']);
  const other=await B.importFile(preset('公告'));
  assert.equal(other.presetLabel,t.presetLabel);
  assert.throws(()=>restore(headers,other),/模板或版本/);
  assert.throws(()=>restore([...headers,'核对　Ｃａｆｅ\u0301']),/重名|冲突/);
  const row={line:2,cells,issues:[]};
  previous.push({templateId:t.id,templateVersion:t.version,id:values.recordId,docNo:values.docNo,state:'draft',hash:'old'});
  const {items:[item]}=await F.plan(reopened,{headers,rows:[row]},map,{ignore:true});
  assert.equal(item.action,'blocked');
  assert.match(item.issues.join(' '),/联系方式/);
  assert.equal(C.prepare(reopened,values,values.docNo).d.closing,values.closing);
  const withoutClosing=x=>({...x,fields:x.fields.filter(f=>f.key!=='closing')});
  let changed;
  try{
   globalThis.letterBatchCatalog={...C,list:()=>[withoutClosing(base)]};
   changed=await B.importFile(file);
  }finally{globalThis.letterBatchCatalog=C}
  assert.equal(t.id,changed.id);
  const spaced='记　录 ＩＤ';
  assert.throws(()=>restore([...headers,spaced]),/重名|冲突/);
  assert.throws(()=>restore([...headers,'核对　Ｃａｆｅ \u0301']),/重名|冲突/);
  assert.throws(()=>M.capture(t,[...before,spaced],manual),/重名|冲突/);
  assert.deepEqual(F.fields(t,{headers:[...headers,spaced]},map),['核对 Café','联系方式',spaced]);
  assert.throws(()=>restore(headers.map(h=>h==='记录ID'?spaced:h)),/缺少已选列/);
  assert.throws(()=>M.capture({...base,title:'公告'},before,manual),/文种/);
  assert.throws(()=>restore(headers,{...reopened,title:'公告'}),/模板|文种|更改/);
  const choices=t.fields.map(f=>f.key==='issuer'?{...f,choices:['其他']}:f);
  assert.throws(()=>restore(headers,{...t,fields:choices}),/模板|更改/);
  assert.throws(()=>C.prepare(withoutClosing(t),values,values.docNo),/字段|模板/);
  assert.notEqual(changed.version,t.version);
  assert.throws(()=>restore(headers,changed),/模板或版本/);
  const revised=await F.plan(changed,{headers,rows:[row]},F.autoMap(changed,headers),{ignore:true});
  assert.equal(revised.items[0].action,'blocked');
  assert.match(revised.items[0].issues.join(' '),/确认新模板/);
  assert.deepEqual(restore(),map);
  assert.equal(C.prepare(t,values,values.docNo).d.closing,values.closing);
  console.log('PASS one synthetic preset: JSON reopen, reordered ID and number, duplicate and spaced headers, changed kind, fields and choices.');
  console.log('PASS prior unmapped contact guarded in F.plan, dropped closing rejected, original usable after rejection.');
 }
 check().catch(e=>{console.error(e);process.exitCode=1});
})();
