// The source document and editable text are separate. No source XML is inserted into HTML.
const wordSource=(()=>{
 const {ensure}=wordArchive,{attr,child,kids,all}=wordStyle;
 const normal='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const strict='http://purl.oclc.org/ooxml/wordprocessingml/main';
 const isWord=n=>n.namespaceURI===normal||n.namespaceURI===strict;
 const descendants=n=>Array.from(n.getElementsByTagName('*'));
 const literal=n=>n.localName==='sym'?
  ({'00A3':'□','F0A3':'□','F0FE':'☑','F0FC':'☑'}[attr(n,'char').toUpperCase()]||'◇'):n.textContent;
 const widget=/^(?:txbxContent|fldChar|instrText|fldSimple|ins|del|delText|moveFrom|moveTo|hyperlink|sdt|object|contentPart|commentRangeStart|commentRangeEnd|commentReference|permStart|permEnd|footnoteReference|endnoteReference|ruby|oMath|AlternateContent|pPrChange|rPrChange)$/;
 const titleLevel=text=>/^[一二三四五六七八九十百]+、/.test(text)?1:/^（[一二三四五六七八九十百]+）/.test(text)?2:
  /^\d{1,3}[．、.](?!\d)/.test(text)?3:/^[（(]\d{1,3}[）)]/.test(text)?4:0;
 const signDate=/^\s*\d{4}\s*(?:年\s*\d{1,2}\s*月\s*\d{1,2}\s*日|([./-])\s*\d{1,2}\s*\1\s*\d{1,2})\s*$/;
 function dateLine(line){
  if(!signDate.test(line))return '';
  const [y,m,d]=line.match(/\d+/g),day=y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
  return dateOK(day)?day:'';
 }
 // Use the same boundaries for desktop conversion and Word range search.
 // Never accept part of a longer identifier, or select one of two competing dates.
 const codeLabel=/^(?:文件编号|发文字号|文号)\s*[:：]?\s*/;
 const dayLabel=/(?:发文时间|发文日期)\s*[:：]?\s*/;
 function letterMeta(raw){
  const text=raw.trim();
  if(!codeLabel.test(text)||!dayLabel.test(text))return {};
  const segments=text.split(dayLabel);
  if(segments.length!==2||text.split(/文件编号|发文字号|文号/).length!==2)return {};
  const stamp=segments[1].trim(),day=dateLine(stamp);
  const code=/^([^\s:：]+?)-(\d{4})-(\d{1,2})-(\d{1,3}|_+)(?=\s|紧急程度|$)/.exec(segments[0].replace(codeLabel,''));
  return {code:code&&+code[2]>=1900&&+code[3]>0&&+code[3]<=12?code:null,day,stamp:day?stamp:''};
 }
 const recipient=text=>stripTo((text||'').replace(/^\s*主送\s*[:：]\s*/,''));
 function letterHeader(table){
  if(!table||![1,2].includes(table.rows.length))return false;
  return table.rows.every((row,i)=>{
   const label=j=>row[j].text().replace(/\s/g,'').replace(/[：:]$/,'');
   return row.length===6&&(i?/^收文(?:部门|单位)$/:/^发文(?:部门|单位)$/).test(label(0))&&
    label(2)==='经办人'&&label(4)===(i?'签收':'签发');
  });
 }
 const closing=/^(?:特此|此致|敬礼|专此|以上妥否|敬请批复|顺祝|请予函复)/;
 // Match each source paragraph to its exact span, skipping comments, CDATA and processing instructions.
 // This lets an edit preserve all bytes outside the changed paragraphs (including namespace declarations).
 function ranges(doc,source){
  const paragraphs=doc.getElementsByTagNameNS('*','p'),spans=new WeakMap(),stack=[];
  let i=0,k=0;
  while((i=source.indexOf('<',i))>=0){
   const skip=source.startsWith('<!--',i)?'-->':source.startsWith('<![CDATA[',i)?']]>':source.startsWith('<?',i)?'?>':'';
   if(skip){const end=source.indexOf(skip,i+2);ensure(end>=0);i=end+skip.length;continue}
   let j=i+1;
   for(;j<source.length&&source[j]!=='>';j++){
    const q=source[j];
    if(q==='"'||q==="'"){j=source.indexOf(q,j+1);ensure(j>=0)}
   }
   ensure(j<source.length);
   const tag=source.slice(i+1,j);
   if(/^\/?(?:[^\s/:]+:)?p(?:[\s/]|$)/.test(tag)){
    if(!tag.startsWith('/'))stack.push({node:paragraphs[k++],start:i});
    if(tag.startsWith('/')||tag.endsWith('/')){
     const entry=stack.pop();ensure(entry?.node);spans.set(entry.node,[entry.start,j+1]);
    }
   }
   i=j+1;
  }
  ensure(!stack.length&&k===paragraphs.length);
  return spans;
 }
 function picture(node,pkg){
  const el=node.getElementsByTagNameNS('*','blip')[0]||node.getElementsByTagNameNS('*','imagedata')[0];
  const key=el&&Array.from(el.attributes).find(a=>a.localName==='embed'||a.localName==='id')?.value;
  const ext=node.getElementsByTagNameNS('*','extent')[0];
  const path=pkg.rels.get(key);
  return {kind:'image',drawing:node,key,path,width:Number(ext?.getAttribute('cx'))/12700,height:Number(ext?.getAttribute('cy'))/12700};
 }
 // Text alone cannot distinguish "date [photo]" from "[photo] date".
 // Measure offsets in the edited text so a longer replacement before a
 // picture is valid, but moving or relinking that picture is not.
 function picturePositions(p){
  let offset=0;
  const positions=[];
  for(const t of p.parts){
   if(t.kind==='image')positions.push([offset,t.key,t.path,t.width,t.height]);
   else offset+=t.value.length;
  }
  return JSON.stringify(positions);
 }
 // Some WPS sign-offs contain a transparent text box with an empty paragraph.
 // Keep its XML on source edits. Text, media and other objects must stay protected.
 function emptyBox(box){
  const shape=box.parentNode?.parentNode,pict=shape?.parentNode;
  if(pict?.localName!=='pict'||pict.children.length!==1||shape.getAttribute('type')!=='#_x0000_t202'||pict.textContent.trim())return false;
  if(shape.getAttribute('filled')!=='f'||shape.getAttribute('stroked')!=='f'||
   ['fill','stroke'].some(k=>child(shape,k)?.getAttribute('on')!=='f'))return false;
  const allowed=/^(?:shape|path|fill|stroke|imagedata|lock|textbox|txbxContent|p|pPr|rPr|rFonts|spacing|ind|sz|szCs)$/;
  return descendants(pict).every(n=>allowed.test(n.localName)&&!Array.from(n.attributes).some(a=>['id','href','src','relid'].includes(a.localName)&&n!==shape));
 }
 function parseParagraph(node,cell,style,pkg){
  const list=descendants(node),parts=[];
  const editable=!list.some(n=>widget.test(n.localName)&&!(n.localName==='txbxContent'&&emptyBox(n)));
  const p={node,parts,style,cell,editable,label:'',role:'',prose:false,
   text:()=>parts.map(t=>t.kind==='image'?'':t.value).join(''),
   pictures:()=>parts.filter(t=>t.kind==='image')};
  let current,lastRun,lastFace;
  const separator=t=>{parts.push(t);current=null};
  for(let i=0;i<list.length;i++){
   const n=list[i];
   if(!isWord(n)||n.parentNode.localName!=='r')continue;
   if(n.localName==='t'||n.localName==='sym'){
    const value=literal(n);
    if(!current){
     current={p,kind:'text',base:'',value:'',units:[],editable};
     parts.push(current);
    }
    // Tabs and breaks can split a single run. Resolve its font properties
    // once per pass, but keep an independent style for every editable unit.
    const repeated=lastRun===n.parentNode;
    if(!repeated){lastRun=n.parentNode;lastFace=style.face(lastRun)}
    current.units.push({at:i,original:value,style:repeated?{...lastFace}:lastFace});
    current.base+=value;current.value=current.base;
   }else if(n.localName==='drawing'||n.localName==='pict'){
    if(!(n.localName==='pict'&&editable&&all(n,'txbxContent').length))separator(picture(n,pkg));
    i+=n.getElementsByTagName('*').length;
   }else if(['br','cr','tab','noBreakHyphen','softHyphen'].includes(n.localName)){
    separator({kind:'control',value:({tab:'\t',noBreakHyphen:'‑',softHyphen:'\u00ad'})[n.localName]||'\n'});
   }
  }
  if(!parts.length&&cell&&editable&&!child(child(node,'pPr'),'sectPr')){
   // Word may leave just an empty formatted run in a blank cell. Use it
   // both for the preview and the first insertion, never an object or field.
   const runs=kids(node,'r'),run=runs[0];
   const plain=runs.length===1&&Array.from(run.children).every(n=>n.namespaceURI===node.namespaceURI&&n.localName==='rPr')&&
    !list.some(n=>['vanish','webHidden','specVanish'].includes(n.localName));
   const units=plain?[{runAt:list.indexOf(run),original:'',style:style.face(run)}]:[];
   parts.push({p,kind:'text',base:'',value:'',units,editable});
  }
  return p;
 }
 function requestHead(pkg){
  const refs=all(pkg.doc,'headerReference');
  if(!refs.length)return {code:'',branding:false};
  if(refs.length!==1)return null;
  const id=Array.from(refs[0].attributes).find(a=>a.localName==='id')?.value;
  const part=pkg.headers.get(id);
  if(!part)return null;
  let head;
  try{head=pkg.xml(part,1024*1024)}catch(_){return null}
  if(!head||all(head,'fldChar').length||all(head,'fldSimple').length)return null;
  const lines=all(head,'p').map(p=>all(p,'t').map(t=>t.textContent).join('').trim()).filter(Boolean);
  if(lines.length!==1||lines[0].length>68)return null;
  return {code:lines[0],branding:!!all(head,'drawing').length};
 }
 // Prefer a recognised form and table shape over a generic title suffix.
 // This is a display hint. It never authorises converting or overwriting a draft.
 function identify(m){
  if(m.dispatchCopy)return m.publicKind;
  if(m.recognized)return '工作联系函';
  if(m.dispatchMarker)return m.publicKind;
  if(m.contractType)return projectContract.kind;
  if(m.sheetKind)return m.sheetKind;
  if(m.meeting)return '会议纪要';
  const top=m.body.filter(p=>p.text().trim()).slice(0,4).map(p=>p.text().replace(/\s/g,''));
  if(top.includes('工作联系函')&&m.label&&m.salute)return '工作联系函';
  // A red letterhead / a reference number is sometimes the first line.
  let i=0;
  while(i<2&&top[i+1]&&/(?:文件$|〔\d{4}〕.+号$|^(?:文件编号|编号|文号)[：:])/.test(top[i]))i++;
  const a=(top[i]||'').replace(/[：:]+$/,'');
  if(!a||a.length>120||/[。！？；]/.test(a))return m.publicKind||'Word 原稿';
  if(a==='工作联系函'&&(m.label||m.meta))return '工作联系函';
  if(rectification.isTitle(a))return a.includes('整改告知书')?rectification.advisory:rectification.kind;
  if(dailyReport.handover.group.isTitle(a,top[i+1]))return dailyReport.handover.group.kind;
  if(dailyReport.handover.isTitle(a))return dailyReport.handover.kind;
  if(dailyReport.isTitle(a)||a.endsWith('户内整改进度汇报'))return dailyReport.kind;
  if(maintenance.isTitle(a))return maintenance.kind;
  if(/(?:会议通知|召开.{1,60}会(?:议)?的通知)$/.test(a))return '会议通知';
  if(/(?:人员分工|工作分工)$/.test(a))return '人员分工';
  if(/(?:工作日报|工作日报表)$/.test(a))return '工作日报';
  if(/约谈(?:记录表?|纪要)$/.test(a))return '约谈记录表';
  if(/会议(?:纪要|记录表)$/.test(a))return '会议纪要';
  if(typeof documentCatalog!=='undefined'){
   const label=Array.from(documentCatalog.items.keys()).filter(k=>a===k||k.length>=2&&a.endsWith(k)).sort((u,v)=>v.length-u.length)[0];
   if(label&&label.length>2)return label;
   if(m.publicKind)return m.publicKind;
   if(label)return label;
  }
  return m.publicKind||'Word 原稿';
 }
 // Only collect plain text for a NEW form. Never unlock a protected,
 // linked, tracked or otherwise complex paragraph for in-place editing.
 function dispatchCopy(m,body){
  if(typeof dispatchNotice==='undefined'||m.box.sections>1||!body.length)return false;
  const head=body.slice(0,12).map(p=>p.text().trim()).filter(Boolean);
  if(!head.some(dispatchNotice.parseNumber)||!head.join('').includes('印发'))return false;
  let readonly=0,marker='';
  for(const p of body){
   if(p.pictures().length)return false;
   if(p.editable)continue;
   const special=descendants(p.node).filter(n=>widget.test(n.localName));
   if(special.length!==1||special[0].localName!=='sdt'||special[0].parentNode!==p.node)return false;
   const control=special[0],props=child(control,'sdtPr'),tag=attr(child(props,'tag'),'val');
   if(!/^LA\.gov\.(?:title|number|issuer)$/.test(tag)||
      !Array.from(props.children).every(n=>isWord(n)&&['alias','tag','id'].includes(n.localName))||
      !child(control,'sdtContent'))return false;
   // A generated grid notice wraps the issue control in a bookmark.
   // Recover its title/year mode only for a new copy, never for editing
   // the original protected control.
   if(tag==='LA.gov.number'&&dispatchNotice.parseNumber(p.text().trim())){
    const start=kids(p.node,'bookmarkStart'),end=kids(p.node,'bookmarkEnd');
    if(start.length===1&&end.length===1&&control.previousElementSibling===start[0]&&control.nextElementSibling===end[0]&&
       attr(start[0],'id')&&attr(start[0],'id')===attr(end[0],'id')&&
       /^LA_dispatch(?:Generated|Manual)(?:Auto|Fixed)Year$/.test(attr(start[0],'name')))
     marker=attr(start[0],'name');
   }
   readonly++;
  }
  if(readonly!==m.unsupported)return false;
  try{
   const parsed=dispatchNotice.parse(body.map(p=>p.text()).join('\n'),{});
   if(!parsed.title.includes('印发')||!parsed.to||!parsed.issuer||!parsed.body)return false;
   if(marker)m.dispatchMarker=marker;
   return true;
  }catch(_){return false}
 }
 function labelDocument(model){
  const {content,paras,fields}=model,body=content.filter(b=>b.kind==='p'),tables=content.filter(b=>b.kind==='table');
  const table=tables[0];
  const first=body.find(p=>p.text().trim());
  const subjects=body.filter(p=>/^主题\s*[:：]/.test(p.text().trim())),label=subjects[0];
  const metadata=body.filter(p=>codeLabel.test(p.text().trim())&&dayLabel.test(p.text())),meta=metadata[0];
  const repeated=new Set([...(metadata.length>1?metadata:[]),...(subjects.length>1?subjects:[])]);
  const recognized=!!(label&&meta&&table&&/^发文(?:部门|单位)/.test(table.rows[0]?.[0]?.text().replace(/\s/g,'')));
  const cell=(r,c)=>table?.rows[r]?.[c]?.text().replace(/\s/g,'');
  const meeting=!!(table&&cell(0,0)==='会议名称'&&cell(0,2)==='会议地点'&&cell(1,0)==='会议时间'&&cell(2,0)==='主持人'&&cell(2,2)==='记录人');
  const title=first?.text().trim()||'';
  const request=projectRequest.isTitle(title)&&body.slice(-6).some(p=>
   /(?:服务中心|项目部|管理处|办公室)\s*$/m.test(p.text())||p.text().split('\n').filter(s=>s.trim()).length>=4&&signDate.test(p.text().trim().split('\n').pop()));
  if(request)model.requestHead=requestHead(model.pkg);
  const dailyTable=tables.length===1&&dailyReport.isTitle(title)&&dailyReport.isWorkGrid(table);
  // Only read bookmarks in plain, editable notices. Existing safeguards for
  // protected content, complex parts, multiple sections and tables still apply.
  let numbered='';
  if(!recognized&&!meeting&&!tables.length&&!model.unsupported&&model.box.sections<=1&&
     typeof projectDocs!=='undefined'&&projectDocs.dispatch){
   const second=body.find(p=>p!==first&&p.text().trim()),rule=projectDocs.dispatch;
   const line=second?.text().trim();
   const marker=all(second?.node,'bookmarkStart').map(n=>attr(n,'name'))
    .find(name=>/^LA_dispatch(?:Generated|Manual)(?:Auto|Fixed)Year$/.test(name)||name==='LA_noticeNumber');
   if(marker&&rule.parseNumber(line)){
    model.dispatchMarker=marker;
    numbered=marker==='LA_noticeNumber'?'通知':rule.kind;
   }else if(rule.parseNumber(title)&&line?.endsWith('通知')||
     title.endsWith('通知')&&rule.parseNumber(line)){
    const heading=rule.parseNumber(title)?line:title;
    numbered=/关于(?:联合)?印发《.+》的通知$/.test(heading)?rule.kind:'通知';
   }
  }
  const publicKind=numbered||!recognized&&!meeting&&(!tables.length||dailyTable)&&!model.unsupported&&title.length<96&&
   (dailyReport.handover.isTitle(title)?dailyReport.handover.kind:dailyReport.isTitle(title)?dailyReport.kind:request?projectRequest.kind:rectification.isTitle(title)?rectification.kind:maintenance.isTitle(title)?maintenance.kind:
     ['温馨提示','公告','通告','公示','通知'].find(k=>title.endsWith(k))||'');
  const header=recognized?table:null;
  const nonempty=body.filter(p=>p.text().trim());
  const next=label?nonempty[nonempty.indexOf(label)+1]:null;
  const candidate=next?.text().trim()||'',to=recipient(candidate);
  const salute=subjects.length===1&&to&&to.length<=90&&!/[\r\n\t。；！？]/.test(candidate)&&!/[：:]/.test(to)&&
   (/^(?:致|主送)\s*[:：]/.test(candidate)||/[：:]$/.test(candidate)&&!/^(?:附件|主题|说明|要求|联系人|备注|签发|签收|落款日期)\s*[：:]/.test(candidate)||
    to===recipient(header?.rows[1]?.[1]?.text()))?next:null;
  let i=0;
  for(const p of body){
   const text=p.text().trim(),full=(p.style.prefix+text).trim(),level=titleLevel(full);
   if(!text)continue;
   if(p===meta){p.label='文件编号、紧急程度与发文时间';p.role='meta'}
   else if(p===label){p.label='函件主题';p.role='subject'}
   else if(p===salute){p.label='主送称谓';p.role='greeting'}
   else if(p===first&&(recognized||p.style.heading||p.style.align==='center'||text.length<50&&!/[。！？；]$/.test(text))){p.label='标题';p.role='title'}
   else if(/^附件\s*[:：]/.test(text)){p.label='附件说明';p.role='attachment'}
   else if(closing.test(text)&&text.length<100){p.label='结语';p.role='closing'}
   else if(text.split('\n').some(x=>dateLine(x))){p.label='落款日期';p.role='signature'}
   else if(text.length<=60&&(p.style.align==='right'||/(?:公司|委员会|办公室|管理处|项目部|服务中心)$/.test(text))){p.label='落款';p.role='signature'}
   else if((level||p.style.heading)&&text.length<=55&&!/[。；！？]$/.test(text)){p.label=level?'一二三四'[level-1]+'级标题':'小标题';p.role='heading'}
   else if(p.style.prefix){p.label='列表 '+p.style.prefix.trim();p.role='list'}
   else{p.label='正文 '+ ++i;p.role='body'}
   p.prose=p.role==='body'&&!(p===first&&p.style.size>=16)&&text.length>=8&&!p.style.heading&&!p.style.prefix&&!p.style.left&&
    !['right','center'].includes(p.style.align)&&!p.pictures().length&&p.editable&&!/^(?:致[:：]|抄送|主送|联系人|联系电话|签发|签收|附件|附表|地址|电话|网址|邮编|邮箱|发文|收文)/.test(text)&&
    !/[:：]$/.test(text)&&!level&&!/^\s*(?:[（(]?\d+[、)）]|[•·◆])/.test(text);
  }
  tables.forEach((t,k)=>t.rows.forEach((row,ri)=>row.forEach((cell,ci)=>{
   const h=['部门栏','单位','经办人栏','经办人',ri?'签收栏':'签发栏',ri?'签收':'签发'];
   for(const p of cell.ps){
    if(cell.merge==='continue'){
     ensure(!wordTemplate.has(p.node.textContent),'纵向合并单元格的续行有填写标记，请先在 Word 中把标记移到合并首格。');
     p.editable=false;
     for(const t of p.parts)if(t.kind==='text')t.editable=false;
     if(!cell.text()&&!p.pictures().length)p.omitted=true;
     else model.unsupported++;
    }
    p.header=t===header||meeting&&t===table;
    const name=ci===1&&cell.ps.length===2?(p===cell.ps[0]?'单位':'部门'):h[ci]||'表格';
    p.label=t===header?(ri?'收文':'发文')+' · '+name:'表 '+(k+1)+' · 第 '+(ri+1)+' 行 '+(ci+1)+' 列';
    if(meeting&&t===table)p.label=ci%2?row[ci-1].text()||p.label:p.label;
    p.role='cell';
   }
  })));
  for(const p of paras){
   if(p.omitted)continue;
   p.group=!recognized&&!meeting?'all':p.cell&&!p.header?'table':p.header||!meeting&&['meta','title','signature'].includes(p.role)?'header':'text';
   const groups=p.parts.filter(x=>x.kind==='text'&&x.editable&&(x.base.trim()||p.cell&&!p.text().trim()&&!p.pictures().length));
   groups.forEach((x,index)=>{
    x.label=p.role==='meta'&&groups.length===3?['文件编号','紧急程度','发文时间'][index]:
     p.role==='signature'&&groups.length>1?(dateLine(x.value)?'落款日期':'署名 '+(index+1)):
     (p.label||'文字')+(groups.length>1?' · '+(index+1):'');
    x.index=fields.length;fields.push(x);
   });
  }
  Object.assign(model,{tables,body,header,meta,label,salute,repeated,recognized,meeting,publicKind,sample:wordStyle.sample(paras)});
  wordForms.detect(model);
  model.purpose=identify(model);
  // A letter may quote a complete numbered notice. Classify the outer
  // document first so the quotation cannot also enable notice conversion.
  model.dispatchCopy=model.purpose!=='工作联系函'&&!model.contractType&&!model.sheetKind&&
   !meeting&&!tables.length&&model.dispatchMarker!=='LA_noticeNumber'&&dispatchCopy(model,body);
  if(model.dispatchCopy)model.purpose=model.publicKind=dispatchNotice.kind;
 }
 async function open(file,options){
  return describe(await wordArchive.open(file,options),file);
 }
 // Both a DOCX reader and the Word pane supply an XML part provider. Only
 // actual ZIP archives have the write method used by the desktop editor.
 function describe(pkg,file=null){
  const doc=pkg.doc;
  const root=doc.documentElement,body=child(root,'body');
  ensure(isWord(root)&&root.localName==='document'&&body,'未找到 Word 文档正文。');
  const size=body.getElementsByTagName('*').length;
  ensure(size<=260000&&all(body,'p').length<=6000,'文档段落或对象较多，请拆分为不超过 6000 段的文件。');
  const model={file,pkg,box:wordStyle.geometry(doc),fields:[],paras:[],content:[],unsupported:0};
  const style=wordStyle.styles(pkg.xml);
  function add(node,cell=false){
   const p=parseParagraph(node,cell,style(node,cell),pkg);p.kind='p';
   p.index=model.paras.length;model.paras.push(p);
   if(!p.editable)model.unsupported++;
   return p;
  }
  for(const node of body.children){
   if(!isWord(node)){model.unsupported++;continue}
   if(node.localName==='p')model.content.push(add(node));
   else if(node.localName==='tbl'){
    const widths=kids(child(node,'tblGrid'),'gridCol').map(n=>+attr(n,'w')||0);
    const rows=kids(node,'tr').map(tr=>kids(tr,'tc').map(tc=>{
     const prop=child(tc,'tcPr'),span=+attr(child(prop,'gridSpan'))||1,v=child(prop,'vMerge');
     const ps=kids(tc,'p').map(n=>add(n,true));
     return {ps,span,merge:v?(attr(v)==='restart'?'restart':'continue'):'',text:()=>ps.map(p=>p.text()).join('\n').trim()};
    }));
    const count=rows.reduce((n,row)=>n+row.reduce((s,c)=>s+c.ps.length,0),0);
    if(count!==all(node,'p').length)model.unsupported++;
    model.content.push({kind:'table',widths,rows,pictures:()=>rows.flatMap(r=>r.flatMap(c=>c.ps.flatMap(p=>p.pictures())))});
   }else if(!['sectPr','bookmarkStart','bookmarkEnd','proofErr'].includes(node.localName))model.unsupported++;
  }
  labelDocument(model);
  model.media=model.paras.flatMap(p=>p.pictures());
  model.spans=()=>model._ranges||(model._ranges=ranges(doc,pkg.source));
  return model;
 }
 // Keep common prefix and suffix on their original styled runs. For same-length edits
 // (including batch punctuation), each character stays on its own original run.
 function distribute(t){
  if(!t.units.length)return [t.value];
  if(t.base===t.value)return t.units.map(u=>u.original);
  if(t.allocation?.value===t.value)return t.allocation.pieces;
  return partition(t.base,t.value,t.units.map(u=>u.original));
 }
 // A known selection is unambiguous even if the adjacent run contains the
 // same words. Preserve its exact boundaries across successive edits.
 function editText(t,value,range){
  if(t.value===value)return;
  if(value===t.base||t.units.length<2||!range&&!t.allocation)delete t.allocation;
  else t.allocation={value,pieces:partition(t.value,value,distribute(t),range)};
  t.value=value;
 }
 function partition(a,b,pieces,range){
  let start=0,tail=0;
  const len=Math.min(a.length,b.length);
  if(range&&b.startsWith(a.slice(0,range[0]))&&b.endsWith(a.slice(range[1]))&&b.length>=a.length-(range[1]-range[0])){
   start=range[0];tail=a.length-range[1];
  }else{
   while(start<len&&a[start]===b[start])start++;
   while(tail<len-start&&a[a.length-tail-1]===b[b.length-tail-1])tail++;
  }
  if(start&&/[\ud800-\udbff]/.test(a[start-1]))start--;
  if(tail&&/[\udc00-\udfff]/.test(a[a.length-tail]))tail--;
  let index=0,last=0;
  return pieces.map((piece,i)=>{
   index+=piece.length;
   let end=index;
   if(i===pieces.length-1)end=b.length;
   else if(index<=start)end=index;
   else if(index>=a.length-tail)end=index+b.length-a.length;
   else end=Math.min(index,b.length-tail);
   if(end>0&&/[\ud800-\udbff]/.test(b[end-1]))end++;
   end=Math.max(end,last);
   const s=b.slice(last,end);last=end;return s;
  });
 }
 // A run may contain several text nodes, a drawing, tabs and breaks. Split
 // only where formatting changes, and move every original control exactly once.
 function splitRun(run,styles){
  const props=child(run,'rPr'),fragment=run.ownerDocument.createDocumentFragment();
  let part,last='';
  for(const n of [...run.childNodes]){
   if(n===props)continue;
   const [flags,color,id]=styles.get(n)||[0,''],key=flags+'/'+color+'/'+(id||'');
   if(!part||last!==key){
    part=run.cloneNode(false);last=key;
    if(props)part.appendChild(props.cloneNode(true));
    if(flags||color||id)wordStyle.inline(part,flags,color,id);
    fragment.appendChild(part);
   }
   part.appendChild(n);
  }
  run.parentNode.replaceChild(fragment,run);
 }
 function writeParagraph(p){
  const node=p.node.cloneNode(true),elements=descendants(node),doc=node.ownerDocument;
  const make=tag=>doc.createElementNS(node.namespaceURI,(node.prefix?node.prefix+':':'')+tag);
  const styled=new WeakMap(),runs=new Set();
  for(const t of p.parts){
   if(t.kind!=='text'||t.base===t.value&&!t.marks?.length)continue;
   let offset=0;
   const values=distribute(t);
   ensure(values.join('')===t.value,'文字校验失败，已停止另存。');
   for(let i=0;i<values.length;i++){
    const old=t.units[i],value=values[i];
    const ranges=textMarks.clip(t.marks,offset,offset+value.length);offset+=value.length;
    if(old&&old.original===value&&!ranges.length)continue;
    const target=old?.at!=null?elements[old.at]:null;
    ensure(!target||literal(target)===old.original,'原段落已变化，请重新打开后编辑。');
    const frag=doc.createDocumentFragment();
    const run=target?target.parentNode:old?.runAt!=null?elements[old.runAt]:make('r');
    const add=(piece,flags=0,color='',id)=>{
     for(const s of piece.split(/([\n\t])/)){
      if(s==='\n'||s==='\t'){frag.appendChild(make(s==='\n'?'br':'tab'));continue}
      if(!s&&piece)continue;
      const text=target&&old.original===s?target.cloneNode(true):target?.localName==='t'?target.cloneNode(false):make('t');
      if(text.localName==='t'){
       text.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
       text.textContent=s;
      }
      if(flags||color||id){styled.set(text,[flags,color,id]);runs.add(run)}
      frag.appendChild(text);
     }
     return '';
    };
    textMarks.format(value,ranges,add,add);
    if(target)run.replaceChild(frag,target);
    else{run.appendChild(frag);if(!run.parentNode)node.appendChild(run)}
   }
  }
  if(p.override)wordStyle.apply(node,p.override);
  for(const run of runs)splitRun(run,styled);
  return new XMLSerializer().serializeToString(node);
 }
 // Only explicitly labelled, untransformed inline photos in body paragraphs.
 // A single relationship may be referenced again in VML, a fallback branch or
 // a protected paragraph not visible in our preview. Count the entire XML.
 function attachments(m){
  const result=new Map(),{pkg}=m;
  if(pkg.template||!m.media.length||!pkg.photoType)return result;
  const counts=new Map([...pkg.rels.keys()].map(key=>[key,0]));
  for(const el of pkg.doc.getElementsByTagName('*')){
   for(const attr of el.attributes)if(counts.has(attr.value))counts.set(attr.value,counts.get(attr.value)+1);
  }
  const one=(node,key)=>{
   const list=node?.getElementsByTagNameNS('*',key);
   if(list?.length===1)return list[0];
  };
  for(const p of m.body){
   const pictures=p.pictures();
   if(!pictures.length||!p.editable||p.header||p.role==='signature'||
    ['vanish','webHidden','specVanish'].some(k=>all(p.node,k).length))continue;
   const original=p.node.textContent;
   for(const pic of pictures){
    const {drawing,path,key}=pic;
    if(!path||counts.get(key)!==1||drawing?.localName!=='drawing'||drawing.parentNode.parentNode!==p.node)continue;
    const inline=one(drawing,'inline'),image=one(inline,'pic'),blip=one(image,'blip'),extent=one(inline,'extent');
    const frame=one(image,'xfrm'),ext=one(frame,'ext'),rect=one(image,'fillRect'),shape=one(image,'prstGeom');
    if(!blip||!frame||!ext||!rect||!extent||!one(image,'stretch')||shape?.getAttribute('prst')!=='rect'||
     blip.children.length||blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','embed')!==key||
     [...blip.attributes].some(a=>a.localName==='link')||['srcRect','tile','anchor','extLst','hlinkClick','hlinkHover','signatureLine'].some(k=>drawing.getElementsByTagNameNS('*',k).length))continue;
    const origin=one(frame,'off');
    if(!origin||+origin.getAttribute('x')!==0||+origin.getAttribute('y')!==0)continue;
    if(['rot','flipH','flipV'].some(a=>frame.hasAttribute(a))||['t','b','l','r'].some(a=>+rect.getAttribute(a)!==0)||
     !['cx','cy'].every(a=>Number.isSafeInteger(+ext.getAttribute(a))&&+ext.getAttribute(a)>0&&ext.getAttribute(a)===extent.getAttribute(a)))continue;
    const properties=[one(inline,'docPr'),one(image,'cNvPr')];
    if(properties.some(el=>!el||el.hasAttribute('hidden')))continue;
    const info=properties.map(el=>['name','descr','title'].map(k=>el.getAttribute(k)).join(' ')).join(' ');
    const label=info+' '+original;
    if(!/插图|附图|现场照|现场图|附件照片|配图/.test(label)||/章|签|印鉴|标识|徽标|水印|logo|seal|sign|stamp/i.test(label+' '+path))continue;
    const type=pkg.photoType(path);
    if(type)result.set(pic,{p,type});
   }
  }
  return result;
 }
 async function save(model,{template=false,photo=null}={}){
  if(!photo)return write(model,template);
  const {pic,bytes,type}=photo;
  ensure(!template&&attachments(model).get(pic)?.type===type,'无法确认附图位置，请还原附图后再试。');
  const blob=await write(model,false,new Map([[pic.path,photo]]));
  // Verify the actual ZIP, not just the text supplied to the serializer.
  const copy=await wordArchive.open(new File([blob],'副本.docx'));
  const saved=await copy.resource(pic.path,20*1024*1024);
  ensure(copy.rels.get(pic.key)===pic.path&&saved.length===bytes.length&&saved.every((v,i)=>v===bytes[i]),
   '保存后附图与所选图片不一致，未生成副本。');
  return blob;
 }
 function write(model,template,photos){
  const changed=model.paras.filter(p=>p.override||p.parts.some(x=>x.kind==='text'&&(x.value!==x.base||x.marks?.length)));
  if(!changed.length)return model.pkg.write(model.pkg.source,null,template,photos);
  const spans=model.spans(),source=model.pkg.source,chunks=[];
  let last=0;
  for(const p of changed){
   const [a,b]=spans.get(p.node)||[];
   ensure(p.editable&&last<=a&&a<b,'无法定位修改的段落，未生成副本。');
   chunks.push(source.slice(last,a),writeParagraph(p));last=b;
  }
  chunks.push(source.slice(last));
  // Match text in the serialized document to the requested values, including tabs and line breaks.
  return model.pkg.write(chunks.join(''),result=>{
   const original=all(model.pkg.doc,'p'),after=all(result,'p');
   const positions=new Map(original.map((p,i)=>[p,i]));
   ensure(original.length===after.length,'段落数量不一致，已停止另存。');
   for(const p of changed){
    const copy=parseParagraph(after[positions.get(p.node)],p.cell,p.style,model.pkg);
    ensure(p.text()===copy.text()&&picturePositions(p)===picturePositions(copy),
     '第 '+(p.index+1)+' 段文字或图片不一致，已停止另存。');
   }
  },template,photos);
 }
 return {open,describe,identify,save,attachments,distribute,editText,titleLevel,signDate,dateLine,letterMeta,letterHeader,recipient,closing};
})();
