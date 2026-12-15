'use strict';
// Run inside the hosted editor fixture. No Word instance, ZIP or network.
module.exports=async function(page){
 await page.evaluate(()=>{
  const inspect=window.letterWordTemplates.sections.inspect;
  const check=(ok,label)=>{if(!ok)throw Error('Word section check failed: '+label)};
  const value=(section,label)=>section.rows.find(row=>row.label===label)?.value;
  for(const strict of [false,true]){
   const w=strict?'http://purl.oclc.org/ooxml/wordprocessingml/main':
    'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
   const r=strict?'http://purl.oclc.org/ooxml/officeDocument/relationships':
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
   function xml(tag,inside){
    const result=new DOMParser().parseFromString('<w:'+tag+' xmlns:w="'+w+'" xmlns:r="'+r+'">'+inside+'</w:'+tag+'>','application/xml');
    check(!result.querySelector('parsererror'),'fixture XML');return result;
   }
   const main=body=>xml('document','<w:body>'+body+'</w:body>');
   const end=props=>'<w:p><w:pPr><w:sectPr>'+props+'</w:sectPr></w:pPr></w:p>';
   const ref=(kind,type,id)=>'<w:'+kind+'Reference w:type="'+type+'" r:id="'+id+'"/>';
   const field=type=>'<w:r><w:fldChar w:fldCharType="'+type+'"/></w:r>';
   const code=text=>'<w:r><w:instrText>'+text+'</w:instrText></w:r>';
   const simple=text=>'<w:fldSimple w:instr="'+text+'"/>';
   const footer=xml('ftr','<w:p>'+field('begin')+code(' pa')+code('Ge \\* SECRET_PARAM')+
    field('separate')+'<w:r><w:t>NUMPAGES 55 SECRET_RESULT</w:t></w:r>'+field('end')+
    field('begin')+code('IF ')+field('begin')+code(' NUM')+code('PAGES ')+field('end')+code(' &gt; 1 ')+field('end')+
    simple('SECTIONPAGES')+simple('PAGEREF SECRET_BOOKMARK')+simple('HYPERLINK https://example.invalid/PAGE')+
    '<w:del>'+simple('PAGE')+'</w:del></w:p>');
   const header=xml('hdr','<w:p><w:r><w:t>SECRET_TITLE PAGE</w:t></w:r></w:p>');
   const settings=xml('settings','<w:evenAndOddHeaders w:val="on"/>');
   const geometry='<w:pgSz w:w="11in" w:h="8.5in" w:orient="landscape"/>'+
    '<w:pgMar w:left="720" w:right="721" w:top="-10" w:bottom="12pt" w:header="0" w:footer="1cm"/>';
   const old='<w:sectPrChange><w:sectPr>'+ref('footer','default','old')+'</w:sectPr></w:sectPrChange>';
   const linked=ref('footer','default','SECRET_ID')+ref('footer','even','SECRET_ID')+ref('header','first','title');
   const doc=main('<w:p><w:r><w:t>SECRET_BODY PAGE</w:t></w:r></w:p>'+
    end(linked+geometry+'<w:pgNumType w:start="7" w:fmt="upperRoman"/><w:titlePg/>'+
     '<w:docGrid w:type="lines" w:linePitch="520" w:charSpace="-3"/>'+old)+
    '<w:del>'+end(ref('footer','default','old'))+'</w:del>'+
    '<w:sdt><w:sdtContent>'+end('<w:titlePg w:val="off"/>')+'</w:sdtContent></w:sdt>'+
    end(ref('footer','default','bad'))+end('')+
    '<w:sectPr>'+ref('footer','default','SECRET_ID')+'</w:sectPr>');
   const before=new XMLSerializer().serializeToString(doc),calls=[];
   const out=inspect(doc,settings,(id,kind)=>{
    calls.push([id,kind]);
    if(id==='bad')throw Error('SECRET_PATH');
    if(id==='title'&&kind==='header')return header;
    if(id==='SECRET_ID'&&kind==='footer')return footer;
    return null;
   });
   check(before===new XMLSerializer().serializeToString(doc),'read only');
   check(out.sections.length===5&&!out.truncated&&calls.length===3&&!calls.some(([id])=>id==='old'),'boundaries and memoization');
   const [a,b,c,d,e]=out.sections;
   check(a.index===1&&e.index===5&&a.box.w===15840&&a.box.h===12240&&a.box.l===720&&a.box.r===721&&
    a.box.t===-10&&a.box.b===240&&a.box.header===0&&a.box.footer===567&&b.box.w===null,'twips');
   check(value(a,'纸张方向')==='横向'&&value(a,'文档网格').includes('26 磅')&&
    value(a,'页码起始').includes('7')&&value(a,'页码格式').includes('大写罗马'),'layout');
   check(value(a,'首页不同')==='开启'&&value(b,'首页不同')==='关闭'&&value(b,'奇偶页不同')==='开启'&&
    value(b,'页码起始')==='续前节','settings');
   check(value(a,'默认页脚')==='本节指定，PAGE × 1、NUMPAGES × 1、SECTIONPAGES × 1','nested and split fields');
   check(value(b,'默认页脚').includes('沿用第 1 节')&&value(b,'首页页眉').includes('未启用')&&
    !value(b,'首页页眉').includes('PAGE')&&value(b,'默认页眉')==='未指定','separate variant chains');
   check([c,d].every(s=>value(s,'默认页脚').includes('待核')&&!value(s,'默认页脚').includes('PAGE'))&&
    value(d,'偶数页页脚').includes('沿用第 1 节')&&value(e,'默认页脚').includes('本节指定，PAGE'),'broken chain and repair');
   check(!/SECRET|https?:|example\.invalid|PAGEREF|HYPERLINK/.test(JSON.stringify(out)),'no data leakage');

   const broken=inspect(main('<w:sectPr>'+linked+ref('footer','default','duplicate')+
    '<w:pgSz w:w="NaN"/><w:pgNumType w:start="bad" w:fmt="SECRET_FORMAT"/>'+
    '<w:titlePg w:val="bad"/></w:sectPr>'),null,(_,kind)=>kind==='header'?footer:xml('ftr','<w:p>'+field('begin')+code('PAGE')+'</w:p>')).sections[0];
   check(value(broken,'首页页眉').includes('待核')&&value(broken,'默认页脚').includes('待核')&&
    value(broken,'偶数页页脚').includes('域待核')&&!value(broken,'偶数页页脚').includes('PAGE')&&
    value(broken,'奇偶页不同')==='关闭'&&broken.box.w===null&&broken.warnings.length&&!JSON.stringify(broken).includes('SECRET'),'invalid evidence');
   const alternate=other=>{
    const both='<w:fldSimple w:instr="PAGE"/><w:fldSimple w:instr="NUMPAGES"/>';
    const mc='<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'+
     '<mc:Choice Requires="wps">'+both+'</mc:Choice><mc:Fallback>'+other+'</mc:Fallback></mc:AlternateContent>';
    return inspect(main('<w:sectPr>'+ref('footer','default','ff')+'</w:sectPr>'),null,
     ()=>xml('ftr',mc)).sections[0];
   };
   const same=alternate(field('begin')+code('PA')+code('GE')+field('end')+'<w:fldSimple w:instr="NUMPAGES"/>');
   check(value(same,'默认页脚')==='本节指定，PAGE × 1、NUMPAGES × 1','equivalent alternatives count once');
   check(value(alternate('<w:fldSimple w:instr="PAGE"/>'),'默认页脚').includes('域待核'),'inconsistent branches');
   const implicit=inspect(main('<w:p/>'),null,()=>null);
   check(implicit.sections.length===1&&implicit.sections[0].box.t===null&&!implicit.truncated,'implicit final section');
   const many=inspect(main(end('').repeat(100)),null,()=>null);
   check(many.sections.length===100&&many.truncated,'section limit');
  }
 });
};
