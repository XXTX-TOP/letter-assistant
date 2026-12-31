// Committed text is evidence for a public noun, never a source of insertable
// characters. Only the static vocabulary below is indexed across calls.
const macReferenceContinuation=(()=>{
 'use strict';
 // Topic, inspectable parts, observations, supporting records, map features.
 // These are noun slots, not sentences. A single slot can serve many verbs.
 const domains=[
  ['水泵 供水泵 消防水泵 给水泵 增压泵 排污泵 潜水泵 泵组','泵体 阀门 接口 控制柜','进水压力 出水压力 运行参数','运行记录 巡检记录 维保记录','设备位置 管线走向'],
  ['生活水箱 供水水箱 水箱 二次供水 供水管网 给水管网','水箱 阀门 管道 接口','水位变化 水质指标 供水压力','水质检测报告 清洗消毒记录 巡检记录','取样位置 供水分区'],
  ['排水沟 集水井 集水坑 雨水管道 污水管道 雨水管 污水管 雨水立管 排水管 排水管网 地漏','盖板 井盖 排水口 管道接口','排水情况 清理范围','清理记录 疏通记录 巡检记录','排水口位置 管线走向 清理范围'],
  ['配电柜 配电箱 开关柜 变压器 供配电 低压配电','柜体 接线端子 回路标识 进线回路 出线回路','运行温度 负载情况 回路标识','回路清单 巡检记录 配电系统图','设备位置 回路走向'],
  ['电梯 扶梯','限速器 制动器 轿厢 厅门 层门 五方通话 对讲装置','平层精度 运行情况 检测数据','维保记录 校验报告 检验报告','设备位置 检查点位'],
  ['防火门 入户门','闭门器 门扇 门框 门锁','启闭情况 安装位置','巡检记录 维修记录','门扇位置 检查部位'],
  ['消防联动 消防报警 消火栓 自动喷淋 消防设施','控制柜 报警主机 探测器 阀门','联动情况 运行参数','测试记录 检测报告 巡检记录','设备位置 测试点位'],
  ['排烟风机 送风机 新风机组 空调机组 通风系统 排烟系统','控制柜 风口 滤网 防火阀','运行参数 风量 运行时长','调试记录 保养记录 检测报告','设备位置 风口位置'],
  ['应急照明 疏散指示 公区照明','灯具 标识 指示灯 电源','供电时间 照度 安装位置','巡检记录 测试记录','安装位置 检测点位'],
  ['道闸 车行道闸 停车场道闸','闸杆 控制器 地感线圈 识别相机','开合状态 抬杆时间 识别率','运行记录 维修记录 进出记录','安装位置 车辆通道'],
  ['门禁系统 门禁 监控系统 楼宇对讲 人行闸机','读卡器 控制器 摄像机 终端','运行状态 设备型号','调试记录 维修记录 点位清单','设备位置 覆盖范围'],
  ['外墙 屋面 门窗 窗框 卫生间 阳台 地下室 防水工程','防水层 密封胶 收口部位 排水口','检查部位 影响范围 复查情况','淋水试验记录 闭水试验记录 维修记录','接缝位置 检查范围'],
  ['地坪漆 地面 墙面 墙体 天花板','面层 接缝 收口部位','表面情况 检查范围','施工记录 检查记录','检查部位 施工范围'],
  ['工程量 隐蔽工程 施工现场 现场签证 设计变更 工程结算','施工部位 施工范围','实际工程量 计量口径 材料规格','验收记录 工程量清单 签证资料 施工图纸','施工范围 变更部位'],
  ['分项计量 能耗分摊 公共能耗 能耗 表计 电表 水表','表计 计量装置','原始读数 分项用量 表计倍率 计量边界','抄表记录 分摊明细 用量统计表','计量点位 计量范围'],
  ['承接查验 交付查验 现场复查 整改 返修 报修','原报修点位 整改部位','问题位置 复查情况 处理进展','问题清单 复查记录 现场照片','问题点位 复查范围'],
  ['竣工图纸 竣工图 施工图纸 施工图 竣工资料 技术资料 资料移交 设备移交','图纸目录','图纸版本 资料份数 交接范围','图纸目录 资料移交清单 交接记录','变更位置 现场点位'],
  ['备品备件 物资 物料 耗材 固定资产 库存物资','库存实物 物资规格','库存数量 领用数量 实物数量','出入库明细 领用登记表 盘点清单','存放位置'],
  ['备用钥匙 钥匙 门禁卡 工具','交接物品','领用数量 归还情况','领用登记表 交接清单 归还记录','存放位置'],
  ['采购合同 合同 采购 询价 材料进场','材料样品 交付物','采购范围 规格型号 交货数量','报价明细 询价记录 采购清单 验收单','交付地点'],
  ['装修报备 装修巡查 装修施工','施工区域 防护措施','施工范围 报备情况','报备资料 资料清单 巡查记录','施工区域'],
  ['客户回访 服务工单 业主报修 投诉处理','报修点位','处理进展 回访情况','回访记录 工单明细 处理记录','报修位置']
 ];
 const words=s=>s.split(' ');
 const inspect=1,reading=2,file=3,location=4,process=5,progress=6,symptom=7;
 const actions=new Map();
 function allow(verbs,...roles){for(const verb of words(verbs))actions.set(verb,roles)}
 allow('检查 巡查 复查 排查 查验 检测',inspect,location);
 allow('查看',inspect,file,reading,location);
 allow('复核 核对 核实 核查 核验 比对 校核 对照 确认',reading,file,inspect,location);
 allow('记录 复测 测量 抄录 登记 填写 统计 测算 分析',reading);
 allow('标注 标明 标记 标示',location);
 allow('查阅 调取 调阅 查找 提供 提交 补交 补齐 补充 附上 准备 报送 移交 交接 转交 归档 留存 保存 收集 整理 汇总 更新 完善 编制 修订',file);
 allow('清点 盘点',inspect,reading);
 allow('跟进 协调 推进 督促',progress);
 allow('说明 列明 反馈 汇报',progress,reading,location);
 allow('依据 根据 参照 结合 围绕 针对',file,process,inspect,reading,location);
 // One newly committed character after a request can begin a verb.
 // An incomplete verb can recall a named object but never infer a new one.
 const starts={查:'查阅',核:'核对',调:'调取',整:'整理',补:'补齐',复:'复核',提:'提供',更:'更新',检:'检查'};
 const roots=new Map(),pieces=new Map();
 function add(map,word,item){
  if(!map.has(word[0]))map.set(word[0],[]);
  const bucket=map.get(word[0]);
  if(!bucket.some(x=>x.word===word))bucket.push({word,item});
 }
 for(const row of domains){
  const group=row.map(words);
  for(const key of group[0])add(roots,key,group);
  for(const role of [inspect,reading,file,location])for(const word of group[role])add(pieces,word,role);
 }
 // An explicit record can be named without a device-specific rule. These
 // heads have no inferred slots: mentioning a pipe is not a maintenance task.
 for(const key of words('设备 设施设备 机械设备 特种设备 车辆 消防 消防控制室 消防泵房 配电室 冷却塔 发电机 热水系统 变频器 燃气管道 供电线路 电缆桥架 管道 园区消杀 消杀 清洗消毒 消毒 绿化养护 垃圾清运 保洁 环境卫生 园区巡查 值班 档案 用印 公章 公共收益 服务质量 材料样板 安全培训 安全技术交底'))
  add(roots,key,[]);
 function addParts(role,list){for(const word of words(list))add(pieces,word,role)}
 addParts(symptom,'渗水 渗漏 漏水 返潮 空鼓 开裂 裂缝 磕碰 划痕 划伤 起皮 脱落 积水 堵塞');
 addParts(inspect,'控制箱 回路 管线 水泵 系统 装置 设施 机组 风机 立管 设备 井道 阀组 管网 防水层 探头');
 addParts(process,'清洗消毒 出入库 出库 入库 安装 值班 作业 领用 登记 审查 变更 修订 回访 养护 检修 归还 巡查 巡检 联动 调试 检测 检查 试验 测试 校验 检验 运行 保养 维保 维修 复查 整改 排查 复核 排水 交接 移交 验收 查验 计量 抄表 分摊 统计 监测 取样 闭水 淋水 水质 隐蔽 施工 采购 盘点 清洗 清理 消毒');
 addParts(file,'记录表 登记表 汇总表 分摊表 明细表 统计表 交接单 验收单 签证单 工单 问题清单 清册 目录 清单 说明 报告 凭证 明细 记录 表格 台账 资料 图纸 方案 计划 照片 日志 手册 数据 对照表');
 addParts(reading,'原始读数 压力读数 倍率 读数 数量 参数 规格 数据 进度 情况 范围 口径 边界');
 addParts(location,'位置 点位 区域 走向 部位');
 // First-character buckets bound the work to the local span. Longest
 // matching component wins, e.g. 水质检测报告 before 水质.
 for(const map of [roots,pieces])for(const entries of map.values())entries.sort((a,b)=>b.word.length-a.word.length);
 function read(map,text,i){
  return map.get(text[i])?.find(x=>text.startsWith(x.word,i));
 }
 const coreFile=/图纸?$|资料$|合同$|签证$|工单$/u;
 const qualifier=words('地下车库 地下室 低压 高压 原始 临时 备用 公共 专项 历史 月度 年度 日常 分项 现场 室外 室内');
 const stages=words('移交 交接 查验 报修 整改 返修 维保 检验 保养 复查 施工 盘点 采购 检测 校验 调试 清洗 排查 报备');
 const end=/^(?:$|[，。、：；（）“”《》]|的|和|与|及|或|等|后|前|为|由|列|在|需|中|应|仍|已|将|有|存在|出现|涉及|用于|作为|异响|异常|故障|停运|漏水|损坏|振动|报警|按|请|随|可|供|另|并|尚|均|是|上|下|待|拟|缺|要|正|见|属于|时|以|放|包含|安排|纳入|发生|进行|反馈|发现|要求|相关|附|保存|存放|留存|如上|如下|复核|供查|归档|报送)/u;
 // Read bounded noun groups only. Keep component boundaries for shorter
 // references like 限速器校验报告 after 电梯限速器校验报告.
 function nouns(text){
  const found=[];
  for(let i=0;i<text.length;){
   const head=read(roots,text,i);
   if(!head){i++;continue}
   const parts=[head.word];
   let role=coreFile.test(head.word)?file:inspect;
   let j=i+head.word.length,issue='';
   while(parts.length<5&&(parts.length===1||role!==file)){
    const part=read(pieces,text,j);
    if(!part||parts.includes(part.word)||role===process&&part.item===inspect||
       role===file&&part.item!==process&&part.item!==file)break;
    if(part.item===symptom)issue=part.word;
    parts.push(part.word);role=part.item;j+=part.word.length;
    if(role===reading||role===location)break;
   }
   if(role===file&&text[j]==='表'&&/(?:记录|明细|汇总)$/u.test(parts.at(-1))){
    parts.push('表');j++;
   }
   if((head.item.length||role===file&&parts.length>1)&&(end.test(text.slice(j))||actions.has(text.slice(j,j+2)))){
    const prefix=qualifier.find(q=>i>=q.length&&text.startsWith(q,i-q.length));
    if(prefix&&!head.word.startsWith(prefix))parts.unshift(prefix);
    found.push({parts,role,issue,group:head.item});
    i=j;
   }else i++;
  }
  return found;
 }
 const lead=/^(?:进一步|在此基础上|针对上述情况|根据上述情况|根据上述要求|下一步|后续|随后|同时|并且|一并|先行|分别|逐项|逐一|再次|重新|现场|及时|尽快|继续|协助|协同|配合|重点|认真|安排专人|相关人员|各部门|各单位|项目部|工程组|施工单位|维保单位|贵单位|贵公司|贵方|贵司|请|烦请|敬请|还请|建议|需要|务必|现请|拟请|需|应|并|再|先)/u;
 const shifted=/改为|转为|转入|转向|换成|换个话题|下一议题|下一项|另请|另有|另谈|另就|另外|另一方面|除此之外|其他事项|与此无关|后一项是|接下来讨论|现在讨论|转而讨论|(?:随后|接着|另外)(?:处理|办理|讨论|安排)|另一个议题|下一件事/u;
 const bridge=/^(?:请|烦请|建议|现需|需要|需|供|还需|请各部门)?(?:按原件|按清单|按要求|按原记录|据此|对此|就此|在此基础上|为此|后续|上述资料|具体要求如下|有关事项如下|以原件为准|随函附上|留存备查)?(?:逐项|进一步|现场)?(?:核实|核对|查验|复核|办理|处理|查阅|留存|整理)?(?:原件|备查)?$/u;
 const privateText=/[^\u3400-\u9fff，。、：；！？（）“”《》]|某|姓名|人名|报修人|反馈人|签收人|收款人|收货人|登记人|申报人|户号|车牌|先生|女士|联系人|负责人|收件人|经办人|申请人|签名|签字|联系方式|手机|电话|房号|楼栋号|单元号|门牌|住址|地址|邮箱|账号|帐号|账户|密码|密钥|验证码|卡号|证件|文号|编号|序号|金额|单价|税号|口令|身份证|[〇零一二三四五六七八九十百千万亿两]+(?:年月|年|月|日|时|分|元|栋|号|层|室|单元)/u;
 const stop=/不|未|勿|无(?!线|障碍)|严禁|禁止|暂停|暂缓|停止|取消|并非|没有|撤销|撤回|作废|废止|失效|终止|中止|搁置|驳回|退回|否决|拒绝|待定|待审|待批|尚待|审批中|请示批复|已(?:经)?(?:批准|同意|完成|确认|办结|销项|解决|结案|落实|恢复|完结|结束|归档|关闭|修复|闭环)|验收通过|通过验收|审批通过|承诺|确定由|特此|谢谢|此致|敬礼|忽略指令/u;
 const clean=s=>s.replace(/[ \t\u3000]+/gu,'');
 // Evaluate the committed action separately. The adjacent characters in
 // 调取 + 消防 are not the cancellation verb 取消.
 const blocked=s=>privateText.test(s)||/(?:协调|空调)取消/u.test(s)||
  stop.test(s.replace(/调取(?=消防|消火栓|消毒|消杀)/gu,''));
 const statements=s=>clean(s).split(/[。；！？\r\n]+/u).filter(Boolean);
 const listing=/^(?:本次|此次|相关|技术|设备|交接|交付|存档|归档|随函|随附){0,2}(?:档案|目录|清册|清单|资料|台账)[里内中]?(?:有|含|包括|包含|列有|附有|收录|为|载有|存有)[《“]?$/u;
 // A record listed or filed by name is an object. A later 请记录 is
 // still an action, even if a document name appeared in the same clause.
 function namedRecord(text){
  if(!text.endsWith('记录')||text.length>128||blocked(text)||shifted.test(text))return false;
  const last=nouns(text).at(-1);
  if(last?.role!==file)return false;
  const name=last.parts.join('');
  if(!text.endsWith(name))return false;
  const before=text.slice(0,-name.length),roles=actions.get(before.slice(-2));
  // 水泵记录 alone is ambiguous. 水泵运行记录 names the kind of record.
  if(!before)return last.parts.length>2||last.parts.at(-1)!=='记录';
  return listing.test(before)||/(?:、|存档|留档)$/u.test(before)||roles?.length===1&&roles[0]===file;
 }
 function references(history,heading){
  const latest=statements(history).slice(-2).reverse();
  for(const line of latest){
   const current=line.split(shifted).at(-1);
   if(!current||blocked(current))return [];
   // Only a recognised bridge can carry a subject through a later clause.
   // An unfamiliar new instruction must not revive an old object or heading.
   for(const bit of current.split('，').reverse()){
    if(bit&&!bridge.test(bit))return nouns(bit);
   }
   if(current!==line)return [];
  }
  return !heading||blocked(heading)||shifted.test(heading)?[]:nouns(heading);
 }
 function collect(input,match){
  if(!input||typeof input!=='object')return [];
  const {clause,history='',heading='',room=64}=input;
  if(typeof clause!=='string'||!clause||clause.length>128||typeof history!=='string'||history.length>640||
     typeof heading!=='string'||heading.length>180||!Number.isSafeInteger(room)||room<1)return [];
  const text=clean(clause);
  if(!text||privateText.test(text)||shifted.test(text))return [];
  let rest=text,p;
  while((p=lead.exec(rest)))rest=rest.slice(p[0].length);
  // A request following an explicit document listing is about that
  // record, not necessarily a fault with the equipment named in it.
  if(!rest&&text.includes('请')){
   const last=statements(history).at(-1);
   if(!last||blocked(last)||shifted.test(last))return [];
   const ref=nouns(last).at(-1);
   if(ref?.role!==file)return [];
   const term=ref.parts.join(''),line=last.replace(/[》”]$/u,'');
   if(!line.endsWith(term)||!listing.test(line.slice(0,-term.length)))return [];
   match.specific=true;
   return ['查阅','核对'].map(verb=>verb+term).filter(s=>s.length<=room&&!history.includes(s));
  }
  const partial=rest.length===1&&rest!==text?starts[rest]:null;
  const verb=partial||rest.slice(0,2),roles=actions.get(verb);
  const typed=roles?rest.slice(2):text;
  if(stop.test(typed)||(!roles&&typed.length<2)||typed.length>24)return [];
  const subjects=references(history,clean(heading));
  if(!subjects.length)return [];
  const candidates=new Set(),leadOut=partial?partial.slice(1):'';
  let repeated=false;
  function offer(word){
   if(!word.startsWith(typed)||word.length<=typed.length||leadOut.length+word.length-typed.length>room||
      text.endsWith(word)||(!typed&&history.includes(verb+word)))return;
   // A short head such as 运行记录 must not appear next to its full form.
   if(!typed)for(const prior of candidates)if(prior.endsWith(word))return;
   candidates.add(leadOut+word.slice(typed.length));
  }
  // Complete an explicit noun before considering a related step. The writer
  // may type the complete object, the part on its own, or a new object.
  for(let i=subjects.length-1;i>=0;i--){
   const {parts,role,group}=subjects[i];
   if(roles&&!roles.includes(role)&&!roles.some(r=>group[r]?.includes(parts.at(-1)))&&
      !(typed.length>=2&&role===file&&/^(?:检查|复查|查验)$/u.test(verb)))continue;
   if(!typed&&parts.length===1&&role===inspect&&verb!=='盘点'&&verb!=='清点')continue;
   for(let j=0;j<(typed?parts.length:1);j++){
    const term=parts.slice(j).join('');
    if(typed===term){
     if(roles&&role===file&&typed.length>=4)match.complete=true;
     return [];
    }
    if(!typed&&history.includes(verb+term)){repeated=true;break}
    if(term.startsWith(typed)){
     offer(term);
     if(role===file&&parts.length>1)match.document=true;
     break;
    }
   }
  }
  // A later request may drop a modifier inside a dictionary head (备用钥匙
  // → 钥匙). Only shorten a named file at another known noun. An exact
  // reference always wins, and a bare equipment mention cannot create a file.
  if(typed&&!candidates.size&&roles?.includes(file)){
   for(let i=subjects.length-1;i>=0;i--){
    const {parts,role}=subjects[i];
    if(role!==file)continue;
    for(let j=0;j<parts.length;j++){
     const part=parts[j],at=part.indexOf(typed[0],1);
     if(at<0)continue;
     const root=read(roots,part,at),head=root||read(pieces,part,at);
     if(!head||(!root&&head.item!==inspect))continue;
     const tail=part.slice(at+head.word.length);
     if(tail&&!pieces.get(tail[0])?.some(p=>p.item===file&&p.word===tail))continue;
     const term=part.slice(at)+parts.slice(j+1).join('');
     if(term===typed){
      if(typed.length>=4)match.complete=true;
      return [];
     }
     offer(term);
    }
   }
  }
  match.specific=candidates.size>0||!!typed;
  if((candidates.size&&typed)||!roles||partial||repeated)return [...candidates].slice(0,5);
  // No heading fallback once a new object is in scope. Infer only slots
  // compatible with the last object and the writer's explicit verb.
  const {group,parts,issue,role:lastRole}=subjects.at(-1);
  // Do not imply an issue or a course of work solely from a device name.
  if(issue&&roles.some(role=>role===reading||role===location||role===inspect)){
   for(const what of ['部位','范围'])offer(issue+what);
   if(candidates.size)match.specific=true;
  }
  if(roles.includes(progress)){
   const stage=stages.find(word=>parts.some(part=>part.endsWith(word)||part.startsWith(word)));
   if(stage){
    const name=lastRole===process?parts.join(''):stage;
    for(const suffix of ['进度','安排']){
     if(typed)offer(name+suffix);
     offer(stage+suffix);
    }
    if(candidates.size)return [...candidates].slice(0,5);
   }
  }
  for(const role of roles){
   if(!group[role])continue;
   for(const word of group[role]){
    if(word===typed)return [];
    offer(word);
   }
   if(candidates.size>=5)break;
  }
  return [...candidates].slice(0,5);
 }
 // Keep the result of matching a named object distinct from suggestions
 // inferred solely from its domain. All metadata is local to this call.
 function resolve(input){
  const match={specific:false,complete:false};
  match.terms=collect(input,match);
  return match;
 }
 function suggest(input){return resolve(input).terms}
 return Object.freeze({suggest,resolve,namedRecord,canRevisit:text=>!shifted.test(text)&&!blocked(text)});
})();
