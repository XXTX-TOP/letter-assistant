// One offline synthetic DOCX, with the application's actual archive and style pipeline.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const read=name=>fs.readFileSync(path.resolve(__dirname,'../../src',name),'utf8');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.argv[2]});
 try{
  const page=await browser.newPage({offline:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e));
  for(const name of ['vendor/inflate','font-library','marks','layout','letter','request','daily','rectification',
   'maintenance','docx','word-archive','word-style','word-sections','contract-text','contract','resident','interview','assessment','forms','word-forms','word-source','word-review',
   'smart-format/source','smart-format/detect','smart-format/plan','smart-format/engine','reading/latin-copy']){
   const content=read(name+'.js').replace("'%%FACES%%'",()=>JSON.stringify(read('faces.json')))
    .replace("'%%PRINT_RULES%%'",()=>read('print-rules.json'));
   await page.addScriptTag({content});
   if(errors.length)throw errors[0];
  }
  console.log(await page.evaluate(async()=>{
   const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
   const load=blob=>wordSource.open(new File([blob],'合成.docx'));
   const api=letterSmartFormat,apply=letterLatinCopy.apply;
   const doc=api.text('关于测试的通知\n同文 ABC\n保留 123，A & B📄。');
   const edits=new Map(doc.blocks.map((b,i)=>[b.id,{use:true,confirmed:true,type:i?'body':'title'}]));
   const {blob,count}=await api.output(doc,'office',null,edits);
   const {pkg,content}=await load(blob);
   assert(count===3,'未完成前置套版');
   const ns=pkg.doc.documentElement.namespaceURI,rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
   const extras=['header','footer','comments','numbering'];
   const types=new TextDecoder().decode(await pkg.resource('[Content_Types].xml'));
   const parts=[
    ['[Content_Types].xml',types.replace('</Types>','<Default Extension="png" ContentType="image/png"/>'+
     extras.map(k=>'<Override PartName="/word/'+k+'.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.'+k+'+xml"/>').join('')+'</Types>')],
    ['_rels/.rels',await pkg.resource('_rels/.rels')],
    ['word/_rels/document.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
     [...extras,'image'].map(k=>'<Relationship Id="'+k+'" Type="'+rel+'/'+k+'" Target="'+(k==='image'?'media/p.png':k+'.xml')+'"/>').join('')+'</Relationships>'],
    ['word/header.xml','<w:hdr xmlns:w="'+ns+'"><w:p><w:r><w:t>Header</w:t></w:r></w:p></w:hdr>'],
    ['word/footer.xml','<w:ftr xmlns:w="'+ns+'"><w:p><w:r><w:t>Footer</w:t></w:r></w:p></w:ftr>'],
    ['word/comments.xml','<w:comments xmlns:w="'+ns+'"><w:comment w:id="0" w:author="Test"><w:p><w:r><w:t>Note</w:t></w:r></w:p></w:comment></w:comments>'],
    ['word/numbering.xml','<w:numbering xmlns:w="'+ns+'"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>'],
    ['word/media/p.png',from64('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=')]
   ];
   const spans=wordSource.describe(pkg).spans();
   const [start,end]=spans.get(content[2].node),old=pkg.source.slice(start,end);
   const table='<w:tbl><w:tr><w:tc><w:p><w:r><w:t>同文 ABC</w:t></w:r></w:p><w:p/></w:tc></w:tr></w:tbl>';
   const picture='<w:p><w:r><w:drawing><a:blip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" r:embed="image"/></w:drawing></w:r></w:p>';
   const oldAttrs=' w:ascii="Old" w:asciiTheme="minorHAnsi" w:hAnsiTheme="majorHAnsi"';
   const target=old.replace('<w:rFonts ','<w:rFonts'+oldAttrs+' w:cs="Keep" w:hint="eastAsia" ')
    .replace('<w:spacing','<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing')
    .replace('</w:p>','<w:r><w:rPr><w:rStyle w:val="Em"/><w:b/></w:rPr><w:t>É</w:t></w:r>'+
     '<w:r><w:rPr/><w:t>1</w:t></w:r><w:r><w:t>2</w:t></w:r></w:p>');
   assert(target.includes(oldAttrs)&&target.includes('w:numPr'),'主题或编号前置条件');
   const raw=(pkg.source.slice(0,start)+table+target+picture+pkg.source.slice(end))
    .replace('<w:document ','<w:document xmlns:r="'+rel+'" ')
    .replace('<w:sectPr>','<w:sectPr><w:headerReference w:type="default" r:id="header"/><w:footerReference w:type="default" r:id="footer"/>');
   const pack=xml=>makeDocx({},{}).packParts([...parts,['word/document.xml',xml]]);
   const input=await pack(raw),model=await load(input);
   const pick={slot:3,text:'保留 123，A & B📄。É12',font:'Times New Roman'};
   const title={slot:0,text:'关于测试的通知',font:'Aptos'};
   assert(model.content[3].text()===pick.text&&model.paras[3].text()!==pick.text&&model.media.length===1,'顶层索引前置条件');
   assert(await apply(input,[])===input,'未选择应原样返回');
   const output=await apply(input,[pick,title]),copy=await load(output);
   const extra='<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>';
   const expected=target.replace(oldAttrs,' w:ascii="Times New Roman"')
    .replace(/<w:rFonts [^>]+\/>/,s=>s.slice(0,-2)+' w:hAnsi="Times New Roman"/>')
    .replace('<w:b/>',extra+'<w:b/>').replace('<w:rPr/>','<w:rPr>'+extra+'</w:rPr>')
    .replace('<w:r><w:t>2','<w:r><w:rPr>'+extra+'</w:rPr><w:t>2');
   const exact=raw.replace(target,expected).replace(/<w:rFonts [^>]+\/>/,s=>s.slice(0,-2)+' w:ascii="Aptos" w:hAnsi="Aptos"/>');
   assert((await load(input)).pkg.source===raw&&copy.pkg.source===exact,'仅允许指定西文字体变化');
   assert((await load(await apply(output,[pick,title]))).pkg.source===exact,'重复写入发生变化');
   for(const [name] of parts){
    const a=await model.pkg.resource(name),b=await copy.pkg.resource(name);
    assert(a.length===b.length&&a.every((v,i)=>v===b[i]),name);
   }
   const rejected=[];
   async function deny(label,items,b=input){
    try{await apply(b,items)}catch(e){
     assert(/[\u4e00-\u9fff]/.test(e.message),'应提供中文提示');
     rejected.push(label);return;
    }
    throw Error('未拦截'+label);
   }
   await deny('非白名单',[{...pick,font:'Arial, serif'}]);
   await deny('重复指定',[pick,pick]);
   await deny('正文变化',[title,{...pick,text:pick.text+' '}]);
   await deny('表格',[{...pick,slot:2,text:'同文 ABC'}]);
   await deny('图片',[{...pick,slot:4}]);
   await deny('域',[pick],await pack(raw.replace('</w:p>','<w:r><w:fldChar w:fldCharType="begin"/></w:r></w:p>')));
   await deny('已签发',[pick],await pack(raw.replace('关于测试的通知','已签发')));
   await deny('批注锚点',[pick],await pack(raw.replace(target,target.replace('</w:p>','<w:commentRangeEnd w:id="0"/></w:p>'))));
   return {styled:count,slots:[pick.slot,title.slot],runs:5,unchangedParts:parts.length,rejected};
  }));
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
