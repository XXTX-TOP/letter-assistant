// Explicit opt-in on a DOCX snapshot. Indices refer to all direct body
// tables, including disabled ones. Never address a table by its text.
;(()=>{
 'use strict';
 const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const failed='无法确认只有选中表格的边框发生变化，已停止生成副本。';
 const check=(ok,message=failed)=>{if(!ok)throw Error(message)};
 const protectedDoc='文稿含签署、保护或锁定内容，请保留原件。';
 const complex='表格结构或格式复杂，请在 Word 中处理。';
 const props={
  tbl:['tblStyle','tblW','jc','tblCellSpacing','tblInd','tblBorders','shd','tblLayout','tblCellMar','tblLook','tblCaption','tblDescription'],
  tc:['tcW','tcBorders','shd','noWrap','tcMar','vAlign'],
  tr:['cantSplit','trHeight','tblHeader','jc']
 };
 const sides=['top','left','bottom','right','insideH','insideV'];
 const plain=node=>Array.from(node.childNodes).every(n=>n.nodeType===1||n.nodeType===3&&!n.nodeValue.trim());
 function ordinaryBorders(b){
  const seen=new Set();
  if(!plain(b)||b.attributes.length)return false;
  for(const side of b.children){
   if(!sides.includes(side.localName)||seen.has(side.localName)||side.hasChildNodes()||
    !/^(nil|none|single|double|dotted|dashed)$/.test(wordStyle.attr(side)))return false;
   for(const a of side.attributes)if(a.namespaceURI!==b.namespaceURI||
    !/^(val|sz|space|color|themeColor|themeTint|themeShade)$/.test(a.localName))return false;
   seen.add(side.localName);
  }
  return true;
 }
 // Also validate the insertion point. Never discard uncommon properties
 // (diagonals, extensions, revisions) by replacing an entire property set.
 function ordinary(owner,childName){
  const kind=owner.localName,first=owner.firstElementChild;
  const pr=first?.localName===kind+'Pr'?first:null;
  if(!plain(owner)||(pr||owner).lookupNamespaceURI('w')!==owner.namespaceURI)return false;
  let n=pr?pr.nextElementSibling:first;
  if(kind==='tbl'){
   if(n?.localName!=='tblGrid')return false;
   n=n.nextElementSibling;
  }
  for(;n;n=n.nextElementSibling)if(n.localName!==childName)return false;
  if(!pr)return true;
  if(!plain(pr))return false;
  let last=-1;
  for(const n of pr.children){
   const i=props[kind].indexOf(n.localName);
   if(i<=last)return false;
   last=i;
   if(n.localName.endsWith('Borders')){
    if(!ordinaryBorders(n))return false;
   }else if(['tcMar','tblCellMar'].includes(n.localName)){
    if(!plain(n)||Array.from(n.children).some(c=>!sides.slice(0,4).includes(c.localName)||c.childElementCount))return false;
   }else if(n.childElementCount)return false;
   if(n.localName==='tblStyle'&&!['TableNormal','TableGrid'].includes(wordStyle.attr(n)))return false;
   if(n.localName==='tblCellSpacing'&&wordStyle.attr(n,'w')!=='0')return false;
  }
  return true;
 }
 // Keep ordinary paragraph and run formatting, but never infer safety
 // from a paragraph merely having visible text.
 const paragraphPr=new Set('pStyle keepNext keepLines widowControl suppressLineNumbers suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents jc textAlignment outlineLvl'.split(' '));
 const runPr=new Set('rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid color spacing w kern position sz szCs highlight u shd vertAlign rtl cs lang eastAsianLayout'.split(' '));
 function simplePr(node,allowed){
  return plain(node)&&Array.from(node.children).every(n=>
   allowed===paragraphPr&&n.localName==='rPr'?simplePr(n,runPr):allowed.has(n.localName)&&!n.hasChildNodes());
 }
 function simpleText(p,cell){
  if(p.node.parentNode!==cell||p.header||!p.editable||p.locked||p.omitted||p.pictures().length||
   p.parts.some(t=>t.kind==='text'&&!t.editable)||!plain(p.node))return false;
  for(const n of p.node.children){
   if(n.localName==='pPr'&&n===p.node.firstElementChild&&simplePr(n,paragraphPr))continue;
   if(n.localName!=='r'||!plain(n))return false;
   for(const c of n.children){
    if(c.localName==='rPr'&&c===n.firstElementChild&&simplePr(c,runPr))continue;
    if(c.localName==='t'&&!c.childElementCount)continue;
    if(c.hasChildNodes()||!['tab','br','cr'].includes(c.localName))return false;
    if(c.localName==='br'&&!['','textWrapping'].includes(wordStyle.attr(c,'type')))return false;
   }
  }
  return true;
 }
 function reasonFor(table,item){
  const {kids,child,attr}=wordStyle;
  const ns=table.namespaceURI,grid=child(table,'tblGrid'),rows=kids(table,'tr');
  for(const n of table.getElementsByTagName('*')){
   if(n.localName==='tbl')return '含嵌套表格。';
   if(/^(gridSpan|hMerge|vMerge|gridBefore|gridAfter)$/.test(n.localName))return '含合并或跨列单元格。';
   if(/^(drawing|pict|object)$/.test(n.localName))return '表内含图片或对象。';
   if(n.namespaceURI!==ns)return complex;
  }
  if(rows.length<2)return '至少需要一行表头和一行数据。';
  if(!ordinary(table,'tr')||!grid||!plain(grid)||!grid.childElementCount||grid.childElementCount>63||
   Array.from(grid.children).some(c=>c.localName!=='gridCol'||c.childElementCount||!/^0*[1-9]\d*$/.test(attr(c,'w'))))return '表格属性或列宽不适用。';
  if(item.rows.length!==rows.length||item.widths.length!==grid.childElementCount)return complex;
  for(const [i,row] of rows.entries()){
   const cells=kids(row,'tc');
   if(!ordinary(row,'tc')||cells.length!==grid.childElementCount||cells.length!==item.rows[i].length||
    i&&child(child(row,'trPr'),'tblHeader'))return '行列不齐或含多行表头。';
   for(const [j,cell] of cells.entries()){
    const ps=item.rows[i][j].ps;
    if(!ordinary(cell,'p')||!ps.length||ps.length!==kids(cell,'p').length)return complex;
    if(!ps.every(p=>simpleText(p,cell)))return complex;
   }
  }
  return '';
 }
 function blocked(model){
  const {pkg}=model,{doc}=pkg;
  if(doc.documentElement.namespaceURI!=='http://schemas.openxmlformats.org/wordprocessingml/2006/main')return '请先在 Word 中另存为普通 DOCX。';
  const root=doc.documentElement,body=wordStyle.child(root,'body');
  if(root.childElementCount!==1||!body||Array.from(body.children).some(n=>!['p','tbl','sectPr'].includes(n.localName)))return '正文含跨段标记或其他特殊结构。';
  if(model.released||model.locked||pkg.template||model.paras.some(p=>p.locked))return protectedDoc;
  if(model.unsupported!==0||![0,1].includes(model.box.sections))return '含不支持的对象、域、修订或多节版式。';
  if(letterSmartFormat.inspectWord(model,'三线表副本.docx').guarded)return protectedDoc;
  const bytes=pkg.read('word/document.xml');
  if(bytes[0]===255||bytes[0]===254||bytes[0]===239&&bytes[1]===187&&bytes[2]===191)return '请使用无字节序标记的 UTF-8 版 DOCX。';
  const settings=pkg.xml('word/settings.xml');
  if(settings?.getElementsByTagNameNS('*','trackRevisions').length)return '文稿含修订设置。';
  for(const rel of pkg.xml('word/_rels/document.xml.rels')?.getElementsByTagNameNS('*','Relationship')||[]){
   if(/\/settings$/i.test(rel.getAttribute('Type'))&&!/^(?:\/word\/|\.\/)?settings\.xml$/.test(rel.getAttribute('Target')))return protectedDoc;
  }
  for(const part of pkg.xml('[Content_Types].xml').getElementsByTagNameNS('*','Override')){
   if(/wordprocessingml\.settings\+xml$/i.test(part.getAttribute('ContentType'))&&part.getAttribute('PartName')!=='/word/settings.xml')return protectedDoc;
  }
  for(const n of doc.getElementsByTagName('*')){
   if(/Change$|^(?:signatureline|bookmarkStart|bookmarkEnd|ins|del|delText|moveFrom.*|moveTo.*|cellIns|cellDel|cellMerge|permStart|permEnd|lock|sdt|fldChar|fldSimple|instrText|altChunk|customXml.*Range.*)$/i.test(n.localName))return protectedDoc;
  }
  // Tables are opaque to the paragraph formatter. Check status lines and
  // signature cells too, even when the document consists only of tables.
  for(const p of model.paras){
   const s=p.text().replace(/[\s\u200b\ufeff]/gu,'');
   if(/签[字名署发收章]|盖章|公章|印章|用印|signature|signedby/i.test(s)||s.includes('{{')||s.includes('}}'))return protectedDoc;
   if(/定稿|归档|附[件表录图]/u.test(s)&&letterFormatSource.fromText(p.text()).blocks.some(b=>b.locked))return '含定稿标记或附件区域。';
  }
  return '';
 }
 function bodyTables(model){
  const body=wordStyle.child(model.pkg.doc.documentElement,'body');
  return wordStyle.kids(body,'tbl');
 }
 function inspect(model){
  check(Array.isArray(model?.tables),'请先读取 Word 原稿。');
  if(!model.tables.length)return [];
  let tables=[],stop;
  try{
   tables=bodyTables(model);
   stop=tables.length!==model.tables.length?failed:blocked(model);
  }catch{stop='无法确认文稿的保护状态。'}
  return model.tables.map((item,index)=>{
   const rows=item.rows.length,cols=item.widths.length;
   let reason=stop;
   if(!reason)try{reason=reasonFor(tables[index],item)}catch{reason=complex}
   return {index,rows,cols,eligible:!reason,reason,summary:'表 '+(index+1)+' · '+rows+' 行 × '+(cols||'未知')+' 列'};
  });
 }
 // Pair real elements with source offsets, as wordSource does for paragraphs.
 // Preserve literal runs, comments, entity spellings and all unselected tables.
 function offsets({doc,source}){
  const nodes=doc.getElementsByTagName('*'),stack=[],ranges=new WeakMap();
  let i=0,k=0;
  while((i=source.indexOf('<',i))!==-1){
   const skip=source.startsWith('\x3c!--',i)?'-->':source.startsWith('<![CDATA[',i)?']]>':source.startsWith('<?',i)?'?>':'';
   if(skip){
    const end=source.indexOf(skip,i+2);
    check(end>=0);i=end+skip.length;continue;
   }
   let j=i+1;
   for(;j<source.length&&source[j]!=='>';j++){
    const quote=source[j];
    if(quote==='"'||quote==="'"){j=source.indexOf(quote,j+1);check(j>=0)}
   }
   check(j<source.length);
   const tag=source.slice(i+1,j),name=/^\/?([^\s/]+)/.exec(tag)?.[1];
   if(!tag.startsWith('/')){
    const node=nodes[k++];
    check(node&&node.nodeName===name);
    stack.push({node,start:i,open:j+1});
   }
   if(tag.startsWith('/')||tag.endsWith('/')){
    const entry=stack.pop();
    check(entry?.node.nodeName===name);
    if(/^(tbl|tc|tblPr|tcPr)$/.test(entry.node.localName)||/^(tbl|tc|tblPr|tcPr)$/.test(entry.node.parentNode.localName))
     ranges.set(entry.node,{start:entry.start,open:entry.open,close:i,end:j+1});
   }
   i=j+1;
  }
  check(!stack.length&&k===nodes.length);
  return ranges;
 }
 function rewrite(pkg,tables){
  const {doc,source}=pkg,ranges=offsets(pkg),changes=[],cache=new Map();
  const {child,kids}=wordStyle;
  function set(owner,top,bottom){
   const kind=owner.localName,pr=child(owner,kind+'Pr'),tag=kind+'Borders',old=child(pr,tag);
   const order=props[kind];
   const next=pr?Array.from(pr.children).find(n=>order.indexOf(n.localName)>order.indexOf(tag)):owner.firstElementChild;
   let xml='<w:'+tag+'>';
   for(const side of sides){
    const size=side==='top'?top:side==='bottom'?bottom:0;
    xml+='<w:'+side+(size?' w:val="single" w:sz="'+size+'" w:space="0" w:color="000000"':' w:val="nil"')+'/>';
   }
   xml+='</w:'+tag+'>';
   if(!pr)xml='<w:'+kind+'Pr>'+xml+'</w:'+kind+'Pr>';
   if(!cache.has(xml)){
    const wrap='<root xmlns:w="'+owner.namespaceURI+'">'+xml+'</root>';
    const root=new DOMParser().parseFromString(wrap,'application/xml').documentElement;
    check(root.localName==='root'&&root.childElementCount===1);
    cache.set(xml,root.firstElementChild);
   }
   const border=doc.importNode(cache.get(xml),true);
   if(old){
    const {start,end}=ranges.get(old);
    changes.push({start,end,xml});
    old.replaceWith(border);
   }else{
    const {start,open,close,end}=ranges.get(pr||owner);
    if(start===close){
     check(pr&&source.slice(open-2,open)==='/>');
     changes.push({start:open-2,end,xml:'>'+xml+'</'+pr.nodeName+'>'});
    }else{
     const pos=next?ranges.get(next).start:close;
     changes.push({start:pos,end:pos,xml});
    }
    (pr||owner).insertBefore(border,next||null);
   }
  }
  for(const table of tables){
   set(table,12,12);
   const rows=kids(table,'tr');
   // Give both sides of shared edges the same value. Word can otherwise
   // prefer a cell border over a table border, including inherited grids.
   rows.forEach((row,i)=>{
    for(const cell of kids(row,'tc'))set(cell,i===0?12:i===1?6:0,i===0?6:i===rows.length-1?12:0);
   });
  }
  let cursor=0;
  const parts=[];
  for(const {start,end,xml} of changes.sort((a,b)=>a.start-b.start)){
   check(start>=cursor&&end>=start&&end<=source.length);
   parts.push(source.slice(cursor,start),xml);cursor=end;
  }
  return parts.join('')+source.slice(cursor);
 }
 async function apply(blob,indices){
  try{
   check(blob instanceof Blob&&blob.size&&(!(blob instanceof File)||/\.docx$/i.test(blob.name)),'请选择普通 DOCX 副本。');
   const invalid='请重新勾选要处理的表格。';
   check(Array.isArray(indices)||indices instanceof Set,invalid);
   const selected=Array.from(indices);
   check(selected.length&&new Set(selected).size===selected.length&&selected.every(i=>Number.isSafeInteger(i)&&i>=0),invalid);
   const open=file=>wordSource.open(new File([file],'三线表副本.docx',{type:mime}),{snapshot:true});
   const model=await open(blob),{pkg}=model,report=inspect(model),tables=bodyTables(model);
   for(const i of selected){
    check(i<report.length,invalid);
    check(report[i].eligible,'表 '+(i+1)+' 无法套用三线表。'+report[i].reason);
   }
   const text=rewrite(pkg,selected.map(i=>tables[i]));
   if(text===pkg.source)return blob;
   const verify=doc=>check(pkg.doc.isEqualNode(doc));
   const result=await pkg.write(text,verify);
   const copy=await open(result);
   verify(copy.pkg.doc);
   check(copy.pkg.source===text&&copy.tables.length===tables.length&&copy.paras.length===model.paras.length&&
    copy.paras.every((p,i)=>p.text()===model.paras[i].text()));
   check(pkg.paths.length===copy.pkg.paths.length);
   for(const [i,path] of pkg.paths.entries()){
    check(path===copy.pkg.paths[i]);
    if(path==='word/document.xml')continue;
    const a=await pkg.resource(path,48*1024*1024),b=await copy.pkg.resource(path,48*1024*1024);
    check(a.length===b.length&&a.every((byte,j)=>byte===b[j]));
   }
   return result;
  }catch(e){
   if(e instanceof Error&&/[\u4e00-\u9fff]/.test(e.message))throw e;
   throw Error(failed);
  }
 }
 globalThis.letterTableCopy=Object.freeze({inspect,apply});
})();
