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
  await p.goto(pathToFileURL(process.argv[2]).href+'#editor');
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
  // Independent virtual issuer IDs and dates. The filename can encode a
  // sequence only (own export naming) or a full literal document number.
  // A body date or digits in a general title are not treated as a number.
  const idDir=file('identity-fixture');await fs.mkdir(idDir);
  await render({subject:'虚构资料核对函',to:'虚构接收机构',org:'虚构甲单位',branch:'虚构乙部门',
   stem:'XXDEMO',numberYear:'2027',numberMonth:'1',seq:'007',date:'2027-02-03',
   signDate:'2027-02-04',sync:false,embed:false,body:'请核对虚构样本记录。'},idDir,{portable:true});
  const originalIdentity=await fs.readFile(path.join(idDir,'letter.docx'));
  const numberIssue='[data-word-issue-code="letter-filename-number-mismatch"]';
  const dateIssue='[data-word-issue-code="letter-issue-sign-date-mismatch"]';
  const importIdentity=async name=>{
   await p.setInputFiles('#pickWord',{name,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:originalIdentity});
   await p.waitForFunction(n=>$('sourceName').textContent===n&&!$('importWord').disabled,name);
  };
  await importIdentity('20270203-008-虚构资料核对函.docx');
  assert(await p.locator('#inspection').evaluate(el=>el.open));
  assert.match(await p.innerText(numberIssue),/008.*007/);
  assert.match(await p.innerText(dateIssue),/2027-02-03.*2027-02-04/);
  assert.equal(await p.innerText('#changedOnly'),'已改 0');
  assert.match(await p.innerText('#wordPaper'),/XXDEMO-2027-01-007/);
  await importIdentity('20270203-007-虚构资料核对函.docx');
  assert.equal(await p.locator(numberIssue).count(),0,'filename date month is not number month');
  assert.equal(await p.locator(dateIssue).count(),1);
  await importIdentity('XXDEMO-2027-02-007-虚构资料核对函.docx');
  assert.match(await p.innerText(numberIssue),/XXDEMO-2027-02-007.*XXDEMO-2027-01-007/);
  await importIdentity('虚构资料20270203-008室.docx');
  assert.equal(await p.locator(numberIssue).count(),0);
  assert.equal(await p.evaluate(()=>{
   const code=wordSource.letterMeta('文件编号：XXDEMO-2027-01-007 发文日期：2027年2月3日');
   const evaluate=(name,metadata=code,sign='2027-02-03',repeated=new Set())=>
    wordReview.identityIssues({file:{name},repeated},metadata,sign).map(i=>i.code);
   return [
    evaluate('XXDEMO-2027-01-007-虚构资料.docx').length,
    evaluate('20270230-008-虚构资料.docx').length,
    evaluate('20270203-008-虚构资料.docx',{...code,code:null}).length,
    evaluate('20270203-008-虚构资料.docx',code,'2027-02-04',new Set([1])).length,
   ].every(x=>x===0);
  }),true,'ambiguous/malformed/missing metadata not asserted as mismatch');
  await p.click('#backDraft');
  console.log('Imported synthetic letter identity consistency: explicit filename number and issue/sign date, no mutation, ambiguous names ignored PASS');
  // An unopened media part is never fetched by the reader. The saved
  // document must nevertheless retain every unchanged local ZIP record.
  await p.evaluate(()=>{
   const node=document.createElement('input');node.type='file';node.id='rangesSource';node.hidden=true;
   document.body.append(node);
  });
  await p.setInputFiles('#rangesSource',file('ranges.docx'));
  const originalDownload=p.waitForEvent('download');
  const stats=await p.evaluate(async()=>{
   const source=$('rangesSource').files[0];
   let touched=0,stale=false;
   const input={name:source.name,size:source.size,arrayBuffer(){throw Error('read whole file')},
    slice(a,b){
     const part=source.slice(a,b);
     if(stale)return new Blob([new Uint8Array(b-a)]);
     if(part.size<source.size/2)touched+=part.size;
     return part;
    }};
   const m=await wordSource.open(input);
   const open={...m.pkg.stats};
   // Same package without the maximum-length comment. The initial directory
   // probe should fit in one small read, including the normal EOCD.
   const normal=new File([source.slice(0,source.size-65537),new Uint8Array(2)],'ordinary.docx');
   const standard=await wordArchive.open(normal);
   if(!standard.stats.partial||standard.stats.bytes>=open.bytes-45000||standard.source!==m.pkg.source)
    throw Error('ordinary ZIP overread or different contents: '+JSON.stringify(standard.stats));
   const pic=m.media.find(e=>e.path);
   const [a,b]=await Promise.all([wordLetter.image(m,pic),wordLetter.image(m,pic)]);
   if(!a||a!==b)throw Error('image load was not shared');
   m.fields[0].value='分段读取后的修订';
   const revised=await wordSource.save(m);
   const again=await wordSource.open(new File([revised],'reopened.docx'));
   const field=again.fields.find(f=>f.base==='分段读取后的修订');
   if(!field||again.pkg.original)throw Error('reopen should use ranges');
   // Converting a large original patches two non-adjacent ZIP members.
   // Filling must restore the document type and preserve the rest of the ZIP.
   wordTemplate.mark(again,[{t:field,a:0,b:field.value.length,name:'区域',old:field.value}]);
   const dotx=new File([await wordSource.save(again,{template:true})],'复核.dotx');
   const design=await wordSource.open(dotx),plan=wordTemplate.inspect(design);
   if(!design.pkg.template||!design.pkg.stats.partial||plan.names.get('区域')?.length!==1)throw Error('partial DOTX');
   wordTemplate.fill(plan,new Map([['区域','复核区域']]));
   const copy=await wordSource.open(new File([await wordSource.save(design)],'复核.docx'));
   if(copy.pkg.template||!copy.fields.some(f=>f.base==='复核区域')||wordTemplate.inspect(copy).count)throw Error('filled DOCX');
   if((await copy.pkg.resource('word/media/spare.jpeg')).length!==3*1024*1024)throw Error('lost media');
   // Opting into library storage validates the very same buffer delivered
   // to IndexedDB. Any second read could load a newer file after confirmation.
   let original;
   const stored=await wordSource.open({name:dotx.name,size:dotx.size,
    slice(){throw Error('library read should be atomic')},
    async arrayBuffer(){if(original)throw Error('library read twice');return original=await dotx.arrayBuffer()}
   },{snapshot:true});
   if(!original||stored.pkg.original!==original||wordTemplate.inspect(stored).count!==1)throw Error('stored original');
   stale=true;
   let stopped=false;
   try{await wordSource.save(m)}catch(e){stopped=/原文件/.test(e.message)}
   if(!stopped)throw Error('source change not detected');
   download(revised,'ranges-revised.docx');
   for(const model of [m,again,design,copy,stored])wordLetter.release(model);
   return {open,touched};
  });
  await (await originalDownload).saveAs(file('ranges-revised.docx'));
  assert.ok(stats.open.partial&&stats.open.bytes<stats.open.size*.1&&stats.touched<stats.open.size*.2);
  console.log('DOCX initial range reads',stats.open.reads,stats.open.bytes,'of',stats.open.size);
  // Reproduce the earlier Word-style PR through the actual desktop
  // import UI, then inspect the exported OOXML in Python.
  await open('layout-target.docx');
  await p.click('#inspection summary');
  await p.setInputFiles('#sampleFile',file('layout-reference.docx'));
  await p.waitForFunction(()=>$('reference').value==='other');
  const expectedStyle={font:'仿宋_GB2312',size:14,line:520,rule:'exact',indent:560,chars:'',
   align:'both',before:120,after:80,keepNext:false,keepLines:true,widow:false};
  assert.match(await p.innerText('#styleSummary'),/两端对齐.*段前 6 磅.*段后 4 磅.*与下段同页 关闭.*段中不分页 启用.*孤行控制 关闭/);
  const isolated=await p.evaluate(style=>{
   const legacy=wordReview.styleSample({font:style.font,size:style.size,line:style.line,rule:style.rule,indent:style.indent,chars:style.chars});
   const safe=wordReview.styleSample({...style,unexpected:'not saved'});
   const invalid=[{before:-1},{after:null},{align:'invalid'},{keepNext:0},{widow:'false'}]
    .every(change=>wordReview.styleSample({...style,...change})===null);
   return {legacy,safe,invalid};
  },expectedStyle);
  assert.deepEqual(Object.keys(isolated.legacy.style).sort(),['chars','font','indent','line','rule','size']);
  assert.deepEqual(isolated.safe.style,expectedStyle);
  assert.equal(isolated.invalid,true);
  await p.click('#rememberStyle');
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('bfwy.letter.bodyStyle.1'))),expectedStyle);
  await p.click('#applyBody');
  const paragraphs=p.locator('#wordPaper .wp');
  assert.equal(await paragraphs.nth(1).evaluate(el=>el.style.textAlign),'justify');
  assert.equal(await paragraphs.nth(1).evaluate(el=>el.style.paddingTop),'6pt');
  assert.equal(await paragraphs.nth(1).evaluate(el=>el.style.paddingBottom),'4pt');
  assert.ok(await p.isDisabled('#applyBody'),'explicit style must compare equal after apply');
  await save('layout-revised.docx');
  await p.click('#rememberStyle'); // remove only the test favorite
  await p.click('#backDraft');
  await p.fill('#subject','保留原草稿');
  await p.fill('#body','保留旧正文');
  // Only one ordinary photo is independently replaceable. The letterhead,
  // duplicate references (including a header alias), crop and seal stay inert.
  await open('photos.docx');
  const chosen=p.locator('#wordPaper .choosePhoto');
  assert.equal(await chosen.count(),1);
  await chosen.scrollIntoViewIfNeeded();
  await p.waitForFunction(()=>$('wordPaper').querySelector('.choosePhoto')?.naturalWidth===80);
  const choose=async name=>{
   const chooser=p.waitForEvent('filechooser');
   await chosen.click();await (await chooser).setFiles(file(name));
   await p.waitForFunction(()=>!wordSession.busy||$('photoCompare').open);
  };
  await choose('portrait.png');
  assert.match(await p.innerText('#flash'),/宽高比/);
  assert.equal(await p.innerText('#changedOnly'),'已改 0');
  await choose('replacement.png');
  assert.ok(await p.isDisabled('#photoApply'));
  await p.click('#photoCancel');
  assert.equal(await p.innerText('#changedOnly'),'已改 0');
  await choose('replacement.png');
  await p.check('#photoConfirm');await p.click('#photoApply');
  assert.equal(await p.innerText('#changedOnly'),'已改 1');
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 未另存');
  await save('photo-only.docx');
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 连续');
  await p.click('#wordCompare');
  const changes=p.locator('#changeRows li');
  assert.equal(await changes.count(),1);
  assert.deepEqual(await changes.locator('img').evaluateAll(async imgs=>{
   await Promise.all(imgs.map(img=>img.decode()));return imgs.map(img=>img.naturalWidth);
  }),[80,160]);
  await p.click('#changeClose');
  assert.equal(await changes.count(),0);
  await p.click('#restorePhoto');
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 未另存');
  await save('photo-reverted.docx');
  await open('photo-only.docx');
  await chosen.scrollIntoViewIfNeeded();
  await p.waitForFunction(()=>$('wordPaper').querySelector('.choosePhoto')?.naturalWidth===160);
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
  // Same text, different retained run. This must prompt before closing.
  await save('selection-first.docx');
  await entry.locator('button').filter({hasText:'还原这段'}).click();
  await selectPart(2,4);await p.fill('#wordAfter','');await p.click('#wordReplaceApply');
  assert.equal(await entry.locator('textarea').inputValue(),'处理✅');
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 未另存');
  accept=false;await p.click('#backDraft');assert.ok(await p.isVisible('#wordPanel'));accept=true;
  await p.click('#wordReplaceUndo');
  await selectPart(0,2);await p.fill('#wordAfter','');await p.click('#wordReplaceApply');
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 连续');
  await selectPart(2,3);await p.fill('#wordAfter','🌱');await p.click('#wordReplaceApply');
  assert.equal(await entry.locator('textarea').inputValue(),'处理🌱');
  await save('selection-done.docx');
  // A filtered-out field can be located without a text search, even after
  // deletion of its first repeated word. UTF-16 ranges include the emoji.
  await p.fill('#wordSearch','不存在的文字');
  await p.click('#wordCompare');
  assert.equal(await changes.count(),2);
  assert.match(await changes.first().innerText(),/原文第 1 字起/);
  assert.deepEqual(await changes.last().locator('mark').allTextContents(),['✅','🌱']);
  await changes.last().getByRole('button',{name:'定位'}).click();
  assert.deepEqual(await p.locator('#sourceList textarea:focus').evaluate(el=>[el.selectionStart,el.selectionEnd]),[2,4]);
  await p.click('#wordCompare');
  const undoOne=changes.first().getByRole('button',{name:'还原此处'});
  accept=false;await undoOne.click();accept=true;
  assert.equal(await changes.count(),2);
  await undoOne.click();
  assert.equal(await changes.count(),1);
  assert.deepEqual(await changes.first().locator('mark').allTextContents(),['✅','🌱']);
  await p.click('#changeClose');
  assert.equal(await p.innerText('#wordLabel'),'原稿 · 未另存');
  await save('selection-partial.docx');
  await open('compressed.docx');
  await p.fill('#wordSearch','2025年11月21日');
  assert.equal(await p.locator('#sourceList textarea').count(),1);
  const sign=await entry.locator('textarea').inputValue(),dateAt=sign.indexOf('21日');
  assert(dateAt>=0);
  await selectPart(dateAt,dateAt+2);await p.fill('#wordAfter','22');await p.click('#wordReplaceApply');
  assert.equal(await p.innerText('#changedOnly'),'已改 1');
  await save('date-only.docx');
  await open('relative.docx');
  assert.equal(await p.innerText('#sourceName'),'relative.docx');
  assert.equal(await p.locator('#wordPaper img').count(),4);
  await p.fill('#wordSearch','2025年11月21日');
  const relativeSign=await entry.locator('textarea').inputValue(),relativeAt=relativeSign.indexOf('21日');
  assert(relativeAt>=0); await selectPart(relativeAt,relativeAt+2);
  await p.fill('#wordAfter','22'); await p.click('#wordReplaceApply');
  await save('relative-revised.docx');
  // Two identical dates in one run with a photo between them. Edit just
  // the first date; a shorter date must leave the following photo in place.
  await p.setInputFiles('#rangesSource',file('compressed.docx'));
  await p.evaluate(async()=>{
   const pkg=await wordArchive.open($('rangesSource').files[0]);
   const date='2025年11月21日',next='2025年11月2日';
   const drawing=pkg.source.match(/<w:drawing>[\s\S]*?<\/w:drawing>/g)[1];
   const xml=pkg.source.replace(drawing,'').replace(date+'</w:t>',date+'</w:t>'+drawing+'<w:t>'+date+'</w:t>');
   const reopen=async blob=>wordSource.open(new File([blob],'inline.docx'));
   const model=await reopen(await pkg.write(xml,()=>{}));
   const [first,last]=model.fields.filter(f=>f.value===date);
   if(first.p!==last.p||first.p.pictures().length!==1)throw Error('inline date fixture');
   wordSource.editText(first,next,[date.indexOf('21'),date.indexOf('日')]);
   const revised=await reopen(await wordSource.save(model));
   const parts=revised.paras[first.p.index].parts;
   if(parts.at(-3).value!==next||parts.at(-2).path!==first.p.pictures()[0].path||parts.at(-1).value!==date)
    throw Error('inline picture or unselected date changed');
   // Both corruptions retain all paragraph text and the same picture count.
   for(const mode of ['move','relink']){
    const write=(text,verify)=>{
     const doc=new DOMParser().parseFromString(text,'application/xml');
     const image=wordStyle.all(wordStyle.all(doc,'p')[first.p.index],'drawing')[0];
     if(mode==='move')image.parentNode.append(image);
     else image.getElementsByTagNameNS('*','blip')[0].setAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','r:embed','rId4');
     verify(doc);
    };
    let stopped=false;
    try{await wordSource.save({...model,pkg:{...model.pkg,write}})}catch(e){stopped=/图片不一致/.test(e.message)}
    if(!stopped)throw Error('undetected inline photo change: '+mode);
   }
  });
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
  await p.click('#wordCompare');
  assert.match(await p.innerText('#changeRows'),/段落样式/);
  assert.match(await p.innerText('#changeRows'),/需要检查，/);
  await p.click('#changeClose');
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
  await p.click('#inspection summary');
  const sample={format:'letter-body-style/1',style:{font:'宋体',size:12,line:460,rule:'exact',indent:480,chars:''}};
  await p.setInputFiles('#sampleFile',{name:'Word正文样式.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(sample))});
  await p.waitForFunction(()=>$('reference').value==='other');
  assert.match(await p.innerText('#styleSummary'),/宋体.*12 磅/);
  assert.equal(await p.innerText('#changedOnly'),'已改 0');
  await p.selectOption('#reference','own');
  await p.setInputFiles('#sampleFile',file('compressed.docx'));
  await p.waitForFunction(()=>$('reference').value==='other');
  assert.match(await p.innerText('#styleSummary'),/仿宋_GB2312.*14 磅/);
  await p.click('#rememberStyle');
  assert.equal(await p.inputValue('#reference'),'saved');
  const keys=await p.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem('bfwy.letter.bodyStyle.1'))).sort());
  // Known optional paragraph properties may now accompany old six-field samples.
  assert.ok(['chars','font','indent','line','rule','size'].every(key=>keys.includes(key)));
  assert.ok(keys.every(key=>['chars','font','indent','line','rule','size','align','before','after','keepNext','keepLines','widow'].includes(key)));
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
  for(const f of ['invalid','blocked','locked','external','oversize','declaration','unsafe-path','short','crc','opc-escape','opc-percent','opc-scheme']){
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
  // Re-filter this exact edit, with and without the changed-only scope.
  // The literal Han/digit path must never reuse stale original values.
  const edited=p.locator('#sourceList textarea');
  await edited.fill('新章第31项 AK-01 Pump 𠮷 İST');
  await p.fill('#wordSearch',' 新章第31项 ');await p.click('#changedOnly');
  for(const q of ['第2799项','新章','ak-01',' pump ','𠮷','i\u0307st']){
   await p.fill('#wordSearch',q);
   assert.equal(await edited.count(),q==='第2799项'?0:1,q);
  }
  await p.click('#changedOnly');
  await p.fill('#wordSearch','新章第31项');
  assert.equal(await edited.inputValue(),'新章第31项 AK-01 Pump 𠮷 İST');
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
     if($('wordPanel').hidden||!$('wordPaper').querySelector('img'))throw Error('open cycle '+i);
     for(const img of $('wordPaper').querySelectorAll('img')){
      if(img.hasAttribute('src'))continue;
      img.scrollIntoView({block:'center'});
      for(let f=0;!img.hasAttribute('src')&&f<60;f++)await new Promise(requestAnimationFrame);
      if(!img.hasAttribute('src'))throw Error('missing deferred image '+i);
     }
     const images=[...$('wordPaper').querySelectorAll('img')].map(img=>img.src);
     if($('wordPanel').hidden||images.length!==4||urls.size!==2||images[0]===images[1]||
        !images.every(src=>urls.has(src))||images.slice(1).some(src=>src!==images[1]))throw Error('missing or mislinked photo in cycle '+i);
     $('backDraft').click();
     if(urls.size||$('wordPaper').children.length||$('sourceList').children.length)throw Error('released resources expected');
    }
    // Close before the next IntersectionObserver notification.
    await importFiles([doc]);$('backDraft').click();
    await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
    if(urls.size)throw Error('deferred image survived close');
    return [created,urls.size,Math.round(performance.now()-started)];
   }finally{URL.createObjectURL=create;URL.revokeObjectURL=revoke}
  },original.toString('base64'));
  // Four placements. One independent logo and three photos sharing the
  // same source. Opening a file must create and release exactly two URLs.
  assert.deepEqual(release.slice(0,2),[200,0]);
  console.log('100 opens and closes',release[2],'ms, released',release[0],'image URLs');
  assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  fixtures('check');
  console.log('Offline DOCX read/edit/reopen, media, merged cells, review, templates, draft and invalid inputs passed.');
  console.log('2800 paragraphs load',load,'ms, input handler P95',samples.toFixed(2),'ms');
 }finally{await browser.close();await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
