// This compares physical text boundaries, independently of the fast paginator.
// An imported report is evidence supplied by the user, never a trusted host call.
const layoutCheck=(()=>{
 const clean=value=>value.normalize('NFC').replace(/[\s\u0007\u200b\ufeff]/gu,'');
 const family=s=>s.replace(/^[A-Z]{6}\+/,'').toLowerCase().replace(/[-_\s]/g,'').replace(/(regular|normal|psmt)$/,'');
 const short=s=>s.length>28?s.slice(0,27)+'…':s;
 const number=v=>Number.isFinite(v)&&v>0&&v<100000;
 const invalid=()=>{throw Error('报告没有完整、连续的物理页。请使用本次导出的 PDF，或重新采集含正文的逐页 JSON。')};
 const basic=(s,i)=>s==='single'?String(i):s==='dash'?'—'+i+'—':s==='none'?'':null;
 const pageLabel=(s,i,n)=>basic(s,i)??'第'+i+'页共'+n+'页';
 function parse(report){
  const host=report?.engine,src=report?.source;
  if(report?.format!=='letter-layout/v1'||
    !({'Microsoft Word':['Office.js','local-pdf','local-ranges'],WPS:['WPS JS','local-pdf'],PDF:['PDFKit']}[host]?.includes?.(src)))invalid();
  if(report.includesText!==true)throw Error('这份报告没有正文，不能核对页边界。请勾选“含正文”后重新采集，或直接选用 PDF。');
  const physical=src==='local-pdf'||src==='PDFKit';
  if(!physical&&(report.pagination!=='physical-pages'||report.scope!=='body'))invalid();
  const n=report.pageCount;
  if(!Array.isArray(report.pages)||!Number.isInteger(n)||n<1||n>250||report.pages.length!==n)invalid();
  let letters=0,rows=0;
  for(let i=0;i<n;i++){
   const page=report.pages[i];
   if(page?.number!==i+1||typeof page.text!=='string'||(letters+=page.text.length)>500000)invalid();
   if(!physical)continue;
   if(!number(page.width)||!number(page.height)||!Array.isArray(page.lines)||(rows+=page.lines.length)>30000)invalid();
   for(const l of page.lines){
    if(typeof l?.text!=='string'||l.text.length>500000||![l.x,l.y,l.width,l.height].every(v=>Number.isFinite(v)&&Math.abs(v)<100000)||
       !Array.isArray(l.fonts)||l.fonts.length>128||!l.fonts.every(v=>typeof v==='string'&&v.length<=255))invalid();
   }
  }
  return physical;
 }
 function pageData(p,total,style,physical){
  const expected=pageLabel(style,p.number,total);
  let content=clean(p.text),footer=expected&&physical?'unknown':'na';
  let lines=physical?p.lines.filter(l=>clean(l.text)):[];
  if(physical&&expected){
   // PDF extraction sometimes puts the footer between the closing and
   // signature. Require a unique footer in the bottom region, never remove
   // an identical phrase in the body or a guessed digit from an amount.
   const hits=lines.filter(l=>clean(l.text)===expected&&l.y>=p.height*.77);
   if(hits.length===1){
    const index=lines.indexOf(hits[0]),at=content.indexOf(expected);
    if(at>=0){
     let pos=at;
     if(content.indexOf(expected,at+1)>=0){
      const before=clean(lines.slice(0,index).map(l=>l.text).join(''));
      pos=content.startsWith(before+expected)?before.length:-1;
     }
     if(pos>=0){
      content=content.slice(0,pos)+content.slice(pos+expected.length);
      footer='ok';lines.splice(index,1);
     }
    }
   }
  }
  return {content,lines,footer,first:short(clean(lines[0]?.text||content)),last:short(lines.length?clean(lines[lines.length-1].text):content.slice(-28))};
 }
 function firstDiff(a,b){
  let i=0;
  while(i<a.length&&i<b.length&&a[i]===b[i])i++;
  if(i===a.length&&i===b.length)return null;
  if(i&&/[\uD800-\uDBFF]/.test(a[i-1]))i--;
  return {at:Array.from(a.slice(0,i)).length+1,expected:a.slice(i,i+18),actual:b.slice(i,i+18)};
 }
 // A PDF line carries a set of names, not a mapping from characters to fonts.
 const western=/^(?:times(?:new)?roman|arial(?:mt)?|calibri|cambria|aptos|helvetica(?:neue)?|couriernew)$/;
 function inspectBody(want,got,font){
  const reference=new Set((font?.names||[]).map(family).filter(Boolean));
  const out={seen:0,alternate:0,names:[],mixed:0,mixedNames:[],firstMixedRow:null,latin:0,designated:0,unverified:false};
  const face=name=>{
   const id=family(name);
   return reference.has(id)?id:id.replace(/(?:ps)?(?:bolditalic|bold|italic)(?:mt)?$/,'');
  };
  const collect=(list,name)=>{if(list.length<8&&!list.includes(name))list.push(name)};
  const han=s=>s.match(/\p{Script=Han}/gu)?.length||0;
  // Only use unique, ordered matches. A report may omit the header or closing.
  // Equal leftmost and rightmost offsets also disambiguate repeated paragraphs.
  function offsets(page,parts){
   let at=0,gap=false;
   const starts=[];
   for(const text of parts){
    const next=page.indexOf(text,at);
    if(next<0)return null;
    if(next!==at)gap=true;
    starts.push(next);
    at=next+text.length;
   }
   if(!gap&&at===page.length)return starts;
   at=page.length;
   for(let i=parts.length-1;i>=0;i--){
    at=page.lastIndexOf(parts[i],at-parts[i].length);
    if(at!==starts[i])return null;
   }
   return starts;
  }
  const rows=want.lines.map(l=>clean(l.text)),source=clean(want.text);
  const planned=offsets(source,rows),eligible=new Uint8Array(source.length);
  let pending=0;
  for(const [i,l] of want.lines.entries()){
   if(l.role!=='body')continue;
   if(l.probe===false){out.designated++;continue}
   pending+=han(rows[i]);
   if(planned)eligible.fill(1,planned[i],planned[i]+rows[i].length);
  }
  if(!pending)return out;
  out.unverified=true;
  if(!reference.size||!planned||!got.lines.length)return out;
  const lines=got.lines.map(l=>clean(l.text)),starts=offsets(source,lines);
  if(!starts||(source!==got.content&&!offsets(got.content,lines)))return out;
  for(const [i,text] of lines.entries()){
   const start=starts[i];
   if(text.length<4||eligible.subarray(start,start+text.length).includes(0))continue;
   const count=han(text),names=got.lines[i].fonts;
   if(!count||!names.length)continue;
   const ids=names.map(face);
   if(ids.some(id=>!/[\p{L}\p{N}]/u.test(id)||id==='unknown'))continue;
   const other=names.filter((_,j)=>!reference.has(ids[j]));
   pending-=count;
   out.seen++;
   if(other.length===names.length){
    out.alternate++;
    for(const name of names)collect(out.names,name);
   }else if(other.length){
    // Common Latin companions are plausible only if Latin letters or digits are present.
    const unexpected=/[A-Za-z0-9]/.test(text)?other.filter(name=>!western.test(face(name))):other;
    if(!unexpected.length)out.latin++;
    else {
     out.mixed++;
     if(!out.firstMixedRow)out.firstMixedRow=i+1;
     for(const name of unexpected)collect(out.mixedNames,name);
    }
   }
  }
  out.unverified=pending>0;
  return out;
 }
 function lineBreaks(want,got){
  const expected=want.lines.filter(l=>l.role==='body').map(l=>clean(l.text)).filter(Boolean);
  const body=expected.join('');
  if(!body||!got.lines.length)return null;
  const all=got.lines.map(l=>clean(l.text)).join('');
  const start=all.indexOf(body);
  if(start===-1||all.indexOf(body,start+1)!==-1)return null;
  let offset=0;
  const observed=[];
  for(const l of got.lines){
   const text=clean(l.text),end=offset+text.length;
   if(end>start&&offset<start+body.length){
    if(offset<start||end>start+body.length)return null;
    observed.push(text);
   }
   offset=end;
  }
  const d=expected.findIndex((s,i)=>observed[i]!==s);
  return {expected:expected.length,actual:observed.length,different:d>=0,
    first:d<0?null:{line:d+1,expected:short(expected[d]),actual:short(observed[d]||'')}};
 }
 function signature(pages,sign,physical){
  if(!sign?.length)return null;
  const values=sign.map(clean).filter(Boolean),text=values.join('');
  if(!text)return null;
  const index=pages.findIndex(p=>p.content.includes(text));
  const split=index<0&&pages.map(p=>p.content).join('').includes(text);
  if(index<0)return {split,page:null,drift:null};
  const page=pages[index],rows=page.lines;
  // Match the last complete contiguous occurrence, never the sender in a table.
  let centers=[];
  if(physical)for(let i=rows.length-values.length;i>=0;i--){
   if(values.every((s,k)=>s===clean(rows[i+k].text))){
    centers=values.map((_,k)=>rows[i+k].x+rows[i+k].width/2);break;
   }
  }
  return {split:false,page:index+1,centers,drift:centers.length>1?Math.max(...centers)-Math.min(...centers):null};
 }
 function compare(snapshot,report){
  const physical=parse(report),wanted=snapshot.pages,n=report.pageCount;
  const observed=report.pages.map(p=>pageData(p,n,snapshot.pageStyle,physical));
  const expected=wanted.map(p=>clean(physical?p.text:p.body));
  const text=expected.join(''),actual=observed.map(p=>p.content).join('');
  const sameText=!!text&&actual===text;
  const results=[],warnings=[],fonts=new Set();
  let fontLines=0,substituted=0,mixedFontLines=0,unverifiedFontPages=0,unknown=false;
  const mixedFonts=new Set();
  for(let j=0;j<Math.max(n,wanted.length);j++){
   const w=wanted[j],a=observed[j],p=report.pages[j];
   const same=!!w&&!!a&&expected[j]===a.content;
   const empty=!a?.content||!expected[j];
   if(empty)unknown=true;
   const size=physical&&w&&p?Math.abs(w.width-p.width)<=1&&Math.abs(w.height-p.height)<=1:null;
   const breaks=physical&&same?lineBreaks(w,a):null;
   const font=physical&&w&&a?inspectBody(w,a,snapshot.font):null;
   if(font){
    fontLines+=font.seen;substituted+=font.alternate;
    mixedFontLines+=font.mixed;
    if(font.unverified)unverifiedFontPages++;
    for(const name of font.mixedNames)if(mixedFonts.size<8)mixedFonts.add(name);
    for(const name of font.names)if(fonts.size<8)fonts.add(name);
   }
   results.push({page:j+1,same,empty,size,footer:a?.footer||'na',breaks,font,
    expected:w?{first:w.first,last:w.last}:null,actual:a?{first:a.first,last:a.last}:null,
    difference:firstDiff(expected[j]||'',a?.content||'')});
  }
  const sign=signature(observed,snapshot.sign,physical);
  const countSame=n===wanted.length;
  const pagesMatch=sameText&&countSame&&results.every(row=>row.same&&!row.empty);
  if(!countSame)warnings.push('预览 '+wanted.length+' 页，成品 '+n+' 页。');
  if(!sameText)warnings.push('提取的文字或顺序有出入。请先核对标题、日期、表格顺序及稿件版本。');
  else if(!pagesMatch&&!unknown)warnings.push('文字总量和顺序相同，有内容移动到了相邻页。');
  if(unknown&&countSame)warnings.push('存在空页或仅含图片的页面，自动核对无法确认该页内容。');
  if(results.some(r=>r.size===false))warnings.push('纸张尺寸与预览相差超过 1 磅，请核对纸型和缩放。');
  if(results.some(r=>r.footer==='unknown'))warnings.push('有页码未能在页底准确识别。');
  if(sign?.split)warnings.push('署名和日期分散在两页，建议预留整组落款空间。');
  if(sign?.drift>2)warnings.push('落款各行中心相差 '+sign.drift.toFixed(1)+' 磅，请检查缩进和字体。');
  if(substituted)warnings.push('正文有 '+substituted+' 行未检出指定的'+snapshot.font.label+'。PDF 记录了 '+Array.from(fonts).join('、')+'，请检查是否发生字体替换。');
  if(mixedFontLines)warnings.push('正文有 '+mixedFontLines+' 行混用指定字体和 '+Array.from(mixedFonts).join('、')+'。请核实原稿，现有记录无法定位到具体字符。');
  if(unverifiedFontPages)warnings.push('有 '+unverifiedFontPages+' 页的正文字体尚未验全，请核对短行、行序和字体记录。');
  if(results.some(r=>r.breaks?.different))warnings.push('部分正文换行位置不同。请先核对字体和段落缩进。');
  const final=observed[n-1]?.content;
  const srcFromWord=report.source==='local-ranges';
  const trial=!!((physical||srcFromWord)&&sameText&&snapshot.trial&&sign?.page===n&&wanted.length+1===n&&
    final===snapshot.sign.map(clean).join('')&&(srcFromWord||results.slice(0,-1).every(r=>r.size===true))&&
    results.every(r=>r.footer!=='unknown')&&!substituted&&!mixedFontLines&&!unverifiedFontPages);
  return {pagesMatch,sameText,physical,countSame,results,warnings,sign,trial,fontLines,substituted,mixedFontLines,unverifiedFontPages,fonts:Array.from(fonts),
   total:n,expected:wanted.length,firstPage:results.find(r=>!r.same||r.empty||r.size===false||r.breaks?.different||r.footer==='unknown'||r.font?.alternate||r.font?.mixed||r.font?.unverified)?.page??null};
 }
 return Object.freeze({clean,parse,compare});
})();
if(typeof module!=='undefined')module.exports=layoutCheck;
