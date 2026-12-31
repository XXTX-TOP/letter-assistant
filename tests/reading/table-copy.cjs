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
  const scripts=['layout','font-library','marks','letter','rectification','maintenance','request','daily',
   'contract-text','contract','resident','interview','assessment','forms','docx','vendor/inflate',
   'word-archive','word-style','word-sections','word-forms','word-source','word-review','word-template',
   'smart-format/source','smart-format/detect','smart-format/plan','smart-format/engine','reading/table-copy'];
  const json=name=>JSON.stringify(require(path.join(src,name+'.json')));
  for(const name of scripts){
   const content=require('node:fs').readFileSync(path.join(src,name+'.js'),'utf8')
    .replace("'%%PRINT_RULES%%'",()=>json('print-rules'))
    .replace("'%%WORD_FIELDS%%'",()=>json('word-fields'))
    .replace("'%%FACES%%'",()=>JSON.stringify(json('faces')));
   await page.addScriptTag({content});
  }
  assert.deepEqual(errors,[]);
  const result=await page.evaluate(async()=>{
   const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    type='application/vnd.openxmlformats-officedocument.wordprocessingml.';
   const relationships=items=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    items.map(([kind,target])=>'<Relationship Id="'+kind+'" Type="'+rel+'/'+kind+'" Target="'+target+'"/>').join('')+'</Relationships>';
   const p=(s,pr='')=>'<w:p>'+pr+'<w:r><w:rPr><w:b/><w:color w:val="AA0000"/></w:rPr><w:t>'+s+'</w:t></w:r></w:p>';
   const same=p('请各组核对样本清单，按序登记并归还。');
   const png=from64(document.createElement('canvas').toDataURL());
   const grid='<w:tblGrid><w:gridCol w:w="3300"/><w:gridCol w:w="2450"/></w:tblGrid>';
   const cell=(text,pr='')=>'<w:tc>'+pr+p(text)+'</w:tc>';
   const row='<w:tr>'+cell('甲 &amp; 乙','<w:tcPr/>')+cell('&#x0030;01')+'</w:tr>';
   const merged='<w:tbl>'+grid+'<w:tr>'+cell('合并表头','<w:tcPr><w:gridSpan w:val="2"/></w:tcPr>')+'</w:tr>'+row+'</w:tbl>';
   const simple='<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblBorders><w:left w:val="single"/></w:tblBorders>'+
    '<w:tblLayout w:type="fixed"/></w:tblPr>'+grid+'<w:tr><w:trPr><w:tblHeader/></w:trPr>'+
    cell('材料','<w:tcPr><w:tcW w:w="3300" w:type="dxa"/> <w:shd w:fill="EEEEEE"/></w:tcPr>')+
    cell('编号','<w:tcPr><w:tcBorders><w:right w:val="double"/></w:tcBorders></w:tcPr>')+'</w:tr>'+row+row+'</w:tbl>';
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
     merged+same+simple+'<!-- <w:tbl/> -->'+same+simple+
     '<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">'+
     '<wp:extent cx="120000" cy="120000"/><wp:docPr id="1" name="图"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'+
     '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
     '<pic:blipFill><a:blip r:embed="image"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'+
     '<w:sectPr><w:headerReference w:type="default" r:id="header"/><w:footerReference w:type="default" r:id="footer"/></w:sectPr></w:body></w:document>']
   ];
   const blob=await makeDocx({},{}).packParts(pieces);
   const ok=(test,what)=>{if(!test)throw Error(what)};
   const open=b=>wordSource.open(new File([b],'离线样例.docx'),{snapshot:true});
   const {inspect,apply}=letterTableCopy,{child,kids,attr}=wordStyle;
   const model=await open(blob),source=model.pkg.source,original=model.pkg.doc.cloneNode(true);
   const list=inspect(model);
   ok(list.length===3&&!list[0].eligible&&list[0].reason.includes('合并')&&
    list.slice(1).every((t,i)=>t.eligible&&t.index===i+1&&t.rows===3&&t.cols===2&&!t.reason),JSON.stringify(list));
   ok(model.media.length===1&&original.isEqualNode(model.pkg.doc),'检查不得改稿');
   async function refused(indices,reason){
    try{await apply(blob,indices)}catch(e){ok(e.message.includes(reason),e.message);return}
    throw Error('不应生成部分成功的副本');
   }
   await refused([],'勾选');
   await refused(['1'],'勾选');
   await refused([1,0],'合并');
   await refused([3],'勾选');
   // Negative probes use clones of the same in-memory DOM, not more files.
   const tables=doc=>kids(child(doc.documentElement,'body'),'tbl');
   const probe=(label,change)=>{
    const doc=original.cloneNode(true),table=tables(doc)[1],tc=child(child(table,'tr'),'tc');
    change(table,tc,child(tc,'p'));
    const copy=wordSource.describe({...model.pkg,doc});
    const report=inspect(copy);
    ok(!report[1].eligible&&report[1].reason,'应跳过 '+label);
   };
   probe('签署',(t,c,p)=>p.getElementsByTagNameNS(w,'t')[0].textContent='签 字：');
   probe('斜线表头',(t,c)=>child(child(c,'tcPr'),'shd').replaceWith(documentNode(c,'tcBorders','tl2br')));
   probe('编号段落',(t,c,p)=>p.prepend(documentNode(c,'pPr','numPr')));
   probe('未知属性',(t,c,p)=>p.prepend(documentNode(c,'pPr','unknown')));
   probe('嵌套',(t,c)=>c.append(t.cloneNode(true)));
   function documentNode(el,name,inner){
    const make=n=>el.ownerDocument.createElementNS(w,'w:'+n);
    const node=make(name);
    if(inner)node.append(make(inner));
    return node;
   }
   for(const tag of ['ins','fldSimple','sdt','permStart','signatureLine','tblPrChange'])
    probe(tag,(t,c,p)=>p.append(documentNode(c,tag)));
   const indices=[2],pending=apply(blob,indices);
   indices[0]=1; // Changing the UI while a read is pending must not redirect it.
   const result=await pending,after=await open(result),text=after.pkg.source;
   const start=source.lastIndexOf(simple);
   ok(start>0&&text.startsWith(source.slice(0,start))&&text.endsWith(source.slice(start+simple.length)),'未选表和正文逐字保留');
   const changed=tables(after.pkg.doc)[2];
   const edge=(b,name,size)=>{
    const n=child(b,name);
    ok(attr(n)===(size?'single':'nil')&&attr(n,'sz')===(size?String(size):''),'线型或线宽 '+name);
   };
   const verify=(pr,tag,top,bottom)=>{
    const b=child(pr,tag);
    ok(kids(pr,tag).length===1&&b.childElementCount===6,'边框不重复');
    edge(b,'top',top);edge(b,'bottom',bottom);
    for(const name of ['left','right','insideH','insideV'])edge(b,name,0);
   };
   verify(child(changed,'tblPr'),'tblBorders',12,12);
   kids(changed,'tr').forEach((tr,i)=>{
    for(const tc of kids(tr,'tc'))verify(child(tc,'tcPr'),'tcBorders',[12,6,0][i],[6,0,12][i]);
   });
   const strip=s=>s.replace(/<w:(tblBorders|tcBorders)>[\s\S]*?<\/w:\1>/g,'').replace(/<w:tcPr(?:\/>|><\/w:tcPr>)/g,'');
   ok(strip(text)===strip(source)&&text.includes(grid)&&after.media.length===1,'段落、实体、网格和属性原样保留');
   ok(JSON.stringify(after.pkg.paths)===JSON.stringify(model.pkg.paths),'包部件清单');
   for(const path of model.pkg.paths){
    if(path==='word/document.xml')continue;
    const a=await model.pkg.resource(path),b=await after.pkg.resource(path);
    ok(a.length===b.length&&a.every((v,i)=>v===b[i]),path);
   }
   ok((await apply(result,[2]))===result,'重复套用应直接保留相同字节');
   ok((await open(blob)).pkg.source===source&&original.isEqualNode(model.pkg.doc),'原件不动');
   return 'PASS table-copy: 1 DOCX, selected #3 only, protected tables refused, unchanged text/grid/media/headers, idempotent';
  });
  assert.deepEqual(errors,[]);
  console.log(result);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
