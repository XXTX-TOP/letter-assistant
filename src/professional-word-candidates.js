// Versioned, manually reviewed engineering word candidates (64 single-Han anchors).
// Not a general IME:
// standalone short committed prefixes or a bounded neutral domain boundary.
// All entries are public vocabulary only; rank is explicit, not a probability.
const letterProfessionalWordCandidates=(()=>{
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
   ['维保',/维护保养|保养周期|保养计划|维保计划|维保记录|维保周期|维保合同|例行保养|润滑/],
   ['调试',/平层|运行参数|门机|试运行|联调|调试记录|调试方案|参数设置/],
   ['设备',/设备清单|设备移交|设备台账|零部件|设备铭牌/],
   ['机房',/机房|曳引机房/],
   ['底坑',/底坑|井底积水|缓冲器|底坑爬梯/],
   ['井道',/井道|导轨|层站|井壁/]
  ],
  '消防':[
   ['系统',/系统调试|系统功能|主机系统|消防主机|火灾报警系统|供水系统/],
   ['设施',/设施清单|设施巡查|消防设施|设施台账|消火栓|喷淋末端/],
   ['设备',/设备台账|器材台账|灭火器|设备铭牌|设备清单/],
   ['联动',/联动|联锁|信号反馈/],
   ['通道',/疏散路线|疏散通道|安全出口|疏散走道|逃生通道|通道堵塞/]
  ],
  '排水':[
   ['管道',/管道接口|管道堵塞|管径|支管|管网接驳/],
   ['系统',/集水井|泵组|污水泵|污水提升|自动抽排|泵站/],
   ['立管',/立管|竖向排水|竖管/],
   ['设施',/设施清单|排水设施|沟渠|地漏格栅|排水沟/]
  ],
  '渗漏':[
   ['水',/水迹|湿痕|滴水|积水|水印|返潮/],
   ['点',/漏点|点位定位|具体点位|定位检查/],
   ['处理',/堵漏方案|止漏方案|封堵措施|修复方案|漏水修复|修补措施/],
   ['检测',/检测报告|试验检测|淋水试验|红外检测|渗漏检测|测漏/]
  ],
  '整改':[
   ['方案',/修复方法|施工方案|技术方案|整改方案|处理方案|修复路径/],
   ['计划',/时间表|排期|计划安排|计划节点|整改计划|完成期限/],
   ['措施',/防范办法|防护措施|安全措施|整改办法|处理措施/],
   ['进度',/完成比例|进度汇报|已完成|未完成|销项进展|整改进度/]
  ],
  '工程':[
   ['整改',/质量缺陷|工程问题|缺陷清单|整改事项|返修问题/],
   ['验收',/竣工验收|联合验收|承接查验|验收标准|复验/],
   ['移交',/移交清单|交接台账|资产移交|移交资料|移交手续/],
   ['进度',/工期节点|施工进度|施工计划|工期安排|工程进展/],
   ['资料',/归档资料|技术档案|竣工资料|资料清单|图纸资料/]
  ]
 });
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
  const ordered=orderByTopic(key,before,pool,doubleTopicRules);
  return ordered===pool?null:Object.freeze(ordered.slice(0,5));
 }
 return Object.freeze({find,rankDouble});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterProfessionalWordCandidates;
