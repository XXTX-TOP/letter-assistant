// Reusable forms follow the supplied printed headings. Empty values are deliberately
// distinct from zero, agreement, signatures, inspection, conclusions and approval.
const workForms=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const {clean,dateOK}=node?require('./letter.js'):letterTools;
 const currency=node?require('./contract.js'):projectContract;
 const resident=node?require('./resident.js'):residentNotices;
 const interview=node?require('./interview.js'):interviewRecord;
 const assessment=node?require('./assessment.js'):staffAssessment;
 const incident='突发事件处理记录表',ticket='工作报事单';
 const sections={summary:'事件综述',actions:'采取措施',result:'处理结果',conclusion:'结论'};
 const notice='备注：本表所称突发事件指辖区内的治安刑事案件、交通事故、意外事件、紧急事件、大面积非计划停水停电事件、车辆非正常受损、煤气泄漏等事件。';
 const ticketHeadings=['一、现场情况及报事原因','二、拟实施内容','三、现场核实及报价','四、完工检查'];
 const ticketQuote='请协调专业施工单位到场核实实施范围、工程量和施工条件，提交实施方案及分项报价。涉及停水、停电、设备停用或影响通行的，请一并明确影响范围及预计时长。经审批后组织实施。';
 const records=new Map();
 function define(id,kind,labels,config={}){
  const code=id?'RC-'+(id===12?'ZW':'GW')+'-'+id:'';
  records.set(kind,{id,code,kind,labels,guide:[code,...Object.values(labels)].join(' '),...config});
 }
 const elevator=['每周电梯安全排查报告','每月安全调度会议纪要','电梯月度维保安排表'];
 const riskOptions=['安全风险可控，无较大安全风险隐患','存在安全风险隐患，需尽快采取防范措施'];
 const monthlyTopics={problems:'本月巡查主要问题',measures:'本月整改方案落实情况',pending:'本月还未解决的问题',
   changes:'月调度相关内容（如制度修订、人员岗位职责变化等）',other:'其他安全事项',decisions:'会议研究采取的措施'};
 // IDs only select the internal renderer. Neither source form carries an RC code.
 define(21,elevator[0],{day:'排查日期',project:'公司',week:'第几周',previous:'上周安全风险隐患问题整改核实情况',risks:'本周主要安全风险隐患和整改情况',
   evaluation:'本周安全管理情况评价',next:'下周工作重点',officer:'安全员意见',officerDate:'安全员签署日期',director:'安全总监意见',directorDate:'安全总监签署日期'},
   {elevator:true,code:'',multi:['previous','risks','next','officer','director'],guide:'电梯周排查 报告 安全风险隐患 现场核实 安全员 安全总监'});
 define(22,elevator[1],{year:'年份',month:'月份',meetingTime:'会议时间',venue:'会议地点',host:'会议主持人',recorder:'会议记录人',attendees:'参会人员',
   ...monthlyTopics,remark:'备注',attachment:'附件材料'},
   {elevator:true,code:'',multi:['attendees',...Object.keys(monthlyTopics),'remark','attachment'],guide:'每月电梯安全调度会议纪要 巡查 整改落实 六项议题 附件材料'});
 define(23,elevator[2],{headline:'标题',salutation:'称呼',company:'维保单位',year:'年份',month:'月份',scope:'维保范围',remark:'维保内容',access:'轮流维保与通行安排',issuer:'署名单位',day:'落款日期'},
   {code:'',elevator:true,schedule:true,capacity:20,columns:{area:'维保电梯区域',days:'维保日',workers:'保养人'},
    multi:['remark','access'],guide:'电梯维保进行中 维保计划 维保公示 电梯保养 维保安排表 底图 区域'});
 define(24,interview.kind,interview.labels,interview.definition);
 assessment.definitions.forEach((def,i)=>define(25+i,def.kind,def.labels,def));
 define(12,incident,{day:'发生日期',time:'发生时间',place:'发生地点',
  ...Object.fromEntries(Object.entries(sections).flatMap(([k,v],i)=>[[k,v],[k+'Sign',i?'签名/日期':'综述人/日期']])),
  recorder:'记录人',leader:'负责人',remark:'备注'},
  {photo:'summary',note:notice,multi:Object.keys(sections),guide:'RC-ZW-12 突发事件 应急 电梯困人 报警 事件综述 采取措施 处理结果 结论 现场照片'});
 define(45,'工程进度记录表',{project:'项目名称',job:'工程项目名'},
  {capacity:13,columns:{day:'日期',content:'施工内容',company:'施工单位',worker:'施工人员签字',engineer:'工程人员签字',leader:'项目负责人签字',remark:'备注'},landscape:true});
 const identity={project:'项目名称',category:'工程类别'};
 define(46,'对外委托项目（工程）验收表',{...identity,amount:'工程金额',company:'施工单位',contact:'项目联系人',vendor:'施工单位联系人',phone:'联系人电话',vendorPhone:'施工单位电话',
  content:'验收内容',reviewers:'验收人签字',opinion:'项目/业委会验收意见',quality:'运营品质部验收意见',leader:'项目负责人签字',leaderDate:'项目签署日期',contractor:'施工单位负责人签字（盖章）',contractorDate:'施工单位签署日期'},
  {multi:['content','reviewers','opinion','quality'],guide:'RC-GW-46 2024修改版 对外委托项目工程验收表 施工单位 项目联系人 业委会 运营品质部'});
 define(48,'工程整改通知单',{project:'项目名称',job:'工程名称',inspector:'检查人',when:'时间',content:'工程整改内容',deadline:'工程整改期限',leader:'项目负责人签字确认',recheck:'工程复验情况',opinion:'公司领导审批意见'},
  {multi:['content','recheck','opinion']});
 define(50,'质保金退款申请表',{project:'项目（小区）名称',applicationDate:'申请日期',job:'工程项目',company:'施工单位',term:'质保年限',acceptanceDate:'验收日期',
  due:'应退质保金金额',paid:'实退质保金金额',reason:'退款事由',withheld:'扣款事由',manager:'项目工程主管签字',accountant:'项目会计签字',leader:'项目负责人签字',contractor:'施工单位签字'},
  {multi:['reason','withheld'],note:'注：须将施工合同和对外委托项目验收表作为附件'});
 for(const id of [57,58]){
  const sample=id===57;
  const columns={name:sample?'样本名称':'材料名称',model:'品牌型号',quantity:'数量',match:'是否与报价单相符'};
  define(id,sample?'施工材料样本确认表':'施工材料进场确认表',{...identity,contractor:sample?'送样单位确认':'施工方确认',center:'项目服务中心'+(sample?'确认':''),
   engineer:'分公司工程负责人'+(sample?'确认':''),quality:'运营品质部'+(sample?'确认':'')},{columns,capacity:sample?8:10});
 }
 define(59,'维改工程需求申请表',{project:'项目',category:'工程类别',contact:'现场联系人',phone:'电话',amount:'评估维改金额',urgency:'紧急程度',address:'工程维改地址',
  description:'维改情况描述（附现场图片）',materials:'指定材料需求或（特殊工艺）',quantity:'工程量描述',applicant:'申请人',approver:'审批人'},
  {photo:'description',multi:['description','materials','quantity'],guide:'RC-GW-59 工程维改需求申请表 评估维改金额 现场图片 特殊工艺 工程量描述'});
 define(0,ticket,{subject:'报事事项',place:'报事地点',urgency:'缓急程度',funds:'资金来源',contact:'现场联系人',phone:'联系方式',
  area:'区域',current:'现有设施或现状',issue:'存在问题',impact:'影响',purpose:'申请目的',target:'实施对象',action:'作业方式',
  scope:'拟实施范围',content:'主要工作内容',requirements:'材料、设备及施工要求',inspect:'重点检查',verify:'需确认符合使用要求的对象'},
  {multi:['scope','content','requirements','inspect'],guide:'工作报事单 资金来源 缓急程度 情况描述 报事原因 现场核实及报价 完工检查'});
 for(const [kind,def] of resident.defs)define(0,kind,def.labels,def);
 const engineering=[...records.values()].filter(x=>x.id>=45);
 const dates=new Set([...resident.dayFields,'effectiveOn','feedbackBy','day','applicationDate','acceptanceDate','leaderDate','contractorDate','officerDate','directorDate']);
 const empty=labels=>Object.fromEntries(Object.keys(labels).map(k=>[k,'']));
 function blank(kind,paper=false){
  const def=records.get(kind);
  if(def.resident)return resident.blank(kind,paper);
  const row={...empty(def.labels)};
  if(def.columns)row.entries=[];
  if(def.photo)row.photos=[];
  return row;
 }
 const entry=def=>empty(def.columns);
 const check=(ok,s)=>{if(!ok)throw Error(s)};
 const own=(o,k)=>Object.hasOwnProperty.call(o,k);
 const limit=(def,key,row=false)=>def.assessment?assessment.limits[key]:def.interview?interview.limits(key,row):def.resident?key==='itemOrder'?2200:key==='headline'?180:resident.dayFields.has(key)?10:resident.times.has(key)?5:/^(?:item\d+|intro|thanks|cleanup|access|cooperate|blessing)$/.test(key)?480:96:row?key==='content'?400:100:def.multi?.includes(key)?12000:dates.has(key)?10:key==='time'?5:['paid','due'].includes(key)?15:140;
 const photoCount=12,photoBytes=70*1024*1024;
 const checkedPictures=new WeakSet();
 function picture(pic){
  if(checkedPictures.has(pic))return pic;
  check(pic&&typeof pic==='object'&&Object.keys(pic).every(k=>['url','w','h'].includes(k))&&
   Number.isInteger(pic.w)&&Number.isInteger(pic.h)&&pic.w>0&&pic.h>0&&Math.max(pic.w,pic.h)<=30000&&pic.w*pic.h<=45000000&&
   typeof pic.url==='string'&&pic.url.length<28*1024*1024&&/^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[a-zA-Z0-9+/]+={0,2}$/.test(pic.url),
   '请使用有效的 JPG 或 PNG 现场图片，单张不超过 20 MB、4500 万像素。');
  const safe=Object.freeze({...pic});
  checkedPictures.add(safe);return safe;
 }
 function refund(s){
  if(!s)return {digits:'',upper:''};
  if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(s))return null;
  const [yuan,fen='']=s.split('.'),n=BigInt(yuan)*100n+BigInt(fen.padEnd(2,'0'));
  return {digits:currency.cash(n),upper:currency.uppercase(n),n};
 }
 // One row can carry several days. Recombine equal service areas so that
 // the chronological visit count remains stable across page boundaries.
 function visits(q){
  const groups=new Map(),problems=[],notes=[];
  const year=Number(q.year),month=Number(q.month);
  const max=year>=1000&&month>=1&&month<=12?new Date(Date.UTC(year,month,0)).getUTCDate():31;
  let count=0;
  q.entries.forEach((r,i)=>{
   const area=r.area.trim(),workers=r.workers.trim(),raw=r.days.trim();
   if(!area&&!workers&&!raw)return;
   const days=raw?raw.split(/[、，,；;\/\s]+/):[''];
   if(days.length>31){problems.push('第 '+(i+1)+' 行超出一个月的天数。');return}
   const key=area||'#'+i;
   if(!groups.has(key))groups.set(key,[]);
   const group=groups.get(key);
   if(!area||!workers||!raw)notes.push('第 '+(i+1)+' 行的日期、区域或保养人未填全。');
   for(const value of days){
    const day=value.replace(/日$/,'');
    if(value&&(!/^\d{1,2}$/.test(day)||+day<1||+day>max)){
     problems.push('第 '+(i+1)+' 行日期无效，请填当月 1 至 '+max+' 日。');continue;
    }
    if(day&&group.some(item=>+item.day===+day)){
     problems.push('第 '+(i+1)+' 行与同区域 '+Number(day)+' 日的安排重复，请核对。');continue;
    }
    if(++count<=400)group.push({day,area,workers,i});
   }
  });
  if(count>400)problems.push('展开后超过 400 次，请按区域分开制表。');
  if(count&&(!q.year||!q.month))notes.push('请补齐维保年月，核对具体日期。');
  if(!q.access.trim())notes.push('尚未填写通行安排，勿在未确认时承诺留梯。');
  const rows=[];
  for(const group of groups.values()){
   group.sort((a,b)=>(Number(a.day)||32)-(Number(b.day)||32));
   group.forEach((item,i)=>rows.push({...item,n:item.day?i+1:0}));
  }
  return {rows,notes,problems};
 }
 function issues(def,q){
  if(def.assessment)return assessment.issues(def,q);
  if(def.interview)return interview.issues(q);
  if(def.resident)return resident.issues(def.kind,q);
  const problems=[],notes=[];
  if(def.id===50){
   const due=refund(q.due),paid=refund(q.paid);
   if(!due||!paid)problems.push('金额请填写非负数，最多两位小数。');
   if(due?.digits&&paid?.digits){
    if(paid.n>due.n)problems.push('实退金额大于应退金额，请核对。');
    if(paid.n<due.n&&!q.withheld.trim())notes.push('两项金额存在差额，请核对扣款事由。');
   }
   if(q.applicationDate&&q.acceptanceDate&&q.applicationDate<q.acceptanceDate)notes.push('申请日期早于验收日期，请核对。');
  }
  if(def.id===21){
   if(q.week&&!/^(?:0?[1-9]|[1-4]\d|5[0-3])$/.test(q.week))problems.push('请核对周次，填写 1 至 53。');
   if(!['','1','2'].includes(q.evaluation))problems.push('请选择一项安全管理评价或留空。');
   if(!q.evaluation)notes.push('尚未勾选本周评价，打印后可手填。');
  }else if(def.id===22||def.schedule){
   if(q.month&&!/^(?:0?[1-9]|1[012])$/.test(q.month)||q.year&&!/^[1-9]\d{3}$/.test(q.year))problems.push('年份用四位数字，月份填写 1 至 12。');
  }
  if(def.schedule){
   const result=visits(q);
   problems.push(...result.problems);notes.push(...result.notes);
  }
  if(def.id===12&&(!q.day!==!q.time))notes.push('请核对事件发生日期和时分。');
  if(def.id===59&&!q.photos.length&&q.description.trim())notes.push('请核对现场图片是否另附。');
  return {problems,notes};
 }
 function normalize(d,strict=false){
  const def=records.get(d.kind),input=d.sheet,base=blank(d.kind);
  check(d.layout===(def.id?'table':'report')&&d.standard==='company'&&!d.date&&!d.showDate&&!d.rows.length&&
   !['body','to','issuer','dept','number','contact','attachments','afterTable','closing','scope','period','masthead'].some(k=>d[k].trim()),'该表使用专用字段，不接收通用正文或落款。');
  function read(raw,target,row=false){
   check(raw&&typeof raw==='object'&&!Array.isArray(raw),'表单数据格式不正确。');
   for(const [k,s] of Object.entries(raw)){
    check(own(target,k),'本表没有字段 '+k);
    if(!row&&(k==='entries'||k==='photos'))continue;
    check(typeof s==='string'&&s.length<=limit(def,k,row),'表单文字格式错误或过长 '+k);
    let value=clean(s).replace(/\t/g,' ');
    if(def.resident)value=value.replace(/\n+/g,' ');
    check((row?def.entryMulti:def.multi)?.includes(k)||!value.includes('\n'),'请在单行栏中填写一行文字。');
    if(!row&&dates.has(k))check(!value||dateOK(value),'请核对表内日期。');
    if(def.resident&&resident.choices[k])check(own(resident.choices[k],value),'通知选项无效。');
    if(k==='time'||def.resident&&resident.times.has(k))check(!value||/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value),'请使用 24 小时制时分。');
    target[k]=value;
   }
   return target;
  }
  if(def.resident)resident.prepareList(d.kind,base,input);
  read(input,base);
  if(def.columns&&input.entries!==undefined){
   check(Array.isArray(input.entries)&&input.entries.length<=200,'明细最多 200 行。');
   base.entries=input.entries.map(row=>read(row,entry(def),true));
   if(def.interview)check(base.entries.reduce((n,r)=>n+Object.values(r).reduce((t,s)=>t+s.length,0),0)<=50000,'单份约谈明细超过 5 万字，请拆分记录。');
  }
  if(def.photo&&input.photos!==undefined){
   check(Array.isArray(input.photos)&&input.photos.length<=photoCount,'一份表单最多附 '+photoCount+' 张现场图片。');
   check(input.photos.reduce((n,p)=>n+(p?.url?.length||0),0)*.75<=photoBytes,'附件合计不能超过 70 MB。');
   base.photos=input.photos.map(picture);
  }
  if(strict){const {problems}=issues(def,base);check(!problems.length,problems[0])}
  return base;
 }
 function style(kind){
  const {id,landscape}=records.get(kind);
  const w=landscape?16838:11906,h=landscape?11906:16838;
  if(records.get(kind).assessment)return {geo:{w,h,l:1040,r:1039,t:1290,b:825,header:284,footer:665,width:9827,safeBottom:825,printTop:1290},size:12,line:314,family:'宋体',indent:0};
  if(id===24)return {geo:{w,h,l:1418,r:1090,t:1900,b:1134,header:851,footer:0,width:9398,safeBottom:1134,printTop:1900},size:15,line:400,family:'宋体',indent:0};
  if(id===23)return {geo:{w,h,l:727,r:560,t:3295,b:1110,header:0,footer:600,width:w-1287,safeBottom:1110,printTop:3295},size:11.5,line:440,family:'宋体',indent:0};
  if(id===21||id===22){
   const width=id===21?8691:8595,l=(w-width)/2|0;
   return {geo:{w,h,l,r:w-l-width,t:1440,b:1440,header:851,footer:992,width,safeBottom:1440,printTop:1440},size:12,line:385,family:'宋体',indent:0};
  }
  const l=id===48?1058:landscape?1300:1418;
  const width=({12:9254,45:14586,46:9378,48:10080,50:9571,57:9378,58:9378,59:9378})[id]||9354;
  const top=id?2000:1418;
  return {geo:{w,h,l,r:w-l-width,t:top,b:1134,header:851,footer:id?0:668,width,safeBottom:1134,printTop:top,landscape:!!landscape},
   size:id===45?11:id?12:14,line:id?308:500,family:id?'宋体':'仿宋_GB2312',indent:id?0:2};
 }
 // Keep a saved engineering or incident form's exact identifier when opened
 // in another edition. Other templates may have different printed statements.
 function definition(d){
  const def=records.get(d.kind);
  if(!def?.code||def.code===d.recordCode||!(def.id===12||engineering.includes(def)))return def;
  const legacy=['RC',def.id===12?'ZW':'GW',def.id].join('-');
  const code=def.code===legacy?'FORM-'+def.id:legacy;
  return code===d.recordCode?{...def,code}:def;
 }
 function fileName(d){
  const def=definition(d),q=d.sheet;
  if(def.assessment)return [q.day,def.code,d.kind].filter(Boolean).join('-');
  if(def.interview)return [q.day,q.project,q.subject||q.target,d.kind].map(s=>s.trim()).filter(Boolean).join('-');
  if(def.schedule)return [[q.year,q.month].filter(Boolean).join('-'),q.issuer,d.kind].filter(Boolean).join('-');
  if(def.elevator)return [q.day||[q.year,q.month].filter(Boolean).join('-'),d.kind].filter(Boolean).join('-');
  if(def.resident)return [q.workDate||q.firstDay||q.issued,q.room||q.place||q.holiday,d.kind].filter(Boolean).join('-');
  return [def.code,def.id===12?q.day.replace(/-/g,''):def.id?q.project.trim():q.subject.trim(),d.kind].filter(Boolean).join('-');
 }
 const show=(s,n=8)=>s.trim()||'_'.repeat(n);
 function ticketText(q){
  const v=k=>show(q[k]);
  const labeled=Object.entries(records.get(ticket).labels).slice(0,6).map(([key,name])=>[key,name+'：'+v(key)]);
  return [['title',ticket],...labeled,['description','情况描述：'],['h0',ticketHeadings[0]],
   ['area',v('area')+'区域现有'+v('current')+'，目前存在'+v('issue')+'问题，影响'+v('impact')+'。为'+v('purpose')+'，现申请对'+v('target')+'进行'+(q.action.trim()||'维修、改造或增设')+'。'],
   ['h1',ticketHeadings[1]],['scope','拟实施范围：'+v('scope')+'。'],['content','主要工作内容：'+v('content')+'。'],['requirements','材料、设备及施工要求：'+v('requirements')+'。'],
   ['h2',ticketHeadings[2]],['quote',ticketQuote],['h3',ticketHeadings[3]],['inspect','完工后按确认的方案核对实际完成范围及工程量，重点检查'+v('inspect')+'，确认'+v('verify')+'符合使用要求。']];
 }
 return {records,definition,visits,resident,interview,assessment,elevator,riskOptions,monthlyTopics,engineering,incident,ticket,sections,ticketHeadings,ticketText,ticketQuote,notice,blank,entry,limit,dates,normalize,style,issues,refund,photoCount,photoBytes,picture,fileName};
})();
if(typeof module!=='undefined')module.exports=workForms;
