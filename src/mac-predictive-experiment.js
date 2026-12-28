// Explicit experiment only. The host supplies a checked, committed clause,
// never the preedit buffer. Index only the reviewed in-bundle vocabulary.
// All per-edit values, topic matches and rankings die with this call.
const macPredictiveExperiment=(()=>{
 'use strict';
 let index;
 const han=/^[\u3400-\u9fff]+$/u;
 // Reuse the host's local privacy, status and withdrawal rules; these
 // extra blocks keep even catalogue fragments away from factual fields.
 const avoid=/[0-9A-Za-z@#￥]|某某|经理|主任|师傅|负责人|固话|座机|楼栋号|银行|价款|款项|收款|付款|支付|日期|截至|截止|审批|批复|批准|确认收悉|验收通过|整改完成|已(?:经)?(?:办理|完成|通过|签收|验收|整改|落实|归档|结束)|停止|暂停|搁置|拒绝|切勿|暂不|尚未|未获|待批|待定|待审|特此/u;
 const switchTopic=/另外|另有一事|另就|另一项|下一项|下一个议题|转入|换个话题|转向|与此无关|其他事项|除此之外/u;
 const request=/^(?:为此|同时|后续|下一步|另外)?(?:烦请|敬请|恳请|还请|并请|拟请|请|建议|希望|需要|应当|拟)(?:贵单位|贵方|各部门|各位)?(?:及时|尽快|提前|进一步|协助|配合|认真|逐项|先行)?/u;
 const generic=/^(?:请(?:提前做好安全防护工作|提前做好出行安排|明确具体处理方案|及时反馈处理结果|给予支持与配合|予以协调解决|予以协助|提供相关资料|留意后续通知|留意现场提示|审阅并提出意见|各部门提前做好准备|参会人员准时参会)|如有(?:特殊情况|其他疑问|不便)|为(?:保障|确保|进一步|避免)|建议(?:明确|结合|尽快|采取)|现将有关情况|现就有关事项|下一步工作计划|相关情况及处理建议)/u;
 function unsafe(s){
  return avoid.test(s)||safety.test(s)||privateLine(s)||denied(s)||
   withdrawnHeading(s)||finished.test(s)||stop.test(s);
 }
 function build(){
  const starts=new Map(),byCue=new Map(),checks=new Map();
  function put(map,key,row){
   if(!map.has(key))map.set(key,[]);
   map.get(key).push(row);
  }
  function add(text,role,topics=null){
   if(text.length<2||text.length>16||!han.test(text)||unsafe(text))return;
   const row={text,role,topics};
   put(starts,text[0],row);
   if(text.length>2)put(starts,text.slice(0,2),row);
   if(topics)for(const cue of topics)put(byCue,cue,row);
  }
  // Only concatenate pairs explicitly listed together. In particular, never
  // substitute the object of a related verb, a topic label or a draft span.
  for(const [head,ends] of office.compounds){
   add(head,'noun');
   for(const end of ends)add(head+end,'noun');
  }
  for(const [verb,objects] of office.actions){
   add(verb,'verb');
   for(const object of objects){add(verb+object,'action');add(object,'noun')}
  }
  for(const [verbs,objects,cues] of office.verbObjects){
   const topics=cues[0]==='*'?null:cues.filter(cue=>!unsafe(cue));
   if(topics&&!topics.length)continue;
   for(const verb of verbs){
    if(!topics)add(verb,'verb');
    for(const object of objects)add(verb+object,'action',topics);
   }
  }
  for(const [names,terms] of office.relations){
   const topics=names.split('|').filter(cue=>!unsafe(cue));
   if(!topics.length)continue;
   for(const term of terms)add(term,'relation',topics);
  }
  // In a request to check something, a subject-specific object is more
  // useful than an unrelated catch-all list. Reuse the checked nouns only,
  // never a status assertion, an action, or a value from the user's draft.
  for(const [subjects,verbs,nouns] of office.writingSlots){
   if(!han.test(subjects[0])||!verbs.some(v=>/^(?:核对|复核|核查|核实)$/u.test(v)))continue;
   const terms=nouns.filter(x=>han.test(x)&&!unsafe(x));
   for(const cue of subjects)if(!unsafe(cue)&&terms.length)put(checks,cue,terms);
  }
  for(const [head,ends] of office.links)for(const end of ends)add(head+end,'link');
  for(const phrase of phrases)if(generic.test(phrase))add(phrase,'phrase');
  // All cues have already passed the build's Han-only source check.
  const cues=[...new Set([...byCue.keys(),...checks.keys()])].sort((a,b)=>b.length-a.length);
  return {starts,byCue,checks,pattern:cues.length?new RegExp(cues.join('|'),'gu'):null};
 }
 function topic({pattern},history,heading){
  if(!pattern)return '';
  for(const part of [history.at(-1),history.at(-2),heading]){
   if(!part)continue;
   const segments=part.split(switchTopic);
   const cue=segments.at(-1).match(pattern)?.at(-1);
   if(cue||segments.length>1)return cue||'';
  }
  return '';
 }
 function suggest({clause,history=[],heading='',kind='',title=false,room=64}={}){
  if(typeof office==='undefined'||!office||!Number.isInteger(room)||room<1||typeof clause!=='string'||clause.length>120||
     !han.test(clause)||!Array.isArray(history)||typeof heading!=='string'||typeof kind!=='string'||kind.length>120)return [];
  const recent=history.slice(-2);
  if([clause,...recent,heading].some(x=>typeof x!=='string'||x.length>640||unsafe(x)))return [];
  const {starts,byCue,checks}=index??=build();
  const lead=title?clause.match(/^(?:关于|有关|针对)/u)?.[0]:clause.match(request)?.[0];
  // Match the entire clause or a complete, bounded grammatical lead. Never
  // restart at a last character that happens to begin another verb.
  const typed=lead?clause.slice(lead.length):clause;
  const cue=title||switchTopic.test(clause)?'':topic(index,recent,heading);
  const voice=/会议|例会|会务/u.test(kind)?/参会|会议|议程|会务/u:
   /通知|提示|公告/u.test(kind)?/留意|通知|提醒|提前|公告/u:
   /函/u.test(kind)?/协助|配合|相关资料|协调|联系函/u:
   /报告|汇报/u.test(kind)?/报告|建议|工作计划|汇报/u:null;
  const best=new Map();
  function offer(row,part){
   const {text,role,topics}=row;
   if(!text.startsWith(part)||text.length<=part.length||text.length-part.length>room)return;
   if(topics&&!topics.includes(cue))return;
   if(title&&(role!=='noun'&&role!=='link'))return;
   if((lead&&!title&&role==='noun')||(role==='link'&&part.length<2))return;
   if(role==='phrase'&&part!==clause)return;
   if(!part&&!topics)return;
   if(!title&&/参会|会议/u.test(text)&&part.length<2&&!/会议|例会|会务/u.test(kind))return;
   const tail=text.slice(part.length);
   if(clause.endsWith(tail)||(lead&&role!=='phrase'&&text.startsWith(lead)))return;
   let score=topics?(role==='relation'?90:80):role==='phrase'?60:
    role==='verb'?42:role==='noun'?(title?45:33):role==='action'?36:34;
   if(voice?.test(text))score+=12;
   if(role==='noun'&&heading.includes(text))score+=8;
   if((best.get(tail)??-1)<score)best.set(tail,score);
  }
  if(typed){
   for(const row of starts.get(typed.slice(0,2))||[])offer(row,typed);
  }else if(!title&&cue){
   for(const row of byCue.get(cue)||[])offer(row,'');
  }
  if(!title&&cue&&lead&&/^(?:核对|核实|核查|复核)/u.test(typed)){
   const prefix=typed.slice(2);
   for(const nouns of checks.get(cue)||[])for(const noun of nouns){
    if(!noun.startsWith(prefix)||noun===prefix||noun.length-prefix.length>room)continue;
    const tail=noun.slice(prefix.length);
    if(!clause.endsWith(tail))best.set(tail,Math.max(best.get(tail)||0,82));
   }
  }
  if(lead&&!title){
   for(const row of starts.get(clause.slice(0,2))||[]){
    if(row.role==='phrase')offer(row,clause);
   }
  }
  // With an explicit subject, avoid filling the menu with unrelated
  // objects. A one-character verb ending remains a useful alternative.
  const ranked=[...best].sort((a,b)=>b[1]-a[1]);
  const contextual=ranked[0]?.[1]>=80;
  const words=[],sameInitial=[];
  for(const [suffix,score] of ranked){
   if(contextual&&score<80&&suffix.length>1)continue;
   if(unsafe(clause+suffix))continue;
   if(typed.length===1&&!contextual&&words.some(word=>word[0]===suffix[0])){
    sameInitial.push(suffix);continue;
   }
   words.push(suffix);
   if(words.length===5)break;
  }
  return words.concat(sameInitial.slice(0,5-words.length));
 }
 return Object.freeze({suggest});
})();
