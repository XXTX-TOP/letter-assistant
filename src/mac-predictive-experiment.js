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
 const switchTopic=/另外|另有一事|另就|另一项|下一项|下一个议题|下一议题|新议题|新事项|新话题|转入|换个话题|转向|与此无关|其他事项|另请|另谈|改为|改用|换成|转为|除此之外/u;
 // A lone Han following a complete action is usable. An arbitrary last
 // character in prose is not a word boundary. Keep this grammar separate
 // from the reviewed vocabulary that supplies the actual suggestions.
 const equipment=/(?:巡查|排查|检查|检修|更换|清理|维护|清洗|清洁|调试|安装|检验|检测|保养|修复|拆除|加固|采购|购置)$/u;
 const connective=/(?:涉及|针对|围绕|有关|重点是|集中在|包括)$/u;
 const auxiliary=/(?:需要|负责|安排|继续|及时|准备|统一|协助|计划|完成后|并请|请|建议|拟)$/u;
 // A grammatical actor immediately before the action is not necessarily
 // its object. Keep a concrete subject named earlier in the same clause.
 const actor=/(?:人员|同事|班组|小组|团队)(?:负责|需要|准备|协助|将|应|需|要|拟|请|再|继续|计划){0,3}$/u;
 const checked=/^(?:核对|核实|核查|复核)/u;
 const factual=/(?:已经|均已|现已|已于|此前已|业已|已完成|办结|未完成|尚待|已验|验收结论|验收合格|验收结果)/u;
 const request=/^(?:为此|同时|后续|下一步|另外)?(?:烦请|敬请|恳请|还请|并请|拟请|请|建议|希望|需要|应当|拟)(?:贵单位|贵方|各部门|各位)?(?:及时|尽快|提前|进一步|协助|配合|认真|逐项|先行)?/u;
 const generic=/^(?:请(?:提前做好安全防护工作|提前做好出行安排|明确具体处理方案|及时反馈处理结果|给予支持与配合|予以协调解决|予以协助|提供相关资料|留意后续通知|留意现场提示|审阅并提出意见|各部门提前做好准备|参会人员准时参会)|如有(?:特殊情况|其他疑问|不便)|为(?:保障|确保|进一步|避免)|建议(?:明确|结合|尽快|采取)|现将有关情况|现就有关事项|下一步工作计划|相关情况及处理建议)/u;
 function unsafe(s){
  return avoid.test(s)||safety.test(s)||privateLine(s)||denied(s)||
   withdrawnHeading(s)||finished.test(s)||stop.test(s);
 }
 function isNoun(role){
  return role==='root'||role==='compound'||role==='noun';
 }
 function build(){
  const starts=new Map(),byCue=new Map(),checks=new Map(),complete=new Set(),actions=new Set();
  function put(map,key,row){
   if(!map.has(key))map.set(key,[]);
   map.get(key).push(row);
  }
  function add(text,role,topics=null,root=0,explicitNoun=false){
   if(text.length<2||text.length>16||!han.test(text)||unsafe(text))return;
   const row={text,role,topics,root,explicitNoun};
   if(role==='verb')actions.add(text);
   if(role!=='verb'&&role!=='root')complete.add(text);
   put(starts,text[0],row);
   if(text.length>2)put(starts,text.slice(0,2),row);
   if(topics)for(const cue of topics)put(byCue,cue,row);
  }
  // Only concatenate pairs explicitly listed together. In particular, never
  // substitute the object of a related verb, a topic label or a draft span.
  for(const [head,ends] of office.compounds){
   add(head,'root');
   for(const end of ends)add(head+end,'compound');
  }
  for(const [verb,objects] of office.actions){
   add(verb,'verb');
   // The 核对 row in office.actions is a purchasing list. It is useful
   // after an explicit noun prefix but a bare verb supplies no such cue.
   const domain=verb==='核对'?['采购','询价','报价','供货','装箱','比价','物资','到货']:null;
   for(const object of objects){
    add(verb+object,'action',domain,verb.length,!!domain);
    add(object,'noun');
   }
  }
  for(const [verbs,objects,cues] of office.verbObjects){
   const topics=cues[0]==='*'?null:cues.filter(cue=>!unsafe(cue));
   if(topics&&!topics.length)continue;
   for(const verb of verbs){
    if(!topics)add(verb,'verb');
    for(const object of objects)add(verb+object,'action',topics,verb.length);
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
  for(const [head,ends] of office.links)for(const end of ends)add(head+end,'link',null,head.length);
  for(const phrase of phrases)if(generic.test(phrase))add(phrase,'phrase');
  // All cues have already passed the build's Han-only source check.
  const cues=[...new Set([...byCue.keys(),...checks.keys()])].sort((a,b)=>b.length-a.length);
  return {starts,byCue,checks,complete,actions,pattern:cues.length?new RegExp(cues.join('|'),'gu'):null};
 }
 function topic({pattern,checks,byCue},history,heading){
  if(!pattern)return '';
  for(const part of [history.at(-1),history.at(-2),heading]){
   if(!part)continue;
   const segments=part.split(switchTopic);
   const section=segments.at(-1),words=section.match(pattern);
   let cue=words?.at(-1);
   // Preserve the named device in 防火门检修. A separate, newer clause
   // about repairs must still supersede an earlier procurement topic.
   if(words?.length>1&&/^(?:检修|维修|返修)$/u.test(cue)&&
      section.slice(0,section.lastIndexOf(cue)).endsWith(words.at(-2))){
    const named=words.at(-2);
    if(checks.has(named)||byCue.get(named)?.some(row=>row.role==='relation'&&checked.test(row.text)))cue=named;
   }
   if(cue||segments.length>1)return cue||'';
  }
  return '';
 }
 function suggest({clause,history=[],heading='',kind='',title=false,room=64}={}){
  if(typeof office==='undefined'||!office||!Number.isInteger(room)||room<1||typeof clause!=='string'||clause.length>120||
     !han.test(clause)||!Array.isArray(history)||typeof heading!=='string'||typeof kind!=='string'||kind.length>120)return [];
  const recent=history.slice(-2);
  if([clause,...recent,heading].some(x=>typeof x!=='string'||x.length>640||unsafe(x)))return [];
  const {starts,byCue,checks,complete,actions}=index??=build();
  const lead=title?clause.match(/^(?:关于|有关|针对)/u)?.[0]:clause.match(request)?.[0];
  // Match the entire clause or a complete, bounded grammatical lead. Never
  // restart at a last character that happens to begin another verb.
  const typed=lead?clause.slice(lead.length):clause;
  const cue=title||switchTopic.test(clause)?'':topic(index,recent,heading);
  const rankedHeading=switchTopic.test(clause)||recent.some(x=>switchTopic.test(x))?'':heading;
  const voice=/会议|例会|会务/u.test(kind)?/参会|会议|议程|会务/u:
   /通知|提示|公告/u.test(kind)?/留意|通知|提醒|提前|公告/u:
   /函/u.test(kind)?/协助|配合|相关资料|协调|联系函/u:
   /报告|汇报/u.test(kind)?/报告|建议|工作计划|汇报/u:null;
  const best=new Map();
  let tooLong=false;
  function offer(row,part,inside=false,boost=0,subject=cue){
   const {text,role,topics}=row;
   const noun=isNoun(role);
   if(!text.startsWith(part)||text.length<=part.length)return;
   const scoped=topics?.includes(subject);
   if(topics&&!scoped&&!(row.explicitNoun&&part.length>row.root))return;
   if(title&&!noun&&role!=='link')return;
   if((!inside&&lead&&!title&&noun)||(role==='link'&&part.length<2))return;
   // A link like 核对报价明 + 细 can also reconstruct the purchasing
   // row. Require a noun initial before using this spelling shortcut.
   if(role==='link'&&part.length===2&&checked.test(part))return;
   if(!inside&&role==='phrase'&&part!==clause)return;
   if(!part&&!topics)return;
   if(!title&&/参会|会议/u.test(text)&&part.length<2&&!/会议|例会|会务/u.test(kind))return;
   const tail=text.slice(part.length);
   if(clause.endsWith(tail)||(lead&&role!=='phrase'&&text.startsWith(lead)))return;
   if(tail.length>room){tooLong=true;return}
   let score=scoped?(role==='relation'?90:80):role==='phrase'?60:
    role==='verb'?42:noun?(title?45:33):role==='action'?36:34;
   // This row is an exact verb-object pairing. addChecks also admits
   // checks shared with other verbs and should rank just below it.
   if(scoped&&row.explicitNoun)score+=4;
   if(voice?.test(text))score+=12;
   if(noun&&rankedHeading.includes(text))score+=8;
   score+=boost;
   if((best.get(tail)??-1)<score)best.set(tail,score);
  }
  if(typed){
   for(const row of starts.get(typed.slice(0,2))||[])offer(row,typed);
  }else if(!title&&cue){
   for(const row of byCue.get(cue)||[])offer(row,'');
  }
  function addChecks(part,subject=cue){
   if(title||!subject||!checked.test(part))return;
   const prefix=part.slice(2);
   for(const nouns of checks.get(subject)||[])for(const noun of nouns){
    if(!noun.startsWith(prefix)||noun===prefix)continue;
    if(noun.length-prefix.length>room){tooLong=true;continue}
    const tail=noun.slice(prefix.length);
    if(!clause.endsWith(tail))best.set(tail,Math.max(best.get(tail)||0,82));
   }
  }
  if(lead&&!title){
   addChecks(typed);
   for(const row of starts.get(clause.slice(0,2))||[]){
    if(row.role==='phrase')offer(row,clause);
   }
  }
  // A second pass only when the anchored lookup has no answer. Find the
  // longest trailing prefix of a reviewed term, not just the last syllable.
  // No stored term exceeds 16 Han. Do not split a completed longer object
  // or retry its shorter ending just because there is little room left.
  let width=typed.length;
  if(!best.size&&!tooLong){
   const local=clause.split(switchTopic).at(-1);
   if(complete.has(local)||factual.test(local))return [];
   // Only literal reviewed nouns can carry over. Keep the most recent
   // mention first, then prefer the longer matching name as typing proceeds.
   const evidence=[];
   if(!title&&local===clause){
    for(const line of [recent.at(-1),recent.at(-2),heading]){
     if(!line)continue;
     evidence.push(line.split(switchTopic).at(-1));
     if(switchTopic.test(line))break;
    }
   }
   function repeated(text,before){
    const weight=80+Math.min(text.length,6);
    if(before.includes(text))return weight;
    const at=evidence.findIndex(line=>line.includes(text));
    return at<0?0:weight-7*(at+1);
   }
   for(let n=Math.min(16,local===clause?local.length-1:local.length);n>=1;n--){
    const part=local.slice(-n),before=local.slice(0,-n);
    const rows=starts.get(part.slice(0,2))||[];
    const check=!title&&checked.test(part);
    if(complete.has(part))break;
    if(!check&&!rows.length)continue;
    if(n===1){
     const physical=equipment.test(before);
     let action=physical||connective.test(before);
     for(let j=2;!action&&j<=Math.min(8,before.length);j++)action=actions.has(before.slice(-j));
     if(!action)break;
     for(const row of rows){
      if(!isNoun(row.role))continue;
      const boost=repeated(row.text,before);
      if(boost)offer(row,part,true,boost);
      else if(physical&&row.role==='root')offer(row,part,true);
     }
    }else{
     const topical=check||rows.some(row=>row.topics&&row.text.startsWith(part));
     const current=title||!topical?'':topic(index,[before.replace(actor,'')],'')||cue;
     if(check)addChecks(part,current);
     for(const row of rows){
      if(!row.text.startsWith(part))continue;
      if(row.role==='action'&&n<=row.root&&!row.topics&&!auxiliary.test(before))continue;
      if(row.role==='link'&&n<row.root)continue;
      if(row.role==='verb'&&!auxiliary.test(before))continue;
      const boost=isNoun(row.role)?repeated(row.text,before):0;
      offer(row,part,true,boost,current);
     }
    }
    if(best.size||tooLong){width=n;break}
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
   if(width===1&&!contextual&&words.some(word=>word[0]===suffix[0])){
    sameInitial.push(suffix);continue;
   }
   words.push(suffix);
   if(words.length===5)break;
  }
  return words.concat(sameInitial.slice(0,5-words.length));
 }
 return Object.freeze({suggest});
})();
