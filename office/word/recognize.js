// Word replaces a range as one run. Allow a styled label next to its value,
// but never flatten different character styles inside the selected value.
// Call again on the current range immediately before writing.
function originalRangeSafe(node,settings,match,whole=false){
 if(!node||wordStyle.all(settings,'documentProtection').some(n=>!/^(?:0|false|off)$/i.test(wordStyle.attr(n,'enforcement'))))return false;
 const ns=node.namespaceURI,units=[];
 let text='',blockProps;
 const elements=node.getElementsByTagName('*');
 if(elements.length>60000)return false;
 for(const el of elements){
  const k=el.localName;
  if(/^(?:drawing|pict|object|txbxContent|sym|fldSimple|fldChar|instrText|sdt|del|delText|ins|moveFrom|moveTo|moveFromRangeStart|moveToRangeStart|hyperlink|commentRangeStart|commentRangeEnd|commentReference|oMath|footnoteReference|endnoteReference|permStart|permEnd|customXml|subDoc|altChunk|pPrChange|rPrChange|sectPrChange|vanish|webHidden|specVanish|AlternateContent)$/.test(k))return false;
  if(k==='bookmarkStart'&&wordStyle.attr(el,'name')!=='_GoBack')return false;
  if(k==='br'&&['page','column'].includes(wordStyle.attr(el,'type'))||k==='sectPr'&&el.parentNode.localName==='pPr')return false;
  if(el.namespaceURI!==ns)continue;
  if(match==null){
   // Newly generated multi-paragraph replacements use real paragraphs.
   // An intervening manual break or mixed run styling belongs to Word.
   if(whole){
    if(k==='br'||k==='cr')return false;
    if(k==='p')blockProps=undefined;
    if(k==='t'&&el.textContent){
     const props=wordStyle.child(el.parentNode,'rPr')||null;
     if(blockProps===undefined)blockProps=props;
     else if(blockProps!==props&&(!blockProps||!props||!blockProps.isEqualNode(props)))return false;
    }
   }
   continue;
  }
  if(k==='t'){
   const a=text.length;
   text+=el.textContent;
   if(text.length>a)units.push({a,b:text.length,run:el.parentNode});
  }else if(k==='br'||k==='cr')text+='\n';
  else if(k==='tab')text+='\t';
  else if(k==='noBreakHyphen')text+='‑';
  else if(k==='softHyphen')text+='\u00ad';
 }
 if(match==null)return true;
 // The host may add a paragraph terminator, but an explicit break in the
 // XML belongs to the author. Do not trim it off when replacing a range.
 if(whole&&text!==match)return false;
 const a=text.indexOf(match),b=a+match.length;
 if(a<0||text.indexOf(match,a+1)!==-1)return false;
 let first;
 for(const u of units){
  if(u.b<=a||u.a>=b)continue;
  const props=wordStyle.child(u.run,'rPr')||null;
  if(first===undefined)first=props;
  else if(first!==props&&(!first||!props||!first.isEqualNode(props)))return false;
 }
 return first!==undefined;
}
// A legacy notice has no content controls. Identify the same title, number,
// signature and date as the desktop, but keep the actual Word ranges. A
// paragraph break or soft return is never replaced with reconstructed text.
function dispatchOriginal(m,plain,aligned,host,makeTarget){
 const rule=projectDocs.dispatch;
 if(!rule||m.recognized||m.meeting||m.contractType||m.sheetKind||m.purpose==='工作联系函'||m.dispatchMarker==='LA_noticeNumber')return;
 const rows=[];
 const known=m.publicKind===rule.kind;
 for(const p of m.body){
  for(const line of plain(p.text()).split('\n')){
   if(!line.trim())continue;
   rows.push({p,s:line.trim()});
   if(!known&&rows.length===6&&!rows.some(r=>rule.parseNumber(r.s)))return;
  }
 }
 const at=rows.slice(0,6).findIndex(r=>rule.parseNumber(r.s));
 const blocked=reason=>({kind:'印发通知（待核）',fields:[],anchors:[],paragraphs:host.length,skipped:m.paras.length,style:'',reason});
 const uncertain=()=>blocked('标题、文号或联合署名无法一一对应。已保留原稿，请在 Word 核对。');
 if(at<0)return known?uncertain():undefined;
 const red=at===0||at===1&&rows[0].s.endsWith('文件');
 const start=red?at+1:0;
 const end=red?rows.findIndex((r,i)=>i>at&&/[：:]$/.test(r.s)):at;
 const head=rows.slice(start,end);
 const title=head.map(r=>r.s).join('');
 const book=/关于(?:联合)?印发《(.+)》的通知$/.exec(title);
 if(!book||!head.length||head.length>5||/工作联系函|^主题[：:]|[。；！？]/.test(title))return known?uncertain():undefined;
 if(!aligned||m.tables.length||m.unsupported||m.media.length||m.box.sections>1||
  m.paras.some(p=>!p.editable||p.omitted||p.style.prefix))
  return blocked('印发通知含图片、表格、复杂对象或段落位置不一致，已保留原稿。');
 let d;
 try{
  d=rule.parse(rows.map(r=>r.s).join('\n'),projectDocs.blank(rule.kind));
 }catch(e){return blocked(e.message)}
 const to=red?end:at+1,day=rows.length-1-Number(d.dispatch.note);
 const names=[d.issuer,d.dept].filter(Boolean);
 const prefix=title.slice(0,book.index);
 const sign=day-1-Number(!!d.dept&&rows[day-1].s===d.dept);
 if(!names.length||!prefix.startsWith(d.issuer)||!prefix.endsWith(names.at(-1))||
    sign<=to+1||!wordSource.dateLine(rows[day].s)||!d.to||d.issuer===d.dept||
    !/〔[0-9０-９]{4}〕/.test(rows[at].s))return uncertain();
 const fields=[],anchors=new Map();
 const anchor=p=>anchors.set(p.index,{index:p.index,text:plain(p.text())});
 for(const [i,r] of rows.entries())if(i<=to||i>=sign)anchor(r.p);
 const add=(label,value,parts,field)=>{
  const targets=parts.map(r=>makeTarget(r.p,label,value));
  if(!targets.length||targets.some(t=>!t)||new Set(targets.map(t=>t.index)).size!==targets.length)return false;
  fields.push({label,value,targets,field});return true;
 };
 // Do not guess where an abbreviated name belongs, or write just one
 // occurrence when another is ambiguous, styled differently or protected.
 const unique=(part,value)=>part.filter(r=>r.s.includes(value));
 for(const [i,name] of names.entries()){
  const top=unique(head,name),bottom=unique(rows.slice(sign,day),name);
  if(top.length!==1||bottom.length!==1)return uncertain();
  const hits=[...top,...bottom];
  if(red&&at===1){
   if(i===0&&rows[0].s===name+'文件')hits.push(rows[0]);
   else if(i===0||rows[0].s.includes(name))return uncertain();
  }
  if(!add(i?'联合发文机关':'发文机关',name,hits,'agency'))return uncertain();
 }
 const from=book.index+book[0].indexOf('《')+1,until=from+book[1].length;
 let offset=0,segment=0;
 for(const r of head){
  const next=offset+r.s.length;
  const part=title.slice(Math.max(from,offset),Math.min(until,next));
  if(part&&!add('印发文件名'+(part===book[1]?'':'（第'+(++segment)+'行）'),part,[r],'file'))return uncertain();
  offset=next;
 }
 const issue=rows[at];
 const code=issue.s.replace(/^(?:发文字号|文号)[：:]\s*/,'');
 if(!add('发文字号',code,[issue],'issue')){
  // Preserve the desktop's year/title bookmark. Never weaken the general
  // range guard just to replace the paragraph containing that bookmark.
  if(!wordStyle.all(issue.p.node,'bookmarkStart').some(el=>
    /^LA_dispatch(?:Generated|Manual)(?:Auto|Fixed)Year$/.test(wordStyle.attr(el,'name'))))return uncertain();
  fields.push({label:'发文字号（书签保护）',value:code,readOnly:true,targets:[anchors.get(issue.p.index)]});
 }
 const recipient=d.to.replace(/^主送(?:机关)?[：:]\s*/,'');
 if(!add('主送机关',recipient,[rows[to]],'recipient')||!add('成文日期',rows[day].s,[rows[day]],'date'))return uncertain();
 let skipped=0;
 for(let i=to+1;i<sign;i++){
  const r=rows[i];
  if(fields.length>=200||/^(?:签发|签收|签名|签字|审批|盖章)[：:]/.test(r.s)||!add('正文 '+(i-to),r.s,[r],'line'))skipped++;
 }
 return {kind:d.dept?rule.kind+'（联合发文）':rule.kind,fields,anchors:[...anchors.values()],skipped,paragraphs:host.length,style:''};
}
// Word supplies Flat OPC, the desktop supplies a ZIP. Both use wordSource's
// paragraph classifier, exclusions, table analysis and signature detection.
// Return only strings and offsets so the pane can release the full XML.
function originalFields(source,host){
 const {body,styles,settings}=wordSampler.parseParts(source);
 const doc=body.ownerDocument.implementation.createDocument(body.namespaceURI,'w:document',null);
 doc.documentElement.appendChild(doc.importNode(body,true));
 const m=wordSource.describe({doc,xml:name=>({'word/styles.xml':styles,'word/settings.xml':settings})[name],
  rels:new Map(),headers:new Map()});
 const fields=[],out=[],byText=new Map(),seen=new Map();
 const plain=s=>String(s).replace(/[\r\n\u0007]+$/,'').replace(/\r\n?|\v/g,'\n');
 const hostText=host.map(plain);
 const originals=m.paras.map(p=>plain(p.text()));
 const aligned=originals.length===hostText.length&&originals.every((v,i)=>v===hostText[i]);
 hostText.forEach((s,i)=>byText.set(s,byText.has(s)?null:i));
 for(const s of originals)seen.set(s,1+(seen.get(s)||0));
 const locate=(p,text)=>aligned?p.index:seen.get(text)===1?byText.get(text):null;
 const kind=m.purpose;
 const isLetter=kind==='工作联系函';
 // A permission range can start before a paragraph and end after it.
 if(wordStyle.all(settings,'documentProtection').some(n=>!/^(?:0|false|off)$/i.test(wordStyle.attr(n,'enforcement')))||
   wordStyle.all(body,'permStart').length||wordStyle.all(body,'permEnd').length)
  return {kind,fields:[],skipped:m.paras.length,paragraphs:host.length,style:''};
 const intro=m.body.filter(p=>p.text().trim()).slice(0,6);
 const formHeader=m.meeting?m.tables[0]:m.header;
 const isSalute=p=>!isLetter&&intro.includes(p)&&!p.cell&&p.role!=='title'&&
   /^(?:尊敬的|亲爱的|各位|致[：:]|主送[：:]|各[\u3400-\u9fff]{1,20}[：:])[^。；]{0,65}[：:]$/.test(p.text().trim());
 const columns=new Map();
 if(m.sheetKind||m.contractType||m.meeting){
  // Reuse the desktop template engine's table label and signature guards.
  wordTemplate.suggest(m);
  for(const t of m.fields)if(t.p.cell&&t.columnName&&!/签|章|审批|批准|审核|复核人/.test(t.columnName))
   columns.set(t.p,t.columnName);
 }
 const metadata=formHeader?.rows;
 const validHeader=!isLetter||wordSource.letterHeader(formHeader);
 const destination=isLetter&&validHeader?metadata[1]?.[1]:null;
 const address=wordSource.recipient(m.salute?.text());
 const duplicateAddress=!!(address&&m.body.filter(p=>wordSource.recipient(p.text())===address).length>1);
 const linked=!!(destination&&address&&wordSource.recipient(destination.text())===address);
 const ambiguous=duplicateAddress||isLetter&&formHeader&&(!validHeader||destination&&
   (destination.ps.filter(p=>p.text().trim()).length!==1||!linked));
 // Recipient and room paragraphs are read dependencies, never additional
 // write targets. Include protected address text even when it has no input.
 const anchors=[];
 const contacts=m.body.filter(p=>p.text().trim()).slice(0,12).filter(p=>
  /^(?:致|主送|房号|楼栋及房号|房屋编号|项目名称|收文单位|收文部门)\s*[:：]/.test(p.text().trim())||isSalute(p));
 for(const p of new Set([m.salute,...(destination?.ps||[]),...contacts])){
  if(!p)continue;
  const text=plain(p.text());
  if(!text.trim())continue;
  const index=locate(p,text);
  if(index==null||anchors.length>=16)return {kind,fields:[],skipped:m.paras.length,paragraphs:host.length,style:''};
  anchors.push({index,text});
 }
 let skipped=0;
 const makeTarget=(p,label,match)=>{
  const text=plain(p.text()),i=locate(p,text);
  if(!match?.trim()||i==null||!text||text.length>30000||fields.length>=200){skipped++;return}
  const start=text.indexOf(match);
  const full=match===text&&p.text()===text;
  // Word's Find syntax interprets ^ codes. Only use literal, unique short
  // fragments in composite paragraphs. Full paragraphs have their own range.
  if(start<0||(!full&&(match.length>240||/[\n^]/.test(match)||text.indexOf(match,start+1)>=0))||
    !originalRangeSafe(p.node,null,match,full)){skipped++;return}
  return {label,role:p.role,index:i,text,value:match,full};
 };
 const notice=dispatchOriginal(m,plain,aligned,host,makeTarget);
 if(notice)return notice;
 const holder=(p,label,match)=>{
  const field=makeTarget(p,label,match);
  if(field)fields.push(field);
 };
 for(const p of m.paras){
  const v=plain(p.text()),s=v.trim();
  if(!s||p.omitted)continue;
  if(m.repeated.has(p)){skipped++;continue}
  if(isLetter&&ambiguous&&(p===m.salute||destination?.ps.includes(p)||wordSource.recipient(s)===address)){
   skipped++;continue;
  }
  if(!p.editable||p.pictures().length||wordStyle.all(p.node,'bookmarkStart').some(n=>wordStyle.attr(n,'name')!=='_GoBack')){
   skipped++;continue;
  }
  if(p.cell){
   if(!p.header){
    if(columns.has(p)&&p.parts.length===1)holder(p,columns.get(p),v);
    continue;
   }
   if(!validHeader){skipped++;continue}
   let found=false;
   for(const [r,row] of (metadata||[]).entries()){
    for(let c=1;c<row.length;c+=2){
     if(!row[c].ps.includes(p)||isLetter&&c>=5)continue;
     if(isLetter&&r===1&&c===1){holder(p,'收文单位',wordSource.recipient(s));found=true;continue}
     const who=r?'收文':'发文';
     const title=isLetter?who+(c===3?'经办人':row[c].ps.indexOf(p)>0?'部门':'单位'):p.label;
     if(/签发|签收|签名|签字|盖章/.test(title))continue;
     for(const [n,t] of p.parts.filter(t=>t.kind==='text').entries())
      holder(p,isLetter&&c===1&&n?who+'部门':title,t.value.trim());
     found=true;
    }
   }
   if(!found)skipped++;
   continue;
  }
  if(p.role==='meta'){
   const {code,stamp}=wordSource.letterMeta(v);
   if(code)holder(p,'文件编号',code[0]);
   if(stamp)holder(p,'发文时间',stamp);
   if(!code||!stamp)skipped++;
   continue;
  }
  if(p.role==='title'&&isLetter)continue;
  if(isSalute(p)){holder(p,'称谓',s.replace(/[：:]$/,''));continue}
  const labelled=/^(会议地点|会议时间|参会人员|会议主题|主持人|记录人|报事事项|报事地点|缓急程度|资金来源|现场联系人|联系方式|整改时限|整改要求|涉及范围|时间安排|发文单位|发文日期|落款日期)\s*[：:]\s*([^\n]+)$/.exec(s);
  if(labelled){
   if(/日期$/.test(labelled[1])&&!wordSource.dateLine(labelled[2])){skipped++;continue}
   holder(p,labelled[1],labelled[2]);continue;
  }
  if(p.role==='title'&&!isLetter&&p.parts.length===1){holder(p,kind==='Word 原稿'?'标题':kind+'标题',v);continue}
  // Legacy letters pasted with Shift+Enter can hold a whole body in
  // one paragraph. Only group ordinary soft breaks, never page boundaries.
  if(isLetter&&p.role==='body'&&v.includes('\n')&&!v.includes('\t')&&p.parts.every(t=>t.kind==='text'||t.value==='\n')&&
    !wordStyle.all(p.node,'br').some(b=>['page','column'].includes(wordStyle.attr(b,'type')))){
   holder(p,p.label,v);continue;
  }
  if(/^(?:签发|签收|签名|签字|审批|盖章)[：:]/.test(s))continue;
  if(p.role==='subject'&&!s.includes('\n'))holder(p,'主题',s.replace(/^主题\s*[:：]\s*/,''));
  else if(p.role==='greeting')holder(p,'主送称谓',wordSource.recipient(s));
  else if(p.parts.length===1)holder(p,p.label||'文字',v);
  else for(const t of p.parts)if(t.kind==='text'&&t.editable&&t.value.trim())holder(p,t.label||p.label,t.value.trim());
 }
 const recipient=fields.find(f=>f.label==='收文单位');
 const greeting=fields.find(f=>f.label==='主送称谓');
 for(const f of fields){
  // If one half is protected or does not map to Word, do not offer a
  // silent one-sided change to the other half of a linked recipient.
  if(linked&&(f===recipient||f===greeting)&&(!recipient||!greeting||recipient.value!==greeting.value)){skipped++;continue}
  if(linked&&f===greeting)continue;
  const pair=linked&&f===recipient?[f,greeting]:[f];
  out.push({label:f.label,value:f.value,targets:pair});
 }
 const style=m.sample?.style;
 return {kind,fields:out,anchors,skipped,paragraphs:host.length,style:style?wordStyle.description(style):''};
}
