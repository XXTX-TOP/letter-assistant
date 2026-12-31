// Suggestions address a single immutable UTF-16 snapshot. Never normalise the
// input before collecting offsets. A diagnostic with safe=false is not an edit.
;(()=>{
 'use strict';
 const labels={
  indent:'段首',blank:'空段',width:'字符宽度',invisible:'不可见字符',direction:'文字方向'
 };
 const punctuation=new Map([
  [',','，'],[';','；'],[':','：'],['!','！'],['?','？'],
  ['﹐','，'],['﹑','、'],['﹒','。'],['﹔','；'],['﹕','：'],['﹗','！'],['﹖','？'],['｡','。'],['､','、']
 ]);
 const seal=/(?:签字|签名|盖章|签章|签署|签发|签收|公章|印章|印鉴)(?:人|处|栏|单位|盖章)?(?:[：:）)\s_]|$)/u;
 const structure=/^(?:抄送|主送|主题|备注|落款|收文|发文|文号|文件编号|编号|联系人|联系地址|日期|时间|金额|合计|账号|账户|第[一二三四五六七八九十百〇零]+[章节条款项]|[图表][一二三四五六七八九十百])/u;
 // Opt in only simple Chinese prose. This excludes tabs, digit strings,
 // Latin tokens, URLs, list glyphs, combining marks, emoji and mixed scripts.
 const prose=/^[\p{Unified_Ideograph}〇。，、：；！？“”‘’（）《》…—,;:!?﹐﹑﹒﹔﹕﹗﹖｡､ \u3000\u00a0\u202f\u200b\ufeff]+$/u;
 const list=/^(?:附件|附录|附表|附图|[一二三四五六七八九十百]+[、.．）)]|[（(][一二三四五六七八九十百\d０-９]+[）)]|[\d０-９]+[.．、)）]|[①-⑳•●▪◆★]|[-+*]\s)/u;
 const han=/^\p{Unified_Ideograph}$/u;
 const ending=/[。！？；!?;﹗﹖﹔｡][”’》）]?$/u;
 const direction=/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
 const numeral=/[〇零一二三四五六七八九十百千万亿两壹贰叁肆伍陆柒捌玖拾佰仟萬億]/u;
 // Follow the quote pairs used by checks.js. Keep the original offsets so
 // text after a closing quote on the same line is still eligible.
 const closing={'“':'”','‘':'’','「':'」','『':'』','《':'》','〈':'〉','【':'】','"':'"',"'":"'",'\x60':'\x60'};
 function quoteMask(body,stack){
  let mask,begin=0;
  for(const m of body.matchAll(/[“”‘’「」『』《》〈〉【】"'\x60]/gu)){
   const c=m[0],i=m.index;
   if((c==="'"||c==='’')&&/[a-z]/i.test(body[i-1]||'')&&/[a-z]/i.test(body[i+1]||''))continue;
   if(stack.at(-1)===c){
    stack.pop();
    if(!stack.length)(mask??=new Uint8Array(body.length)).fill(1,begin,i+1);
   }else if(closing[c]){
    if(!stack.length){
     if((c==='"'||c==="'")&&/[0-9０-９]/u.test(body[i-1]||''))continue;
     begin=i;
    }
    stack.push(closing[c]);
   }
  }
  if(stack.length)(mask??=new Uint8Array(body.length)).fill(1,begin);
  return mask;
 }
 function lines(text){
  // Same breaks and seal guard as smart-format/source.js. The reading
  // panel may also run on its own, before any Word tools are loaded.
  if(globalThis.letterFormatSource?.fromText)return globalThis.letterFormatSource.fromText(text).blocks;
  const blocks=[];
  let pos=0;
  for(const m of text.matchAll(/\r\n|[\r\n\u2028\u2029]/g)){
   blocks.push({text:text.slice(pos,m.index),eol:m[0]});
   pos=m.index+m[0].length;
  }
  blocks.push({text:text.slice(pos),eol:''});
  return blocks;
 }
 function scan(text,{kind}={}){
  if(typeof text!=='string')throw new TypeError('需要纯文本');
  const result=[];
  function add(start,end,suggestion,rule,reason,safe){
   const original=text.slice(start,end);
   result.push({start,end,original,suggestion:safe?suggestion:original,
    level:rule==='direction'||rule==='invisible'?'warning':'tip',
    rule,reason,source:'本地原文净化',scope:labels[rule],safe});
  }
  const stack=[];
  let offset=0,fence='',gap=null,previous=null,continuation=false,citation=false;
  const fixed=/^(?:code|table|poem|诗歌|代码|表格)$/u.test(kind);
  for(const block of lines(text)){
   const raw=block.text,eol=block.eol,base=offset;
   offset+=raw.length+eol.length;
   const start=raw.match(/^[ \u3000\u00a0\u202f]*/u)[0].length;
   const body=raw.slice(start);
   const marker=/^\s*(\x60{3,}|~{3,})/u.exec(raw)?.[1];
   if(marker||fence){
    if(!fence)fence=marker;
    else if(marker?.startsWith(fence)&&raw.trim()===marker)fence='';
    previous=null;gap=null;continuation=false;
    continue;
   }
   if(!body){
    citation=false;
    // Keep the first blank line including its exact EOL. Resolve a run
    // only when we know what follows it, never at a document boundary.
    if(!gap)gap={start:offset,eol,plain:true};
    if(eol!==gap.eol||raw.includes('　'))gap.plain=false;
    continue;
   }
   const shape=body.replace(/[\u200b\ufeff]/gu,'').trim();
   const carried=stack.length>0,quoted=quoteMask(body,stack);
   if(/^(?:引用|原文|引文|摘录)(?:如下)?\s*[:：]/u.test(shape))citation=true;
   // An indented continuation can belong to a list, attachment or pasted table.
   const nested=continuation&&start>0;
   continuation=nested||list.test(shape)||/[\t|｜]/u.test(raw);
   const protectedLine=fixed||citation||continuation||block.locked||seal.test(raw)||structure.test(shape);
   const plain=!protectedLine&&prose.test(body)&&/^\p{Unified_Ideograph}/u.test(shape)&&
    !/\u3000|[ \u00a0\u202f]{2}/u.test(shape)&&!/[：:]$/u.test(shape);
   // Evaluate line-wide predicates once even if a line has many mixed-width tokens.
   const widthHint=!protectedLine&&/[Ａ-Ｚａ-ｚ０-９]/u.test(body)&&
    /^[\p{Unified_Ideograph}Ａ-Ｚａ-ｚ０-９，。]+$/u.test(body)&&/\p{Unified_Ideograph}/u.test(body);
   const sentence=plain&&ending.test(shape);
   if(gap&&base>gap.start&&previous&&plain){
    const extra=previous.sentence&&sentence&&gap.plain&&gap.eol===previous.eol&&/^(?:\r\n|\n|\r)$/u.test(gap.eol);
    add(gap.start,base,'','blank',extra?'连续空段，保留首个空段及原换行符':'连续留白可能是分隔或预留区域，请核对',extra);
   }
   gap=null;previous=plain&&!stack.length?{sentence,eol}:null;
   if(plain&&start&&!carried){
    const pad=raw.slice(0,start);
    // Never absorb an adjacent author-supplied indent into a deletion.
    if(/[\u00a0\u202f]/u.test(pad)){
     for(const space of pad.matchAll(/[\u00a0\u202f]+/gu))
      add(base+space.index,base+space.index+space[0].length,'','indent','段首含网页不换行空格，保留已有缩进',true);
    }else if(start>2)
     add(base,base+start,pad,'indent','段首留白较多，可能用于对齐，请核对',false);
   }
   for(const m of body.matchAll(/[\u200b\ufeff]+|[\u200c\u200d]|[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u00ad\u2060]+|[Ａ-Ｚａ-ｚ０-９]+|[,;:!?﹐﹑﹒﹔﹕﹗﹖｡､]/gu)){
    const token=m[0],pos=m.index,a=base+start+pos,b=a+token.length;
    if(direction.test(token)){
     add(a,b,token,'direction','含文字方向标记，可能影响显示顺序，请核对',false);
     continue;
    }
    if(/^[Ａ-Ｚａ-ｚ０-９]/u.test(token)){
     if(widthHint)
      add(a,b,token,'width','全角字母或数字可能属于原始标识，保留原样',false);
     continue;
    }
    const left=body[pos-1],right=body[pos+token.length];
    if(/[\u200c\u200d]/u.test(token)&&!(han.test(left)&&han.test(right)))continue;
    const editable=plain&&!quoted?.[pos];
    const between=editable&&han.test(left)&&han.test(right);
    if(punctuation.has(token)){
     if(/[:﹕﹒]/u.test(token)&&numeral.test(left)&&numeral.test(right))continue;
     if(/[年月日时分秒]/u.test(left)&&numeral.test(body[pos-2]))continue;
     if(between||editable&&han.test(left)&&!right&&/^[!?﹗﹖｡﹒]$/u.test(token))
      add(a,b,punctuation.get(token),'width','中文语境中的半角或兼容标点',true);
     continue;
    }
    const removable=/^[\u200b\ufeff]+$/u.test(token)&&editable&&
     (between||!pos&&han.test(right)||!right&&(han.test(left)||ending.test(left)));
    add(a,b,'','invisible',removable?'中文段落含零宽空格或字节序标记':'控制字符可能影响分词或换行，请核对',removable);
   }
  }
  return result;
 }
 const api=Object.freeze({scan});
 globalThis.letterClean=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
