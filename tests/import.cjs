// Real browser, offline. Build every input from synthetic text and the bundled logo.
// node tests/import.cjs dist/LetterAssistant.html msedge
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {execFileSync}=require('node:child_process');
const {render}=require('../src/engine.cjs');
(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'word-import-'));
 const file=name=>path.join(dir,name);
 const fixtures=action=>execFileSync(process.platform==='win32'?'python':'python3',['tests/word-fixtures.py',dir,action]);
 const browser=await chromium.launch({channel:process.argv[3]||'msedge'});
 try{
  const photo={url:'data:image/jpeg;base64,'+(await fs.readFile('src/logo.jpg')).toString('base64'),w:247,h:71};
  await render({subject:'原始标题',to:'示例单位',template:'november',numberYear:'2024',numberMonth:'2',seq:'8',date:'2025-11-20',
   signDate:'2025-11-21',level:'紧急',body:'一、核实情况\n请于2025年11月19日前完成,并报送情况。\n核对设备状态并完成下一阶段检验。',closing:'特此函达。',
   attachment:'情况清单',embed:false,blocks:[{problem:'原始问题',advice:'原始建议',pics:[photo,photo]},{kind:'photo',caption:'图片说明',pics:[photo]}]},dir);
  fixtures('make');
  const p=await browser.newPage({offline:true,viewport:{width:1280,height:870},acceptDownloads:true});
  p.setDefaultTimeout(9000);
  let accept=true;
  const errors=[],network=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  p.on('dialog',d=>accept?d.accept():d.dismiss());
  await p.goto(pathToFileURL(process.argv[2]).href);
  await p.waitForSelector('.paper');await p.evaluate(()=>document.fonts.ready);
  const open=async(name,id='#pickWord')=>{
   await p.setInputFiles(id,Array.isArray(name)?name.map(file):file(name));
   await p.waitForFunction(()=>!$('importWord').disabled);
  };
  const save=async name=>{
   const request=p.waitForEvent('download');
   await p.click('#saveWord');
   const d=await request;
   assert.match(d.suggestedFilename(),/-修订稿\.docx$/);
   await d.saveAs(file(name));
  };
  await p.fill('#subject','保留原草稿');
  await p.fill('#body','保留旧正文');
  // Remove exactly the first of two identical strings with different fonts.
  await open('selection.docx');
  const entry=p.locator('#sourceList .sourceField').filter({has:p.locator('textarea')}).first();
  await p.fill('#wordSearch','处理处理');
  const selectPart=async(start,end)=>{
   await entry.locator('textarea').evaluate((el,[a,b])=>{el.focus();el.setSelectionRange(a,b)},[start,end]);
   await entry.locator('.replaceSelected').click();
   await p.waitForSelector('#wordReplace[open]');
  };
  await selectPart(0,2);await p.fill('#wordAfter','');await p.click('#wordReplaceApply');
  assert.equal(await entry.locator('textarea').inputValue(),'处理✅');
  await selectPart(2,3);await p.fill('#wordAfter','🌱');await p.click('#wordReplaceApply');
  assert.equal(await entry.locator('textarea').inputValue(),'处理🌱');
  await save('selection-done.docx');
  await open('compressed.docx');
  await p.fill('#wordSearch','2025年11月21日');
  assert.equal(await p.locator('#sourceList textarea').count(),1);
  const sign=await entry.locator('textarea').inputValue(),dateAt=sign.indexOf('21日');
  assert(dateAt>=0);
  await selectPart(dateAt,dateAt+2);await p.fill('#wordAfter','22');await p.click('#wordReplaceApply');
  assert.equal(await p.innerText('#changedOnly'),'已改 1');
  await save('date-only.docx');
  await open('sample.docx');
  assert.ok(await p.isVisible('#wordPanel'));
  assert.equal(await p.locator('#wordPaper img').count(),1);
  assert.equal(await p.locator('#wordPaper td').count(),3);
  assert.equal(await p.locator('#sourceList textarea').count(),7);
  await save('same.docx');
  await p.click('#inspection summary');
  await p.selectOption('#reference','letter');
  assert.match(await p.innerText('#punctCount'),/2 段/);
  await p.click('#applyMarks');await p.click('#applyBody');
  assert.match(await p.innerText('#wordPaper'),/需要检查，/);
  assert.equal(await p.locator('#wordPaper .wp.changed').count(),2);
  await p.click('#inspection summary');
  await p.fill('textarea[placeholder="空白单元格"]','补充信息');
  await p.locator('#wordPaper td').last().click();
  await p.locator('#sourceList textarea:focus').fill('末格更新 & <核实>🌱\n下一行');
  assert.equal(await p.locator('#wordPaper td').last().textContent(),'末格更新 & <核实>🌱\n下一行');
  await p.click('#changedOnly');assert.equal(await p.locator('#sourceList textarea').count(),4);
  accept=false;await p.click('#backDraft');assert.ok(await p.isVisible('#wordPanel'));accept=true;
  await save('edited.docx');
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 连续');
  await p.locator('.sourceField').getByRole('button',{name:'还原这段',exact:true}).last().click();
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 未另存');
  assert.equal(await p.innerText('#changedOnly'),'已改 3');
  accept=false;await p.click('#backDraft');assert.ok(await p.isVisible('#wordPanel'));accept=true;
  await open('edited.docx');
  assert.equal(await p.innerText('#changedOnly'),'已改 0');
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 连续');
  assert.ok((await p.textContent('#wordPaper')).includes('末格更新 & <核实>🌱\n下一行'));
  await p.click('#backDraft');
  assert.equal(await p.inputValue('#subject'),'保留原草稿');
  assert.equal(await p.inputValue('#body'),'保留旧正文');
  await open(['compressed.docx','sample.docx','locked.docx']);
  await p.click('#batchCheck');
  await p.waitForFunction(()=>!$('batchCheck').disabled);
  assert.match(await p.innerText('#batchResults'),/2 份已检查.*1 份无法读取/);
  await p.selectOption('#batchFile','1');await p.waitForFunction(()=>$('sourceName').textContent==='sample.docx');
  await p.click('#inspection summary');await p.setInputFiles('#sampleFile',file('compressed.docx'));
  await p.waitForFunction(()=>$('reference').value==='other');
  assert.match(await p.innerText('#styleSummary'),/仿宋_GB2312.*14 磅/);
  await p.click('#rememberStyle');
  assert.equal(await p.inputValue('#reference'),'saved');
  const keys=await p.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem('bfwy.letter.bodyStyle.1'))).sort());
  assert.deepEqual(keys,['chars','font','indent','line','rule','size']);
  assert.equal(await p.innerText('#changedOnly'),'已改 0');
  await p.selectOption('#batchFile','0');await p.waitForFunction(()=>$('sourceName').textContent==='compressed.docx');
  await p.locator('#sourceList textarea').first().fill('主题：修订后标题');
  await p.click('[data-group="table"]');
  await p.fill('#wordSearch','原始问题');
  await p.locator('#sourceList textarea').fill('问题：补充问题');
  await save('letter-edited.docx');
  await p.fill('#wordSearch','补充问题');
  await p.click('#revertDoc');
  assert.ok((await p.innerText('#wordPaper')).includes('原始问题'));
  assert.equal(await p.innerText('#changedOnly'),'已改 0');
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 未另存');
  await p.click('#toForm');await p.waitForSelector('#entry');
  const fields=await p.evaluate(()=>[model().template,model().no,model().level,model().date,model().signDate,model().sync,
   model().blocks.map(b=>b.pics.length),model().blocks[1].caption,model().closing,model().attachment,model().subject]);
  assert.deepEqual(fields,['november','BFWY/HN-2024-02-008','紧急','2025-11-20','2025-11-21',false,[2,1],'图片说明','特此函达。','情况清单','原始标题']);
  await open('letter.docx','#load');
  assert.ok(await p.isVisible('#wordPanel'));
  const initial=await p.innerText('#wordPaper');
  for(const f of ['invalid','blocked','locked','external','oversize','declaration','unsafe-path','short','crc']){
   await open(f+'.docx');
   assert.equal(await p.innerText('#wordPaper'),initial);
   assert.equal(await p.innerText('#sourceName'),'letter.docx');
   assert.doesNotMatch(await p.innerText('#flash'),/已打开原稿/);
  }
  await p.setInputFiles('#pickWord',{name:'legacy.doc',mimeType:'application/msword',buffer:Buffer.from('test')});
  assert.match(await p.innerText('#flash'),/另存/);
  await p.click('#backDraft');
  await open(['locked.docx','sample.docx']);
  assert.equal(await p.innerText('#sourceName'),'sample.docx');
  await p.click('#inspection summary');await p.selectOption('#reference','saved');
  assert.match(await p.innerText('#styleSummary'),/仿宋_GB2312.*14 磅/);
  await p.click('#rememberStyle');
  assert.equal(await p.evaluate(()=>localStorage.getItem('bfwy.letter.bodyStyle.1')),null);
  await p.click('#backDraft');
  await open('text.md');
  assert.deepEqual(await p.evaluate(()=>[$('subject').value,$('to').value,$('body').value]),['新函标题','示例机构','一、检查\n请核对现场记录。']);
  // A drag must not navigate away from the app.
  const original=await fs.readFile(file('compressed.docx'));
  await p.evaluate(async base64=>{
   const data=new DataTransfer();
   data.items.add(new File([from64(base64)],'拖放.docx'));
   document.dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}));
  },original.toString('base64'));
  await p.waitForFunction(()=>$('sourceName').textContent==='拖放.docx');
  await p.click('#backDraft');
  for(const width of [860,768,390,1280]){
   await p.setViewportSize({width,height:800});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'viewport '+width);
  }
  const start=Date.now();await open('many.docx');
  const load=Date.now()-start;
  assert.equal(await p.locator('#wordPaper .wp').count(),2800);
  assert.equal(await p.locator('#sourceList textarea').count(),40);
  await p.fill('#wordSearch','第2799项');
  await p.locator('#sourceList textarea').fill('最末一段修订');
  assert.equal(await p.locator('#wordPaper .wp').last().textContent(),'最末一段修订');
  const samples=await p.evaluate(()=>{
   const field=$('sourceList').querySelector('textarea'),retained=$('wordPaper').firstElementChild;
   const last=$('wordPaper').lastElementChild.querySelector('[data-ref] span');
   const ms=[];
   for(let j=0;j<30;j++){
    const t=performance.now();field.value+='核';field.dispatchEvent(new Event('input',{bubbles:true}));
    if(retained!==$('wordPaper').firstElementChild)throw Error('redrew unrelated paragraphs');
    if(!last||!last.isConnected)throw Error('rebuilt the run after a text-only change');
    ms.push(performance.now()-t);
   }
   return ms.sort((a,b)=>a-b)[28];
  });
  assert.ok(load<8500&&samples<100,'import or edit latency');
  assert.equal(await p.innerText('#changedOnly'),'已改 1');
  await p.locator('.sourceField').getByRole('button',{name:'还原这段',exact:true}).click();
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 连续');
  assert.equal(await p.innerText('#changedOnly'),'已改 0');
  await p.click('#backDraft');
  assert.equal(await p.locator('#wordPaper .wp').count(),0);
  // Track actual URL ownership across successive documents, including the second open.
  const release=await p.evaluate(async base64=>{
   const create=URL.createObjectURL,revoke=URL.revokeObjectURL;
   const urls=new Set();
   let created=0;
   URL.createObjectURL=blob=>{const url=create.call(URL,blob);urls.add(url);created++;return url};
   URL.revokeObjectURL=url=>{revoke.call(URL,url);urls.delete(url)};
   const doc=new File([from64(base64)],'测试文档.docx');
   const started=performance.now();
   try{
    for(let i=0;i<100;i++){
     await importFiles([doc]);
     const images=[...$('wordPaper').querySelectorAll('img')].map(img=>img.src);
     if($('wordPanel').hidden||images.length!==4||urls.size!==2||images[0]===images[1]||
        !images.every(src=>urls.has(src))||images.slice(1).some(src=>src!==images[1]))throw Error('missing or mislinked photo in cycle '+i);
     $('backDraft').click();
     if(urls.size||$('wordPaper').children.length||$('sourceList').children.length)throw Error('released resources expected');
    }
    return [created,urls.size,Math.round(performance.now()-started)];
   }finally{URL.createObjectURL=create;URL.revokeObjectURL=revoke}
  },original.toString('base64'));
  // Each pass paints the logo and all three photo placements but owns only
  // two backing URLs. Each URL must be released before the next pass.
  assert.deepEqual(release.slice(0,2),[200,0]);
  console.log('100 opens and closes',release[2],'ms, released',release[0],'image URLs');
  assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  fixtures('check');
  console.log('Offline DOCX read/edit/reopen, media, merged cells, review, templates, draft and invalid inputs passed.');
  console.log('2800 paragraphs load',load,'ms, input handler P95',samples.toFixed(2),'ms');
 }finally{await browser.close();await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
