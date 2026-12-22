// Shared with the standalone editor, the DOCX writer and the read-only WPS pane.
// The data portion is JSON serializable. No DOM, filesystem, fonts or network.
const officialRules=(()=>{
 const standard='GB/T 9704-2012';
 const severity={error:'严重错误',format:'格式不符合',advice:'优化建议',review:'需人工判断'};
 const rules={
  paper:['5.1','format','A4 纸型'],box:['5.2.1','format','版心和页边距'],
  body:['5.2.2','advice','正文字体和字号'],grid:['5.2.3','advice','行数和字数'],
  ink:['5.2.4','advice','一般文字颜色'],head:['7.2.4','review','发文机关标志'],
  number:['7.2.5','error','发文字号'],signer:['7.2.6','review','签发人'],
  rule:['7.2.7','format','红色分隔线'],title:['7.3.1','review','标题断行及字号'],
  recipient:['7.3.2','format','主送机关'],indent:['7.3.3','advice','正文和层次序数'],
  seal:['7.3.5','review','署名、成文日期和印章'],imprint:['7.4','review','版记'],
  footer:['7.5','review','页码'],special:['10','review','信函、命令和纪要'],
 };
 const spec={schema:'letter-official/1',standard,severity,
  clauses:Object.fromEntries(Object.entries(rules).map(([id,[section,level,label]])=>[id,{section,level,label}])),
  pageMM:{width:210,height:297,top:37,left:28,bodyWidth:156,bodyHeight:225,topLeftTolerance:1,
   headerGap:35,ruleGap:4,pageNumberGap:7},
  usual:{rows:22,columns:28,indent:2,body:'仿宋',title:'小标宋',level1:'黑体',level2:'楷体'},
  // Names and point mappings are local choices, not mandatory vendors.
  unitProfile:{title:'方正小标宋简体',body:'仿宋_GB2312',level1:'黑体',level2:'楷体_GB2312',
   footer:'宋体',western:'Times New Roman',titlePt:22,bodyPt:16,footerPt:14}};
 const mm=spec.pageMM;
 const margins=[mm.top,mm.width-mm.bodyWidth-mm.left,mm.height-mm.bodyHeight-mm.top,mm.left];
 const validNumber=value=>typeof value==='string'&&/^[\u3400-\u9fffA-Za-z0-9·]{1,36}〔[1-9][0-9]{3}〕[1-9][0-9]*号$/.test(value);
 const gridOf=d=>d.gov?.grid||spec.usual;
 const finding=(id,note,index,level=rules[id][1])=>({id,section:rules[id][0],level,note,...(Number.isInteger(index)?{index}:{})});
 const format=f=>'【'+severity[f.level]+'】'+standard+' §'+f.section+'　'+(f.index===undefined?'':'第 '+(f.index+1)+' 段　')+f.note;
 function dimensions(page,unit){
  const factor=unit==='pt'?25.4/72:unit==='twip'?25.4/1440:null;
  const values=['pageWidth','pageHeight','topMargin','rightMargin','bottomMargin','leftMargin'].map(k=>page?.[k]);
  if(!factor||values.some(v=>!Number.isFinite(v)||v<0||v*factor>2000))
   return [finding('box','未取得完整的页面尺寸或计量单位，需在原稿中核对。',null,'review')];
  const [w,h,t,r,b,l]=values.map(n=>n*factor),out=[];
  // Round only for display. Allow the quantisation of common print units.
  const near=(a,z,e=0)=>Math.abs(a-z)<=e+.04;
  if(!near(w,mm.width)||!near(h,mm.height))out.push(finding('paper','纸张应为纵向 A4，实测 '+w.toFixed(1)+' × '+h.toFixed(1)+' mm。'));
  if(!near(t,mm.top,mm.topLeftTolerance)||!near(l,mm.left,mm.topLeftTolerance))
   out.push(finding('box','上、左边距实测 '+t.toFixed(1)+'、'+l.toFixed(1)+' mm，参考 37、28 mm，允许各偏差 1 mm。'));
  if(!near(w-l-r,mm.bodyWidth)||!near(h-t-b,mm.bodyHeight))
   out.push(finding('box','版心实测 '+(w-l-r).toFixed(1)+' × '+(h-t-b).toFixed(1)+' mm，目标 156 × 225 mm。'));
  return out;
 }
 // A conventional heading occupies its own paragraph. A short caption
 // followed by prose is only a run, never a heading for the entire paragraph.
 // Keep offsets in the original UTF-16 text, including full-width punctuation.
 const marker=/^([一二三四五六七八九十百]+[、.．]|（[一二三四五六七八九十百]+）|\([一二三四五六七八九十百]+\)|[0-9０-９]{1,3}(?:、|[.．](?![0-9０-９]))|（[0-9０-９]{1,3}）|\([0-9０-９]{1,3}\))[ \t　]*/;
 function outline(value){
  if(typeof value!=='string'||/[\r\n\v\u2028\u2029]/.test(value))return null;
  const text=value.trim(),match=marker.exec(text);
  if(!match)return null;
  const numeric=/[0-9０-９]/.test(match[1]);
  const level=(numeric?3:1)+(/^[（(]/.test(match[1])?1:0);
  const at=match[0].length;
  if(at===text.length||/^[、，：。；！？:;!?]/.test(text[at]))return null;
  // Never split a time, URL or decimal. Multiple clauses in a sentence
  // are not evidence that its first clause is a heading.
  const tail=text.slice(at);
  const stop=/[。；！？：]|:(?![0-9０-９/])/.exec(tail);
  if(!stop)return text.length<=80&&!/[，,;!?]$/.test(text)?{level,end:0}:null;
  const end=at+stop.index+1;
  if(!stop.index||end>80||/[，,]/.test(tail.slice(0,stop.index)))return null;
  if(end===text.length)return /[：:]/.test(stop[0])?{level,end:0}:null;
  return {level,end:value.length-value.trimStart().length+end};
 }
 function issueFits(number,signer,cols){
  // Reserve one character on each side plus a gap between the fields.
  const cells=s=>Array.from(s).reduce((n,c)=>n+(/[A-Za-z0-9]/.test(c)?.66:1),0);
  return !signer||!!number&&!/[\r\n\t\u0085\u2028\u2029]/.test(signer)&&cells(number)+cells('签发人：'+signer)+3<=cols;
 }
 // Check the actual row supplied to the writer as well as its field values.
 // A right tab is a layout instruction, not proof of physical pagination.
 function hasIssueRow(m,number,signer,columns){
  const rows=m.items.filter(b=>b.type==='p'&&b.field==='number');
  if(rows.length!==1||m.items.some(b=>b.field==='signer'))return false;
  const b=rows[0],i=b.issue;
  return !!i&&b.gov&&b.align==='left'&&b.together&&b.text===number+'签发人：'+signer&&
   i.number===number&&i.label==='签发人：'&&i.signer===signer&&
   i.inset===Math.floor(m.geo.width/columns)&&i.inset>0;
 }
 function inspect(d,m){
  const g=m.geo,{rows,columns}=gridOf(d),{number,signer}=m.gov.fields;
  const out=dimensions({pageWidth:g.w,pageHeight:g.h,topMargin:g.t,rightMargin:g.r,bottomMargin:g.b,leftMargin:g.l},'twip');
  if((number||signer||d.layout==='red')&&!validNumber(number))
   out.push(finding('number','请填写机关代字、六角括号年份和无前导零的序号，如示办〔2026〕1号。'));
  if(!issueFits(number,signer,columns))out.push(finding('signer','文号与签发人过长，无法保证同排。请核对是否需要联合行文版式。',null,'error'));
  else if(signer&&!hasIssueRow(m,number,signer,columns))
   out.push(finding('signer','文号与签发人的同段位置或内容不一致，请重新核对签发栏。',null,'error'));
  if(rows!==spec.usual.rows||columns!==spec.usual.columns)
   out.push(finding('grid','当前为单位例外 '+rows+' 行 × '+columns+' 字，请核对调整依据。'));
  if(d.layout==='red')out.push(finding('head','请在接收端核对机关标志上边缘和分隔线位置。'));
  if(m.items.filter(b=>b.role==='title').length>1)out.push(finding('title','标题已分行，请确认短语完整且无单字成行。'));
  if(m.items.some(b=>b.gov&&b.role!=='masthead'&&(b.color&&!/^0{6}$/.test(b.color)||b.marks?.length)))
   out.push(finding('ink','核对正文中的颜色和局部强调。'));
  if(!d.issuer?.trim()||!d.showDate||!d.date||d.gov?.reserve)
   out.push(finding('seal','请核对署名和成文日期。预留印章位置不代表已签章。'));
  out.push(finding('imprint','如需抄送或印发信息，请核对末页版记。'));
  out.push(finding('footer','核对奇偶页码、空白页和版记页。最终分页请以接收端实测为准。'));
  return out;
 }
 // Only use host measurements. A missing, mixed or undefined value is not
 // treated as zero or as proof of compliance. No document text in findings.
 function forHost(report){
  const md=report?.metadata;
  const out=dimensions(md?.pageSetup,md?.unit);
  if(md?.unit!=='pt'||!Array.isArray(report.paragraphs))return out.concat(finding('body','需本机按磅返回段落参数。',null,'review'));
  let unknown=false,sampled=0,omitted=0;
  const expected={title:[22,/小标宋|XiaoBiaoSong/i],heading1:[16,/黑体|SimHei/i],
   heading2:[16,/楷体|KaiTi/i],heading3:[16,/仿宋|FangSong/i],heading4:[16,/仿宋|FangSong/i],body:[16,/仿宋|FangSong/i]};
  for(const p of report.paragraphs){
   if(!p||!Object.prototype.hasOwnProperty.call(expected,p.role))continue;
   sampled++;
   if(out.length>=30){omitted++;continue}
   // Text is optional in local reports. A paragraph-wide measurement
   // cannot establish the typeface of either half of an inline heading.
   const part=p.role!=='title'&&outline(p.text);
   if(part?.end){
    out.push(finding('indent','层次标题与正文同段，请分别核对两部分的格式。',p.index,'review'));
    continue;
   }
   const role=part?'heading'+part.level:p.role;
   if(!p.font||!Number.isFinite(p.fontSize)||p.fontSize<=0||p.fontSize>200){unknown=true;continue}
   const [size,re]=expected[role];
   if(!re.test(p.font)||Math.abs(size-p.fontSize)>.05)
    out.push(finding(role==='title'?'title':role==='body'?'body':'indent',
     '识别为'+(role==='title'?'标题':role==='body'?'正文':'层次标题')+'，请核对字体及'+size+' 磅字号。',p.index,'advice'));
   if(role!=='body')continue;
   if(!Number.isFinite(p.firstLineIndent)||Math.abs(p.firstLineIndent)>1000)unknown=true;
   else if(Math.abs(p.firstLineIndent-32)>1)out.push(finding('indent','请核对正文首行两字缩进，主送和署名等除外。',p.index));
  }
  if(unknown||!sampled)out.push(finding('body','部分段落未取得可用的单一字体、字号或缩进。',null,'review'));
  if(omitted)out.push(finding('body','提示较多，另有 '+omitted+' 段未逐条列出。请分段复核。',null,'review'));
  out.push(finding('grid','行字数为一般要求。请结合实际分页核对单位例外、字体替换和多节页面。',null,'review'));
  return out;
 }
 return {spec,margins,validNumber,gridOf,outline,issueFits,inspect,forHost,format};
})();
if(typeof module!=='undefined')module.exports=officialRules;
