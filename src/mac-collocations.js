// Rank only literal completions from the offline vocabulary. The index is
// shared; the previous clauses, scores and active choice are never stored.
const letterCollocations=(()=>{
 'use strict';
 const pivot=/(?:另有一事|另请|另行|另就|除此以外|至于|转为|改为|换成|另外|转入|与此无关|其他事项|下一项|下一议题|另一件事|(?:换个|换一个|新的?|下一[个项]|另一个)(?:话题|议题|主题))/u;
 const skip=/[\dA-Za-z@#：:￥]|(?:签[批字名]|密码|账号|住址|电子邮箱|证件|身份证|手机|电话|联系人|姓名|收件人|验证码|银行|金额|密钥|口令|合同编号|卡号|楼栋号|审批通过|无须|不予|不要|暂不|未获|未经|不得|切勿|停止|未确认|作废|撤回)/u;
 const weak=/^(?:相关|有关|工作|情况|信息|单位|时间|通知|安排|进行|做好|问题|部门|目前|需要|请各|事宜|内容|人员|对方|项目|公司|建议|计划|现场|完成|提供|及时|请您|申请|处理|办理|了解|落实|检查|要求|组织|提醒|责任|具体|协助|提前|确认|填写|说明|事由|记录|资料|状态|准备|结果|意见)$/u;
 let index;
 function prepare(){
  const byVerb=new Map(),byCue=new Map(),complete=new Set(),starts=new Map();
  let longestVerb=2,longestWord=2,longestCue=2;
  const put=(table,key,value)=>{
   if(!table.has(key))table.set(key,[]);
   table.get(key).push(value);
  };
  function add(word){
   if(complete.has(word)||word.length<2)return;
   complete.add(word);
   longestWord=Math.max(longestWord,word.length);
   for(let i=2;i<word.length;i++)put(starts,word.slice(0,i),word);
  }
  function link(cues,words){
   const row={words};
   for(const cue of cues){
    if(cue.length<2||weak.test(cue))continue;
    longestCue=Math.max(longestCue,cue.length);
    put(byCue,cue,row);
    add(cue);
   }
   for(const word of words)add(word);
  }
  function action(verbs,words,needs){
   const row={words,needs};
   for(const verb of verbs){
    put(byVerb,verb,row);
    longestVerb=Math.max(longestVerb,verb.length);
    add(verb);
   }
   for(const word of words)add(word);
  }
  for(const [,keys,terms] of office?.activityWords||[])link(keys,terms);
  for(const [verbs,terms,cues] of office?.verbObjects||[])action(verbs,terms,cues[0]==='*'?null:cues);
  for(const [verb,objects] of office?.actions||[])action([verb],objects,null);
  for(const [stem,parts] of office?.compounds||[]){
   add(stem);
   for(const part of parts)add(stem+part);
  }
  for(const [keys,,terms] of office?.writingSlots||[]){
   if(keys[0]==='^'||keys[0]==='+')continue;
   // These rows require specific verbs. A word may still be completed
   // by its own prefix, but its topic alone must not supply a new verb.
   for(const term of terms)add(term);
  }
  return {byVerb,byCue,complete,starts,longestVerb,longestWord,longestCue};
 }
 function lookup(dict,before,history,heading){
  const context=[],matches=new Map();
  let remaining=5;
  // Two clipped clauses are enough to keep the current subject in view.
  // A change of subject invalidates earlier clauses, including the title.
  for(const part of [before,...history.slice(-2).reverse(),heading]){
   const text=part.split(pivot).at(-1).slice(-72);
   if(skip.test(text))break;
   if(text)context.push(text);
   let found=0;
   for(let end=text.length;end>1&&found<2;){
    let n=Math.min(dict.longestCue,end);
    for(;n>=2;n--){
     const rows=dict.byCue.get(text.slice(end-n,end));
     if(!rows)continue;
     for(const row of rows)if(!matches.has(row))matches.set(row,remaining*8+Math.min(n,6));
     end-=n;found++;remaining--;break;
    }
    if(n<2)end--;
   }
   if(pivot.test(part)||remaining<=1||found)break;
   remaining--;
  }
  return {context,matches};
 }
 const modifier=/(?:相关的?|有关的?|此次|本次|现场|全部|各类|具体|主要|最新|原始|完整的?|详细的?|准确的?|必要的?|相应的?|对应的?|新的|统一的|所需的?|电子版的?|纸质版的?|一份|一张|一批|一套|本月的?|当日的?)$/u;
 function suggest({clause,history,heading,room,title=false}){
  if(!clause||room<=0||skip.test(clause)||!/[\u3400-\u9fff]$/u.test(clause))return [];
  const dict=index??=prepare();
  const text=clause.split(pivot).at(-1).slice(-64);
  if(!text)return [];
  const limit=Math.min(text.length,dict.longestWord-1,10);
  let depth=0;
  for(let n=Math.min(dict.longestWord,text.length);n>=2;n--){
   if(dict.complete.has(text.slice(-n))){depth=n;break}
  }
  const canUsePrior=!pivot.test(clause);
  let pendingWord;
  for(let n=limit;n>=0;n--){
   if(n&&n<depth)continue;
   const pos=text.length-n,prefix=text.slice(pos),lead=text.slice(0,pos);
   const bare=lead.replace(modifier,'');
   let exactVerb='',rows;
   for(let width=Math.min(dict.longestVerb,bare.length);width>=2;width--){
    const key=bare.slice(-width);
    rows=dict.byVerb.get(key);
    if(rows){exactVerb=key;break}
   }
   if(!n&&(!rows||title||weak.test(text)))continue;
   if(!n&&/(?:已经|已|正在|从未|尚未|未|待|需不需要|是否|不用|不|未曾|如有|如果|如需|没有|无法|不能|并非)$/u.test(bare.slice(0,-exactVerb.length)))continue;
   const stems=n>1?dict.starts.get(prefix):null;
   if(n>1&&!stems)continue;
   const {context,matches}=lookup(dict,lead,canUsePrior?history:[],canUsePrior?heading:'');
   const best=new Map(),related=new Map();
   function consider(term,score){
    if(term.length<=n||!term.startsWith(prefix)||term.length-n>room||lead.endsWith(term)||term.startsWith(exactVerb)&&exactVerb)return;
    const tail=term.slice(n);
    if(tail.length>1&&text.endsWith(tail)||term.includes('。')||skip.test(term)||tail.length>12)return;
    const echo=context.findIndex(s=>s.includes(term));
    if(echo>=0)score+=Math.max(0,24-echo*6);
    if(!best.has(tail)||best.get(tail)<score)best.set(tail,score);
   }
   for(const [row,weight] of matches){
    for(const term of row.words){
     if(!term.startsWith(prefix)||term.length<=n)continue;
     related.set(term,Math.max(related.get(term)||0,weight));
    }
   }
   for(const row of rows||[]){
    const topic=row.needs?.some(cue=>context.some(part=>part.includes(cue)));
    if(row.needs&&!topic)continue;
    for(const term of row.words){
     if(n===0&&!topic&&!related.has(term))continue;
     consider(term,60+(topic?36:0)+(related.get(term)||0));
    }
   }
   // A complete word can be the start of a longer compound in the active
   // topic. Only extend from that topic, never by splitting the last Han.
   const compound=!title&&n===depth&&n>=2&&!weak.test(prefix);
   if((n>depth||compound)&&(!exactVerb||!best.size))for(const [term,weight] of related){
    if(n===1&&weight<18&&!context.some(s=>s.includes(term)))continue;
    consider(term,weight+(exactVerb?0:12));
   }
   // A longer word from the shared noun list is only a fallback.
   // An exact verb split with a current topic (申请 + 换…) wins.
   const grounded=best.size>0;
   if(n>1&&stems){
    for(const term of stems){
     // A verb alone is a poor reason to choose between unrelated objects.
     // A longer typed noun or a recent occurrence is useful evidence.
     if(n<3&&!context.some(s=>s.includes(term))&&(!exactVerb||depth>=n||stems.length>4))continue;
     if(depth===n&&(weak.test(prefix)||!related.has(term)&&!context.some(s=>s.includes(term))))continue;
     consider(term,20+n);
    }
   }
   if(!best.size)continue;
   const results=[...best].sort((a,b)=>b[1]-a[1]);
   const top=results[0][1];
   const list=results.filter(([,score])=>score>=top-24).slice(0,5).map(([tail])=>tail);
   if(grounded)return list;
   pendingWord??=list;
  }
  return pendingWord||[];
 }
 return Object.freeze({suggest});
})();
