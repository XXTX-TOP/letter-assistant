// Opt-in last pass on an already formatted copy. Do not use an existing
// header/footer as a destination, even if its visible text appears empty.
;(()=>{
 'use strict';
 const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const r='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const rel='http://schemas.openxmlformats.org/package/2006/relationships';
 const ct='http://schemas.openxmlformats.org/package/2006/content-types';
 const types='[Content_Types].xml',links='word/_rels/document.xml.rels',settings='word/settings.xml',main='word/document.xml';
 const fonts=new Set(['宋体','仿宋','仿宋_GB2312','黑体','楷体','楷体_GB2312','华文中宋','方正小标宋简体',
  'Times New Roman','Arial','Calibri','Cambria','Georgia','Helvetica','Courier New','Aptos']);
 const invalid='请核对页码位置、样式、字体和字号（8 至 24 磅，半磅步进）。';
 const conflict='原稿已有页眉、页脚或冲突的页面设置，请在 Word 中处理，原件未改动。';
 const simple='仅可为单节、单栏、纵向的普通文字稿新增页码。';
 const locked='文稿含签署、保护、修订、域或锁定内容，未添加页码。';
 const failed='未能核实页码副本的完整性，已停止另存。';
 const check=(ok,message=failed)=>{if(!ok)throw Error(message)};
 function readOptions(value){
  check(value&&typeof value==='object'&&!Array.isArray(value)&&Reflect.ownKeys(value).length===4,invalid);
  const get=key=>Object.getOwnPropertyDescriptor(value,key)?.value;
  const position=get('position'),style=get('style'),font=get('font'),size=get('size');
  check(['center','inside','outside','left','right'].includes(position)&&['number','dash','of'].includes(style)&&
   fonts.has(font)&&typeof size==='number'&&Number.isInteger(size*2)&&size>=8&&size<=24,invalid);
  // Only the new footer paragraph gets a fixed line box. A large body grid
  // must not make the footer consume a full grid interval.
  return {position,style,font,size,line:Math.ceil(size*25)};
 }
 function footer({font,size,style,line},align){
  const format='<w:rPr><w:rFonts w:ascii="'+font+'" w:hAnsi="'+font+'" w:eastAsia="'+font+'" w:cs="'+font+'"/>'+
   '<w:sz w:val="'+size*2+'"/><w:szCs w:val="'+size*2+'"/></w:rPr>';
  const run=xml=>'<w:r>'+format+xml+'</w:r>';
  const text=value=>run('<w:t xml:space="preserve">'+value+'</w:t>');
  // Cache a fallback only. Mark each field dirty, never enable global field updates.
  const field=name=>run('<w:fldChar w:fldCharType="begin" w:dirty="true"/>')+
   run('<w:instrText xml:space="preserve"> '+name+' </w:instrText>')+
   run('<w:fldChar w:fldCharType="separate"/>')+text('1')+run('<w:fldChar w:fldCharType="end"/>');
  const page=field('PAGE');
  const body=style==='of'?text('第 ')+page+text(' 页 共 ')+field('NUMPAGES')+text(' 页'):
   style==='dash'?text('— ')+page+text(' —'):page;
  return '<w:ftr xmlns:w="'+w+'"><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="'+line+'" w:lineRule="exact"/>'+
   '<w:ind w:left="0" w:right="0" w:firstLine="0"/><w:jc w:val="'+align+'"/></w:pPr>'+body+'</w:p></w:ftr>';
 }
 function inspect(model,options){
  const {pkg}=model,{doc}=pkg,{attr,child}=wordStyle;
  const root=doc.documentElement,body=child(root,'body'),sect=child(body,'sectPr');
  check(!pkg.headers.size&&!pkg.footers.size&&!pkg.paths.some(p=>/^word\/(?:_rels\/)?(?:header|footer)/i.test(p))&&
   !['headerReference','footerReference','titlePg'].some(k=>doc.getElementsByTagNameNS('*',k).length),conflict);
  check(root.namespaceURI===w&&root.childElementCount===1&&sect&&sect===body.lastElementChild&&
   doc.getElementsByTagNameNS('*','sectPr').length===1&&!model.unsupported&&!model.media.length&&
   model.paras.length&&model.content.every(p=>p.kind==='p'),simple);
  const {guarded,blocks}=letterSmartFormat.inspectWord(model,'套版副本.docx');
  const editable=b=>b.kind==='paragraph'&&!b.locked;
  check(!guarded&&blocks.some(b=>editable(b)&&b.text.trim())&&
   blocks.every(b=>editable(b)||letterFormatSource.readonlyByline(model,b)),locked);
  const allowed=/^(?:\[Content_Types\]\.xml|_rels\/\.rels|docProps\/(?:app|custom|core)\.xml|word\/(?:_rels\/document\.xml\.rels|(?:document|styles|stylesWithEffects|settings|webSettings|numbering|fontTable|theme\/theme\d+)\.xml))$/;
  check(!pkg.rels.size&&pkg.paths.every(p=>allowed.test(p)||p.endsWith('/')),simple);
  const config=pkg.xml(settings);
  for(const part of [doc,config,pkg.xml('word/styles.xml'),pkg.xml('word/stylesWithEffects.xml'),pkg.xml('word/numbering.xml')]){
   if(!part)continue;
   for(const n of part.getElementsByTagName('*')){
    check(!/^(?:signatureLine|writeProtection|documentProtection|trackRevisions|readOnlyRecommended|permStart|permEnd|ins|del|moveFrom|moveTo|fldSimple|fldChar|instrText|sdt|.*PrChange)$/i.test(n.localName),locked);
    check(!/^(?:framePr|numPicBullet|drawing|pict|tbl|object|fitText|altChunk|AlternateContent|mirrorMargins|gutterAtTop|bookFoldPrinting|bookFoldRevPrinting|printTwoOnOne|rtlGutter|usePrinterMetrics)$/.test(n.localName),simple);
   }
  }
  const {sections,truncated}=wordSections.inspect(doc,config,()=>null);
  check(!truncated&&sections.length===1&&!sections[0].warnings.length,simple);
  const {box}=sections[0];
  check(box.w<box.h&&box.header<=box.t&&box.footer>0&&box.b-box.footer>=options.line&&
   box.w-box.l-box.r>=Math.max(1440,options.size*(options.style==='of'?320:120))&&box.h-box.t-box.b>=1440,
   '页脚空间不足或纸张方向异常，请先核对页边距。');
  const order=['pgSz','pgMar','pgNumType','cols','docGrid'];
  let last=-1;
  for(const n of sect.children){
   const index=order.indexOf(n.localName);
   check(index>last&&n.namespaceURI===w&&!n.childElementCount,simple);
   last=index;
  }
  const cols=child(sect,'cols'),num=child(sect,'pgNumType'),mar=child(sect,'pgMar');
  check((!cols||!cols.hasAttributeNS(w,'num')||attr(cols,'num')==='1')&&
   (!mar.hasAttributeNS(w,'gutter')||attr(mar,'gutter')==='0')&&
   (!num||[...num.attributes].every(a=>a.namespaceURI===w&&
    (a.localName==='fmt'&&a.value==='decimal'||a.localName==='start'&&a.value==='1'))),conflict);
  return {sect,config};
 }
 function packageInfo(pkg){
  const manifest=pkg.xml(types).documentElement,rels=pkg.xml(links)?.documentElement;
  check(manifest.namespaceURI===ct&&manifest.localName==='Types'&&
   (!rels||rels.namespaceURI===rel&&rels.localName==='Relationships'),simple);
  const declared=new Set(),ids=new Set(),paths=new Set(pkg.paths);
  for(const item of manifest.children){
   const type=item.getAttribute('ContentType')||'';
   check(item.namespaceURI===ct&&!/(?:footer|header|signature|printerSettings)/i.test(type),conflict);
   if(item.localName==='Default'){
    check(!/\.settings\+xml$/i.test(type),conflict);
    continue;
   }
   const part=item.getAttribute('PartName')||'';
   check(item.localName==='Override'&&part.startsWith('/')&&paths.has(part.slice(1))&&!declared.has(part),conflict);
   check((part==='/'+settings)===(type===mimeSettings),conflict);
   declared.add(part);
  }
  let hasSettings=false;
  for(const path of ['_rels/.rels',links]){
   const root=path===links?rels:pkg.xml(path).documentElement;
   if(!root)continue;
   const seen=path===links?ids:new Set();
   for(const link of root.children){
    const id=link.getAttribute('Id'),kind=link.getAttribute('Type')||'',target=link.getAttribute('Target')||'';
    check(link.namespaceURI===rel&&link.localName==='Relationship'&&id&&!seen.has(id)&&
     !/\/(?:footer|header|image|signature|origin|printerSettings)$/i.test(kind)&&
     (!link.hasAttribute('TargetMode')||link.getAttribute('TargetMode')==='Internal'),conflict);
    seen.add(id);
    const resolved=target.startsWith('/')?target.slice(1):(path===links?'word/':'')+target;
    check(paths.has(resolved),conflict);
    if(resolved===settings||/\/settings$/i.test(kind)){
     check(!hasSettings&&path===links&&resolved===settings&&kind===r+'/settings',conflict);
     hasSettings=true;
    }
   }
  }
  check(hasSettings===paths.has(settings)&&hasSettings===declared.has('/'+settings),conflict);
  let index=1;
  return {rels,manifest,next(){
   while(ids.has('rId'+index))index++;
   return 'rId'+index++;
  }};
 }
 const mimePrefix='application/vnd.openxmlformats-officedocument.wordprocessingml.';
 const mimeSettings=mimePrefix+'settings+xml';
 // Never reserialize existing XML. Reject ambiguous entry points or transcoding.
 function insert(pkg,path,parent,fragment,before,offset=0){
  const raw=pkg.read(path),source=new TextDecoder('utf-8',{fatal:true}).decode(raw);
  check(raw[0]!==239&&!/<[!?]/.test((offset?source.slice(offset):source).replace(/^<\?xml\s[^?]*\?>/,'')),simple);
  const end=source.lastIndexOf('</'+parent.nodeName);
  if(end<offset){
   check(!before&&parent===parent.ownerDocument.documentElement&&!parent.hasChildNodes()&&source.trimEnd().endsWith('/>'));
   const at=source.lastIndexOf('/>');
   return source.slice(0,at)+'>'+fragment+'</'+parent.nodeName+'>'+source.slice(at+2);
  }
  const at=before?source.indexOf('<'+before.nodeName,offset):end;
  check(at>=offset&&at<=end);
  return source.slice(0,at)+fragment+source.slice(at);
 }
 // Support the simple settings sequence used by the plain-text and DOCX writers.
 function parity(config,mirror,pkg,updates){
  const root=config?.documentElement;
  if(!root){
   if(mirror)updates.set(settings,'<w:settings xmlns:w="'+w+'"><w:evenAndOddHeaders/></w:settings>');
   return mirror;
  }
  check(root.namespaceURI===w&&root.localName==='settings',conflict);
  const flags=config.getElementsByTagNameNS('*','evenAndOddHeaders');
  if(flags.length){
   const n=flags[0],v=n.getAttributeNS(w,'val')??'true';
   check(flags.length===1&&n.namespaceURI===w&&n.parentNode===root&&/^(?:0|1|true|false|on|off)$/.test(v),conflict);
   const enabled=/^(?:1|on|true)$/.test(v);
   check(enabled||!mirror,conflict);
   return enabled;
  }
  if(!mirror)return false;
  let before;
  for(const el of root.children){
   if(el.namespaceURI===w&&/^(?:view|zoom|proofState|defaultTabStop|stylePaneFormatFilter|embedTrueTypeFonts|saveSubsetFonts)$/.test(el.localName)){
    check(!before,conflict);
   }else{
    check(el.namespaceURI===w&&/^(?:characterSpacingControl|compat|rsids|themeFontLang|clrSchemeMapping|shapeDefaults|decimalSymbol|listSeparator|updateFields)$/.test(el.localName),conflict);
    before=before||el;
   }
  }
  updates.set(settings,insert(pkg,settings,root,'<w:evenAndOddHeaders xmlns:w="'+w+'"/>',before));
  return true;
 }
 function plan(model,options){
  const {pkg}=model,{sect,config}=inspect(model,options);
  const {rels,manifest,next}=packageInfo(pkg);
  const updates=new Map(),footers=[],pos=options.position;
  const mirror=pos==='inside'||pos==='outside';
  const even=parity(config,mirror,pkg,updates);
  let refs='',relationships='',overrides='';
  function register(kind,file){
   const id=next();
   relationships+='<Relationship xmlns="'+rel+'" Id="'+id+'" Type="'+r+'/'+kind+'" Target="'+file+'"/>';
   overrides+='<Override xmlns="'+ct+'" PartName="/word/'+file+'" ContentType="'+mimePrefix+kind+'+xml"/>';
   return id;
  }
  if(even&&!config)register('settings','settings.xml');
  for(const type of even?['default','even']:['default']){
   const align=mirror?((pos==='inside')===(type==='default')?'left':'right'):pos;
   const file='footer'+(footers.length+1)+'.xml',id=register('footer',file);
   refs+='<w:footerReference xmlns:w="'+w+'" xmlns:r="'+r+'" w:type="'+type+'" r:id="'+id+'"/>';
   updates.set('word/'+file,footer(options,align));
   footers.push({id,type,file});
  }
  const offset=model.spans().get(model.paras.at(-1).node)?.[1];
  check(offset);
  updates.set(main,insert(pkg,main,sect,refs,sect.firstElementChild,offset));
  updates.set(types,insert(pkg,types,manifest,overrides));
  updates.set(links,rels?insert(pkg,links,rels,relationships):'<Relationships xmlns="'+rel+'">'+relationships+'</Relationships>');
  return {updates,footers};
 }
 function verify(model,copy,parts,updates,footers,options){
  const {pkg}=copy;
  check(pkg.paths.length===parts.size&&pkg.footers.size===footers.length&&!pkg.headers.size);
  const enc=new TextEncoder();
  for(const [path,value] of parts){
   const expected=typeof value==='string'?enc.encode(value):value,actual=pkg.read(path);
   check(expected.length===actual.length&&expected.every((b,i)=>b===actual[i]));
  }
  check(copy.paras.length===model.paras.length&&copy.paras.every((p,i)=>p.text()===model.paras[i].text()));
  const cfg=pkg.xml(settings),doc=pkg.doc;
  const report=wordSections.inspect(doc,cfg,(id,kind)=>kind==='footer'?pkg.xml(pkg.footers.get(id)):null);
  check(report.sections.length===1&&!report.truncated&&!report.sections[0].warnings.length);
  const refs=[...doc.getElementsByTagNameNS(w,'footerReference')];
  check(refs.length===footers.length);
  const content=pkg.xml(types),connections=pkg.xml(links);
  for(const {id,file,type} of footers){
   check(pkg.footers.get(id)==='word/'+file&&refs.some(n=>n.getAttributeNS(r,'id')===id&&wordStyle.attr(n,'type')===type));
   const commands=[...pkg.xml('word/'+file).getElementsByTagNameNS(w,'instrText')].map(n=>n.textContent.trim());
   check(commands.join(',')===(options.style==='of'?'PAGE,NUMPAGES':'PAGE'));
  }
  // Undo only the planned additions in the re-read DOM, not in the returned file.
  for(const ref of refs)ref.remove();
  check(doc.isEqualNode(model.pkg.doc));
  const additions=footers.map(f=>'word/'+f.file);
  if(updates.has(settings)){
   const flags=cfg.getElementsByTagNameNS(w,'evenAndOddHeaders');
   check(flags.length===1&&flags[0].parentNode===cfg.documentElement);
   flags[0].remove();
   const original=model.pkg.xml(settings);
   if(original)check(cfg.isEqualNode(original));
   else additions.push(settings);
  }
  for(const path of additions){
   const part=[...content.documentElement.children].filter(n=>n.getAttribute('PartName')==='/'+path);
   const link=[...connections.documentElement.children].filter(n=>n.getAttribute('Target')===path.slice(5));
   check(part.length===1&&link.length===1&&part[0].namespaceURI===ct&&link[0].namespaceURI===rel);
   part[0].remove();link[0].remove();
  }
  const original=model.pkg.xml(links);
  check(content.isEqualNode(model.pkg.xml(types))&&(original?connections.isEqualNode(original):!connections.documentElement.childElementCount));
 }
 async function apply(blob,options){
  try{
   check(blob instanceof Blob&&blob.size,'请选择已另存的 DOCX 副本。');
   if(options==null)return blob;
   const chosen=readOptions(options);
   const open=file=>wordSource.open(new File([file],'页码副本.docx',{type:mime}),{snapshot:true});
   const model=await open(blob),{pkg}=model;
   const {updates,footers}=plan(model,chosen),parts=new Map();
   // wordArchive.write can replace existing entries only. Use the shared ZIP
   // writer for new parts, passing every untouched part as its original bytes.
   for(const path of pkg.paths)parts.set(path,updates.get(path)??pkg.read(path));
   for(const [path,value] of updates)if(!parts.has(path))parts.set(path,value);
   const result=await makeDocx({},{}).packParts([...parts]);
   verify(model,await open(result),parts,updates,footers,chosen);
   return result;
  }catch(error){
   if(error instanceof Error&&/[\u4e00-\u9fff]/.test(error.message))throw error;
   throw Error(failed);
  }
 }
 globalThis.letterFooterCopy=Object.freeze({apply});
})();
