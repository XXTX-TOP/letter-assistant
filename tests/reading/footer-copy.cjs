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
   'smart-format/source','smart-format/detect','smart-format/plan','smart-format/engine','reading/page-copy','reading/grid-copy','reading/footer-copy']){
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
   const apply=letterFooterCopy.apply;
   const layout={paper:'A4',w:11906,h:16838,t:1440,r:1440,b:1440,l:1440};
   const input=await letterGridCopy.apply(blob,layout,{rows:28,columns:null});
   const source=await load(input),raw=source.pkg.source,ns=source.pkg.doc.documentElement.namespaceURI;
   const opts={position:'outside',font:'宋体',size:12.5,style:'of'};
   assert(await apply(input)===input&&await apply(input,null)===input,'未勾选时应保留输入');
   const read=(node,key)=>wordStyle.attr(node,key);
   const outside=await apply(input,opts),first=await load(outside);
   const entries=(copy,aligns,commands,half,visible)=>{
    const {pkg}=copy,config=pkg.xml('word/settings.xml');
    const refs=wordStyle.all(pkg.doc,'footerReference');
    assert(refs.length===aligns.length&&pkg.footers.size===aligns.length,'引用数量');
    assert(!!wordStyle.all(config,'evenAndOddHeaders').length===(aligns.length===2),'奇偶开关');
    const actual=[];
    for(const [i,ref] of refs.entries()){
     assert(read(ref,'type')===(i?'even':'default'),'奇偶类型');
     const id=ref.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
     const foot=pkg.xml(pkg.footers.get(id));
     const align=read(wordStyle.all(foot,'jc')[0]);
     const spacing=wordStyle.all(foot,'spacing')[0];
     assert(read(spacing,'lineRule')==='exact'&&+read(spacing,'line')===Math.ceil(half*12.5),'页脚独立行距');
     const codes=wordStyle.all(foot,'instrText').map(n=>n.textContent.trim()).join(',');
     assert(align===aligns[i]&&codes===commands,'对齐与域');
     assert(wordStyle.all(foot,'fldChar').map(n=>read(n,'fldCharType')).join(',')===
      commands.split(',').map(()=>'begin,separate,end').join(','),'域完整性');
     assert(wordStyle.all(foot,'t').map(n=>n.textContent).join('')===visible,'页码格式');
     assert(wordStyle.all(foot,'r').every(run=>{
      const rp=wordStyle.child(run,'rPr');
      return read(wordStyle.child(rp,'sz'))===String(half)&&read(wordStyle.child(rp,'rFonts'),'eastAsia')==='宋体';
     }),'字体和字号');
     actual.push(align+' '+codes);
    }
    assert(pkg.source.replace(/<w:footerReference [^>]*\/>/g,'')===raw,'只增加节级引用');
    return actual;
   };
   const proof=entries(first,['right','left'],'PAGE,NUMPAGES',25,'第 1 页 共 1 页');
   assert((await load(input)).pkg.source===raw,'原稿未改');
   const center=await load(await apply(input,{...opts,style:'number',position:'center',size:8}));
   entries(center,['center'],'PAGE',16,'1');
   assert(!center.pkg.paths.includes('word/settings.xml'),'不为居中单独增加设置');
   const base=[...source.pkg.paths].map(path=>[path,source.pkg.read(path)]);
   const pack=xml=>makeDocx({},{}).packParts(base.map(([path,bytes])=>[path,path==='word/document.xml'?xml:bytes]));
   const xml=path=>new TextDecoder().decode(source.pkg.read(path));
   const types='[Content_Types].xml',settings='word/settings.xml',rels='word/_rels/document.xml.rels';
   const current='<w:settings xmlns:w="'+ns+'"><w:zoom w:percent="100"/><w:compat/></w:settings>';
   const existing=await makeDocx({},{}).packParts([
    [types,xml(types).replace('</Types>','<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/></Types>')],
    ['_rels/.rels',source.pkg.read('_rels/.rels')],['word/document.xml',raw],[settings,current],
    [rels,'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/></Relationships>']
   ]);
   const inside=await load(await apply(existing,{...opts,style:'dash',position:'inside',size:24}));
   const inner=entries(inside,['left','right'],'PAGE',48,'— 1 —');
   assert(new TextDecoder().decode(inside.pkg.read(settings))===current.replace('<w:compat/>',
    '<w:evenAndOddHeaders xmlns:w="'+ns+'"/><w:compat/>'),'既有设置顺序');
   const left=await load(await apply(input,{...opts,position:'left',style:'number'}));
   entries(left,['left'],'PAGE',25,'1');
   const right=await load(await apply(input,{...opts,position:'right',style:'number'}));
   entries(right,['right'],'PAGE',25,'1');
   const rejected=[];
   async function deny(label,original,options=opts){
    try{await apply(original,options)}catch(error){
     assert(/[\u4e00-\u9fff]/.test(error.message),'中文提示');
     rejected.push(label);return;
    }
    throw Error('未拦截'+label);
   }
   await deny('已有页脚',outside);
   await deny('页眉引用',await pack(raw.replace('<w:sectPr>','<w:sectPr><w:headerReference w:type="default"/>')));
   await deny('页脚空间不足',await pack(raw.replace('w:footer="720"','w:footer="1128"')));
   await deny('多节',await pack(raw.replace('<w:sectPr>','<w:sectPr/><w:sectPr>')));
   await deny('双栏',await pack(raw.replace('<w:docGrid','<w:cols w:num="2"/><w:docGrid')));
   await deny('域',await pack(raw.replace('</w:p>','<w:r><w:fldChar w:fldCharType="begin"/></w:r></w:p>')));
   await deny('修订',await pack(raw.replace('</w:p>','<w:ins/></w:p>')));
   await deny('已签发',await pack(raw.replace('关于样例演示的通知','已签发')));
   await deny('保护',await makeDocx({},{}).packParts([...base,[settings,'<w:settings xmlns:w="'+ns+'"><w:writeProtection/></w:settings>']]));
   await deny('字号步进',input,{...opts,size:12.25});
   await deny('字体名单',input,{...opts,font:'宋体" />'});
   return {styled:count,outside:proof,inside:inner,single:['center','left','right'],rejected};
  }));
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
