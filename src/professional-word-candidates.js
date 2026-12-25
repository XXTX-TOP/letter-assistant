// Versioned, manually reviewed engineering word candidates (64 single-Han anchors).
// Not a general IME:
// standalone short committed prefixes or a bounded neutral domain boundary.
// All entries are public vocabulary only; rank is explicit, not a probability.
const letterProfessionalWordCandidates=(()=>{
 let runtime=null;
 const active=()=>runtime||(runtime=initialize());
 function initialize(){
 const kinds=new Set(['工作联系函','协调函','整改函','整改通知书','项目请示','工作报告','专题报告']);
 const none=Object.freeze([]);
 const one=Object.freeze({
  '消':['防','除','耗','毒'],
  '渗':['漏','漏水','水','透'],
  '排':['水','查','污','风'],
  '电':['梯','气','源','缆','表'],
  '水':['表','泵','管','井','位'],
  '验':['收','证','算'],
  '整':['改','理','修'],
  '核':['实','查','对','验'],
  '修':['复','缮','改','理'],
  '通':['风','道','行','电','知'],
  '工':['程','作','序','期','艺'],
  '给':['水','排水','予'],
  '供':['电','水','配电','暖','应'],
  '配':['电','套','置','合'],
  '门':['窗','禁','锁','框','扇'],
  '窗':['户','框','扇','台','边'],
  '墙':['体','面','砖','板'],
  '地':['坪','面','下','漏'],
  '屋':['面','顶','檐'],
  '防':['水','火','护','冻','堵'],
  '漏':['水','电','点','项'],
  '泵':['房','站','组','体'],
  '井':['道','盖','壁'],
  '阀':['门','组','体','位'],
  '管':['道','线','井','理','网'],
  '强':['电','度','制'],
  '弱':['电','电井','电系统'],
  '监':['控','测','理','督'],
  '控':['制','制柜','制器'],
  '装':['修','饰','置','配'],
  '设':['备','施','计','置'],
  '施':['工','工方','工单位','工方案'],
  '收':['尾','口','房','集','悉'],
  '移':['交','位','除','动'],
  '交':['付','接','底'],
  '清':['理','单','洗','运','点'],
  '查':['验','明','阅','看'],
  '复':['查','核','验','测','位'],
  '检':['查','修','验','测','定'],
  '报':['告','修','备','送'],
  '请':['协助','核实','确认','配合','示'],
  '建':['议','设','筑','档'],
  '议':['题','程'],
  '协':['调','助','商','同'],
  '调':['试','整','度','节'],
  '问':['题','询'],
  '处':['理','置'],
  '安':['全','装','排','置'],
  '风':['险','机','管','口','量'],
  '改':['造','善','进','动','正'],
  '保':['温','护','修','养','洁'],
  '温':['度','控','差'],
  '机':['房','械','电','组','柜'],
  '房':['屋','间','修','门'],
  '燃':['气','烧','料'],
  '雨':['水','棚'],
  '污':['水','染','物'],
  '玻':['璃','璃门','璃窗'],
  '砂':['浆','石','砾'],
  '石':['材','膏','板'],
  '线':['路','缆','槽','管'],
  '热':['水','源','量','交换'],
  '冷':['凝','却','水','媒'],
  '湿':['度','区','润']
 });
 const two=Object.freeze({
  '消防':['系统','设施','设备','联动','通道'],
  '渗漏':['水','点','处理','检测'],
  '排水':['管道','系统','立管','设施'],
  '电梯':['维保','调试','设备','机房','底坑'],
  '整改':['方案','计划','措施','进度'],
  '工程':['整改','验收','移交','进度','资料']
 });
 for(const row of [...Object.values(one),...Object.values(two)])Object.freeze(row);
 // Only explicit, local, already committed topic cues can reorder reviewed
 // word alternatives. Competing cues preserve the original order. Nothing
 // new is generated; there is no model, document scan, or inferred fact.
 const topicRules=Object.freeze({
  '渗':[['漏水',/积水|漏水|降雨|地下水|顶板漏水/]],
  '水':[['泵',/集水井|泵房|排水泵|水泵/],['表',/抄表|计量|水费|水电过户/],['管',/给排水管|管道接口|管网/]],
  '门':[['禁',/读卡|访客通行|门禁系统|通行权限/],['窗',/门窗工程|窗框|玻璃密封|门窗安装/],['锁',/锁具|锁芯/]],
  '控':[['制器',/传感器|温控模块|控制模块/],['制柜',/电控柜|配电柜|箱柜/]],
  '收':[['口',/饰面|贴砖|门窗安装|墙砖/],['尾',/收尾计划|结项|完工/]],
  '交':[['接',/值班|值守|岗位轮换|班组轮换/],['付',/交房|业主入住|业主收房/],['底',/技术交底|施工图纸|安全交底/]],
  '检':[['修',/故障|维保|维修/],['验',/检验报告|送样|材料质量/],['测',/检测仪|检测报告|性能测试/]],
  '报':[['修',/维修工单|设备故障|故障工单|报修记录/],['告',/汇报材料|工作总结|情况报告/],['备',/事前备案|报备流程/]],
  '风':[['机',/排烟|通风机|送风系统|风机房/],['险',/安全隐患|风险排查|风险评估/],['管',/风管|通风管道/]],
  '保':[['修',/质保|保修期|售后维修/],['温',/节能|保温|外墙结露/],['养',/维保计划|保养记录/],['洁',/清洁|环境卫生/]],
  '房':[['修',/户内维修|返修记录|房修工单/],['屋',/房屋使用|房屋质量/]]
 });
 // The same evidence rule is useful when the two-character engineering
 // dictionary has a legitimate default, but explicit domain context supports
 // a different existing choice. Only the six already-reviewed pools qualify.
 const doubleTopicRules=Object.freeze({
  '电梯':[
   ['维保',/维护保养|例行保养|预防性保养|保养(?:周期|计划|工单|记录)|维保(?:计划|记录|周期|合同)|润滑/gu,/保养|维保|维护|检修|维修|巡检|润滑/gu],
   ['调试',/平层(?:偏差|精度)?|运行参数|门机参数|门机|试运行|联调|调试记录|调试方案|参数设置|校准/gu,/调试|参数|校准|门机|平层|联调|试运行/gu],
   ['设备',/资产清册|型号规格|设备(?:清单|移交|台账|铭牌)|零部件|备件清单/gu,/型号|规格|清册|铭牌|零部件|备件|设备清单|设备台账/gu],
   ['机房',/曳引机房|机房(?:通风|温度|照明|门锁|地面|卫生)?/gu,/机房|曳引装置|控制柜/gu],
   ['底坑',/井道(?:最下部|最低处|底部|下端|下部)|井底(?:积水)?|底坑(?:积水|爬梯|缓冲器)?|坑底|缓冲器/gu,/底坑|井底|坑底|缓冲器|积水|排水/gu],
   ['井道',/井道(?:照明|构件|安装|检修)?|导轨|层站|井壁/gu,/井道|导轨|层站|井壁/gu]
  ],
  '消防':[
   ['系统',/火灾报警系统|消防主机|主机系统|供水系统|系统(?:调试|功能)/gu,/报警主机|消防主机|系统功能|系统调试|供水系统/gu],
   ['设施',/消防设施|设施(?:清单|巡查|台账)|消火栓|喷淋末端/gu,/设施|消火栓|喷淋|末端/gu],
   ['设备',/消防设备|设备(?:台账|铭牌|清单)|器材台账|灭火器/gu,/设备清单|设备台账|器材|灭火器|铭牌/gu],
   ['联动',/消防联动系统|联动(?:逻辑|控制|试验|测试)?|联锁|信号反馈/gu,/联动|联锁|动作逻辑|信号反馈|联合测试/gu],
   ['通道',/疏散(?:路线|路径|通道|走道)|安全出口|逃生通道|通道堵塞/gu,/疏散|通道|出口|逃生/gu]
  ],
  '排水':[
   ['管道',/管道(?:接口|堵塞)|管径|支管|管网接驳/gu,/接口|接头|管径|支管|管道|管网/gu],
   ['系统',/集水井|泵组|污水泵|污水提升|自动抽排|泵站|汇水(?:与|和)?排放|汇水流程|排放流程/gu,/集水井|污水泵|泵组|泵站|汇水|排放流程|自动排水/gu],
   ['立管',/排水立管|立管(?:接口|接头|位置)?|竖向(?:排水|管线)|竖管/gu,/立管|竖管|竖向/gu],
   ['设施',/排水设施|设施清单|沟渠|地漏格栅|排水沟/gu,/设施|地漏|沟渠|排水沟/gu]
  ],
  '渗漏':[
   ['水',/水迹|湿痕|滴水|积水|水印|返潮/gu,/水迹|湿痕|潮湿|水珠|滴水|积水|返潮/gu],
   ['点',/漏点|点位定位|具体点位|定位检查/gu,/漏点|点位|定位|渗漏部位/gu],
   ['处理',/堵漏(?:方案|措施)|止漏(?:方案|维修)|封堵措施|修复方案|漏水修复|修补措施|防水恢复/gu,/修复|封堵|堵漏|止漏|修补|治理|整治/gu],
   ['检测',/检测报告|试验检测|淋水试验|红外检测|渗漏检测|测漏|试验仪器|检测仪器/gu,/检测|试验|测试|红外|测漏/gu]
  ],
  '整改':[
   ['方案',/修复方法|施工方案|技术方案|整改方案|处理方案|修复路径|施工工法|技术路径|施工做法|修复工法/gu,/方案|修复方法|做法|工法|技术路径/gu],
   ['计划',/时间表|排期|计划安排|计划节点|整改计划|完成期限|分阶段(?:完成|安排)|时间安排|完成日期/gu,/时间表|排期|计划|节点|期限|完成日期|分阶段/gu],
   ['措施',/防范办法|防护措施|安全措施|整改办法|处理措施/gu,/措施|办法|防范|防护/gu],
   ['进度',/完成比例|进度汇报|已完成|未完成|销项进展|整改进度|完成率/gu,/进度|比例|完成率|已完成|未完成|销项/gu]
  ],
  '工程':[
   ['整改',/质量缺陷|工程问题|缺陷清单|整改事项|返修问题/gu,/质量缺陷|工程问题|缺陷|整改|返修/gu],
   ['验收',/竣工验收|联合验收|承接查验|验收标准|复验/gu,/验收|查验|复验/gu],
   ['移交',/移交清单|交接台账|资产移交|移交资料|移交手续|接收记录/gu,/移交|交接|接收记录/gu],
   ['进度',/工期节点|施工进度|施工计划|工期安排|工程进展/gu,/工期|施工进度|施工计划|工程进展/gu],
   ['资料',/归档资料|技术档案|竣工资料|资料清单|图纸资料|归档图纸|竣工文件|验收资料/gu,/资料|图纸|档案|归档|竣工文件/gu]
  ]
 });
 // Explicit negative wording is not a positive signal. Since a small
 // deterministic ranker cannot reliably scope arbitrary Chinese negation,
 // keep the old default instead of interpreting it as affirmative evidence.
 // General action negation, including ordinary office paraphrases. Do not
 // treat every 未 as denial: 尚未完成/暂未完成 are progress states, not a
 // rejection of the topic. This only cancels optional double-word ranking.
 const negativeCue=/(?:暂无|尚无|并无|没有|暂缓|取消|停止安排|暂停开展|不再|不予|不必|不宜|不得|无需|无须|不需|并非|不是|而非|排除|(?:暂|尚|并|还)?(?:不|未)(?:涉及|要求|安排|计划|准备|启动|开展|进行|实施|执行|考虑|包含|包括|纳入|属于|建议|组织|做|采用|使用|保养|维保|维护|维修|检修|调试|安装|更换|处理|核查|检查|检测|验收|移交|交接))/u;
 // A declared parallel multi-item clause with an explicit all-items marker
 // does not tell us which item the next term refers to. Only allow ranking
 // when every conjunct independently carries evidence for the same topic.
 // A plain compound (井道底部、立管接口等) without such a parallel construction
 // is unaffected, and same-topic lists are not treated as different themes.
 function allowsParallel(recent,rules,preferred){
  const topic=rules.find(row=>row[0]===preferred);
  if(!topic)return false;
  for(const clause of recent.split(/[，。；：！？]/u)){
   const before=clause.match(/^(.+?)(?:均需|均待|均应|均要|均须|都需|都要|分别|一并)/u)?.[1];
   const after=clause.match(/^(?:分别|一并)(.+)$/u)?.[1];
   const subject=before||after;
   if(!subject)continue;
   const parts=subject.split(/(?:以及|及|与|和|并|、)/u).map(x=>x.trim()).filter(Boolean);
   if(parts.length<2)continue;
   if(parts.some(part=>![topic[1],topic[2]].some(pattern=>!part.matchAll(pattern).next().done)))return false;
  }
  return true;
 }
 function evidenceRank(key,before,options){
  const rules=doubleTopicRules[key];
  if(!rules||!before)return options;
  const recent=before.slice(-80);
  if(negativeCue.test(recent))return options;
  const hits=[];
  for(const [suffix,strong,weak] of rules){
   if(!options.includes(suffix))continue;
   for(const [pattern,isStrong] of [[strong,true],[weak,false]])
    for(const match of recent.matchAll(pattern)){
     if(hits.length>=64)return options; // pathological repetition: abstain from reordering
     hits.push({suffix,strong:isStrong,from:match.index,to:match.index+match[0].length});
    }
  }
  // A longer strong compound can subsume a shorter label from another
  // candidate (井道下部 includes 井道, but is one bottom-pit concept).
  // Non-overlapping independent themes are always treated as conflicts;
  // weak cues may cancel a promotion, never create one.
  const active=hits.filter(h=>!hits.some(other=>other.strong&&other.suffix!==h.suffix&&
   other.from<=h.from&&other.to>=h.to&&(other.from<h.from||other.to>h.to)));
  const strongTopics=new Set(active.filter(h=>h.strong).map(h=>h.suffix));
  if(strongTopics.size!==1)return options;
  const preferred=strongTopics.values().next().value;
  if(active.some(h=>h.suffix!==preferred)||preferred===options[0]||!allowsParallel(recent,rules,preferred))return options;
  return Object.freeze([preferred,...options.filter(x=>x!==preferred)]);
 }
 function orderByTopic(key,before,options,ruleSet=topicRules){
  const rules=ruleSet[key];
  if(!rules||!before)return options;
  const recent=before.slice(-80);
  let preferred=null;
  for(const [suffix,pattern] of rules){
   if(!options.includes(suffix)||!pattern.test(recent))continue;
   if(preferred!==null&&preferred!==suffix)return options;
   preferred=suffix;
  }
  return preferred!==null&&preferred!==options[0]?Object.freeze([preferred,...options.filter(x=>x!==preferred)]):options;
 }
 const safe=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
 const boundary=/[，。；：！？、（）《》“”‘’…— \u3000]$/u;
 const neutral=/(?:发现|存在|疑似|未见|排查|核实|处理|检查|核查|复查|观察|出现|协调|涉及|关于|针对|现场|组织|防止|需)$/u;
 const sensitive=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|账户|密码|密钥|金额|单价|银行卡|合同编号|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u;
 function atBoundary(before){return !before||boundary.test(before)||neutral.test(before)}
 function find(kind,line){
  if(!kinds.has(kind)||typeof line!=='string'||line.length>120||!safe.test(line)||sensitive.test(line))return none;
  // 检查门 is a completed standards term as well as a plausible beginning
  // of 检查门窗. Without further user input, abstain rather than append 窗.
  if(line.endsWith('检查门'))return none;
  for(const [len,table] of [[2,two],[1,one]]){
   if(line.length<len)continue;const key=line.slice(-len);
   const before=line.slice(0,-len);
   if(Object.prototype.hasOwnProperty.call(table,key)&&atBoundary(before))return len===1?orderByTopic(key,before,table[key]):table[key];
  }
  return none;
 }
 // Return null unless a clear cue promotes an existing choice. The complete
 // pool includes the dictionary default even when six choices exist; the
 // user-visible result is still bounded to at most five by the controller.
 function rankDouble(kind,line,primary,alternatives){
  if(!kinds.has(kind)||typeof line!=='string'||line.length>120||!safe.test(line)||sensitive.test(line)||
     typeof primary!=='string'||!Array.isArray(alternatives)||alternatives.length>5)return null;
  const key=line.slice(-2),before=line.slice(0,-2),reviewed=two[key];
  if(!Object.prototype.hasOwnProperty.call(two,key)||!reviewed||!atBoundary(before)||!before||
     alternatives.some(x=>!reviewed.includes(x)))return null;
  const pool=[primary,...alternatives.filter(x=>x!==primary)];
  const ordered=evidenceRank(key,before,pool);
  return ordered===pool?null:Object.freeze(ordered.slice(0,5));
 }
 // Conservative first rollout: only coherent public engineering families,
 // only the exact standalone/neutral anchor, never contextual or double-Han
 // promotions. IDs are derived from fixed public word pairs, not input text.
 const learningAnchors=Object.freeze(['水','电','门','窗','墙','管','阀','泵','井','线']);
 const ids=new Map();
 function publicId(anchor,suffix){
  let h=2166136261;
  for(const ch of anchor+'|'+suffix){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)}
  return 'w'+(h>>>0).toString(16).padStart(8,'0');
 }
 for(const anchor of learningAnchors)for(const suffix of one[anchor]){
  const id=publicId(anchor,suffix);if(ids.has(id))throw Error('public candidate ID collision');ids.set(id,true);
 }
 const learningIds=Object.freeze([...ids.keys()]);
 function learningRows(kind,line,options){
  if(typeof line!=='string'||!Array.isArray(options)||options.length<2||options.length>5||new Set(options).size!==options.length)return null;
  const anchor=line.slice(-1),before=line.slice(0,-1);
  if(!learningAnchors.includes(anchor)||!['','关于','需','检查','核实','排查','现场检查'].includes(before))return null;
  const actual=find(kind,line);
  if(!actual.length||actual.length!==options.length||actual[0]!==options[0]||options.some(x=>!actual.includes(x)))return null;
  return Object.freeze(options.map(suffix=>Object.freeze({suffix,id:publicId(anchor,suffix)})));
 }
 return Object.freeze({find,rankDouble,learningRows,learningIds});
 }
 return Object.freeze({find:(...args)=>active().find(...args),rankDouble:(...args)=>active().rankDouble(...args),
  learningRows:(...args)=>active().learningRows(...args),get learningIds(){return active().learningIds;}});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterProfessionalWordCandidates;
