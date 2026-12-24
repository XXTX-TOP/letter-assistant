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
 function orderByTopic(key,before,options){
  const rules=topicRules[key];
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
 const sensitive=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|密码|密钥|金额|单价|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u;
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
 return Object.freeze({find,learningRows,learningIds});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterProfessionalWordCandidates;
