// Read Word's own paragraph properties, style chain and list definitions.
// Only numeric properties and font family names reach preview styles.
const wordStyle=(()=>{
 const kids=(el,key)=>el?Array.from(el.children).filter(n=>n.namespaceURI===el.namespaceURI&&n.localName===key):[];
 const child=(el,key)=>kids(el,key)[0];
 const attr=(el,key='val')=>el?.getAttributeNS(el.namespaceURI,key)??'';
 const all=(el,key)=>el?Array.from(el.getElementsByTagNameNS(el.documentElement?.namespaceURI||el.namespaceURI,key)):[];
 const enabled=el=>el&&!/^(0|false|off|none)$/i.test(attr(el));
 const chinese=n=>{
  const s='〇一二三四五六七八九';
  return n<10?s[n]:n<100?(n<20?'':s[Math.floor(n/10)])+'十'+(n%10?s[n%10]:''):String(n);
 };
 function counters(xml){
  const doc=xml('word/numbering.xml'),definitions=new Map(),series=new Map();
  for(const n of all(doc,'abstractNum'))definitions.set(attr(n,'abstractNumId'),kids(n,'lvl'));
  for(const n of all(doc,'num'))series.set(attr(n,'numId'),{
   levels:definitions.get(attr(child(n,'abstractNumId')))||[],overrides:kids(n,'lvlOverride'),counts:[]
  });
  return num=>{
   const id=attr(child(num,'numId')),index=+attr(child(num,'ilvl'));
   const seq=series.get(id);
   if(!id||id==='0')return '';
   if(!seq||index<0||index>8||!Number.isInteger(index))return '• ';
   const lookup=(items,i)=>items.find(n=>+attr(n,'ilvl')===i);
   const level=i=>child(lookup(seq.overrides,i),'lvl')||lookup(seq.levels,i);
   const initial=i=>Number(attr(child(lookup(seq.overrides,i),'startOverride'))||attr(child(level(i),'start'))||1);
   const format=i=>attr(child(level(i),'numFmt'));
   seq.counts.length=index+1;
   seq.counts[index]=seq.counts[index]==null?initial(index):seq.counts[index]+1;
   const label=attr(child(level(index),'lvlText')).slice(0,48);
   if(format(index)==='bullet')return '• ';
   if(format(index)==='none')return '';
   return label.replace(/%([1-9])/g,(_,v)=>{
    const i=v-1,n=seq.counts[i]??initial(i);
    if(/^(?:chineseCounting|japaneseCounting|ideographTraditional)/.test(format(i)))return chinese(n);
    if(/^(?:lower|upper)Letter$/.test(format(i))&&n>=1&&n<=26)return String.fromCharCode((format(i)==='lowerLetter'?96:64)+n);
    return String(n);
   })+' ';
  };
 }
 function styles(xml){
  const doc=xml('word/styles.xml'),byId=new Map(),defaults=all(doc,'docDefaults')[0];
  let normal;
  for(const n of all(doc,'style')){
   byId.set(attr(n,'styleId'),n);
   if(attr(n,'type')==='paragraph'&&attr(n,'default')==='1')normal=n;
  }
  const chain=id=>{
   const result=[];let el=byId.get(id)||normal;
   while(el&&result.length<12&&!result.includes(el)){
    result.push(el);el=byId.get(attr(child(el,'basedOn')));
   }
   return result;
  };
  const number=counters(xml);
  return (p,cell)=>{
   const pp=child(p,'pPr'),id=attr(child(pp,'pStyle')),parents=chain(id);
   const paragraphs=[pp,...parents.map(n=>child(n,'pPr')),child(child(defaults,'pPrDefault'),'pPr')].filter(Boolean);
   const runs=[...parents.map(n=>child(n,'rPr')),child(child(defaults,'rPrDefault'),'rPr')].filter(Boolean);
   const first=(list,key)=>list.map(n=>child(n,key)).find(Boolean);
   const property=key=>first(paragraphs,key);
   const num=property('numPr'),prefix=number(num);
   const styleName=attr(child(parents[0],'name'));
   // w:spacing attributes inherit independently. A local after value
   // need not override the line height supplied by the paragraph style.
   const spacing=paragraphs.map(n=>child(n,'spacing')).filter(Boolean),ind=property('ind');
   const space=key=>{
    for(const n of spacing){const v=attr(n,key);if(v!=='')return v}
    return '';
   };
   // Auto and line-based spacing cannot be sampled as a fixed zero.
   const fixedSpacing=key=>{
    if(/^(?:1|true|on)$/i.test(space(key+'Autospacing'))||space(key+'Lines')!=='')return undefined;
    const value=Number(space(key));
    return Number.isInteger(value)?value:undefined;
   };
   const direct=all(p,'r').filter(n=>child(n,'t')?.textContent.trim());
   const main=direct.reduce((a,n)=>!a||n.textContent.length>a.textContent.length?n:a,null);
   const face=r=>{
    const set=[child(r,'rPr'),...runs,child(pp,'rPr')].filter(Boolean);
    const prop=key=>first(set,key);
    const fonts=set.map(n=>child(n,'rFonts')).filter(Boolean);
    const font=fonts.map(n=>attr(n,'eastAsia')).find(Boolean)||attr(fonts[0],'ascii');
    const color=attr(prop('color'));
    return {font:font.slice(0,64),color:/^[a-f0-9]{6}$/i.test(color)?color:'',size:+attr(prop('sz'))/2||0,bold:!!enabled(prop('b')),underline:!!enabled(prop('u')),italic:!!enabled(prop('i'))};
   };
   const base=face(main);
   return {...base,face,cell,prefix,styleName,heading:/^(?:heading\s*\d|title|标题|副标题)/i.test(styleName)||!!property('outlineLvl'),
    align:attr(property('jc'))||'left',left:+attr(ind,'left')||0,indent:+attr(ind,'firstLine')||0,
    chars:attr(ind,'firstLineChars'),line:+space('line')||0,rule:space('lineRule')||'auto',
    before:fixedSpacing('before'),after:fixedSpacing('after'),
    keepNext:!!enabled(property('keepNext')),keepLines:!!enabled(property('keepLines')),
    widow:enabled(property('widowControl'))??true,
    border:!!enabled(child(property('pBdr'),'bottom'))};
  };
 }
 function geometry(doc){
  const sections=all(doc,'sectPr'),section=sections[sections.length-1],size=child(section,'pgSz'),m=child(section,'pgMar');
  const value=(source,key,fallback)=>{const val=attr(source,key);return val&&Number.isFinite(+val)?+val:fallback};
  const box={w:value(size,'w',11906),h:value(size,'h',16838),footer:value(m,'footer',0),l:value(m,'left',1247),r:value(m,'right',1247),t:value(m,'top',851),b:value(m,'bottom',709)};
  const name=Object.keys(layout.profiles).find(k=>{
   const g=layout.page({...layout.profiles[k],template:k});
   return ['l','r','footer'].every(x=>Math.abs(g[x]-box[x])<=10);
  });
  return {...box,template:name||'legacy',sections:sections.length};
 }
 // Sample only normal body paragraphs. Exclude headings, rows, lists and signatures.
 function sample(paras){
  const groups=new Map();
  for(const p of paras){
   if(!p.prose)continue;
   const {font,size,line,rule,indent,chars,align,before,after,keepNext,keepLines,widow}=p.style;
   if(!font||!size)continue;
   const style={font,size,line,rule,indent,chars,align,before,after,keepNext,keepLines,widow},
    key=JSON.stringify(style);
   if(!groups.has(key))groups.set(key,{style,count:0,weight:0});
   const group=groups.get(key);
   group.count++;group.weight+=Math.min(p.text().length,120);
  }
  return [...groups.values()].sort((a,b)=>b.weight-a.weight)[0];
 }
 const fontName=s=>s.font||'继承字体';
 function description(s){
  const leading=s.line?(s.rule==='auto'?Number((s.line/240).toFixed(2))+' 倍行距':(s.rule==='atLeast'?'最小':'固定')+s.line/20+' 磅'):'继承行距';
  const ind=s.chars!==''?s.chars/100+' 字符':s.indent/20+' 磅';
  const fields=[fontName(s),s.size?s.size+' 磅':'继承字号',leading,'首行 '+ind];
  if(s.align)fields.push(({left:'左对齐',right:'右对齐',center:'居中',both:'两端对齐',distribute:'分散对齐'})[s.align]||'其他对齐');
  if(s.before!==undefined)fields.push('段前 '+s.before/20+' 磅');
  if(s.after!==undefined)fields.push('段后 '+s.after/20+' 磅');
  for(const [key,label] of [['keepNext','与下段同页'],['keepLines','段中不分页'],['widow','孤行控制']])
   if(typeof s[key]==='boolean')fields.push(label+(s[key]?'开启':'关闭'));
  return fields.join(' · ');
 }
 // For user-selected formatting only. Insert properties in WordprocessingML order.
 function helpers(p){
  const ns=p.namespaceURI;
  function ensure(parent,key,later){
   const found=child(parent,key);if(found)return found;
   const el=p.ownerDocument.createElementNS(ns,(p.prefix?p.prefix+':':'')+key);
   const before=Array.from(parent.children).find(n=>later==='*'||later.split(' ').includes(n.localName));
   parent.insertBefore(el,before||null);return el;
  }
  const set=(el,key,value)=>el.setAttributeNS(ns,(p.prefix||'w')+':'+key,String(value));
  return {ensure,set};
 }
 function inline(run,flags,color,id){
  const {ensure,set}=helpers(run),rp=ensure(run,'rPr','*');
  const tail='effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange';
  const afterColor='spacing w kern position sz szCs highlight u '+tail;
  if(officeFaces.valid(id)){
   const fonts=ensure(rp,'rFonts','b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color '+afterColor);
   for(const k of ['asciiTheme','hAnsiTheme','eastAsiaTheme','cstheme','csTheme'])fonts.removeAttributeNS(fonts.namespaceURI,k);
   for(const k of ['ascii','hAnsi','eastAsia','cs'])set(fonts,k,officeFaces.name(id));
  }
  if(flags&5){
   const b=ensure(rp,'b','bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color '+afterColor);
   set(b,'val',flags&1?'1':'0');
   const cs=child(rp,'bCs');if(cs)set(cs,'val',flags&1?'1':'0');
  }
  if(color){
   const c=ensure(rp,'color',afterColor);
   for(const k of ['themeColor','themeTint','themeShade'])c.removeAttributeNS(c.namespaceURI,k);
   set(c,'val',color);
  }
  if(flags&10)set(ensure(rp,'u',tail),'val',flags&2?'single':'none');
 }
 function apply(p,style){
  const ns=p.namespaceURI,{ensure,set}=helpers(p);
  const pp=ensure(p,'pPr','*');
  const afterJc='textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange';
  const tail='contextualSpacing mirrorIndents suppressOverlap jc '+afterJc;
  const afterWidow='numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind '+tail;
  // Explicit zero overrides a true inherited setting. Keep pStyle first.
  for(const [key,value,later] of [
   ['keepNext',style.keepNext,'keepLines pageBreakBefore framePr widowControl '+afterWidow],
   ['keepLines',style.keepLines,'pageBreakBefore framePr widowControl '+afterWidow],
   ['widowControl',style.widow,afterWidow]
  ])if(typeof value==='boolean')set(ensure(pp,key,later),'val',value?1:0);
  if(style.line||style.before!==undefined||style.after!==undefined){
   const spacing=ensure(pp,'spacing','ind '+tail);
   if(style.line){set(spacing,'line',style.line);set(spacing,'lineRule',style.rule)}
   for(const key of ['before','after'])if(Number.isInteger(style[key])){
    // Auto/line-based spacing takes precedence over explicit twips.
    spacing.removeAttributeNS(ns,key+'Lines');
    set(spacing,key+'Autospacing',0);
    set(spacing,key,style[key]);
   }
  }
  const ind=ensure(pp,'ind',tail);
  for(const k of ['firstLineChars','hanging','hangingChars'])ind.removeAttributeNS(ns,k);
  set(ind,'firstLine',style.indent);
  if(style.chars!=='')set(ind,'firstLineChars',style.chars);
  if(style.align)set(ensure(pp,'jc',afterJc),'val',style.align);
  for(const r of kids(p,'r')){
   if(!child(r,'t'))continue;
   const rp=ensure(r,'rPr','*');
   const fonts=ensure(rp,'rFonts','b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange');
   fonts.removeAttributeNS(ns,'eastAsiaTheme');set(fonts,'eastAsia',style.font);
   set(ensure(rp,'sz','szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange'),'val',style.size*2);
  }
 }
 return {kids,child,attr,all,styles,geometry,sample,description,apply,inline};
})();
