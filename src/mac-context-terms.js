// Prefer terminology already established by this document. The only
// reusable state is a small grammar of public, neutral noun components.
// There is no clipboard read, document dictionary, or stored user prefix.
const letterContextTerms=(()=>{
 'use strict';
 const devices='照明 路灯 消防 给水 供水 排水 配电 低压 高压 排烟 防排烟 防火 消火栓 室内 室外 公共 地下 车库 停车 安防 监控 门禁 对讲 门窗 屋面 管道 雨水 污水 供暖 暖通 空调 电梯 楼道 水泵 热水 水箱 防水 电缆 表计 回路 设备 机械 道路 消防水泵 配电室 机房 变压器 通风 水质 仪表 网络 供电 停车场 出入口 通道 垃圾分类 垂直运输 应急照明 排污泵 发电机 消防栓 防盗 井道 沟槽 信号 通讯 充电 电表 水表 冷却塔 电机';
 const parts='设施 设备 组件 系统 装置 接口 标识 标牌 阀门 线路 机组 管线 风口 桥架 管网 立管 横管 井盖 井道 卷帘 扶手 灯具 探头 仪表 终端 平台 机房 机柜 箱体 电源 主机 管道 检查口 滤网 开关 控制柜 风机 基础';
 const activities='运行 检查 测试 试验 调试 联调 试运行 检测 巡检 巡查 巡视 值班 保养 维保 维护 维修 检修 清洗 清理 保洁 施工 监测 取样 养护 更换 安装 复测 复查 复核 测量 改造 整改 抄表 计量 验收 移交 交接 排查 盘点 防护 核查 维修保养 恢复';
 const office='工程 资料 安全 项目 会议 文件 培训 签到 物资 出入库 费用 发票 成本 支出 采购 交付 台账 材料 采购合同 合同 付款 结算 物料 进度 现场 申请 审核 财务 用印 仓库 岗位 人员 后勤 应急 交通 制度 文档 档案 装修 耗材 备件 物业 保安 绿化 施工单位 图纸 竣工 设计 变更 委托 项目部 楼栋 房屋 装饰 公共区域 故障 记录 对账 服务 报修 考勤 工作 申报 发放 活动 通知 施工现场 领用 清运 物品 出勤 办公用品 作业';
 const qualifiers='原始 首次 历史 现场 临时 后续 前期 上次 公共 月度 年度 季度 日常 本次 专项 定期 阶段 分项 原有 备用 配套 累计 实际 书面 相关 整改前后 整改前 整改后 复查前 复查后';
 const nouns='清单 凭证 台账 计划 工单 报告 时间 时限 提醒 地点 现场 结果 管理 说明 文件 记录 位置 照片 图片 范围 汇总 整改表 问题 措施 资料 图纸 数据 明细 进度 工具 证明 回执 情况 安排 费用 函件 会议纪要 原件 参数 要求 方案 材料 标准 登记表 报价单 责任分工 读数 倍率 作业 口径 申请单 样本 样品 记录表 计划表 分工 流程 信息 依据 设备 凭据 统计表 报表 合同 隐患 风险 文档 技术资料 标识 清册 路线 细则 对照表 证书 报价 检查表 备件 目录 操作规程 日志 手册 明细表 验收单';
 const fixed='工作联系函 会议纪要 原始凭证 原始台账 办理时限 办理流程 提交时间 责任分工 责任范围 责任单位 岗位职责 接收单位 处理意见 复核意见 书面说明 书面回复 现场照片 现场记录 原始读数 领料单 送货单 入库单 工作计划 问题清单 设备台账 培训签到表 签到表 移交单 发放表 工程量清单 施工图纸 服务中心 现场签证 检查记录 临时防护 安全防护 竣工图纸 原始记录 库存明细 工程量 施工日志 日程安排 退还手续 会议材料 登记手续 费用明细 技术交底 抄表读数 故障现象 办公用品 进出记录 进场时间';
 const START=1,PART=2,ACTION=4,MOD=8,OFFICE=16,NOUN=32,END=64;
 const next=new Map([[MOD,START|ACTION|OFFICE|NOUN|END],[START,PART|ACTION|NOUN],
  [PART,ACTION|NOUN],[OFFICE,ACTION|NOUN],[ACTION,NOUN]]);
 const vocab=new Map();
 function add(group,words){
  for(const word of words.split(' ')){
   const first=word[0];
   if(!vocab.has(first))vocab.set(first,[]);
   vocab.get(first).push({word,group});
  }
 }
 add(START,devices);add(PART,parts);add(ACTION,activities);
 add(MOD,qualifiers);add(OFFICE,office);add(NOUN,nouns);add(END,fixed);
 const cue=/(?:提交|补交|提供|补充|查阅|记录|核实|核对|查看|整理|调整|调取|更新|报送|归档|校对|检查|测试|安排|落实|准备|移交|确认|核查|附上|保留|转交|收集|上报|列出|列明|注明|查找|标注|补齐|补发|复核|调阅|完善|查验|修订|修改|索取|审阅|汇总|编制|保存|办理|复测|统计|跟进|的)$/u;
 const shift=/(?:另一个议题|下一议题|换个话题|转入|改为讨论|转向|另有一事|另一件事|另谈|另一方面|除此之外)/u;
 const boundary=/^(?:$|[，。、！；？：（）]|的|和|与|或|及|等|由|已|尚|需|要|仍|未|待|存|在|有|为|应|可|并|后|前|不|均|请|上|下|时|按|中|将|也|内|供|另|须|拟|让|用|被|以|缺|交|无|迟|正)/u;
 function suggest({clause,history,heading,room}){
  if(!clause||!history&&!heading||shift.test(clause))return [];
  if(cue.test(clause))return [];
  const recent=history.split(/[。；！？\n]/u).filter(Boolean).slice(-2).reverse();
  const pool=[];
  let changed=false;
  for(const text of recent){
   if(shift.test(text)){changed=true;break}
   pool.push(text.slice(-200));
  }
  if(heading&&!changed)pool.push(heading);
  if(!pool.length)return [];
  const scores=new Map();
  for(let n=Math.min(12,clause.length);n>=1;n--){
   const tail=clause.slice(-n);
   if(!vocab.has(tail[0]))continue;
   const head=clause.slice(0,-n);
   if(n<3&&!cue.test(head))continue;
   if(n===1&&head.length<2)continue;
   for(let rank=0;rank<pool.length;rank++){
    const text=pool[rank],at=text.lastIndexOf(tail);
    if(at<0||at+n===text.length)continue;
    let seen=text.slice(at,at+20),recognised=false;
    // Parse only public combinations, e.g. equipment + operation + record.
    // The insert is assembled exclusively from constants. Unknown pieces
    // never become suggestions even if the document repeats them verbatim.
    function read(prefix,groups,depth){
     const offset=prefix.length;
     for(const {word,group} of vocab.get(seen[offset])||[]){
      if(!(groups&group)||!seen.startsWith(word,offset))continue;
      const term=prefix+word,remain=seen.slice(term.length);
      if(!term.startsWith(tail)&&!tail.startsWith(term))continue;
      if(term.length>n&&term.length>=3&&term.length<=12&&
         (depth>0||group===END)&&boundary.test(remain)){
       recognised=true;
       const suffix=term.slice(n);
       if(suffix.length<=room&&!clause.endsWith(term)){
        const score=n*80-rank*12+term.length+(group===END?2:0);
        scores.set(suffix,Math.max(score,scores.get(suffix)||-Infinity));
       }
      }
      if(depth<2&&next.has(group))read(term,next.get(group),depth+1);
     }
    }
    read('',START|ACTION|MOD|OFFICE|END,0);
    // A later mention may name the team, not the document. Retry just
    // one non-overlapping occurrence in the nearest screened sentence.
    // A recognised term still wins when it cannot fit the remaining room.
    if(!recognised&&rank===0&&recent.length&&n>=2&&at>=n){
     const previous=text.lastIndexOf(tail,at-n);
     if(previous>=0&&typeof macReferenceContinuation!=='undefined'&&
        macReferenceContinuation.canRevisit?.(text)){
      seen=text.slice(previous,previous+20);
      read('',START|ACTION|MOD|OFFICE|END,0);
     }
    }
   }
   if(scores.size)break;
  }
  return [...scores].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([suffix])=>suffix);
 }
 return Object.freeze({suggest});
})();
