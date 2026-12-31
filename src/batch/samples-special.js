// Fictional examples for the separate Excel demonstration sheet only.
;(()=>{
 'use strict';
 const project='虚构示范园',date='2024-02-29';
 const indoor={project,homes:'6',total:'10',closed:'6',full:'4',added:'1',returnedFirms:'1',returned:'3',
  checked:'2',passed:'1',failed:'1',waiting:'1',urgentHomes:'2',urgentTotal:'3',urgentClosed:'2',
  urgentFull:'1',urgentToday:'0',affected:'1',plan:'2',planCheck:'1'};
 const handover={...indoor,date,companies:'示范门窗组｜1\n示范涂装组｜3',buildings:'2｜1\n3｜3',
  priority:'示范门窗组｜1',follow:'逐户核对复查安排。',actions:'按点位整理待查清单。'};
 const group={...handover,department:'虚构工程组',safety:'安全功能待专项复核。',support:'核对配套设施清单。',
  point_location:'示范东梯\n示范西梯',point_result:'待复测\n待安排测试',
  amountProgress:'01｜模拟预算｜1200.00｜400.00｜33.33'};
 // Topic order follows the thirteen numbered columns of the group report.
 [
  ['报警点位编号待核','对照点位表复核编号。'],
  ['配电柜回路标识待核','核对回路清单。'],
  ['轿厢饰面收口待查','按梯号记录收口位置。'],
  ['通话记录待核','逐梯核对测试记录。'],
  ['监控画面编号待核','核对画面与点位的对应关系。'],
  ['门禁点位待核','按单元核对设备清单。'],
  ['管井阀门标识待核','按楼层核对标识。'],
  ['燃气资料待核','核对专业单位提供的资料。'],
  ['地坪接缝待查','按分区标注复查位置。'],
  ['出入口标识待核','核对通行导向。'],
  ['水景设备清单待核','逐项核对设备编号。'],
  ['车位限位器位置待查','按车位标注复查点。'],
  ['移交目录待核','核对资料名称及版本。']
 ].forEach(([detail,next],i)=>{
  const key='system'+String(i+1).padStart(2,'0')+'_';
  group[key+'detail']=detail;
  group[key+'next']=next;
 });
 const reports={
  '户内整改日报':{...indoor,month:'2',day:'28',unassigned:'1',assigned:'1',rework:'1',
   soldTotal:'6',soldClosed:'4',unsoldTotal:'4',unsoldClosed:'2',
   workRates:'示范门窗组｜门窗｜3｜2\n示范涂装组｜涂装｜7｜4',
   urgentUnits:'2-101（1条）：窗框收口待复查',trades:'门窗（1条）｜示范东区：窗框收口待核\n进展及下一步：核对点位',
   firm_name:'示范门窗组',firm_range:'示范东区',firm_issues:'窗框收口｜1',firm_homes:'1',
   firm_reason:'复查时间待确认',firm_request:'请协调现场复查安排。',firm_due:'3-1 15'},
  '承接查验及整改进度汇报':{...handover,transfer:'核对移交目录。',planNote:'按清单逐项查验。',
   system_name:'给排水系统\n门禁系统',system_basis:'登记\n重点',system_count:'3\n1',
   system_detail:'阀门标识待核\n门禁点位待查',system_next:'核对标识清单\n按单元复查'},
  '工程维改工作报告':{project,date,title:project+'工程维改工作报告',precision:'2',
   area_name:'门窗维修\n墙面修补',area_range:'示范东区\n示范西区',area_total:'10\n5',area_closed:'6\n3',
   area_progress:'核对窗框收口\n复核墙面点位',body:'协调入户复查时间。\n核对现场记录。'},
  '工程整改进度汇报（集团版）':group
 };
 const dispatch={
  '印发通知':{docNo:'示办〔2026〕17号',title:'关于印发《示范物资清点办法》的通知',
   body:'请按示范清单逐项核对物资。\n如有疑问，请列明物资编号。',attachments:'示范物资清点办法'},
  '整改通知书':{docNo:'【虚构示范中心】整字〔2026〕第0008号',title:'整改通知书',room:'01-0203',
   body:'示范房间窗框收口待核。',basis:'请对照示范点位清单核查。',actions:'请核实收口情况并反馈处理安排。',
   reply:'请在演练当日反馈',due:'演练结束前',review:'请提交复查记录。',late:'如需延期请说明原因。'},
  '项目请示':{docNo:'虚构分公司'+project+'[2026]013号',project,title:'关于'+project+'物资清点方案的请示',
   dept:'虚构分公司',center:project+'示范服务中心',body:'拟分区清点示范物资，并逐项核对清单。',
   terms:'费用另行核对。',decision:'请审议示范物资清点方案。',attachments:'示范物资清点方案'}
 };
 globalThis.letterBatchSamplesSpecial=t=>{
  if(!t||t.custom||t.blocked||t.id!=='catalog/'+t.title||!Array.isArray(t.fields))return null;
  const rows=t.mode==='Reports'?reports:t.mode==='Dispatch'?dispatch:null;
  if(!rows||!Object.hasOwn(rows,t.title))return null;
  const common=t.mode==='Dispatch'?{date:'2026-12-29',issuer:'虚构示范中心',to:'虚构收件组'}:{};
  const values={recordId:'EXAMPLE-001',...common,...rows[t.title]};
  return Object.fromEntries(t.fields.map(({key})=>[key,Object.hasOwn(values,key)?values[key]:'']));
 };
})();
