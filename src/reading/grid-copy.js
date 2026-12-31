// Opt-in final pass on a Word copy, after page and run formatting.
// ECMA-376 WordprocessingML docGrid. This is a section grid, NOT rendered line counts.
;(()=>{
 'use strict';
 const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const papers=new Map([['A4',[11906,16838]],['A5',[8391,11906]],['Letter',[12240,15840]]]);
 const dimensions=['w','h','t','r','b','l'];
 const mismatch='纸张或页边距与副本不一致，请先核对版心。';
 const complex='行网格仅支持单节单栏的纵向普通文字副本。请在 Word 中核对复杂版式。';
 const locked='文稿含签署、保护或锁定内容，未更改网格。';
 const conflict='已有字符网格或不明确的节设置，请先在 Word 中核对。';
 const failed='无法核实仅更改了行网格，已停止另存。';
 const check=(ok,message=failed)=>{if(!ok)throw Error(message)};
 function snapshot(value,keys){
  const error='请提供完整的纸张、页边距与网格参数。';
  check(value&&typeof value==='object'&&!Array.isArray(value)&&Reflect.ownKeys(value).length===keys.length,error);
  return Object.fromEntries(keys.map(key=>{
   const prop=Object.getOwnPropertyDescriptor(value,key);
   check(prop&&Object.hasOwn(prop,'value'),error);
   return [key,prop.value];
  }));
 }
 function request(layout,options){
  const box=snapshot(layout,['paper',...dimensions]),{rows,columns}=snapshot(options,['rows','columns']);
  const size=papers.get(box.paper);
  check(size&&size[0]===box.w&&size[1]===box.h&&['t','r','b','l'].every(k=>Number.isInteger(box[k])&&box[k]>=0)&&
   box.w-box.l-box.r>=1440&&box.h-box.t-box.b>=1440,mismatch);
  const height=box.h-box.t-box.b;
  check(Number.isInteger(rows)&&rows>=10&&rows<=80,'每页网格行数须为 10 到 80 的整数。');
  check(columns===null||Number.isInteger(columns)&&columns>=10&&columns<=100,'每行字数须为 10 到 100 的整数，或仅指定行网格。');
  // charSpace = 4096 * (requested pitch in pt - Normal character pitch).
  // Neither the selected body size nor the paper width proves that baseline.
  check(columns===null,'无法可靠核定 Word 正文默认样式的基准字距，请仅指定行数。');
  // Largest whole twip that fits the requested number of equal grid intervals.
  // Exact paragraph spacing and snapToGrid overrides must remain untouched.
  const pitch=Math.floor(height/rows);
  check(Math.floor(height/pitch)===rows,'此版心无法用整数网格间距表示所选行数，请调整行数。');
  return {box,pitch};
 }
 function sectionFor(model,box){
  const {pkg}=model,{doc}=pkg,{child,attr,kids}=wordStyle;
  const root=doc.documentElement,body=child(root,'body'),sect=child(body,'sectPr'),ns=root.namespaceURI;
  check(root.childElementCount===1&&sect&&body.lastElementChild===sect&&doc.getElementsByTagNameNS('*','sectPr').length===1&&
   model.paras.length&&!model.unsupported&&!model.media.length&&model.content.every(p=>p.kind==='p'),complex);
  const {guarded,blocks}=letterSmartFormat.inspectWord(model,'套版副本.docx');
  const editable=b=>b.kind==='paragraph'&&!b.locked;
  check(!guarded&&blocks.some(b=>editable(b)&&b.text.trim())&&
   blocks.every(b=>editable(b)||letterFormatSource.readonlyByline(model,b)),locked);
  const allowed=/^(?:\[Content_Types\]\.xml|_rels\/\.rels|docProps\/(?:app|custom|core)\.xml|word\/(?:_rels\/document\.xml\.rels|(?:document|styles|stylesWithEffects|settings|webSettings|numbering|fontTable|theme\/theme\d+)\.xml))$/;
  check(!pkg.headers.size&&!pkg.footers.size&&!pkg.rels.size&&pkg.paths.every(p=>p.endsWith('/')||allowed.test(p)),complex);
  for(const path of ['_rels/.rels','word/_rels/document.xml.rels']){
   for(const link of pkg.xml(path)?.getElementsByTagNameNS('*','Relationship')||[]){
    const type=link.getAttribute('Type')||'';
    check(!/\/(?:header|footer|image|printerSettings|signature|origin)$/i.test(type)&&
     (!/\/settings$/i.test(type)||path.startsWith('word/')&&pkg.paths.includes('word/settings.xml')&&
      ['settings.xml','/word/settings.xml'].includes(link.getAttribute('Target'))),complex);
   }
  }
  for(const n of pkg.xml('[Content_Types].xml').getElementsByTagNameNS('*','Override')){
   const type=n.getAttribute('ContentType')||'';
   check(!/\.(?:header|footer|printerSettings)\+/i.test(type)&&
    (!/\.wordprocessingml\.settings\+xml$/i.test(type)||n.getAttribute('PartName')==='/word/settings.xml'),complex);
  }
  const settings=pkg.xml('word/settings.xml');
  for(const part of [doc,settings,pkg.xml('word/styles.xml'),pkg.xml('word/stylesWithEffects.xml'),pkg.xml('word/numbering.xml')]){
   if(!part)continue;
   for(const node of part.getElementsByTagName('*')){
    check(!/^(?:writeProtection|documentProtection|trackRevisions|readOnlyRecommended|signatureLine|permStart|permEnd)$/i.test(node.localName),locked);
    check(!/^(?:framePr|numPicBullet|drawing|pict|object|fitText|sectPrChange|tbl|altChunk|AlternateContent|mirrorMargins|gutterAtTop|bookFoldPrinting|bookFoldRevPrinting|printTwoOnOne|evenAndOddHeaders|usePrinterMetrics)$/.test(node.localName),complex);
   }
  }
  const {sections,truncated}=wordSections.inspect(doc,settings,()=>null);
  check(!truncated&&sections.length===1&&!sections[0].warnings.length,complex);
  const actual=sections[0].box,margin=child(sect,'pgMar'),size=child(sect,'pgSz'),cols=child(sect,'cols');
  check(dimensions.every(k=>box[k]===actual[k]&&box[k]===model.box[k])&&actual.header<=box.t&&actual.footer<=box.b,mismatch);
  check(['w','h'].every(k=>/^\d+$/.test(attr(size,k)))&&
   ['top','right','bottom','left','header','footer'].every(k=>/^\d+$/.test(attr(margin,k)))&&
   !size.hasAttributeNS(ns,'code')&&(!margin.hasAttributeNS(ns,'gutter')||attr(margin,'gutter')==='0'),mismatch);
  const order=['pgSz','pgMar','pgNumType','cols','docGrid'];
  let last=-1;
  for(const node of sect.children){
   const index=order.indexOf(node.localName);
   check(node.namespaceURI===ns&&index>last&&!node.childElementCount,complex);
   last=index;
  }
  check(kids(sect,'cols').length<=1&&(!cols||!cols.hasAttributeNS(ns,'num')||attr(cols,'num')==='1'),complex);
  const grid=child(sect,'docGrid');
  check(doc.getElementsByTagNameNS('*','docGrid').length===(grid?1:0),conflict);
  if(grid)check(!grid.hasChildNodes()&&[...grid.attributes].every(a=>a.namespaceURI===ns&&
   (a.localName==='type'&&['default','lines'].includes(a.value)||a.localName==='linePitch'&&/^\d+$/.test(a.value))),conflict);
  return sect;
 }
 // Only splice a known empty grid element or append it at the end of sectPr.
 // Build the expected DOM independently; never serialize the body or the styles.
 function rewrite(model,section,pitch){
  const {doc,source}=model.pkg,ns=section.namespaceURI;
  const old=wordStyle.child(section,'docGrid'),prefix=section.prefix||section.lookupPrefix(ns);
  const offset=model.spans().get(model.paras.at(-1).node)?.[1];
  check(prefix&&offset,complex);
  const tail=source.slice(offset);
  check(!/<[!?]/.test(tail),complex);
  const end=tail.lastIndexOf('</'+section.nodeName);
  check(end>0);
  const start=old?tail.lastIndexOf('<'+old.nodeName,end):end;
  check(start>=0);
  const stop=old?tail.slice(0,end).trimEnd().length:end;
  const grid=doc.createElementNS(ns,prefix+':docGrid');
  grid.setAttributeNS(ns,prefix+':type','lines');
  grid.setAttributeNS(ns,prefix+':linePitch',String(pitch));
  if(old)section.replaceChild(grid,old);
  else section.appendChild(grid);
  const tag='<'+grid.nodeName+' '+prefix+':type="lines" '+prefix+':linePitch="'+pitch+'"/>';
  return source.slice(0,offset+start)+tag+tail.slice(stop);
 }
 async function apply(blob,layout,options){
  try{
   const {box,pitch}=request(layout,options);
   check(blob instanceof Blob&&blob.size,'请选择已套版的 DOCX 副本。');
   const open=file=>wordSource.open(new File([file],'网格副本.docx',{type:mime}),{snapshot:true});
   const model=await open(blob),{pkg}=model;
   const section=sectionFor(model,box);
   const bytes=pkg.read('word/document.xml');
   check(bytes[0]!==255&&bytes[0]!==254&&!(bytes[0]===239&&bytes[1]===187&&bytes[2]===191),
    '主文档编码需要转换，请在 Word 中核对后另存。');
   const text=rewrite(model,section,pitch);
   const verify=doc=>check(pkg.doc.isEqualNode(doc));
   const result=await pkg.write(text,verify),copy=await open(result);
   verify(copy.pkg.doc);
   const grid=wordStyle.child(sectionFor(copy,box),'docGrid');
   check(wordStyle.attr(grid,'type')==='lines'&&wordStyle.attr(grid,'linePitch')===String(pitch)&&
    copy.pkg.source===text&&copy.paras.length===model.paras.length&&copy.paras.every((p,i)=>p.text()===model.paras[i].text()));
   check(copy.pkg.paths.length===pkg.paths.length);
   for(const [i,path] of pkg.paths.entries()){
    check(copy.pkg.paths[i]===path);
    if(path==='word/document.xml')continue;
    const a=pkg.read(path),b=copy.pkg.read(path);
    check(a.length===b.length&&a.every((v,j)=>v===b[j]));
   }
   return result;
  }catch(error){
   if(error instanceof Error&&/[\u4e00-\u9fff]/.test(error.message))throw error;
   throw Error(failed);
  }
 }
 globalThis.letterGridCopy=Object.freeze({apply});
})();
