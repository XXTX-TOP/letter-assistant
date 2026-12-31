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
  await page.setContent('<!doctype html><html lang="zh"><body></body></html>');
  const scripts=['layout','font-library','marks','letter','rectification','maintenance','request','daily',
   'contract-text','contract','resident','interview','assessment','forms','docx','vendor/inflate',
   'word-archive','word-style','word-forms','word-source','word-review','word-template',
   'smart-format/source','smart-format/detect','smart-format/plan','smart-format/engine','reading/word-batch'];
  const json=name=>JSON.stringify(require(path.join(src,name+'.json')));
  for(const name of scripts){
   const content=require('node:fs').readFileSync(path.join(src,name+'.js'),'utf8')
    .replace("'%%PRINT_RULES%%'",()=>json('print-rules'))
    .replace("'%%WORD_FIELDS%%'",()=>json('word-fields'))
    .replace("'%%FACES%%'",()=>JSON.stringify(json('faces')));
   await page.addScriptTag({content});
  }
  await page.addStyleTag({path:path.join(src,'reading/word-batch.css')});
  assert.deepEqual(errors,[]);
  await page.evaluate(async()=>{
   const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    type='application/vnd.openxmlformats-officedocument.wordprocessingml.';
   const relationships=items=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    items.map(([kind,target])=>'<Relationship Id="'+kind+'" Type="'+rel+'/'+kind+'" Target="'+target+'"/>').join('')+'</Relationships>';
   const p=(s,pr='')=>'<w:p>'+pr+'<w:r><w:rPr><w:b/><w:color w:val="AA0000"/></w:rPr><w:t>'+s+'</w:t></w:r></w:p>';
   const same=p('请各组核对样本清单，按序登记并归还。');
   const png=from64(document.createElement('canvas').toDataURL());
   const pieces=[
    ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
     '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
     '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'+
     ['document','header','footer','numbering'].map(k=>'<Override PartName="/word/'+k+'.xml" ContentType="'+type+
      (k==='document'?'document.main':k)+'+xml"/>').join('')+'</Types>'],
    ['_rels/.rels',relationships([['officeDocument','word/document.xml']])],
    ['word/_rels/document.xml.rels',relationships([['header','header.xml'],['footer','footer.xml'],['image','media/test.png'],['numbering','numbering.xml']])],
    ['word/header.xml','<w:hdr xmlns:w="'+w+'">'+p('合成页眉')+'</w:hdr>'],
    ['word/footer.xml','<w:ftr xmlns:w="'+w+'">'+p('合成页脚')+'</w:ftr>'],
    ['word/numbering.xml','<w:numbering xmlns:w="'+w+'"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>'],
    ['word/media/test.png',png],
    ['word/document.xml','<w:document xmlns:w="'+w+'" xmlns:r="'+rel+'"><w:body>'+
     p('关于核对样本的通知')+same+same+
     p('编号项目保留。','<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>')+
     '<w:tbl><w:tblGrid><w:gridCol w:w="3500"/></w:tblGrid><w:tr><w:tc>'+p('表内原文')+'</w:tc></w:tr></w:tbl>'+
     '<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">'+
     '<wp:extent cx="120000" cy="120000"/><wp:docPr id="1" name="图"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'+
     '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
     '<pic:blipFill><a:blip r:embed="image"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'+
     '<w:sectPr><w:headerReference w:type="default" r:id="header"/><w:footerReference w:type="default" r:id="footer"/></w:sectPr></w:body></w:document>']
   ];
   const blob=await makeDocx({},{}).packParts(pieces);
   const original=new File([blob],'检查样稿.docx');
   window.fixture={original,requests:[]};
   window.download=(blob,name)=>{fixture.requests.push({blob,name});return fixture.requests.length>1};
   letterWordBatch.open();
   const input=document.querySelector('#letterWordBatch input[type=file]');
   const transfer=new DataTransfer();transfer.items.add(original);input.files=transfer.files;
   input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  const dlg=page.locator('#letterWordBatch');
  const click=name=>dlg.getByRole('button',{name,exact:true}).click();
  async function ready(){
   await dlg.locator('header button:last-of-type:enabled').waitFor();
   assert.deepEqual(errors,[]);
   return dlg.locator('.wb-error').allTextContents();
  }
  assert.deepEqual(await ready(),[]);
  const boxes=dlg.locator('input[type=checkbox]');
  assert.equal(await boxes.count(),6);
  assert.equal(await dlg.locator('input:checked').count(),0);
  assert(await dlg.getByText('核对所选').isDisabled());
  for(const i of [3,4,5])assert(await boxes.nth(i).isDisabled());
  assert(await boxes.nth(1).isEnabled());
  await boxes.nth(2).check();
  await click('核对所选');
  assert.equal(await boxes.count(),1);
  assert.equal(await dlg.locator('.wb-sample').textContent(),'请各组核对样本清单，按序登记并归还。');
  assert.equal(await boxes.first().getAttribute('aria-label'),'第 3 段');
  await click('返回选段');
  assert(await boxes.nth(2).isChecked());
  await click('核对所选');
  // A false success with the right count and unchanged source must not reach download.
  await page.evaluate(()=>{
   fixture.engine=letterSmartFormat;
   window.letterSmartFormat={...fixture.engine,output:async()=>({count:1,blob:fixture.original,name:'假回执.docx'})};
  });
  await click('确认生成 1 份副本');
  assert.match((await ready()).join(''),/已拦截/);
  assert.equal(await dlg.getByRole('button',{name:'另存副本'}).count(),0);
  await page.evaluate(()=>{window.letterSmartFormat=fixture.engine});
  await click('仅重试本件');
  await click('确认生成 1 份副本');
  assert.deepEqual(await ready(),[]);
  assert.equal(await page.evaluate(()=>fixture.requests.length),0);
  await click('另存副本');
  assert.match((await ready()).join(''),/取消/);
  await click('另存副本');
  assert.deepEqual(await ready(),[]);
  const proof=await page.evaluate(async()=>{
   const {original,requests}=fixture,[first,last]=requests;
   const a=await wordSource.open(original),b=await wordSource.open(new File([last.blob],last.name));
   const changed=b.content[2];
   const others=a.pkg.paths.filter(p=>p!=='word/document.xml');
   const same=(x,y)=>x.length===y.length&&x.every((v,i)=>v===y[i]);
   const outside=m=>{
    const [i,j]=m.spans().get(m.content[2].node);
    return [m.pkg.source.slice(0,i),m.pkg.source.slice(j)];
   };
   return {newName:last.name!==original.name,retry:first.blob===last.blob&&requests.length===2,
    protected:others.every(p=>same(a.pkg.read(p),b.pkg.read(p))),count:others.length,
    intact:same(outside(a),outside(b)),text:changed.text()===a.content[2].text(),
    size:changed.style.size,face:changed.style.font,bold:changed.style.bold,color:changed.style.color};
  });
  assert.deepEqual(proof,{newName:true,retry:true,protected:true,count:7,intact:true,text:true,size:14,
   face:'仿宋_GB2312',bold:true,color:'AA0000'});
  await click('移除');await click('关闭');
  assert.deepEqual(errors,[]);
  console.log('PASS word-batch',JSON.stringify(proof));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
