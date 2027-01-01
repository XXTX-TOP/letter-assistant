// Rank only literal completions from the offline vocabulary. The index is
// shared; the previous clauses, scores and active choice are never stored.
const letterCollocations=(()=>{
 'use strict';
 const pivot=/(?:另有一事|另请|另行|另就|除此以外|至于|转为|改为|换成|另外|转入|与此无关|其他事项|下一项|下一议题|另一件事|(?:换个|换一个|新的?|下一[个项]|另一个)(?:话题|议题|主题))/u;
 const skip=/[\dA-Za-z@#：:￥]|(?:签[批字名]|密码|账号|住址|电子邮箱|证件|身份证|手机|电话|联系人|姓名|收件人|验证码|银行|金额|密钥|口令|合同编号|卡号|楼栋号|审批通过|无须|不予|不要|暂不|未获|未经|不得|切勿|停止|未确认|作废|撤回)/u;
 const weak=/^(?:相关|有关|工作|情况|信息|单位|时间|通知|安排|进行|做好|问题|部门|目前|需要|请各|事宜|内容|人员|对方|项目|公司|建议|计划|现场|完成|提供|及时|请您|申请|处理|办理|了解|落实|检查|要求|组织|提醒|责任|具体|协助|提前|确认|填写|说明|事由|记录|资料|状态|准备|结果|意见)$/u;
 // Bare verbs have no typed noun to disambiguate them. Intersect the
 // nearest activity with the kinds of objects the verb can actually take.
 // These are grammatical endings, never text inserted into a draft.
 const roles=new Map();
 function accepts(actions,...groups){
  for(const action of actions.split(' '))roles.set(action,groups);
 }
 const documents=/(?:清单|明细|记录|台账|报表|报告|表格|资料|材料|凭证|回执|发票|附件|原件|证书|说明书|照片|图纸|文件|截图|目录|笔记|摘要|提纲|意见|建议|单据|通知|纪要|样稿|样品|链接|方案|回函|登记表|申请表|统计表|盘点表|报销单|出库单|装箱单)$/u;
 const logistics=/(?:时间|时段|地点|日期|场地|范围|方式|渠道|顺序|安排|路线|位置|方向|入口|区域|流程|要求|规则|标准|须知|事宜|变动|进度|时长|频次)$/u;
 const details=/(?:数量|人数|读数|费用|价格|尺寸|规格|型号|参数|信息|数据|内容|情况|状态|口径|依据|差异|原因|条件|结果|项目|分工|批次|余额|库存|时限|周期|期限|单位|名称|时间|地点)$/u;
 const equipment=/(?:设备|工具|物资|用品|器材|物料|耗材|样品|配件|装备|附件|餐具|食材|行李)$/u;
 accepts('准备 备好 备齐 带上 携带 备妥',documents,equipment);
 accepts('收集 征集 汇集 收取',/(?:回执|意见|建议|反馈|评价|需求|问卷|素材|作品|数据|凭证|信息)$/u,documents);
 accepts('梳理 整理 汇总 归纳',documents,/(?:要点|需求|思路|流程|分工|步骤|数据|问题|事项|原因|进度|信息|内容)$/u);
 accepts('留存 保留 保存 归档 备份',/(?:记录|凭证|照片|截图|回执|单据|原件)$/u,documents);
 accepts('上传 寄送 附上 提交 报送 补交 分发',documents);
 accepts('通知 告知 公布 明确 说明 介绍',/(?:时间|时段|地点|安排|顺序)$/u,logistics,details);
 accepts('提供 补充 发送 转发 出示 提供一下',documents,details);
 accepts('核对 复核 核实 确认 查明 查询 了解 核验',details,logistics,documents);
 accepts('查看 检查 查验',/(?:状态|情况|质量|标识|设置|间距|布局|格式|外观|尺寸|位置|包装|记录|数据|明细|标记|数量)$/u,documents);
 accepts('登记 记录 填写 填报 注明 标明',/(?:意见|要点|事项|读数|数据|信息|情况|结果|内容|时间|地点|位置|数量|型号|名称|原因)$/u,details);
 accepts('清点 采购 申领 领用 补充采购',equipment);
 accepts('拟定 制定 编制 编写 起草',/(?:方案|计划|通知|报告|清单|说明|预算|要求|标准|议程|提纲|安排|指南|规则|制度|指引)$/u);
 accepts('统计 核算 测算',/(?:数量|人数|费用|金额|天数|时长|进度|成本|占比|用量|余额|数据|差异|结果)$/u);
 let index;
 // While the Rust module loads, store each eligible term once. Common
 // unambiguous prefixes have no bucket array. All matches remain literal.
 const pairKey=s=>(s.charCodeAt(0)<<16)|s.charCodeAt(1);
 function prefixTerms(starts,prefix){
  const bucket=starts.get(pairKey(prefix));
  if(!bucket)return;
  const longer=w=>w.length>prefix.length&&w.startsWith(prefix);
  if(typeof bucket==='string')return longer(bucket)?[bucket]:undefined;
  if(prefix.length===2)return bucket;
  const matches=bucket.filter(longer);
  return matches.length?matches:undefined;
 }
 function prepare(allowCore=true){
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
   if(word.length>2){
    const key=pairKey(word),prior=starts.get(key);
    if(!prior)starts.set(key,word);
    else if(typeof prior==='string')starts.set(key,[prior,word]);
    else prior.push(word);
   }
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
  const result={byVerb,byCue,complete,starts,longestVerb,longestWord,longestCue};
  if(allowCore&&typeof letterDocumentCore!=='undefined'){
   letterDocumentCore.collocations(complete,longestWord).then(scan=>{
    if(scan){result.scan=scan;starts.clear();complete.clear()}
   });
   letterDocumentCore.cues(byCue.keys(),longestCue,true).then(cue=>{result.cue=cue});
  }
  return result;
 }
 function lookup(dict,before,history,heading){
  const context=[],matches=new Map();
  let remaining=5;
  // Two clipped clauses are enough to keep the current subject in view.
  // A change of subject invalidates earlier clauses, including the title.
  for(const part of [before,...history.slice(-2).reverse(),heading]){
   const text=part.split(pivot).at(-1).slice(-72);
   if(skip.test(text)||/取消|暂停|暂缓|撤销|中止|终止|失效|废止/u.test(text))break;
   if(text)context.push(text);
   let found=0;
   for(let end=text.length;end>1&&found<2;){
    let span;
    if(dict.cue){
     try{
      span=dict.cue(text.slice(0,end));
      if(!span)break;
      end=span.end;
     }catch(_){dict.cue=null}
    }
    let n=span?.n??Math.min(dict.longestCue,end);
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
 function collect({clause,history,heading,room,title=false},match){
  if(!clause||room<=0||skip.test(clause)||!/[\u3400-\u9fff]$/u.test(clause))return [];
  const dict=index??=prepare();
  const text=clause.split(pivot).at(-1).slice(-64);
  if(!text)return [];
  const limit=Math.min(text.length,dict.longestWord-1,10);
  let scan;
  if(dict.scan){
   try{scan=dict.scan(text)}catch(_){
    index=prepare(false);
    return collect({clause,history,heading,room,title},match);
   }
  }
  let depth=scan?.depth??0;
  if(!scan)for(let n=Math.min(dict.longestWord,text.length);n>=2;n--){
   if(dict.complete.has(text.slice(-n))){depth=n;break}
  }
  const canUsePrior=!pivot.test(clause);
  let pendingWord;
  for(let n=limit;n>=0;n--){
   if(n&&n<depth)continue;
   const pos=text.length-n,prefix=text.slice(pos),lead=text.slice(0,pos);
   const bare=lead.replace(modifier,'');
   let exactVerb='',rows,objects;
   for(let width=Math.min(dict.longestVerb,bare.length);width>=2;width--){
    const key=bare.slice(-width);
    rows=dict.byVerb.get(key);
    if(!n&&!title)objects=roles.get(key);
    if(rows||objects){exactVerb=key;break}
   }
   // Longer indexed forms (e.g. 提前告知) keep their exact matches.
   if(!n&&!title&&!objects&&/^(?:提前|逐项|再次|重新|妥善|分类|及时|统一)..$/u.test(exactVerb))objects=roles.get(exactVerb.slice(-2));
   if(!n&&(title||!objects&&(!rows||weak.test(text))))continue;
   if(!n&&/(?:已经|已|正在|从未|尚未|未|待|需不需要|是否|不用|不|未曾|如有|如果|如需|没有|无法|不能|并非)$/u.test(bare.slice(0,-exactVerb.length)))continue;
   const stems=n>1?(scan?scan.get(n):prefixTerms(dict.starts,prefix)):null;
   if(n>1&&!stems)continue;
   // A verb such as 登记 can itself be a topic. It is not evidence
   // for an object if the preceding sentence is about something else.
   const before=objects?bare.slice(0,-exactVerb.length):lead;
   if(objects&&/(?:已|已经|正在|尚未|未|无需|无须|不|不能|未能|不必|取消|停止|暂停|暂缓|否决|拒绝|不再|不要|尚待|禁止|是否|如需|无法|并非)(?:提前|准备|开始|继续|另行|及时|再次|统一|全部|集中|进行|完成|安排|单独|自行|尽快|先行|主动|分批|按时|正式|妥善){0,3}$/u.test(before))continue;
   const {context,matches}=lookup(dict,before,canUsePrior?history:[],canUsePrior?heading:'');
   const best=new Map(),related=new Map();
   function consider(term,score,alternative=false){
    if(term.length<=n||!term.startsWith(prefix)||term.length-n>room||lead.endsWith(term)||term.startsWith(exactVerb)&&exactVerb)return;
    const tail=term.slice(n);
    if(tail.length>1&&text.endsWith(tail)||term.includes('。')||skip.test(term)||tail.length>12)return;
    const echo=alternative?-1:context.findIndex(s=>s.includes(term));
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
   // Only enrich a short list. Keep the best exact verb-object pairing
   // ahead of inferred options, within ranked's 24-point display window.
   if(objects&&best.size<3&&matches.size&&!pendingWord){
    const nearest=Math.max(...matches.values());
    const fallback=best.size?Math.max(...best.values())-8:nearest;
    for(const [term,weight] of related){
     if(weight!==nearest||weak.test(term)||term.startsWith(exactVerb.slice(-2))||
        /^(?:另行|及时|重新|尽快|提前|避免|妥善|感谢|敬请|表示|方便|稍后|详细|逐项)/u.test(term))continue;
     const group=objects.findIndex(rx=>rx.test(term));
     if(group>=0)consider(term,fallback-group*7,true);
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
   // For an explicit noun prefix, keep the activity match first. A
   // second reading is allowed only when the verb also licenses it.
   const readings=grounded&&related.size&&n>=2&&!title&&roles.get(exactVerb);
   const secondary=readings?Math.max(...best.values())-12:0;
   if(n>1&&stems){
    for(const term of stems){
     if(readings&&best.size<5&&!related.has(term)&&readings.some(rx=>rx.test(term))){
      consider(term,secondary,true);
      continue;
     }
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
   if(grounded){
    // Only a verb plus a live topic may pre-empt an untargeted fallback.
    // An unqualified prefix match stays in its original priority tier.
    match.action=!!exactVerb&&matches.size>0&&related.has(prefix+list[0]);
    match.prefix=n;
    return list;
   }
   pendingWord??=list;
  }
  return pendingWord||[];
 }
 function resolve(input){
  const match={action:false,prefix:0};
  match.terms=collect(input,match);
  return match;
 }
 function suggest(input){return resolve(input).terms}
 return Object.freeze({suggest,resolve});
})();
