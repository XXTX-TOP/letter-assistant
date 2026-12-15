'use strict';
// Verify the receipts only. No engine, network or host is launched.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const sha=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
const base=process.argv[2]||path.join(__dirname,'result');
const input=file=>fs.readFileSync(path.join(__dirname,'input',file));
const draft=input('demo.json'),report=input('report.json');
const variants={mixed:['FangSong_GB2312','PingFangSC-Regular'],clean:['FangSong_GB2312'],missing:[]};
const stages={
 original:'65f89d2516a87edc756976c37ec7b56032cca025b5b006183b2a318d890ae966',
 first:'6dae8f2ae59e6551ce8676f4cd249670bf72083fccf57c759141d347298bea0f',
 detail:'8b9497f42fdce0ee729cccb257950231ef6cb2f10de16d74205a98835bc5de6c'};
const expectedPages=JSON.parse(report).pages.map(p=>sha(p.text.normalize('NFC').replace(/\s+/g,'')));
const collected={};
for(const [name,html] of Object.entries(stages)){
 const v=JSON.parse(fs.readFileSync(path.join(base,name+'.json')));
 collected[name]=v;
 assert.equal(name,v.mode);
 assert.equal(v.htmlSHA256,html);
 assert.equal(v.draftSHA256,sha(draft));
 assert.deepEqual(v.pagesSHA256,expectedPages);
 assert.equal(v.bodyParagraphs,28);
 assert(v.bodyUnchanged&&v.previewUnchanged&&!v.hostVerified&&!v.pdfKitCapture);
 assert.deepEqual(v.errors,[]);
 for(const [key,names] of Object.entries(variants)){
  const r=v.checks[key],fixture=JSON.parse(report);
  fixture.pages[1].lines[8].fonts=names;
  assert.equal(r.reportSHA256,sha(JSON.stringify(fixture)));
  assert.deepEqual(r.lineNames,names);
  const alert=name!=='original'&&key!=='clean';
  assert.deepEqual(r.autoOpened,[alert?2:1]);
  assert.equal(r.level,alert?'warn':'good');
  assert.equal(r.badge,alert?'warn':'done');
  assert.equal(r.warnings.length,alert?1:0);
  assert.match(r.state,/2 页 · 逐页文字相符/);
  if(alert)assert.match(r.state,/请看第 2 页/);
  assert(r.comparable[0].endsWith(key==='missing'?'可比正文 28 行':'可比正文 29 行'));
  if(name!=='detail'){
   assert.equal(r.summaries[1],'第 2 页　逐页文字相符');
   assert(!r.expandedPage2.some(([k])=>k.includes('字体')));
   continue;
  }
  const rows=Object.fromEntries(r.expandedPage2);
  assert.deepEqual(r.warnings,collected.first.checks[key].warnings);
  assert.deepEqual(r.comparable,collected.first.checks[key].comparable);
  assert.equal(r.summaries[0],'第 1 页　文字一致 · 字体记录未见异常');
  const expected={mixed:'字体待核',clean:'字体记录未见异常',missing:'字体待核（有未验行）'}[key];
  assert.equal(r.summaries[1],'第 2 页　文字一致 · '+expected);
  assert.equal(rows.文字核对,'文字一致');
  assert.equal(rows.字体核对,expected);
  assert.equal(r.state.includes('字体待核'),alert);
  assert.doesNotMatch(JSON.stringify(rows),/缺字|𠮷|U\+20BB7|已替换|第 9 个字/);
  if(key==='mixed'){
   assert.match(rows.混用情况,/1 行混用.*PingFangSC-Regular/);
   assert.match(rows.首次混用,/第 9 条提取记录.*无法定位到具体字符/);
  }else{
   assert(!rows.首次混用&&!rows.混用情况);
   if(key==='missing')assert.match(rows.未验原因,/记录.*对齐/);
   else assert(!rows.未验原因);
  }
 }
}
console.log('PASS: identical 2-page draft and reports, 3 snapshots, mixed/clean/missing, text and font details, no character claims. Host not tested.');
