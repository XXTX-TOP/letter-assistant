// Single offline synthetic DOCX. Reuse the hosted Playwright/Chromium installation.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright-core');
const src=path.resolve(__dirname,'../../src');
(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,
  ...(process.env.CHROMIUM_FOR_TEST?{executablePath:process.env.CHROMIUM_FOR_TEST}:{})});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:false});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>errors.push(r.url()));
  await page.setContent('<!doctype html><html lang="zh"><body><div id="desk" hidden><div id="wordPaper"></div></div></body></html>');
  // Standalone host for wordView's observer. No active desk or draft is mounted.
  await page.evaluate(()=>{
   window.$=id=>document.getElementById(id);
   window.previewDeskWidth=desk=>desk.clientWidth;
  });
  const scripts=['layout','font-library','marks','letter','rectification','maintenance','request','daily',
   'contract-text','contract','resident','interview','assessment','forms','docx','vendor/inflate',
   'word-archive','word-style','word-forms','word-source','word-review','word-template',
   'reading/latin-copy','word-view','reading/styles','smart-format/source','smart-format/detect','smart-format/plan','smart-format/engine','reading/word-batch'];
  const json=name=>JSON.stringify(require(path.join(src,name+'.json')));
  for(const name of scripts){
   const content=require('node:fs').readFileSync(path.join(src,name+'.js'),'utf8')
    .replace("'%%PRINT_RULES%%'",()=>json('print-rules'))
    .replace("'%%WORD_FIELDS%%'",()=>json('word-fields'))
    .replace("'%%FACES%%'",()=>JSON.stringify(json('faces')));
   await page.addScriptTag({content});
  }
  await page.addStyleTag({path:path.join(src,'reading/styles.css')});
  await page.addStyleTag({path:path.join(src,'reading/word-batch.css')});
  assert.deepEqual(errors,[]);
  await page.evaluate(()=>letterStyles.open({name:'正文混排',latin:{body:'Arial'},grid:{rows:23,columns:null},
   profile:{body:{...letterSmartFormat.profile('office').body,font:'宋体',size:15,indent:600}},
   layout:{paper:'Letter',w:12240,h:15840,t:1234,b:1234,l:1000,r:1000}}));
  await page.click('#letterStylesPanel button[name=select]');
  assert.equal(await page.evaluate(()=>letterStyles.current().profile.body.size),15);
  await page.evaluate(async()=>{
   const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    type='application/vnd.openxmlformats-officedocument.wordprocessingml.';
   const relationships=items=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    items.map(([kind,target])=>'<Relationship Id="'+kind+'" Type="'+rel+'/'+kind+'" Target="'+target+'"/>').join('')+'</Relationships>';
   const p=(s,pr='')=>'<w:p>'+pr+'<w:r><w:rPr><w:b/><w:color w:val="AA0000"/></w:rPr><w:t>'+s+'</w:t></w:r></w:p>';
   // Simulate a previously styled copy, including its serialized namespaces.
   const style=letterStyles.current().profile.body;
   const styled=face=>{
    const markup=p('请各组按清单核对样本 ABC-001，按序登记并归还。')
     .replace('<w:p>','<w:p xmlns:w="'+w+'">')
     .replace('<w:b/>','<w:rFonts w:ascii="'+face+'" w:hAnsi="'+face+'"/><w:b/>');
    const node=new DOMParser().parseFromString(markup,'application/xml').documentElement;
    wordStyle.apply(node,style);
    return new XMLSerializer().serializeToString(node);
   };
   const old=styled('Calibri'),target=styled('Arial');
   const xml='<w:document xmlns:w="'+w+'" xmlns:r="'+rel+'"><w:body>'+p('关于核对样本的通知')+
    target+old+old+'<w:sectPr><w:headerReference w:type="default" r:id="header"/>'+
    '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>'+
    '<w:docGrid w:type="lines" w:linePitch="440"/></w:sectPr></w:body></w:document>';
   const pieces=[
    ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
     '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
     '<Default Extension="xml" ContentType="application/xml"/>'+
     '<Override PartName="/word/document.xml" ContentType="'+type+'document.main+xml"/>'+
     '<Override PartName="/word/header.xml" ContentType="'+type+'header+xml"/></Types>'],
    ['_rels/.rels',relationships([['officeDocument','word/document.xml']])],
    ['word/_rels/document.xml.rels',relationships([['header','header.xml']])],
    ['word/header.xml','<w:hdr xmlns:w="'+w+'">'+p('合成页眉')+'</w:hdr>'],
    ['word/document.xml',xml]
   ];
   const original=new File([await makeDocx({},{}).packParts(pieces)],'格式复核.docx');
   const at=xml.lastIndexOf(old);
   window.fixture={original,xml,expected:xml.slice(0,at)+target+xml.slice(at+old.length),requests:[]};
   window.download=(blob,name)=>{fixture.requests.push({blob,name});return true};
   letterWordBatch.open();
   const input=document.querySelector('#letterWordBatch input[type=file]');
   const transfer=new DataTransfer();transfer.items.add(original);input.files=transfer.files;
   input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  const dlg=page.locator('#letterWordBatch');
  const click=name=>dlg.getByRole('button',{name,exact:true}).click();
  const box=i=>dlg.getByRole('checkbox',{name:'第 '+i+' 段',exact:true});
  async function ready(){
   await dlg.locator('header button:last-of-type:enabled').waitFor();
   assert.deepEqual(errors,[]);
   return dlg.locator('.wb-error').allTextContents();
  }
  assert.deepEqual(await ready(),[]);
  assert.equal(await dlg.locator('select').inputValue(),'current');
  assert.equal(await dlg.locator('input:checked').count(),0);
  await box(2).check();
  await click('核对所选');
  await click('确认生成 1 份副本');
  assert.match((await ready()).join(''),/已符合规则/);
  assert.equal(await dlg.getByRole('button',{name:'另存副本'}).count(),0);
  await box(2).uncheck();
  await box(4).check();
  await click('核对所选');
  assert.equal(await dlg.locator('.wb-row').count(),1);
  assert.match(await dlg.locator('.wb-after').innerText(),/西文 Arial/);
  await click('返回选段');
  assert(await box(4).isChecked());
  assert(!(await box(3).isChecked()));
  await click('核对所选');
  await click('确认生成 1 份副本');
  assert.deepEqual(await ready(),[],'仅西文字体有差异时仍应生成副本');
  await click('另存副本');
  assert.deepEqual(await ready(),[]);
  const report=await page.evaluate(async()=>{
   const {original,xml,expected,requests}=fixture;
   const src=await wordSource.open(original),{blob,name}=requests[0];
   const out=await wordSource.open(new File([blob],name));
   return {count:requests.length,name,original:src.pkg.source===xml,onlySelected:out.pkg.source===expected,
    header:src.pkg.xml('word/header.xml').isEqualNode(out.pkg.xml('word/header.xml'))};
  });
  assert.deepEqual(report,{count:1,name:'格式复核-套版副本-1.docx',original:true,onlySelected:true,header:true});
  assert.deepEqual(errors,[]);
  console.log('PASS one DOCX: identical blocked, Latin-only edit on selected paragraph 4, original and other XML preserved');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
