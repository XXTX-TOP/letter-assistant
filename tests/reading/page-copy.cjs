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
   'smart-format/source','smart-format/detect','smart-format/plan','smart-format/engine','reading/page-copy']){
   const content=read(name+'.js').replace("'%%FACES%%'",()=>JSON.stringify(read('faces.json')))
    .replace("'%%PRINT_RULES%%'",()=>read('print-rules.json'));
   await page.addScriptTag({content});
   if(errors.length)throw errors[0];
  }
  console.log(await page.evaluate(async()=>{
   const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
   const load=blob=>wordSource.open(new File([blob],'合成.docx'));
   const api=letterSmartFormat;
   const doc=api.text('关于样例演示的通知\n一、演示\n甲、乙 & A📄，保持  123。');
   const edits=new Map(doc.blocks.map((b,i)=>[b.id,{use:true,confirmed:true,type:['title','heading1','body'][i]}]));
   const {blob,count}=await api.output(doc,'office',null,edits);
   const {pkg}=await load(blob);
   assert(count===3&&pkg.source.includes('w:rPr'),'样式前置条件');
   const ns=pkg.doc.documentElement.namespaceURI;
   const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering';
   const types=new TextDecoder().decode(await pkg.resource('[Content_Types].xml'));
   const parts=[
    ['[Content_Types].xml',types.replace('</Types>','<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>')],
    ['_rels/.rels',await pkg.resource('_rels/.rels')],
    ['word/_rels/document.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="'+rel+'" Target="numbering.xml"/></Relationships>'],
    ['word/numbering.xml','<w:numbering xmlns:w="'+ns+'"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>']
   ];
   const raw=pkg.source.replace('<w:pPr>','<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')
    .replace('<w:body>','<w:body><!-- <w:pgSz w:w="11906" w:h="16838"/> -->')
    .replaceAll('w:w="11906"',"w:w = '11906'");
   assert(raw.includes('<w:numPr>'),'编号前置条件');
   const pack=xml=>makeDocx({},{}).packParts([...parts,['word/document.xml',xml]]);
   const original=await pack(raw);
   const layout={paper:'A5',w:8391,h:11906,t:900,r:960,b:1050,l:1080};
   const apply=letterPageCopy.apply;
   const result=await apply(original,layout);
   const after=await load(result);
   const expected=raw.slice(0,raw.indexOf('<w:sectPr>'))+
    '<w:sectPr><w:pgSz w:w = \'8391\' w:h="11906"/><w:pgMar w:top="900" w:right="960" w:bottom="1050" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>';
   assert(after.pkg.source===expected&&(await load(original)).pkg.source===raw,'仅六项变化且原件未改');
   assert(after.pkg.xml('word/numbering.xml').documentElement.outerHTML.includes('w:numId="1"'),'编号回读');
   assert(result.type==='application/vnd.openxmlformats-officedocument.wordprocessingml.document','副本类型');
   const rejected=[];
   async function reject(name,input,options=layout){
    try{await apply(input,options)}catch(e){
     assert(/[\u4e00-\u9fff]/.test(e.message),'错误语言');
     rejected.push(name);return;
    }
    throw Error('未阻止'+name);
   }
   await reject('纸型不符',original,{...layout,paper:'Letter'});
   await reject('版心过窄',original,{...layout,l:7000});
   await reject('页眉距离',original,{...layout,t:719});
   await reject('多节',await pack(raw.replace('<w:sectPr>','<w:sectPr/><w:sectPr>')));
   await reject('双栏',await pack(raw.replace('</w:sectPr>','<w:cols w:num="2"/></w:sectPr>')));
   await reject('横向',await pack(raw.replace('<w:sectPr><w:pgSz','<w:sectPr><w:pgSz w:orient="landscape"')));
   await reject('表格',await pack(raw.replace('<w:sectPr>','<w:tbl/><w:sectPr>')));
   await reject('图形',await pack(raw.replace('<w:sectPr>','<w:p><w:r><w:drawing/></w:r></w:p><w:sectPr>')));
   await reject('页脚引用',await pack(raw.replace('<w:sectPr>','<w:sectPr><w:footerReference w:type="default"/>')));
   await reject('写保护',await makeDocx({},{}).packParts([...parts,['word/document.xml',raw],
    ['word/settings.xml','<w:settings xmlns:w="'+ns+'"><w:writeProtection/></w:settings>']]));
   await reject('已签发',await pack(raw.replace('关于样例演示的通知','已签发')));
   return {styled:count,box:after.box,otherParts:parts.length,rejected};
  }));
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
