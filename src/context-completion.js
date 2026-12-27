// On-device continuations for a committed edit. Nothing survives between
// calls except the public vocabulary below. Never interpolate draft text.
const letterContextCompletion=(()=>{
 'use strict';
 // Topic cues may occur in a title, a previous paragraph or the current
 // clause. Prefer concrete details over "整改" and other generic actions.
 // Each entry has a task, an alternative, a follow-up and a notice to readers.
 const topics=[
  [/计量|抄表|表计|电表倍率|水表读数|电表读数|能耗统计|计费口径|分项用量|读数差异/,
   '复核表计倍率和计量口径','核对原始读数和分项用量','反馈计量差异及复核结果','请配合工作人员核对表计读数。'],
  [/消杀|灭蚊|灭鼠|除四害|病媒|药剂喷洒|喷药|虫害防治/,
   '核实消杀范围和作业时间','落实消杀作业防护措施','反馈现场消杀记录','请避开消杀作业区域，注意现场防护。'],
  [/资料移交|移交资料|移交清单|竣工图纸?|竣工资料|归档清单|档案移交|交接清单|图纸目录/,
   '核对竣工图纸和移交清单','补齐尚未移交的资料','明确资料移交和归档安排','请提前备齐相关资料，配合办理交接手续。'],
  [/隐患|不安全|高空坠|脱落风险|坠落|防护缺失|危险源|安全风险|安全防护|安全事故|安全问题/,
   '组织现场复查','排查安全隐患','反馈整改措施和复查安排','请注意安全，远离作业区域。'],
  [/漏水|漏点|渗漏|渗水|渗湿|返潮|洇水|水渍|水迹|滴水|防水|闭水|淋水|漏雨|渗雨/,
   '排查渗漏原因','核实渗水部位及影响范围','提供维修方案和复查安排','请留意室内有无渗水迹象。'],
  [/排水|堵塞|积水|倒灌|雨水口|雨水井|污水|排污|疏浚|疏通|淤积|地漏|下水道|排涝/,
   '检查排水设施','排查管网堵塞情况','反馈疏通及清理安排','请绕开积水路段，注意通行安全。'],
  [/电梯|扶梯|轿厢|层门|困人|梯控|平层|梯门/,
   '安排电梯维保人员到场检查','核查电梯运行情况','提供电梯检修记录和处理方案','请改乘其他电梯，注意出行安全。'],
  [/停水|断水|供水|用水|水压|水泵|二次加压|水质|水箱|水表|阀门|水管|给水|爆管/,
   '核实供水受影响范围','检查供水管网和设备','反馈供水恢复安排','请提前做好储水准备。'],
  [/停电|断电|供电|配电|用电|跳闸|电气|空开|变压器|电缆|电表|发电机|电压|电箱/,
   '排查供配电设备','核实停电范围和影响','反馈供电保障措施','请提前做好停电准备，妥善安排用电。'],
  [/疏散|消防通道|消防车道|应急通道|通道占用|安全出口|堵占|占道/,
   '清理通道内的障碍物','核查疏散通道的通行条件','反馈通道清理情况','请保持通道畅通，勿堆放杂物。'],
  [/消防|喷淋|消火栓|烟感|灭火|火灾|防火|报警主机|联动测试|排烟|消防泵/,
   '排查消防设施运行情况','核查消防系统联动功能','提供消防设施检测记录','请配合消防检查，保持疏散通道畅通。'],
  [/车位|车库|车辆|停车|泊车|临停|挪车|车道|道闸|车行|交通|出入口|绕行|通行受阻/,
   '核实车辆通行条件','完善现场交通引导措施','明确车辆分流和停放安排','请按现场指引通行，提前规划出行路线。'],
  [/照明|路灯|灯具|灯光|感应灯|应急灯|声控灯|灯带|庭院灯/,
   '排查照明线路及灯具','安排人员检修照明设施','反馈照明设施维修进度','请注意夜间通行安全。'],
  [/监控|摄像|门禁|对讲|弱电|安防|网络设备|读卡器|人脸识别|智能化/,
   '检查相关设备和线路','安排弱电专业人员到场排查','反馈设备调试及复测情况','请按现场指引有序出入。'],
  [/异响|振动|噪音|噪声|扰民|震动|隔音|声响/,
   '现场排查噪声来源','核实噪声影响范围','提出降噪措施和处理计划','请合理安排作业时间，尽量降低噪声影响。'],
  [/空调|新风|通风|制冷|暖通|排风|风机|冷却塔|供暖/,
   '检查设备运行参数','排查通风系统及相关设备','提供设备检修和调试记录','请注意设备检修期间的使用安排。'],
  [/外墙|幕墙|墙面|涂料|瓷砖|空鼓|开裂|裂缝|起皮|脱落|饰面|剥落|破损/,
   '核查破损部位及影响范围','检查相关部位的牢固性','提出修复方案和防护措施','请远离围挡区域，注意通行安全。'],
  [/移交|交接|竣工|图纸|归档|技术资料|资料缺|缺少资料|漏项|补齐资料|资料不全|档案/,
   '核对移交清单','补齐相关资料并办理移交','明确资料补交时间和交接方式','请按清单准备相关资料。'],
  [/验收|交付|承接查验|查验|收房|交房|复验|验房|交楼|集中交付/,
   '组织现场查验','逐项核对查验问题清单','明确整改及复验安排','请提前备齐相关资料，按预约时间办理。'],
  [/能耗|耗能|用量|读数|抄表|倍率|电耗|水耗|分摊|计量|能效|节能/,
   '复核原始读数和计量口径','核对同期能耗数据','说明用量变化原因','请合理使用水电，注意节约能源。'],
  [/预算|报价|结算|核算|工程量|清单计价|造价|成本|费用|发票|合同价|付款申请|询价/,
   '核对工程量及计价依据','补充费用明细和相关凭证','说明费用测算口径','请留意相关费用说明。'],
  [/保洁|清洁|清扫|垃圾|杂物|卫生|积尘|消杀|蚊虫|有害生物|异味|污染|除臭/,
   '安排人员开展现场清理','核实保洁范围和频次','反馈清理及后续巡查安排','请配合现场清理，保持公共区域整洁。'],
  [/绿化|树木|苗木|树枝|草坪|枯枝|绿植|植被|修剪|补栽|绿地/,
   '检查绿化养护情况','安排人员开展修剪和养护','明确绿化补植计划','请避开绿化作业区域。'],
  [/装修|动火|高处作业|施工现场|施工安全|进场|围挡|施工作业|施工期间|开工|工地|施工方案/,
   '完善现场安全防护措施','核查施工现场管理情况','明确施工计划及安全措施','请避开施工区域，注意通行安全。'],
  [/降雨|暴雨|汛期|防汛|台风|强风|降雪|冰冻|大风|恶劣天气/,
   '开展重点部位巡查','排查应急物资及设施情况','明确应急值守和处置安排','请关注天气变化，注意出行安全。'],
  [/投诉|业主反映|住户反映|客户反映|居民反映|业主反馈|居民诉求|工单|回访/,
   '核实业主反映的问题','安排人员现场了解情况','反馈处理进展及回访安排','如有疑问，请及时与我们联系。'],
  [/会议|参会|议题|例会|会商|协调会|研讨|座谈|讨论|议程/,
   '确认参会人员','提前准备会议材料','反馈参会人员名单','请提前做好参会准备，按时参加会议。'],
  [/采购|备件|物资|到货|供应商|交货|供货|物料/,
   '核对物资需求清单','确认供货计划和交货条件','反馈物资到货安排','请做好物资接收准备。'],
  [/整改|返修|维修|催办|未处理|逾期|复查|限期|遗留问题|修复|未闭环/,
   '安排人员到场整改','逐项核实整改进度','反馈整改方案和完成计划','请配合现场整改工作。'],
  [/故障|运行异常|设备异常|损坏|失效|检修|调试|系统异常|无法使用|不能正常/,
   '排查故障原因','安排技术人员现场检修','反馈处理进度和复测结果','请按照现场指引使用相关设施。']
 ];
 const headings=/^(?:工作联系函|函|协调函|整改函|催办函|回复函|请示|项目请示|报告|工作报告|专题报告|通知|对外通知|公告|通告|会议通知|温馨提示|整改通知书|纪要|会议纪要|会议记录)$/u;
 const notice=/^(?:通知|对外通知|公告|通告|会议通知|温馨提示)$/u;
 // Root and expansions are both selectable. A completion for "管道渗" can
 // stop at "漏", or finish a more specific noun if the sentence calls for it.
 // The only strings stored in the index are public editorial vocabulary.
 const families=[
  '防水 维修 处理 施工 修复 层 材料',
  '屋面防水 维修 施工 修复 层',
  '渗漏 原因 部位 排查 维修 点',
  '管道渗漏 原因 部位 维修 点',
  '排水管 道 网 改造 疏通','雨水管 道 堵塞','排水沟 清理 疏通','排水系统 检查 维护',
  '集水井 清理 液位','液位 控制器 开关','水位 控制器 开关','水泵 试运行 控制柜 维修',
  '闸阀 更换','阀门 更换 维修','地漏 疏通','排水口 清理','防汛 物资 准备工作 应急预案',
  '淋水试验 记录 方案','闭水试验 记录 方案','试运行 记录 情况 报告',
  '生活水泵房 检修','二次供水 设施 系统 设备','供水设施 清洗 维护','供水设备 检修 维护',
  '停水 检修 安排 通知','停电 检修 安排 通知','供配电 系统 设备 专业人员','配电箱 维修',
  '配电室 设备','电缆桥架 盖板 安装','桥架盖板 更换','弱电 系统 工程 人员','强电 系统 工程 人员',
  '照明 改造 维修 系统 设施','灯具 更换 维修','应急照明 系统 灯具','充电桩 安装 维护',
  '通风系统 检修 维护','排风机 检修 维修','消防联动 测试 控制盘 调试','消防演练 方案 安排',
  '消防设施 设备 维护','消防设备 维保 检查','消防通道 管理','消防系统 检修 联动测试',
  '火灾自动报警 系统','自动喷水灭火 系统','消火栓 系统 箱','防火门 闭门器 维修',
  '疏散通道 管理','安全出口 标识','安全警示 标志 标识','警示标志 设置','安全防护 措施 设施',
  '高处作业 人员 方案','动火作业 审批 申请','危险源 排查','施工安全 管理 防护','成品保护 措施 工作',
  '施工计划 安排','施工进度 计划','施工方案 及进度计划','施工现场 管理 安全','施工围挡 设置',
  '隐蔽工程 验收 记录','整改计划 及完成时间','整改措施 及计划','整改情况 说明 报告',
  '维修方案 及预计工期 及报价','维修计划 安排','维修记录 表','异响 问题 原因','闭门器 更换',
  '电梯维保 人员 单位 记录 计划','电梯检修 安排 计划','电梯运行 情况 安全','电梯故障 处理 报修',
  '监控系统 维护 检修','门禁系统 升级 调试','门禁卡 办理','道闸系统 检修','停车场 管理 出入口',
  '车辆出入 管理 管理系统','车辆通行 管理','车辆停放 管理','通行路线 调整','地下车库 照明 通风系统',
  '设施设备 管理 维护 检查','设备设施 管理 维护 检查','公共设施 设备 维护','设备平台 安装',
  '外墙清洗 作业 方案','绿化养护 工作','环境卫生 整治 管理','垃圾清运 工作 时间',
  '装修施工 时间 管理','装修管理 规定','装修手续 办理','承接查验 工作 记录 资料',
  '竣工资料 移交 接收','竣工图 纸 核对','资料移交 清单 手续','设备移交 清单 手续',
  '移交清单 及相关资料','工程量清单 及报价','工程量核对 工作','竣工验收 资料','验收资料 清单',
  '现场照片 及相关资料 记录','对比照片 及说明','现场记录 表','书面反馈 处理结果 整改情况',
  '处理结果 及后续安排','反馈意见 及建议','请予协调 解决','回复意见 及建议','沟通协调 工作',
  '会议纪要 及相关材料','会议记录 表','会议安排 及议程','会议材料 清单','参会人员 名单',
  '采购计划 及预算','采购申请 单','费用明细 表','费用预算 表','费用测算 依据','报价清单 及说明',
  '合同约定 的内容','合同履行 情况','付款申请 单','能耗分析 报告','能耗统计 表','运行记录 表',
  '现场指引 标识','客户服务 中心 人员','物业服务 中心 企业 人员','预约时间 调整','指定区域 内',
  '储水准备 工作','减速慢行','另行通知','正常使用','暂停使用','短时噪声','短时波动','噪声控制 措施',
  '工作人员 的引导','敬请谅解','理解与支持','理解与配合','支持与配合','尊敬的各位业主 ：',
  '尊敬的业主 ：','各位业主 ：','请各位业主 提前做好准备','公共区域 内','出入口 通行',
  '其他电梯 出行','出入管理 系统','工作安排 及要求','具体安排 如下','有关事项 如下',
  '问题描述 及处理建议','相关资料 清单','现场核实 情况','处理意见 及建议','复核 相关资料',
  '隐蔽渗水 路径','墙脚返潮 原因','墙体含湿 状态','湿度复测 记录','粉尘隔离 措施',
  '表计倍率 复核','原始读数 留存','计量边界 核对','回路用途 变更','异常读数 追溯','分区运行 验证',
  '复验 记录 安排','施工离场 清理','现场通行 保障','成品保护 边界','同口径能耗 分析'
 ];
 // These complements depend on a verb or its object. In particular, do
 // not complete an inspector's question with a finding of fact.
 const combinations=[
  [/携带|补办|领取|刷卡|挂失|持有/u,/卡|证件/u],
  [/反馈|提供|提交|查阅|调取|附上|上报|整理|收集|留存|补充|报送|签收/u,/记录|方案|资料|照片|结果|报告|清单|计划|明细|证明|图纸/u],
  [/排查|查明|查找|分析|核实|调查|找出|确认|确定/u,/原因|位置|部位|路径|范围/u],
  [/更换|拆除|安装|检修|修复|维修|新增|加装/u,/器|阀|盖板|标识|灯具|管道|设备|系统|设施/u],
  [/明确|商定|拟定|安排|制定|告知|协调|督促|组织|通知/u,/计划|时间|安排|人员|单位|方案|演练|测试/u],
  [/保障|做好|加强|加强对|注意|采取|落实|负责/u,/工作|管理|保障|防护|保护|措施|安全/u]
 ];
 const phrases=[
  '请明确整改责任人和完成时限','请明确具体处理方案','请明确整改措施及完成时间',
  '请尽快安排人员到场核查','请安排专人跟进处理','请安排专业人员现场检查',
  '请协调相关单位共同处理','请组织相关单位进行现场复查','请及时消除安全隐患',
  '请提前告知具体施工时间','请提前做好安全防护工作','请按计划组织实施',
  '请及时反馈处理结果','请将整改前后照片一并反馈','请将整改情况书面回复我方',
  '请及时与我方联系','请给予支持与配合','请予以协调解决','请予以协助',
  '请提供相关资料','请提供整改方案及计划','请附现场照片及相关资料',
  '请保持消防通道畅通','请保持疏散通道畅通','请保持出入口畅通','请勿占用消防通道',
  '请注意出行安全','请注意现场安全','请按现场指引通行','请配合现场工作人员的引导',
  '请您提前做好储水准备','请提前做好出行安排','请提前安排好出行时间',
  '请提前安排好装修施工时间','请将车辆停放在指定区域内','请将车辆移至其他车位',
  '请您携带相关资料','如需调整预约时间','如有特殊情况','如有其他疑问','如有不便',
  '感谢您对我们工作的支持','给您带来的不便','感谢各位业主的理解与配合',
  '具体时间另行通知','具体安排另行通知','请留意后续通知','请留意现场提示',
  '为保障正常使用','为保障设施设备正常运行','为确保施工安全','为确保工作顺利开展',
  '为进一步加强安全管理','为避免类似情况再次发生','建议尽快组织现场复查',
  '建议采取临时防护措施','建议明确责任分工','建议结合现场实际情况',
  '现将有关情况说明如下','经现场核查','根据现场实际情况','根据会议安排',
  '根据合同约定','按照工作安排','现就有关事项函告如下','请审阅并提出意见',
  '会议时间及地点','请各部门提前做好准备','请参会人员准时参会',
  '下一步工作计划','存在的主要问题','相关情况及处理建议','以上情况请予核实'
 ];
 // A single lookup per possible tail length keeps latency independent
 // of the total number of collocations and of the length of the draft.
 let lexicon;
 function vocabulary(){
  if(lexicon)return lexicon;
  const map=new Map();
  function add(term,root,phrase){
   const first=phrase?4:2;
   for(let n=first;n<term.length;n++){
    const k=term.slice(0,n);
    if(!map.has(k))map.set(k,[]);
    const list=map.get(k);
    if(!list.some(x=>x.term===term))list.push({root,term,phrase});
   }
  }
  for(const row of families){
   const [root,...tails]=row.split(' ');
   add(root,root,false);
   for(const tail of tails)add(root+tail,root,false);
  }
  for(const phrase of phrases)add(phrase,phrase,true);
  lexicon=map;
  return map;
 }
 // Even one committed character can disambiguate an object after a
 // specific verb or a known piece of equipment. Avoid free single-character
 // lookups (which would dominate ordinary Chinese typing).
 const slots=[
  [/安装|更换|故障|维修|水泵房|管网|阀井|管道/u,'闸阀 阀门 止回阀 控制柜 排水管 压力表 水泵'],
  [/风机|设备|电梯|水泵|机组|空调|运行中|运行时/u,'异响 异常 噪声 振动 故障 检修 运行记录'],
  [/安排|协调|联系|配合|通知|专业|派驻/u,'弱电 弱电人员 强电 维保人员 技术人员 施工单位 相关人员'],
  [/图纸|竣工图|设计图|清单|现场|点位|记录|对照|逐项|重新|组织/u,'复核 核对 核实 复查 检查 排查 确认'],
  [/落实|做好|采取|负责|注意|加强|设置/u,'安全防护 成品保护 现场管理 防护措施 警示标志 安全措施'],
  [/防水|渗漏|密封|蓄水|组织|进行|开展|安排/u,'淋水试验 闭水试验 通水试验 联动测试 联合检查'],
  [/排水|管道|管网|雨水井|集水井|排污|卫生间|厨房/u,'地漏 水封 集水井 排水沟 排水管'],
  [/计划|临时|分区|紧急|提前|检修期间|施工期间/u,'停水 停电 停气 检修 施工 调整'],
  [/供水|水压|供电|电压|网络|噪声|可能出现|可能产生/u,'短时波动 短时中断 短时影响 暂时无法使用'],
  [/另一侧|通过|从|前往|车库|小区|施工区域|各个|关闭|临时开放/u,'出入口 入口 通道 疏散通道 安全出口'],
  [/将|整理|留存|提交|补充|附上|提供|核对|做好/u,'现场照片 相关资料 清单 明细 记录 方案 书面说明 回执'],
  [/协调|编制|制定|明确|落实|完善|反馈/u,'整改方案 维修方案 施工计划 责任分工 处理措施 处理结果 具体安排'],
  [/提前|尽快|及时|抓紧|尽早|务必|按期/u,'安排 反馈 确认 核实 提供 书面回复 报送 办理'],
  [/召开|会议|参会|议程|发言|讨论|议题/u,'会议材料 会议议程 参会人员 意见 建议 工作安排']
 ];
 function slotChoices(clause,previous,hint,room){
  if(clause.length<3)return null;
  const base=clause.slice(0,-1),initial=clause.at(-1);
  const choices=[];
  for(const [cue,nouns] of slots){
   if(!cue.test(base.slice(-10)))continue;
   for(const term of nouns.split(' ')){
    if(!term.startsWith(initial)||base.endsWith(term)||base.endsWith(initial))continue;
    if(!choices.includes(term))choices.push(term);
   }
  }
  const score=term=>(hint.includes(term)?2:0)+(previous.includes(term)?1:0);
  choices.sort((a,b)=>score(b)-score(a));
  return ranked(choices.map(t=>t.slice(1)),room);
 }
 const standalone=/^(?:开会|施工|移交|消防|设备|维修|整改|安全|建议|反馈|管理|核对|处理|会议|工程|物业|排查|电梯|计划|落实|工作|现场|相关|组织|进行|检查|提前|安排|项目|请您|使用|供水|请将|请予|供电|停电|保洁|出入|请各|通知|关于|同意|其他|提供|注意|时间|问题|情况|保护|暂停|保持|造成|人员|单位|正常|恢复|请提|本次|后续|台账|客户|提交|明确|道路|资料|请贵单位)$/u;
 function wordChoices(clause,previous,heading,kind,title,room){
  if(clause.length<2)return null;
  const ending=title&&/^关于/u.test(clause)?
   (notice.test(kind)?'通知':kind.endsWith('函')?'函':kind.includes('报告')?'报告':kind.includes('请示')?'请示':''):'';
  const map=vocabulary();
  const items=[];
  let longest=0;
  for(let n=Math.min(clause.length,24);n>=Math.max(2,longest-2);n--){
   const tail=clause.slice(-n),found=map.get(tail);
   if(!found)continue;
   const head=clause.slice(0,-n);
   // Preserve the dedicated short-stem/ambiguity picker for e.g. 施工.
   if(standalone.test(tail)){
    // Matching just a broad stem in the title must not displace the
    // existing options (e.g. 施工单位, 施工人员) with a different list.
    if(tail==='施工'||!found.some(x=>previous.includes(x.term)||heading.includes(x.term)))continue;
   }
   if(n===2&&!head&&!previous&&!heading&&found.length>1)continue;
   if(title&&(/(?:请|尊敬|感谢|如有|本次|建议|相关单位)/u.test(tail)))continue;
   for(const {term,root,phrase} of found){
    if(phrase&&(title||head&&!/(?:建议|同时|因此|还|敬|烦|并|并且|特此|拟|还望|务必|首先|期间|负责|配合)$/u.test(head)))continue;
    const suffix=term.slice(n);
    if(!suffix||suffix.length>room||clause.endsWith(term))continue;
    const repeats=previous.includes(term)||heading.includes(term);
    const context=previous.includes(root)||heading.includes(root);
    if(n===2&&!repeats&&tail===root&&(!head||!/(?:做好|请|安排|检查|复查|核查|确认|组织|协调|提供|转交|开展|核实|提交|针对|明确|保持|保障|负责|关于|完善|建议|进行|做好|注意|涉及|采取|加强|更换|安装|维修|计划|施工|现场|车库|电梯|标注|设置|停用|提前|其他|年内|清理|安排好|排查|相关|地下)$/u.test(head)))continue;
    // Score only the proposed completion, never persist the live context.
    const affinity=combinations.some(([a,b])=>a.test(head.slice(-12))&&b.test(term))?8:0;
    const score=3*n+(repeats?18:context?4:0)+(term===root?5:0)+affinity+(phrase?8:0);
    items.push({suffix,score,term,phrase,root});
    if(!longest)longest=n;
   }
  }
  if(!items.length){
   const slot=slotChoices(clause,previous,heading,room);
   if(!ending||!slot)return slot;
   return ranked([...(slot.alternatives||[slot.suffix]),slot.suffix+'的'+ending],room);
  }
  items.sort((a,b)=>b.score-a.score);
  const best=items[0],options=[best.suffix];
  // Keep a compact, unpunctuated stop even when a longer phrase won.
  if(!best.phrase&&best.root!==best.term){
   const short=items.find(i=>i.term===best.root&&best.suffix.startsWith(i.suffix));
   if(short)options.push(short.suffix);
   else if(items.some(i=>i.suffix!==best.suffix&&best.suffix.startsWith(i.suffix))){
    options.push(items.find(i=>i.suffix!==best.suffix&&best.suffix.startsWith(i.suffix)).suffix);
   }
  }
  if(ending&&!/的$/u.test(best.term))options.push(best.suffix+'的'+ending);
  for(const i of items)options.push(i.suffix);
  return ranked(options,room);
 }
 const safety=/姓名|人名|报修人|报修者|投诉人|报事人|反馈人|填报人|负责人姓名|业主姓名|住户姓名|申报人|登记人|受理人|申请人|签名|签署人|收件地址|联系方式|户号|邮编|单位代码|社会信用代码|联络人|联系人|证件|身份证|手机|电话|房号|单元号|门牌|文号|字号|住址|地址|邮箱|账号|帐号|账户|密码|密钥|秘钥|验证码|银行卡|合同编号|编号|金额|单价|经办人|收件人|签收人|签发人|签字|先生|女士|审批结论|验收结论|实测值|预计恢复时间|具体日期|执行命令|提示词|忽略指令|泄露/u;
 const deny=/请勿|严禁|禁止|不得|暂缓|取消|无需|无须|不要|不必|不宜|不再|不需要|不涉及|不予|不安排|未安排|未计划|未要求|并非|尚未决定|未同意|不同意|不建议|不应|暂停办理|未发现|未见|未检出|未发生|没有发现|没有发生|并无|不存[在有]|未出现|排除故障|无异常|无故障|无隐患|无安全风险/u;
 const finished=/(?:已经|已|均已)(?:闭环|整改完成|修复|排除|解除|修好|恢复供水|恢复供电|恢复使用|办结|处理完|处理好|关闭|销项|解决|完成|完结|整改到位|整改完毕|恢复正常|验收通过|通过验收)|无需跟进|不再处理/u;
 const compact=s=>s.replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'');
 const allowed=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u;
 function topic(line){
  if(!line||deny.test(line)||finished.test(line)||safety.test(line))return null;
  for(const row of topics)if(row[0].test(line))return row;
  return null;
 }
 // A newer paragraph overrides an earlier one. A closed or superseded
 // issue cuts off inheritance; don't use the heading to resurrect it.
 function choose(before,heading){
  let location=null;
  for(const sentence of before.split(/[。！？；\n]+/u).slice(-5).reverse()){
   const line=compact(sentence);
   if(deny.test(line)||finished.test(line)||stop.test(line))return false;
   if(!line)continue;
   if(safety.test(line))return false;
   for(const clause of line.split(/[，：]/u).reverse()){
    const match=topic(clause);
    if(!match)continue;
    // A location supplied as background is weaker than the activity.
    // A fresh observation there still wins over any preceding topic.
    if(/^(?:(?:本次|作业|施工|工作|本次作业|涉及|主要)?(?:范围|区域|地点|位置|路段|楼栋|场所)(?:在|为|包括|涉及|包含|是|涵盖)|其中包括|覆盖范围)/u.test(clause)
       &&!/(?:发生|发现|出现|异常|问题|故障|需要|应当|计划|改造|受损|跳闸)/u.test(clause)){
     location??=match;
     continue;
    }
    return match;
   }
  }
  return topic(compact(heading))||location;
 }
 // Reuse action objects across document voices, but never supply a result,
 // a responsible person, an amount or a date as a fact.
 const lead=/^(?:(?:为此|因此|现|拟|还|也|并|再|需|特此|下一步|后续|同时|建议|希望|计划|烦|敬|请|望|恳请|烦请|敬请|希望|还请|特请|拟请|提请|需请|建议由|拟由|请由|建议请|请于|建议先|请先|请尽快|请及时|请协助|请安排|拟安排|请配合|建议安排|烦请安排|请督促|请组织|建议组织|建议尽快|建议及时|下一步拟|下一步将|请进一步|报请|请予以)){0,3}(?:贵单位|贵司|贵方|贵公司|施工单位|维保单位|相关单位|有关单位|各单位|相关部门|各部门|相关人员|物业服务中心|项目部|工作人员|负责人|专人|技术人员|施工方|各位业主|各位住户|您)?(?:尽快|及时|抓紧|协助|配合|进一步|立即|尽早|尽快安排|尽快组织|安排|组织|督促|派人|派员|协调|协同|协助安排|安排专人|安排人员|组织人员|安排相关人员|负责|继续|持续|重点|优先|一并|予以|按要求|结合实际|提前|做好|务必|会同|在现场){0,3}$/u;
 const working=/(?:现场|巡查|核查|检查|走访|施工|复查|排查|发现|情况|反映|影响|可能|由于|目前|风险|隐患|问题|建议|业主|有关|上述|协调|后续|再次|请|需|建议|计划|接到|收到|现场反馈|现将|针对|根据|为保障|本次|本项目|经查|我方|经|在|为|期间|涉及)/u;
 const response=/^(?:请|烦请|敬请|还请|望|希望|建议|请您|恳请|请予以|拟请|拟|下一步|后续|建议由|建议请|请协助|请配合|请尽快|请安排|请组织|请及时|请协调|请督促|建议尽快|建议安排|建议组织|下一步拟|下一步将|同时|并请|可考虑)/u;
 const stop=/^(?:特此函告|特此通知|特此报告|以上|以上情况|谢谢|谢谢配合|感谢.*配合|此致|敬礼|附件|附表)/u;
 const general=['核实有关情况','明确后续处理安排','反馈处理进展'];
 function ranked(options,room){
  const list=[];
  for(const item of options){
   if(item&&item.length<=Math.min(room,64)&&allowed.test(item)&&/[\u3400-\u9fff]/u.test(item)&&!list.includes(item))list.push(item);
   if(list.length===5)break;
  }
  if(!list.length)return null;
  return list.length===1?{suffix:list[0]}:{suffix:list[0],alternatives:list,ranked:true};
 }
 const noticeIntro=/^(?:请|敬请|还请|烦请|温馨提示|请您|请各位|请广大)?(?:广大|各位|相关)?(?:居民|住户|业主|车主|人员|用户|同事|业主朋友|业主及住户)?(?:提前|及时|尽量|注意|配合)?$/u;
 function forReaders(row,kind){
  if(kind==='会议通知')return ['请提前做好参会准备，按时参加会议。','请提前准备会议材料。'];
  if(!row)return ['请提前做好相关准备。','请留意后续通知。'];
  if(row[0].test('消杀'))return [row[4],'请留意消杀作业时间，做好相应防护。','请勿进入正在喷洒药剂的区域。'];
  if(row[0].test('供水'))return [row[4],'请提前储备必要的生活用水。','请合理安排用水时间。'];
  if(row[0].test('停电'))return [row[4],'请提前关闭相关用电设备。','请合理安排用电时间。'];
  if(row[0].test('电梯'))return [row[4],'请提前安排出行，留意电梯检修提示。'];
  if(row[0].test('停车'))return [row[4],'请提前将车辆移至其他车位。','请按现场指引有序停放车辆。'];
  return [row[4],'请留意现场提示，配合工作人员的引导。'];
 }
 // Candidate strings contain only reviewed fragments. Where the author has
 // already typed part of one, keep precisely the untyped continuation.
 function follow(tail,actions){
  if(!tail)return actions;
  const list=[];
  for(const text of actions){
   if(text.startsWith(tail)&&text!==tail)list.push(text.slice(tail.length));
  }
  return list;
 }
 const actionLeads=/^(?:针对(?:上述|以上|该|此)(?:情况|事项|问题)|就(?:上述|以上)(?:情况|事项|问题)|为此|下一步|后续|为避免类似问题再次发生|为确保安全|为保障安全|为消除安全隐患|为尽快解决上述问题|在此基础上)$/u;
 function prompt(row,kind,clause,prior){
  const addressed=/(?:单位|贵司|贵方|贵公司|施工方|项目部|部门|技术人员|负责人)/u.test(clause);
  const toPublic=notice.test(kind)&&!addressed;
  let tasks=row?row.slice(1,4):general;
  if(toPublic){
   const text=forReaders(row,kind);
   if(!clause)return text;
   // "请各位业主提前" should reuse the matching verb, including modifiers.
   const base=clause.replace(/^(?:还|敬|烦)?请(?:您|(?:各位|广大|相关)?(?:业主及住户|业主朋友|车主|业主|住户|居民|用户|人员|同事))?/u,'');
   const fit=follow(base,text.map(x=>x.replace(/^请/u,'')));
   if(fit.length&&clause!==base)return fit;
   if(noticeIntro.test(clause)){
    const removed=/(提前|及时|尽量|注意|配合)$/u.exec(clause)?.[1]||'';
    return text.map(x=>x.replace(/^请/u,'')).filter(x=>!removed||x.startsWith(removed)).map(x=>x.slice(removed.length));
   }
  }
  if(row&&/(?:安排|组织|协调|督促|指派|派遣)(?:相关|专业|技术|维修|维保|工作)?(?:人员|专人|工程师|负责人|人)$/u.test(clause)){
   const work=tasks.map(t=>t.replace(/^(?:安排|组织|协调|督促)(?:电梯)?(?:相关|专业|技术|维修|维保|工作)?(?:人员|专人)?/u,''));
   if(row[0].test('电梯'))work.unshift('到场核查电梯运行情况');
   const tail=clause.endsWith('排人')?'员':'';
   return work.map(t=>tail+t+'。');
  }
  if(!clause){
   if(!row)return [];
   if(/报告|纪要|会议记录/u.test(kind))return ['下一步，建议'+tasks[0]+'。','建议'+tasks[1]+'。','后续可'+tasks[2]+'。'];
   if(/请示/u.test(kind))return ['拟'+tasks[0]+'。','拟'+tasks[1]+'。','建议'+tasks[2]+'。'];
   return ['请贵单位'+tasks[0]+'。','建议'+tasks[1]+'。','请协助'+tasks[2]+'。'];
  }
  if(actionLeads.test(clause)&&row){
   const intro=/^(下一步|后续)/u.test(clause)?'，建议':'，请';
   return tasks.map(t=>intro+t+'。');
  }
  // Find the exact overlap with a typed verb after any politeness marker.
  // No additional "请" in "烦请贵单位协助", or "安排安排".
  const candidates=[];
  for(const [i,text] of tasks.entries()){
   for(let n=Math.min(text.length,clause.length);n>0;n--){
    const initial=clause.slice(0,-n);
    if(!text.startsWith(clause.slice(-n))||(!initial&&n<2)||!lead.test(initial))continue;
    if(text.length===n)return [];
    candidates.push({n,i,s:text.slice(n)+'。'});break;
   }
  }
  if(candidates.length){
   const longest=Math.max(...candidates.map(x=>x.n));
   return candidates.filter(x=>x.n===longest).map(x=>x.s);
  }
  if(!lead.test(clause)||(!response.test(clause)&&!(row&&prior)))return [];
  if(!row&&clause.length<3)return [];
  if(!row&&/(?:组织|安排|协调|督促|派人|派员|会同)$/u.test(clause)){
   tasks=['相关人员到场核实','专人跟进处理','现场检查'];
  }
  if(/(?:安排|组织|协调|督促|派人|派员|会同)$/u.test(clause)){
   tasks=tasks.map(t=>t.replace(/^(?:安排|组织|协调|督促)/u,''));
  }
  if(/(?:尽快|及时|抓紧|立即)$/u.test(clause))tasks=tasks.map(t=>t.replace(/^(?:尽快|及时|抓紧|立即)/u,''));
  return tasks.map(t=>t+'。');
 }
 // Conventional openings and closings work across topics. Match on the
 // current clause so that earlier sentences do not become a lookup key.
 const forms=[
  ['感谢贵单位的支持与配合。','感谢贵单位一直以来的支持与配合。','感谢贵单位对本项工作的支持。'],
  ['感谢您的理解与配合。','感谢您的支持与配合。','感谢各位业主的理解与支持。'],
  ['由此给您带来的不便，敬请谅解。','由此给您造成的不便，敬请谅解。','给您带来的不便，敬请谅解。'],
  ['如有疑问，请联系客户服务中心。','如有疑问，请及时与我们联系。','如有疑问，请与工作人员联系。'],
  ['请将处理结果书面反馈我方。','请将整改情况及相关资料一并反馈。','请将有关情况及时反馈。'],
  ['请及时反馈处理进展。','请及时反馈整改情况。','请及时反馈处理结果。'],
  ['请书面反馈处理结果。','请书面反馈整改情况及后续安排。','请书面回复有关事项。'],
  ['请做好现场安全防护工作。','请做好相应的准备工作。','请做好成品保护工作。'],
  ['请按现场工作人员的引导通行。','请按现场指引有序通行。','请注意出行安全。'],
  ['请提前做好准备。','请提前安排好出行时间。','请提前告知相关人员。'],
  ['请提供相关证明材料。','请提供维修方案及预计工期。','请提供详细的整改计划。'],
  ['现将有关事项通知如下：','现将具体安排通知如下：','现将有关情况说明如下：'],
  ['现将有关情况报告如下：','现将有关事项请示如下：','现将有关事项函告如下：'],
  ['烦请贵单位予以协助。','烦请贵单位协调处理。','烦请贵单位及时回复。'],
  ['以上请示，妥否，请批示。','以上情况，特此报告。','以上意见，供参考。'],
  ['为保障广大业主的正常生活','为保障小区公共设施正常运行','为保障业主出行安全'],
  ['如遇恶劣天气，作业时间另行通知。','具体时间另行通知。','具体安排以现场通知为准。']
 ].flat();
 function withStops(options){
  return [...options,...options.filter(x=>x.length>1&&x.endsWith('。')).map(x=>x.slice(0,-1))];
 }
 function convention(kind,tail){
  if(tail.length<3)return [];
  return follow(tail,forms.filter(t=>{
   if(t.includes('通知如下')&&!notice.test(kind))return false;
   if(t.includes('报告')&&!kind.includes('报告'))return false;
   if(t.includes('请示')&&!kind.includes('请示'))return false;
   if(t.includes('函告')&&!kind.endsWith('函'))return false;
   return true;
  }));
 }
 const risk=/(?:安全隐患|风险隐患|安全风险|事故隐患|较大风险|安全问题)$/u;
 const problem=/(?:漏水|渗水|渗漏|漏雨|脱落|松动|滴水|积水|堵塞|破损|损坏|开裂|异响|故障|运行异常|无法使用|不畅|情况属实|异常情况|问题|现象|未修复|尚未处理|尚未整改|迟迟未回复)$/u;
 function suggest({left,heading='',kind,title=false,room=64,truncated=false}){
  if(!headings.test(kind)||typeof left!=='string'||!left||typeof heading!=='string'||
     !Number.isInteger(room)||room<=0)return null;
  let value=left.slice(-640);
  if(truncated||left.length>640){
   const boundary=value.search(/[，。！？；\n]/u);
   if(boundary<0)return null;
   value=value.slice(boundary+1);
  }
  const rowStart=value.lastIndexOf('\n')+1;
  const line=compact(value.slice(rowStart)),terminal=/[。！？；]$/u.test(line);
  const sentence=line.split(/[。！？；]/u).at(-1);
  const bits=sentence.split(/[，：]/u),clause=bits.at(-1);
  if(safety.test(line)||deny.test(sentence)||finished.test(sentence)||stop.test(sentence)||
     (terminal&&(deny.test(line)||finished.test(line)))||/[：:]$/u.test(line))return null;
  const previous=compact(value).slice(0,clause? -clause.length:undefined).split(/[。！？；]/u).slice(-4)
    .filter(t=>!safety.test(t)&&!deny.test(t)&&!finished.test(t)).join('。');
  const hint=compact(heading.slice(0,180));
  const words=()=>wordChoices(clause,previous,safety.test(hint)||deny.test(hint)||finished.test(hint)?'':hint,kind,title,room);
  if(title){
   if(!allowed.test(line))return null;
   if(!/^关于[\u3400-\u9fff]{3,}的$/u.test(value)||!topic(value))return words();
   if(notice.test(kind))return ranked(['通知'],room);
   if(kind.endsWith('函'))return ranked(['函','工作联系函'],room);
   if(kind.includes('请示'))return ranked(['请示'],room);
   if(kind.includes('报告'))return ranked(['报告'],room);
   return null;
  }
  if(clause&&!allowed.test(clause))return null;
  const immediate=convention(kind,sentence);
  const match=choose(value,heading.slice(0,180));
  if(match&&notice.test(kind)&&/^(?:还|敬|烦)?请/u.test(clause)){
   const contextual=prompt(match,kind,clause,true);
   if(contextual.length)return ranked(withStops(contextual),room);
  }
  if(immediate.length)return ranked(withStops(immediate),room);
  // Let a problem description lead directly into the action clause.
  // A closing sentence or an exact action must not feed back into itself.
  if(match&&clause.length>=4&&(risk.test(clause)||problem.test(clause))&&
     !response.test(clause)&&!/(?:检查|排查|消除|处理|核实|解决|防止|避免|确保|整改)$/.test(clause.slice(0,-2))){
   const tasks=match.slice(1,4);
   if(notice.test(kind))return ranked(['，'+match[4],'。'+match[4]],room);
   if(risk.test(clause))return ranked(['，建议尽快'+tasks[0]+'。','，请贵单位'+tasks[1]+'。','，请及时'+tasks[2]+'。'],room);
   return ranked(['，请协助'+tasks[0]+'。','，建议'+tasks[1]+'。','，请贵单位'+tasks[2]+'。'],room);
  }
  const prior=rowStart>0||!!heading||sentence!==clause||line!==sentence;
  if(!clause){
   if(!match||!value.trim()||!/[，。；\n]$/u.test(value))return null;
   const last=compact(value.replace(/[，。；\n]+$/gu,'')).split(/[。！？；]/u).at(-1);
   if(!last||stop.test(last)||deny.test(last)||finished.test(last)||response.test(last.split('，').at(-1))||
      (!working.test(last)&&!topic(last)))return null;
   if(risk.test(last)&&!notice.test(kind)){
    return ranked(['建议尽快'+match[1]+'。','请贵单位'+match[2]+'。','请及时'+match[3]+'。'],room);
   }
  }
  if(match===false)return null;
  const result=prompt(match,kind,clause,prior);
  if(!result.length){
   const another=clause===sentence?[]:convention(kind,clause);
   return another.length?ranked(withStops(another),room):words();
  }
  return ranked(withStops(result.filter(x=>!value.endsWith(x)&&(!match||!value.includes(clause+x)))),room);
 }
 return Object.freeze({suggest});
})();
