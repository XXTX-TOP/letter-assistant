// Isolated Excel examples only. Never use these as draft defaults or issue numbers.
;(() => {
 'use strict';
 const project='虚构示范园区 001',company='示例施工单位甲（虚构）';
 const materials={
  project,category:'示例标识工程',
  entries:[
   {name:'示例楼层牌',model:'示例型 001',quantity:'2 块',match:'待核'},
   {name:'示例方向牌',model:'示例型 002',quantity:'3 块',match:'待核'}
  ]
 };
 const forms=new Map([
  ['每周电梯安全排查报告',{
   day:'2032-01-09',project:'虚构示范单位甲',week:'02',
   previous:'示例：对照上周清单逐项核实，结果待填。',
   risks:'示例：核对点位 001 的巡查记录，风险及整改情况待核。',
   next:'示例：跟进待核点位，补录复查依据。'
  }],
  ['每月安全调度会议纪要',{
   year:'2032',month:'01',meetingTime:'2032-01-12 09:00',venue:'虚构会议室 001',
   attendees:'示例工程组、示例服务组（虚构）',
   problems:'示例议题：核对巡查台账。',measures:'示例议题：核对整改记录。',
   pending:'示例议题：梳理待复查点位。',changes:'示例议题：核对岗位分工。',
   other:'示例议题：梳理资料清单。',remark:'虚构议程，决议和附件按实填写。'
  }],
  ['电梯月度维保安排表',{
   headline:'电梯维保计划（虚构示范）',salutation:'示例园区各位业主：',
   company:'虚构维保单位甲',year:'2032',month:'02',scope:'示例区域的电梯',
   remark:'示例项目：按计划核对维保记录。',access:'示例：具体通行安排待确认。',
   day:'2032-01-28',entries:[
    {area:'示例区 01',days:'01、15、29',workers:'虚构维保组甲'},
    {area:'示例区 02',days:'02、16',workers:'虚构维保组乙'}
   ]
  }],
  ['突发事件处理记录表',{
   day:'2032-02-29',time:'08:05',place:'虚构演练区 001',
   summary:'模拟情境：服务台接到设备异常提示。',actions:'演练任务：登记点位、核对情况。',
   remark:'仅作虚构演练，处理结果和结论留空。'
  }],
  ['工程进度记录表',{
   project,job:'示例标识更新',entries:[
    {day:'2032-01-05',content:'核对示例点位 001',company,remark:'示例第一行'},
    {day:'2032-01-06',content:'核对示例点位 002',company,remark:'示例第二行'}
   ]
  }],
  ['对外委托项目（工程）验收表',{
   project,category:'示例标识工程',amount:'1200.50',company,
   content:'示例拟验项目：标识数量、位置、型号。验收结果由现场人员填写。'
  }],
  ['工程整改通知单',{
   project,job:'示例标识更新',when:'2032-01-08 09:30',deadline:'2032-01-12',
   content:'虚构练习：核对示例标识 001 的安装位置，按确认图纸调整。'
  }],
  ['质保金退款申请表',{
   project,job:'示例标识更新',applicationDate:'2032-02-29',company,term:'1 年',
   acceptanceDate:'2031-02-28',due:'1200.50',paid:'1180.20',
   reason:'虚构金额演示，不作为验收、审批或付款凭证。',withheld:'示例差额 20.30 元，实际扣款依据待核。'
  }],
  ['施工材料样本确认表',materials],
  ['施工材料进场确认表',materials],
  ['维改工程需求申请表',{
   project,category:'示例标识工程',amount:'960.00',urgency:'普通',address:'虚构示范区 001',
   description:'示例需求：增设导向标识。现场图片另行核对。',
   materials:'示例型 001，材质待核。',quantity:'示例数量 2 块，按现场复核。'
  }],
  ['工作报事单',{
   subject:'增设导向标识（虚构示范）',place:'示例通道 001',urgency:'普通',funds:'待核',
   area:'示例通道',current:'楼层牌',issue:'导向信息不足',impact:'行人辨识路线',
   purpose:'完善示例导向',target:'方向牌',action:'增设',scope:'示例点位 001 和 002',
   content:'核对位置并按确认方案设置标识',requirements:'型号和数量按清单核对',
   inspect:'位置、数量和文字',verify:'标识指向'
  }]
 ]);
 globalThis.letterBatchSamplesForms=t=>{
  if(t?.mode!=='form'||t.custom||t.blocked||t.numbered||t.id!=='catalog/'+t.title)return null;
  const draft=forms.get(t.title);
  if(!draft)return null;
  // Project named values into the actual order. Unlisted signatures, evaluations,
  // acceptance opinions and approvals stay blank, including entire detail columns.
  return Object.fromEntries(t.fields.map(({key})=>{
   if(key==='recordId')return [key,'EXAMPLE-001'];
   if(key.startsWith('sheet_')){
    const k=key.slice(6);
    if(Object.hasOwn(draft,k)&&typeof draft[k]==='string')return [key,draft[k]];
   }else if(key.startsWith('column_')&&draft.entries){
    const k=key.slice(7);
    if(draft.entries.every(row=>Object.hasOwn(row,k)))return [key,draft.entries.map(row=>row[k]).join('\n')];
   }
   return [key,''];
  }));
 };
})();
