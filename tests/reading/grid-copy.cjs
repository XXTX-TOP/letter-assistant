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
   'smart-format/source','smart-format/detect','smart-format/plan','smart-format/engine','reading/page-copy','reading/grid-copy']){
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
   const styles='<w:styles xmlns:w="'+ns+'"><w:style w:type="paragraph" w:default="1" w:styleId="Normal">'+
    '<w:name w:val="Normal"/><w:rPr><w:rFonts w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr></w:style></w:styles>';
   parts.push(['word/styles.xml',styles]);
   parts[0][1]=parts[0][1].replace('</Types>','<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
   parts[2][1]=parts[2][1].replace('</Relationships>','<Relationship Id="rId3" Type="'+rel.replace(/numbering$/,'styles')+'" Target="styles.xml"/></Relationships>');
   const pack=(xml,extra=[])=>makeDocx({},{}).packParts([...parts,...extra,['word/document.xml',xml]]);
   const raw=pkg.source.replace('<w:body>','<w:body><!-- <w:docGrid w:type="default"/> -->')
    .replace('<w:spacing','<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:snapToGrid w:val="0"/><w:spacing')
    .replace('<w:sz ','<w:snapToGrid w:val="1"/><w:sz ');
   assert(raw.includes('w:lineRule="exact"')&&raw.includes('w:numPr')&&raw.includes('w:snapToGrid w:val="1"'),'手工样式前置条件');
   const layout={paper:'A4',w:11906,h:16838,t:1440,r:1440,b:1440,l:1440};
   const options={rows:28,columns:null},apply=letterGridCopy.apply;
   const original=await pack(raw),result=await apply(original,layout,options);
   const copy=await load(result),before=await load(original);
   const tag='<w:docGrid w:type="lines" w:linePitch="498"/>';
   const expected=raw.replace('</w:sectPr>',tag+'</w:sectPr>');
   assert(before.pkg.source===raw&&copy.pkg.source===expected,'正文、网格或手工样式与预期不一致');
   for(const [path] of parts){
    const a=await before.pkg.resource(path),b=await copy.pkg.resource(path);
    assert(a.length===b.length&&a.every((v,i)=>v===b[i]),path);
   }
   const repeated=await load(await apply(result,layout,options));
   assert(repeated.pkg.source===expected,'重复应用新增网格');
   const reset=await pack(raw.replace('</w:sectPr>',"<w:docGrid w:type='default' w:linePitch='360'/></w:sectPr>"));
   assert((await load(await apply(reset,layout,options))).pkg.source===expected,'已有默认网格');
   const rejected=[];
   async function deny(name,input=original,box=layout,grid=options){
    try{await apply(input,box,grid)}catch(error){
     assert(/[\u4e00-\u9fff]/.test(error.message),'应有中文错误');
     rejected.push(name);return;
    }
    throw Error('未拒绝'+name);
   }
   await deny('版心不符',original,{...layout,l:1441});
   await deny('列数不能推算',original,layout,{rows:28,columns:32});
   await deny('行数越界',original,layout,{rows:81,columns:null});
   await deny('非整数',original,layout,{rows:27.5,columns:null});
   await deny('已有字符网格',await pack(expected.replace('w:type="lines"','w:type="linesAndChars" w:charSpace="4096"')));
   await deny('重复网格',await pack(expected.replace(tag,tag+tag)));
   await deny('多节',await pack(raw.replace('<w:sectPr>','<w:sectPr/><w:sectPr>')));
   await deny('分栏',await pack(raw.replace('</w:sectPr>','<w:cols w:num="2"/></w:sectPr>')));
   await deny('表格',await pack(raw.replace('<w:sectPr>','<w:tbl/><w:sectPr>')));
   await deny('已签发',await pack(raw.replace('关于样例演示的通知','已签发')));
   await deny('写保护',await pack(raw,[['word/settings.xml','<w:settings xmlns:w="'+ns+'"><w:writeProtection/></w:settings>']]));
   return {styled:count,grid:tag,otherParts:parts.length,rejected};
  }));
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
