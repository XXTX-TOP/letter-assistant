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
  [/漏水|漏点|渗漏|渗水|渗湿|返潮|洇水|水渍|水迹|滴水|(?<!消)防水|闭水|淋水|漏雨|渗雨/,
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
  [/投诉|业主反映|住户反映|客户反映|居民反映|业主反馈|居民诉求|工单(?!位)|回访/,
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
 const headings=/^(?:工作联系函|函|协调函|整改函|催办函|回复函|请示|项目请示|报告|工作报告|专题报告|通知|对外通知|公告|通告|会议通知|温馨提示|整改通知书|纪要|会议纪要|会议记录|工作总结|工作计划|工作安排|工作日报|专题汇报|会议议程|情况说明|检查报告|台账)$/u;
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
 /* MAC_CONTEXT_MODULES */
 const office=/* MAC_OFFICE_WORDS_V1 */ null;
 // A title can put the object on either side of the verb. Only consider
 // exact, reviewed pairs, never a loose overlap such as 排水管 / 排水沟.
 const titleActions=new Map(office?.actions);
 const verbWidths=[...new Set([...titleActions.keys()].map(s=>s.length))];
 function pairedTitle(line){
  if(!line.startsWith('关于'))return false;
  const topic=line.slice(2);
  // Office objects have at most 12 characters. A location before the
  // compound is irrelevant. Do not scan the document or the whole table.
  for(const n of verbWidths){
   if(titleActions.get(topic.slice(-n))?.some(noun=>noun.length>1&&topic.endsWith(noun,topic.length-n)))return true;
   for(let width=2;width<=Math.min(12,topic.length-n);width++){
    if(titleActions.get(topic.slice(-width-n,-width))?.includes(topic.slice(-width)))return true;
   }
  }
  return false;
 }
 let lexicon;
 function vocabulary(){
  if(lexicon)return lexicon;
  const map=new Map();
  function add(term,root,phrase,group='',first=phrase?4:2){
   for(let n=first;n<term.length;n++){
    const k=term.slice(0,n);
    if(!map.has(k))map.set(k,[]);
    const list=map.get(k);
    if(!list.some(x=>x.term===term))list.push({root,term,phrase,group});
   }
  }
  for(const row of families){
   const [root,...tails]=row.split(' ');
   add(root,root,false);
   for(const tail of tails)add(root+tail,root,false);
  }
  for(const phrase of phrases)add(phrase,phrase,true);
  // Index both sides of a collocation. A verb in isolation must never
  // nominate five unrelated objects (e.g. 核对 -> 采购...).
  for(const [root,tails] of office?.compounds||[]){
   add(root,root,false,'head');
   for(const tail of tails)add(root+tail,root,false,'object');
  }
  for(const [verb,objects] of office?.actions||[]){
   for(const noun of objects){
    add(noun,noun,false,'noun');
    add(verb+noun,verb,false,'action',verb.length);
   }
  }
  lexicon=map;
  return map;
 }
 // Even one committed character can disambiguate an object after a
 // specific verb or a known piece of equipment. Avoid free single-character
 // lookups (which would dominate ordinary Chinese typing).
 const slots=[
  [/分批|轮流|交替|定期|彻底|全面|统一|分区|逐一|逐个|分段|分类|逐户|逐层|分组|集中|分时|分楼栋|分单元/u,'清洗 清理 检修 巡检 检查 维修 核对 盘点 登记 移交 发放 领取 派发 整理 核实 维护 更换 核查'],
  [/更换|修补|灌浆|维修|调试|安装|测试|试运行|修复|处理|抢修|整改/u,'复查 复验 复核 复测 恢复 防护 养护'],
  [/临时|轮换|通道|照明|坡道|桥面|道路|路面|路灯|台阶|地砖|护栏|路缘石|门窗|围墙/u,'修复 修补 翻新 更换 启用 维护 通行 安全'],
  [/规格|型号|尺寸|数量|物料|配件|附件|钥匙|批次|物资|材料|标牌|铭牌|清点/u,'分类 分组 分区 分批 数量 清单 型号 规格 领用 登记 对照 核对 核验'],
  [/停车|车道|车库|通行|送货|机动车|非机动车|消防|配送|装卸|地下/u,'车辆 车位 通道 路线 出入口 停放 车牌 货物'],
  [/测量|排查|照片|实测|表计|电表|水表|读数|分摊|计量|费用|缴费|发票|结算/u,'依据 数据 凭证 记录 明细 原因 范围 差异 口径 资料 原件'],
  [/尽量|保持|维护|恢复|确保|安全|有序|顺畅/u,'减少 缩短 畅通 通行 整洁 清洁 原状 有序 安静'],
  [/破损|支架|紧固|渗漏|防护|运行|修复|使用|停水|处理|整改|移交|登记|安装|施工|验收|巡查|反馈/u,'情况 记录 检查 措施 方案 计划 清单 时间 范围 原因'],
  [/检修|配电|消防|风机|空调|阀门|风阀|排水|应急|供水|风管/u,'联动 联调 机组 测试 控制 功能 系统 管线 检查 设备'],
  [/安装|更换|故障|维修|水泵房|管网|阀井|管道/u,'闸阀 阀门 止回阀 控制柜 排水管 压力表 水泵'],
  [/风机|设备|电梯|水泵|机组|空调|运行中|运行时/u,'异响 异常 噪声 振动 故障 检修 运行记录'],
  [/安排|协调|联系|配合|通知|专业|派驻/u,'弱电 弱电人员 强电 维保人员 技术人员 施工单位 相关人员'],
  [/图纸|竣工图|设计图|清单|现场|点位|记录|对照|逐项|重新|组织/u,'复核 核对 核实 复查 检查 排查 确认'],
  [/落实|做好|采取|负责|注意|加强|设置/u,'安全防护 成品保护 现场管理 防护措施 警示标志 安全措施'],
  [/(?<!消)防水|渗漏|密封|蓄水|组织|进行|开展|安排/u,'淋水试验 闭水试验 通水试验 联动测试 联合检查'],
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
  // A completed action is not a new word starting at its final character.
  if(clause.length<3||/(?:维修|检修|抢修|保修|返修|装修|大修|翻修|修复|复修|改修)$/u.test(clause))return null;
  const base=clause.slice(0,-1),initial=clause.at(-1);
  const choices=[];
  for(const [cue,nouns] of slots){
   if(!cue.test(base.slice(-10)))continue;
   for(const term of nouns.split(' ')){
    if(/^(?:清单|计划|记录|范围|方案|时间|依据|情况)$/u.test(term)&&/(?:轮流|交替|定期|分时|分区|集中|共同|统一|重新|尽量|减少)$/u.test(base))continue;
    if(!term.startsWith(initial)||base.endsWith(term)||base.endsWith(initial))continue;
    if(!choices.includes(term))choices.push(term);
   }
  }
  // A word immediately after an adverb is a verb. A file-list noun
  // several words back should not win just because it contains the same initial.
  const adverb=/(?:轮流|交替|定期|彻底|统一|分批|逐项|逐一|分时|逐层|尽量|重新)$/u.test(base);
  const score=term=>(hint.includes(term)?2:0)+(previous.includes(term)?1:0)
   +(adverb&&/^(?:清洗|清理|检修|检查|复核|核对|维修|盘点|减少|更换|移交|发放|测试|登记|核实)$/u.test(term)?5:0);
  choices.sort((a,b)=>score(b)-score(a));
  return ranked(choices.map(t=>t.slice(1)),room);
 }

 // Slots used when the writer pauses in the middle of a word. These are
 // word parts, never observations extracted from another document.

 const links=new Map(office?.links||[]);
 const associations=(office?.relations||[]).flatMap(([terms,actions])=>
  terms.split('|').map(key=>({key,actions})));
 function typedEnding(clause,room){
  if(!links.size)return null;
  for(let n=Math.min(9,clause.length);n>=3;n--){
   const hit=links.get(clause.slice(-n));
   if(hit)return ranked(hit,room);
  }
  return null;
 }
 // The table is static. Context scores live for a single request and never
 // enter a cache. Prefer specific nouns over a background location. A new
 // problem without a matching entry must not inherit an older subject.
 function relatedActions(value,clause,heading){
  if(!associations.length)return [];
  const lines=compact(value).split(/[。；！？]/u);
  if(clause)lines[lines.length-1]=lines.at(-1).slice(0,-clause.length);
  const focus=clause.slice(-40);
  const parts=[focus,...lines.slice(-3).reverse(),heading];
  for(const part of parts){
   if(!part)continue;
   if(privateLine(part)||safety.test(part)||denied(part)||finished.test(part)||stop.test(part))break;
   let best=0,selected=null;
   for(const entry of associations){
    const at=part.lastIndexOf(entry.key);
    if(at<0)continue;
    const after=at+entry.key.length;
    const exact=/^(?:发生|需要|有待|需|缺少|存在|出现|异常|损坏|无法|不符)/u.test(part.slice(after));
    const score=after+entry.key.length*3+(exact?18:0);
    if(score>best){best=score;selected=entry}
   }
   if(selected)return selected.actions;
   if(problem.test(part)||risk.test(part))break;
  }
  return [];
 }
 const requestMarker=/^(?:请|敬请|还请|建议|烦请|拟请|拟|计划|后续|本次|下一步(?:拟|将)?|需|应|协助|同时|需要|现请|应当|重点|负责|尽快|及时|拟安排|建议由|配合|具体|安排|联合|根据|逐项|一并|进一步|组织|提醒|并|将|继续|提前|分别|主要|目前|为便于|为确保|为做好|待|先|现场|工作|人员|对方|会同|委托|贵方|贵部|贵司|贵单位|贵公司|专人|相关人员|施工单位|工作人员|维保单位|财务组|工程组|管理处|项目部|物业服务中心|值班人员|有关部门){0,6}$/u;
 const synonyms=[
  ['核实','确认','复核','核对','查验','比对','核查'],
  ['查看','查阅','调阅','调取','提供','提交','补充提供','附上','准备'],
  ['汇总','整理','收集','归集','列出','列明','统计'],
  ['检查','复查','巡查','排查','查看'],
  ['记录','登记','填写','补记']
 ];
 // Match a typed verb even when preceded by a time or subject. Use the
 // object's grammatical role. Never answer an imperative with another 请.
 function verbObjects(clause,actions,room){
  if(!actions.length||clause.length<2)return null;
  const fits=[];
  for(const text of actions){
   if(clause.endsWith(text))return null;
   const verb=text.slice(0,2),noun=text.slice(2);
   const group=synonyms.find(v=>v.includes(verb));
   for(const token of group||[verb]){
    if(token!==verb&&token.length===2&&!clause.includes(token))continue;
    const variant=token+noun;
    for(let n=Math.min(clause.length,variant.length-1);n>=token.length;n--){
     if(!variant.startsWith(clause.slice(-n)))continue;
     const before=clause.slice(0,-n);
     if(!requestMarker.test(before)&&!lead.test(before)&&!/(?:后|前|并|请|负责|需|人员|部门|小组|人员到场|重新|先行|协助|可以|逐一|务必|一并|及时|重点)$/u.test(before))continue;
     const suffix=variant.slice(n);
     if(!suffix||clause.endsWith(suffix)||before.includes(noun))break;
     fits.push({suffix,n,exact:token===verb});break;
    }
   }
  }
  if(!fits.length)return null;
  fits.sort((a,b)=>b.n-a.n||Number(b.exact)-Number(a.exact));
  return ranked(fits.filter(x=>x.n===fits[0].n).map(x=>x.suffix),room);
 }

 // Offer a short verb or object only after the specific contextual and
 // lexical choices have been exhausted. Do not displace an existing menu.
 const openTails=[
  [/(?:尽快|及时|立即|协助|进一步)查$/u,'明 找 看 验 收',/渗水|渗漏|漏水/u,'明渗漏原因 找漏水点'],
  [/(?:认真|深入|仔细|全面)分$/u,'析 类',/预算执行/u,'析预算执行偏差 析原因'],
  [/(?:办公室|秘书处|综合部)(?:及时|尽快|统一|负责|集中)?印$/u,'发 制 刷',/会议材料/u,'发会议材料 制会议材料'],
  [/(?:乘梯|乘坐电梯)(?:时|期间|过程中)注$/u,'意'],
  [/(?:乘梯|乘坐电梯)(?:时|期间|过程中)注意$/u,'安全'],
  [/做好(?:施工|作业)?现场$/u,'管理 安全防护 清理 秩序维护'],
 ];
 const grammaticalTails=[
  // A compound following an inspection verb outranks a distant one-Han
  // slot (现场 … 排查), even for locations outside the title catalogue.
  [/(?:检查|核查|排查|复查|巡查|核对|检修|维修|改造|设计|安装|检测|疏通|维护)给排$/u,'水'],
  [/(?:形成|制定|研究|明确|提出|提供|完善|补充|说明|编制|编写|具体|反馈|施工|维修|改善|处理|处置|优化|整改|改造|实施|调整|活动|申报)方$/u,'案'],
  [/(?:依次|分别|整理|相关|证明|会议|合同|竣工|报验|档案|技术|机房|施工|申报|移交|书面|原始|项目|完整|申请|影像)资$/u,'料'],
  [/(?:服务|办理|开放|出入|作业|通行|施工|运行|检修|停用|调整|预约|维修|具体|供水|安排|进场|清运)时$/u,'间 段'],
  [/(?:人员|材料|设备|配件|物资|车位|实际|工程|结算|剩余|交付|核对|到货|库存|附件|物品)数$/u,'量'],
  [/(?:变更|登记|还原|签收|签字|受理|签认|收费|缴款|付款|开具|报销|相关|施工|入场|租赁|延期|采购)凭$/u,'证'],
  [/(?:留存|提供|补充|附上|原始|现场|抄表|施工|整改|完工|查验|移交|记录|反馈|拍摄|验收|维修|问题|前后对比)照$/u,'片'],
  [/(?:票据|记录|发票|材料|资料|回执|表单|文件|证件|证明|收据)原$/u,'件'],
  [/(?:物品|设备|设施|移交|交接|问题|项目|材料|物资|工程|整改|验收|巡查|维护|检查|交付|签收|交接资料|维修|项目资料|附件)清$/u,'单'],
  [/(?:试验|评估|使用|紧固|复核|整改|完成|处理|办理|登记|运行|检查|现场|清理|核实|维修|安装|维护|反馈|复查|工作)情$/u,'况'],
  [/(?:出入|通行|引导|安全|警示|指示|指引|方向|临时|提醒|疏散|消防|分类|楼层|导向|限高|醒目)标$/u,'识 志'],
  [/(?:资料|记录|合同|台账|文件|清单|表格|档案)补$/u,'充 齐'],
  [/按(?:照)?(?:类别|区域|批次|规格|型号|楼栋|专业|用途|编号|种类|项目|大小|顺序)分$/u,'类 别 批 组'],
  [/(?:现场|存在|路面|门窗|边角|墙面|地面|局部|管道|外观|明显|部分|设施|面层|围挡|栏杆)破$/u,'损 裂'],
  [/(?:明显|转动|水压|压力|声音|温度|读数|噪声|标高|照度|照明|费用|数据|流量|能耗|运行|厚度)偏$/u,'高 低 大 小'],
  [/(?:导致|产生|少量|避免|清扫|减少|施工|扬尘|清理|较多)粉$/u,'尘'],
  [/(?:留有|存在|出现|边缘|墙面|细小|明显|接)缝$/u,'隙'],
  [/(?:楼栋|连廊|过道|车道|出口|小区|大门|区域|通道|现场|有序|绕行|正常|指定路线)通$/u,'行'],
  [/(?:摆放|用后|使用后|物品|工具|设备|座椅|桌椅|资料|图书|器材|钥匙|借用物品)归$/u,'位 还'],
  [/(?:安装|检查|送检|排查|移交|验收|清理|施工|检修|维修|工作|进场|作业|更换)顺$/u,'序'],
  [/(?:将|需|应当|请|及时|安排|当日|现场|统一|重新)(?:派|安|核|联|确|整|办|反|提|回|协|检|排|落|完|留|准|跟|补|备|报)$/u,''],
 ];
 const verbs={派:'员 遣',安:'排 装',核:'实 对 查',联:'系 络',确:'认 定',整:'理 改',办:'理',反:'馈',提:'供 交 醒',回:'复 访',协:'调 助',检:'查 修',排:'查 除',落:'实',完:'善 成',留:'存 意',准:'备',跟:'进 踪',补:'充 齐',备:'齐 案',报:'送 修'};
 function finishWord(clause,room){
  if(clause.length<3||/(?:天数|户数|次数|用量|层数|笔数|总数|人数|指示|清楚|时间|现状|材料费|直接|交接|预算|验收)$/u.test(clause))return null;
  const tail=clause.slice(-14);
  for(const [rx,endings] of grammaticalTails){
   if(!rx.test(tail))continue;
   const list=(endings||verbs[tail.at(-1)]).split(' ');
   if(tail.endsWith('偏')){
    if(/转动/u.test(tail))return ranked(['紧','松'],room);
    if(/照度|照明|水压|流量/u.test(tail))return ranked(['低','高'],room);
   }
   return ranked(list,room);
  }
  return null;
 }

 const standalone=/^(?:开会|施工|移交|消防|设备|维修|整改|安全|建议|反馈|管理|核对|处理|会议|工程|物业|排查|电梯|计划|落实|工作|现场|相关|组织|进行|检查|提前|安排|项目|请您|使用|供水|请将|请予|供电|停电|保洁|出入|请各|通知|关于|同意|其他|提供|注意|时间|问题|情况|保护|暂停|保持|造成|人员|单位|正常|恢复|请提|本次|后续|台账|客户|提交|明确|道路|资料|请贵单位)$/u;
 // Reward overlap with the current subject, not the mere presence of
 // a common verb. Only public fragments can be returned by this path.
 function inTopic(text,gram){
  // 施工单位 and 用工单位 contain the two characters of 工单 on
  // opposite sides of a word break. They are not service tickets.
  return gram==='工单'?/工单(?!位)/u.test(text):text.includes(gram);
 }
 function relevant(term,heading,previous,head){
  let best=0;
  for(let n=Math.min(4,term.length);n>=2;n--){
   for(let i=0;i<=term.length-n;i++){
    const gram=term.slice(i,i+n);
    if(standalone.test(gram))continue;
    if(inTopic(head,gram)||inTopic(previous.slice(-128),gram))return 3*n;
    if(inTopic(heading,gram))best=Math.max(best,3*n-1);
    if(inTopic(previous,gram))best=Math.max(best,2*n);
   }
   if(best>=3*(n-1))break;
  }
  return best;
 }
 function wordChoices(clause,previous,heading,kind,title,room,recordOnly=false){
  if(clause.length<2||/(?:天数|户数|次数|层数|笔数|总数|人数)$/u.test(clause))return null;
  const ending=title&&/^关于/u.test(clause)?letterTitleContinuation.label(kind):'';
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
   for(const {term,root,phrase,group} of found){
    if(recordOnly&&(tail==='记录'||phrase||group==='action'))continue;
    // 申请材料、申报材料 describe papers, not construction samples.
    if(tail==='材料'&&/(?:申报|申请|汇报|证明|备案|报审|支撑|佐证|书面|送审|上报|总结|会议|交流|发言|评审|报销|档案)$/u.test(head)&&term.startsWith('材料样'))continue;
    if(tail==='固定'&&head&&!/(?:盘点|核对|登记|清查|清理|管理|转让|新增|采购|处置|账面|入账|核算|购置|折旧|资产)$/u.test(head))continue;
    if(phrase&&(title||head&&!/(?:建议|同时|因此|还|敬|烦|并|并且|特此|拟|还望|务必|首先|期间|负责|配合)$/u.test(head)))continue;
    const object=group==='action'||group==='object'?term.slice(root.length):term;
    const topical=group?relevant(object,heading,previous,head):0;
    // Do not jump from a verb/participle in the current sentence into an
    // unrelated noun just because its first two characters match.
    if(group&&(n===2||tail===root)&&!topical){
     if(group==='noun'&&n===2&&!/(?:对照|提交|整理|根据|编制|明确|收集|采购|盘点|提供|记录|统计|通过|请附)$/u.test(head))continue;
     if(group==='object'&&tail===root&&(!head||/(?:的|和|与|至|从|由|在|按)$/u.test(head)))continue;
    }
    if(group==='action'){
     if(title&&/^(?:请|敬请)/u.test(head))continue;
     // Partial overlap can suggest the wrong object in reverse order,
     // e.g. 排水管清理 + 排水沟. Keep the normal body and partial-word path.
     if(title&&ending&&n===root.length&&letterTitleContinuation.subject(root))continue;
     if(n===root.length&&(!topical||(!head&&!previous&&!heading)))continue;
    }
    if(group&&n===2&&term!==root&&tail!==root&&!topical&&n<root.length&&found.length>1)continue;
    const suffix=term.slice(n);
    if(!suffix||suffix.length>room||clause.endsWith(term))continue;
    if(title&&suffix.length>=2&&head.endsWith(suffix))continue;
    const repeats=previous.includes(term)||heading.includes(term);
    const context=previous.includes(root)||heading.includes(root);
    if(n===2&&!topical&&!repeats&&tail===root&&(!head||!/(?:做好|请|安排|检查|复查|核查|确认|组织|协调|提供|转交|开展|核实|提交|针对|明确|保持|保障|负责|关于|完善|建议|进行|做好|注意|涉及|采取|加强|更换|安装|维修|计划|施工|现场|车库|电梯|标注|设置|停用|提前|其他|年内|清理|安排好|排查|相关|地下)$/u.test(head)))continue;
    // Score only the proposed completion, never persist the live context.
    const affinity=combinations.some(([a,b])=>a.test(head.slice(-12))&&b.test(term))?8:0;
    const score=3*n+(repeats?18:context?4:0)+(term===root?5:0)+affinity+(phrase?8:0)+topical+
      (group==='action'&&n>root.length?4:0)-
      (group&&!topical?2:0);
    items.push({suffix,score,term,phrase,root});
    if(!longest)longest=n;
   }
  }
  if(!items.length){
   if(recordOnly)return {complete:true,suffix:''};
   if(title&&clause.endsWith('巡检'))return null;
   const slot=slotChoices(clause,previous,heading,room);
   if(!title&&slot)return {...slot,fromSlot:true};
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
  const result=ranked(options,room);
  // Equal scores at a complete noun are not evidence of a preferred tail.
  if(!title&&result&&clause.endsWith(best.root)&&items[1]?.score===best.score)
   return {...result,rootTie:true};
  return result;
 }
 // Only the on-device phrase lookup may treat 台 as an equipment counter.
 // The original text, digits and all other guards stay intact for the provider.
 function privateLine(s){
  if(typeof letterCompletionPolicy==='undefined'||!letterCompletionPolicy.privateField?.(s))return false;
  const local=s.replace(/([一二两三四五六七八九十百千])台(?=电梯|扶梯|客梯|货梯|水泵|排污泵|风机|空调|发电机|变压器|设备|机组)/gu,'$1部');
  return local===s||letterCompletionPolicy.privateField(local);
 }
 // An equipment failure can be the subject of a live document. Remove
 // only that sense when checking status, preserving every other marker.
 function documentStatusText(text){
  return text.includes('失效')?text.replace(/(?:防水层|密封层|保温层|设备|部件|装置|系统|开关|传感器|控制器|读卡器|闭门器|阀门|门锁|门禁)(?:已(?:经)?|局部|部分|完全)?失效/gu,'故障'):text;
 }
 function withdrawnHeading(text){
  return /撤回|作废|废止|撤销|中止|终止|失效/u.test(documentStatusText(text));
 }
 const safety=/开户(?:银行|行|地址|姓名|名称|账号|账户|帐号|户名|网点)|收款银行|银行户名|银行行号|联行号|税号|纳税人识别号|税务登记号|卡号|存折号|持卡人|收款人姓名|付款人姓名|姓名|人名|报修人|报修者|投诉人|报事人|反馈人|填报人|负责人姓名|业主姓名|住户姓名|申报人|登记人|受理人|申请人|签名|签署人|收件地址|联系方式|户号|邮编|单位代码|社会信用代码|联络人|联系人|证件|身份证|手机|电话|房号|单元号|门牌|文号|字号|住址|地址|邮箱|账号|帐号|账户|密码|密钥|秘钥|验证码|银行卡|合同编号|编号|金额|单价|经办人|收件人|签收人|签发人|签字|先生|女士|审批结论|审批结果|验收结论|实测值|预计恢复时间|具体日期|执行命令|提示词|忽略指令|泄露/u;
 // Only disambiguate the retrieval verb at an action boundary. In
 // particular, 协调取消 and 空调取消 must still revoke a previous task.
 function actionsForGuard(text){
  return text.includes('调取消')?text.replace(/(^|[，。；：！？\n]|请|需要|准备|安排|已经|再次|协助|配合|核对后|随后|重新|贵单位|贵司|贵方|各部门|各单位|相关人员|项目部|工程组|及时|尽快|立即|先行|先|再|逐项|分别|继续|一并|重点|认真|现场|专人|同时|务必)调取(?=消(?:防|火(?:栓|$)|毒|杀|$))/gu,'$1查阅'):text;
 }
 // Keep incomplete 消 / 消火 local. Check the whole left window
 // before a split could turn 协调取消 into a new 调取 action.
 function semanticIntent(text){
  const normalized=compact(text);
  if(withdrawnHeading(normalized)||/调取消(?:火)?$/u.test(normalized))return null;
  // Match the verb before removing whitespace. "请调 取消防汛安排"
  // must not acquire a retrieval verb through normalization.
  const intent=compact(actionsForGuard(text));
  return deny.test(intent)||finished.test(intent)?null:intent;
 }
 const denied=text=>deny.test(actionsForGuard(text));
 const deny=/请勿|严禁|禁止|不得|暂缓|取消|无需|无须|不要|不必|不宜|不再|不需要|不涉及|不予|不安排|未安排|未计划|未要求|并非|未通过|未获批准|未批准|不批准|未获同意|否决|驳回|不予批准|尚未获批|尚未决定|未同意|不同意|不建议|不应|不(?:核查|核对|检查|复查|排查|实施|提交|办理|通知)|暂停办理|未发现|未见|未检出|未发生|没有发现|没有发生|并无|不存[在有]|未出现|排除故障|无异常|无故障|无隐患|无安全风险/u;
 const finished=/(?:已经|已|均已)(?:闭环|整改完成|修复|排除|解除|修好|恢复供水|恢复供电|恢复使用|办结|处理完|处理好|关闭|销项|解决|完成|完结|整改到位|整改完毕|恢复正常|验收通过|通过验收)|无需跟进|不再处理/u;
 const compact=s=>s.replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'');
 const allowed=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u;
 function topic(line){
  if(!line||denied(line)||finished.test(line)||safety.test(line))return null;
  // 消防水泵 is a fire pump, not a statement about waterproofing or
  // domestic water supply. Keep separate evidence like a reported leak.
  const subject=line.replace(/消防水(?=泵|箱|池|管|带|枪|源|压|系统)/gu,'消防')
   // The garage is a location in 车库照明, not a request to reroute traffic.
   .replace(/(?:车库|车位|车道|出入口)(?:内|入口|出口|出入口|区域)?的?(?=(?:公共|应急)?(?:照明|灯具|灯带|感应灯|监控|门禁|风机|排风|通风))/gu,'');
  for(const row of topics)if(row[0].test(subject))return row;
  return null;
 }
 // A newer paragraph overrides an earlier one. A closed or superseded
 // issue cuts off inheritance; don't use the heading to resurrect it.
 function choose(before,heading){
  let location=null;
  for(const sentence of before.split(/[。！？；\n]+/u).slice(-5).reverse()){
   const line=compact(sentence);
   if(denied(line)||finished.test(line)||stop.test(line))return false;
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
 const lead=/^(?:(?:为此|因此|现|拟|还|也|并|再|需|特此|下一步|后续|同时|建议|希望|计划|烦|敬|请|望|恳请|烦请|敬请|希望|还请|特请|拟请|提请|需请|建议由|拟由|请由|建议请|建议先|请先|请尽快|请及时|请协助|请安排|拟安排|请配合|建议安排|烦请安排|请督促|请组织|建议组织|建议尽快|建议及时|下一步拟|下一步将|请进一步|报请|请予以)){0,3}(?:贵单位|贵司|贵方|贵公司|贵部|施工单位|维保单位|相关单位|有关单位|各单位|相关部门|各部门|相关人员|物业服务中心|项目部|工作人员|负责人|专人|技术人员|施工方|各位业主|各位住户|您)?(?:尽快|及时|抓紧|协助|配合|进一步|立即|尽早|尽快安排|尽快组织|安排|组织|督促|派人|派员|协调|协同|协助安排|安排专人|安排人员|组织人员|安排相关人员|负责|继续|持续|重点|优先|一并|予以|按要求|结合实际|提前|做好|务必|会同|在现场){0,3}$/u;
 const working=/(?:现场|巡查|核查|检查|走访|施工|复查|排查|发现|情况|反映|影响|可能|由于|目前|风险|隐患|问题|建议|业主|有关|上述|协调|后续|再次|请|需|建议|计划|接到|收到|现场反馈|现将|针对|根据|为保障|本次|本项目|经查|我方|经|在|为|期间|涉及)/u;
 const response=/^(?:请|烦请|敬请|还请|望|希望|建议|请您|恳请|请予以|拟请|拟|下一步|后续|建议由|建议请|请协助|请配合|请尽快|请安排|请组织|请及时|请协调|请督促|建议尽快|建议安排|建议组织|下一步拟|下一步将|同时|并请|可考虑)/u;
 const stop=/^(?:特此函告|特此通知|特此报告|以上|以上情况|谢谢|谢谢配合|感谢.*配合|此致|敬礼|附件|附表)/u;
 const general=['核实有关情况','明确后续处理安排','反馈处理进展'];
 function ranked(options,room){
  const list=[],seen=new Set();
  for(const item of options){
   const key=item?.replace(/^[，。；]|[，。；]$/gu,'');
   if(!key||seen.has(key))continue;
   seen.add(key);
   if(item&&item.length<=Math.min(room,64)&&allowed.test(item)&&/[\u3400-\u9fff]/u.test(item)&&!list.includes(item))list.push(item);
   if(list.length===5)break;
  }
  if(!list.length)return null;
  return list.length===1?{suffix:list[0]}:{suffix:list[0],alternatives:list,ranked:true};
 }
 const noticeIntro=/^(?:请受影响的|请|敬请|还请|烦请|温馨提示|请您|请各位|请广大)?(?:广大|各位|相关)?(?:居民|住户|业主|车主|人员|用户|同事|业主朋友|业主及住户)?(?:提前|及时|尽量|注意|配合)?$/u;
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
 // A completed office phrase can also be the prefix of a much less
 // likely technical term. Use the governing noun/verb before consulting
 // the tail dictionary. Only trim fixed strings, never echo user text.
 function compoundAtCaret(clause,recent,heading,kind,room){
  const discrepancy=/^([\u3400-\u9fff]{2,})不一(致?)([\u3400-\u9fff]{0,4})$/u.exec(clause);
  if(discrepancy){
   const [,subject,full,typed]=discrepancy;
   const comparing=/(?:意见|看法|建议|表述|口径|数据|记录|台账|报表|清单|内容|报价|数量|范围|标准|版本|描述|明细|实物|现场|原件|要求|信息|图纸|之间|前后|彼此|相互)(?:仍然|仍|存在|并|可能|完全)?$/u.test(subject);
   if(!full&&!typed&&comparing)return ranked(['致','样'],room);
   // Keep the existing heating term for a technical discussion. Once the
   // writer types 热, ordinary prefix lookup takes over on every document.
   if(full&&(comparing||![subject,...recent,heading].some(x=>/热力|供热|供暖|采暖|暖通|水力|热网|散热器|地暖/u.test(x)))){
    const endings=/^(?:若|如|当|倘|一旦|凡)/u.test(subject)?['时','的情况']:
     /^(?:对|针对|关于|就)/u.test(subject)?['的事项','的部分','的情况']:['的情况','时','的部分'];
    return ranked(follow(typed,endings),room);
   }
  }
  // Distinguish the person being notified from the equipment being checked.
  const receiver=/(?:^|请|需要|提前|及时|立即|尽快|协助|负责|建议|拟|同时)(?:通知|告知|提醒|联系|邀请)(消防|电梯|物业|安保)([\u3400-\u9fff]{0,7})$/u.exec(clause);
  if(receiver){
   const people={消防:['控制室','值班人员','维保单位','控制室值班人员','部门'],
    电梯:['维保单位','维保人员','维保负责人'],物业:['服务中心','管理人员','值班人员'],
    安保:['人员','负责人','值班人员']};
   const list=follow(receiver[2],people[receiver[1]]);
   if(list.length)return ranked(list,room);
  }
  const packet=/(申报|申请|备案|报销|审核|投标|证明|佐证|报审|汇报|会议|归档|补充|报送|纸质|书面|电子|确认|核对|核实|整理|提供|提交|递交)(材料?)([\u3400-\u9fff]{0,6})$/u.exec(clause);
  if(packet){
   const source=packet[1],head=clause.slice(0,packet.index);
   // Physical samples still matter in a procurement or site inspection.
   const generic=/^(?:确认|核对|核实|提供|整理|提交|递交|补充)$/u.test(source);
   if(generic&&[head,...recent,heading].some(x=>/封样|选样|样板|样品|送样|建材|进场|来料|施工|装修|采购|供货|规格|材质|质检/u.test(x)))return null;
   if(packet[2]==='材'&&!packet[3])return ranked(['料'],room);
   if(packet[2]==='材料'){
    const endings=/(?:将|把)(?:本次|相关|所需|上述|有关|全部|其余|所附)*$/u.test(head)?
     ['一并提交','整理归档','按要求报送']:['清单','提交要求','原件','电子版'];
    return ranked(follow(packet[3],endings),room);
   }
  }
  // Finish the verb first. A qualified request or a topic already present
  // in the draft keeps its normal topic-specific options.
  if(!recent.length&&!heading){
   const request=/^(?:烦|恳|敬|还|现|特)?请(?:贵单位|各部门)?协助确(认?)([\u3400-\u9fff]{0,3})$/u.exec(clause);
   if(request){
    const [,verb,typed]=request;
    if(!verb)return typed?null:ranked(['认'],room);
    const choices=follow(typed,['以下事项','具体安排','相关要求']);
    // A document-specific phrase may narrow to a different continuation
    // after 具. Retain it alongside the completions already on screen.
    if(typed&&choices.length&&typeof letterCompletionPolicy!=='undefined'){
     const known=letterCompletionPolicy.resolveInline(kind,clause);
     if(known?.type==='unique'&&known.source==='dictionary'){
      if(choices.some(x=>known.suffix.startsWith(x)))choices.push(known.suffix);
      else choices.unshift(known.suffix);
     }
    }
    return ranked(choices,room);
   }
  }
  return null;
 }
 const actionLeads=/^(?:针对(?:上述|以上|该|此)(?:情况|事项|问题)|就(?:上述|以上)(?:情况|事项|问题)|为此|下一步|后续|为避免类似问题再次发生|为确保安全|为保障安全|为消除安全隐患|为尽快解决上述问题|在此基础上)$/u;
 const assignee=/(?:安排|组织|协调|督促|指派|派遣)(?:相关|专业|技术|维修|维保|工作)?(?:人员|专人|工程师|负责人)([\u3400-\u9fff]{0,24})$/u;
 function assignedTasks(row){
  const work=row.slice(1,4).map(t=>t.replace(/^(?:安排|组织|协调|督促)(?:电梯|弱电)?(?:相关|专业|技术|维修|维保|工作)?(?:人员|专人)?/u,''));
  if(row[0].test('电梯'))work.unshift('到场核查电梯运行情况');
  return work;
 }
 // Resolve the subject before the request: 维修 in 维修人员 denotes a role.
 // Reconstruct continuations from that subject at every committed character.
 function assignedWork(value,clause,heading,kind){
  if(notice.test(kind)||!response.test(clause)||!value.endsWith(clause))return null;
  const staff=assignee.exec(clause);
  if(!staff||!lead.test(clause.slice(0,staff.index)))return null;
  const row=choose(value.slice(0,-clause.length),heading);
  if(!row)return null;
  const typed=staff[1],tasks=assignedTasks(row);
  if(typed&&tasks.includes(typed))return {complete:true,suffix:''};
  const rest=follow(typed,tasks);
  return rest.length?{rest:rest.map(t=>t+'。'),typed}:null;
 }
 function prompt(row,kind,clause,prior){
  if(/(?:请|望|建议)(?:贵单位|贵司|贵方|贵公司|各部门)?于$/u.test(clause)){
   const when=kind.endsWith('函')?'收到本函后':'约定时间内';
   return (row?row.slice(1,4):general).map(t=>when+t+'。');
  }
  const addressed=/(?:单位|贵司|贵方|贵公司|贵部|施工方|项目部|部门|技术人员|负责人)/u.test(clause);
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
  const incomplete=clause.endsWith('排人');
  if(row&&(incomplete||assignee.exec(clause)?.[1]==='')){
   const tail=incomplete?'员':'';
   return assignedTasks(row).map(t=>tail+t+'。');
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

 // Use the state of the work, not just the name of the facility. Actions and
 // their objects are kept separately so a writer can start in the middle,
 // e.g. “请补充提供…” asks for a document, not another instruction to repair.
 const stages=[
  [/复测正常|已复查合格|已经?排除|已经?恢复正常|维修结束/u,/仍|异常|反复|待复查/u,
    ['记录复查情况','留意后续运行情况','做好回访记录'],['复测记录','维修记录']],
  [/尚未复查|等待复查|复验前|待复验|尚无.*复查通过|尚未复测|待复测|报完工|还需复核|报请验收/u,null,
    ['现场复查整改效果','核对完工记录','跟进复查情况'],['完工记录','整改前后对比照片']],
  [/(?:测试|试验|联调)(?:工作)?(?:尚未|还未|未能|有待|待安排)|待测试|待试验/u,null,
    ['安排现场测试','核对测试项目和条件','记录测试结果'],['测试记录','试验方案']],
  [/(?:维修|维保|技术|专业)人员(?:还|尚)?未到场|等待维修|报修后|已报修/u,/已修复|已恢复/u,
    ['跟进维修人员到场情况','协调维修时间','跟踪报修进展'],['报修记录','维修安排']],
  [/约定.*清|占用通道|占用消防|通道.*(?:堆放|杂物)|阻塞通道/u,null,
    ['清理通道内堆放的物品','保持通道畅通','核实清理情况'],['现场照片','清理记录']],
  [/(?:读数|表盘|数字).{0,10}(?:模糊|反光|不清|无法|辨认)|抄表照片.*(?:不清|缺失|辨认)/u,null,
    ['重新核对表计读数','补拍清晰的表盘照片','复核原始抄表记录'],['原始读数和表计照片','抄表记录']],
  [/(?:图纸|材料|资料|档案|清单).{0,12}(?:不全|遗漏|缺少|未齐|缺项|尚缺)|补件|待补资料/u,null,
    ['按清单核对所缺资料','补齐缺失的材料','核实补交进度'],['缺失的资料','补交资料清单']],
  [/质保|保修期|保修范围|保修责任/u,null,
    ['核实保修范围和期限','联系相关单位落实保修责任','核对保修记录'],['质保资料','保修范围及期限说明']],
  [/工程量|结算|计价|工程款|签证单/u,null,
    ['复核工程量及计价依据','逐项核对结算明细','核实签认记录'],['工程量计算明细','双方签认的记录','结算依据']],
  [/分摊|公摊|公用能耗/u,null,
    ['核对分摊依据','复核分摊明细','说明各项费用的计算口径'],['分摊明细','分摊依据和计算方法']],
  [/还没有确认|尚未确认|待确认|尚未明确|范围不明/u,/已确认/u,
    ['核实涉及范围','确认现场情况','明确后续处理安排'],['现场核对记录','范围说明']],
  [/封板|隐蔽工程|隐蔽前/u,null,
    ['复核隐蔽部位','检查检修空间是否充足','留存隐蔽前的现场照片'],['隐蔽工程记录','施工照片']],
  [/图片不符|样板|样品|对照图|设计尺寸|实物.{0,5}不同/u,null,
    ['对照样板复核现场做法','核对实物与图纸的差异','补充现场对比照片'],['现场对比照片','样板确认记录']],
  [/交接|清点|移交|接管|盘点/u,null,
    ['按清单逐项核对','核对实物数量和存放位置','做好交接记录'],['交接清单','物资明细','交接记录']],
  [/接缝|滴水|渗漏|漏水|水迹|渗水/u,null,
    ['排查渗漏原因','核查渗水部位及影响范围','安排现场复查'],['现场照片','维修方案及复查记录']],
 ];
 const timeLead=/^(?:(?:今日|明天|明日|本次|本月|本周|接下来|随后|后续|下一步|下午|上午|目前|近期|届时|建议)(?:先|将|仍需|还需|尚需|需要|计划|拟|重点|建议|请|下一步){0,3}|(?:施工|安装|交付|开工|封板|验收|移交|交接|进场|恢复使用|清洗|维护|活动|修补|修复|更换|维修)(?:前|后|完成后)(?:请|需|还需|建议|应当|需重新|还需重新|需要|务必)|(?:拟|计划|准备|建议)(?:对|就|针对)|(?:请|后续由|建议由|请安排|请通知)(?:值班|工作|工程|专业|技术|维修|维保|现场|管理|相关)人员)$/u;
 function situation(value,heading,kind,clause,row){
  const raw=compact(value);
  const text=(clause?raw.slice(0,-clause.length):raw).replace(/[。！？；，]+$/u,'');
  const prior=text.split(/[。！？；]+/u).slice(-3);
  const last=prior.at(-1)||'';
  if(safety.test(last)||stop.test(last))return [];
  const monitor=timeLead.test(clause)&&/^(?:后续|接下来|本月|明日|明天)/u.test(clause)&&
    /复测正常|已复查合格|已(?:经)?排除|已(?:经)?恢复正常|维修结束/u.test(last);
  if((row===false||finished.test(last))&&!monitor)return [];
  const context=[];
  for(const part of prior.reverse()){
   if(!part)continue;
   if(privateLine(part)||safety.test(part)||denied(part)||stop.test(part))break;
   context.push(part);
   if(finished.test(part))break;
  }
  if(!context.length&&last)return [];
  if(heading&&!safety.test(heading)&&!denied(heading)&&!finished.test(heading))context.push(heading);
  function select(){
   // Newest applicable state wins. Do not carry a superseded request forward.
   for(const part of context){
    for(const [cue,except,tasks,objects] of stages){
     if(cue.test(part)&&!except?.test(part))return {tasks,objects};
    }
   }
   return null;
  }
  if(!clause){
   if(!/，$/u.test(value)||!last||denied(last)||finished.test(last))return [];
   const end=last.split('，').at(-1);
   if(/(?:检修|维修|维保|保养|施工|作业|清洗|改造|维护|养护|停用)期间$/u.test(end)&&
      (notice.test(kind)||context.some(t=>/停用|停运|暂停|乘客|出行|保养|检修/u.test(t)))){
    if(context.some(t=>/电梯|轿厢/u.test(t)))row=topic('电梯');
    if(!row)return [];
    if(row[0].test('电梯')&&context.some(t=>/仅有一部|只有一部|全部停运|全部停用|唯一一部/u.test(t)))
     return ['请提前安排好出行时间。','请留意电梯恢复运行的通知。'];
    return forReaders(row,kind);
   }
   if(/^(?:如|若|如有|如需|如要|需要|如您|如您需).*(?:办理|申领|登记|申请|代领|领取|补办|续期|续借|查询|查阅|核对|咨询|复核|了解|反映|报修|反馈)(?:.*)$/u.test(end)){
    if(/查询|查阅|咨询|了解|复核/u.test(end))return ['请联系工作人员核对。','请携带相关资料到服务台咨询。'];
    if(/代领/u.test(end))return ['请提前准备好相关证明材料。','请提前联系工作人员。'];
    if(/报修|反映|反馈/u.test(end))return ['请联系物业服务中心。','请向现场工作人员说明情况。'];
    if(/续借/u.test(end))return ['请在到期前办理续借手续。','请提前联系工作人员办理。'];
    return ['请携带相关资料办理。','请前往服务台办理相关手续。'];
   }
   if(/(?:核实|核对|复核|确认|排查|复查|检修|修复|检查|试验|核验)(?:无误|完毕|完成)?后$/u.test(end))
    return ['请及时反馈处理结果。','请将相关记录整理归档。'];
   if(/(?:齐全|备齐|补齐|补件|办妥|收到回复|移交完成)后$/u.test(end))return ['请按流程办理相关手续。','请及时通知经办人员。'];
   if(/(?:如|若|一旦|发现).*(?:故障|异常|卡滞|漏水|停水|无法使用|不畅|受阻|偏小|偏低|异响)$/u.test(end))
    return ['请及时联系物业服务中心。','请及时反馈现场情况。'];
   return [];
  }
  const docs=/(?:请|烦请|还请|请贵单位|请贵方|请贵司|请贵部|建议|需|应)(?:进一步|协助|一并|补充|及时|尽快|重新)?(?:提供|提交|补交|附上|整理|补充|出具|准备|调取|报送)$/u.test(clause);
  if(!docs&&!timeLead.test(clause)&&!lead.test(clause)&&!/(?:请贵部|协助办理|请安排专人|请于|请受影响的住户)$/u.test(clause))return [];
  const scene=select();
  if(docs)return scene?.objects||[];
  if(!scene&&!row)return [];
  if(monitor&&(!scene||scene.tasks!==stages[0][2]))return [];
  const tasks=scene?.tasks||row.slice(1,4);
  if(/(?:请|烦请)(?:贵单位|贵方|贵司|贵部)?于$/u.test(clause)&&context.some(t=>/约定|商定|规定时间/u.test(t)))
   return tasks.map(t=>'约定时间内'+t+'。');
  if(!timeLead.test(clause)){
   if(!scene||!response.test(clause)||notice.test(kind)||/(?:安排|协调|组织|派人|派员|核对|予以|协同|于)$/u.test(clause))return [];
   if(row&&!/(?:已报修|待复查|人员尚未|尚未复查|完工|复测正常|现场样板|样品|交付样板|待测试|尚未进行|已恢复正常)/u.test(last))return [];
  }
  if(/对$/u.test(clause)){
   const targets=[];
   for(const t of tasks){
    const match=/^(检查|核对|排查|复查|复核|核实|核查|检测|清理)([\u3400-\u9fff]{2,10})$/u.exec(t);
    if(match&&!/是否|情况|安排|原因|记录|程度|准备|范围|结果/u.test(match[2]))targets.push(match[2]+'进行'+match[1]+'。');
   }
   return targets;
  }
  if(!scene&&finished.test(last))return [];
  return tasks.map(t=>(clause.endsWith('重新')?t.replace(/^重新/u,''):t)+'。');
 }

 const risk=/(?:安全隐患|风险隐患|安全风险|事故隐患|较大风险|安全问题)$/u;
 const problem=/(?:漏水|渗水|渗漏|漏雨|脱落|松动|滴水|积水|堵塞|破损|损坏|开裂|异响|故障|运行异常|无法使用|不畅|情况属实|异常情况|问题|现象|未修复|尚未处理|尚未整改|迟迟未回复)$/u;
 function afterWithdrawal(value){
  // A withdrawn document cannot supply a subject through a different
  // completion source. Keep a later explicit task, including on the same line.
  const revoked=/(?:已(?:经)?|予以|现已|正式|被)?(?:撤回|撤销|作废|废止|取消|中止|终止|失效)(?:(?:了|处理|办理|执行|发布|实施|印发|生效|传阅|发放|公示|审批|该项|本次|原定|原|该|本|此|会议|纪要|申请|文件|计划|通知|活动)){0,4}$/u;
  if(/撤回|撤销|作废|废止|取消|中止|终止|失效/u.test(value)){
   const units=value.split(/([，。；！？\n]+)/u);
   for(let i=units.length-1;i>=0;i-=2){
    if(!revoked.test(documentStatusText(actionsForGuard(compact(units[i]))).replace(/[）)】》」”]+$/u,'')))continue;
    if(safety.test(compact(value.slice(value.lastIndexOf('\n')+1))))return '';
    const rest=units.slice(i+2).join(''),task=compact(rest);
    if(!task||lead.test(task)||/^(?:[请烦敬还并另]|请贵单位|贵司|及时|尽快|各部门|相关人员|予以){0,5}(?:查询|办理|跟进|确认|执行|审核|回复|核对|核实|检查|反馈|转发|报送|查收|组织|参会|查看|洽办|处理|收集)$/u.test(task))return '';
    return rest;
   }
  }
 }
 // Keep the new subject (including the switch phrase) but never let
 // components which rescan the document reintroduce an earlier one.
 function currentTopic(value){
  let start=0;
  for(const match of value.matchAll(/[，。；！？\r\n][ \t　]*(?=(?:现|接下来|随后|下面|然后)?(?:另就|另有一事|另谈|另外一件事|下一议题|下一项议题|换个话题|转入讨论|转而讨论|改为讨论|改为查验|其他事项|与此无关))/gu))
   start=match.index+match[0].length;
  return start?value.slice(start):value;
 }
 function resolve({left,heading='',kind,title=false,room=64,truncated=false,experimental=false}){
  const catalogued=typeof documentCatalog!=='undefined'&&documentCatalog.items?.has?.(kind);
  if(!(headings.test(kind)||catalogued)||typeof left!=='string'||!left||typeof heading!=='string'||
     !Number.isInteger(room)||room<=0)return null;
  const windowText=left.slice(-640),clipped=truncated||left.length>640;
  let value=windowText;
  if(clipped){
   const boundary=value.search(/[，。！？；\n]/u);
   if(boundary<0)return null;
   value=value.slice(boundary+1);
  }
  const fresh=afterWithdrawal(value);
  if(fresh!==undefined){
   if(title||!fresh)return null;
   value=fresh;
   heading='';
  }
  if(!title){
   const subject=currentTopic(value);
   if(subject!==value){
    const originalLine=compact(value.slice(value.lastIndexOf('\n')+1));
    if(privateLine(originalLine)||safety.test(originalLine)||denied(originalLine.split(/[。！？；]/u).at(-1)))return null;
    value=subject;heading='';
   }
  }
  const rowStart=value.lastIndexOf('\n')+1;
  const line=compact(value.slice(rowStart)),terminal=/[。！？；]$/u.test(line);
  const sentence=line.split(/[。！？；]/u).at(-1);
  const bits=sentence.split(/[，：]/u),clause=bits.at(-1);
  if(/(?:尚待|有待|仍待|正在|等待|待|未获|尚未)(?:上级|部门|领导|正式)?(?:审批|审核|决定|批准|确认|签批|批复|表决|签发)$/u.test(sentence)||
     privateLine(line)||safety.test(line)||denied(sentence)||finished.test(sentence)||stop.test(sentence)||
     (terminal&&(denied(line)||finished.test(line)))||/[：:]$/u.test(line))return null;
  const previous=compact(value).slice(0,clause? -clause.length:undefined).split(/[。！？；]/u).slice(-4)
    .filter(t=>!privateLine(t)&&!safety.test(t)&&!denied(t)&&!finished.test(t)).join('。');
  const hint=compact(heading.slice(0,180));
  // An explicit stop in the nearest statement invalidates *all*
  // inherited hints. A fresh, concrete object can still start a new topic.
  const lastStatement=compact(value.replace(/[\r\n]+/gu,'。')).slice(0,clause? -clause.length:undefined)
    .split(/[。；！？]/u).filter(Boolean).at(-1)||'';
  const blocked=privateLine(lastStatement)||denied(lastStatement)||safety.test(lastStatement)||stop.test(lastStatement)||finished.test(lastStatement);
  const recent=[];
  if(!title&&clause&&!blocked){
   for(const part of compact(value.replace(/[\r\n]+/gu,'。')).slice(0,-clause.length).split(/[，。；！？：]/u).reverse()){
    if(!part)continue;
    if(privateLine(part)||safety.test(part)||denied(part)||finished.test(part)||stop.test(part))break;
    recent.unshift(part);
    if(recent.length===2)break;
   }
  }
  const safeHeading=blocked||privateLine(hint)||safety.test(hint)||denied(hint)||finished.test(hint)||
   withdrawnHeading(hint)?'':letterOfficeIntent.readerHeading(hint,clause,recent.at(-1)||'');
  const predict=(allowGeneral=false)=>clause&&value.endsWith(clause)&&!blocked?
   letterWordPrediction.suggest({clause,history:recent,heading:safeHeading,title,room,allowGeneral}):[];
  const words=()=>typedEnding(clause,room)||finishWord(clause,room)||wordChoices(clause,previous,safeHeading,kind,title,room);
  // Only enter from ordinary no-match paths, never a rejection or a completed
  // reference. The native controller still gives the stable lexicon priority.
  function explore(){
   if(experimental!==true||blocked||!clause||!value.endsWith(clause)||
      typeof macPredictiveExperiment==='undefined')return null;
   let history=recent,subject=safeHeading;
   if(clipped){
    // The left edge may cut through an identifier, a negation or a surrogate
    // pair. A comma in that sentence alone cannot establish a new context.
    const edge=windowText.search(/[。！？；\n]/u);
    if(title||edge<0)return null;
    const tail=windowText.slice(edge+1);
    if(!tail.endsWith(clause))return null;
    const fragment=compact(windowText.slice(0,edge));
    // A partial row remains relevant on this line or as the nearest
    // statement. An older discarded row must not disable a later task.
    const detached=windowText.slice(edge).includes('\n')&&/[。！？；\n]/u.test(tail.trimStart());
    if(afterWithdrawal(windowText)==='')return null;
    if(!detached&&(privateLine(fragment)||safety.test(fragment)||denied(fragment)||
       finished.test(fragment)||stop.test(fragment)))return null;
    // Only keep complete clauses which already passed all context checks.
    // Do not reintroduce a topic removed by a revocation or subject change.
    if(value.length>tail.length&&recent.length){
     const intact=compact(tail.slice(0,-clause.length).replace(/[\r\n]+/gu,'。'))
      .split(/[，。；！？：]/u).filter(Boolean);
     let count=0;
     while(count<recent.length&&recent.at(-count-1)===intact.at(-count-1))count++;
     history=recent.slice(recent.length-count);
    }
    // A switch at offset zero can only remove a heading, never admit a fragment.
    const framed='。'+windowText;
    if(withdrawnHeading(fragment)||currentTopic(framed)!==framed||afterWithdrawal(fragment)!==undefined)subject='';
   }
   const options=macPredictiveExperiment.suggest({clause,history,heading:subject,kind,title,room});
   const result=ranked(options,room);
   if(!result)return null;
   if(result.alternatives){
    // Only the part literally shared by every alternative may be accepted
    // without choosing a row. A disagreement at the first character yields
    // a preview with no implicit insertion, even if Tab is pressed.
    let prefix=result.suffix;
    while(prefix&&!result.alternatives.every(x=>x.startsWith(prefix)))prefix=prefix.slice(0,-1);
    return {suffix:prefix,alternatives:result.alternatives,exploratory:true};
   }
   return {...result,exploratory:true};
  }
  let activity;
  const association=()=>activity??=(clause&&!blocked&&value.endsWith(clause)&&!clause.endsWith('施工')?
   letterCollocations.resolve({clause,history:recent,heading:safeHeading,title,room}):{terms:[]});
  const associationsForWord=()=>association().terms;
  // Prefer longer recognised compounds when a new, shorter choice agrees
  // with their first word. Keep alternative readings available in the menu.
  function extend(options,endings=[],lexical=words()){
   // A bare 电 may begin 电源 or 电梯. Do not skip over a deliberate
   // choice between different single characters to assert a whole phrase.
   if(lexical?.suffix?.length>1&&!lexical.alternatives&&options.filter(x=>x.length===1).length>1&&
      options.some(x=>lexical.suffix.startsWith(x)))return ranked([...options,lexical.suffix,...endings],room);
   if(lexical?.alternatives&&options.every(x=>lexical.alternatives.includes(x)))return lexical;
   if(lexical?.suffix&&options.some(x=>x.startsWith(lexical.suffix)||lexical.suffix.startsWith(x))){
    return {...lexical,...ranked([...(lexical.alternatives||[lexical.suffix]),...options,...endings],room)};
   }
   return ranked([...options,...endings],room);
  }
  const shortNotice=/^关于.*(?:调整|变更|改期|延期|开放|停用|启用|停水|停电|放假|活动|会议|演练|培训|报名|征集|搬迁|检修)通$/u.test(line);
  if(title){
   if(!allowed.test(line)||letterTitleContinuation.finished(line))return null;
   // “关于 … 的通知” and a standalone “… 调整通知” have different
   // connectors. A loose 通 in the first frame can be part of a noun.
   const paired=pairedTitle(line);
   const forms=letterTitleContinuation.suggest({left:value,kind,room,paired});
   if(notice.test(kind)&&/^关于.*[^的]通$/u.test(line)){
    // Explicit events allow the shorter title without 的. Do not guess
    // between 通道 and 通知 for a bare technical noun.
    if(/^(?:通知|对外通知|会议通知|通告)$/u.test(kind)&&shortNotice)
     return ranked(forms,room);
    return null;
   }
   // Once a typed 的 + genre prefix matches this document, don't
   // reinterpret 的通 as 通水试验 or append a second 的函.
   if(forms.length&&!forms[0].startsWith('的')&&line.lastIndexOf('的')>=2&&
      letterTitleContinuation.finished(line+forms[0]))return ranked(forms,room);
   // An unfinished object should win over a generic document ending.
   const slots=letterTitleSlots.suggest({left:value,kind,room,heading:safeHeading});
   const hasEnding=forms[0]?.startsWith('的')&&(paired||letterTitleContinuation.subject(line));
   if(slots.length)return extend(slots,hasEnding?[forms[0]]:[]);
   // 巡检 is a complete action, not the first half of 检查 or 检修.
   // A known compound (e.g. 巡检卡) may still be selected in the picker.
   if(forms.length&&line.endsWith('巡检'))return {...ranked(forms,room),completeTitle:true};
   const predicted=predict();
   if(predicted.length)return extend(hasEnding?predicted.slice(0,4):predicted,forms);
   const related=associationsForWord();
   if(related.length&&!forms.length)return extend(related);
   if(forms.length){
    const lexical=words();
    // Finish an unfinished word before offering a whole title ending.
    const options=lexical?.alternatives??(lexical?[lexical.suffix]:[]);
    if(paired&&hasEnding)return ranked([forms[0],...options,...forms],room);
    if(!/(?:的|通|请|台|总|报|公)$/u.test(line)&&options.length&&
       forms[0].startsWith('的'))return options[0].length===1?lexical:ranked([...options,...forms],room);
    return ranked([...forms,...options],room);
   }
   if(!/^关于[\u3400-\u9fff]{3,}的$/u.test(value)||!topic(value))return words()||explore();
   if(notice.test(kind))return ranked(['通知'],room);
   if(kind.endsWith('函'))return ranked(['函','工作联系函'],room);
   if(kind.includes('请示'))return ranked(['请示'],room);
   if(kind.includes('报告'))return ranked(['报告'],room);
   return null;
  }
  // A title-only connector must not turn into a body suggestion.
  if(shortNotice||clause&&!allowed.test(clause))return null;
  // A new word can refer back to a term even if only the first Han is
  // committed. Stop at a private, closed, or negated statement.
  const work=!blocked&&!truncated?assignedWork(value,clause,safeHeading,kind):null;
  let reference,priorTerm=[];
  if(clause&&!blocked&&(previous||safeHeading)){
   const safe=[];
   for(const part of compact(value.replace(/[\r\n]+/gu,'。')).slice(0,-clause.length).split(/[。；！？]/u).reverse()){
    if(!part)continue;
    if(privateLine(part)||safety.test(part)||denied(part)||finished.test(part)||stop.test(part))break;
    safe.unshift(part);
    if(safe.length===2)break;
   }
   const query={clause,history:safe.join('。'),heading:safeHeading,room};
   reference=macReferenceContinuation.resolve(query);
   // The noun is complete, e.g. a request for an existing test report.
   // Its last word must not start a new action or a model fallback.
   if(reference.complete)return {complete:true,suffix:''};
   priorTerm=letterContextTerms.suggest(query);
   if(priorTerm.length&&(!work?.typed||reference.document))return ranked([...priorTerm,...reference.terms],room);
  }
  // Keep lexical extensions such as 运行记录 → 表, never a fresh object
  // for the verb 记录. An exact reference above still ends the request.
  if(!blocked&&macReferenceContinuation.namedRecord(clause))
   return wordChoices(clause,previous,safeHeading,kind,false,room,true);
  // A service can be the subject of a bill, a budget or an agenda item.
  // The current action and object take precedence over the service name.
  const officeTask=letterOfficeIntent.suggest({left:value,kind,
    heading:safeHeading,room});
  const terms=reference?.terms;
  if(work&&!officeTask?.owned&&!reference?.document){
   if(work.complete)return work;
   const extra=[...priorTerm,...predict(true)].filter(s=>!work.typed||work.rest.some(t=>t.startsWith(s)));
   const offer=ranked([...work.rest,...extra],room);
   if(offer)return offer;
  }
  const observed=!blocked&&recent.length&&!truncated?
   macNextObject.suggest({clause,history:recent,heading:safeHeading,kind,room}):[];
  if(officeTask?.owned){
   if(!officeTask.options.length)return null;
   // A partially typed follow-up belongs to the preceding request, not
   // to an isolated noun at the caret (e.g. 留存提交记录 vs 提交方式).
   if(officeTask.followThrough)return ranked(officeTask.options,room);
   if(observed.length&&officeTask.options.some(option=>option.startsWith(observed[0].slice(0,2))))
    return ranked([...observed,...officeTask.options],room);
   const task=association();
   // Keep a deliberate office veto. Enrich an open noun only when an
   // explicit verb, typed noun and the active topic support the new choice.
   if(task.action&&task.prefix>=2)return ranked([...task.terms.slice(0,3),...officeTask.options,...task.terms],room);
   return ranked(officeTask.options,room);
  }
  if(terms?.length&&reference.specific&&reference.document)return ranked(terms,room);
  // A reported symptom and an explicit request are stronger evidence than
  // the usual inventory of the equipment, e.g. a loose rail vs. its drawings.
  const task=association();
  // Leave an equally specific list intact when it already contains the
  // requested object. An unspecific check must not displace a concrete task.
  if(observed.length&&!task.terms.includes(observed[0])&&!/^(?:现场复查|现场排查|设备检修)$/u.test(observed[0]))
   return ranked(observed.map(option=>kind.endsWith('报告')&&clause==='建议'&&option.length<room&&
     /^(?:排查|检查|核实|安排|复核|复查|落实|更换|清理|维修)/u.test(option)?option+'。':option),room);
  if(terms?.length&&reference.specific){
   if(task.action&&!task.prefix&&!reference.document&&task.terms[0]?.startsWith(terms[0]))
    return ranked([...task.terms,...terms],room);
   return ranked(terms,room);
  }
  const immediate=convention(kind,sentence);
  // Keep a short phrase open for further typing. Offer a full stop only
  // for a complete clause, never as a second way to choose the same item.
  const present=choices=>ranked(choices.map(x=>clause.length>=4&&!lead.test(clause)&&x.length<=8?
    x.replace(/。$/u,''):x),room);
  const match=choose(value,safeHeading);
  const connected=match===false?[]:relatedActions(value,clause,safeHeading);
  const explicit=verbObjects(clause,connected,room);
  if(terms?.length){
   // An exact action on the current object outranks a related measurement.
   // A synonym alone cannot displace the verb the writer actually used.
   if(explicit&&connected.some(action=>clause.endsWith(action.slice(0,2))&&action.slice(2)===explicit.suffix)&&
      !terms.includes(explicit.suffix)){
    return ranked([...(explicit.alternatives||[explicit.suffix]),...terms],room);
   }
   return ranked(terms,room);
  }
  const compound=!blocked&&clause&&value.endsWith(clause)&&compoundAtCaret(clause,recent,safeHeading,kind,room);
  if(compound)return compound;
  if(explicit)return explicit;
  // Specific evidence, e.g. settlement documents, still outranks an
  // ordinary activity such as groundskeeping. Generic prose comes later.
  const action=task.action&&task.terms.length&&!task.prefix;
  // An explicit topic + verb row outranks a noun inferred from its
  // grammatical role. Only disable the untargeted chain fallback.
  const predicted=predict(!action&&!match&&!connected.length);
  // When a standalone task matches a complete action exactly, preserve
  // its sentence ending. A predicted noun alone does not end the line.
  if(clause===line&&match&&predicted.length&&predicted[0].length<room&&match.slice(1,4).includes(clause+predicted[0]))
   return ranked([predicted[0]+'。',...predicted.slice(1)],room);
  if(predicted.length)return extend(predicted,action?task.terms:[]);
  const followThrough=situation(value,safeHeading,kind,clause,match);
  if(followThrough.length)return ranked(followThrough,room);
  if(action)return ranked(task.terms,room);
  if(!clause&&/(?:观察|发现|看到|显示|反馈如下|主要包括|结果为|核实为)[，：]$/u.test(line))return null;
  if(match&&notice.test(kind)&&/^(?:还|敬|烦)?请/u.test(clause)){
   const contextual=prompt(match,kind,clause,true);
   if(contextual.length)return present(contextual);
  }
  if(immediate.length)return present(immediate);
  const related=associationsForWord();
  if(related.length){
   const known=words();
   // A person or office being addressed is not a fee or an invoice.
   if(known?.alternatives&&/(?:联系|告知|通知|委托|致电|咨询|请|请向)(?:物业|客户|客服|综合|售后)服务$/u.test(clause)){
    const recipients=known.alternatives.filter(x=>/^(?:中心|人员|单位|部门|企业|团队|窗口|机构|专员|公司)$/u.test(x));
    if(recipients.length)return ranked(recipients,room);
   }
   if(known?.rootTie&&/(?:请|联系|告知|通知|委托|致电|咨询)[\u3400-\u9fff]{2,10}$/u.test(clause)&&
      !/(?:缴纳|支付|结算|催缴|核对|开具|收取|结清|退还|调整|查收|确认|减免)/u.test(clause))return known;
   return extend(related,[],known);
  }
  // Let a problem description lead directly into the action clause.
  // A closing sentence or an exact action must not feed back into itself.
  if(match&&clause.length>=4&&(risk.test(clause)||problem.test(clause))&&
     !response.test(clause)&&!/(?:检查|排查|消除|处理|核实|解决|防止|避免|确保|整改)$/.test(clause.slice(0,-2))){
   const tasks=match.slice(1,4);
   if(notice.test(kind))return ranked(forReaders(match,kind).map(t=>'，'+t),room);
   if(risk.test(clause))return ranked(['，建议尽快'+tasks[0]+'。','，请贵单位'+tasks[1]+'。','，请及时'+tasks[2]+'。'],room);
   return ranked(['，请协助'+tasks[0]+'。','，建议'+tasks[1]+'。','，请贵单位'+tasks[2]+'。'],room);
  }
  const prior=rowStart>0||!!heading||sentence!==clause||line!==sentence;
  if(!clause){
   if(!match||!value.trim()||!/[，。；\n]$/u.test(value))return null;
   const last=compact(value.replace(/[，。；\n]+$/gu,'')).split(/[。！？；]/u).at(-1);
   if(!last||stop.test(last)||denied(last)||finished.test(last)||response.test(last.split('，').at(-1))||
      (!working.test(last)&&!topic(last)))return null;
   if(risk.test(last)&&!notice.test(kind)){
    return ranked(['建议尽快'+match[1]+'。','请贵单位'+match[2]+'。','请及时'+match[3]+'。'],room);
   }
  }
  if(match===false)return null;
  const result=prompt(match,kind,clause,prior);
  if(connected.length&&clause&&lead.test(clause)&&!notice.test(kind)&&
     (response.test(clause)||clause.length>1)&&!/(?:于|核实|组织|安排|协调|派人|通知|负责|对)$/u.test(clause)){
   const extra=connected.filter(t=>!value.endsWith(t)).map(t=>t+'。');
   if(!match||!result.length)return ranked(extra,room);
   if(result.length<5)result.push(...extra);
  }
  if(!result.length){
   const another=clause===sentence?[]:convention(kind,clause);
   if(another.length)return present(another);
   const next=match||connected.length?predict(true):[];
   if(next.length)return extend(next);
   const known=words();
   // Preserve the stable primary. If the user continued a topic-specific
   // object, keep it in view as the two-character noun lookup takes over.
   if(known?.ranked&&experimental===true&&/(?:核对|核查|复核|核实)[\u3400-\u9fff]+$/u.test(clause)){
    const extra=explore();
    if(extra)return {...known,...ranked([known.suffix,...(extra.alternatives||[extra.suffix]),...known.alternatives],room)};
   }
   if(known||blocked)return known;
   if(truncated)return explore();
   // Expand only from the immediately preceding clause. Keep the short
   // endings available, including when a longer choice would not fit.
   for(const [pattern,short,cue,long] of openTails){
    if(!pattern.test(clause))continue;
    const specific=cue?.test(recent.at(-1)||'')&&!notice.test(kind)&&
     !/(?:业主|住户|居民|另请|另外|转而|另行)/u.test(clause);
    return ranked((specific?long+' '+short:short).split(' '),room);
   }
   return explore();
  }
  return ranked(result.filter(x=>!value.endsWith(x)&&(!match||!value.includes(clause+x))),room);
 }
 function suggest(input){
  const result=resolve(input);
  return result?.complete?null:result;
 }
 return Object.freeze({suggest,resolve,afterWithdrawal,currentTopic,withdrawnHeading,semanticIntent});
})();
