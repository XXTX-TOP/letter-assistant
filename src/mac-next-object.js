// Last-resort body continuations. Only a complete request verb can consume
// a reported problem. Neither document text nor a match capture is emitted.
const macNextObject=(()=>{
 'use strict';
 const request=/^(?:(?:还请|请|敬请|烦请|建议|需要|需|应|拟|希望)(?:贵单位|贵司|工程部|项目部|施工方|维保单位|相关部门)?(?:协助|尽快|及时|进一步|优先|继续|重点|先){0,2})?(核实|核查|查明|确认|跟进|跟踪|督促|安排|组织|协调|提交|报送|提供|补充|完善|编制|制定|建议)$/u;
 const pivot=/另请|另行|另有|另外|另一|另谈|另就|下一项|下一议题|换个话题|除此|至于|转入|转向|改为|换成|无关|其他事项|题外话/u;
 const privateText=/[^\u3400-\u9fff，。、；：！？（）“”《》]|姓名|某|先生|女士|电话|手机|住址|地址|联系人|负责人|收件人|签字|账号|账户|密码|密钥|口令|证件|签名|报修人|人名|收款人|经办人|身份证|银行|单元号|提示词|编号|金额|邮箱|房号|门牌|单价|验证码|卡号|车牌|[一二三四五六七八九十零〇两]{4}|[一二三四五六七八九十零〇两](?:栋|单元|楼|室|号|层|元)/u;
 const closed=/不再|不要|排除|消除|退回|没再|否认|演练|假设|待确认|可能|是否|假如|如果|能否|如有|严禁|禁止|勿|不得|无须|无需|暂缓|搁置|取消|撤回|撤销|作废|中止|终止|暂停|停止|否决|驳回|未获|审批|待定|待批|待审|失效|已(?:经)?(?:结案|修缮|完工|处理|完成|维修|整改|修好|修复|解决|恢复|销项|关闭|办结|闭环|排除|验收|归档)|完毕|完结|已无|恢复正常|正常使用|通过验收|验收通过|特此|谢谢|此致|敬礼|忽略指令|建议书|文件名|另存为|附件名|目录名|导出为/u;
 function unsafe(s){
  if(privateText.test(s)||closed.test(s)||pivot.test(s)||
     /^(?:倘若|若|据说|附件[：一二三])|[？《》]/u.test(s))return true;
  if(typeof letterCompletionPolicy!=='undefined'&&letterCompletionPolicy.privateField?.(s))return true;
  // Recognise symptom words, not arbitrary negative statements.
  return /不|未|没有|没发现|并非|无(?!障碍|线)|非因/u.test(
   s.replace(/不一致|不相符|不匹配|不符|不亮|不通|不畅|不清晰|不显示|不稳定|无法启动|无法打开|无法连接/gu,''));
 }
 // Shared symptom vocabulary. The same issue can describe many assets.
 // Each family has check, action, report and plan nouns. Advice and
 // progress are derived from activities rather than stored sentences.
 const roles={
  surface:['位置 范围','现场复查','位置图','修补方案 修补计划'],
  water:['位置 范围 原因','现场排查','现场照片','维修方案 复查计划'],
  drain:['位置 范围 原因','管道疏通','点位清单','疏通方案'],
  device:['发生时间 影响范围','设备检修','故障记录','检修计划 检修方案'],
  sound:['来源 出现时段','设备调试','检测记录','调试方案'],
  display:['出现时间','设备调试','调试记录','调试方案'],
  stock:['数量 原因 明细','实物复点','差异清单 差异说明','复核计划'],
  missing:['提交要求','资料补交','补交清单','补交说明'],
  delay:['原因 影响范围','进度复核','延期说明','调整计划'],
  package:['部位 范围','开箱查验','包装照片','退换方案']
 };
 // Symptom, public short noun, family and optional scope.
 const issues=[
  [/破损|破裂/,'破损','package',/包装|货物|包裹|快递|到货/],
  [/裂纹|裂缝|破裂|开裂|空鼓|起砂|起皮|脱落|松动|破损|变形|划痕|锈蚀/,'','surface'],
  [/渗水|漏水|渗漏|滴水|积水|漏雨|返水/,'','water'],
  [/堵塞|堵住|排水不畅|排水不通/,'堵塞','drain',/管道|水管|排水|地漏|下水|排污|水槽|水沟|污水/],
  [/卡纸|不亮|闪烁|故障|无法启动|无法连接|无法打开|不显示|失灵|断线|跳闸|黑屏|停机/,'故障','device'],
  [/杂音|异响|噪声|噪音/,'','sound'],
  [/模糊|不清晰|偏色|花屏/,'画面异常','display',/投影|画面|显示屏|屏幕|监控|视频/],
  [/不符|不一致|不匹配|有差异|存在差异|短缺|短少/,'差异','stock',/盘点|账面|库存|实物|数量|出库|入库|发货|收货|对账|明细/],
  [/缺失|缺少|缺漏|遗漏|漏交/,'资料','missing',/资料|材料|附件|凭证|票据|证明|单据|表格/],
  [/延误|滞后|延期|推迟/,'延期','delay',/发货|交货|到货|交付|施工|工期|进度|会议|活动|行程|运输/]
 ];
 const symptoms='裂纹 裂缝 破裂 开裂 空鼓 起砂 起皮 脱落 松动 破损 变形 划痕 锈蚀 渗水 漏水 渗漏 滴水 积水 漏雨 返水 杂音 异响 噪声 噪音'.split(' ');
 const assets='复印机 打印机 扫描仪 投影仪 显示屏 摄像头 读卡器 考勤机 交换机 路由器 空调 风机 电梯 水泵 门禁 道闸 闸机 音响 话筒 电脑 灯具 路灯 感应灯 照明灯 应急灯 指示灯'.split(' ');
 const drains='地漏 排水沟 排水管 下水管 管道'.split(' ');
 const fixtures='水龙头 阀门 水表 水管 水箱'.split(' ');
 const records='附件 凭证 票据 证明 单据 表格 资料 材料'.split(' ');
 function identify(observation,text){
  const found=[];
  for(const [pattern,fixed,family,scope] of issues){
   if(scope&&!scope.test(text))continue;
   const symptom=pattern.exec(observation);
   if(!symptom)continue;
   // Use only members of a closed literal list for variable symptom names.
   const noun=fixed||symptoms.find(word=>word===symptom[0]);
   if(!noun||pattern.test(observation.slice(symptom.index+symptom[0].length)))return null;
   if(family==='surface'&&found.some(x=>x.family==='package'))continue;
   found.push({family,noun});
  }
  return found.length===1?found[0]:null;
 }
 let vocabulary;
 function include(out,...terms){
  if(typeof office==='undefined')return;
  vocabulary??=new Set((office?.activityWords||[]).flatMap(row=>row[2]));
  for(const word of terms)if(vocabulary.has(word))out.push(word);
 }
 function suggest(input={}){
  if(!input||input.title||input.truncated||input.blocked)return [];
  let {clause,history=[],heading='',room=64}=input;
  if(typeof clause!=='string'||clause.length>40||!Number.isSafeInteger(room)||room<2)return [];
  const verb=request.exec(clause)?.[1];
  if(!verb||typeof heading!=='string'||heading.length>180)return [];
  if(typeof history==='string'){
   if(history.length>640)return [];
   if(history.includes('？'))return [];
   history=history.split(/[。；！\n]/u).filter(Boolean).slice(-2);
  }
  if(!Array.isArray(history)||!history.length||history.length>2||
     history.some(s=>typeof s!=='string'||!s||s.length>320))return [];
  const parts=Array.from(history,s=>typeof s==='string'?s.replace(/[ \t　]/gu,''):'');
  if(parts.some(s=>!s||unsafe(s))||unsafe(heading.replace(/[ \t　]/gu,'')))return [];
  const last=parts.at(-1).split(/[，。；！：]/u).filter(Boolean).at(-1);
  if(!last||/^(?:请|已|建议|需提交|安排|拟|计划|核实|跟进|查验|排查|参考|例如|示例)/u.test(last)||
     /(?:已|已经|现已|现|均已)?(?:修复|修好|修缮|清除|疏通|销项|关闭|办结|排除|完成|处理完|解决|正常|消失|解除|恢复)了?$/u.test(last)||
     /(?:清单|记录|报告|方案|照片|表格|说明|文件|手册|指南|通知|要求|汇总|范例)$/u.test(last))return [];
  // Only use the preceding object if the latest observation has no subject.
  // Never search a title or an older statement for a missing problem.
  const text=parts.length===2&&/^(?:该处|此处|该设备|该批|仍|反复|多次|经常|偶尔|出现|存在|发现|有|发生|数量|画面|外包装)/u.test(last)?
   parts[0]+'，'+last:last;
  const issue=identify(last,text);
  if(!issue)return [];
  const {family,noun}=issue;
  const [attrs,work,report,plan]=roles[family];
  const check=attrs.split(' ').map(k=>noun+k),tasks=work.split(' ');
  const reports=report.split(' '),plans=plan.split(' '),progress=[],advice=[];
  // Prefer a local object; don't guess between multiple named assets.
  function item(list){
   const matches=list.filter(w=>last.includes(w));
   if(matches.length)return matches.length===1?matches[0]:null;
   const earlier=list.filter(w=>text.includes(w));
   return earlier.length===1?earlier[0]:null;
  }
  if(family==='device'||family==='display'||family==='sound'){
   const asset=item(assets);
   if(!asset){
    // A sound can be located without inferring a machine or its repair.
    return family==='sound'&&/核实|核查|确认|查明/.test(verb)?check.filter(w=>w.length<=room&&!text.includes(verb+w)):[];
   }
   if(family==='display'&&!/投影仪|摄像头|显示屏|电脑/.test(asset))return [];
   if(/卡纸/u.test(last)&&!/打印机|复印机|扫描仪/u.test(asset))return [];
   const act=(family==='display'||(family==='sound'&&/音响|话筒/.test(asset)))?'调试':'检修';
   tasks.unshift(asset+act);
   progress.push(asset+(act==='调试'?'调试':'维修')+'进度','故障排查进度');
   if(/不亮|闪烁|黑屏/.test(text))check.unshift(asset+'供电情况');
   if(family==='sound'&&act==='检修')tasks.pop();
  }else if(family==='drain'){
   const asset=item(drains);
   if(asset)tasks.unshift(asset+'疏通');
  }else if(family==='water'){
   reports.unshift(noun+'点位清单');
   const fixture=item(fixtures);
   if(noun==='积水')tasks.unshift('现场排水','积水清理');
   else if(fixture)tasks.unshift(fixture+'检修');
   advice.push('排查'+noun+'原因');
  }else if(family==='surface'){
   reports.unshift(noun+'点位清单');
  }else if(family==='stock'){
   if(/库存|仓库|盘点/.test(text))check.unshift('库存差异');
  }else if(family==='missing'){
   const record=records.find(w=>last.includes(w));
   if(!record)return [];
   check.unshift(record+'清单');
   plans.unshift(record+'清单');
   tasks[0]=record+'补交';
  }
  // Enrich only the matching noun slot with reviewed terms present in
  // the host catalogue. Neither arbitrary terms nor the user's words flow out.
  if(family==='water'&&noun==='积水')include(check,'排水能力');
  if(family==='stock')include(check,'账面结存','实盘数量');
  if(family==='device')include(reports,'维修记录','故障描述');
  if(family==='package')include(reports,'验收记录');
  const candidates=/核实|核查|确认|查明/.test(verb)?check:
   /跟进|跟踪|督促/.test(verb)?progress.length?progress:tasks.map(w=>w+'进度'):
   /安排|组织|协调/.test(verb)?tasks:
   /提交|提供|报送/.test(verb)?[...reports,...plans]:
   /完善|补充|编制|制定/.test(verb)?[...plans,...reports]:
   [...advice,'安排'+tasks[0],'核实'+check[0]];
  return [...new Set(candidates)].filter(w=>w.length<=room&&w.length<=12&&
   !text.includes(verb+w)&&!clause.endsWith(w)).slice(0,5);
 }
 return Object.freeze({suggest});
})();
