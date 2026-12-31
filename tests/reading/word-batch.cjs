// Single offline synthetic DOCX. Reuse the hosted Playwright/Chromium installation.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright-core');
const src=path.resolve(__dirname,'../../src');
// Run --snapshot for the accepted body-only style. --mixed adds hosted failure coverage.
const snapshot=process.argv.includes('--snapshot'),mixed=process.argv.includes('--mixed');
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
   'batch/sheet-writer','word-view','reading/styles','smart-format/source','smart-format/detect','smart-format/plan','smart-format/engine','reading/word-batch'];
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
  if(snapshot){
   await page.evaluate(()=>letterStyles.open({name:'仅正文样式',
    profile:{body:{...letterSmartFormat.profile('office').body,font:'宋体',size:15,indent:600}},
    layout:{paper:'Letter',w:12240,h:15840,t:1234,b:1234,l:1000,r:1000}}));
   await page.click('#letterStylesPanel button[name=select]');
   assert.equal(await page.evaluate(()=>letterStyles.current().profile.body.size),15);
  }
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
  assert.equal(await dlg.getByRole('button',{name:/导出 ZIP/}).count(),0);
  if(snapshot){
   assert.equal(await dlg.locator('select').inputValue(),'current');
   assert(await boxes.nth(0).isDisabled());
   // Later changes outside the panel must not influence already inspected paragraphs.
   await page.evaluate(()=>{window.letterStyles={current:()=>null}});
  }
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
  // An unchanged source (preset) or altered header (snapshot) must block both outputs.
  await page.evaluate(custom=>{
   fixture.open=wordSource.open;fixture.engine=letterSmartFormat;
   if(custom){
    wordSource.open=async file=>{
     const model=await fixture.open(file);
     if(file.name.includes('-套版副本-')){
      const resource=model.pkg.resource;
      model.pkg.resource=async(path,limit)=>{
       const data=await resource(path,limit);
       if(path!=='word/header.xml')return data;
       const changed=data.slice();changed[0]^=1;return changed;
      };
     }
     return model;
    };
   }else window.letterSmartFormat={...fixture.engine,output:async()=>({count:1,blob:fixture.original,name:'假回执.docx'})};
  },snapshot);
  await click('确认生成 1 份副本');
  assert.match((await ready()).join(''),snapshot?/非正文部件发生变化，已拦截/:/已拦截/);
  assert.equal(await dlg.getByRole('button',{name:'另存副本'}).count(),0);
  assert.equal(await dlg.getByRole('button',{name:/导出 ZIP/}).count(),0);
  await page.evaluate(()=>{window.letterSmartFormat=fixture.engine;wordSource.open=fixture.open});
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
  const expected=snapshot?{size:15,face:'宋体'}:{size:14,face:'仿宋_GB2312'};
  assert.deepEqual(proof,{newName:true,retry:true,protected:true,count:7,intact:true,text:true,
   ...expected,bold:true,color:'AA0000'});
  if(mixed){
   await page.evaluate(()=>{
    window.letterSmartFormat={...fixture.engine,file:async()=>{throw Error('正文日志不外发：检查样稿')}};
    const transfer=new DataTransfer();transfer.items.add(new File(['x'],'失败样稿.docx'));
    const input=document.querySelector('#letterWordBatch input[type=file]');
    input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
   });
   assert.match((await ready()).join(''),/正文日志不外发/);
  }
  const zip=dlg.getByRole('button',{name:'导出 ZIP（1 份）'});
  await page.evaluate(()=>{window.download=()=>false});
  await zip.click();await ready();
  assert.match(await dlg.locator('[role=status]').textContent(),/重试打包/);
  await page.evaluate(()=>{window.download=(blob,name)=>{fixture.zip={blob,name};return true}});
  await zip.click();await ready();
  const result=await page.evaluate(async()=>{
   const {blob,name}=fixture.zip,bytes=new Uint8Array(await blob.arrayBuffer()),v=new DataView(bytes.buffer);
   const names=[],entries=new Map(),u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
   const decoder=new TextDecoder('utf-8',{fatal:true});
   // Read the stored entries independently and compare the archived DOCX byte for byte.
   let i=0;
   while(u32(i)===0x04034b50){
    const start=i+30+u16(i+26)+u16(i+28),end=start+u32(i+18);
    const member=decoder.decode(bytes.slice(i+30,i+30+u16(i+26))),data=bytes.slice(start,end);
    if(u16(i+8)!==0||u32(i+14)!==(~documentCRC(data)>>>0))throw Error('ZIP method or CRC');
    entries.set(member,data);names.push(member);i=end;
   }
   if(u32(i)!==0x02014b50||u32(bytes.length-22)!==0x06054b50||u16(bytes.length-12)!==names.length)
    throw Error('ZIP directory');
   const manifest=decoder.decode(entries.get('套版清单.json')),doc=entries.get('套版副本-1.docx');
   const saved=new Uint8Array(await fixture.requests[1].blob.arrayBuffer());
   return {name,names,manifest,identical:saved.length===doc.length&&saved.every((n,k)=>doc[k]===n)};
  });
  assert.equal(result.name,'Word套版副本.zip');
  assert.deepEqual(result.names,['套版副本-1.docx','套版清单.json']);
  assert(result.identical);
  assert.doesNotMatch(result.manifest,/检查样稿|失败样稿|正文日志|样本清单|仅正文样式/);
  const manifest=JSON.parse(result.manifest);
  assert.equal(manifest.included,1);
  assert.equal(manifest.rows.length,mixed?2:1);
  assert.deepEqual(manifest.rows[0],{id:1,selected:1,status:'已回读',file:result.names[0]});
  if(mixed){
   const failed=manifest.rows[1];
   assert(failed.status==='失败'&&failed.retry&&failed.reason&&!failed.file);
  }
  console.log('PASS ZIP',result.names,manifest.rows.length);
  await click('移除');await click('关闭');
  assert.deepEqual(errors,[]);
  console.log('PASS word-batch',JSON.stringify(proof));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
