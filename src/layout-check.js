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
 // Only evaluate a font when a complete Chinese body line can be aligned.
 // A PDF font name alone says nothing about what the OS has installed.
 function inspectBody(want,got,font){
  let seen=0,alternate=0;
  const names=new Set(),reference=new Set(font.names.map(family));
  const rows=want.lines.filter(l=>l.role==='body'&&l.probe!==false);
  const body=rows.map(l=>clean(l.text)).join('');
  if(!body||!reference.size)return {seen,alternate,names:[]};
  let at=0;
  for(const l of got.lines){
   const text=clean(l.text);
   if(text.length<4||!/[\u3400-\u9fff]/.test(text)||!l.fonts.length)continue;
   const next=body.indexOf(text,at);
   if(next<0)continue;
   at=next+text.length;
   seen++;
   if(!l.fonts.some(name=>reference.has(family(name)))){
    alternate++;
    for(const name of l.fonts)if(names.size<8)names.add(name);
   }
  }
  return {seen,alternate,names:Array.from(names)};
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
 const pageSpan=(start,end)=>'第 '+start+(start===end?'':' 至 '+end)+' 页';
 function signature(pages,full,sign,physical,reference){
  if(!sign?.length)return null;
  const values=sign.map(clean).filter(Boolean),text=values.join('');
  if(!text)return null;
  // Match across boundaries before looking at individual pages. A quoted
  // signature earlier in the body must not hide a split at the end.
  const at=full.lastIndexOf(text);
  const missing={split:false,page:null,drift:null};
  if(at<0)return missing;
  if(reference!==full&&(!reference.includes(text)||
     (reference.indexOf(text)!==reference.lastIndexOf(text)||full.indexOf(text)!==at)))return missing;
  const end=at+text.length,last=values[values.length-1];
  const dated=/^\d{4}年\d{1,2}月\d{1,2}日$/.test(last);
  let offset=0;
  const hits=[],dates=[];
  for(const [i,p] of pages.entries()){
   const start=offset;
   offset+=p.content.length;
   if(start>=end||offset<=at||!p.content)continue;
   hits.push(i+1);
   if(dated&&offset>end-last.length)dates.push(i+1);
  }
  const index=hits[0]-1,split=hits.length>1;
  const location={split,page:split?null:index+1,hits,dates};
  if(split)return {...location,drift:null};
  const page=pages[index],rows=page.lines;
  // Match the last complete contiguous occurrence, never the sender in a table.
  let centers=[];
  if(physical)for(let i=rows.length-values.length;i>=0;i--){
   if(values.every((s,k)=>s===clean(rows[i+k].text))){
    centers=values.map((_,k)=>rows[i+k].x+rows[i+k].width/2);break;
   }
  }
  return {...location,centers,drift:centers.length>1?Math.max(...centers)-Math.min(...centers):null};
 }
 function compare(snapshot,report){
  const physical=parse(report),wanted=snapshot.pages,n=report.pageCount;
  const observed=report.pages.map(p=>pageData(p,n,snapshot.pageStyle,physical));
  const expected=wanted.map(p=>clean(physical?p.text:p.body));
  const text=expected.join(''),actual=observed.map(p=>p.content).join('');
  const sameText=!!text&&actual===text;
  const results=[],warnings=[],fonts=new Set();
  let fontLines=0,substituted=0,unknown=false;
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
    for(const name of font.names)if(fonts.size<8)fonts.add(name);
   }
   results.push({page:j+1,same,empty,size,footer:a?.footer||'na',breaks,font,
    expected:w?{first:w.first,last:w.last}:null,actual:a?{first:a.first,last:a.last}:null,
    difference:firstDiff(expected[j]||'',a?.content||'')});
  }
  const sign=signature(observed,actual,snapshot.sign,physical,text);
  const previewSign=signature(expected.map(content=>({content})),text,snapshot.sign,false,text);
  const span=hits=>pageSpan(hits[0],hits[hits.length-1]);
  // Missing pages and image-only pages require different explanations.
  let tail=n;
  while(tail&&!observed[tail-1].content&&!observed[tail-1].lines.length)tail--;
  // The preview and the finished document can agree and still leave the
  // entire signature on its own page. Images are not part of this check.
  const isolated=!!(tail>1&&sign?.page===tail&&observed[tail-1].content===snapshot.sign.map(clean).join(''));
  for(const row of results){
   row.notes=[];
   if(row.page>tail&&row.page<=n)row.notes.push('疑似空白尾页');
   if(isolated&&row.page===tail)row.notes.push('仅检出落款');
   if(sign?.hits?.includes(row.page)){
    if(sign.split)row.notes.push('落款跨页');
    if(sign.split&&sign.dates.includes(row.page))row.notes.push(sign.dates.length>1?'日期跨页':'落款日期');
    if(sign.drift>2)row.notes.push('落款偏移');
    if(sign.page&&previewSign?.page&&sign.page!==previewSign.page)row.notes.push('落款移页');
   }
  }
  const countSame=n===wanted.length;
  const pagesMatch=sameText&&countSame&&results.every(row=>row.same&&!row.empty);
  if(!countSame)warnings.push('预览 '+wanted.length+' 页，成品 '+n+' 页。');
  if(!sameText)warnings.push('提取的文字或顺序有出入。请先核对标题、日期、表格顺序及稿件版本。');
  else if(!pagesMatch&&!unknown)warnings.push('文字总量和顺序相同，有内容移动到了相邻页。');
  if(tail<n)warnings.push('成品'+pageSpan(tail+1,n)+'未提取到正文文字，可能是空白尾页、图片页或文字无法识别，请查看原页。');
  if(isolated)warnings.push('成品第 '+tail+' 页仅检出落款文字。请核对上一页结语、附件和本页图片，确认是否需要整组落款单独成页。');
  if(unknown&&countSame&&results.slice(0,tail).some(r=>r.empty))warnings.push('存在空页或仅含图片的页面，自动核对无法确认该页内容。');
  if(results.some(r=>r.size===false))warnings.push('纸张尺寸与预览相差超过 1 磅，请核对纸型和缩放。');
  if(results.some(r=>r.footer==='unknown'))warnings.push('有页码未能在页底准确识别。');
  if(previewSign?.split&&!sign?.split&&sign?.page)
   warnings.push('模拟预览落款跨'+span(previewSign.hits)+'，成品落款集中在第 '+sign.page+' 页。');
  if(sign?.split){
   const date=sign.dates.length?'，日期'+(sign.dates.length>1?'跨':'在')+span(sign.dates):'';
   warnings.push('成品落款跨'+span(sign.hits)+date+'，请检查整组落款的分页。');
  }else if(sign?.page&&previewSign?.page&&sign.page!==previewSign.page){
   warnings.push('落款位置不同，预览第 '+previewSign.page+' 页，成品第 '+sign.page+' 页。');
  }else if(sign&&!sign.page&&previewSign?.hits){
   warnings.push('未能可靠定位成品落款，请对照预览'+span(previewSign.hits)+'核对署名和日期。');
  }
  if(sign?.drift>2)warnings.push('第 '+sign.page+' 页落款各行中心相差 '+sign.drift.toFixed(1)+' 磅，请检查缩进和字体。');
  if(substituted)warnings.push('正文有 '+substituted+' 行未检出指定的'+snapshot.font.label+'。PDF 记录了 '+Array.from(fonts).join('、')+'，请检查是否发生字体替换。');
  if(results.some(r=>r.breaks?.different))warnings.push('部分正文换行位置不同。请先核对字体和段落缩进。');
  const srcFromWord=report.source==='local-ranges';
  const trial=!!((physical||srcFromWord)&&sameText&&snapshot.trial&&isolated&&tail===n&&wanted.length+1===n&&
    (srcFromWord||results.slice(0,-1).every(r=>r.size===true))&&
    results.every(r=>r.footer!=='unknown')&&!substituted);
  return {pagesMatch,sameText,physical,countSame,results,warnings,sign,isolated,trial,fontLines,substituted,fonts:Array.from(fonts),
   total:n,expected:wanted.length,firstPage:results.find(r=>r.notes.length||!r.same||r.empty||r.size===false||r.breaks?.different||r.footer==='unknown'||r.font?.alternate)?.page??null};
 }
 return Object.freeze({clean,parse,compare});
})();
if(typeof module!=='undefined')module.exports=layoutCheck;
