// UI-independent, deterministic candidate policy shared by the browser
// and the Windows editor's existing QuickJS resource. No document access.
const letterCompletionPolicy=(()=>{
 const groups=Object.freeze({
  letter:Object.freeze([
   '烦请贵中心协助核实相关情况。','烦请贵单位协助核实相关情况。',
   '建议贵单位结合实际情况统筹安排。','请协助核实相关情况，并反馈处理意见。',
   '现就有关事项函告如下：','以上事项，烦请协助核实并反馈。',
   '敬请核实有关情况。','特此函达。','感谢贵单位的支持与配合。'
  ]),
  request:Object.freeze([
   '现将有关事项请示如下：','妥否，请批示。','是否可行，请予批示。',
   '拟请予以审议。','有关事项请予审核。'
  ]),
  report:Object.freeze([
   '现将有关情况报告如下：','下一步，拟结合实际情况持续推进。',
   '具体情况以实际核实结果为准。','以上情况，特此报告。'
  ]),
  notice:Object.freeze([
   '现将有关事项通知如下：','请相关人员提前做好相关准备。',
   '请结合实际合理安排。','感谢您的理解与配合。','具体安排以实际通知为准。'
  ])
 });
 const types=Object.freeze({'工作联系函':'letter','函':'letter','协调函':'letter','整改函':'letter','催办函':'letter','回复函':'letter',
  '请示':'request','项目请示':'request','报告':'report','工作报告':'report','专题报告':'report','通知':'notice','对外通知':'notice',
  '公告':'notice','通告':'notice','会议通知':'notice','温馨提示':'notice','整改通知书':'notice','纪要':'minutes'});
 const owns=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
 // No inferred facts, amounts, codes, URLs, identifiers or line breaks in
 // any candidate; semantic providers pass the identical output gate.
 function validSuffix(s){return typeof s==='string'&&s.length>0&&s.length<=64&&/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u.test(s)}
 // Build-generated data is schema-checked and includes only dictionary fields.
 // Lazily allocate the fixed catalogue and prefix index only on first use.
 const catalogue=()=>(/* PROFESSIONAL_PHRASES_V1 */ null);
 let indexed=null;
 const index=()=>indexed||(indexed=letterPhraseIndex.create(groups,types,catalogue(),catalogue));
 const phrases=(kind,line)=>index().find(kind,line);

 const hasKind=kind=>typeof kind==='string'&&owns(types,kind);
 function eligible(kind,prefix){
  if(!hasKind(kind)||typeof prefix!=='string'||prefix.length>120||/[\r\n]/.test(prefix))return false;
  return prefix.trim().length>=3||!!index().findShort(kind,prefix)||letterProfessionalWordCandidates.find(kind,prefix).length>0||!!letterOriginalOfficeCompletion.short(kind,prefix);
 }
 function generalResult(decision,source='general'){
  if(!decision)return null;
  return {...decision,alternatives:decision.type==='unique'?[decision.suffix]:decision.alternatives,source:decision.type==='shared'?'general-shared':decision.type==='choices'?'general-choices':source};
 }
 function resolve(kind,prefix){
  if(!eligible(kind,prefix))return null;
  const suggestion=phrases(kind,prefix),words=letterProfessionalWordCandidates.find(kind,prefix);
  // #75 explicit longer phrase is stronger than a shorter trailing hit.
  // Preserve old equal-length authority and shared/no-default decisions.
  const originalPhrase=letterOriginalOfficeCompletion.matchPhrase(kind,prefix);
  if(originalPhrase&&originalPhrase.matchedLength>=8&&(!suggestion||(index().findMatch(kind,prefix)?.matchedLength??0)<originalPhrase.matchedLength)){
   return generalResult(originalPhrase.decision,'dictionary');
  }
  if(suggestion){
   const ranked=words.length&&index().findShort(kind,prefix)===suggestion?letterProfessionalWordCandidates.rankDouble(kind,prefix,suggestion,words):null;
   if(ranked){const alternatives=ranked.filter(validSuffix).slice(0,5);return alternatives.length?{source:'word',type:'unique',suffix:alternatives[0],alternatives,count:alternatives.length}:null}
   if(!validSuffix(suggestion))return null;
   const alternatives=[suggestion,...words.filter(x=>x!==suggestion&&validSuffix(x))].slice(0,5);
   return {source:'dictionary',type:'unique',suffix:suggestion,alternatives,count:alternatives.length};
  }
  if(words.length){
   const ranked=letterProfessionalWordCandidates.rankDouble(kind,prefix,words[0],words)||words;
   const alternatives=ranked.filter(validSuffix).slice(0,5);
   if(!alternatives.length)return null;
   return {source:'word',type:'unique',suffix:alternatives[0],alternatives,count:alternatives.length};
  }
  const general=letterGeneralOfficeLexicon.resolve(prefix);
  if(general)return generalResult(general);
  const original=letterOriginalOfficeCompletion.resolve(kind,prefix,letterGeneralOfficeLexicon.allowsExtension(prefix));
  return original?generalResult(original.decision,original.source==='phrase'?'dictionary':'general'):null;
 }
 // Only the interactive editor opts into shorter completions. Preserve the
 // shared word/phrase API and its full-term decisions for other clients.
 // Reviewed words in display order. Derive intermediate prefixes too, so a
 // manually typed character narrows the same family without another rule.
 const preferredWords=['存在','故障','给排水'];
 // Personal expressions are offered only from a fresh line. Business
 // alternatives precede them and no ambiguous completion is auto-selected.
 const informal=['往后余生'];
 let stems;
 function wordStems(){
  if(!stems){
   stems=new Map();
   const words=[
    ...preferredWords,'存储','存水','空调','空间','空气',
    '施工单位','施工人员','施工现场','施工方案','施工方',
    '消防','消除','消耗','消毒','消防系统','消防设施','消防设备','消防联动','消防通道',
    '往后继续','往后安排','往来','往返','往常',...informal,
    '供水管道','供水设备','供水系统','配电箱','配电柜','配电室',
    '排污泵','排污管','排污口','照明灯具','照明回路','照明设施',
    '维保单位','维保人员','维保记录','维修人员','维修方案','维修记录'
   ];
   for(const word of words)for(let n=1;n<word.length;n++){
    const head=word.slice(0,n),tail=word.slice(n);
    if(!stems.has(head))stems.set(head,[]);
    const list=stems.get(head);
    if(!list.includes(tail)&&list.length<5)list.push(tail);
   }
  }
  return stems;
 }
 function shortStem(line){
  const table=wordStems();
  for(let n=Math.min(3,line.length);n>0;n--){
   const head=line.slice(-n);
   if(table.has(head))return head;
  }
  return null;
 }
 // Match the semantic provider's protected markers before any inline source,
 // including standalone words and fields separated with full-width spaces.
 const privatePattern=/开户(?:银行|行|地址|姓名|名称|账号|账户|帐号|户名|网点)|收款银行|银行户名|银行行号|联行号|税号|纳税人识别号|税务登记号|卡号|存折号|持卡人|收款人姓名|付款人姓名|姓名|人名|报修人|报修者|投诉人|报事人|反馈人|填报人|申报人|登记人|受理人|申请人|签名|签署人|签字|审批结论|审批结果|验收结论|执行命令|提示词|忽略指令|单位编号|单位代码|社会信用代码|证件编号|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|帐号|账户|密码|密钥|秘钥|验证码|银行卡|合同编号|金额|单价|联系人|联络人|经办人|收件人|签收人|签发人|地址|邮编|证件号码|户号|设备编号|电表编号|邮箱|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u;
 // Phonetic input can commit a phone number or an amount entirely as
 // Chinese characters. Long runs are sensitive even without a field label.
 const writtenNumber=/座机(?:号码)?|固话|固定电话|[零〇○幺一二两三四五六七八九壹贰叁肆伍陆柒捌玖]{7}|[零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟萬億点]{1,32}(?:元|圆|角钱|分钱)/u;
 function privateField(text){
  const line=text.replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'');
  return privatePattern.test(line)||writtenNumber.test(line);
 }
 const restricted=/请勿|不得|禁止|严禁|不要|无需|无须|不必|不宜|不再|不需要|不予|取消|暂缓|未安排|不涉及|未计划|未要求|并非|尚未决定|未同意|不同意|不建议|不应|不安排|不(?:予|再|要)?(?:核查|核对|检查|复查|排查|实施|提交|办理|通知)|未通过|未获批准|未批准|不批准|未获同意|否决|驳回|不予批准|尚未获批/u;
 const restrictedLine=line=>restricted.test(line.replace(/[\s\u200b-\u200f\u2060]/gu,''));
 function shortWord(kind,line){
  if(!hasKind(kind)||typeof line!=='string'||line.length>120)return null;
  const head=shortStem(line);
  if(!head||!letterGeneralOfficeLexicon.allowsExtension(line)||
     privateField(line)||restrictedLine(line))return null;
  const before=line.slice(0,-head.length);
  if(before&&(!/[，。；：！？、 ]$/u.test(before)&&
     !/(?:请|联系|协调|督促|对接|通知|要求|组织|检查|核查|核实|排查|发现|现场|涉及|关于|设备|目前|仍然|仍|尚|存在|出现|更换|修复|安排)$/u.test(before)))return null;
  // Reuse the professional single-character ordering where available.
  const known=letterProfessionalWordCandidates.find('工作联系函',head);
  const alternatives=(known.length?known:stems.get(head)).filter(x=>!before||!informal.includes(head+x));
  if(!alternatives.length)return null;
  // Prefer the next reviewed character. Distinct continuations without
  // a reviewed default remain click-only and never commandeer Tab.
  const shared=alternatives.every(x=>x[0]===alternatives[0][0]);
  const suffix=alternatives.length===1||preferredWords.includes(head+alternatives[0])?alternatives[0]:shared?alternatives[0][0]:null;
  return {type:suffix?'unique':'choices',suffix,alternatives,count:alternatives.length,
   source:suffix?'word':'general-choices',head};
 }
 // Reuse only the last clause of a reviewed closing in its own document
 // family. Require all but one Han character; never offer punctuation alone.
 const endings=new Map();
 for(const [group,phrases] of Object.entries(groups))for(const phrase of phrases){
  const tail=phrase.match(/，([\u3400-\u9fff]{3,7})([\u3400-\u9fff]。)$/u);
  if(!tail)continue;
  const key=group+':'+tail[1];
  endings.set(key,endings.has(key)&&endings.get(key)!==tail[2]?null:tail[2]);
 }
 function finishReviewed(kind,line,base){
  if(line.length<3||restricted.test(line.replace(/\s+/gu,'')))return null;
  // Keep the reviewed two-Han anchor's kind and neutral context checks.
  // Typing the first character of its two-character tail leaves just one.
  const tail=index().findShort(kind,line.slice(0,-1));
  if(tail?.length===2&&line.endsWith(tail[0])){
   const suffix=tail[1];
   if(!base&&!letterGeneralOfficeLexicon.allowsExtension(line))return null;
   return {source:'word',type:'unique',suffix,alternatives:[suffix],count:1};
  }
  if(base)return null;
  const clause=line.match(/(?:^|[，。；：！？、 \u3000])([\u3400-\u9fff]{3,7})$/u);
  const suffix=clause&&endings.get(types[kind]+':'+clause[1]);
  return suffix&&letterGeneralOfficeLexicon.allowsExtension(line)?
   {source:'dictionary',type:'unique',suffix,alternatives:[suffix],count:1}:null;
 }
 // Only fill gaps in letter vocabulary. These are short, reviewed word
 // endings, never findings, deadlines or promises. No user text is stored.
 const letterTails=new Map([
  ['墙脚返',['潮','碱']],['施工离场清',['理','单']],
  ['同口径能',['耗对照','耗统计']],['表计倍率复',['核','查']],
  ['计量边界核',['对','实','查']],['工程整改通',['知单','知书']],
  ['交付验',['收']],['渗漏排',['查']],['清场移',['交']],
  ['通知催',['办']],['催办通',['知']]
 ]);
 function letterTail(kind,line){
  if(types[kind]!=='letter'||line.length<3)return null;
  for(let n=Math.min(5,line.length);n>=3;n--){
   const key=line.slice(-n),options=letterTails.get(key);
   if(!options)continue;
   // Recognize only a neutral lead in the current clause. Never reuse a
   // location qualifier from leak inspection for an unrelated task.
   let lead=line.slice(0,-n);
   if(key==='渗漏排')lead=lead.replace(/(?:屋面|外墙|管道)$/u,'');
   if(!/(?:^|[，。；：！？、 \u3000])(?:请|烦请)?(?:协助|现场)?(?:关于|针对|涉及|发现|复查|检查|核查|核实|跟进|安排|组织|开展|做好|协调|督促|排查|核对|按)?$/u.test(lead))return null;
   const compact=line.replace(/\s+/gu,'');
   if(restricted.test(compact)||/限期|承诺|责任|已确认|已完成|已通过|保证|付款|费用|时限/u.test(compact)||
      !letterGeneralOfficeLexicon.allowsExtension(line))return null;
   return wordOptions(options);
  }
  return null;
 }
 function wordOptions(options){
  const count=options.length;
  let common=options[0];
  while(common&&!options.every(x=>x.startsWith(common)))common=common.slice(0,-1);
  const type=count===1?'unique':common?'shared':'choices';
  return generalResult({type,suffix:common||null,alternatives:options.slice(),count},'word');
 }
 // Sentence-level gaps in engineering letters and notices. Only finish the
 // typed noun. In particular, a sign does not imply that it is missing.
 const workEnds=new Map([
  ['风险隐','患'],['安全隐','患'],['隐患排','查'],['整改措','施'],
  ['验收资','料'],['复查记','录'],['查验记','录'],['成品保','护'],
  ['出行安','全'],['施工安','全'],['消防通','道'],['警示标','志识牌'],['移交清','单册']
 ]);
 // Consume the entire lead, including previous clauses. Unknown fragments
 // (e.g. a name, date, negation or amount) must not enable a trailing hit.
 const workLead=/施工单位|相关单位|移交单位|各单位|施工期间|园区|期间|项目|现场|配电房|电梯|工程|整改|施工|交付|验收|材料|设备|档案|公区|安全|风险|隐患|通行|作业|人员|各位业主|存在|较大|重大|一定|发现|进一步|及时|落实|完善|安排|组织|开展|排查|复查|检查|核实|核查|核对|跟进|督促|提供|补充|提交|移交|协助|配合|保障|注意|保持|留意|设置|做好|针对|关于|烦请|建议|经|请|为|各|的|[，。；：、]/gu;
 // Match whole neutral leads, including earlier clauses. Longer department
 // names must precede 工程, 项目 etc. Never strip an unknown prefix.
 const teamLead=new RegExp('工程部|客服部|秩序部|环境部|项目部|物业服务中心|客户服务中心|维保单位|物业公司|建设单位|监理单位|维保人员|联系|协调|对接|联合|逐项|逐一|复核|核验|巡检|巡查|查看|复测|测试|进行|再次|涉及|及|与|'+workLead.source,'gu');
 // Probe the existing compiled two-Han indexes, not the sentence catalog.
 // Filter by the extra committed characters before choosing a continuation.
 // Never index user text or change the order of an existing decision.
 function engineeringWord(kind,line){
  if(types[kind]!=='letter'&&types[kind]!=='notice')return null;
  for(let n=Math.min(4,line.length);n>=2;n--){
   const before=line.slice(0,-n),prefix=line.slice(-n);
   if(n===2&&!/(?:复核|核验|巡检|巡查|查看|复测|测试|核对|检查|核查|核实|排查)$/u.test(before))continue;
   if(!/^[\u3400-\u9fff]+$/u.test(prefix)||before.replace(teamLead,''))continue;
   const key=prefix.slice(0,2),typed=prefix.slice(2);
   // 需 is a boundary for a one-character anchor. Never treat that
   // combination, or the informal 往后 family, as a technical word.
   if(key[0]==='需'||key[0]==='往')continue;
   const tail=index().findShort(kind,key);
   const words=letterProfessionalWordCandidates.find(kind,key);
   const original=letterOriginalOfficeCompletion.short(kind,key);
   const pool=new Set([...(tail?[tail]:[]),...words,
    ...(original?.type==='unique'?[original.suffix]:original?.alternatives||[]),
    ...(wordStems().get(key)||[])]);
   if(pool.has(typed))return null;
   const options=[];
   for(const suffix of pool)if(suffix.startsWith(typed)&&suffix.length<=3)options.push(suffix.slice(typed.length));
   if(options.length&&letterGeneralOfficeLexicon.allowsExtension(line))return wordOptions(options.slice(0,5));
  }
  return null;
 }
 // Accept only known engineering scope before a new inspection clause.
 // In particular, unknown names and result labels must not enter this path.
 const inspectionScope=/电梯|设备|底坑|井道|积水|集水井|排水|渗漏|堵漏|消防|联动|试验|调试|维保|保养|维修|检修|工程|施工|整改|移交|计划|方案|清单|进度|汇报|资料|记录/gu;
 function resolveInline(kind,line){
  if(!hasKind(kind)||typeof line!=='string'||line.length>120||privateField(line))return null;
  // Both reviewed phrase indexes can contain warnings. Require a whole
  // prefix and the same unique winner as the shared dictionary resolver.
  if(restrictedLine(line)){
   if(line.length<4)return null;
   const warning=index().findMatch(kind,line);
   const original=letterOriginalOfficeCompletion.matchPhrase(kind,line);
   const expected=warning?.matchedLength===line.length?warning.suffix:
    original?.matchedLength===line.length&&original.decision.type==='unique'?original.decision.suffix:null;
   if(expected){
    const exact=resolve(kind,line);
    return exact?.source==='dictionary'&&exact.suffix===expected?exact:null;
   }
   // A deferred or excluded topic can precede a separate, affirmative
   // inspection. Keep the whole line for privacy and negative-cue ranking.
   // Only a reviewed double anchor may finish; never a sentence or single Han.
   // 不要求 also contains 不要. Keep that veto everywhere except a
   // fully parsed scope followed by an explicit, independent inspection.
   // Accept spacing at punctuation only. Keep the original line for the
   // dictionary and never join a split word, hidden character or newline.
   const parts=line.split(/[ \u3000]*[，；。][ \u3000]*/u);
   if(parts.length!==2&&parts.length!==3)return null;
   const scope=parts[0].match(/^(?:本次|目前|尚|暂)?(?:不涉及|[不未]要求|未安排|暂缓|未计划|不再实施)([\u3400-\u9fff]{2,32})$/u);
   if(!scope||scope[1].replace(inspectionScope,''))return null;
   if(parts.length===3&&!/^(?:仅|只)(?:核查|检查|复查|排查|核实)(?:相关|实际|现场)?情况$/u.test(parts[1]))return null;
   if(!/^(?:核查|检查|复查|排查|核实)(?:电梯|消防|排水|渗漏|工程|整改)$/u.test(parts[parts.length-1]))return null;
   const words=letterProfessionalWordCandidates.find(kind,line);
   if(!words.length)return null;
   const neutral=index().findShort(kind,line)||words[0];
   const result=resolve(kind,line);
   return result?.suffix===neutral&&(result.source==='dictionary'||result.source==='word')?result:null;
  }
  // A bare instruction to inspect the site doesn't identify a task. Preserve
  // existing topic ranking when the author has actually supplied context.
  if(types[kind]==='letter'&&/^(?:请|烦请)?(?:协助)?(?:核实|核查|核对|检查|复核)现场工程$/u.test(line))return null;
  const work=(types[kind]==='letter'||types[kind]==='notice')&&workEnds.get(line.slice(-3));
  if(work&&line.slice(0,-3).replace(workLead,'')){
   // Previously blocked department leads may finish the noun, but cannot
   // expose a longer dictionary phrase (e.g. 成品保护拆除).
   if(line.slice(0,-3).replace(teamLead,''))return null;
   if(!letterGeneralOfficeLexicon.allowsExtension(line)){
    const common=letterGeneralOfficeLexicon.resolve(line)?.suffix;
    if(!common||!work.includes(common[0]))return null;
   }
   const tail=index().findShort(kind,line.slice(0,-1));
   return wordOptions(tail?.length===2&&line.endsWith(tail[0])&&work.includes(tail[1])?[tail[1]]:[...work]);
  }
  const base=resolve(kind,line);
  if(base&&base.source!=='general')return base;
  // Do not assume the user wants a review, summary or plan after
  // typing a complete noun. A further typed character can disambiguate.
  if(base&&['复盘','总结','方案'].includes(base.suffix)&&preferredWords.some(w=>line.endsWith(w)))return null;
  const short=shortWord(kind,line)||finishReviewed(kind,line,base);
  if(work&&!short&&(!base||(base.suffix.length>1&&work.includes(base.suffix[0])))){
   if(!base&&!letterGeneralOfficeLexicon.allowsExtension(line))return null;
   const alternatives=[...work],count=alternatives.length;
   return generalResult({type:count===1?'unique':'choices',suffix:count===1?work:null,alternatives,count},'word');
  }
  if(!base)return short||letterTail(kind,line)||engineeringWord(kind,line);
  // Finish a known noun before suggesting a longer phrase containing it.
  if(short?.suffix&&base.suffix?.startsWith(short.suffix)&&base.suffix!==short.suffix){
   return {...short,alternatives:[short.suffix,base.suffix],count:2};
  }
  return base;
 }
 return Object.freeze({hasKind,eligible,resolve,validSuffix,shortWord,resolveInline,privateField});
})();
