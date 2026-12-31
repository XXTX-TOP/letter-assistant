// Pure diagnostics for one plain-text snapshot. Do not apply a suggestion to
// another revision. Offsets, including line endings and astral text, are UTF-16.
;(()=>{
 'use strict';
 const hint='产品提示';
 const official='GB/T 9704—2012';
 const prose='中文正文，保留原文含义及段首缩进';
 const levels=['','一','二','三','四','五'];
 const marks={',':'，',':':'：',';':'；','!':'！','?':'？'};
 const han=/[\u3400-\u9fff]/u;
 const separator=/[，。：；！？、]/u;
 const finalMark=/^[【\[（(]?(?:签发状态|文件状态|文稿状态|状态)?[\s:：]*(?:已签发|归档定稿|已签章|已归档|签发稿|正式签发稿|盖章件|签章件|签发定稿|已盖章)(?:$|[】\]）)：:，。\s])/u;
 const seal=/签字|签名|签章|签发|签收|签署|印章|用印|公章|盖章|落款|签押|手印|骑缝章|经办人|法定代表人|审核人|核准人|批准人|签批|签订|签约|签认|署名|[\t\uFFFC]|_{2,}|＿{2,}/u;
 const legal=/责任|赔偿|违约|免责|合同|协议|履约|甲方|乙方|丙方|索赔|生效|处罚|侵权|追究|追偿|仲裁|诉讼|罚款|承担|法律|法规|依法|条款|民法典|授权委托|保密义务|承诺|第[零〇一二三四五六七八九十百千万两\d０-９]+条/u;
 const finance=/金额|价款|付款|缴款|货款|款项|总价|单价|人民币|[￥¥$€£]|开户名称|账户名|保证金|欠款|银行账号/u;
 const link=/(?:[a-z][a-z0-9+.-]{0,15}:\/\/|www\.|[@＠]|[a-z]:[\\/])/iu;
 const meta=/^(?:[>＞]|(?:原文|引文|引用|摘录|文号|发文字号|文件编号|收文编号|档号|编号|发文日期|成文日期|落款日期|署名|联系人|电话|邮箱|地址|主送|抄送|收文单位|发文单位|甲方|乙方|丙方|收款人|开户行|账号|附件|附录)\s*[:：]|附件[一二三四五六七八九十\d０-９]|第\s*[0-9０-９]+\s*页)/u;
 const roleSkip=new Set(['protected','signer','date','tableCaption','figureCaption','references','attachment','title']);
 // Do not hand arbitrary document metadata to the formatter or any transport.
 // Only use the existing local text projector, with a plain-script fallback.
 function paragraphs(text){
  if(globalThis.letterSmartFormat?.text){
   try{return letterSmartFormat.text(text)}
   catch{return null} // Respect the host's text and paragraph limits.
  }
  if(globalThis.letterFormatSource?.fromText&&globalThis.letterFormatDetect?.detect){
   const {blocks}=letterFormatSource.fromText(text);
   return {blocks,prediction:letterFormatDetect.detect(blocks)};
  }
  const blocks=[];
  let start=0;
  for(const m of text.matchAll(/\r\n|[\r\n\u2028\u2029]/gu)){
   blocks.push({text:text.slice(start,m.index),eol:m[0]});
   start=m.index+m[0].length;
  }
  blocks.push({text:text.slice(start),eol:''});
  return {blocks};
 }

 // Carry quote depth over clause and paragraph boundaries. Mask whole affected
 // clauses at equal UTF-16 length so no punctuation inside them can be emitted.
 const closing={'“':'”','‘':'’','「':'」','『':'』','《':'》','〈':'〉','【':'】','"':'"',"'":"'",'`':'`'};
 const quoteMark=/[“”‘’「」『』《》〈〉【】"'`]/gu;
 function quoted(line,stack){
  let skip=stack.length>0;
  for(const m of line.matchAll(quoteMark)){
   const c=m[0];
   if((c==="'"||c==='’')&&/[a-z]/i.test(line[m.index-1]||'')&&/[a-z]/i.test(line[m.index+1]||''))continue;
   skip=true;
   if(stack.at(-1)===c)stack.pop();
   else if(closing[c])stack.push(closing[c]);
  }
  return skip;
 }
 function plainClauses(line,stack){
  if(!stack.length&&line.search(quoteMark)<0)return line;
  return line.replace(/[^，。！？；]+/gu,s=>quoted(s,stack)?'\uFFFC'.repeat(s.length):s);
 }

 // Chinese ordinal styles from smart-format/detect.js. Never turn a decimal,
 // a dotted outline, a legal article or an ordinary numbered sentence into a title.
 function heading(s,row){
  if(row&&(row.role!=='heading'||row.uncertain))return;
  if(s.length>55||/[。；！？;!?]|[：:]$/u.test(s))return;
  const m=/^(?:([一二三四五六七八九十百]{1,4})[、.．]|[（(]([一二三四五六七八九十百]{1,4})[）)][、.．]?|([0-9０-９]{1,3})[、.．]|[（(]([0-9０-９]{1,3})[）)][、.．]?|([①-⑳])[、.．]?)(?=[ \u3000]*[\u3400-\u9fff])/u.exec(s);
  if(!m)return;
  const level=m.findIndex((v,i)=>i>0&&v!==undefined),digits=m[level];
  if(row&&row.level!==level)return;
  const rest=s.slice(m[0].length).trim();
  if(technical.test(rest)||/^(?:请勿|请各|共计|合计|截至|现有|经核实|万元|元整|平方米|毫米|千瓦)|已(?:经|于|完成|修复|确认|提交|处理|整改|通过)/u.test(rest))return;
  let number;
  if(level<3){
   if(!/^(?:百|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])$/u.test(digits))return;
   const ten=digits.indexOf('十'),n=c=>c?'零一二三四五六七八九'.indexOf(c):0;
   number=digits==='百'?100:ten<0?n(digits):(ten?n(digits[0]):1)*10+n(digits[ten+1]);
  }else if(level<5){
   if(/^[0０]/u.test(digits))return;
   number=Number(digits.normalize('NFKC')); // comparison only, preserve typed digits
  }else number=digits.charCodeAt(0)-0x2460+1;
  return {level,number,original:m[0],marker:['',digits+'、','（'+digits+'）',digits+'.','（'+digits+'）',digits][level]};
 }

 function checkHeading(h,offset,history,ref,emit){
  const {level,number,original,marker}=h;
  const key='heading.'+level,scope=levels[level]+'级标题候选，保留原序号，按上下文核对';
  const previous=history[level],deeper=history.length>1&&level>history.length;
  if(original!==marker){
   const useRef=ref&&level<=4;
   emit(offset,offset+original.length,key+'.marker','序号可写作“'+marker+'”，请确认本段是标题。',marker,false,
    useRef?official+' 7.3.3':hint,useRef?'所选公文参照 · '+scope:scope);
  }
  // The first observed item may be an excerpt. Restart children at a new parent.
  if(deeper||previous!==undefined&&number!==previous+1){
   const reason=deeper?'相邻标题从第'+levels[history.length-1]+'级跳到第'+levels[level]+'级，请核对中间层级。':
    number===previous?'同级标题序号重复，请核对是否另起一组。':'同级标题序号不连续，请对照原稿核对。';
   emit(offset,offset+original.length,key+(deeper?'.depth':'.sequence'),reason,null,false,hint,scope,'warning');
  }
  history.length=level+1;
  history[level]=number;
 }

 // The five width substitutions are shared with wordReview.punctuation.
 // Even when wordReview is present, only allow them on plain Chinese prose.
 const technical=/[0-9０-９a-zＡ-Ｚａ-ｚ@＠%％#＃&=<>\/\\_～~\[\]〔〕{}|]|[〇零一二三四五六七八九十百千万亿两壹贰叁肆伍陆柒捌玖拾佰仟萬億](?:单元|[年号月日时分秒元圆角室栋层台户项件])/iu;
 const ratio=/([〇零一二三四五六七八九十百千万亿两壹贰叁肆伍陆柒捌玖拾佰仟萬億])[ \u3000]*[:：][ \u3000]*(?=[〇零一二三四五六七八九十百千万亿两壹贰叁肆伍陆柒捌玖拾佰仟萬億])/gu;
 function checkProse(line,offset,emit){
  const review=typeof wordReview!=='undefined'?wordReview:globalThis.wordReview;
  for(const m of line.matchAll(/[^，。！？；]+[，。！？；]?/gu)){
   if(!han.test(m[0])||technical.test(m[0]))continue;
   // Mask only the ratio separator and its padding. Leave nearby prose editable.
   const s=m[0].replace(ratio,(value,left)=>left+'\uFFFC'.repeat(value.length-1)),base=offset+m.index;
   const corrected=review?.punctuation?.(s);
   for(const mark of s.matchAll(/[,;:!?]/gu)){
    const i=mark.index,to=marks[mark[0]];
    if(!han.test(s[i-1]||'')||i+1<s.length&&!/[\u3400-\u9fff（ \u3000]/u.test(s[i+1]))continue;
    if(corrected!==undefined&&corrected[i]!==to)continue;
    emit(base+i,base+i+1,'punct.width','中文语句中的半角标点可换成全角。',to,true,hint,prose);
   }
   if(s.endsWith('.')&&han.test(s.at(-2)||''))
    emit(base+s.length-1,base+s.length,'punct.period','请确认句末的点号是否表示中文句号。','。',false,hint,prose);
   for(const pair of s.matchAll(/[（(]([\u3400-\u9fff]{1,24})[）)]/gu)){
    if(!/[()]/u.test(pair[0])||/^[一二三四五六七八九十百]+$/u.test(pair[1]))continue;
    emit(base+pair.index,base+pair.index+pair[0].length,'punct.brackets','中文括注建议成对使用全角括号。','（'+pair[1]+'）',false,hint,prose);
   }
   for(const gap of s.matchAll(/[ \u3000]+/gu)){
    const i=gap.index,j=i+gap[0].length;
    const before=line[m.index+i-1]||'',after=s[j]||'';
    if(!before||!after)continue; // Never trim indentation or trailing space.
    const between=han.test(before)&&han.test(after);
    const nextToMark=separator.test(before)&&han.test(after)||han.test(before)&&separator.test(after);
    const afterAscii=marks[before]&&han.test(s[i-2]||'')&&han.test(after);
    if(between||nextToMark||afterAscii)
     emit(base+i,base+j,between?'space.han':'space.mark',between?'汉字间有空格，如为刻意留白请保留。':'中文标点旁有额外空格。','',
      !!(nextToMark||afterAscii)&&gap[0]===' ',hint,prose);
   }
  }
 }

 // layout may be projectDocs.style(d), its geo (twips), or measured mm.
 // Never mistake geo.width (the type area) for the page width. Incomplete
 // geometry stays unknown. In particular, paper='A4' invents no margins.
 function geometry(layout){
  if(!layout||typeof layout!=='object'||layout.sections>1)return null;
  const g=layout.geo??layout,unit=g.unit??layout.unit;
  if(unit&&!['twip','twips','mm'].includes(unit))return null;
  const appBox=layout.geo!=null||['t','l','b','r'].every(k=>Number.isFinite(g[k]));
  const twip=unit==='twip'||unit==='twips'||unit==null&&appBox&&g.w>1000&&g.h>1000;
  const mm=typeof northLayout!=='undefined'?northLayout.units.mm:v=>v*25.4/1440;
  function read(key,name){
   const value=g[name+'Mm'];
   if(Number.isFinite(value))return value;
   // The short keys width/height refer to the type area only in w/h boxes.
   const v=g[name]??(key==='width'&&g.w==null||key==='height'&&g.h==null?undefined:g[key]);
   if(Number.isFinite(v))return twip?mm(v):unit==='mm'?v:undefined;
  }
  const pageWidth=read('w','pageWidth'),pageHeight=read('h','pageHeight');
  const left=read('l','left'),right=read('r','right'),top=read('t','top'),bottom=read('b','bottom');
  const inside=(page,a,b)=>a>=0&&b>=0?page-a-b:undefined;
  const innerW=inside(pageWidth,left,right),innerH=inside(pageHeight,top,bottom);
  const width=read('width','contentWidth')??innerW,height=read('height','contentHeight')??innerH;
  const paper=['A4','A3','A5','Letter','Legal'].find(p=>p===layout.paper);
  return {pageWidth,pageHeight,left,top,right,bottom,width,height,paper,twip,
   invalid:[pageWidth,pageHeight,innerW,innerH,width,height].some(v=>v<=0)};
 }
 function checkPage(layout,policy,ref,emit){
  const actual=geometry(layout);
  if(!actual)return;
  const page=(rule,reason,source,scope,level='warning')=>emit(0,0,'layout.'+rule,reason,null,false,source,scope,level);
  if(actual.invalid){
   page('geometry','纸张或版心尺寸非正，请核对尺寸和页边距的单位。',hint,'仅核所给页面几何关系','error');
   return;
  }
  // An enterprise preset alone is not proof of an organisation's requirements.
  const target=ref?{paper:'A4',pageWidth:210,pageHeight:297,top:37,left:28,width:156,height:225}:
   ['company','custom'].includes(policy.standard)?geometry(policy.expected):null;
  if(!target||target.invalid)return;
  if(target.paper==='A4'){
   target.pageWidth??=210;
   target.pageHeight??=297;
  }
  const selected=policy.standard==='company'?'单位设置':'自定义设置';
  const scope=ref?'仅对照已选国标参照版式的页面参数':'仅对照本次明确提供的'+selected+'，不推定适用其他文种';
  const source=clause=>ref?official+' '+clause:selected;
  // Quantisation allowance for serialized page dimensions, not a new standard.
  const converted=actual.twip||target.twip;
  const epsilon=converted?0.03:0.0005;
  // The application's A4 boxes include 11900 as well as 11906 twips.
  const paperSlack=converted?0.08:0;
  const fmt=v=>String(Math.round(v*1000)/1000);
  const mismatch=(field,tolerance=0)=>Number.isFinite(target[field])&&Number.isFinite(actual[field])&&
   Math.abs(target[field]-actual[field])>tolerance+epsilon;
  const dims=g=>fmt(g.pageWidth)+' × '+fmt(g.pageHeight)+' 毫米';
  if(mismatch('pageWidth',paperSlack)||mismatch('pageHeight',paperSlack)){
   const both=[actual,target].every(o=>Number.isFinite(o.pageWidth)&&Number.isFinite(o.pageHeight));
   const axis=mismatch('pageWidth',paperSlack)?'pageWidth':'pageHeight';
   const value=g=>both?dims(g):(axis==='pageWidth'?'宽':'高')+fmt(g[axis])+' 毫米';
   page('paper','纸张'+value(actual)+'，参照值为'+(ref?' A4 ':'')+value(target)+'，请核对纸型及方向。',source('5.1'),scope);
  }else if(target.paper&&actual.paper&&target.paper!==actual.paper)
   page('paper','纸型标记为 '+actual.paper+'，参照值为 '+target.paper+'。',source('5.1'),scope);
  for(const [key,label] of [['left','左边距'],['top','上边距'],['right','右边距'],['bottom','下边距'],['width','版心宽'],['height','版心高']]){
   const tolerance=ref&&(key==='left'||key==='top')?1:0;
   if(mismatch(key,tolerance))
    page(key,label+'为 '+fmt(actual[key])+' 毫米，参照值为 '+fmt(target[key])+(tolerance?' ± 1':'')+' 毫米。',source('5.2.1'),scope);
  }
  // Only explicit grid capacity is comparable, never actual lines on a
  // particular page or a paragraph's line spacing.
  if(ref)for(const [key,label,typical] of [['linesPerPage','每面行数',22],['charsPerLine','每行字数',28]]){
   const n=layout[key];
   if(Number.isInteger(n)&&n>0&&n!==typical)
    page(key,label+'设为 '+n+'，一般参照 '+typical+'，特殊情况可调整。',source('5.2.3'),'仅核显式设置的容量，不推算实际分页','tip');
  }
 }

 // policy is the template standard or {standard, expected?, protectedRanges?}.
 // Manual geometry diagnostics have no text span. A null suggestion is not a
 // deletion. Only safe=true AND an unchanged original allow batch replacement.
 function scan(text,options={}){
  if(typeof text!=='string')return [];
  const {kind,layout,policy:raw}=options??{};
  const policy=typeof raw==='string'?{standard:raw}:raw??{};
  const found=[];
  function emit(start,end,rule,reason,suggestion,safe,source,scope,level='tip'){
   found.push({start,end,original:text.slice(start,end),suggestion,level,rule,reason,source,scope,safe});
  }
  if(policy.region&&policy.region!=='CN'||/^(?:tw-|hk-|en-|academic$|论文$)/iu.test(kind||''))return found;
  const ref=policy.standard==='official'||policy.standard==='reference';
  checkPage(layout,policy,ref,emit);
  if(!text.trim()||policy.readOnly||policy.signed||policy.guarded||policy.locked||
     /合同|协议|契约|法律|章程/u.test(kind||''))return found;
  const ranges=policy.protectedRanges??[];
  if(!Array.isArray(ranges)||ranges.some(r=>!Number.isInteger(r?.start)||!Number.isInteger(r?.end)||
     r.start<0||r.end>text.length||r.start>=r.end))return found;
  const protectedSpans=ranges.slice().sort((a,b)=>a.start-b.start);
  const doc=paragraphs(text);
  if(!doc){
   emit(0,0,'text.unreadable','未能按当前编辑器规则读取正文，请检查字符或分段核对。',null,false,hint,'未完成正文检查','warning');
   return found;
  }
  if(doc.guarded||doc.prediction?.kind==='academic'||doc.blocks.some(b=>finalMark.test(b.text.trim())))return found;

  let next=0,pos=0,citation=false;
  const stack=[],history=[];
  for(let i=0;i<doc.blocks.length;i++){
   const b=doc.blocks[i],line=b.text,start=pos,s=line.trim(),row=doc.prediction?.rows[i];
   pos+=line.length+b.eol.length;
   while(next<protectedSpans.length&&protectedSpans[next].end<=start)next++;
   const reserved=next<protectedSpans.length&&protectedSpans[next].start<start+line.length;
   if(!s)citation=false;
   else if(/^(?:引用|原文|引文|摘录)(?:如下)?\s*[:：]/u.test(s))citation=true;
   const plain=plainClauses(line,stack);
   if(citation||reserved||b.locked||seal.test(line)||link.test(line)||legal.test(line)||
      finance.test(line)||meta.test(s)||roleSkip.has(row?.role)){
    history.length=0;
    continue;
   }
   if(!s)continue;
   const h=plain===line&&heading(s,row);
   if(h){
    checkHeading(h,start+line.indexOf(s),history,ref,emit);
    continue;
   }
   if(row?.role==='heading')continue; // e.g. chapter or decimal outline
   checkProse(plain,start,emit);
  }
  return found.sort((a,b)=>a.start-b.start||a.end-b.end);
 }
 globalThis.letterChecks=Object.freeze({scan});
})();
