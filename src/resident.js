// Resident messages share one set of fields. Only the chat rendition uses emoji.
// Status statements are positive choices. New/blank forms never claim past work.
const residentNotices=(()=>{
 const {today,dateOK,projectKey}=typeof module!=='undefined'&&module.exports?require('./letter.js'):letterTools;
 const lift='电梯保养通知',pest='全域消杀温馨提示',pause='节假日装修停工通知',water='装修用水防渗漏温馨提示';
 const decor='装修施工温馨提示';
 const codes=['Lift','Pest','Pause','Water','Decor'];
 const kinds=[lift,pest,pause,water,decor],group='业主通知与提示';
 const dayFields=new Set(['issued','workDate','firstDay','lastDay']),times=new Set(['start','end']);
 const switches=Object.fromEntries(Array.from({length:5},(_,i)=>['show'+(i+1),{yes:'列入提示',no:'本户不涉及'}]));
 const choices={...switches,
  reserve:{pending:'尚未确认保留数量',one:'已确认每单元保留一部',custom:'自填通行安排'},
  phase:{planned:'作业前通知',done:'作业后播报（确认已完成）'},
  bait:{pending:'未确认投放',yes:'确认已投放灭鼠防虫药剂'},
  staffed:{pending:'未确认值守安排',yes:'已确认各部门在岗值守'}
 };
 const closingFields={issuer:'落款单位',issued:'发布日期'};
 const hello='尊敬的各位业主、住户：';
 const centers=['紫境雅苑','融泽府'].map(project=>({project,center:project+'客户服务中心'}));
 const defaults={issuer:centers[1].center,issued:''};
 function greeting(raw,project){
  const m=/^(尊敬的)(.*?)((?:各位)?业主(?:、住户)?[：:]?)$/.exec(raw);
  if(!m||m[2]&&!centers.some(s=>projectKey(s.project)===projectKey(m[2])))return raw;
  return m[1]+project+m[3];
 }
 function applyCenter(kind,q,site){
  const {project,center}=site,values={issuer:center,salutation:greeting(q.salutation,project)},warnings=[];
  const mentions=(text,name)=>projectKey(text).includes(projectKey(name));
  const other=centers.find(s=>s.project!==project&&(mentions(q.issuer,s.project)||mentions(q.place,s.project)));
  if(other){
   if(kind===lift){
    if(q.place==='融泽府12栋'||projectKey(q.place)===projectKey(other.project+'____栋'))values.place=project+'____栋';
    else if(mentions(q.place,other.project))warnings.push('自填保养地点仍有其他项目名称，请修改。');
    if(q.reserve==='one')values.reserve='pending';
    warnings.push('请重新核对保养楼栋、时段和通行安排。');
   }
   if(defs.get(kind).standardNotice&&(q.site||q.schedule))warnings.push('原有通知时间及范围将保留，请核对新项目的安排。');
   if(q.phone?.trim()){values.phone='';warnings.push('将清空另一项目的热线，请填写本项目的公开号码。')}
   if(kind===pause&&q.staffed==='yes'){values.staffed='pending';warnings.push('值守安排将改为未确认，请重新核实。')}
   if(kind===pest&&q.phase==='done'){values.phase='planned';warnings.push('消杀状态将恢复为作业前通知，请重新确认。')}
   if(kind===decor&&(q.room||q.photos.length))warnings.push('原有房号和照片将保留，请核对是否属于同一项目。');
  }
  if(kind===lift&&!q.place.trim())values.place=project+'____栋';
  return {values,warnings};
 }
 const numbered=(n,word)=>Object.fromEntries(Array.from({length:n},(_,i)=>['item'+(i+1),word+' '+(i+1)]));
 const defs=new Map();
 function add(kind,labels,initial,guide){
  defs.set(kind,{kind,labels:{...labels,...closingFields},initial:{...defaults,...initial},guide,resident:true});
 }
 add(lift,{workDate:'保养日期',start:'开始时间',end:'结束时间',place:'保养地点及楼栋',company:'维保单位',reserve:'轮流维保安排',access:'通行安排',
  salutation:'称呼',...numbered(5,'保养内容'),thanks:'结束语'},
  {salutation:hello,workDate:'',start:'14:00',end:'16:00',place:'融泽府12栋',company:'电梯维保单位',reserve:'pending',access:'',
   item1:'检查电梯控制柜及井道内设备的运行情况。',
   item2:'清洁轿厢内外的按钮、镜面等设施。',
   item3:'检查电梯门的开闭情况及感应功能，按需调整。',
   item4:'检查电梯上行、下行速度及运行情况，按需调整。',
   item5:'检查紧急报警装置和应急照明的工作情况。',
   thanks:'由此给您带来不便，敬请谅解！'},
  '维保 例行保养 梯控 维护时间 轮流保养 保留电梯 通行安排');
 add(pest,{phase:'作业状态',workDate:'消杀日期',site:'消杀范围',bait:'药剂投放情况',salutation:'称呼',...numbered(3,'温馨提醒'),thanks:'结束语'},
  {phase:'planned',workDate:'',site:'园区公共区域、绿化带、楼道及隐蔽角落',bait:'pending',salutation:hello,
   item1:'消杀后绿植表面可能残留药剂，请勿触摸、采摘花草。',
   item2:'请勿靠近药剂投放点，不要触碰、捡拾药剂。',
   item3:'请照看好老人和孩子，牵好宠物，避免宠物啃食绿植或在隐蔽角落逗留。',
   thanks:'用心守护家园环境，愿您尽享静谧雅致生活！'},
  '管家播报 消杀 除四害 灭蚊虫 药剂 绿植 宠物');
 add(pause,{holiday:'节日名称',firstDay:'停工首日（含）',lastDay:'停工末日（含）',range:'停工范围',phone:'服务中心热线（选填）',
   staffed:'值守情况',salutation:'称呼',cleanup:'节前安排',cooperate:'配合事项',blessing:'祝福语（留空自动生成）'},
  {holiday:'国庆',firstDay:'',lastDay:'',range:'园区内所有装修施工作业',phone:'',staffed:'pending',salutation:hello,
   cleanup:'请正在装修的业主及施工单位提前安排工期，节前完成现场清理和物料归置，关闭施工用水、用电，落实现场安全防护措施。',
   cooperate:'请严格遵守假期停工安排，相互转告、共同监督，一起维护安静舒适的居住环境。',blessing:''},
  '国庆 春节 中秋 假期 禁止施工 暂停装修 节前清场 停工时间 热线 值守');
 add(water,{salutation:'称呼',intro:'提醒事由',...numbered(3,'注意事项'),thanks:'结束语'},
  {salutation:'尊敬的融泽府业主：',issuer:'融泽府物业服务中心',
   intro:'您好！为避免装修过程中因大量用水发生渗漏、影响邻里，现温馨提醒：',
   item1:'请勿将楼板直接当作防水层使用，请勿在室内大面积冲水或浸泡地面。',
   item2:'地面清洗、打磨等作业时，请做好防水保护，及时清理积水，避免积水通过楼板缝隙渗漏至楼下。',
   item3:'卫生间、厨房等区域施工前，请按装修管理要求做好相关防护。',
   thanks:'感谢您的理解与配合，共同维护安全、舒适的居住环境。'},
  '装修用水 楼板渗漏 防水 楼下 邻里 清洗 打磨 积水 厨房 卫生间');
 add(decor,{room:'楼栋及房号（选填）',salutation:'称呼',intro:'开场说明',...numbered(5,'提醒事项'),
   ...Object.fromEntries(Object.keys(switches).map((k,i)=>[k,['飘窗及企口','防水与闭水试验','空调外机','阳台检修口','飘窗底部防水'][i]])),
   thanks:'结束语'},
  {room:'',salutation:'业主您好！',intro:'您家装修有以下事项需要提醒，请您和施工人员一起核对：',
   item1:'飘窗企口涉及外墙连接部位，请勿擅自拆改，也不要使用电锤等工具强行凿除。如有设计调整需求，请先核对图纸和允许施工的范围，避免开裂、渗水。',
   item2:'厨房、卫生间、阳台等原有防水层如因施工受到影响，请按设计要求恢复防水，并做好闭水试验及检查记录。',
   item3:'空调外机须安装在原设计的设备平台内，严禁外挑或搭出设备平台。',
   item4:'阳台存水弯处封板前，请预留检修口，方便后续检查和维修。',
   item5:'如需处理飘窗底部防水，请联系物业，物业可协助联系开发单位核实处理方案。',
   ...Object.fromEntries(Object.keys(switches).map(k=>[k,'yes'])),thanks:'感谢您的理解与配合！'},
  '单户装修提醒 飘窗 企口 设备平台 厨卫防水 闭水试验 空调外机 存水弯 检修口');
 defs.get(decor).photo='photos';
 // One source of truth for the picker, editor, chat, DOCX and Word re-import.
 const scenarios=[
  ["Supply","设施维护","计划停水通知","计划停水","因供水设施检修需要，以下区域拟暂停供水。","请根据家庭需要提前安排用水。","停水期间请留意家中用水设备的状态，外出前确认水龙头已关闭。","恢复供水后如发现水压或水质异常，请及时联系客户服务中心。"],
  ["Power","设施维护","计划停电通知","计划停电","因供电设施检修需要，以下区域拟暂停供电。","请提前保存电子设备中的工作资料，合理安排用电。","如家中有需要持续供电的设备，请提前做好安排，必要时联系管家。","电梯及门禁的通行安排请以现场指引为准。"],
  ["Tank","设施维护","二次供水水箱清洗通知","二次供水水箱清洗","为维护二次供水设施，拟分区开展水箱清洗作业。","作业期间供水可能受到影响，请提前安排生活用水。","请留意本楼栋供水调整信息，具体恢复时间以现场通知为准。","如有用水异常，请告知管家所在楼栋、楼层和具体情况。"],
  ["Drain","设施维护","排水管道疏通通知","排水管道疏通","为保持公共排水管道畅通，拟开展管道检查及疏通作业。","作业区域周边请勿堆放杂物或停放车辆。","如需入户配合，管家将另行联系，请先核实上门人员身份。","如发现排水不畅或返水，请及时反馈具体位置。"],
  ["Access","设施维护","门禁系统维护通知","门禁系统维护","为改善通行体验，拟对门禁系统进行维护。","维护期间部分出入口可能短时无法使用，请按现场指引通行。","请勿替陌生人员刷卡开门。","如维护结束后仍无法通行，请联系管家协助处理。"],
  ["Alarm","设施维护","消防设施检测通知","消防设施检测","拟对园区消防设施开展例行检测，部分区域可能出现短时测试声响。","请留意现场工作人员和广播的指引，保持疏散通道畅通。","如发现烟雾、明火等异常情况，请立即报警并及时疏散，切勿自行认定为测试。"],
  ["Garage","车辆与通行","地下车库清洗通知","地下车库清洗及车辆临时移位","为便于清洗车库地面，拟分区安排清洗作业。","请在作业开始前将涉及区域的车辆临时移至允许停放的位置。","请避开正在清洗的区域，慢行并留意地面湿滑。","如车辆暂时无法移动，请提前与管家联系。"],
  ["Road","车辆与通行","道路临时封闭通知","园区道路临时封闭","因园区道路施工作业需要，拟对以下路段实施临时通行调整。","请提前规划出行路线，按现场指引绕行。","请勿将车辆停放在临时通道、转弯处和施工围挡旁。","如有搬家、送货等需求，请提前联系管家协调通行。"],
  ["Bike","车辆与通行","电动自行车停放充电温馨提示","电动自行车规范停放及充电","为保障公共通行和用电安全，温馨提醒大家：","请将电动自行车停放在指定区域，保持楼梯间、疏散通道和安全出口畅通。","请使用配套充电设施，勿私拉电线充电。","请勿将电动自行车或其蓄电池带入电梯或住宅内充电。"],
  ["Trees","环境与秩序","园区绿化修剪通知","园区绿化修剪","为维护园区绿化环境，拟开展树木及绿篱修剪作业。","请提前移走作业区域内的车辆和个人物品。","请勿进入作业围挡内，经过附近时请照看好儿童及宠物。","作业期间可能产生短时噪声，敬请谅解。"],
  ["Bulk","环境与秩序","大件垃圾集中清运通知","大件垃圾集中清运","为方便住户处置废旧家具等大件物品，拟安排集中清运。","有清运需求的住户，请提前联系管家确认可接收的物品和投放地点。","请在约定时段送至指定位置，勿将大件物品堆放在楼道或电梯厅。","装修垃圾请按装修管理要求另行办理清运。"],
  ["Passage","环境与秩序","公共通道杂物清理通知","公共通道杂物清理","为保持楼道及公共区域整洁、畅通，请各位住户配合清理个人物品。","请检查自家门前、电梯厅及楼梯间，及时收回鞋柜、纸箱、童车等个人物品。","请勿在疏散通道、安全出口及消防设施前堆放物品。","如大件物品搬运有困难，请提前联系管家协调。"],
  ["Pet","环境与秩序","文明养宠温馨提示","文明养宠","为维护整洁、安静的居住环境，温馨提醒各位养宠家人：","携犬外出请使用牵引绳，主动避让老人、儿童和其他行人。","请随身携带清洁用品，及时清理宠物排泄物。","请照看好宠物，避免持续吠叫影响邻里休息。"],
  ["Noise","装修与服务","装修施工时段通知","装修施工时段及噪声管理","为减少装修作业对邻里休息的影响，请装修业主和施工人员共同遵守本项目施工安排。","请提前告知施工单位允许作业的日期和时段，合理安排工序。","涉及敲击、切割、钻孔等噪声较大的作业，请遵守本项目规定的作业时段。","如需核对特殊日期的施工安排，请在施工前咨询客户服务中心。"],
  ["Window","装修与服务","设备平台封窗温馨提示","规范设备平台封窗样式","为维护建筑外立面整体风貌，请有设备平台封窗需求的业主先核对本项目要求。","施工前请向客户服务中心咨询允许封闭的范围，按要求提交图纸并办理相关手续。","型材、颜色、玻璃、五金件及开启方式请以本项目确认的样式和技术要求为准。","请勿擅自拆改原有窗框、窗台及外立面。"],
  ["Visit","装修与服务","入户查验预约通知","入户查验预约","为便于核对户内待跟进事项，现征集方便入户查验的时间。","请私信专属管家预约时段，并说明拟查验的部位和问题。","请勿在业主群公开房号、电话号码或门锁密码。","入户前请核实工作人员身份。如需改约，请提前联系管家。"],
  ["Cold","天气提醒","低温雨雪冰冻温馨提示","低温雨雪冰冻天气防范","如遇低温、雨雪或道路结冰，请大家关注当地气象预警，提前做好出行和居家安排。","出行请留意台阶、坡道及地库出入口的湿滑路面。","请检查门窗和室外用水设施，如发现漏水或结冰，请及时联系管家。","请留意园区临时通行提示，照看好老人和儿童。"],
  ["Rain","天气提醒","强降雨防范温馨提示","强降雨天气防范","雨季来临，请关注当地气象预警，提前检查门窗及阳台排水情况。","请收好窗台和阳台外侧容易掉落的物品。","请留意地库出入口、低洼路段的积水及临时管控提示。","发现公共区域积水或排水异常时，请向管家反馈位置。"]
 ];
 const timeless=new Set(['Bike','Pet','Cold','Rain','Window']);
 const reminder=new Set([...timeless,'Passage']);
 for(const [code,category,kind,topic,intro,...points] of scenarios){
  const when=!timeless.has(code),title='关于'+topic+(kind.endsWith('提示')?'的温馨提示':'的通知');
  kinds.push(kind);codes.push(code);
  add(kind,{headline:'通知标题',salutation:'称呼',intro:'通知事由',...(when?{schedule:code==='Passage'?'清理时限':'时间安排',site:'涉及范围或地点'}:{}),
    ...numbered(points.length,'注意事项'),phone:'服务中心热线（选填）',thanks:'结束语'},
   {headline:title,salutation:hello,intro,...(when?{schedule:'',site:''}:{}),
    ...Object.fromEntries(points.map((s,i)=>['item'+(i+1),s])),phone:'',thanks:reminder.has(code)?'感谢您的理解与配合！':'由此给您带来不便，敬请谅解。'},
   [category,topic,...points].join(' '));
  Object.assign(defs.get(kind),{category,when,standardNotice:true});
 }
 const itemKey=k=>/^item[1-9]\d{0,5}$/.test(k);
 const standardItems=kind=>Object.keys(defs.get(kind).labels).filter(itemKey);
 // Stable field ids keep formatting attached when rows move. Old drafts have
 // neither a sequence nor extra keys, so continue to use the original order.
 const order=(kind,q)=>q.itemOrder==null?standardItems(kind):q.itemOrder?q.itemOrder.split(','):[];
 const visibleItems=(kind,q)=>order(kind,q).filter(k=>q['show'+k.slice(4)]!=='no');
 function prepareList(kind,target,raw){
  if(!raw||typeof raw!=='object')return;
  const standard=standardItems(kind),names=Object.keys(raw).filter(itemKey);
  if(!Object.prototype.hasOwnProperty.call(raw,'itemOrder')&&!names.some(k=>!standard.includes(k)))return;
  if(raw.itemOrder!==undefined&&(typeof raw.itemOrder!=='string'||raw.itemOrder.length>2200))throw Error('事项顺序格式错误。');
  const ids=raw.itemOrder===undefined?[...new Set([...standard,...names])]:order(kind,raw);
  if(ids.length>200||!ids.every(itemKey)||new Set(ids).size!==ids.length||names.some(k=>!ids.includes(k)))throw Error('请核对通知事项编号与顺序。');
  for(const k of standard)if(!ids.includes(k))delete target[k];
  for(const k of ids)if(!Object.prototype.hasOwnProperty.call(target,k))target[k]='';
  target.itemOrder=ids.join(',');
 }
 function blank(kind,paper=false){
  const q={...defs.get(kind).initial,issued:paper?'':today()};
  if(kind===decor)q.photos=[];
  if(paper){
   q.issuer='';
   if(kind===lift)q.place=q.start=q.end='';
   if(kind===water)q.salutation=hello;
   if(kind===pause)q.holiday='';
  }
  return q;
 }
 function issues(kind,q){
  const problems=[],notes=[];
  for(const k of Object.keys(q)){
   if(choices[k]&&!Object.prototype.hasOwnProperty.call(choices[k],q[k]))problems.push('请核对'+defs.get(kind).labels[k]+'。');
   if(dayFields.has(k)&&q[k]&&!dateOK(q[k]))problems.push('请核对日期。');
   if(times.has(k)&&q[k]&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(q[k]))problems.push('请使用 24 小时制时分。');
  }
  if(kind!==pause&&!visibleItems(kind,q).length)problems.push('请至少保留一条提示。');
  if(kind===pest&&q.bait==='yes'&&!visibleItems(kind,q).includes('item2'))problems.push('删除药剂提醒前请先取消已投放选项。');
  if(defs.get(kind).standardNotice){
   if(!q.headline.trim())problems.push('请填写通知标题。');
   if(defs.get(kind).when&&(!q.schedule.trim()||!q.site.trim()))notes.push('请补充本次时间和范围，未填会保留空白线。');
  }
  if(kind===lift){
   if(q.start&&q.end&&q.end<=q.start)problems.push('保养结束时间须晚于开始时间。');
   if(q.reserve!=='custom'&&q.access.trim())problems.push('请核对自填通行安排。');
   if(q.reserve==='pending')notes.push('未确认轮流维保，通知中不承诺保留电梯数量。');
  }
  if(kind===pest){
   if(q.phase!=='done'&&q.bait==='yes')problems.push('作业前通知不得沿用已投放的表述。');
   if(q.phase==='done'&&q.workDate&&q.issued&&q.workDate>q.issued)problems.push('消杀完成日期不能晚于播报日期。');
   if(q.phase==='done'&&q.workDate>today())problems.push('未来日期不能标为已完成。');
   if(q.phase==='done'&&!q.workDate)problems.push('确认已完成时请填写实际消杀日期。');
  }
  if(kind===pause&&q.firstDay&&q.lastDay&&q.lastDay<q.firstDay)problems.push('停工末日不能早于首日。');
  const begin=q.firstDay||q.workDate;
  if(kind!==water&&q.phase!=='done'&&q.issued&&begin&&begin<q.issued)notes.push('发布日期晚于作业或停工首日，请核对。');
  if(q.issued&&q.issued!==today())notes.push('本稿发布日期并非今天，复用时请更新日期。');
  return {problems,notes};
 }
 const date=s=>s&&dateOK(s)?s.split('-').map(Number).map((v,i)=>v+'年月日'[i]).join(''):'____年__月__日';
 function value(k,v){
  if(dayFields.has(k))return date(v);
  if(times.has(k))return v||'__:__';
  return v.trim()||'________';
 }
 // Store the literal source intervals while expanding. Repeated names, locations
 // and repeated Chinese words can be independently marked in the editor.
 function lines(kind,q,chat=false){
  const out=[];
  function add(id,pattern,role='body'){
   let text='',ranges=[];
   for(const [i,s] of pattern.split(/\{([A-Za-z0-9]+)\}/).entries()){
    if(i%2){
     const v=value(s,q[s]);
     if(v===q[s].trim()&&v)ranges.push([s,text.length,v.length]);
     text+=v;
    }else text+=s;
   }
   out.push({id,pattern,text,role,ranges});
  }
  const salute=()=>add('salutation','{salutation}','hello');
  const list=()=>visibleItems(kind,q).forEach((k,i)=>{
   const emoji=chat&&[lift,decor].includes(kind)&&i<9;
   const extra=kind===pest&&k==='item2'&&q.bait==='yes'&&q.phase==='done'?'园区隐蔽点位已投放灭鼠防虫药剂。':'';
   add(k,(emoji?(i+1)+'️⃣ ':(i+1)+'. ')+extra+'{'+k+'}','item');
  });
  if(kind===lift){
   add('title','关于电梯例行保养的通知','title');salute();
   add('company','{company}将开展电梯例行保养工作。具体安排如下：');
   add('workHead',chat?'⏰ 维护时间':'一、维护时间及地点','head');
   add('workDate','日期：{workDate}','label');
   add('start','时间：{start}—{end}','label');
   add('place','地点：{place}','label');
   add('tasksHead',chat?'🔧 维护内容':'二、维护内容','head');list();
   const reserve=q.reserve==='one'?'物业已协调各单元电梯轮流维保，期间每单元保留一部电梯正常通行。':
    q.reserve==='custom'?'{access}':'保养期间请留意现场提示，提前安排出行。';
   add('reserve',(chat?'🚧 ':'')+reserve,'body');
   add('thanks','{thanks}','close');
  }else if(kind===pest){
   add('title',chat?'🙋‍♂️管家播报·全域消杀温馨提示':pest,'title');
   if(chat)add('broadcast',q.phase==='done'?'📢【园区全域消杀 如约开展】':'📢【园区全域消杀 温馨预告】','head');
   salute();
   const when=q.workDate&&q.workDate===q.issued?'今日':'{workDate}';
   add('site','为改善园区居住环境，减少蚊虫等害虫滋生，'+(q.phase==='done'?when+'已对{site}开展专业消杀作业。':'计划于'+when+'对{site}开展专业消杀作业。'));
   add('reminders',chat?'🎀 温馨提醒各位家人：':'请各位业主、住户注意以下事项：','head');
   list();
   add('thanks','{thanks}'+(chat?'✨':''),'close');
  }else if(kind===pause){
   add('holiday','{holiday}假期禁止施工温馨通知','title');salute();
   add('intro','您好！{holiday}假期将至，为保障各位业主和住户假期休息，营造安静舒适的居住环境，现将装修停工安排通知如下：');
   add('firstDay','{firstDay}至{lastDay}，全面暂停{range}。','strong');
   add('cleanup','{cleanup}');add('cooperate','{cooperate}');list();
   add('phone',(q.staffed==='yes'?'假期物业各部门在岗值守，园区物业服务正常运行。':'')+
    '如需帮助，请联系专属管家'+(q.phone.trim()?'或拨打服务中心热线：{phone}':'')+'。');
   add('blessing',q.blessing.trim()?'{blessing}':'预祝各位业主及家人{holiday}喜乐，阖家安康，万事顺遂！','close');
  }else if(kind===decor){
   if(!chat)add('title',decor,'title');
   if(q.room.trim())add('room','房号：{room}','label');
   salute();add('intro','{intro}');
   list();
   if(q.photos?.length)add('photos','现场位置见附图。','photo');
   add('thanks','{thanks}'+(chat?'[愉快]':''),'close');
  }else if(kind===water){
   if(!chat)add('title',water,'title');
   salute();add('intro','{intro}');list();add('thanks','{thanks}','close');
  }else{
   add('headline','{headline}','title');salute();add('intro','{intro}');
   const def=defs.get(kind);
   if(def.when){
    add('schedule',def.labels.schedule+'：{schedule}','strong');
    add('site','涉及范围：{site}','label');
   }
   list();
   if(q.phone.trim())add('phone','服务中心热线：{phone}','label');
   add('thanks','{thanks}','close');
  }
  if(!chat||kind!==decor){add('issuer','{issuer}','issuer');add('issued','{issued}','date')}
  return out;
 }
 function message(kind,q){
  const rows=lines(kind,q,true);
  return rows.map(({text,role},i)=>{
   const previous=rows[i-1]?.role;
   const tight=role==='date'||role==='label'||role==='item'&&kind!==pest||previous==='hello'||previous==='head';
   return (i===0?'':tight?'\n':'\n\n')+text;
  }).join('');
 }
 function write(kind,q,{text,geo,items}){
  const rows=lines(kind,q);
  const signatureWidth=Math.min(geo.width,Math.max(3500,Array.from(q.issuer.trim()).length*285+200));
  for(const {id,text:s,role,ranges} of rows){
   const top=role==='title',head=role==='head',sign=role==='issuer'||role==='date',list=role==='item',strong=role==='strong';
   text(s,'wf'+id,{noticeKey:'LA_'+codes[kinds.indexOf(kind)]+'_'+id,role:top?'title':head?'heading':sign?'signature':'',sourceSpans:ranges,
    size:top?21:14,line:top?720:sign?490:505,bold:top||head||strong,font:top?'宋体':'仿宋_GB2312',
    align:top||sign?'center':head||role==='hello'||role==='label'||s.includes('____')?'left':'both',
    left:sign?geo.width-signatureWidth:0,indent:['body','close','strong'].includes(role)?2:0,
    before:role==='issuer'?280:head||strong?110:list?38:0,after:top?260:strong?85:0,handLines:s.includes('____'),
    keep:top||head||role==='photo'||role==='hello'||role==='issuer'||role==='close',together:top||sign||head||list,flow:!top&&!sign});
   if(role==='photo')for(let i=0;i<q.photos.length;i+=2){
    const band=q.photos.slice(i,i+2),width=(geo.width-400)/band.length;
    const pics=band.map(photo=>{
     const scale=Math.min(width/photo.w,3000/photo.h);
     return {photo,w:Math.max(1,Math.floor(photo.w*scale)),h:Math.max(1,Math.floor(photo.h*scale))};
    });
    items.push({type:'photoLine',field:'wfphotos',pics,line:Math.max(...pics.map(p=>p.h))+180,keep:i+2>=q.photos.length});
   }
  }
  return items;
 }
 // Bookmark names identify paragraphs only. All values are read back from the
 // actual visible text. Any mismatch falls back to editing the original Word.
 function read(kind,rows,photos){
  const check=ok=>{if(!ok)throw Error('通知内容或段落已变化，请使用“另存 Word”保留原稿。')};
  const raw=new Map(rows);
  check(raw.size===rows.length&&rows.length<=225);
  const q=blank(kind,true),seen=new Map();
  const ids=rows.map(([id])=>id).filter(itemKey);
  if(kind===decor)for(const k of standardItems(kind))if(!ids.includes(k))ids.push(k);
  if(ids.join(',')!==standardItems(kind).join(','))prepareList(kind,q,{itemOrder:ids.join(',')});
  if(defs.get(kind).standardNotice&&raw.has('phone'))q.phone='?';
  function decode(k,v){
   if(dayFields.has(k)){
    if(v==='____年__月__日')return '';
    const m=/^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(v);check(m);
    return m.slice(1).map(x=>x.padStart(2,'0')).join('-');
   }
   return v===(times.has(k)?'__:__':'________')?'':v;
  }
  q.issued=decode('issued',raw.get('issued')||'');
  const lookup=id=>lines(kind,q).find(line=>line.id===id)?.text;
  if(kind===decor){
   q.room=raw.has('room')?'?':'';q.photos=photos;
   for(let i=1;i<=5;i++)q['show'+i]=raw.has('item'+i)?'yes':'no';
  }else if(kind===lift){
   if(lookup('reserve')!==raw.get('reserve')){
    q.reserve='one';
    if(lookup('reserve')!==raw.get('reserve'))q.reserve='custom';
   }
  }else if(kind===pest){
   const message=raw.get('site')||'';
   q.phase=message.includes('，计划于')?'planned':'done';
   if(message.includes('今日')&&message.indexOf('今日')<message.indexOf('对'))q.workDate=q.issued;
   q.bait=/^\d+\. 园区隐蔽点位已投放灭鼠防虫药剂。/.test(raw.get('item2')||'')?'yes':'pending';
  }else if(kind===pause){
   q.phone=raw.get('phone')?.includes('或拨打服务中心热线：')?'?':'';
   q.staffed=raw.get('phone')?.startsWith('假期物业各部门在岗值守')?'yes':'pending';
   const name=raw.get('holiday')||'';
   q.holiday=decode('holiday',name.slice(0,-'假期禁止施工温馨通知'.length));
   if(lookup('blessing')!==raw.get('blessing'))q.blessing='?';
  }
  const rules=lines(kind,q);check(rules.length===rows.length);
  rules.forEach(({id,pattern},i)=>{
   const [key,s]=rows[i],parts=pattern.split(/\{([A-Za-z0-9]+)\}/);
   check(id===key&&s.startsWith(parts[0])&&s.length<2048);
   let at=parts[0].length;
   for(let j=1;j<parts.length;j+=2){
    const k=parts[j],end=parts[j+1],last=j+2===parts.length;
    const stop=last?s.length-end.length:s.indexOf(end,at);
    check(stop>=at&&s.startsWith(end,stop));
    const v=decode(k,s.slice(at,stop));
    check(!seen.has(k)||seen.get(k)===v);
    seen.set(k,v);q[k]=v;at=stop+end.length;
   }
  });
  check(lines(kind,q).every((line,i)=>line.text===rows[i][1]));
  return q;
 }
 return {read,codes,itemKey,order,visibleItems,prepareList,centers,greeting,applyCenter,kinds,group,lift,pest,pause,water,decor,defs,blank,issues,choices,dayFields,times,lines,message,write};
})();
if(typeof module!=='undefined')module.exports=residentNotices;
