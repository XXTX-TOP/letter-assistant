'use strict';
// Isolated synthetic letter after a simulated desk has acknowledged a revision.
// The document producer is exactly the one shared by the desktop, in no-font
// mode and with a one-pixel test logo. No Office GUI or system fonts.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const letter=require('../src/letter.js'),makeDocx=require('../src/docx.js');
const panel=require('../src/peer-state.js');
function sample(){
 const {d}=letter.prepare({template:'november',org:'模拟测试单位',branch:'测试部门',to:'联测组',
  subject:'汇总意见复核',body:'甲方确认版本',date:'2026-01-02',closing:'请核对并回复。',
  stem:'DEMO',numberYear:'2025',numberMonth:'12',seq:'013',embed:false});
 return panel.wire(d);
}
function reopen(draft){
 // JSON is the editor's "Save Draft" payload. Match both desktop readers,
 // then check that a re-shared copy still has exactly the saved fields.
 const snapshot=JSON.stringify(draft);
 const read=letter.validateDraft(JSON.parse(snapshot));
 const shared=panel.wire(panel.check(read));
 assert.deepEqual(shared,draft);
 return shared;
}
async function render(draft){
 const saved=panel.check(draft);
 assert.equal(saved.embed,false);
 assert.equal(saved.org,'模拟测试单位');
 assert.equal(saved.stem,'DEMO');
 const {m}=letter.prepare(saved);
 const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
 const write=makeDocx(letter,{art:{logo:{type:'image/png',bytes:pixel}},
  footerXml:fs.readFileSync(require.resolve('../src/footer.xml'),'utf8')});
 const blob=await write(m);
 return Buffer.from(await blob.arrayBuffer());
}
if(process.argv[2]==='--sample')process.stdout.write(JSON.stringify(sample()));
else if(require.main===module){
 (async()=>{
  const draft=JSON.parse(fs.readFileSync(0,'utf8'));
  assert.equal(draft.version,1);
  const restored=reopen(draft);
  if(process.argv[2]==='--reopen')process.stdout.write(JSON.stringify(restored));
  else process.stdout.write(await render(restored));
 })().catch(()=>{console.error('Synthetic draft reopen or DOCX export failed');process.exitCode=1});
}
