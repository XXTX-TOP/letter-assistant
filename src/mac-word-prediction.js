// Build once from reviewed collocations, never from a draft. The only things
// returned to the UI are the untyped ends of literal words in this table.
const letterWordPrediction=(()=>{
 'use strict';
 let dictionary;
 function prepare(){
  if(dictionary)return dictionary;
  const actions=new Map(),cues=new Set();
  let maxCue=2,maxAction=2,maxTail=0;
  for(const [topics,heads,words] of office?.writingSlots||[]){
   const role=topics[0]==='*'?'inside':topics[0]==='^'?'subject':topics[0]==='+'?'chain':'context';
   if(role==='context')for(const topic of topics){
    cues.add(topic);
    maxCue=Math.max(maxCue,topic.length);
   }
   for(const head of heads){
    if(!actions.has(head))actions.set(head,[]);
    actions.get(head).push({role,topics,words});
    maxAction=Math.max(maxAction,head.length);
   }
   for(const word of words)maxTail=Math.max(maxTail,word.length-1);
  }
  dictionary={actions,cues,maxCue,maxAction,maxTail};
  if(typeof letterDocumentCore!=='undefined'){
   letterDocumentCore.cues(cues,maxCue,false).then(scan=>{dictionary.scan=scan});
  }
  return dictionary;
 }
 // Only look back if the current clause hasn't named a new topic. Of
 // overlapping cues such as 扣款/重复扣款, keep the more specific span.
 function latest(text,dict){
  const floor=Math.max(0,text.length-64);
  let span;
  if(dict.scan){
   try{span=dict.scan(text);if(!span)return ''}catch(_){dict.scan=null}
  }
  for(let end=span?.end??text.length;end>floor+1;end--){
   for(let n=span?.n??Math.min(end-floor,dict.maxCue);n>=2;n--){
    const cue=text.slice(end-n,end);
    if(!dict.cues.has(cue))continue;
    // A symptom can be the last cue in the clause, without displacing
    // the machine it describes. Only a directly attached noun is eligible.
    if(/^(?:异响|噪音|噪声|振动|故障|异常)$/u.test(cue)){
     const subject=text.slice(0,end-n).replace(/(?:运行时|运行中|发生|发出|存在|出现|有|伴有|产生|持续|明显|较大){1,3}$/u,'');
     for(let width=Math.min(subject.length,dict.maxCue);width>=2;width--){
      const noun=subject.slice(-width);
      if(dict.cues.has(noun))return noun;
     }
    }
    return cue;
   }
  }
  return '';
 }
 const pivot=/(?:另行|另外|另有|另请|除此之外|除此以外|至于|改为|转为|换成|其他事项|其余事项|下一项|与此无关)/u;
 const neutralPart=/^(?:[一二三四五六七八九十]+、)?(?:请大家|请您|请|烦请|敬请|恳请|还请|建议|希望|需要|需|并|也|后续|及时|尽快|务必|提前|同时|进一步|统一|协助|配合|再次|认真|有关部门|贵单位|贵司|各单位|各位业主|各位|大家|办理时|届时|现场|随时|注意|妥善|务请|麻烦|目前|可以|因此|方便|记得|立即|分别|逐一|逐项|然后|接着|接下来)/u;
 function neutral(text){
  // Linear, including a long run of repeated connectors followed by a noun.
  while(text){
   const m=neutralPart.exec(text);
   if(!m)return false;
   text=text.slice(m[0].length);
  }
  return true;
 }
 function suggest({clause,history,heading,title,room,allowGeneral}){
  if(clause.length<2||room<1)return [];
  const dict=prepare(),rank=new Map();
  let inherited;
  function topic(before){
   const here=latest(before.split(pivot).at(-1),dict);
   if(here)return here;
   if(title||!neutral(before)||pivot.test(before))return '';
   if(inherited===undefined){
    inherited='';
    for(const line of [...history.slice(-2).reverse(),heading]){
     inherited=latest(line.split(pivot).at(-1),dict);
     if(inherited||pivot.test(line))break;
    }
   }
   return inherited;
  }
  for(let n=Math.min(dict.maxTail,clause.length-2);n>=0;n--){
   const end=clause.length-n,part=clause.slice(end);
   for(let width=Math.min(end,dict.maxAction);width>=2;width--){
    const action=clause.slice(end-width,end),rows=dict.actions.get(action);
    if(!rows)continue;
    const before=clause.slice(0,end-width);
    // 记录 in 调取设备运行记录 is a document noun. It cannot start
    // a fresh action whose object would be inserted after that noun.
    if(action==='记录'&&/(?:调取|审阅|查阅|调阅|提供|整理|移交|提交|留存|复核|收集|保存|打印|补齐|比对|查找|补充|查询|核对)[\u3400-\u9fff]{2,24}$/u.test(before)&&
       !/(?:并|再|后|并且|随后|同时|逐项|及时|如实|负责|继续|现场|需要|另请|以及)$/u.test(before))continue;
    let current;
    for(const {role,topics,words} of rows){
     if(role==='inside'&&!n||role==='subject'&&!title||role==='chain'&&title)continue;
     // A general verb cannot displace a request about an identified problem.
     if(role==='chain'&&!n&&!allowGeneral)continue;
     if(role==='subject'&&!n&&(!before||/^(?:关于|有关|针对)$/u.test(before)))continue;
     if(!n&&role==='chain'&&/(?:此前|过去|原定|已|正在|并未|如有|如需|能否|是否|尚未|暂时|不再|未|别|避免|并非)$/u.test(before))continue;
     if(role==='context'){
      current??=topic(before);
      // Some objects already start with the topic (e.g. 合同条款).
      // Two or more committed characters can then supply the cue themselves.
      if(!topics.includes(current)&&!(part.length>1&&topics.some(t=>part.startsWith(t))))continue;
     }
     for(const word of words){
      if(word.length<=n||!word.startsWith(part)||word.length-n>room||
         action.endsWith(word)||word.startsWith(action)||before.endsWith(word))continue;
      const tail=word.slice(n);
      if(clause.endsWith(tail)&&tail.length>1)continue;
      // An exact partial word beats an empty slot. Within a slot, prefer
      // the longest matching head, then cues over generic neighbours.
      const score=n*100+width*8+(role==='context'?4:role==='subject'?2:role==='chain'?1:0);
      if(!rank.has(tail)||rank.get(tail)<score)rank.set(tail,score);
     }
    }
   }
   if(rank.size)break;
  }
  if(!rank.size)return [];
  const top=Math.max(...rank.values());
  return [...rank].filter(([,s])=>s===top).map(([word])=>word).slice(0,5);
 }
 return Object.freeze({suggest});
})();
