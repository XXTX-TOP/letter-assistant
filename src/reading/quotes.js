// Offsets address one immutable UTF-16 snapshot. Offer both endpoints together;
// never replace the intervening Word runs or apply just one side of a pair.
;(()=>{
 'use strict';
 const plain=/^[\p{Unified_Ideograph}〇，。；：！？、…—"' \u3000\u00a0\u202f]+$/u;
 const han=/\p{Unified_Ideograph}/u;
 const list=/^(?:附[件表图录]|[一二三四五六七八九十百]+[、.．）)]|[（(][一二三四五六七八九十百\d０-９]+[）)]|[\d０-９]+[.．、)）]|[①-⑳•●▪◆★]|[-+*]\s)/u;
 const field=/^(?:抄送|主送|主题|备注|落款|收文|发文|文号|文件编号|编号|联系人|联系地址|日期|时间|金额|合计|账号|账户|第[一二三四五六七八九十百〇零]+[章节条款项]|[图表][一二三四五六七八九十百])/u;
 const reserved=/签字|签名|盖章|签章|签署|签发|签收|公章|印章|印鉴|署名|引用|引文|原文|摘录|摘自|转引|引自|原话|原句|文件名|目录名|文件夹|扩展名|["']\s*(?:文件|文档|目录)|路径|代码|命令行|标签名|变量名|英寸|英尺|尺寸|编号|账号|金额|单价|时间|日期/u;
 const numeric=/^[零〇一二三四五六七八九十百千万亿两点半年月日时分秒刻元角整]+$|^(?:上午|下午|凌晨|傍晚|中午|早上|晚上|正午|午夜)$|[零〇一二三四五六七八九十百千万亿两半][点时分秒刻年月日元角寸尺米度]/u;
 const closed=/正式定稿|已(?:签发|签署|签字|签名|签章|盖章|归档|定稿)|签发定稿|签发稿|归档定稿|盖章件|签章件/u;

 // The shared projector also catches signatures or status tags *after* the prose.
 // Without it, decline any snapshot with possible document-wide protection.
 function lines(text){
  if(globalThis.letterFormatSource?.fromText)return globalThis.letterFormatSource.fromText(text).blocks;
  if(/签发|签名|签章|签字|签署|盖章|归档|定稿/u.test(text.replace(/[\s\u200b\ufeff]/gu,'')))return [];
  const parts=text.split(/(\r\n|[\r\n\u2028\u2029])/u),blocks=[];
  for(let i=0;i<parts.length;i+=2){
   if(/^附[件表图录]/u.test(parts[i].replace(/[\s\u200b\ufeff]/gu,'')))break;
   blocks.push({text:parts[i],eol:parts[i+1]||''});
  }
  return blocks;
 }

 function pairs(raw,base){
  const mark=raw.includes('"')?'"':"'";
  const parts=raw.split(mark);
  if(parts.length<3||parts.length%2===0||!plain.test(raw)||raw.includes(mark==='"'?"'":'"'))return [];
  // A line consisting solely of quoted material may itself be an excerpt.
  if(!parts.some((s,i)=>i%2===0&&han.test(s)))return [];
  const [open,close]=mark==='"'?'“”':'‘’',rows=[];
  let pos=base;
  for(let i=1;i<parts.length;i+=2){
   const left=parts[i-1],inside=parts[i];
   if(!han.test(inside)||inside.trim()!==inside||numeric.test(inside)||
      /[零〇一二三四五六七八九十百千万亿两半]\s*$/u.test(left)||
      i>1&&!/[，、；。！？]/u.test(left)&&!/^(?:和|与|及|或|以及)$/u.test(left.trim()))return [];
   pos+=left.length;
   const end=pos+1+inside.length,group='quotes:'+pos;
   for(const [start,after] of [[pos,open],[end,close]]){
    rows.push({start,end:start+1,before:mark,after,group,reason:'中文段内直引号，建议成对替换'});
   }
   pos=end+1;
  }
  return rows;
 }

 function scan(text){
  if(typeof text!=='string')throw new TypeError('需要纯文本');
  if(!/["']/u.test(text))return [];
  const rows=[];
  let offset=0,fence=null,citation=false,continuation=false,outer=0,straight='';
  for(const b of lines(text)){
   const raw=b.text,s=raw.trim(),base=offset;
   offset+=raw.length+b.eol.length;
   if(closed.test(s.replace(/[\s\u200b\ufeff]/gu,'')))return [];
   if(fence){
    if(fence(s))fence=null;
    continue;
   }
   const marker=/^(\x60{3,}|~{3,})/u.exec(s)?.[1];
   if(marker){fence=line=>line.startsWith(marker)&&/^(\x60+|~+)$/u.test(line);continue}
   if(s.startsWith('/*')&&!s.includes('*/')){fence=line=>line.includes('*/');continue}
   if(s.startsWith('\x3c!--')&&!s.includes('-->')){fence=line=>line.includes('-->');continue}
   const tag=/^<(pre|code|script|blockquote|style|textarea)\b/iu.exec(s)?.[1];
   if(tag){
    const closing='</'+tag.toLowerCase()+'>';
    if(!s.toLowerCase().includes(closing))fence=line=>line.toLowerCase().includes(closing);
    continue;
   }
   if(!s){citation=false;continue}
   if(/^(?:[>＞]|(?:引用|原文|引文|摘录|原话|引自|转引|摘自|代码|源代码)(?:如下)?(?:[：:]|$))/u.test(s)||
      /(?:原文|引用|引文|摘录|原话|代码)(?:内容)?如下[：:]$/u.test(s))citation=true;
   continuation=list.test(s)||/[\t|｜]/u.test(raw)||continuation&&/^\s/u.test(raw);
   // Track surrounding quotation across paragraph boundaries, never pair across them.
   const nested=outer||straight,chinese=han.test(raw);
   for(const m of raw.matchAll(/[“‘「『《”’」』》"']/gu)){
    if('“‘「『《'.includes(m[0]))outer++;
    else if('”’」』》'.includes(m[0]))outer=Math.max(0,outer-1);
    else if(straight===m[0])straight='';
    else if(!straight&&chinese&&!/[a-zA-Z0-9０-９]/u.test(raw[m.index-1]||''))straight=m[0];
   }
   if(!chinese||nested||outer||straight||!/["']/u.test(raw)||b.locked||citation||continuation||field.test(s)||reserved.test(s)||
      /^(?: {4}|\t)/u.test(raw)||/[ \u00a0\u202f]{2}|\u3000/u.test(s))continue;
   for(const row of pairs(raw,base))rows.push(row);
  }
  return rows;
 }
 globalThis.letterQuoteReview=Object.freeze({scan});
})();
