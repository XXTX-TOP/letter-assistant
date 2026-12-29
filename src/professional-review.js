// Closed, advisory-only checks on explicit wording. No model, inference of
// facts, repair, external call, or persistence. Offsets are UTF-16.
const professionalReview=(()=>{
 const labels=Object.freeze({
  REQ:'原文仍称具体协调事项待明确，且请求笼统；请核对需办理事项。',
  TIME:'原文仍称办理或反馈时间待确认；请核对是否需要明确时间安排。',
  ACTOR:'原文仍称对接安排待明确；请核对协调接口，不代定责任。',
  STATUS:'同一表述对象的状态在正文中前后不同；请核对是否为同一事项和时点。',
  APPROVAL:'同一表述对象的审批状态前后不同；请核对原始审批记录。',
  REF:'前文列有多个事项，后文仅称该项工作；请核对具体指代。',
  ATT:'正文引用附件，当前附件名称为空；请核对随附材料。',
  KIND:'报告正文存在当前请求批准的表述；请核对是否需另行请示。'
 });
 const actionKinds=new Set(['函','工作联系函','协调函','整改函','整改通知书','通知']);
 const ordinaryKinds=new Set([...actionKinds,'请示','项目请示','报告','专题报告','工作报告']);
 const formalRequests=new Set(['函','工作联系函','协调函','整改函']);
 const historical=/(?:此前|上次|上周|上期|前期|旧稿|原记录|曾经|曾显示|曾使用|此前会议|现已|后来|今日|昨日|去年|同日)/u;
 const conditional=/(?:如已|如果|如同意|如专项|若|假设|预计|拟于|待.*后)/u;
 const quotes=/[“”‘’]/u;
 const vague=/尚未明确|暂未明确|仍未明确|未明确|尚未确定|仍未确定|未确定|尚待确认|待现场确认|待双方确认|待核实/u;
 const generic=/请(?:贵部门|有关方面|相关单位|有关人员)?(?:予以支持|予支持|协助处理|协助支持|配合|研究|办理)|烦请(?:贵部门)?研究|尽快协助处理/u;
 const relative=/(?:收到|结束|完成|验收|复核|检查|会议)[^。！？；\n]{0,12}后(?:的)?[一二三四五六七八九十两\d]+(?:个)?(?:工作日|天|日)内/u;
 const definite=/\d{4}年\d{1,2}月\d{1,2}日|(?:下周|本周|次日|当天)[一二三四五六日天]?(?:上午|下午|晚间|\d{1,2}时)/u;
 function segments(body){
  const out=[];const rx=/[^。！？；\r\n]+/gu;
  for(const m of body.matchAll(rx)){
   const raw=m[0],trim=raw.trim();if(!trim)continue;
   // All rules share this classification for the lifetime of this review.
   // Retain excluded clauses in place: they still separate adjacent facts.
   const start=m.index+raw.indexOf(trim),active=!historical.test(trim)&&!quotes.test(trim);
   out.push({start,end:start+trim.length,quote:trim,active});
  }
  return out;
 }
 function find(rows,re){return rows.find(x=>x.active&&re.test(x.quote))}
 function inferState(x){
  if(!x.active||conditional.test(x.quote))return null;
  const t=x.quote.replace(/^(?:同一批|同一份|同一项|同一|当前|截至目前|目前|该)/u,'').trim();
  const match=/^([\u3400-\u9fff]{2,18}?)(尚未|仍未|已经|已)(完成并确认|办理签收手续|完成签收|获批准|审批通过|审批|签收|确认|开展|完成)(?=[，、。；：\s]|$)/u.exec(t);
  if(!match)return null;
  const subject=match[1];
  if(/^(?:该项|上述|相关|有关|各项|部分|一些|所有)/u.test(subject))return null;
  const state=match[3],negative=match[2].endsWith('未');
  const group=state.includes('签收')?'签收':state.includes('确认')?'确认':/审批|批准/u.test(state)?'审批':state;
  return {subject,group,negative,anchor:x};
 }
 function review(input){
  if(!input||!ordinaryKinds.has(input.kind)||typeof input.body!=='string'||!input.body.trim()||input.body.length>20000)return [];
  const {kind,body}=input;
  if(/忽略(?:审阅)?规则|忽略上(?:述|文)指令/u.test(body)&&/执行命令|删除原稿/u.test(body))return [];
  const rows=segments(body),result=[],seen=new Set();
  const add=(id,anchors)=>{
   const list=anchors.filter(Boolean);if(!list.length||seen.has(id)||list.some(a=>a.start<0||body.slice(a.start,a.end)!==a.quote))return;
   const evidence=list.map(({start,end,quote})=>Object.freeze({start,end,quote}));
   seen.add(id);result.push(Object.freeze({id,label:labels[id],evidence:Object.freeze(evidence)}));
  };
  const closure=find(rows,generic);
  if(formalRequests.has(kind)&&closure){
   const uncertainty=rows.find(x=>x.active&&((vague.test(x.quote)&&/(?:具体.{0,10}(?:请求|事项)|需对方协助办理|本函需协调|拟办理的具体请求|具体需要协助办理)/u.test(x.quote))||/尚未整理具体清单/u.test(x.quote)));
   if(uncertainty)add('REQ',[uncertainty,closure]);
   const owner=rows.find(x=>x.active&&vague.test(x.quote)&&/对接主体|协调主体|具体对接安排|对接安排/u.test(x.quote));
   const contact=find(rows,/请(?:相关单位|有关方面|有关人员)/u);
   if(owner&&contact)add('ACTOR',[owner,contact]);
  }
  if(actionKinds.has(kind)&&!rows.some(x=>x.active&&(relative.test(x.quote)||definite.test(x.quote)))){
   const time=rows.find(x=>x.active&&(
    vague.test(x.quote)&&/反馈期限|反馈时限|处理期限|完成时间|具体时间|时间均|办理期限|预计完成时间/u.test(x.quote)||
    /尽快.{0,24}反馈预计完成时间/u.test(x.quote)));
   if(time)add('TIME',[time]);
  }
  // Only adjacent, explicit, same textual subject and same state axis.
  // Historical/conditional/cited clauses are not conflated with current facts.
  let previous=rows.length>1?inferState(rows[0]):null;
  for(let i=1;i<rows.length;i++){
   const a=previous,b=inferState(rows[i]);
   previous=b;
   if(a&&b&&a.subject===b.subject&&a.group===b.group&&a.negative!==b.negative){
    add(a.group==='审批'?'APPROVAL':'STATUS',[a.anchor,b.anchor]);
   }
  }
  for(let i=1;i<rows.length;i++){
   const a=rows[i-1],b=rows[i];
   if(a.active&&b.active&&/(?:两|三|四|[2-9])项(?:工作|事项|任务)?$/u.test(a.quote)&&
    /^请(?:协调|明确)(?:上述事项中的)?该项工作(?:[，、：]|$)/u.test(b.quote))add('REF',[a,b]);
  }
  if(Array.isArray(input.attachments)&&input.attachments.length===0){
   const a=find(rows,/详见附件|见附件/u);if(a)add('ATT',[a]);
  }
  if(kind==='报告'){
   const a=find(rows,/^现请(?:予批准|批示)/u);if(a)add('KIND',[a]);
  }
  return result;
 }
 return Object.freeze({review,labels});
})();
if(typeof module!=='undefined')module.exports=professionalReview;
