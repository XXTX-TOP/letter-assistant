'use strict';
// The hosted caller supplies a page with the shared engine already loaded.
module.exports=async function(page){
 await page.evaluate(()=>{
  const api=letterWordTemplates.provenance;
  const check=(ok,reason)=>{if(!ok)throw Error('Paragraph provenance: '+reason)};
  const xml=s=>new DOMParser().parseFromString(s,'application/xml');
  const serializer=new XMLSerializer();
  for(const ns of ['http://schemas.openxmlformats.org/wordprocessingml/2006/main','http://purl.oclc.org/ooxml/wordprocessingml/main']){
   const styles=xml(`<t:styles xmlns:t="${ns}">
    <t:docDefaults><t:pPrDefault><t:pPr><t:spacing t:before="60" t:after="80"/></t:pPr></t:pPrDefault>
      <t:rPrDefault><t:rPr><t:rFonts t:eastAsia="仿宋"/></t:rPr></t:rPrDefault></t:docDefaults>
    <t:style t:styleId="Base" t:type="paragraph" t:default="1">
     <t:pPr><t:ind t:left="240"/><t:spacing t:line="360" t:lineRule="auto"/><t:keepNext/></t:pPr>
     <t:rPr><t:rFonts t:eastAsia="宋体"/></t:rPr>
    </t:style>
    <t:style t:styleId="Section" t:type="paragraph"><t:basedOn t:val="Base"/>
     <t:pPr><t:spacing t:before="120"/><t:ind t:firstLineChars="200"/></t:pPr>
    </t:style>
    <t:style t:styleId="Mark" t:type="character"><t:rPr><t:rFonts t:eastAsia="黑体"/></t:rPr></t:style>
   </t:styles>`);
   const doc=xml(`<x:document xmlns:x="${ns}" xmlns:foreign="urn:unrelated"><x:body>
    <x:p><x:pPr><x:pStyle x:val="Section"/><x:keepNext x:val="0"/><x:spacing x:after="0"/>
     <x:pPrChange x:author="private-author"><x:pPr><x:spacing x:after="999"/></x:pPr></x:pPrChange>
    </x:pPr><x:r><x:t>private-text</x:t></x:r><x:hyperlink><x:r><x:rPr><x:rStyle x:val="Mark"/></x:rPr></x:r></x:hyperlink>
    <x:r><x:rPr><x:rStyle x:val="Mark"/><x:rFonts x:eastAsia="楷体"/><x:rPrChange><x:rPr><x:rFonts x:eastAsia="private-font"/></x:rPr></x:rPrChange></x:rPr></x:r>
    <x:del><x:r><x:rPr><x:rFonts x:eastAsia="private-old"/></x:rPr></x:r></x:del></x:p>
    <foreign:p/>
    <x:tbl><x:tr><x:tc><x:p><x:pPr><x:spacing x:line="420" x:lineRule="exact"/><x:pageBreakBefore/><x:ind x:left="0"/></x:pPr></x:p></x:tc></x:tr></x:tbl>
    <x:p><x:r><x:rPr><x:rFonts x:eastAsiaTheme="minorEastAsia"/></x:rPr></x:r></x:p>
   </x:body></x:document>`);
   const originals=[doc,styles].map(x=>serializer.serializeToString(x));
   const first=api.inspect(doc,styles,1),p=first.paragraphs[0];
   const has=(row,label,value,source)=>row.values.some(v=>v.label===label&&v.value===value&&v.source===source);
   check(first.total===3&&first.truncated&&!first.unresolved&&p.index===1,'first page and scope');
   check(p.style==='Section'&&p.chain.join('/')==='Base/Section','inheritance order');
   check(has(p,'首行缩进（字符）','2 字符','段落样式 Section')&&has(p,'左缩进','12 磅','段落样式 Base'),'partial indentation');
   check(has(p,'段前','6 磅','段落样式 Section')&&has(p,'段后','0 磅','直接设置')&&has(p,'行距','1.5 倍','段落样式 Base'),'spacing inheritance');
   check(has(p,'与下段同页','关闭','直接设置'),'false must override true');
   check(has(p,'东亚字体','宋体','段落样式 Base')&&has(p,'东亚字体','黑体','字符样式 Mark')&&has(p,'东亚字体','楷体','文字直接设置'),'separate run sources');
   const last=api.inspect(doc.documentElement,styles.documentElement,2,p.index),q=last.paragraphs[0];
   check(!last.truncated&&q.index===2&&last.paragraphs[1].index===3&&last.unresolved===1,'table, theme and offset');
   check(q.style==='Base'&&has(q,'段前','3 磅','文档默认')&&has(q,'段后','4 磅','文档默认'),'default style and document defaults');
   check(has(q,'段前分页','开启','直接设置')&&has(q,'行距','21 磅','直接设置')&&has(q,'左缩进','0 磅','直接设置'),'exact spacing and explicit zero');
   check(has(last.paragraphs[1],'东亚字体','主题 minorEastAsia','文字直接设置'),'theme declaration');
   check(!JSON.stringify([first,last]).includes('private-'),'private text or history disclosed');
   check([doc,styles].every((x,i)=>originals[i]===serializer.serializeToString(x)),'mutated an input');
   const bad=xml(`<x:styles xmlns:x="${ns}">
    <x:style x:styleId="A" x:default="1"><x:basedOn x:val="B"/></x:style>
    <x:style x:styleId="B"><x:basedOn x:val="A"/></x:style>
    <x:style x:styleId="D" x:default="1"/><x:style x:styleId="D"/>
   </x:styles>`);
   const broken=xml(`<x:body xmlns:x="${ns}">${['A','D','Missing',''].map(id=>'<x:p><x:pPr>'+(id?'<x:pStyle x:val="'+id+'"/>':'')+'</x:pPr></x:p>').join('')}</x:body>`);
   const damaged=api.inspect(broken,bad);
   check(damaged.unresolved===4&&['循环','编号重复','样式缺失','默认段落样式重复'].every((s,i)=>damaged.paragraphs[i].warnings.join().includes(s)),'broken styles');
   const lone=xml(`<x:p xmlns:x="${ns}"><x:pPr><x:spacing x:line="360"/><x:keepLines x:val="bad"/></x:pPr>
    <x:r><x:rPr><x:rFonts x:eastAsia="file:///private-path"/></x:rPr></x:r></x:p>`);
   const unknown=api.inspect(lone.documentElement,null);
   check(unknown.total===1&&unknown.unresolved===1&&unknown.paragraphs[0].warnings.join().includes('行距规则')&&!JSON.stringify(unknown).includes('private-path'),'missing styles, missing units or path disclosure');
   const long=xml(`<x:body xmlns:x="${ns}">${'<x:p/>'.repeat(501)}</x:body>`);
   const capped=api.inspect(long,styles,1000000);
   check(capped.total===501&&capped.truncated&&capped.paragraphs.length===500&&!api.inspect(long,styles,1,500).truncated,'bounded output');
  }
 });
};
