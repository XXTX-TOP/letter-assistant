// Examples for the demonstration worksheet only. Never read a live draft or
// call the catalog here: it may still be constructing the supplied descriptor.
;(()=>{
 'use strict';
 const rows=new Map();
 const common={
  issued:'2032-04-01',issuer:'虚构示范区服务组',salutation:'【虚构示范】各位住户：',
  thanks:'感谢您的理解与配合。',phone:''
 };
 const workDate='2032-04-06';
 rows.set('电梯保养通知',{
  workDate,start:'08:05',end:'09:35',place:'虚构示范区甲楼 01 号梯',company:'虚构示范维保组',
  reserve:'自填通行安排',access:'请按现场指引选择通行路线，提前安排出行。',
  items:'检查轿厢内选层按钮。\n核对楼层显示与到站提示。'
 });
 rows.set('全域消杀温馨提示',{
  phase:'作业前通知',workDate,site:'虚构示范区公共绿地及步道',bait:'未确认投放',
  items:'请留意作业区域的现场标识。\n请照看好儿童和宠物，绕开作业区域。'
 });
 rows.set('节假日装修停工通知',{
  holiday:'虚构示范节',firstDay:'2032-04-06',lastDay:'2032-04-08',range:'虚构示范区住宅装修作业',
  staffed:'未确认值守安排',cleanup:'请在停工前收好工具，清理施工现场。',
  cooperate:'请提前告知施工人员停工日期。',blessing:'祝大家假期愉快。',
  items:'请提前调整材料送达时间。\n如需核对复工时段，请联系服务组。'
 });
 rows.set('装修用水防渗漏温馨提示',{
  intro:'装修期间如需清洗地面，请提前安排用水和排水。',
  items:'请勿让清洗用水在地面积聚。\n离场前请检查用水点，及时清理积水。'
 });
 rows.set('装修施工温馨提示',{
  room:'00-0008',salutation:'【虚构示范】业主您好！',intro:'请在装修进场前与施工人员核对下列事项。',
  items:'涉及飘窗改动，请先核对允许施工的范围。\n厨卫防水施工前，请确认闭水试验安排。'
 });

 // Timeless reminders have neither a time nor a site column. The passage
 // notice uses a deadline, not a work interval.
 function notice(kind,intro,first,second,site,schedule='2032年4月6日 08:30—10:30'){
  const suffix=kind.endsWith('温馨提示')?'温馨提示':'通知';
  const headline='关于虚构示范区'+kind.slice(0,-suffix.length)+'的'+suffix;
  rows.set(kind,{headline,intro,items:first+'\n'+second,...(site?{site,schedule}:{})});
 }
 notice('计划停水通知','拟对供水设施进行检修，期间相关楼栋可能暂停供水。',
  '请提前安排生活用水。','外出前请检查水龙头是否关好。','示范甲楼低区');
 notice('计划停电通知','拟检修配电设施，相关区域用电可能短时中断。',
  '请提前保存电脑中的工作资料。','请根据家中设备的用电需求安排使用时间。','示范乙楼公共区域');
 notice('二次供水水箱清洗通知','拟分区清洗二次供水水箱，期间水压可能出现波动。',
  '请核对自家所在供水区域。','如发现供水异常，请向服务组说明楼层及时间。','示范甲楼高区');
 notice('排水管道疏通通知','拟分段检查并疏通公共排水管道。',
  '请提前移开检查井周边的个人物品。','作业期间请绕开围挡。','示范东侧步道沿线');
 notice('门禁系统维护通知','拟调试门禁读卡设备，个别入口可能短时暂停使用。',
  '请留意入口处的通行指引。','如遇门卡无法识别，请记录入口位置并反馈。','示范北门人行通道');
 notice('消防设施检测通知','拟对公共区域的消防设施进行例行检测。',
  '请勿在消防设施前堆放物品。','如遇警报，请留意现场广播和疏散指引。','示范甲楼公共走廊');
 notice('地下车库清洗通知','拟分区清洗车库地面，请相关车主配合临时移车。',
  '请在清洗开始前将车辆移出作业区。','请按现场指引驶入可用车位。','示范地库 A 区 001 至 008 号车位');
 notice('道路临时封闭通知','因路面维护需要，拟临时调整车辆通行路线。',
  '请提前规划出行路线。','请勿在绕行路口临时停车。','示范西门至中心花园路段');
 notice('电动自行车停放充电温馨提示','请共同维护停放区和公共通道的通行秩序。',
  '请将车辆停放在指定区域。','充电结束后请及时移车，方便其他住户使用。');
 notice('园区绿化修剪通知','拟对步道两侧的绿篱进行修剪。',
  '请提前移走绿篱旁的个人物品。','散步时请绕开作业区域。','示范南侧花园步道');
 notice('大件垃圾集中清运通知','拟集中清运废旧家具等大件物品。',
  '请先向服务组登记物品种类和数量。','搬运前请核对集中放置点。','示范西区临时收集点');
 notice('公共通道杂物清理通知','请各户检查并收回放在公共通道的个人物品。',
  '请整理门前的鞋架和纸箱。','如需协助搬运，请提前联系服务组。','示范乙楼各层公共通道','2032年4月6日 17:00 前');
 notice('文明养宠温馨提示','为减少对邻里的影响，请养宠住户配合以下事项。',
  '携宠外出请主动避让行人。','请随身携带清洁用品，及时清理宠物排泄物。');
 notice('装修施工时段通知','为方便住户安排休息，拟集中安排有噪声的装修工序。',
  '请将作业时段提前告知施工人员。','如需调整工序，请先核对允许施工的时间。','示范丙楼装修户','2032年4月7日 09:00—11:30');
 notice('设备平台封窗温馨提示','有封窗需求的住户，请在订购材料前核对方案。',
  '请先确认设备平台允许封闭的范围。','请核对窗框颜色、开启方式及设备检修空间。');
 notice('入户查验预约通知','拟征集方便入户查验的时段，请有需要的住户预约。',
  '请单独联系服务组并说明待查部位。','如需改约，请提前告知新的可选时段。','示范甲楼预约查验户','2032年4月8日 14:00—16:00');
 notice('低温雨雪冰冻温馨提示','如遇低温雨雪天气，请提前安排出行。',
  '请关注当地气象预警。','如发现公共步道结冰，请向服务组反馈位置。');
 notice('强降雨防范温馨提示','如遇强降雨，请留意居家和出行环境的变化。',
  '请提前检查阳台排水口。','如发现公共区域积水，请向服务组反馈具体位置。');

 globalThis.letterBatchSamplesResident=t=>{
  if(t?.mode!=='Resident'||t.blocked||t.custom||t.numbered||!rows.has(t.title)||
     t.id!=='catalog/'+t.title||!Array.isArray(t.fields))return null;
  const data={...common,...rows.get(t.title)},result={};
  for(const {key} of t.fields){
   if(key==='recordId')result.recordId='EXAMPLE-001';
   else if(key.startsWith('sheet_')&&Object.hasOwn(data,key.slice(6)))result[key]=data[key.slice(6)];
   else return null; // Unknown field: do not silently borrow document defaults.
  }
  return result.recordId?result:null;
 };
})();
