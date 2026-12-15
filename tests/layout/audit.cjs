'use strict';
require('../hosted-only.cjs');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const python=process.platform==='win32'?'python':'python3';
const fixtures=JSON.parse(execFileSync(python,['-B','tests/layout/audit-fixture.py'],{encoding:'utf8'}));
const choice=k=>({name:'private-name.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 buffer:Buffer.from(fixtures[k],'base64')});
module.exports=async function(page,browser,command){
 // A complete ZIP produced without using the application writer.
 await page.evaluate(async files=>{
  const {audit}=letterWordTemplates;
  const check=(ok,why)=>{if(!ok)throw Error('Sending check: '+why)};
  const data=key=>Uint8Array.from(atob(files[key]),x=>x.charCodeAt(0));
  const review=key=>audit.inspect(new File([data(key)],'private-name.docx'));
  const safe=await review('clean'),flagged=await review('review'),partial=await review('partial');
  check(safe.evidence.state==='no_listed_markers','unexpected '+JSON.stringify(safe.notes));
  check(flagged.evidence.state==='review','expected review '+JSON.stringify(flagged.notes));
  const facts=flagged.evidence;
  check(!/private-|example\.invalid|\.docx|word\//.test(JSON.stringify(facts)),'private data in counters');
  const q=facts.counts;
  check(['comments','references','revisions','hidden','external','objects','embeddings'].every(k=>q[k]===1),JSON.stringify(q));
  check(facts.structure.linked===1&&facts.structure.linkedPictures===1,'real package references');
  check(facts.size.groups.reduce((s,v)=>s+v.bytes,facts.size.overhead)===data('review').length,'zip accounting');
  check(facts.size.groups.find(g=>g.key==='fonts').count===1,'font table is not a font');
  const sheet=flagged.sections[0];
  check(sheet.rows.some(t=>t.value.includes('PAGE × 1')),'actual footer reference');
  check(!audit.compare(sheet.box,'november').length,'production template');
  check(audit.compare({...sheet.box,footer:709},'november').map(d=>d.key).join()==='footer','footer is distinct from bottom');
  check(flagged.source(16).paragraphs[0].index===17,'on demand properties');
  check(partial.evidence.state==='partial'&&partial.evidence.counts.broken>0,'do not treat partial as zero');
  check(partial.sections[0].rows.some(r=>r.label==='奇偶页不同'&&r.value==='待核'),'settings unknown');
  const legacy=(await review('legacy')).evidence,compat=(await review('compat')).evidence;
  const unknown=(await review('unknown')).evidence,conflict=(await review('conflict')).evidence;
  check(legacy.state==='review'&&legacy.counts.obscured===2&&legacy.structure.pictures===3&&
   legacy.structure.linkedPictures===1,'hidden and zero-size legacy pictures, excluding text-box placeholder');
  check(compat.state==='review'&&compat.counts.obscured===1&&compat.structure.pictures===2&&
   compat.structure.linkedPictures===1,'do not double-count drawing branches or hidden markers');
  check(unknown.state==='partial'&&!unknown.counts.external&&!unknown.counts.broken,'unsupported source is unverified');
  check(conflict.state==='review'&&conflict.counts.revisions===2,'coauthor edits and compatibility fallback');
  check(!/private-|example\.invalid/.test(JSON.stringify([legacy,compat,unknown,conflict])),'legacy private data in counters');
  let rejected=false;
  try{await letterWordTemplates.prepare(new File([data('review')],'locked.docx'))}catch(_){rejected=true}
  check(rejected,'inventory-only objects must not be writable');
  // The production footer has both a DrawingML page counter and its VML fallback.
  const standard=await letterWordTemplates.prepare('工作联系函');
  const live=await audit.inspect(new File([standard.file],'standard.docx'));
  check(live.sections[0].rows.some(r=>r.label==='默认页脚'&&r.value==='本节指定，PAGE × 1、NUMPAGES × 1'),
   'native Word page counter and fallback '+JSON.stringify(live.sections[0].rows));
  const current=data('clean');
  const supported=Office.context.requirements.isSetSupported,host=Office.context.document;
  Office.context.requirements.isSetSupported=(k,v)=>['File','CompressedFile'].includes(k)?v==='1.1':supported(k,v);
  Office.FileType={Compressed:'compressed'};
  mock.reads=mock.closes=0;
  const ok=(cb,value)=>cb({status:'succeeded',value});
  host.getFileAsync=(type,opts,cb)=>{
   check(type==='compressed'&&opts.sliceSize<=4*1024*1024,'wrong snapshot type');
   mock.reads++;
   ok(cb,{sliceCount:2,size:current.length,getSliceAsync(i,done){
    const bytes=i===0?current.slice(0,23):current.slice(23);
    ok(done,{index:mock.badChunk?i+1:i,data:bytes,size:bytes.length});
   },closeAsync(done){mock.closes++;ok(done)}});
  };
  mock.badChunk=true;
  let refused=false;
  try{await wordSampler.docx(Office)}catch(_){refused=true}
  check(refused&&mock.closes===1,'invalid slice was accepted or not closed');
  mock.badChunk=false;
  const box=document.createElement('div');
  let running=true;
  const a=letterWordTemplates.auditView(box,{current:()=>wordSampler.docx(Office),waiting:()=>running});
  box.querySelector('.primary').click();
  await Promise.resolve();
  check(mock.reads===1&&box.textContent.includes('尚未同步'),'do not read a stale copy');
  a.reset();
 },fixtures);
 await command('letter_layout');
 await page.click('#hostAudit>summary');
 await page.click('#auditPanel .primary');
 await page.waitForSelector('#auditPanel .auditState');
 assert.equal(await page.getAttribute('#auditPanel .auditState','data-state'),'no_listed_markers');
 assert.deepEqual(await page.evaluate(()=>[mock.reads,mock.closes]),[2,2]);
 await page.selectOption('#auditPanel select','november');
 assert.match(await page.innerText('#auditPanel .auditCompare'),/纸张和边距一致/);
 await page.setInputFiles('#auditPanel .auditInput',choice('partial'));
 await page.waitForSelector('#auditPanel .auditState[data-state="partial"]');
 await page.click('#hostAudit>summary');
 await page.waitForFunction(()=>!document.querySelector('#auditPanel').childElementCount);
 await command('letter_edit');
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'offline-check-'));
 const file=path.join(dir,'Word-Check.html');
 const offline=await browser.newPage({offline:true,acceptDownloads:true,colorScheme:'dark',viewport:{width:360,height:740}});
 const faults=[];offline.setDefaultTimeout(6000);
 offline.on('request',r=>{if(/^https?:/i.test(r.url()))faults.push('network')});
 offline.on('pageerror',e=>faults.push(e.message));
 try{
  const v=require('../../.codex-plugin/plugin.json').version;
  const zip=path.join('dist','LetterAssistant-'+v+'-LayoutLab.zip');
  const html=execFileSync(python,['-I','-S','-c','import sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read("Word-Check.html"))',zip]);
  fs.writeFileSync(file,html);
  assert.doesNotMatch(html.toString(),/office\.js|fetch\(|getFileAsync|XMLHttpRequest|localStorage|indexedDB|\.postMessage\(|sendBeacon|WebSocket/);
  await offline.goto(require('node:url').pathToFileURL(file).href);
  const upload=k=>offline.setInputFiles('.auditInput',choice(k));
  await upload('review');await offline.waitForSelector('.auditState[data-state="review"]');
  assert.equal(await offline.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const [d]=await Promise.all([offline.waitForEvent('download'),offline.click('.auditSave')]);
  const json=fs.readFileSync(await d.path(),'utf8');
  assert.equal(JSON.parse(json).counts.hidden,1);
  assert.doesNotMatch(json,/private-|example\.invalid|\.docx|word\//);
  await offline.locator('summary').filter({hasText:'段落与样式来源'}).click();
  await offline.getByRole('button',{name:'下一组'}).click();
  assert.match(await offline.innerText('.auditResults'),/第 17–/);
  await upload('pair-same');
  await offline.waitForSelector('.auditState[data-state="no_listed_markers"]');
  const compare=async state=>{
   await offline.getByText('与原稿对比 · 文字和附图',{exact:true}).click();
   await offline.setInputFiles('.auditOriginal',choice('pair-before'));
   await offline.waitForSelector('.auditDelta [data-state="'+state+'"]');
   const msg=await offline.innerText('.auditDelta');
   assert.doesNotMatch(msg,/private-|[0-9a-f]{64}/);
   return msg;
  };
  assert.match(await compare('compared'),/已比对部分未见变化/);
  assert.equal(await offline.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await upload('pair-swap');
  await offline.waitForSelector('.auditState[data-state="no_listed_markers"]');
  const delta=await compare('changed');
  assert.match(delta,/发现 3 项变化/);
  assert.match(delta,/原稿中为第 2 张/);
  assert.match(delta,/原稿中为第 1 张/);
  assert.match(delta,/第 20 段图注文字变化/);
  await upload('pair-urgent');
  await offline.waitForSelector('.auditState[data-state="no_listed_markers"]');
  const symbols=await compare('changed');
  assert.match(symbols,/发现 1 项变化/);
  assert.match(symbols,/第 1 段/);
  assert.doesNotMatch(symbols,/F0FE|F0A3/i);
  await upload('pair-format');
  await offline.waitForSelector('.auditState[data-state="no_listed_markers"]');
  const formats=await compare('changed');
  assert.match(formats,/发现 3 项变化/);
  assert.match(formats,/第 2 段/);
  assert.match(formats,/段落样式/);
  assert.match(formats,/文字格式/);
  assert.match(formats,/页脚距边界变化/);
  await offline.click('.auditClear');
  assert.equal(await offline.locator('.auditResults').textContent(),'');
  assert.deepEqual(faults,[]);
 }finally{
  await offline.close();fs.rmSync(dir,{recursive:true,force:true});
 }
 console.log('Word snapshot, privacy markers, file weights, section rules, anonymised export, standalone offline page and handle release passed');
};
