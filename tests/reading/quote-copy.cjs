// --one is the isolated one-document smoke test. Additional mutations are hosted only.
'use strict';
const one=process.argv.includes('--one');
if(!one){
 if(process.platform!=='linux')throw Error('Use GitHub-hosted Linux');
 require('../hosted-only.cjs');
}
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const read=name=>fs.readFileSync(path.resolve(__dirname,'../../src',name),'utf8');
(async()=>{
 const executablePath=process.argv.slice(2).find(s=>s!=='--one');
 const browser=await chromium.launch({headless:true,executablePath});
 try{
  const page=await browser.newPage({offline:true}),errors=[];
  page.on('pageerror',e=>errors.push(e));
  for(const name of ['vendor/inflate','font-library','marks','layout','letter','request','daily','rectification',
   'maintenance','docx','word-archive','word-style','word-sections','contract-text','contract','resident','interview',
   'assessment','forms','word-forms','word-source','word-review','smart-format/source','smart-format/detect',
   'smart-format/plan','smart-format/engine','reading/quotes','reading/quote-copy']){
   const content=read(name+'.js').replace("'%%FACES%%'",()=>JSON.stringify(read('faces.json')))
    .replace("'%%PRINT_RULES%%'",()=>read('print-rules.json'));
   await page.addScriptTag({content});
   if(errors.length)throw errors[0];
  }
  const report=await page.evaluate(async one=>{
   const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
   const load=b=>wordSource.open(new File([b],'虚构演练.docx'));
   const {inspect,apply}=letterQuoteCopy;
   const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
   const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
   const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
   const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.';
   const p=s=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>';
   const phrase='请核对"标识"。';
   const parts=[
    ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
     '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
     '<Default Extension="xml" ContentType="application/xml"/>'+
     '<Override PartName="/word/document.xml" ContentType="'+mime+'document.main+xml"/>'+
     '<Override PartName="/word/header1.xml" ContentType="'+mime+'header+xml"/></Types>'],
    ['_rels/.rels','<Relationships xmlns="'+pkg+'"><Relationship Id="doc" Type="'+rel+'/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/_rels/document.xml.rels','<Relationships xmlns="'+pkg+'"><Relationship Id="head" Type="'+rel+'/header" Target="header1.xml"/></Relationships>'],
    ['word/header1.xml','<w:hdr xmlns:w="'+w+'">'+p(phrase)+'</w:hdr>']
   ];
   const pack=(xml,extra=[])=>makeDocx({},{}).packParts([...parts,...extra,['word/document.xml',xml]]);
   const table='<w:tbl><w:tr><w:tc>'+p(phrase)+p('另一个单元格段落')+'</w:tc></w:tr></w:tbl>';
   const prefix='请核对𠀀区的"标识"和';
   const target=(a,b)=>'<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>'+prefix+a+'</w:t></w:r>'+
    '<w:r><w:rPr><w:color w:val="CC0000"/></w:rPr><w:t>标</w:t><w:t>识</w:t></w:r>'+
    '<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">'+b+'。</w:t></w:r></w:p>';
   const raw='<w:document xmlns:w="'+w+'" xmlns:r="'+rel+'"><w:body>'+p('关于演练的通知')+table+
    target('&quot;','&#x22;')+p('引用如下：')+p(phrase)+p('')+p('~~~')+p(phrase)+p('~~~')+
    p('请保留"跨段')+p('内容"。')+p('请标记&apos;待核&apos;。')+p('附件：')+p(phrase)+
    '<w:sectPr><w:headerReference w:type="default" r:id="head"/></w:sectPr></w:body></w:document>';
   const input=await pack(raw),original=await load(input);
   const choices=inspect(original),pick=choices[1];
   assert(choices.length===3&&choices[0].slot===2&&choices[2].slot===11,'保护范围或候选数量不符 '+JSON.stringify(choices));
   assert(pick.slot===2&&original.paras[2]!==original.content[2]&&pick.start===prefix.length&&
    pick.end===prefix.length+4&&pick.before==='"标识"'&&pick.after==='“标识”','顶层段落索引或半开区间不符');
   assert(original.pkg.source===raw&&await apply(input,[])===input,'未选择应保留原件');
   const result=await apply(input,[{...pick}]),copy=await load(result);
   const expected=raw.replace(target('&quot;','&#x22;'),target('“','”'));
   assert(copy.pkg.source===expected&&copy.content[2].text()===prefix+'“标识”。','非选中字符、实体或样式发生变化');
   assert((await load(input)).pkg.source===raw,'原件被改写');
   for(const [name] of parts){
    const a=await original.pkg.resource(name),b=await copy.pkg.resource(name);
    assert(a.length===b.length&&a.every((x,i)=>x===b[i]),name);
   }
   const report={choices,selected:pick.slot,exactXML:true,untouchedParts:parts.length};
   if(one)return report;
   const denied=[];
   async function reject(label,rows,blob=input){
    try{await apply(blob,rows)}catch(e){assert(/[\u4e00-\u9fff]/u.test(e.message),label);denied.push(label);return}
    throw Error('未拒绝'+label);
   }
   const other=choices[2];
   const both=await load(await apply(input,[other,pick,choices[0]]));
   assert(both.content[11].text()==='请标记‘待核’。'&&both.content[2].text()===prefix.replace('"标识"','“标识”')+'“标识”。','乱序多选');
   await reject('非原文',[{...pick,before:'"标志"'}]);
   await reject('替换载荷',[{...pick,after:'“标志”'}]);
   await reject('重复',[pick,pick]);
   await reject('半边',[{...pick,end:pick.end-1}]);
   await reject('过期',[pick],result);
   for(const slot of [1,4,7,13])await reject('保护段'+slot,[pick,{...pick,slot,start:3,end:7}]);
   for(const [label,xml] of [
    ['相同位置改为引用',raw.replace('请核对𠀀区','原文：𠀀区')],
    ['签署',raw.replace('<w:sectPr>',p('签署：演示栏')+'<w:sectPr>')],
    ['归档',raw.replace('关于演练的通知','【已归档】')],
    ['域',raw.replace('<w:sectPr>','<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r></w:p><w:sectPr>')],
    ['非普通文本',raw.replace('&quot;','<![CDATA["]]>')]
   ]){
    const changed=await pack(xml);
    assert(!inspect(await load(changed)).some(r=>r.slot===pick.slot),label+'仍可选择');
    await reject(label,[pick],changed);
   }
   const locked=await pack(raw,[['word/settings.xml','<w:settings xmlns:w="'+w+'"><w:writeProtection/></w:settings>']]);
   assert(!inspect(await load(locked)).length,'写保护');
   await reject('写保护',[pick],locked);
   return {...report,denied};
  },one);
  if(errors.length)throw errors[0];
  console.log(JSON.stringify(report));
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
