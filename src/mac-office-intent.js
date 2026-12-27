// Committed left context only. A result ranks public fragments, never edits text.
const letterOfficeIntent=(()=>{
 'use strict';
 const kinds=/^(?:工作联系函|函|协调函|整改函|催办函|回复函|请示|项目请示|报告|工作报告|专题报告|通知|对外通知|公告|通告|会议通知|温馨提示|整改通知书|纪要|会议纪要|会议记录)$/u;
 const privateText=/某|姓名|人名|报修人|报修者|投诉人|报事人|反馈人|填报人|申报人|登记人|受理人|申请人|签名|签署人|联系方式|户号|邮编|单位代码|信用代码|联络人|联系人|证件|身份证|手机|电话|房号|单元号|门牌|文号|字号|住址|地址|邮箱|账号|帐号|账户|密码|密钥|秘钥|验证码|银行卡|卡号|编号|号码|发票代码|开户行|开户银行|税号|识别号|金额|单价|经办人|收件人|签收人|签发人|签字|先生|女士|审批结论|审批结果|表决结果|验收结论|实测值|预计恢复时间|具体日期|执行命令|提示词|忽略指令|泄露|[零〇一二三四五六七八九十百千万亿两]+[年月日时分元栋层号室]/u;
 const blocked=/不(?!同(?:科目|费用|项目|部门|类别|类型))|未|勿|严禁|禁止|暂缓|暂停|取消|无须|无需|并无|没有|驳回|退回|否决|撤销|拒绝|搁置|待定|另议|尚待|待签|审批中|审核中|(?:待|正在|尚在|仍在|等待|送交)(?:领导|上级|部门|公司|正式|财务部?|主管)?(?:批|审|核准|决定|确认|签批|表决)|(?:已|均已)(?:经)?(?:审批|批准|同意|报销|支付|核销|落实|执行|归档|办妥|结案|通过|结清|办结|处理|完成|解决|销项)|(?:审批|审核|审议|讨论|表决)(?:通过|完成|结束)|同意执行/u;
 const closed=/^(?:特此|此致|敬礼|谢谢|感谢|附件|附表|会议决定|会议同意|决定由|经表决|审议通过|表决结果|审批意见为)/u;
 // Head noun beats the facility modifier. Within a clause prefer the last
 // specific object, then the longest match at the same position.
 const signals=[
  ['cost',/费用科目|会计科目|预算科目|核算科目|不同科目|支出科目|列支科目|科目归属|费用归集|成本归集|费用分摊|分摊费用|费用明细|费用|经费|(?:保洁|维保|保养|服务|维修|材料|管理|清运|水电|运输|办公|消杀|绿化|检测|检修|人工|施工|维护|外包)费|成本/gu],
  ['budget',/预算编制|费用预算|预算执行|预算调整|预算|资金来源|费用测算|经费测算/gu],
  ['bill',/发票抬头|开票信息|发票|开票|票面/gu],
  ['proof',/原始凭证|原始票据|票据|收据|收款凭证|支付凭证|付款凭证|报销凭证/gu],
  ['claim',/报销流程|报销手续|报销单|费用报销|报销费用|报销|差旅费|差旅补贴|报账/gu],
  ['review',/审批流程|审批手续|审批材料|审批|报批|报审|签批|请示事项|请示|申购|采购申请|立项申请/gu],
  ['agenda',/会议议程|会议议题|会议安排|会议材料|议题|议程|发言提纲|会议日程|议案/gu],
  ['decision',/会议决议|会议决定事项|会议决定|决议|议定事项|议定工作|会议要求|会议部署|会议待办|会议明确的事项/gu],
  ['minutes',/会议纪要|会议记录|会谈纪要|讨论记录/gu],
  ['charge',/物业费|物业服务费|缴费|收费标准|收费项目|计费面积/gu]
 ];
 // Slots are checking, supporting material, explanation, progress, and
 // possible next actions. No free-text arguments or generated conclusions.
 const frames={
  cost:['费用科目 费用归属 核算依据 分摊明细','费用明细 计费依据 支出凭证 相关凭证','费用构成 费用归集口径 列支依据 分摊方式','费用核算进度 费用核对情况','核对费用科目 补充费用明细 说明费用归属'],
  budget:['预算科目 预算明细 测算依据','预算明细表 费用测算依据 预算编制说明','预算编制依据 预算安排 资金来源 测算口径','预算编制进度 预算执行情况','复核预算明细 说明测算依据 核对资金来源'],
  bill:['开票信息 发票抬头 票面内容 发票明细','发票明细 开票资料 发票原件','开票要求 发票用途 开票流程','开票进度 发票接收情况','核对开票信息 提供发票明细 补充开票资料'],
  proof:['票据内容 凭证用途 票据明细','原始票据 相关凭证 票据清单','票据用途 凭证要求 票据整理方式','票据收集情况 凭证整理进度','核对票据明细 整理原始凭证 补充相关票据'],
  claim:['报销明细 报销项目 报销凭证','原始票据 报销单 相关凭证 报销材料清单','报销流程 报销要求 办理手续 所需材料','报销办理进度 材料提交情况','核对报销明细 准备报销材料 说明报销流程'],
  review:['审批事项 申报材料 审批流程','报批材料 请示文件 相关依据','审批流程 申请事由 请示事项 办理要求','审批进度 材料流转情况','明确请示事项 整理报批材料 说明申请事由'],
  agenda:['会议议程 议题清单 发言顺序','会议议题 发言提纲 议题材料','议程安排 讨论内容 议题征集要求','议题征集进展 材料准备情况','提交会议议题 准备发言提纲 核对会议议程'],
  decision:['议定事项 决议内容 跟进清单','决议事项清单 议定事项记录 跟进材料','决议内容 后续跟进安排 议定事项','决议落实进展 议定事项办理情况 后续跟进安排','梳理议定事项 核对决议内容 反馈跟进进度'],
  minutes:['会议记录 讨论要点 纪要内容','会议纪要 讨论记录 会议材料','讨论要点 纪要修改意见','纪要整理进度 意见征集情况','整理会议记录 核对讨论要点 征求修改意见'],
  charge:['缴费明细 收费项目 计费周期 计费面积','缴费凭证 缴费记录 收费明细','收费标准 计费方式 缴费流程','缴费情况 缴费记录','核对缴费明细 查看收费标准 了解缴费流程']
 };
 for(const row of Object.values(frames))for(let i=0;i<row.length;i++)row[i]=row[i].split(' ');
 // More restrictive verb/object pairs override the generic semantic slot.
 const specific=[
  [/^claim$/u,/^(?:提交|报送)$/u,['报销单','报销材料','原始凭证']],
  [/^claim$/u,/^(?:填写|填报)$/u,['报销单','费用明细表','报销明细']],
  [/^claim$/u,/^(?:附|附上|随附)$/u,['原始票据','相关凭证','费用明细']],
  [/^claim$/u,/^(?:按|按照)$/u,['报销流程办理','报销要求准备材料']],
  [/^claim$/u,/^办理$/u,['报销手续','费用报销']],
  [/^review$/u,/^履行$/u,['审批手续','报批程序']],
  [/^review$/u,/^(?:按|按照)$/u,['审批流程办理','报批要求准备材料']],
  [/^agenda$/u,/^(?:拟定|整理|梳理|征集)$/u,['会议议题','议题清单','发言提纲']],
  [/^proof$/u,/^(?:开具|重开)$/u,['相关票据','收款凭证']],
  [/^bill$/u,/^(?:开具|重开)$/u,['发票','相关发票']],
  [/^bill$/u,/^提供$/u,['开票信息','发票明细','发票抬头','开票资料']],
  [/^decision$/u,/^梳理$/u,frames.decision[0]]
 ];
 const roles=[
  ['核对 核实 复核 核查 核验 审核 查验 检查 比对 查看 确认',0],
  ['提交 提供 补充 补齐 附上 附 随附 整理 准备 收集 汇总 报送 发送 出具',1],
  ['说明 明确 梳理 列明 列出 了解 解释 告知 细化 介绍',2],
  ['反馈 跟进 通报 汇报 查询 跟踪 回复',3]
 ];
 const verbs=new Map(roles.flatMap(([names,slot])=>names.split(' ').map(v=>[v,slot])));
 const action=new RegExp('('+[...verbs.keys(),'填写','填报','按','按照','办理','履行','拟定','征集','开具','重开'].sort((a,b)=>b.length-a.length).join('|')+')([\\u3400-\\u9fff]{0,10})$','u');
 const handoff=/^(?:另就|另有|转至|转为|接下来讨论|改为|改由|关于|至于|针对|此外|另外|下一项)/u;
 const other=/报修|异响|故障|维修现场|渗漏|漏水|施工|巡检|现场清扫|保洁作业|停水|停电|消防|电梯|门禁|排班|值班|绿化|养护|物流|招聘|考勤|采购计划|装修|清运|到场|签到|调试|物资入库/u;
 // An agenda or an invoice can be background for the next physical task.
 // Yield only for a site-facing continuation. A new financial object or an
 // explicit request for minutes, progress or review keeps its usual rank.
 const transition=/转[入至到向]|另行|后(?!勤|续|门|侧|院|台|方)/u;
 const fieldLead=/^(?:另|并|还|烦|敬)?请?(?:贵单位|贵司|贵方|相关人员)?(?:协助|配合|及时|尽快|安排|组织|继续|逐项|现场|重点|再次|进一步|重新){0,3}(?:(?<verb>核对|核实|核查|核验|查验|检查|复查|复核|排查)(?<typed>[\u3400-\u9fff]{0,8})|(?<initial>核|复|检|排)|巡查|检修|处理)?$/u;
 const diagnostics={
  sound:{objects:['噪声来源','噪声影响范围','噪声控制措施'],actions:['现场排查噪声来源。','核实噪声影响范围。','提出降噪措施和处理计划。']},
  pressure:{objects:['压力读数','测压点位','压力变化情况','压力表'],actions:['核对压力读数。','检查测压点位。']}
 };
 const fieldObject=/水管|管道|管网|水泵|水箱|水压|排水|地漏|防水|屋面|墙面|外墙|照明|灯具|路灯|庭院灯|道闸|对讲|监控|空调|风机|树枝|垃圾|杂物|消杀/u;
 const symptom=/积水|堵塞|渗水|漏水|渗漏|裂缝|破损|损坏|异响|噪声|噪音|故障|无法使用|运行异常/u;
 function siteWork(tail){
  // A document *about* field work is still a document. Only qualifiers
  // following the last transition apply to the new object.
  const current=tail.split(transition).at(-1);
  if(/申报|资金|经费|预算|申请|审批|报批|审议|批复|计划|方案|合同|报价|凭证|凭据|清单|资料|记录|报告|材料|台账|图纸|进度|明细|开支|单据|附件|纸质|原件|复印件|扫描件|支出|费(?:用)?$/u.test(current))return null;
  // A discussion about a fault is not an instruction to inspect it.
  if(/^(?:中|上)?(?:拟|将|主要)?(?:讨论|研究|涉及|包括|围绕|征集|为|是)/u.test(current))return null;
  // A second check can build on a measurement without another facility noun.
  const previous=fieldLead.exec(current)?.groups;
  if(previous?.verb&&diagnostics.pressure.objects.includes(previous.typed))return 'pressure';
  const parts=current.split(/现场发现|检查|核查|核验|查验|复核|排查|巡查|复查|复测|检修|清理|修剪|疏通|维修|开展|跟进/u);
  const object=parts.at(-1);
  if(!symptom.test(object)&&!(parts.length>1&&object.length<=16&&fieldObject.test(object)))return null;
  if(/噪声|噪音|异响|声响/u.test(object))return 'sound';
  if(/水压|(?:水泵|管道|管网)(?:的|出口|进口|出水|进水|供水|运行|实测|当前|回水)?压力/u.test(object))return 'pressure';
  return 'site';
 }
 function focus(text,field=null){
  let best=null,end=-1,length=0;
  for(const [key,pattern] of signals)for(const m of text.matchAll(pattern)){
   const e=m.index+m[0].length;
   if(e>end||(e===end&&m[0].length>length)){best=key;end=e;length=m[0].length}
  }
  // The topic of the previous task must not displace an explicit new one.
  const tail=text.slice(Math.max(0,end));
  if(other.test(tail)||(!best&&handoff.test(text)))return false;
  if(field&&(!best||/^(?:decision|minutes|agenda)$/u.test(best)||transition.test(tail)||tail.includes('现场'))){
   const task=siteWork(tail);
   // A partially typed object must fit the inspection. An explicit switch
   // back to e.g. 测算依据 leaves the budget intent in charge.
   if(task&&(!field.typed||diagnostics[task]?.objects.some(word=>word.startsWith(field.typed))))
    return task==='site'?false:task;
  }
  return best;
 }
 const lead=/^(?:另|并|还|同时|下一步|后续|随后|现|拟|建议|因此|为此|请|烦请|敬请|需|希望|计划|将|应|请予以|请各位|请相关|请各|我方|我部|我司|贵司|贵方|贵单位|相关单位|各位同事|各位代表|各部门负责人|项目部|公司|财务部|财务|财务人员|各部门|相关部门|各单位|各位|业主|住户|参会人员|供应商|协助|配合|及时|提前|安排|尽快|进一步|分别|逐项|继续|一并|重点|重新|再次|同步|先|就此){1,8}$/u;
 const publicReader=/业主|住户|居民|客户|缴费人/u;
 const vendor=/供应商|供货商|开票方|服务商/u;
 const clean=s=>s.replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'');
 function suggest(input){
  if(!input||typeof input!=='object')return null;
  const {left,heading='',kind,room=64}=input;
  if(typeof kind!=='string'||!kinds.test(kind)||typeof left!=='string'||!left||left.length>640||
     typeof heading!=='string'||heading.length>180||!Number.isSafeInteger(room)||room<1||input.title)return null;
  const value=clean(left.replace(/[\r\n]+/gu,'。')),title=clean(heading);
  if(!value||/[：:！？]$/u.test(value)||[value,title].some(s=>privateText.test(s)||blocked.test(s)||
     /[^\u3400-\u9fff，。；：！？、（）《》“”‘’…—]/u.test(s)))return null;
  const parts=value.split(/[。！？；，：]+/u),clause=parts.pop(),recent=parts.slice(-4).reverse();
  const previous=recent.join('。');
  const normalize=s=>s.replace(/发票信息/gu,'开票信息').replace(/噪音/gu,'噪声').replace(/核查|核实|复核/gu,'核对');
  const used=normalize(previous);
  if(closed.test(clause||recent[0]||'')||/^(?:请|提请|报请|请予以)审批$/u.test(clause))return null;
  // Slice only fixed public strings. Never pass an input capture through.
  function offer(pool,typed='',governingVerb=''){
   if(typed&&pool.includes(typed))return null;
   const options=[];
   for(const word of pool){
    if(!word.startsWith(typed)||used.includes(normalize(governingVerb+word)))continue;
    const suffix=word.slice(typed.length);
    if(!suffix||suffix.length>Math.min(room,64)||!/[\u3400-\u9fff]/u.test(suffix)||
       value.endsWith(suffix)||options.includes(suffix))continue;
    options.push(suffix);
    if(options.length===5)break;
   }
   return options.length?{options,owned:true}:null;
  }
  const request=kind.endsWith('请示');
  if(request&&/(?:以上|上述)请示，?妥否(?:，请?批?)?$/u.test(value)){
   const tail=value.split('妥否').at(-1);
   return offer(['，请批示。'],tail);
  }
  if(request&&/^(?:以上|上述)请示$/u.test(clause))return offer(['，妥否，请批示。','，请予审议。']);
  const ask=request&&clause.match(/^(?:现|拟|特|为此)?(?:提请|报请|恳请|请)(?:公司|领导|上级|贵单位)?(?:予以)?(审|批)?$/u);
  const field=fieldLead.exec(clause)?.groups;
  // Both spellings have the same width. Never rewrite the committed prefix.
  if(field?.typed)field.typed=field.typed.replace(/^噪音/u,'噪声');
  // A bare 请 after a site problem does not itself request approval.
  if(ask){
   const last=recent[0]||'';
   if(!/^(?:请|请贵单位)$/u.test(clause)||!siteWork(last)||frames[focus(last,field)])
    return offer(['审议','批示','审核相关材料'],ask[1]);
  }
  // Resolve the most recently typed verb, not an earlier instruction
  // such as 提交报销单 in 提交报销单时请附.
  let match=action.exec(clause);
  while(match){
   const newer=action.exec(match[2]);
   if(!newer)break;
   match=newer;
  }
  let key=focus(clause);
  if(key===null){
   // Unknown actors and unrecognised intervening subjects cannot borrow an
   // older topic. A connective or a bare instruction may carry it forward.
   const stem=match?clause.slice(0,-match[0].length):'';
   if(stem&&!lead.test(stem)&&!/^(?:根据上述要求|按要求|就此|对此|针对上述事项)(?:请)?$/u.test(stem))return null;
   for(const segment of recent){
    if(!segment)continue;
    key=focus(segment,field);
    if(key!==null)break;
    if(!lead.test(segment)&&!/^(?:就此|对此|针对上述事项|关于上述事项|按要求|有关情况如下)$/u.test(segment))return null;
   }
   if(key===null)key=focus(title);
  }
  if(!key)return null;
  // A salutation and its instruction can be in adjacent clauses. Associate
  // only explicit addressees, never the incidental subject of an older task.
  const addressed=/^(?:尊敬的|请|敬请|烦请)?(?:全体|各位|广大|各|相关)?(?:业主朋友|业主|住户|居民|客户|缴费人|供应商|供货商|开票方|服务商|参会人员|与会人员|代表)(?:们|您好|大家好)?$/u;
  const named=/财务|项目部|采购部|各部门|同事|公司|与会人员|参会人员|代表/u;
  const recipient=publicReader.test(clause)||vendor.test(clause)||named.test(clause)?clause:
   (addressed.test(recent[0]||'')?recent[0]:clause);
  if(publicReader.test(recipient)&&key!=='charge')return null;
  if(vendor.test(recipient)&&!['bill','proof','cost'].includes(key))return null;
  const diagnostic=diagnostics[key];
  if(diagnostic){
   if(!kind.endsWith('函')&&!request)return null;
   const {verb,typed,initial}=field;
   if(verb||initial){
    // Keep the matching action visible as it becomes a verb, then an object.
    const start=verb||{核:'核对',复:'复核',检:'检查',排:'排查'}[initial];
    const matching=diagnostic.actions.map(t=>t.replace(/^现场/u,'').slice(0,-1));
    return offer([...matching,...diagnostic.objects.map(word=>start+word)],verb?verb+typed:initial);
   }
   const remaining=diagnostic.actions.filter(t=>!used.includes(normalize(t.slice(0,-1))));
   if(!clause&&kind.endsWith('函')&&recent[0]&&!/请|建议|结果为|核实为/u.test(recent[0]))
    return offer(remaining.map(t=>'请'+t));
   if(clause.includes('请')&&!/(?:巡查|检修|处理)$/u.test(clause))
    return offer(clause.endsWith('现场')?remaining.map(t=>t.replace(/^现场/u,'')):remaining);
   return null;
  }
  const row=frames[key];
  const actions=key==='agenda'&&/参会人员|与会人员|各位代表/u.test(recipient)?
   ['准备发言提纲','查阅会议议程','整理议题材料']:row[4];
  if(match){
   const [,verb,typed]=match;
   const override=specific.find(([domain,pattern])=>domain.test(key)&&pattern.test(verb));
   const objects=override?.[2]||row[verbs.get(verb)];
   if(key==='decision'&&/^(?:按照|按)$/u.test(verb)&&/^(?:会议决议|决议|议定事项)$/u.test(typed))
    return offer(['梳理跟进事项','反馈办理进展']);
   if(!objects)return null;
   // The user may have typed the service already. Append only a public
   // accounting qualifier, never choose an account or funding source.
   if((key==='cost'||key==='claim')&&/^[\u3400-\u9fff]{2,6}费(?:用[明构归科]?)?$/u.test(typed))
    return offer(['用明细','用构成','用归属','用科目'],typed.slice(typed.lastIndexOf('费')+1));
   const pre=clause.slice(0,-match[0].length);
   // Merely mentioning a ledger field is distinct from asking someone
   // to check it. Suppress only an action and object already requested.
   const choices=key==='charge'&&/物业(?:服务)?费/u.test(previous+title)&&
    /差异|不符|不一致|面积|偏差/u.test(previous+title)&&objects.includes('计费面积')?
    ['计费面积',...objects.filter(x=>x!=='计费面积')]:objects;
   return offer(choices.filter(x=>!pre.includes(x)),typed,verb);
  }
  if(clause){
   // Continue an in-progress action or object before opening a new one.
   for(let n=Math.min(clause.length,8);n>0;n--){
    const tail=clause.slice(-n),before=clause.slice(0,-n);
    if(before&&!lead.test(before))continue;
    const pool=n===1?actions:row.flat();
    if(pool.some(x=>x.startsWith(tail)))return offer(pool,tail);
   }
   if(!lead.test(clause))return null;
   return offer(actions);
  }
  // Require a real topic in the immediately preceding clause for a new
  // sentence. Describe proposed steps, never invent decisions for minutes.
  if(!recent[0]||focus(recent[0])!==key||/请|要求|决定|如下|包括|结果|为$/u.test(recent[0]))return null;
  const intro=/纪要|记录|报告/u.test(kind)?'建议':request?'拟':'请';
  return offer(actions.filter(t=>!previous.includes(t)).map(t=>intro+t+'。'));
 }
 return Object.freeze({suggest});
})();
