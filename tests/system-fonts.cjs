'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');

// Measure the real default separately. The historical performance gate
// compares the same font workload across revisions, not two different jobs.
(async()=>{
 const [system,fixture]=process.argv.slice(2);
 const size=p=>fs.statSync(p).size;
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const issues=[],results=[[],[]];
  for(const idx of [0,1,1,0,0,1]){
   const page=await browser.newPage({offline:true,viewport:{width:1350,height:920}});
   page.on('request',r=>{if(/^https?:|^letterfont:/i.test(r.url()))issues.push('unexpected request')});
   page.on('pageerror',e=>issues.push(e.message));
   page.on('dialog',d=>{issues.push(d.type());return d.dismiss()});
   await page.goto(pathToFileURL(idx?fixture:system).href);
   await page.waitForSelector('.paper');
   const report=await page.evaluate(async()=>{
    await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame);
    const startup=Math.round(performance.now());
    const lines=Array.from({length:250},(_,i)=>String(i+1).padStart(4,'0')+'项请核实现场情况。');
    restore({subject:'关于现场核对的函',to:'示例收文单位',org:'示例单位',body:lines.join('\n')});
    const m=model();
    const start=performance.now(),file=await docx(m),elapsed=Math.round(performance.now()-start);
    const pkg=await wordArchive.open(new File([file],'sample.docx'));
    const names=pkg.paths.filter(n=>n.startsWith('word/fonts/'));
    return {startup,elapsed,bytes:file.size,count:names.length,embed:m.embed,hasTable:pkg.paths.includes('word/fontTable.xml'),
      pages:document.querySelectorAll('.paper').length,text:pkg.source,complete:lines.every(s=>pkg.source.includes(s))};
   });
   await page.close();
   assert.equal(report.embed,!!idx);assert.equal(report.hasTable,!!idx);assert.equal(report.count,idx?2:0);
   assert(report.complete&&report.pages>1);
   if(results[0].length)assert(report.text===results[0][0].text,'document content or page settings changed');
   results[idx].push(report);
  }
  assert.deepEqual(issues,[]);
  const median=(idx,key)=>results[idx].map(r=>r[key]).sort((a,b)=>a-b)[1];
  assert(size(system)<size(fixture)&&median(0,'bytes')<median(1,'bytes'));
  console.log('### 同提交离线实测 · 同一份 250 段合成函件，三次中位数');
  console.log('| 构建 | HTML 字节 | 就绪 ms | 预览页数 | 首次 Word ms | Word 字节 | 字体文件 |');
  console.log('|---|---:|---:|---:|---:|---:|---:|');
  for(const i of [0,1]){
   console.log('| '+[i?'字库对照组':'默认无字库',size(i?fixture:system),...['startup','pages','elapsed','bytes','count'].map(k=>median(i,k))].join(' | ')+' |');
  }
  console.log('两组 Word 主文档 XML 相同，实际分页仍取决于本机字体与排版软件。');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
