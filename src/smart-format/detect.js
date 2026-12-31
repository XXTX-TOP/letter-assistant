// Read-only structural hints. No source text, offsets or replacement strings in the result.
;(()=>{
'use strict';
const metadataLabel=/^(?:文件编号|发文字号|编号|文号|发文时间|发文日期|主题)\s*[：:]/u;
const institution=/(?:公司|委员会|办公室|管理处|项目部|服务中心|工作组|管理局|管理部|指挥部|研究院|学校|工程部|后勤部)$/u;
const titles=[
 ['letter',/(?:工作联系函|联系函|协调函|复函|回函|告知函|邀请函|的函|^函)$/u],
 ['notice',/(?:通知书|通知|公告|通告|公示|温馨提示)$/u],
 ['request',/请示$/u],
 ['report',/(?:报告|汇报)$/u]
];
const closings=[
 ['request',/^(?:以上)?(?:请示[，,])?(?:妥否[，,]|如无不妥[，,])?(?:敬请|请予|请)(?:批复|批示|审批)[。！]?$/u],
 ['report',/^特此报告[。！]?$/u],
 ['notice',/^特此(?:通知|公告|通告)[。！]?$/u],
 ['letter',/^(?:专此函达|特此函告|请予函复)[。！]?$/u]
];
const academicLabels=[
 ['abstract',/^(?:摘\s*要|abstract)(?:\s*[:：]|\s+|$)/iu],
 ['keywords',/^(?:关\s*键\s*[词字]|key\s*words?)(?:\s*[:：]|\s+|$)/iu],
 ['references',/^(?:参\s*考\s*文\s*献|references)\s*[:：]?$/iu]
];
const match=(rules,s)=>rules.find(([,pattern])=>pattern.test(s))?.[0];
const proseStart=/^(?:请(?!示)|收到|现将|现?已(?:收到|提交|报送|转发)|特此|详见|参见|附件)/u;
function titlePrefix(line){
 // Reuse the document names but require the entire label, not a suffix
 // such as “的函” or the end of a sentence quoting another document.
 const m=/^([^：:]+)[：:](.+)$/u.exec(line);
 if(!m||m[1]==='的函')return;
 const kind=titles.find(([,pattern])=>pattern.exec(m[1])?.[0]===m[1])?.[0];
 if(kind)return {kind,subject:m[2]};
}
const row=(id,role,reason,uncertain=false)=>({id,role,reason,uncertain});
const digits=s=>s.replace(/[０-９]/gu,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0));
function documentInfo(s){
 if(metadataLabel.test(s))return true;
 // Only a standalone reference may precede the title. A citation in prose may not.
 if(s.length>80||!s.endsWith('号'))return false;
 const ref=digits(s).replace(/\s/g,'');
 return !/^(?:请|按|见|详见|参见|根据|依据|参照|查阅)/u.test(ref)&&
  /^[\u3400-\u9fffA-Za-z0-9]{0,24}(?:〔\d{4}〕|【\d{4}】|\[\d{4}\]|［\d{4}］)第?\d{1,8}号$/u.test(ref);
}
function academicLabel(s){
 const m=/^(?:【([^】]{1,20})】|\[([^\]]{1,20})\]|［([^］]{1,20})］)/u.exec(s);
 if(!m)return match(academicLabels,s);
 const key=(m[1]||m[2]||m[3]).replace(/\s/g,'');
 if(key==='摘要')return 'abstract';
 if(/^关键[词字]$/u.test(key))return 'keywords';
 if(key==='参考文献'&&/^\s*[:：]?$/u.test(s.slice(m[0].length)))return 'references';
}
// Same whole-line delimiters and calendar round trip as wordSource.dateLine / letterTools.dateOK.
// Keep these rules independent of the Word XML parser and of a local time zone.
function calendar(s){
 if(s.length>40)return;
 const stamp=digits(s).replace(/^(?:落款日期|成文日期)\s*[:：]\s*/u,'');
 if(!/^\d{4}\s*(?:年\s*\d{1,2}\s*月\s*\d{1,2}\s*日|([./-])\s*\d{1,2}\s*\1\s*\d{1,2})$/u.test(stamp))return;
 const [y,m,d]=stamp.match(/\d+/g),iso=y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
 return +y>=1900&&Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().slice(0,10)===iso;
}
function caption(s){
 if(s.length>96||/[。！？；\r\n]/u.test(s))return;
 const m=/^(图|表|figure|fig\.|table)\s*(?:[一二三四五六七八九十百]+|[0-9０-９]+(?:[.．－—-][0-9０-９]+)*)([.．:：、]?\s*)(.*)$/iu.exec(s);
 if(!m)return;
 const [,type,separator,rest]=m;
 if((!separator&&rest.startsWith('中'))||/^中(?:的|所|各|数据|[，,]|$)/u.test(rest)||
    /^(?:中?(?:所示|显示|列出|列明|给出|可见|展示了|说明了|反映了|表明)|为|见|[与和及]\s*[图表]|(?:shows?|lists?|illustrates?)\b)/iu.test(rest))return;
 return /^(图|fig)/iu.test(type)?'figureCaption':'tableCaption';
}
// The first four markers follow wordSource.titleLevel. A separate Word prefix
// is evidence only: it is never appended to the supplied paragraph.
function marker(text,academic,numbering=false){
 const s=digits(text.slice(0,80)).replace(/．/gu,'.');
 const section=/^第[一二三四五六七八九十百零〇\d]+([章节篇])\s*/u.exec(s);
 if(section)return [section[1]==='节'?2:1,section[0].length];
 const dotted=/^(\d{1,3}(?:\.\d{1,3})+)\.?(?=\s|$|[\u3400-\u9fff])/u.exec(s);
 if(dotted){
  if(!numbering&&dotted[0].length===text.length)return;
  const rest=s.slice(dotted[0].length).trim();
  if(!numbering&&/^(?:[千万亿]元|元(?!件|素|器件|数据|旦|年)|日[前后起止])/u.test(rest))return;
  if(/^(?:%|％|万元|元|米|吨|千瓦|小时|毫米|平方米|公斤|度|倍|个|户|人|条|项|天|年|月|日)(?:$|[，。；\s])/u.test(rest))return;
  return [dotted[1].split('.').length,dotted[0].length];
 }
 const patterns=[/^[一二三四五六七八九十百]+[、.]/u,/^[（(][一二三四五六七八九十百]+[）)]/u,
  /^\d{1,3}[.、](?!\d)/u,/^[（(]\d{1,3}[）)]/u,/^[①-⑳]/u];
 for(let i=0;i<patterns.length;i++){
  const m=patterns[i].exec(s);
  if(m)return [academic&&i===2?1:i+1,m[0].length];
 }
 if(academic&&/^\d{1,3}\s+\S/u.test(s))return [1,s.search(/\s/u)];
}
function hasDateOrAmount(label){
 const s=digits(label);
 return /\d{1,2}\s*月\s*\d{1,2}\s*日|\d{4}[-./]\d{1,2}[-./]\d{1,2}/u.test(s)||
  /(?:人民币|[￥¥])\s*[\d零壹贰叁肆伍陆柒捌玖拾一二三四五六七八九十]|\d\s*(?:[千万亿]元|元(?!件|素|器件|数据|旦|年))/u.test(s);
}
// Dotted numbers may be quantities. Require a symbol or a unit with a
// grammatical continuation, so a heading such as “1.2 米制螺纹” survives.
const measuredTail=/^(?:[%％‰]|(?:[kM]?Pa|[千兆]帕|[mck]?m|[毫厘分千]?米)\s*(?:[高长宽厚深的下处时]|以[上下内外]))/u;
function heading(b,s,academic){
 const prefix=typeof b.numbering==='string'?b.numbering.trim():'';
 const typed=marker(s,academic),automatic=prefix&&marker(prefix,academic,true);
 // level is the one-based outline depth, not OOXML's zero-based ilvl.
 const inferred=automatic?.[0]||typed?.[0],level=b.level??inferred;
 if(level==null)return;
 const label=typed?s.slice(typed[1]).trim():s;
 // A numbered contractual term is not a reliable outline, even without punctuation.
 if(b.level==null&&label.length<=55&&hasDateOrAmount(label))
  return row(b.id,'body','编号段含具体日期或金额，需复核',true);
 if(!Number.isInteger(level)||level<1||level>5||!label||s.length>55||/[。；！？;!?\r\n]|[：:]$/u.test(s)||
    /^(?:请勿|请各|共计|合计|截至|现有|经核实)|已(?:经|于|完成|修复|确认|提交|处理|整改|通过)|(?:为|约|达到|共|剩余)\s*[0-9０-９]/u.test(label))
  return row(b.id,'body','编号或层级不足以确定标题',true);
 if(b.level==null&&!prefix&&typed?.[0]===2&&measuredTail.test(label)&&
    /^[\d０-９]+[.．][\d０-９]+$/u.test(s.slice(0,typed[1])))
  return row(b.id,'body','段首为带单位的小数或比例');
 const conflict=!!(inferred&&inferred!==level||typed&&automatic&&typed[0]!==automatic[0]);
 return {...row(b.id,'heading',conflict?'层级与编号不一致，需复核':b.level!=null?'原稿标明标题层级':'短段具有层级编号',conflict),level};
}
function address(s){
 if(!s||s.length>90||/[。；！？\r\n]/u.test(s))return false;
 if(/^(?:主送|收文单位|收文部门|致)\s*[:：]\s*\S/u.test(s))return true;
 if(!/[：:]$/u.test(s)||/^(?:附件|主题|说明|要求|联系人|备注|签发|签收|落款日期)|如下[：:]$/u.test(s))return false;
 const name=s.slice(0,-1).trim();
 return /^(?:各位|各有关|各相关|各部门|各单位|尊敬的|致)|^(?:各|全体).*(?:负责人|代表|经理)$|(?:业主|住户|同事|领导|单位|部门|先生|女士|朋友们)$/u.test(name)||institution.test(name);
}
function attachment(s){
 const m=/^附件\s*([一二三四五六七八九十\d０-９]+)?/u.exec(s);
 if(!m)return false;
 const rest=s.slice(m[0].length);
 if(/^\s*(?:[:：、]|$)/u.test(rest))return true;
 // A numbered attachment may use whitespace instead of a colon.
 return !!m[1]&&s.length<=120&&/^\s/u.test(rest)&&!/[。！？；\r\n]/u.test(rest)&&
  !/^(?:(?:已|将|应|须|请)(?:经|当|另|[于由在按随]|单独|一并|[提报移补]交|发[出放送]|查[收阅]|上传|归档)|为|详?见|另行|所示|中的)/u.test(rest.trimStart());
}
function detect(blocks,chosen){
 const entries=[],rows=blocks.map((b,index)=>{
  // The source reader already identified this label. Never look inside
  // locked content here or include it among editable document paragraphs.
  if(b.locked&&b.kind==='paragraph'&&b.attachmentHeading===true)return row(b.id,'attachment','附件标记，原样保留');
  if(b.locked||b.kind!=='paragraph')return row(b.id,'protected','锁定或非文本块，保留原状');
  const s=b.text.trim();
  if(!s)return row(b.id,'blank','空段');
  entries.push({index,s,b,label:academicLabel(s),date:calendar(s),meta:documentInfo(s),annex:attachment(s)});
  return row(b.id,'body','普通段落');
 });
 const alternatives=[];
 // Like wordSource.identify, skip at most two masthead / reference lines.
 const first=entries.findIndex(({s,meta},i)=>{
  if(i>=2)return true;
  if(meta)return false;
  // “文件” can be the object of the subject in a labelled title.
  return !s.endsWith('文件')||s.length<=120&&!!titlePrefix(s.replace(/\s/g,''));
 });
 const top=entries[first],text=top?.s||'';
 const headingStyle=!!(top?.b.numbering||marker(text,false));
 const possibleTitle=!!text&&text.length<=120&&!headingStyle&&!top.label&&!top.meta&&
  !/[。；！？;!?\r\n]/u.test(text)&&!top.annex&&!address(text)&&!caption(text)&&top.date===undefined;
 const labels=new Set(entries.slice(0,12).map(x=>x.label));
 const paper=labels.has('abstract')&&(labels.has('keywords')||entries.some(x=>x.label==='references'));
 const line=possibleTitle?text.replace(/\s/g,''):'';
 const lead=titlePrefix(line);
 const endings=entries.slice(-6).map(e=>match(closings,e.s));
 const next=lead&&entries.slice(first+1,first+4).find(e=>!e.meta);
 const supported=!!lead&&(/^关于.+/u.test(lead.subject)||address(next?.s)||endings.includes(lead.kind));
 // After a type label the subject can name the document being requested.
 // Never fall back to that subject's last word to classify the whole draft.
 let explicit;
 if(lead){
  if(!paper&&(supported||!proseStart.test(lead.subject)))explicit=lead.kind;
 }else if(line&&!proseStart.test(text))explicit=match(titles,line.replace(/[：:]$/u,''));
 const detected=explicit||(paper?'academic':'unknown');
 const manual=['letter','notice','request','report','academic','unknown'].includes(chosen)&&chosen!==detected;
 const kind=manual?chosen:detected;
 const shortName=s=>/^[\u3400-\u9fff]{2,4}$/u.test(s);
 const possibleAuthor=(kind==='academic'||paper)&&!explicit&&(shortName(text)||institution.test(text)||/^(?:作者|单位)[：:]/u.test(text));
 const title=possibleTitle&&(!!explicit||paper&&!possibleAuthor||manual&&kind!=='unknown'&&!possibleAuthor);
 const other=(id,reason)=>{
  if(id&&id!==kind&&!alternatives.some(a=>a.id===id))alternatives.push({id,reason});
 };
 if(manual&&explicit)other(explicit,'文首标明另一文种，请核对');
 if(lead&&!explicit)other(lead.kind,'文首有文种标记，需结合上下文确认');
 if(paper)other('academic','存在摘要与关键词或参考文献');
 for(const id of endings)other(id,'结语提示另一种行文用途，需核对');
 if(!paper&&(labels.has('abstract')||labels.has('keywords')))other('academic','仅有局部论文标记');
 let tail=entries.length-1;
 while(tail>=0&&entries[tail].annex)tail--;
 const dateAt=entries[tail]?.date===true?tail:-1;
 let firstSigner=dateAt>=0?dateAt:tail+1;
 if(kind!=='academic'){
  while(firstSigner>Math.max(0,tail-3)){
   const {s,b,annex,meta}=entries[firstSigner-1];
   if(s.length>60||annex||meta||!institution.test(s)||b.numbering||b.level!=null||marker(s,false)||
      /[，。；：:！？\n]|[送报转交][至给]|交由|(?:已经?|将|应|须|需)(?:报送|移交|转交|送达|提交|抄送)/u.test(s)||
      /^(?:请|与|向|由|各|联系|报送|抄送|提交|送达|配合|协调|通知|委托)|(?:检查|工作|复核|项目)由/u.test(s))break;
   firstSigner--;
  }
 }
 let refs=false,recipient=false;
 entries.forEach(({s,index,b,label,date,meta,annex},i)=>{
  const set=(role,why,uncertain)=>{rows[index]=row(b.id,role,why,uncertain)};
  if(i===first&&lead&&!supported&&!paper)
   return set(title?'title':'body',title?'文种标记后内容需确认':'文种标记后疑似正文，需复核',true);
  if(i===first&&title)return set('title',explicit?'文首文种标题':paper?'摘要前的篇名':'文首独立行，需确认标题',
   alternatives.length>0||!explicit&&!paper);
  if(i===first&&possibleAuthor&&possibleTitle)return set('body','篇首短行或作者信息，需核对',true);
  if(label){
   if(label==='references'&&(!manual||kind==='academic'))refs=true;
   return set(label,'独立的论文结构标记',!paper||manual&&kind!=='academic');
  }
  if(refs)return set('body','参考文献条目，保留原编号');
  if(meta)return set('body','文号、主题或发文信息');
  if(annex)return set('attachment','附件标记');
  if(date!==undefined){
   if(i===dateAt&&i>0&&kind!=='academic'&&(firstSigner<i||/^(?:落款日期|成文日期)/u.test(s)))
    return set('date','末尾署名或标签后的有效日期');
   if(i===dateAt&&i>0&&title&&kind!=='academic')return set('date','位于文末但没有明确署名',true);
   return set('body',date?'独立日期缺少明确落款依据':'日期无效，需核对',true);
  }
  const cap=caption(s);
  if(cap)return set(cap,'图表编号与题注');
  if(!recipient&&i<=first+3&&kind!=='academic'&&address(s)&&
     entries.slice(first,i).every((e,j)=>j===0&&title||e.meta)){
   recipient=true;
   return set('recipient','文首称谓或主送标记');
  }
  if(i>=firstSigner&&i<(dateAt>=0?dateAt:tail+1))
   return set('signer','末尾机构名称',dateAt<0||kind==='unknown');
  const h=heading(b,s,kind==='academic');
  if(h){rows[index]=h;return}
  if(kind!=='academic'&&i===dateAt-1&&shortName(s))
   return set('body','日期前短行，不能确认个人署名',true);
 });
 return {kind,alternatives,rows};
}
// Both detect(blocks) and .detect(blocks) use the same stateless implementation.
const api=Object.freeze(Object.assign(detect,{detect}));
if(typeof module==='object'&&module.exports)module.exports=api;
else globalThis.letterFormatDetect=api;
})();
