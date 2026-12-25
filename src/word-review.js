// Conservative rules for property letters. Diagnostics are read-only; any fix is explicit.
const wordReview=(()=>{
 const standard={font:'仿宋_GB2312',size:14,line:520,rule:'exact',indent:560,chars:''};
 const layoutKeys=['align','before','after','keepNext','keepLines','widow'];
 const has=(s,key)=>Object.prototype.hasOwnProperty.call(s,key);
 const optional=(s,key,check)=>!has(s,key)||check(s[key]);
 function compatible(s){
  return !!(s&&typeof s.font==='string'&&typeof s.chars==='string'&&Number.isFinite(s.size)&&/^[\u3400-\u9fffA-Za-z0-9_ .()（）-]{1,64}$/.test(s.font)&&
   s.size>=5&&s.size<=48&&Number.isInteger(s.size*2)&&
   ['atLeast','exact','auto'].includes(s.rule)&&Number.isInteger(s.line)&&
   (s.line===0||s.line>=(s.rule==='auto'?120:s.size*20)&&s.line<=2000)&&
   Number.isInteger(s.indent)&&s.indent>=0&&s.indent<=2880&&
   (s.chars===''||/^\d{1,4}$/.test(s.chars)&&+s.chars<=600)&&
   optional(s,'align',v=>['left','right','center','both','distribute'].includes(v))&&
   ['before','after'].every(key=>optional(s,key,v=>Number.isInteger(v)&&v>=0&&v<=6000))&&
   ['keepNext','keepLines','widow'].every(key=>optional(s,key,v=>typeof v==='boolean')));
 }
 // Portable styles are data only. Never import markup, file paths, document
 // content, script or arbitrary keys from a Word inspector export.
 function styleSample(value){
  if(!compatible(value))return null;
  const {font,size,line,rule,indent,chars}=value;
  const style={font,size,line,rule,indent,chars};
  for(const key of layoutKeys)if(has(value,key))style[key]=value[key];
  return {format:'letter-body-style/1',style};
 }
 // Legacy six-field samples and the built-in standard must not silently
 // change paragraph layout. Preserve spacing based on line units or auto.
 function applicable(style,original){
  const result={...style};
  for(const key of ['before','after'])if(original[key+'Mode'])delete result[key];
  return result;
 }
 function mismatch(a,b){
  const indent=s=>s.chars!==''?+s.chars:s.size?Math.round(s.indent*5/s.size):s.indent;
  return a.font!==b.font||a.size!==b.size||b.line&&(a.line!==b.line||a.rule!==b.rule)||indent(a)!==indent(b)||
   layoutKeys.some(key=>has(b,key)&&a[key]!==b[key]);
 }
 function punctuation(s){
  // Neither change Latin text nor reinterpret dots, ranges, URLs, number/time punctuation or identifiers.
  const marks={',':'，',';':'；',':':'：','!':'！','?':'？'};
  return s.replace(/(?:https?:\/\/|www\.|[a-zA-Z]:[\\/]|@)[^\s，。；！？、]+|[,;:!?]/gi,(ch,i)=>{
   if(ch.length!==1)return ch;
   const left=s[i-1]||'',right=s[i+1]||'';
   const zh=/[\u3400-\u9fff）】》”]/;
   return zh.test(left)&&(!right||/[\s\u3400-\u9fff（【《“]/.test(right))?marks[ch]:ch;
  });
 }
 function canFix(t){
  return t.p.editable&&!t.p.cell&&!t.p.pictures().length&&
   ['body','heading','list','closing'].includes(t.p.role)&&!/^(\d{4}[.年-]|附[件表录]|【|第\s*\d+\s*页)/.test(t.value.trim());
 }
 // Only filenames whose identifier is explicit enough to compare. The
 // assistant's own export is YYYYMMDD-SSS-title; that encodes a sequence
 // but not the separate document-number year/month. Never infer those
 // fields from the date prefix, title digits, house numbers or suffixes.
 function filenameNumber(filename){
  if(typeof filename!=='string'||filename.length>256||/[\/\\\x00-\x1f]/.test(filename)||!(/\.docx$/i.test(filename)))return null;
  const name=filename.slice(0,-5);
  const own=/^(\d{4})(\d{2})(\d{2})-(\d{3})-(\S.*)$/.exec(name);
  if(own&&dateOK(own[1]+'-'+own[2]+'-'+own[3]))
   return {scope:'sequence',seq:own[4],display:own[4]};
  // Full, literal filename-safe number at the beginning of a name. Accept
  // an optional explicit number label; do not guess a slash-containing
  // organization prefix from an underscore or another sanitized character.
  const full=/^(?:(?:文件编号|发文字号|文号)\s*[:：]?\s*)?([A-Za-z][A-Za-z0-9.]{0,11})-(\d{4})-(\d{1,2})-(\d{3})(?:[-_ ]\S.*)?$/.exec(name);
  if(!full||+full[2]<1900||+full[3]<1||+full[3]>12)return null;
  return {scope:'full',stem:full[1],year:full[2],month:full[3].padStart(2,'0'),seq:full[4],display:full[1]+'-'+full[2]+'-'+full[3].padStart(2,'0')+'-'+full[4]};
 }
 function identityIssues(m,{code,day:issue},sign){
  const issues=[];
  // A repeated metadata/subject region is ambiguous. Leave the existing
  // generic warning in charge instead of claiming a definitive comparison.
  if(m.repeated.size)return issues;
  const filename=filenameNumber(m.file?.name);
  if(filename&&code&&/^\d{1,3}$/.test(code[4])){
   const body={stem:code[1],year:code[2],month:code[3].padStart(2,'0'),seq:code[4].padStart(3,'0')};
   const literalStem=/^[A-Za-z][A-Za-z0-9.]{0,11}$/.test(body.stem);
   const comparable=filename.scope==='sequence'||literalStem;
   const mismatch=filename.seq!==body.seq||filename.scope==='full'&&
    (filename.stem.toUpperCase()!==body.stem.toUpperCase()||filename.year!==body.year||filename.month!==body.month);
   if(comparable&&mismatch){
    const actual=filename.scope==='sequence'?body.seq:[body.stem,body.year,body.month,body.seq].join('-');
    const note='文件名'+(filename.scope==='sequence'?'序号':'文号')+' '+filename.display+' 与页首'+
      (filename.scope==='sequence'?'文号序号':'文号')+' '+actual+' 不一致。请核对，未修改文件名或原稿。';
    issues.push({code:'letter-filename-number-mismatch',level:'warning',field:'documentNumber',
      filename:filename.display,document:actual,scope:filename.scope,note});
   }
  }
  if(issue&&sign&&issue!==sign)
   issues.push({code:'letter-issue-sign-date-mismatch',level:'warning',field:'issueDate/signDate',
    issueDate:issue,signatureDate:sign,note:'发文与落款日期不同：页首 '+issue+'，落款 '+sign+'。已分别保留，请确认。'});
  return issues;
 }
 function inspect(m,style){
  const punct=[],format=[],notes=[],consistency=[];
  const body=m.paras.filter(p=>p.prose);
  for(const t of m.fields)if(canFix(t)){
   const value=punctuation(t.value);
   if(value!==t.value)punct.push({t,value});
  }
  if(style){
   for(const p of body)if(mismatch({...p.style,...p.override},applicable(style,p.style)))format.push(p);
   if(['before','after'].some(key=>has(style,key)&&body.some(p=>p.style[key+'Mode'])))
    notes.push('正文含自动或按行设置的段前后间距，保留这些间距；其他明确样式仍可调整。');
  }
  if(m.unsupported)notes.push('含 '+m.unsupported+' 处特殊结构，仅原样保留，预览可能省略。');
  if(m.box.sections>1)notes.push('文档含多节，各节页眉、页脚和页面设置保留在副本中。');
  if(m.hiddenImages)notes.push(m.hiddenImages+' 张图片无法预览，原图随副本保留。');
  if(m.contractType){
   notes.push('合同在原稿上修改，另存为副本。请核对签订主体、原有修订、报价明细与附件。');
   if(m.contractType==='service')notes.push('请对照报价单核对集水井是否纳入年度服务、费用归属及分期尾差。');
   if(m.contractType==='pump')notes.push('请核对验收生效条件、首款和累计付款比例，避免重复支付。');
  }
  if(m.sheetKind&&m.media.length)notes.push('转入表单会重排照片。保留原有位置请用“另存 Word”。');
  if(m.meeting)notes.push(...wordLetter.dateNotes(m));
  if(m.publicKind===projectRequest.kind){
   try{
    const d=wordLetter.requestDraft(m);
    notes.push(...projectRequest.notes(d,m.file.name));
   }catch(e){notes.push(e.message)}
  }
  if(m.publicKind===rectification.kind)notes.push(...rectification.notes(m.body.map(p=>p.text()).join('\n')));
  if(m.publicKind===maintenance.kind)notes.push(...maintenance.notes(m.body.map(p=>p.text()).join('\n'),m.file.name));
  if(m.recognized){
   if(m.repeated.size)notes.push('表头编号或函件主题重复，请核对原稿。');
   const meta=wordSource.letterMeta(m.meta.text()),{day:stamp,code}=meta;
   const last=m.body.slice().reverse().find(p=>p.text().trim());
   const sign=wordSource.dateLine(lines(last?.text()||'').pop()||'');
   if(!code)notes.push('文件编号不完整或不唯一，请核对原稿。');
   if(!stamp||!sign)notes.push('请核对发文和落款日期。');
   else if(stamp!==sign&&m.repeated.size)notes.push('发文与落款日期不同，已分别保留，请确认。');
   consistency.push(...identityIssues(m,meta,sign));
   notes.push(...consistency.map(issue=>issue.note));
   if(!m.salute)notes.push('未能确认主送称谓，请核对主题下方原文。');
   else if(m.header.rows[1]&&wordSource.recipient(m.header.rows[1][1]?.text())!==wordSource.recipient(m.salute.text()))notes.push('收文部门与主送称谓不同，请核对。');
   if(!m.label.text().replace(/^主题\s*[:：]/,'').trim())notes.push('尚未填写主题。');
  }
  return {punct,format,notes,consistency,body:body.length};
 }
 return {standard,compatible,styleSample,applicable,inspect,punctuation,filenameNumber,identityIssues};
})();
