// Compiled with the same source readers, form models, vectors and DOCX
// writer as the desktop editor. No file picker data leaves the task pane.
globalThis.letterWordTemplates=(()=>{
 const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const xml=new XMLSerializer(),p=projectDocs,fix=rectification,contact='工作联系函';
 const limit=4*1024*1024;
 const assert=wordArchive.ensure;
 const kinds=[...new Set([contact,'对外通知','公告','温馨提示',fix.advisory,'会议通知','会议纪要','工作报事单','户内整改日报',...p.catalog.pins,...p.catalog.items.keys()])];
 // Separate Word stationery avoids leaving an empty second signature on
 // a single-issuer document. Both forms use the desktop's dispatch model.
 const jointDispatch=p.dispatch.kind+'（联合发文）';
 kinds.splice(kinds.indexOf(p.dispatch.kind)+1,0,jointDispatch);
 const family=name=>name===jointDispatch?p.dispatch.kind:name;
 const catalog=kinds.map(name=>({name,group:p.catalog.items.get(family(name))?.group||'常用文书'}));
 function draft(kind){
  assert(kinds.includes(kind),'没有找到这个模板，请重新选择。');
  const d=templatePreset.fresh(kind===fix.advisory?fix.kind:family(kind));
  if(kind===jointDispatch){
   d.title='{{印发文件名}}';d.dept='{{联合发文机关}}';
  }
  if(kind===fix.advisory)fix.chooseTitle(d,kind);
  return d;
 }
 function render(source,original,initial){
  const d=JSON.parse(JSON.stringify(source));d.embed=false;
  if(d.version===1){
   if(!original)d.template='november';
   d.subject||='{{主题}}';d.to||='{{收文单位}}';d.body||='{{正文}}';
   d.closing||='{{结语}}';d.org||='{{发文单位}}';
   const m=letterTools.letterModel(d);
   if(!d.seq)m.no=m.no.replace(/___$/,'{{流水号}}');
   return m;
  }
  if(d.dispatch)return p.dispatch.fillable(d,p.model);
  if(d.rect){
   const r=d.rect;
   d.issuer||='{{发文单位}}';
   d.number||='【'+d.issuer+'】整字〔'+d.date.slice(0,4)+'〕第{{流水号}}号';
   if(!r.room)r.room='{{房号}}';
   if(d.title===fix.advisory&&!d.body&&!fix.extra.some(k=>r[k])){
    r.mode='whole';d.body='## 一、现场情况\n{{现场时间地点及核实情况}}\n## 二、现场处置要求\n{{核实依据和现场处置要求}}\n## 三、专业核查、整改及验收\n{{整改要求及时限和复查安排}}\n## 四、跟进及报告\n{{后续跟进与反馈方式}}';
   }else{
    d.body||='{{现场情况}}';
    if(r.mode==='fields'){r.actions||='{{整改要求}}';r.due||='{{整改时限}}';r.review||='{{复查安排}}'}
   }
  }else if(d.sheet||d.daily||d.handover||d.contract||d.request||d.job||p.team.is(d.kind)){
   // The specialised print models already know the actual paper form,
   // merged cells, number of lines and where signatures must remain blank.
   if(!original&&p.catalog.pins.includes(d.kind))return letterFormBindings.builtIn(d,initial);
   if(p.team.is(d.kind)&&!d.body)d.body=p.team.compose(d.kind,p.team.initial(d.kind,2));
  }else if(p.isMeeting(d)){
   d.title||='{{会议名称}}';d.venue='{{会议地点}}';d.clock||='{{会议时间}}';
   d.host||='{{主持人}}';d.recorder||='{{记录人}}';d.attendees||='{{参会人员}}';d.body||='{{会议内容}}';
  }else{
   if(!original&&d.kind==='通知')d.number=p.dispatch.issueTemplate;
   const ending=p.noticeEnding(d.kind);
   d.title||=ending?'关于{{事项}}'+ending:d.kind==='温馨提示'?'关于{{事项}}的温馨提示':'{{标题}}';
   if(!d.to&&!['公告','通告','公示'].includes(d.kind))d.to='{{称谓或主送}}';
   d.body||='{{正文}}';d.issuer||='{{发文单位}}';
  }
  return p.model(d);
 }
 const asFile=(data,name='模板.docx')=>new File([data],name,{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
 function material(kind,src,initial=new Map()){
  const m=render(src||draft(kind),!!src,initial);
  return createWord({...m,embed:false});
 }
 // The Word host has a strict 4 MiB file insertion budget. Remove embedded
 // font payloads only in an explicitly requested copy, keeping font names.
 async function lightweight(pkg){
  const font=/^word\/fonts\/[^/]+\.(?:odttf|ttf|otf)$/i, rel='word/_rels/fontTable.xml.rels';
  assert(pkg.paths.some(n=>font.test(n)),'没有可精简的嵌入字体。请先在桌面助手中缩小图片或拆分文件。');
  const parts=[];
  for(const path of pkg.paths){
   if(font.test(path))continue;
   if(['[Content_Types].xml','word/fontTable.xml',rel,'word/settings.xml'].includes(path)){
    const dom=pkg.xml(path);
    for(const v of Array.from(dom.getElementsByTagName('*'))){
     const key=v.localName;
     if((path==='word/fontTable.xml'||path==='word/settings.xml')&&v.namespaceURI===ns&&
        /^(?:embedRegular|embedBold|embedItalic|embedBoldItalic|embedTrueTypeFonts|embedSystemFonts|saveSubsetFonts)$/.test(key))v.remove();
     if(path===rel&&key==='Relationship'&&/\/font$/.test(v.getAttribute('Type')))v.remove();
     if(path==='[Content_Types].xml'&&key==='Override'&&font.test((v.getAttribute('PartName')||'').replace(/^\//,'')))v.remove();
    }
    parts.push([path,xml.serializeToString(dom)]);
   }else{
    const bytes=await pkg.resource(path,24*1024*1024);
    parts.push([path,/\.xml$/.test(path)&&bytes[0]===60?new TextDecoder('utf-8',{fatal:true}).decode(bytes):bytes]);
   }
  }
  return createWord.packParts(parts);
 }
 const text=(doc,local,value)=>{
  const el=doc.createElementNS(ns,'w:'+local);
  if(value!==undefined)el.setAttributeNS(ns,'w:val',String(value));
  return el;
 };
 // Put real Word controls around the marked ranges only. Preserve the
 // surrounding run properties, breaks, drawings and table structure.
 const styledKinds=new Set([contact,p.dispatch.kind,jointDispatch,'通知','对外通知','公告','公示','通告','温馨提示','会议通知','会议纪要']);
 function controls(doc,names,salt,expected,letter,kind,initial){
  const marker=new RegExp('LATPL'+salt+'X([0-9]+)Z','g');
  const ids=new Set([...doc.getElementsByTagNameNS(ns,'id')].map(n=>n.getAttributeNS(ns,'val')));
  let id=1000000,count=0;
  for(const run of [...doc.getElementsByTagNameNS(ns,'r')]){
   if(!run.textContent.includes('LATPL'+salt))continue;
   assert(run.parentNode.namespaceURI===ns&&run.parentNode.localName==='p','填写项位于受保护的内容中，请改用普通段落或表格。');
   const fragment=doc.createDocumentFragment();
   const style=Array.from(run.children).find(n=>n.localName==='rPr');
   const copy=node=>{
    const r=run.cloneNode(false);if(style)r.appendChild(style.cloneNode(true));
    if(typeof node==='string'){
     const t=text(doc,'t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=node;r.appendChild(t);
    }else r.appendChild(node.cloneNode(true));
    return r;
   };
   for(const child of run.children){
    if(child===style)continue;
    if(child.namespaceURI!==ns||child.localName!=='t'){fragment.appendChild(copy(child));continue}
    const content=child.textContent;
    let offset=0;
    for(const hit of content.matchAll(marker)){
     const name=names[+hit[1]];assert(name,'模板字段无法识别。');
     if(hit.index>offset)fragment.appendChild(copy(content.slice(offset,hit.index)));
     const ctrl=text(doc,'sdt'),props=text(doc,'sdtPr'),area=text(doc,'sdtContent'),mode=text(doc,'richText');
     while(ids.has(String(id)))id++;
     props.append(text(doc,'alias',name),text(doc,'tag','la1-'+salt+'-'+hit[1]+(kind?'~'+kind.slice(0,32):'')),text(doc,'id',id++),mode);
     const value=initial?.get(name)||(kind===letterFormBindings.dailyKind||kind===letterFormBindings.handover.kind||kind===letterFormBindings.groupReport.kind?'____':'〔'+name+'〕');
     area.appendChild(copy(value));ctrl.append(props,area);fragment.appendChild(ctrl);
     count++;offset=hit.index+hit[0].length;
    }
    if(offset<content.length)fragment.appendChild(copy(content.slice(offset)));
   }
   const paragraph=run.parentNode;
   run.replaceWith(fragment);
   // A whole-paragraph content control keeps several Word paragraphs in one
   // field. Inline fields (addresses, table cells and dates) stay inline.
   if((letter||styledKinds.has(kind))&&paragraph.parentNode?.localName==='body'&&/^〔(?:正文|会议内容)〕$/.test(paragraph.textContent)){
    const control=Array.from(paragraph.children).find(n=>n.localName==='sdt');
    if(!control||paragraph.querySelector('drawing, pict, fldChar, bookmarkStart'))continue;
    const contents=control.getElementsByTagNameNS(ns,'sdtContent')[0];
    const clone=paragraph.cloneNode(false);
    for(const child of [...paragraph.children]){
     if(child===control)clone.append(...contents.childNodes);
     else clone.append(child);
    }
    contents.append(clone);paragraph.replaceWith(control);
   }
  }
  assert(count===expected,'有填写项跨越了不能同步的文字块。请在助手中检查原模板。');
 }
 async function decorate(file,reduce=false,kind='',initial){
  const model=await wordSource.open(file,{snapshot:true});
  let plan=wordTemplate.inspect(model);
  if(!plan.count&&initial){
   // Only auto-mark blanks in our own generated stationery. Imported files
   // and drafts require explicit markers. Never bind filled-in values.
   const fields=wordTemplate.paperFields(model);
   // The form and its return slip are for the same employee, unlike
   // repeated rows in ordinary tables. Only link matching copies.
   if(staffAssessment.kinds.includes(kind)){
    const n=fields.length/2;
    if(Number.isInteger(n)&&fields.slice(0,n).every((f,i)=>fields[n+i].name===f.name+' 2'))
     for(let i=0;i<n;i++)fields[n+i].name=fields[i].name;
   }
   if(fields.length){wordTemplate.mark(model,fields);plan=wordTemplate.inspect(model)}
  }
  const names=[...plan.names.keys()];
  const salt=crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0');
  if(names.length)wordTemplate.fill(plan,new Map(names.map((n,i)=>[n,'LATPL'+salt+'X'+i+'Z'])));
  const raw=await wordSource.save(model,{template:false});
  return finish(raw,names,salt,plan.count,model.recognized,kind||model.purpose,initial,reduce);
 }
 async function finish(raw,names,salt,count,letter,kind,initial,reduce){
  let pkg=await wordArchive.open(asFile(raw),{snapshot:true});
  let docx=raw;
  if(names.length){
   controls(pkg.doc,names,salt,count,letter,kind,initial);
   docx=await pkg.write(xml.serializeToString(pkg.doc),doc=>{
    assert(!doc.documentElement.textContent.includes('LATPL'+salt),'仍有未处理的模板标记。');
   });
  }
  if(reduce){
   pkg=await wordArchive.open(asFile(docx),{snapshot:true});
   docx=await lightweight(pkg);
  }
  const verify=await wordArchive.open(asFile(docx),{snapshot:true});
  assert(!verify.template&&verify.paths.includes('word/document.xml'),'转换后的文档未通过复核。');
  const font=verify.paths.some(n=>/^word\/fonts\/.+\.(odttf|ttf|otf)$/i.test(n));
  return {file:docx,names,count,font,canInsert:docx.size<=limit};
 }
 async function prepare(value,reduce=false,dailyRows){
  if(value===letterFormBindings.groupReport.kind){
   // The two occurrences of the urgent balance share one calculation.
   // Only this built-in form may bypass the 100-field imported template limit.
   const salt=crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0');
   const names=[],ids=new Map(),initial=new Map();
   let count=0;
   const form=letterFormBindings.groupReport;
   const m=form.model(draft(value),initial,name=>{
    wordTemplate.token(name);
    if(!ids.has(name)){ids.set(name,names.length);names.push(name)}
    count++;
    return 'LATPL'+salt+'X'+ids.get(name)+'Z';
   });
   assert(count<=500&&count===names.length+1,'集团版填写项重复或超出范围。');
   return finish(await createWord({...m,embed:false}),names,salt,count,false,value,initial);
  }
  if(value===letterFormBindings.dailyKind&&dailyRows){
   // Only the built-in model supplies these field names. Install up to
   // 500 controls without relaxing the limits on user-provided templates.
   const salt=crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0');
   const names=[];
   const m=letterFormBindings.dailyModel(draft(value),dailyRows,name=>{
    wordTemplate.token(name);
    names.push(name);
    return 'LATPL'+salt+'X'+(names.length-1)+'Z';
   });
   assert(names.length<=500&&names.length===new Set(names).size,'日报填写项重复或超出范围。');
   return finish(await createWord({...m,embed:false}),names,salt,names.length,false,value);
  }
  if(typeof value==='string'){
   const initial=new Map();
   return decorate(asFile(await material(value,null,initial)),false,value,initial);
  }
  assert(value instanceof File&&value.size>0&&value.size<=32*1024*1024,'请选择 32 MB 以内的模板或 Word 文件。');
  if(/\.json$/i.test(value.name)){
   assert(value.size<=2*1024*1024,'软件模板文件不能超过 2 MB。');
   const d=templatePreset.start(JSON.parse(await value.text()));
   return decorate(asFile(await material(d.kind||contact,d)),false,d.kind||contact);
  }
  assert(/\.do[ct]x$/i.test(value.name),'支持 DOCX、DOTX 和助手导出的 .模板.json。');
  return decorate(value,reduce);
 }
 function paragraphPackage(rows,paragraphs){
  const pack='http://schemas.microsoft.com/office/2006/xmlPackage';
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const xml='<pkg:package xmlns:pkg="'+pack+'"><pkg:part pkg:name="/_rels/.rels" pkg:contentType="application/vnd.openxmlformats-package.relationships+xml"><pkg:xmlData>'+
   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="word/document.xml"/></Relationships>'+
   '</pkg:xmlData></pkg:part><pkg:part pkg:name="/word/document.xml" pkg:contentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"><pkg:xmlData>'+
   '<w:document xmlns:w="'+ns+'"><w:body>'+paragraphs.join('')+'</w:body></w:document></pkg:xmlData></pkg:part></pkg:package>';
  return {rows,xml};
 }
 function letterBody(value){
  const rows=letterTools.lines(value);
  if(!rows.length)rows.push('〔正文〕');
  return {...paragraphPackage(rows,rows.map((s,i)=>createWord.letterParagraph(s,i===rows.length-1))),heading:rows.map(s=>letterTools.isHeading(s))};
 }
 function bodyLayout(kind,value){
  if(!styledKinds.has(kind))return null;
  if(kind===contact)return letterBody(value);
  const d=draft(kind);
  d.body=value.trim()||'〔正文〕';
  const m=p.model(d);
  const rows=m.items.filter(o=>o.field==='body'&&o.type==='p'&&Number.isInteger(o.offset));
  if(!rows.length)return null;
  return paragraphPackage(rows.map(r=>r.text),createWord.projectParagraphs(m,rows));
 }
 function kindFor(tags,headline){
  const known=new Set(tags.map(t=>t.split('~')[1]).filter(t=>kinds.includes(t)));
  if(known.size===1)return [...known][0];
  const title=(headline||'').trim();
  if(/^工作联系函$/.test(title))return contact;
  return kinds.filter(k=>title.endsWith(k)).sort((a,b)=>b.length-a.length)[0]||'文稿填写';
 }
 function selectionStyles(xml,count,parts){
  const {body,styles}=parts||wordSampler.parseParts(xml);
  const resolve=wordStyle.styles(path=>path==='word/styles.xml'?styles:null);
  const paragraphs=wordStyle.all(body,'p');
  // Selecting through the paragraph mark can put an extra empty paragraph
  // in Flat OPC. Only remove it when Word reports fewer paragraphs. Don't
  // discard an actual blank paragraph or a second formatted text fragment.
  const tail=paragraphs.at(-1);
  if(count>0&&paragraphs.length===count+1&&tail&&!tail.textContent.trim()&&
   ![...tail.getElementsByTagName('*')].some(n=>/^(?:drawing|br|pict|tab|fldChar|sdt|sym|object|oMath|del|ins)$/.test(n.localName)))paragraphs.pop();
  const attrs=paragraphs.slice(0,100).map(n=>{
   const s=resolve(n,false);
   const values=wordStyle.all(n,'r').filter(r=>wordStyle.child(r,'t')?.textContent.trim()).map(r=>s.face(r));
   const mixed=values.some(f=>f.font!==s.font||f.size!==s.size);
   const pPr=wordStyle.child(n,'pPr');
   const hanging=wordStyle.attr(wordStyle.child(pPr,'ind'),'hanging');
   return {font:s.font,size:s.size,rule:s.rule,chars:s.chars,indent:s.indent,line:s.line,styleName:s.styleName,
    mixed,unsafe:!!s.prefix||!!hanging||!!wordStyle.all(n,'drawing').length};
  });
  return {attrs,styleSample:wordReview.styleSample};
 }
 // Keep completed text as ordinary editable paragraphs. The original-document
 // recognizer can then bind all content, even with no serial number yet.
 async function issueFile(d){
  const model=d.version===1?letterTools.letterModel(d):p.model(d);
  return asFile(await createWord({...model,embed:false}),templatePreset.kind(d)+'.docx');
 }
 return {issueEditor,issueFile,dispatch:p.dispatch,jointDispatch,provenance:wordProvenance,sections:wordSections,audit:wordAudit,auditView:wordAuditView,catalog,prepare,material,limit,letterBody,bodyLayout,originalFields,originalRangeSafe,originalDate:wordSource.dateLine,kindFor,selectionStyles,forms:letterFormBindings};
})();
