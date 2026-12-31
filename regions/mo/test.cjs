'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const mo=require('./macau.js'),parts=require('./word.js'),zip=require('../../src/docx.js')({},{}).packParts;
const out=process.argv[2], platform=process.argv[3]||'mac';
if(!out)throw Error('node test.cjs OUTPUT [mac|windows|linux]');
fs.mkdirSync(out,{recursive:true});
async function write(d,lang){
  const model=mo.layout(d,platform,lang),base=path.join(out,d.kind);
  assert.equal(model.pages.length,2);
  const blob=await zip(parts(model));
  fs.writeFileSync(base+'.docx',Buffer.from(await blob.arrayBuffer()));
  fs.writeFileSync(base+'.json',JSON.stringify({d,model},null,2));
  console.log(d.kind,lang,model.pages.length,model.fonts,blob.size);
}
(async()=>{
  assert.deepEqual(mo.missing('windows',f=>f==='Times New Roman'),['MingLiU']);
  assert.deepEqual(mo.missing('linux',()=>false),mo.faces.linux);
  assert.deepEqual(mo.missing('mac',()=>true),[]);
  const a=mo.sample('oficio'), b=mo.sample('proposta');
  assert.throws(()=>mo.layout(a,'other'));
  assert.throws(()=>mo.layout({...a,ref:'X'.repeat(200)}));
  assert.throws(()=>mo.layout({...a,body:['甲\n乙','texto']}));
  assert.throws(()=>mo.layout({...a,subject:['\ud800','texto']}));
  assert.throws(()=>mo.layout({...a,date:'2026-02-29'}));
  assert.throws(()=>mo.layout(a,'mac','zh-CN'));
  assert.equal(mo.datePair('2028-02-29')[1],'29 de fevereiro de 2028');
  assert.equal(mo.layout(a).pages[0].rows.find(r=>r.y===45).cells[0].x,102);
  assert.equal(mo.layout(b).pages[0].rows.find(r=>r.y===45).h,160);
  for(let i=1;i<=12;i++){
    a.body[0]+='\n第'+i+'組的資料請按編號排列，並列明閱覽日期及聯絡方式。';
    a.body[1]+='\nGrupo '+i+' — Ordene os dados por número e indique a data da consulta e os contactos.';
  }
  b.body[0]+='\n請分別記錄試用前後的意見，並另附座位圖。\n請於試用期結束後將兩組意見一併交回。';
  b.body[1]+='\nRegistem-se as opiniões antes e depois do ensaio e junte-se uma planta dos lugares.\nEntreguem-se ambos os conjuntos de opiniões após o ensaio.';
  await write(a,'zh-MO');
  await write(b,'pt-MO');
})().catch(e=>{console.error(e);process.exitCode=1;});
