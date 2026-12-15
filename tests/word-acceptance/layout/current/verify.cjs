'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const file=name=>fs.readFileSync(path.join(__dirname,name));
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const dir=process.argv[2]||path.join(__dirname,'result');
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json')));
const a=read('before'),b=read('after');
assert(process.argv[3], '请指定生产代码的完整补丁路径');
assert.equal(sha(fs.readFileSync(process.argv[3])),'bdbebd41a084f222ebba81930c560423121a7cbf084905ce436ecfe6e4990a0f');
assert.equal(a.htmlSHA256,'9994d0ffe1626bd339d2de4ec1c2e56b4a6a12fc7c11618d73fda5ece30300da');
assert.equal(b.htmlSHA256,'1ae2cae4c635bc53610dd6c85dea6741d4c9e3e6fb17e9f1b4a2ab9f5b3578b7');
const pages=JSON.parse(file('input/reference.json')).pages.map(p=>p.text.normalize('NFC').replace(/\s/g,''));
const pre=pages.map(sha),post=[pre[0],sha(pages[1].replace('2026年12月17日','2026年12月18日'))];
assert.notEqual(pre[1],post[1]);
for(const r of [a,b]){
 assert.equal(r.draftSHA256,sha(file('input/letter.json')));
 assert.equal(r.reportSHA256,sha(file('input/reference.json')));
 assert.deepEqual(r.before,pre);assert.deepEqual(r.after,post);
 assert(r.synthetic&&!r.hostVerified&&!r.pdfKitCapture);
 assert.deepEqual(r.errors,[]);
 const c=r.checks;
 for(const k of ['clean','mixed','missing','footer','oldDate','newDate','noPages','blankFile','recovery']){
  assert.equal(c[k].inputSHA256,a.checks[k].inputSHA256);
  assert.deepEqual(c[k].preview,['clean','mixed','missing','footer'].includes(k)?pre:post);
 }
 for(const k of ['clean','newDate','recovery']){
  assert.equal(c[k].level,'good');assert.equal(c[k].warnings.length,0);
  assert.equal(c[k].rows.页码,'页底文字相符');
 }
 assert.equal(c.oldDate.inputSHA256,c.clean.inputSHA256);
 assert.equal(c.oldDate.level,'warn');assert.deepEqual(c.oldDate.opened,[2]);
 assert.match(c.oldDate.rows.首处差异,/预览「8日」，成品「7日」/);
 assert.equal(c.oldDate.rows.页码,'页底文字相符');
 assert(c.footer.warnings.some(line=>line.includes('页码未能在页底准确识别')));
 assert.equal(c.footer.level,'warn');assert.deepEqual(c.footer.opened,[2]);
 assert(!c.footer.rows.页码);
 for(const k of ['noPages','blankFile']){
  assert.equal(c[k].level,'error');assert.deepEqual(c[k].summaries,[]);
  assert.deepEqual(c[k].rows,{});assert.deepEqual(c[k].opened,[]);
 }
 assert.match(c.noPages.state,/没有完整、连续的物理页/);
 assert.equal(c.blankFile.inputSHA256,sha(''));
 assert.deepEqual(c.newDate,c.recovery);
}
for(const k of ['mixed','missing']){
 assert.equal(a.checks[k].level,'good');assert.deepEqual(a.checks[k].opened,[1]);
 const row=b.checks[k];
 assert.equal(row.level,'warn');assert.deepEqual(row.opened,[2]);
 assert.match(row.state,/逐页文字相符 · 字体待核 · 请看第 2 页/);
 assert.equal(row.summaries[0],'第 1 页　文字一致 · 字体记录未见异常');
 assert.equal(row.summaries[1],'第 2 页　文字一致 · '+(k==='mixed'?'字体待核':'字体待核（有未验行）'));
 assert.equal(row.rows.文字核对,'文字一致');
 assert.equal(row.rows.页码,'页底文字相符');
 assert.doesNotMatch(JSON.stringify(row),/缺字|已替换|第 9 个字/);
}
assert.match(b.checks.mixed.rows.首次混用,/第 9 条提取记录.*无法定位到具体字符/);
assert.match(b.checks.mixed.rows.混用情况,/1 行混用字体.*PingFangSC-Regular/);
assert(!b.checks.missing.rows.首次混用);
assert.match(b.checks.missing.rows.未验原因,/记录.*对齐/);
for(const k of ['oldDate','footer']){
 const row=b.checks[k];assert(!row.rows.混用情况&&!row.rows.未检出);
 assert.match(row.rows.未验原因,/对齐/);
}
console.log('PASS WORD-2 single synthetic letter: baseline vs patch, mixed, missing, signature date, footer, empty input and recovery. No Office host.');
