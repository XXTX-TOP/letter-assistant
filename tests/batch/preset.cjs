// One fictional notice. Exercise the real personal-template opener, batch catalog and both file writers.
;(()=>{
 'use strict';
 const assert=require('node:assert/strict'),{inflateRawSync}=require('node:zlib');
 const makeDocx=require('../../src/docx.js');
 const P=globalThis.templatePreset=require('../../src/template-preset.js');
 const docs=globalThis.projectDocs=require('../../src/project.js');
 globalThis.documentCatalog=docs.catalog;
 globalThis.workForms=require('../../src/forms.js');
 globalThis.letterTools=require('../../src/letter.js');
 globalThis.documentCRC=makeDocx.crc;
 if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto;
 require('../../src/batch/preset.js');
 require('../../src/batch/catalog.js');
 require('../../src/batch/render.js');
 require('../../src/batch/sheet-writer.js');
 const C=letterBatchCatalog,B=letterBatchPreset;
 const write=makeDocx(letterTools,{projectWriter:require('../../src/project-docx.js')});
 // Only local output from these two writers. Check CRC before inspecting the XML.
 async function parts(blob){
  const b=Buffer.from(await blob.arrayBuffer()),files=new Map();
  for(let p=0;b.readUInt32LE(p)===0x04034b50;){
   const name=p+30,end=name+b.readUInt16LE(p+26),start=end+b.readUInt16LE(p+28);
   const next=start+b.readUInt32LE(p+18),raw=b.subarray(start,next);
   const bytes=b.readUInt16LE(p+8)===8?inflateRawSync(raw):raw;
   assert.equal((~makeDocx.crc(bytes))>>>0,b.readUInt32LE(p+14));
   files.set(b.toString('utf8',name,end),bytes.toString('utf8'));p=next;
  }
  return files;
 }
 const file=(data,name='合成.模板.json')=>new File([JSON.stringify(data)],name);
 async function check(){
  assert.ok(Object.isFrozen(B));
  const kind='对外通知',base=C.list().find(x=>x.title===kind);
  const sample=JSON.stringify(base);
  const source=Object.assign(P.fresh(kind),{
   standard:'custom',layout:'report',size:15.5,leading:27.5,indent:1.5,top:30,right:19.5,bottom:22,left:26,
   pageStyle:'dash',family:'宋体',typography:{title:'fzTitle',body:'fzFang'},
   title:'旧样标题',body:'旧样正文 99999.99 元',issuer:'旧样单位',dept:'旧样部门',to:'旧样收方',
   date:'2020-02-29',showDate:false,number:'旧样文号',closing:'旧样结尾',marks:{body:[[0,2,1,'FF0000']]},
   headers:['旧样栏甲','旧样栏乙','旧样栏丙'],tableTitle:'旧样表头',rows:[['旧样行','','']],
   recordCode:'旧样代码',effective:'旧样日期',branding:true,embed:true,
   noticeLogos:{left:'north',right:{w:1,h:1,url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}}
  });
  const saved=P.create(source,'合成版式',{wording:true,organization:true,rows:true});
  assert.equal(saved.draft.issuer,source.issuer);assert.equal(saved.draft.body,source.body);
  assert.equal(saved.draft.rows.length,1);assert.ok(saved.draft.noticeLogos.right.url);
  const t=await B.importFile(file(saved));
  assert.ok(t.id.startsWith('preset/')&&!t.custom);
  assert.equal(t.title,kind);assert.equal(t.mode,base.mode);
  assert.equal(t.presetLabel,saved.name);assert.match(t.presetNote,/本次只套版式.*确认/);
  const renamed=await B.importFile(file(saved,'改名后的文件.json'));
  assert.equal(renamed.id,t.id);assert.equal(renamed.version,t.version);
  const revised=await B.importFile(file({...saved,draft:{...saved.draft,indent:2}}));
  assert.equal(revised.id,t.id);assert.notEqual(revised.version,t.version);
  // Same file, new row schema. Do not edit the shared catalog or its cached fields.
  try{
   globalThis.letterBatchCatalog={...C,list:()=>[{...base,version:base.version+'-revision'}]};
   const schema=await B.importFile(file(saved));
   assert.equal(schema.id,t.id);assert.notEqual(schema.version,t.version);
  }finally{globalThis.letterBatchCatalog=C}
  assert.deepEqual(t.fields.map(f=>f.key),base.fields.map(f=>f.key));
  assert.ok(t.fields.every(f=>!f.example));assert.equal(JSON.stringify(base),sample);
  const leak=/旧样|99999\.99|data:image|EXAMPLE-001/;
  assert.doesNotMatch(JSON.stringify(t),leak);
  const sheet=await parts(await letterBatchWorkbook.create(t));
  assert.doesNotMatch([...sheet.values()].join(''),/旧样|99999\.99|data:image|EXAMPLE-001|合成版式|新填单位/);
  assert.ok(sheet.get('xl/worksheets/sheet2.xml').includes(t.version));
  assert.doesNotMatch(sheet.get('xl/worksheets/sheet1.xml'),/<row r="2"/);
  const example=sheet.get('xl/worksheets/sheet3.xml').split('<row r="2"')[1];
  assert.ok(example);assert.doesNotMatch(example,/<t [^>]*>[^<]+</);
  const v={recordId:'0007',docNo:'测字〔2026〕7号',title:'关于复核的通知',issuer:'新填单位',dept:'新填部门',
   to:'新填收方',body:'本次金额 1025.80 元，结果待核。',date:'2026-11-20',closing:'请复核。',attachments:'新填清单'};
  const ready=C.prepare(base,v,v.docNo),before=JSON.stringify(ready);
  const {d,m}=B.prepare({...t,series:null},ready);
  assert.deepEqual(C.prepare(t,v,v.docNo),{d,m},'The registered catalog must apply the chosen style');
  assert.throws(()=>C.prepare({...t,version:'previous'},v,v.docNo),/版本/);
  assert.notEqual(d,ready.d);assert.notEqual(m,ready.m);assert.equal(JSON.stringify(ready),before);
  for(const key of ['title','body','issuer','dept','to','date','closing','attachments'])assert.equal(d[key],v[key]);
  assert.equal(m.no,v.docNo);assert.ok(d.showDate&&!d.embed&&!d.branding&&!d.marks&&!d.rows.length);
  assert.deepEqual(d.noticeLogos,{left:'none',right:'none'});
  assert.ok(!d.recordCode&&!d.effective&&!d.tableTitle);
  assert.equal(d.layout,'report');assert.equal(m.size,15.5);assert.equal(m.line,550);
  assert.equal(m.items.find(x=>x.field==='body').indent,1.5);
  assert.deepEqual(m.typography,source.typography);
  assert.doesNotMatch(JSON.stringify({d,m}),leak);
  const reopened=docs.prepare(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(reopened,{d,m});
  const docx=await parts(await write(m)),xml=docx.get('word/document.xml');
  assert.doesNotMatch([...docx.values()].join(''),leak);
  assert.ok(![...docx.keys()].some(key=>/^word\/(?:media|fonts|header)/.test(key)));
  for(const s of [v.title,v.to,v.body,v.docNo,v.issuer,v.dept,'2026年11月20日',v.attachments,'方正大标宋简体','方正仿宋_GBK'])
   assert.ok(xml.includes(s),s);
  assert.match(xml,/<w:pgSz w:w="11906" w:h="16838"/);
  assert.match(xml,/<w:pgMar w:top="1701" w:right="1106" w:bottom="1247" w:left="1474"/);
  assert.match(xml,/w:firstLine="465"/);assert.match(xml,/w:line="550"/);assert.match(xml,/<w:sz w:val="31"/);
  assert.match(docx.get('word/footer1.xml'),/ PAGE /);
  assert.throws(()=>B.prepare({...t,version:revised.version},ready),/版本/);
  assert.throws(()=>B.prepare({...t,preset:{...t.preset,issuer:'旧样单位'}},ready),/重新导入/);
  assert.throws(()=>B.prepare(t,{...ready,d:{...ready.d,kind:'公告'}}),/文稿/);
  await assert.rejects(B.importFile({size:2*1024*1024+1,text:()=>assert.fail('Read oversized file')}),/2 MB/);
  await assert.rejects(B.importFile(file(source)),/我的模板/);
  await assert.rejects(B.importFile(file({...saved,draft:{...saved.draft,indent:99}})),/验证/);
  await assert.rejects(B.importFile(file({...saved,['__proto__']:{issuer:'旧样单位'}})),/验证/);
  await assert.rejects(B.importFile(file({...saved,draft:{...saved.draft,layout:'table'}})),/结构/);
  console.log('PASS preset: real catalog, blank XLSX, DOCX styles + row values, reopened draft, rename and version guards');
  console.log(JSON.stringify({kind:t.title,mode:t.mode,fields:t.fields.length,examples:t.fields.filter(f=>f.example).length,
   paper:[m.geo.w,m.geo.h],margins:[m.geo.t,m.geo.r,m.geo.b,m.geo.l],points:m.size,line:m.line,
   firstLine:m.size*20*m.items.find(x=>x.field==='body').indent,pageStyle:m.pageStyle,typography:m.typography}));
 }
 check().catch(e=>{console.error(e);process.exitCode=1});
})();
