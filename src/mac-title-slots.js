// Optional title-only resolver, after field/privacy checks and before a
// generic genre ending. No model, mutable session or document writes.
const letterTitleSlots=(()=>{
 'use strict';
 const kinds=/^(?:工作联系函|函|协调函|整改函|催办函|回复函|请示|项目请示|报告|工作报告|专题报告|通知|对外通知|公告|通告|会议通知|温馨提示|整改通知书|纪要|会议纪要|会议记录|工作安排|工作总结|总结|台账)$/u;
 const blocked=/姓名|联系人|报修人|申请人|经办人|负责人|先生|女士|某|账号|帐号|密码|密钥|电话|手机|住址|地址|房号|证件|身份证|编号|邮箱|金额|单价|权限|授权|审批结论|请勿|严禁|禁止|不得|无需|取消|暂缓|暂停|拒绝|不再|不予|不宜|不建议|不拟|未|已|承诺|保证|限期|截至|截止/u;
 const complete=/(?:的|通知书?|公告|通告|函|请示|报告|纪要|记录|台账|总结|清单|事项|事宜|安排|计划|方案|说明|办法|细则|指南|工作|情况|时间|地点|费用|预算|申请表)$/u;
 // Match the inner action in a chain such as 申请 + 增设. A new object
 // need not be in a catalogue: e.g. any observation subject can precede 观测.
 const verbs=new Map();
 function frame(actions,rows){
  const endings=new Map();
  for(const [heads,nouns] of rows){
   const list=nouns.split(' ');
   for(const head of heads.split(' '))endings.set(head,list);
  }
  for(const action of actions.split(' '))verbs.set(action,endings);
 }
 frame('增设 设立 新设 设置 新增 增建 新建 加设',[
  ['观测 观察','点 台 站 平台'],['监测 检测 采样 取样','点 站 设备'],
  ['巡查 巡检','点 路线'],['值守 执勤','点 岗亭'],['停靠 接驳','点 站'],['候车','亭 区 站台'],
  ['休息 等候 休憩','区 座椅 空间'],['阅读 交流','区 空间'],
  ['便民 咨询 接待','服务点 窗口 服务台'],['服务','点 窗口 台'],
  ['互动 体验 活动','区 空间'],['饮水','点 设施 设备'],
  ['办理 受理 登记 报到','窗口 服务点 通道'],['收集 回收 投放','点 箱 设施'],
  ['寄存 存放 存储','柜 区 设施'],['充电','桩 设施 区'],
  ['停放','区 标识'],['停车','位 区 标识'],['通行 疏散 无障碍','通道 标识 设施'],
  ['宣传 公示','栏 展板'],['展示','区 柜 架'],['导向 引导 警示 提示','标识 标牌'],
  ['照明','灯 设施'],['遮阳 遮雨','棚 设施'],['排水 排污','沟 管 设施'],
  ['隔离 防护','栏 设施 网'],['分类','投放点 收集箱 标识']
 ]);
 frame('调整 变更 更改 优化 修订 完善',[
  ['停靠 接驳 上下车 集合','点 位置 时间'],['运行 运营 开放 营业 办公 开馆 闭馆','时间 时段 安排'],
  ['发车','时间 频次'],['班车 接送 配送','时间 路线 班次'],['通行 运输 巡查 巡检 参观 游览 绕行','路线 时间 安排'],
  ['施工 作业 保洁 维修 维保 清运 消杀','时间 范围 计划'],
  ['培训 会议 活动 演练 交付','时间 地点 安排'],['排班 值班 轮班 值守','安排 时间 表'],
  ['人员','分工 配置'],['岗位 部门','职责 设置 分工'],['办理 申报 报销 采购 领用 移交 审核','流程 方式 范围'],
  ['收费 计费 结算 分摊','标准 方式 周期'],['缴费 支付','方式 渠道 周期'],
  ['经费 支出','科目 额度 分配方案'],['统计 核算','口径 方式'],['考核 评价','指标 标准 方式'],
  ['存放 摆放 安装 张贴 设置 布设','位置 方式'],['收集 回收 投放','点 时间 方式'],
  ['报名 预约 申请','方式 时间 流程'],['管理 服务','办法 范围 模式'],
  ['档案 资料 文件','分类 归档方式'],['使用','范围 规则 时段']
 ]);
 frame('征集 征求 征询 收集',[
  ['摄影 绘画 书画 书法 征文 设计 创作 手工','作品 素材'],
  ['宣传 展览 展示 活动 文化','主题 素材 方案'],['标识 形象 景观 改造 布置','设计方案 创意 建议'],
  ['会议 研讨 交流 座谈','议题 材料 发言稿'],['培训 学习 课程','需求 课题 建议'],
  ['服务 管理 治理 建设 发展 改进 调整 优化 修订','意见 建议'],
  ['居民 住户 业主 员工 职工 群众','意见 建议 需求'],
  ['维修 维护 更新 增补 采购','需求 清单 建议'],['典型 优秀 实践 创新','案例 成果'],
  ['合理化','建议'],['评审 评选 展示交流','材料 作品'],['服务提升','建议 意见']
 ]);
 frame('申请 申报 争取',[
  ['专项 配套','资金 经费'],['活动 培训 维修 改造 建设 办公 会议','经费 资金 支持'],
  ['差旅费 交通费','报销 核销'],
  ['物资 材料 设备 用品','领用 调拨 采购'],['场地 场馆 场所 教室 会议室','使用 借用'],
  ['技术 人力 后勤','支持 保障'],['临时用','电 水 地'],['业务办理','服务'],
  ['资产','调拨 处置'],['项目 工程','立项 验收 变更']
 ]);
 frame('配置 配备 采购 购置 购入 添置 增配 选购 订购 加装 安装',[
  ['观测 观察 监测 采样 检测 测量 计量','设备 仪器 工具'],['巡检','设备 工具 终端'],
  ['办公','用品 设备 家具 耗材'],['打印 复印 装订','耗材 设备 用纸'],
  ['档案管理 资料管理 会议管理 资产管理 财务管理 库存管理','系统 软件 工具'],
  ['档案 文件 资料 工具 储物','柜 架 箱'],['视频会议 会议 扩声 录音 摄影','设备 器材'],
  ['防汛 应急 救援 消防 防护 抢险','物资 装备 器材'],
  ['维修 检修 保养 维护 绿化 养护','工具 材料 配件'],['保洁 清洁 清扫 消毒 消杀','用品 工具 设备'],
  ['照明','灯具 设备'],['排水 供水 通风 除湿 制冷 供暖','设备 机组'],
  ['网络 监控 安防 门禁 通信','设备 系统 配件'],['备用','电源 配件 设备'],
  ['培训 教学 展示','器材 设备 用具'],['周转','箱 车'],['运输 搬运','工具 设备'],
  ['劳保','用品'],['办公室','用品 耗材'],['数据采集 信息采集','设备 终端'],['无线','网络设备 对讲机']
 ]);
 frame('开通 开设 开办 启用 上线 推出',[
  ['预约 查询 缴费 申报 报修 报名 咨询 反馈 受理 办理','服务 渠道 入口'],
  ['线上 网上 自助 便民 远程','服务 办理渠道 预约服务'],
  ['投诉 求助 救援','热线 渠道'],['通行 出入','通道 服务'],['通勤 接驳','专线 班车 线路'],['公交 客运','线路 专线'],
  ['阅读 学习 培训','课程 专区 平台'],['信息共享 交流 互动','平台 渠道'],
  ['配送 代办 上门 寄存 借阅','服务'],['办公 协同 管理','平台 系统'],['在线','服务 预约 渠道']
 ]);

 // Noun-first titles: finish one word at a time. Match the adjacent
 // subject, never a loose noun several words earlier. Each edge has
 // two characters so only three cursor positions need to be tested.
 const chains=new Map();
 function link(heads,action,nouns){
  const row={action,choices:nouns.split(' ')};
  for(const head of heads.split(' ')){
   if(!chains.has(head))chains.set(head,[]);
   chains.get(head).push(row);
  }
 }
 link('照明 灯具 路灯 座椅 长椅 门窗 护栏 围墙 屋面 屋顶 地面 路面 台阶 坡道 地砖 管道 管网 水泵 阀门 空调 桌椅 设施 设备 机房 场馆 会议室','维修','方案 计划 安排');
 link('道路 路面 护栏 管道 管网 线路 电缆 供电 供水','抢修','安排 方案');
 link('照明 管网 线路 设备 机组 电梯 水泵 空调','检修','计划 安排 方案');
 link('系统 网络 平台 网站 设施 路灯 照明','维护','计划 安排 方案');
 link('绿化 树木 草坪 道路 桥梁','养护','计划 方案 标准');
 link('设备 车辆 电梯 空调 机组','保养','计划 记录 安排');
 link('道路 广场 街区 场馆 楼宇 校园 环境','改造','方案 计划');
 link('线路 路线 班次 时段 岗位 排班 分工 布局 安排','调整','方案 说明');
 link('流程 布局 设计 服务 体验 结构 配置','优化','方案 建议');
 link('活动 展览 展会 演出 赛事 专题 节目','策划','方案 思路');
 link('会议 活动 论坛 展会 比赛 赛事 庆典','筹备','工作 方案 进度');
 link('讲座 活动 课程 比赛 赛事 培训','报名','方式 流程 须知');
 link('场地 场馆 会议室 教室 参观 入馆 借阅','预约','流程 方式 须知');
 link('课程 教学 展台 标识 包装 海报','设计','方案 要求');
 link('文件 资料 材料 合同 票据 凭证 照片 图纸 文档','归档','要求 流程 范围');
 link('课程资源 素材 文献 资料 档案 数据','整理','要求 方法 规范');
 link('计划 预算 报表 清单 手册 标准 规划','编制','说明 要求 工作');
 link('经费 资金 补贴 补助 场地','申请','材料 流程 指南');
 link('数据 需求 成本 预算 质量 趋势 风险','分析','报告 方法');
 link('意见 建议 需求 问题 数据','汇总','情况 报告');
 link('物资 用品 耗材 设备 配件 家具','采购','计划 清单 需求');
 link('合同 协议 租约','续签','申请 事宜');
 link('书籍 图书 物资 产品 样品','配送','安排 计划 范围');
 link('行程 路线 发展','规划','方案 建议');
 link('展品 作品 文稿 材料','征集','要求 范围 方式');
 link('报告 稿件 方案 预算','审核','流程 要求');
 link('文件 图书 档案','借阅','流程 规定');
 link('物资 用品 耗材 设备','领用','登记 流程 规定');
 function chainEnds(text,end,action,object){
  for(let width=Math.min(4,end);width>=2;width--){
   const rows=chains.get(text.slice(end-width,end));
   if(rows?.some(row=>row.action===action&&row.choices.includes(object)))return true;
  }
  return false;
 }
 function nextWord(text,room){
  for(let n=3;n>0;n--){
   const end=text.length-n,typed=text.slice(end);
   for(let width=Math.min(4,end);width>=2;width--){
    const rows=chains.get(text.slice(end-width,end));
    if(!rows)continue;
    const options=new Set();
    for(const {action,choices} of rows){
     if(n===1&&action.startsWith(typed))options.add(action.slice(1));
     if(n>1&&typed.startsWith(action)){
      const fragment=typed.slice(action.length);
      for(const word of choices){
       if(word.startsWith(fragment)&&word.length-fragment.length<=room)options.add(word.slice(fragment.length));
      }
     }
    }
    if(options.size)return [...options].slice(0,5);
   }
  }
  return [];
 }

 // Only use the active title. A supplied heading may be from an earlier draft.
 // Try a complete cue before a partially typed head noun. All insertions
 // are slices of reviewed constants; no source text can become a suggestion.
 function suggest(input){
  const {left,kind,room=64}=input??{};
  if(typeof kind!=='string'||!kinds.test(kind)||typeof left!=='string'||left.length>180||
     !Number.isSafeInteger(room)||room<1||!/^[\u3400-\u9fff、 ]+$/u.test(left))return [];
  const text=left.replace(/ /gu,'');
  if(blocked.test(text)||complete.test(text)||/不(?:安排|开展|进行|需要|同意|办理)|不要|并非|无须/u.test(text))return [];
  const start=text.startsWith('关于')?2:0;
  // Use the nearest action. An action at the end can be the object of
  // an earlier verb (调整…采购流程), but do not cross an unfinished chain.
  for(let i=text.length-2;i>=start;i--){
   const action=text.slice(i,i+2),group=verbs.get(action);
   if(!group)continue;
   if(text[i-1]==='不')return [];
   const object=text.slice(i+2);
   if(!object&&i>=start+2)continue;
   if(object.length<2)break;
   if(object.includes('的'))return [];
   // A finished noun such as 申请材料 must not reopen 申请 + 材料领用.
   if(object.length===2&&chainEnds(text,i,action,object))return [];
   if(group===verbs.get('申请')&&/^(?:使用|借用|领用|调拨|验收|租用|租借|报销)/u.test(object))return [];
   const feedback=action==='征求'||action==='征询';
   const result=expand(group,object,room,feedback);
   if(result.length||feedback)return result;
   break;
  }
  return nextWord(text,room);
 }
 function expand(group,object,room,feedbackOnly){
  for(let typed=0;typed<=3&&typed<=object.length-2;typed++){
   const end=object.length-typed,fragment=object.slice(end);
   for(let width=Math.min(4,end);width>=2;width--){
    const choices=group.get(object.slice(end-width,end));
    if(!choices)continue;
    if(choices.includes(fragment))return [];
    const result=[];
    for(const word of choices){
     // Check the whole noun, even when only the last character remains.
     if(feedbackOnly&&word!=='意见'&&word!=='建议')continue;
     if(!word.startsWith(fragment))continue;
     const suffix=word.slice(typed);
     if(suffix&&suffix.length<=room&&!result.includes(suffix))result.push(suffix);
    }
    if(result.length)return result.slice(0,5);
   }
  }
  return [];
 }
 return {suggest};
})();
