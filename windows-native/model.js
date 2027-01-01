// UI-neutral adapter. All rates, grouping, checks, typography, serial numbers,
// seal positions, headers and OOXML originate in the shared application files.
const windowsModel=(()=>{
 const letter='工作联系函',peerEdits=peerPresentation.editStream();
 const names={service:'项目合同 · 年度清掏',sump:'项目合同 · 集水井清掏',pump:'项目合同 · 水泵采购安装'};
 const activeName=doc=>doc.contract?names[doc.contract.type]:doc.kind||letter;
 const order=[letter,dailyReport.kind,workForms.elevator[2],...workForms.elevator.slice(0,2),
  '对外通知','公告','温馨提示','会议通知','会议纪要',workForms.interview.kind,...workForms.assessment.kinds,projectDocs.team.plan,projectDocs.team.report,
  rectification.kind,...documentCatalog.pins,...documentCatalog.items.keys()];
 const available=Array.from(new Set(order.filter(k=>k===letter||documentCatalog.items.has(k))
  .flatMap(k=>k===projectContract.kind?Object.values(names):[k])));
 const emit=__emit;
 const data=(resource,png=false)=>({resource,type:png?'image/png':'image/jpeg'});
 const art={...%%ART%%,logo:data(103),backdrop:data(104,true),request:data(105),record:data(106,true),key:data(107,true),
  service:data(108),job:data(109),watermark:data(110)};
 const writer=makeDocx(letterTools,{art,projectWriter:writeProject,
  extra:%%EXTRA%%,footerXml:%%FOOTER%%,packedFont:(i,guid)=>({face:i,guid}),hasOriginalFang:()=>false,
  packageWriter:files=>{
   __beginZip(files.some(([,v])=>v.face===0)?1:0);
   for(const [name,value] of files){
    if(Number.isInteger(value.face)){__fontpart(name,value.face,value.guid);continue}
    if(Number.isInteger(value.resource)){__imagepart(name,value.resource);continue}
    if(typeof value==='string')__part(name,value);
    else __part(name,value.buffer,value.byteOffset,value.byteLength);
   }
   return 'OK';
  }});
 let d,prepared=null,userKeys=new Set();
 // The native decoder checks and hashes original bytes. Only immutable
 // pictures may reuse a result, never a file name, row number or caption.
 const inspected=new WeakMap();
 function inspectPhoto(pic){
  if(inspected.has(pic))return inspected.get(pic);
  const ref=JSON.parse(__dispatchPhotoInfo(pic.url));
  if(ref.w!==pic.w||ref.h!==pic.h)throw Error('附图尺寸与原图不符，已保留原稿。');
  if(Object.isFrozen(pic))inspected.set(pic,ref);
  return ref;
 }
 // Validate a temporary one-image view against the existing native budgets.
 // Never flatten the actual letter: two pictures may share one caption.
 function checkLetterPhotos(doc){
  peerPresentation.checkMedia(doc);
  const slots=[];
  for(const b of doc.blocks){
   if(b.kind!=='photo'||!b.pics.length)
    throw Error('联系函附图缺失或含问题建议表，请用完整编辑器打开。原稿未替换。');
   for(const pic of b.pics)slots.push({kind:'photo',id:String(slots.length),caption:b.caption,pics:[pic]});
  }
  const api=projectDocs.dispatch;
  if(slots.length>api.photoLimit)throw Error('联系函最多读取 '+api.photoLimit+' 张附图，请用完整编辑器打开原稿。');
  for(const b of api.photos(slots))inspectPhoto(b.pics[0]);
 }
 let media=desktopPeerPhotos(inspectPhoto);
 const blank=kind=>{
  if(!available.includes(kind))throw Error('此版本暂未开放该文种。');
  const type=Object.keys(names).find(k=>names[k]===kind);
  if(type)return {...projectDocs.blank(projectContract.kind),contract:projectContract.blank(type)};
  const item=kind===letter?{...defaults(),version:1,sync:true,level:'普通',embed:true,blocks:[]}:projectDocs.blank(kind);
  if(item.sheet?.entries)item.sheet.entries.push(workForms.entry(workForms.records.get(kind)));
  if(kind===workForms.elevator[2])item.sheet.headline='电梯维保进行中';
  return item;
 };
 function at(path){
  const keys=path.split('.'),key=keys.pop();
  let obj=d;
  for(const name of keys){
   if(!Object.prototype.hasOwnProperty.call(obj,name))throw Error('未识别的字段');
   obj=obj[name];
  }
  if(!Object.prototype.hasOwnProperty.call(obj,key))throw Error('未识别的字段');
  return [obj,key];
 }
 const sides=['left','right'];
 function markFor(value){
  if(value==='north'||value==='key'||value==='none')return value;
  return 'custom';
 }
 function checkNotice(doc){
  if(!projectDocs.noticeBrand(doc.kind))return;
  projectDocs.validateLogos(doc.noticeLogos);
  for(const value of Object.values(doc.noticeLogos))if(markFor(value)==='custom')__checkNoticeLogo(value.url);
 }
 function fields(){
  userKeys=new Set();
  function field(k,label,rows=1,max=250){
   const [obj,key]=at(k);
   if(typeof obj[key]!=='string')return;
   userKeys.add(k);
   emit('field',k,label,obj[key],rows,max);
  }
  const section=name=>emit('section',name);
  const date=(k,label)=>field(k,label+'  YYYY-MM-DD',1,10);
  function select(path,label,map){
   const [obj,key]=at(path);
   userKeys.add(path);
   const choices=Object.entries(map);
   emit('field',path,label,obj[key],1,100,choices.map(x=>x[0]).join('\n'),choices.map(x=>x[1]).join('\n'));
  }
  emit('kind',activeName(d),d.embed?'1':'0');
  if(projectDocs.noticeBrand(d.kind)){
   const names={north:'北方物业',key:'金钥匙',none:'无',custom:'自定义'};
   const summary=sides.map((side,i)=>(i?'右':'左')+names[markFor(d.noticeLogos[side])]).join('  ');
   emit('repeat','页眉标识设置  ·  '+(d.branding?summary:'已关闭'),'noticeLogos');
  }
  if(d.contract){
   const q=d.contract,api=projectContract,limits=api.fields(q.type),def=api.types[q.type];
   section(def.title);
   const titles={project:'项目名称',address:'履约地点',number:'合同编号',tax:'税率（%）',invoice:'发票类型',payment:'付款要求',
    dispute:'争议解决',effective:'生效条件',copiesA:'甲方持有份数',copiesB:'乙方持有份数',extra:'补充条款',attachments:'附件清单',
    start:'服务开始日期',end:'服务结束日期',sumpScope:'是否包含集水井',sumpPrice:'集水井计价',sumpDetail:'集水井服务范围与频次',
    sumpFee:'集水井含税年费（元）',instalments:'付款期数',cycle:'结算周期',billContact:'开票联系人',billAddress:'开票地址',
    conditions:'结算条件',workTime:'作业时间',annex:'清掏频次及补充要求',job:'项目内容',term:'履约期限',qty:'数量',unit:'单价（元）',
    basis:'单价口径',equipment:'设备型号及参数',gross:'含税总价（元）',firstName:'首款名称',firstRate:'首款比例（%）',
    paidTo:'验收累计支付比例（%）',firstWhen:'首款条件',release:'余款条件',warranty:'质保期',exceptions:'质保例外',acceptRule:'验收要求'};
   function part(key){
    const path='contract.'+key;
    if(key==='sumpScope')select(path,titles[key],{'':'待确认',no:'不含',yes:'包含'});
    else if(key==='sumpPrice')select(path,titles[key],{'':'待确认',included:'已含在报价中',extra:'单独计费'});
    else if(key==='basis')select(path,titles[key],{'':'待确认',net:'不含税',gross:'含税'});
    else if(api.dates.includes(key))date(path,titles[key]);
    else field(path,titles[key],api.long.has(key)?3:1,limits[key]);
   }
   ['number','project','address'].forEach(part);
   for(const side of ['a','b']){
    section(side==='a'?'甲方资料':'乙方资料');
    const labels={name:'单位全称',code:'统一社会信用代码',address:'地址',rep:'法定代表人 / 授权代表',phone:'联系电话',
     contact:'经办人',bank:'开户行',account:'银行账号',signDate:'签订日期  YYYY-MM-DD'};
    for(const [k,label] of Object.entries(labels)){
     if(side==='a'&&q.type!=='service'&&['bank','account'].includes(k))continue;
     field('contract.'+side+'.'+k,label,1,api.party[k]);
    }
   }
   section('价款和履约');
   for(const k of Object.keys(limits))if(!['number','project','address','extra','attachments'].includes(k))part(k);
   q.quotes?.forEach((v,i)=>{
    section('报价明细 '+(i+1));const base='contract.quotes.'+i+'.';
    field(base+'label','项目名称',1,48);
    select(base+'mode','计价方式',{unit:'按数量计价',flat:'综合包干'});
    for(const [k,label] of Object.entries({count:'数量',times:'年频次',price:'价格（元）'}))field(base+k,label,1,api.quoteKeys[k]);
   });
   q.points?.forEach((v,i)=>{
    section('清掏点位 '+(i+1));const base='contract.points.'+i+'.';
    for(const [k,label] of Object.entries({count:'数量',capacity:'容积或编号',where:'位置'}))field(base+k,label,1,api.pointKeys[k]);
   });
   section('合同条款');
   for(const [k,term] of Object.entries(def.terms))field('contract.terms.'+k,term.label,3,4000);
   part('extra');part('attachments');
   if(q.quotes){emit('repeat','添加报价行','quote');emit('repeat','添加点位','point')}
   return;
  }
  if(d.job){
   field('job.project','项目名称',1,70);field('title','标题',1,180);date('date','统计截止日');
   d.job.areas.forEach((a,i)=>{
    section('板块 '+(i+1));
    for(const [k,label] of Object.entries({name:'板块名称',range:'覆盖区域',total:'累计问题（项）',closed:'已销项（项）',progress:'分项进度'}))
     field('job.areas.'+i+'.'+k,label,k==='progress'?4:1,k==='progress'?15000:100);
   });
   emit('repeat','添加板块','area');field('body','重点协调与督办事项',5,30000);
   return;
  }
  if(d.request){
   field('request.project','项目简称',1,48);
   select('request.category','请示类别',Object.fromEntries(Object.keys(projectRequest.presets).map(v=>[v,v])));
   field('title','请示标题 · 留空可按类别拟定',2,180);
   field('to','主送单位',1,150);
   field('body','项目背景及理由',5,18000);
   field('request.terms','采购方式、费用及履约条件',5,30000);field('request.decision','请示事项',3,8000);
   field('closing','结语',2,300);field('attachments','附件清单',3,3000);
   section('文号、纸型与落款');
   field('request.serial','流水号',1,3);field('request.year','编号年份 · 留空跟随日期',1,4);field('number','自定文号',1,68);
   select('request.paper','纸型',{original:'原稿尺寸',a4:'A4'});
   field('issuer','公司',1,95);field('dept','分公司',1,80);field('request.center','客户服务中心 · 可按项目生成',1,80);date('date','落款日期');
   return;
  }
  if(!d.kind){
   field('subject','函件主题',1,180);field('to','收文单位',1,90);
   field('body','正文',10,50000);
   d.blocks.forEach((b,i)=>field('blocks.'+i+'.caption','附图 '+(i+1)+' 图注（'+b.pics.length+' 张）',1,projectDocs.dispatch.captionLimit));
   field('closing','结语',2,300);
   section('编号与日期');
   date('date','发文日期');field('seq','流水号',1,3);field('numberYear','编号年份 · 留空跟随发文日期',1,4);
   field('numberMonth','编号月份 · 留空跟随发文日期',1,2);
   select('level','紧急程度',{普通:'普通',紧急:'紧急',加急:'加急'});field('attachment','附件名称 · 每行一项',3,4000);
   section('发文单位与经办人');
   for(const [k,n] of Object.entries({org:'公司名称',branch:'分公司',stem:'编号前缀',agent:'经办人',receiver:'收文经办人'}))field(k,n);
   if(!d.sync)date('signDate','落款日期');
   return;
  }
  if(d.handover){
   const q=d.handover,api=dailyReport.handover;
   const start=i=>section(api.headings[i]);
   const line=(k,n)=>field('handover.'+k,n,3,5000);
   const counts=labels=>Object.entries(labels).forEach(([k,label])=>field('handover.'+k,label,1,8));
   function details(group){
    const label=api.profiles[group]?.[0]||'公区专业';
    q[group].forEach((row,i)=>{
     const k='handover.'+group+'.'+i+'.';
     field(k+'name',label+' '+(i+1),1,80);
     if(group==='systems'){
      select(k+'basis','统计口径',{'':'仅说明',重点:'重点问题',登记:'登记问题'});
      field(k+'count','选取或登记数量',1,8);
      field(k+'detail','现场问题',3,5000);
      select(k+'lead','进展段标题',Object.fromEntries(['',...api.leads.filter(Boolean)].map(v=>[v,v||'不加标题'])));
      field(k+'next','进展与安排',3,5000);
     }else field(k+'count','未销项条数',1,8);
     emit('repeat','移除'+label+' '+(i+1),'remove:handover:'+group+':'+i);
    });
    if(q[group].length<api.cap)emit('repeat','添加'+label,'handover:'+group);
   }
   field('handover.project','项目名称（含期数）',1,48);
   field('handover.year','年份（归档用）',1,4);field('handover.month','汇报月',1,2);field('handover.day','汇报日',1,2);
   emit('repeat','沿用至次日','handover:nextDay');
   if(api.group.is(q)){
    const {chapters,labels,rowLabels,topics}=api.group;
    field('handover.department',rowLabels.department,1,80);
    section(chapters[0]);
    counts({homes:'涉及户数',full:'已整户销项',total:'累计问题',closed:'累计正式销项',
     urgentHomes:'加急涉及户数',urgentFull:'加急已整户销项',urgentTotal:'加急问题',urgentClosed:'累计加急销项',
     added:'新增问题',returnedFirms:'返单单位',returned:'收到返单',passed:'通过并销项',failed:'退回整改',
     urgentToday:'今日加急销项',affected:'仍影响收房等户数'});
    line('focus',rowLabels.focus);
    section(chapters[1]);
    for(const key of api.groups){
     details(key);field('handover.'+key+'Note',rowLabels[key+'Note'],1,80);
    }
    line('follow',rowLabels.follow);
    section(chapters[2]);
    for(const k of ['safety','support'])line(k,rowLabels[k]);
    counts({plan:'下一工作日计划跟进'});line('planNote',rowLabels.planNote);
    let i=0;
    for(const [page,names] of topics.entries()){
     section(chapters[page+3]);
     for(const name of names){
      const key='handover.systems.'+i+'.';
      field(key+'name',(i+1)+' '+name,1,80);field(key+'status','标题补充',1,80);
      if(i===3){
       q.points.forEach((_,j)=>{
        const point='handover.points.'+j+'.';
        field(point+'location','楼栋或点位 '+(j+1),1,80);
        field(point+'result','测试情况',1,360);
        emit('repeat','移除点位 '+(j+1),'remove:handover:points:'+j);
       });
       if(q.points.length<api.cap)emit('repeat','添加点位','handover:points');
      }
      for(const [k,label] of Object.entries(labels))field(key+k,i===9&&k==='next'?'整改建议':label,3,5000);
      i++;
     }
     if(page===2)line('networkNote',rowLabels.networkNote);
    }
    for(const k of ['actions','intro'])line(k,rowLabels[k]);
    return;
   }
   start(0);counts({homes:'涉及户数',full:'已整户销项',total:'累计问题',closed:'累计正式销项'});
   line('focus','当前工作重点');
   start(1);counts({added:'新增问题',returnedFirms:'返单单位',returned:'收到返单',checked:'现场复查',passed:'通过并销项',failed:'退回整改'});
   line('review','复查说明');
   start(2);counts({waiting:'已返单待复查'});details('companies');details('buildings');
   line('follow','协调安排');line('indoor','户内专项整改重点');
   start(3);counts({urgentHomes:'加急涉及户数',urgentFull:'已整户销项',urgentTotal:'加急问题',urgentClosed:'累计加急销项',urgentToday:'今日加急销项',affected:'仍影响收房等户数'});
   details('priority');line('rush','加急跟进');
   start(4);line('intro','统计说明');details('systems');
   start(5);line('transfer','移交情况');
   start(6);line('actions','工作重点');counts({plan:'计划跟进整改',planCheck:'计划现场复查'});line('planNote','跟进要求');
   return;
  }
  if(d.daily){
   field('daily.project','项目',1,48);
   field('daily.month','月',1,2);field('daily.day','日',1,2);
   emit('repeat','从剪贴板汇总问题台账','paste:issueLedger');
   const computed=new Set([...dailyReport.balances,...dailyReport.ratios].map(row=>row[0]));
   function details(pro){
    const q=d.daily,key=pro?'trades':'urgentUnits',rows=q[key]||[],api=dailyReport;
    if(pro){
     section(rows.length?api.tradeTitle:'分专业整改进度（选填）');
     emit('repeat','加入地坪漆、燃气、消防、弱电、强电','commonTrades');
    }else{
     const stats=q.urgentUnits&&api.unitStats(rows);
     section('加急户主要未整改内容'+(stats?' · '+(stats.homes||'待核')+' 户、'+(stats.total||'待核')+' 条':''));
    }
    rows.forEach((_,i)=>{
     const prefix='daily.'+key+'.'+i+'.';
     field(prefix+(pro?'trade':'room'),(pro?'专业 ':'房号 ')+(i+1),1,pro?api.limits.trade:api.limits.room);
     field(prefix+'count','未整改条数',1,8);
     if(pro)field(prefix+'area','涉及范围或点位',1,api.limits.area);
     field(prefix+'pending','主要未整改内容',3,api.limits.pending);
     if(pro)field(prefix+'progress','进展及下一步',2,api.limits.progress);
     emit('repeat','移除第 '+(i+1)+' 条'+(pro?'专业':'加急户')+'明细','remove:'+key+':'+i);
    });
    if(rows.length<api.maxRows){
     emit('repeat',pro?'添加专业':'添加加急户',key);
     emit('repeat',pro?'从剪贴板追加专业明细':'从剪贴板追加加急户明细','paste:'+key);
    }
    if(!pro&&!rows.length)emit('repeat',q.urgentUnits?'取消无待整改标记':'已核实当前无加急户待整改','noUnits');
   }
   for(const [index,[,group]] of dailyReport.sections.entries()){
    if(index===4)details(true);
    section(dailyReport.label(index,d.daily));
    for(const [k,label] of Object.entries(group))if(!computed.has(k))field('daily.'+k,label,1,8);
    if(index===0){
     for(const [i,k]of dailyReport.sales.entries()){
      section(dailyReport.salesNames[i]+' · 按条数统计');
      field('daily.'+k+'Total','累计问题',1,8);
      field('daily.'+k+'Closed','正式销项',1,8);
     }
     section('单位与工种销项（选填）');
     (d.daily.workRates||[]).forEach((r,i)=>{
      const prefix='daily.workRates.'+i+'.';
      field(prefix+'company','施工单位 '+(i+1),1,dailyReport.limits.company);
      field(prefix+'trade','工种',1,dailyReport.limits.trade);
      field(prefix+'total','累计问题',1,8);field(prefix+'closed','正式销项',1,8);
      emit('repeat','移除第 '+(i+1)+' 行单位工种','remove:workRates:'+i);
     });
     if((d.daily.workRates?.length||0)<dailyReport.maxRows){
      emit('repeat','添加单位工种','workRates');
      emit('repeat','从剪贴板追加四列工种明细','paste:workRates');
     }
    }
    if(index===3)details(false);
    if(index!==4)continue;
    emit('repeat',d.daily.omitCoordination?'恢复地产协调栏':'本稿不列空白协调栏','omitCoordination');
    d.daily.firms.forEach((firm,i)=>{
     const prefix='daily.firms.'+i+'.';
     field(prefix+'name','施工单位 '+(i+1));field(prefix+'range','涉及范围',2,400);
     firm.issues.forEach((_,j)=>{
      field(prefix+'issues.'+j+'.label','问题 '+(j+1));field(prefix+'issues.'+j+'.count','数量',1,8);
     });
     for(const [key,label] of Object.entries({homes:'户数',total:'问题合计',reason:'协调原因',request:'协调事项',
      dueMonth:'反馈月',dueDay:'反馈日',dueHour:'反馈时'}))field(prefix+key,label,['reason','request'].includes(key)?2:1,1000);
    });
   }
   emit('repeat','添加施工单位');return;
  }
  if(d.sheet){
   const def=workForms.records.get(d.kind);
   if(def.assessment)section((def.code?def.code+' · ':'')+'填写一次，同步存根和回执。签字栏留空。');
   if(def.interview){
    section('常用提纲 · 只追加待核议题');
    for(const name of Object.keys(workForms.interview.outlines))emit('repeat','加入'+name+'提纲','interview:'+name);
   }
   for(const [key,label] of Object.entries(def.labels)){
    if(key==='itemOrder')continue;
    const multi=def.multi?.includes(key)||/^(?:item\d+|access|remark|intro|thanks|review|message|advice|cooperate|blessing)$/.test(key);
    if(def.warning&&key==='level')select('sheet.level',label,workForms.assessment.levels);
    else if(workForms.dates.has(key))date('sheet.'+key,label);
    else field('sheet.'+key,def.interview&&key==='time'?label+'  HH:mm':label,multi?3:1,workForms.limit(def,key));
   }
   if(def.columns){
    d.sheet.entries.forEach((row,i)=>{
     section((def.interview?'约谈事项 ':def.schedule?'维保区域 ':'明细 ')+(i+1));
     for(const [k,label] of Object.entries(def.columns)){
      field('sheet.entries.'+i+'.'+k,label+(k==='days'?' · 多个日期用逗号分隔':''),def.entryMulti?.includes(k)||k==='area'||k==='content'?2:1,workForms.limit(def,k,true));
     }
     if(def.interview)emit('repeat','移除第 '+(i+1)+' 项','remove:interview:'+i);
    });
    emit('repeat',def.interview?'添加约谈事项':def.schedule?'添加维保区域':'添加明细');
   }
   return;
  }
  field('title',projectDocs.noticeEnding(d.kind)?'通知事项或完整标题':'标题',1,180);
  if(projectDocs.isMeeting(d)){
   field('venue','会议地点');field('clock','会议时间');field('host','主持人');field('recorder','记录人');
   field('attendees','出席人员',3,2500);field('excused','请假人员',2);field('recordCode','记录编号');
  }else if(!projectDocs.team.is(d.kind))field('to','称谓或主送对象',1,150);
  if(d.rect){
   field('rect.room','房号');field('rect.serial','整改编号');field('rect.phone','联系电话');
   select('rect.receipt','签收栏',{single:'签字、签收日期',contact:'签字、日期、电话',both:'业主与施工方分签',none:'不显示签收栏'});
   field('rect.basis','整改依据',2,3000);
  }
  field('body',d.rect?'现场事实':'正文',9,50000);
  if(d.rect)for(const [k,n] of Object.entries({actions:'整改要求',reply:'反馈时限',due:'整改时限',review:'复查要求',late:'逾期处理',service:'送达说明'}))
   field('rect.'+k,n,k==='due'||k==='reply'?1:3,rectification.schema[k]);
  field('closing','结语',2,300);
  field('issuer',d.dispatch?'主办机关':'署名单位',1,95);field('dept',d.dispatch?'联合发文机关':'部门',1,80);
  if(d.dispatch){
   select('layout','印发版式',{plain:'公开展示',red:'红头印发'});
   field('dispatch.prefix','机关代字',1,36);field('dispatch.year','年份（留空随成文日期）',1,4);
   field('dispatch.serial','发文序号',1,20);
   select('dispatch.note','公开附注',{false:'不加附注',true:'此件公开发布'});
   select('showDate','显示成文日期',{true:'显示',false:'隐藏（仅草稿）'});
  }
  if(d.dispatch||d.showDate||projectDocs.isMeeting(d))date('date',d.dispatch?'成文日期':'日期');
  if(!d.rect&&!d.dispatch)field('number','文件编号');
  field('attachments','附件清单',3,3000);
  if(d.dispatch){
   section('附图与图注  ·  协作期间可改图注');
   (d.blocks||[]).forEach((b,i)=>{
    field('blocks.'+i+'.caption','附图 '+(i+1)+' 图注',1,projectDocs.dispatch.captionLimit);
    if(i)emit('repeat','前移附图 '+(i+1),'figure:up:'+b.id);
    emit('repeat','移除附图 '+(i+1),'figure:remove:'+b.id);
   });
   if((d.blocks?.length||0)<projectDocs.dispatch.photoLimit)emit('repeat','添加附图（合计 10 MB 内）','figure:add');
  }
  if(!d.rect&&!projectDocs.team.is(d.kind)){
   field('contact','联系人与联系方式',2,240);
   if(d.layout==='red')field('masthead','红头单位名称',1,100);
   if(d.layout==='minutes'){field('theme','会议主题',2,400);field('effective','生效日期 / 版次',1,25)}
   if(!projectDocs.isMeeting(d)){field('scope','适用范围',2,500);field('period','统计期间',1,250)}
   field('tableTitle','明细表标题',1,100);
   const columns=d.grid==='custom'?d.headers:projectDocs.grids[d.grid].slice(1);
   d.rows.forEach((row,i)=>{
    section('明细 '+(i+1));columns.forEach((label,j)=>field('rows.'+i+'.'+j,label,1,200));
   });
   emit('repeat','添加表格明细','grid');
   field('afterTable','表后说明',3,10000);
   if(d.layout==='minutes')field('confirmation','签认说明',2,900);
  }
 }
 function reindex(prefix,idx,swap=false){
   if(d.marks){
    const result={};
    for(const [path,marks] of Object.entries(d.marks)){
     const next=textMarks.rowPath(path,prefix,idx,1,0,swap);
     if(next!==null)result[next]=marks;
    }
    if(Object.keys(result).length)d.marks=result;else delete d.marks;
   }
 }
 function changeHandover(raw){
  const api=dailyReport.handover;
  if(raw==='handover:nextDay'){
   const q=api.nextDay(projectDocs.normalize(d).handover);
   const next=blank(d.kind);
   next.handover=q;next.title=api.title(q);next.embed=d.embed;next.pageStyle=d.pageStyle;
   if(d.typography)next.typography=d.typography;
   d=projectDocs.normalize(next);return;
  }
  const action=/^(remove:)?handover:(companies|buildings|priority|systems|points)(?::(\d+))?$/.exec(raw);
  if(!action||!!action[1]!==!!action[3])throw Error('无效的查验汇报操作。');
  const group=action[2],rows=d.handover[group];
  if(!rows||group==='systems'&&api.group.is(d.handover))throw Error('请保留集团版固定专项。');
  if(action[1]){
   const i=Number(action[3]);
   if(!Number.isSafeInteger(i)||!rows[i])throw Error('查验明细已变化，请重新核对。');
   rows.splice(i,1);reindex('handover.'+group+'.',i);
  }else{
   if(rows.length>=api.cap)throw Error('每组最多填写 '+api.cap+' 项。');
   rows.push(group==='systems'?api.system():group==='points'?api.group.point():api.entry());
  }
 }
 function changeReport(raw){
  const q=d.daily,api=dailyReport;
  if(!raw){
   if(q.firms.length>=30)throw Error('每份日报最多 30 家施工单位。');
   q.omitCoordination=false;q.firms.push(api.firm());return;
  }
  if(raw==='noUnits'){
   if(q.urgentUnits?.length)throw Error('请先核对已有加急户明细。');
   if(q.urgentUnits)delete q.urgentUnits;else q.urgentUnits=[];
   return;
  }
  if(raw==='omitCoordination'){
   if(q.firms.length&&JSON.stringify(q.firms)!==JSON.stringify([api.firm()]))throw Error('请先核对已填内容和自定义行。已保留原文。');
   q.omitCoordination=!q.omitCoordination;q.firms=q.omitCoordination?[]:[api.firm()];return;
  }
  if(raw==='workRates'||raw.startsWith('paste:workRates\n')){
   const list=(q.workRates||[]).concat(raw==='workRates'?[api.workRate()]:api.parseWork(raw.slice(raw.indexOf('\n')+1)));
   api.normalize({...d,daily:{...q,workRates:list}});
   q.workRates=list;return;
  }
  const del=/^remove:(urgentUnits|trades|workRates):(\d+)$/.exec(raw);
  if(del){
   const key=del[1],idx=Number(del[2]),prefix='daily.'+key+'.';
   if(!q[key]?.[idx])throw Error('没有这条明细。');
   q[key].splice(idx,1);
   if(!q[key].length)delete q[key];
   reindex(prefix,idx);
   return;
  }
  const i=raw.indexOf('\n'),action=i===-1?raw:raw.slice(0,i);
  const pro=['trades','commonTrades','paste:trades'].includes(action);
  if(!pro&&!['urgentUnits','paste:urgentUnits'].includes(action))throw Error('无效的日报操作。');
  const key=pro?'trades':'urgentUnits',prior=q[key]||[];
  let rows;
  if(action==='commonTrades'){
   rows=api.missingTrades(prior);
   if(!rows.length)throw Error('五个常用专业都已添加。');
  }else if(action.startsWith('paste:')){
   rows=api.parseDetails(raw.slice(i+1),pro);
   if(!rows.length&&prior.length)throw Error('请先核对已有加急户明细。');
  }else rows=[pro?api.trade():api.urgentUnit()];
  if(prior.length+rows.length>api.maxRows)throw Error('每组最多 '+api.maxRows+' 条，请分批整理。');
  if(action.startsWith('paste:'))api.normalize({...d,daily:{...q,[key]:prior.concat(rows)}});
  q[key]=prior.concat(rows);
 }
 function inputs(values){
  if(d.dispatch||(!d.kind&&d.blocks?.length))for(const [key,value] of Object.entries(values)){
   if(!projectDocs.dispatch.xmlText(value)||(/^blocks\.\d+\.caption$/.test(key)&&!projectDocs.dispatch.captionOK(value)))
    throw Error('文字含不完整字符或图注过长，请核对原稿。');
  }
  for(const [path,value] of Object.entries(values)){
   if(path==='embed'){d.embed=value==='1';continue}
   if(!userKeys.has(path)||typeof value!=='string')throw Error('字段格式错误');
   const [obj,key]=at(path),old=obj[key];
   if(d.dispatch&&(path==='dispatch.note'||path==='showDate')){
    if(value!=='true'&&value!=='false')throw Error('请核对成文日期及公开选项。');
    obj[key]=value==='true';continue;
   }
   let v=value.replace(/\r\n?/g,'\n');
   if(d.daily&&/^daily\.(urgentUnits|trades|workRates)\./.test(path)){
    if(['count','total','closed'].includes(key))v=dailyReport.digits(v.trim());
    else v=v.replace(/\n/g,'；');
   }
   if(d.handover&&path.startsWith('handover.')&&
     (dailyReport.handover.numeric.includes(key)||['year','month','day','count'].includes(key)))v=dailyReport.digits(v.trim());
   if(v===old)continue;
   if(d.daily&&['daily.total','daily.closed'].includes(path))d.daily.salesAuto=false;
   if(d.marks?.[path]){
    const next=textMarks.edit(d.marks[path],old,v);
    if(next.length)d.marks[path]=next;else delete d.marks[path];
   }
   obj[key]=v;
  }
  if(d.handover)d.title=dailyReport.handover.title(d.handover);
  if(d.daily)dailyReport.calculate(d.daily);
  if(!d.kind&&d.sync)d.signDate=d.date;
 }
 function modelFor(doc,strict){
  if(doc.request&&!doc.title.trim())doc={...doc,title:projectRequest.title(doc.request)};
  if(!doc.kind){
   if(strict){
    if(!doc.org.trim()||!doc.subject.trim()||!doc.body.trim())throw Error('请填写发文单位、函件主题和正文。');
    return prepare(doc).m;
   }
   return letterModel(doc);
  }
  if(projectDocs.noticeEnding(doc.kind))doc={...doc,title:projectDocs.completeTitle(doc.kind,doc.title)};
  return strict?projectDocs.prepare(doc).m:projectDocs.model(projectDocs.normalize(doc));
 }
 function draw(m){
  const g=m.geo;
  emit('page',g.w,g.h,g.l,g.printTop||g.t,g.width,g.h-g.safeBottom,m.liftPaper?104:!m.project?103:0,
   m.project&&m.pageStyle==='none'?0:m.pageStyle==='single'?2:m.groupReport&&m.pageStyle==='dash'?3:1,m.subject||d.kind||letter);
  if(m.header?.groupReport){
   emit('head','groupReport',g.header,0,m.header.code,m.groupReport.department);
  }else if(m.header?.notice){
   for(const {side,source,w,h,y,url} of m.header.marks){
    emit('noticeLogo',side,source,Math.max(1,Math.round(w*20)),Math.max(1,Math.round(h*20)),Math.round(y*20),url||'');
   }
  }else if(m.header&&!m.liftPaper){
   const h=m.header,v=m.assessment?'assessment':m.interview?'interview':m.request?'request':m.contract?'contract':m.formCode?'form':'record';
   const resource=!h.branding?0:m.contract?m.contract==='service'?108:109:m.request||m.interview||m.assessment?105:m.formCode?103:106;
   emit('head',v,g.header||720,resource,h.code||'',h.title||(m.record?m.kind:''),h.pt||0,h.watermark?1:0,h.effective||'');
  }
  function paragraph(p){
   emit('p',p.text,p.size,p.line,p.align,p.indent||0,p.before||0,p.after||0,p.left||0,p.bold?1:0,p.font==='宋体'?1:0,
    p.color||'161616',p.keep?1:0,p.underline?1:0,
    (p.marks||[]).map(([a,b,bits,c])=>[a,b,bits,c||'-'].join(' ')).join(';'));
  }
  function put(text,size=14,opts={}){
   if(text)paragraph({text,size,line:520,align:'left',...opts});
  }
  function table(widths,rows,pad){
   emit('table',widths.join(','),pad);
   for(const row of rows){
    emit('row',row.height);
    for(const c of row.cells){
     emit('cell',c.span,c.down||1,c.merge==='continue'?1:0,c.fill||'',c.top?1:0);
     for(const p of c.paras)paragraph({...p,font:'宋体'});
    }
   }
   emit('end');
  }
  if(!m.project){
   emit('logo');
   put(letter,22,{line:730,before:120,align:'center',font:'宋体'});
   put('文件编号：'+m.no+'　　紧急程度：'+m.level+'　　 发文时间 '+m.stamp,10.5,{line:465,font:'宋体'});
   table(col,m.rows.map((row,i)=>({height:813,cells:row.map((text,j)=>({span:1,paras:text.split('\n').map((value,k)=>
    ({text:value,size:10.5,line:340,align:'center',marks:m.rich?.rows[i][j][k]}))}))})),35);
   put(m.subjectLines.join('\n'),14,{marks:textMarks.join(m.subjectLines,m.rich?.title),before:100,after:60,bold:true,underline:true,font:'宋体',keep:true});
   put(m.greeting,14,{keep:true,marks:m.rich?.greeting});
   m.body.forEach((p,i)=>{
    const heading=isHeading(p);
    put(p,14,{indent:heading?0:2,keep:heading,marks:m.rich?.body[i]});
   });
   let figure=0;
   m.blocks.forEach((b,i)=>{
    if(b.kind!=='photo'||!b.pics.length)throw Error('无法显示此附页，请保留原稿。');
    const row=b.pics.flatMap(pic=>{
     const [w,h]=picDimensions(b,pic,g);
     return [Math.max(1,Math.floor(w*20)),Math.max(1,Math.floor(h*20)),pic.url];
    });
    emit('letterPhotos',figure,b.caption?1:0,...row);
    figure+=b.pics.length;
    put(b.caption,12,{align:'center',line:400,marks:m.rich?.blocks[i]?.caption});
   });
   put(m.closing,14,{indent:2,marks:m.rich?.closing});
   m.attachments.forEach((s,i)=>put(s,14,{indent:2,marks:m.rich?.attachments[i]}));
   put(m.sign.join('\n'),14,{align:'center',left:Math.max(0,g.width-Math.round(280*m.signWidth)),before:520,line:480,marks:textMarks.join(m.sign,m.rich?.sign)});
  }else{
   if(m.record&&!m.header)put(m.kind,16,{font:'宋体',align:'center',bold:true,before:20,after:150});
   let figure=0;
   for(const b of m.items){
    if(b.pageBefore)emit('break');
    if(b.type==='p')paragraph(b);
    else if(b.type==='photoLine'&&b.photoId){
     const [{photo,w,h}]=b.pics;
     emit('dispatchPhoto',figure++,w,h,b.line,photo.url);
    }
    else if(b.type==='sheetPage'){
     table(b.widths,b.rows,b.margin);
     if(b.note)put(b.note,10.5,{line:290,font:'宋体'});
    }else if(b.groupGrid){
     table(b.widths,b.rows.map((row,i)=>({height:b.heights[i],cells:row.map((s,j)=>({
      span:1,fill:!i?'38566E':i%2?'F0F4F7':'FFFFFF',
      paras:[{text:s,size:11.5,line:310,align:'left',marks:b.marks?.[i]?.[j],color:i?'253746':'FFFFFF',bold:!i||!j}]
     }))})),80);
    }else if(b.type==='grid'||b.type==='form'){
     const form=b.type==='form';
     table(b.widths,b.rows.map((row,i)=>({height:b.heights?.[i]||420,
      cells:row.map((s,j)=>({span:form&&i===1&&j===1?3:1,paras:[{text:s,size:11,line:310,align:'center',marks:b.marks?.[i]?.[j],bold:b.rateGrid&&(!i||i>=b.subtotal)}]}))})),38);
    }else if(b.type==='contractSign'){
     emit('columns',b.signature[0].join('\n'),b.signature[1].join('\n'));
    }else if(b.type==='signBox')put(b.label,12,{after:b.height});
   }
  }
  const q=d.daily;
  if(d.contract){const {totals,errors}=projectContract.calculate(d.contract);emit('status',errors[0]||'含税总价 '+(totals.gross||'—')+' 元    不含税 '+(totals.net||'—')+' 元    税额 '+(totals.tax||'—')+' 元');return}
  if(m.assessment){
   const {problems,notes}=workForms.issues(workForms.records.get(d.kind),d.sheet);
   emit('status',problems[0]||notes[0]||'A4 双联 · 仅按核实内容填写，签名、考核和审批留空');return;
  }
  if(d.handover){
   const a=dailyReport.handover.calculate(d.handover);
   emit('status',a.notes[0]||'户内未销项 '+(a.open||'—')+' 条    销项率 '+(a.rate||'—')+'    加急未销项 '+(a.urgentOpen||'—')+' 条');return;
  }
  const list=q?.urgentUnits&&dailyReport.unitStats(q.urgentUnits);
  const summary=list?'    加急明细 '+(list.homes||'—')+' 户、'+(list.total||'—')+' 条':'';
  if(q){
   const notes=dailyReport.reconcile(q).notes;
   if(notes.length){emit('status',notes[0]);return}
  }
  emit('status',q?'未销项 '+(q.open||'—')+' 条    销项率 '+(q.rate||'—')+'    未整户销项 '+(q.partial||'—')+' 户    加急未销项 '+(q.urgentOpen||'—')+' 条'+summary:
   m.liftPaper?'本月维保 '+workForms.visits(d.sheet).rows.length+' 次 · 已按区域和日期排序':m.no||d.kind||letter);
 }
 const strictModel=()=>prepared||(prepared=modelFor(d,true));
 function readDraft(raw,requireTemplate=false){
  const input=JSON.parse(raw),preset=input?.format===templatePreset.format;
  if(requireTemplate&&!preset)throw Error('请选择本软件导出的 .模板.json，普通草稿请使用 .json 文件名。');
  const saved=preset?templatePreset.start(input):input;
  let next;
  try{next=saved.format===projectDocs.format?projectDocs.normalize(saved):validateDraft(saved)}
  catch(e){
   if(!e.message&&!saved?.kind&&saved?.blocks?.length)
    throw Error('联系函草稿格式不完整，请核对附图及图注。仅支持 JPG 或 PNG 原图，当前稿未替换。');
   throw e;
  }
  if(!available.includes(activeName(next)))throw Error('该文种请用完整编辑器打开。');
  if(next.sheet?.photos?.length)throw Error('带现场图片的草稿请用完整编辑器打开，避免遗漏附件。');
  if(next.blocks?.length){
   if(next.format===projectDocs.format&&next.kind===projectDocs.dispatch.kind&&next.dispatch){
    for(const b of next.blocks)inspectPhoto(b.pics[0]);
   }else if(!next.kind&&!next.dispatch&&next.version===1)checkLetterPhotos(next);
   else throw Error('此类附页请用完整编辑器打开，避免遗漏附件。');
  }
  checkNotice(next);
  return {next,preset};
 }
 // Read a saved native manifest as data. Never execute content or accept
 // a path from it. Older exports may omit optional metadata fields.
 function recordSummary(raw){
  const row=JSON.parse(raw),m=row?.meta;
  const validKey=/^\d{4}-\d\d-\d\d (?:[01]\d|2[0-3])-[0-5]\d-[0-5]\d [\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
  const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
  if(row?.schema!==1||row.status!=='saved'||!['docx','pdf'].includes(row.format)||
     typeof row.key!=='string'||!validKey.test(row.key)||!dispatchRules.day(row.key.slice(0,10))||
     !hash(row.sha256)||!hash(row.draftHash)||!Number.isSafeInteger(row.bytes)||row.bytes<1||
     row.bytes>300*1024*1024||!m||typeof m!=='object'||Array.isArray(m))throw Error('无效的存档登记');
  function field(name,max,required=false){
   const text=m[name]===undefined?'':m[name];
   if(typeof text!=='string'||text.length>max)throw Error('存档字段异常');
   const value=text.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').trim();
   if(required&&!value)throw Error('缺少存档字段');
   return value;
  }
  emit('record',row.key,row.format,String(row.bytes),field('kind',100,true),field('title',300,true),
   field('number',140),field('project',100),field('room',80),row.sha256,row.draftHash);
  return '';
 }
 let ledgerPlan=null;
 return (op,raw)=>{
  if(['init','set','load','loadTemplate','peerLoad','figure','mark','applyLogos','append','compose','prepareFile','ledgerApply'].includes(op))prepared=null;
  // This runtime belongs to one worker. Compose only trusted snapshots
  // produced by the native editor. Files and peer input are validated first.
  // Explicit current-body candidate query. No writes or model inference.
  if(op==='completionLearningIds'){
   for(const id of letterProfessionalWordCandidates.learningIds)emit('learning-id',id);
   return '';
  }
  if(op==='completion'||op==='completionWithLearning'||op==='completionLearningRows'){
   const input=JSON.parse(raw);
   if(!d||!userKeys.has('body')||!input||Object.keys(input).length!==1||typeof input.prefix!=='string')return '';
   const name=activeName(d),result=letterCompletionPolicy.resolve(name,input.prefix);
   if(!result)return '';
   if(op!=='completionLearningRows')emit('completion',result.source,result.suffix||'',result.count,...result.alternatives);
   // Public IDs are scoped to this call. Never retain a line, draft or decision
   // for a later request. The ordinary query does not access learning data.
   if(op!=='completion'&&result.source==='word'){
    let rows;
    try{rows=letterProfessionalWordCandidates.learningRows(name,input.prefix,result.alternatives)}
    catch(error){if(op==='completionLearningRows')throw error}
    if(rows)for(const row of rows)emit('learning-row',row.suffix,row.id);
   }
   return '';
  }
  if(op==='recordSummary')return recordSummary(raw);
  if(op==='compose'){d=JSON.parse(raw);draw(modelFor(d,false));return ''}
  if(op==='prepareFile'){d=readDraft(raw).next;return JSON.stringify(dispatchRules.extract(d,strictModel()))}
  if(op==='reviewName')return strictModel().subject||d.kind||letter;
  if(op==='ledgerReview'){
   ledgerPlan=null;
   if(!d.daily)throw Error('请先选择户内整改日报。');
   const plan=dailyLedger.propose(d,dailyLedger.parse(raw,d.daily.project));
   ledgerPlan={source:JSON.stringify(d),next:projectDocs.normalize(plan.next)};
   return dailyLedger.describe(plan);
  }
  if(op==='ledgerCancel'){ledgerPlan=null;return ''}
  if(op==='ledgerApply'){
   const plan=ledgerPlan;
   ledgerPlan=null;
   if(!plan||plan.source!==JSON.stringify(d))throw Error('原稿已变化，请重新核对台账。');
   d=plan.next;fields();return '';
  }
  if(op==='list'){available.forEach(k=>emit('menu',k));return ''}
  if(op==='init'){ledgerPlan=null;d=blank(raw);fields();return ''}
  if(op==='peerLoad'){
   const next=media.unpack(JSON.parse(raw));
   if(!available.includes(activeName(next)))throw Error('原生端暂不支持该文种。');
   checkNotice(next);
   ledgerPlan=null;d=next;fields();peerEdits.reset();return '';
  }
  if(op==='figure'){
   if(!d.dispatch)throw Error('请在印发通知中添加附图。');
   let list=(d.blocks||[]).slice();
   if(raw.startsWith('data:image/')){
    const {w,h}=JSON.parse(__dispatchPhotoInfo(raw));
    list=projectDocs.dispatch.appendPhotos(list,[{url:raw,w,h}]);
   }else{
    const [key,op,id]=raw.split(':'),i=list.findIndex(b=>b.id===id);
    if(key!=='figure'||i<0||!(op==='remove'||op==='up'&&i>0))throw Error('附图位置已变化，请核对原稿。');
    reindex('blocks.',i,op==='up');
    const [moved]=list.splice(i,1);
    if(op==='up')list.splice(i-1,0,moved);
   }
   if(list.length)d.blocks=list;else delete d.blocks;
   fields();return '';
  }
  if(op==='load'||op==='loadTemplate'){
   const {next,preset}=readDraft(raw,op==='loadTemplate');
   ledgerPlan=null;d=next;fields();return preset?'preset':'';
  }
  if(op==='logoSettings'||op==='applyLogos'){
   if(!projectDocs.noticeBrand(d.kind))throw Error('此文种不使用通知页眉标识。');
   if(op==='logoSettings'){
    emit('noticeLogos',d.branding?1:0,...sides.map(side=>markFor(d.noticeLogos[side])),...sides.map(side=>d.noticeLogos[side]?.url||''));
    return '';
   }
   const values=JSON.parse(raw);
   if(typeof values.branding!=='boolean')throw Error('请选择是否显示页眉标识。');
   const next={...d,branding:values.branding,noticeLogos:{}};
   for(const side of sides){
    const val=values[side];
    next.noticeLogos[side]=val==='retain'&&markFor(d.noticeLogos[side])==='custom'?d.noticeLogos[side]:val;
   }
   checkNotice(next);d=next;fields();return '';
  }
  if(op==='set'){inputs(JSON.parse(raw));return ''}
  if(op==='mark'){
   const [name,start,end,mode]=JSON.parse(raw);
   if(!userKeys.has(name)||!['color','bold','underline','clear'].includes(mode))throw Error('请在正文中选择需要处理的文字。');
   const [obj,key]=at(name),value=obj[key];
   if(!(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&start<end&&end<=value.length))throw Error('请先选中文字。');
   const list=textMarks.set(d.marks?.[name],start,end,mode,'C00000',name==='subject'&&(mode==='bold'||mode==='underline'));
   const marks={...d.marks};
   if(list.length)marks[name]=list;else delete marks[name];
   textMarks.validate({...d,marks});
   if(Object.keys(marks).length)d.marks=marks;else delete d.marks;
   return '';
  }
  if(op==='append'){
   if(raw==='grid'&&d.rows){if(d.rows.length>=200)throw Error('最多 200 行');d.rows.push(['','',''])}
   else if(raw==='quote'&&d.contract?.quotes)d.contract.quotes.push(projectContract.quote());
   else if(raw==='point'&&d.contract?.points)d.contract.points.push(projectContract.point());
   else if(raw==='area'&&d.job){if(d.job.areas.length>=12)throw Error('最多 12 个板块');d.job.areas.push(maintenance.area())}
   else if(d.kind===workForms.interview.kind&&raw.startsWith('interview:')){
    if(!workForms.interview.append(d.sheet,raw.slice(10)))throw Error('这些议题已经在表中。');
   }else if(d.kind===workForms.interview.kind&&raw.startsWith('remove:interview:')){
    const i=Number(raw.slice(17));
    if(!Number.isInteger(i)||!d.sheet.entries[i])throw Error('未找到约谈事项。');
    d.sheet.entries.splice(i,1);
    reindex('sheet.entries.',i);
   }
   else if(d.handover)changeHandover(raw);
   else if(d.daily)changeReport(raw);
   else if(d.sheet?.entries){if(d.sheet.entries.length>=(d.kind===workForms.interview.kind?200:100))throw Error('请分批填报。');d.sheet.entries.push(workForms.entry(workForms.records.get(d.kind)))}
   fields();return '';
  }
  if(op==='preview'){draw(modelFor(d,false));return ''}
  if(op==='preset'){
   const {name=activeName(d),organization=false}=raw?JSON.parse(raw):{};
   return JSON.stringify(templatePreset.create(d,name,{organization}));
  }
  if(op==='print'){draw(strictModel());return ''}
  if(op==='review')return JSON.stringify(dispatchRules.extract(d,strictModel()));
  if(op==='peerReset'){media=desktopPeerPhotos(inspectPhoto);peerEdits.reset();return ''}
  if(op==='peerWire')return JSON.stringify(media.host(d,emit));
  if(op==='peerSeed')return media.seed();
  if(op==='peerFetch')return media.fetch(raw==='accept');
  if(op==='peerEvent')return desktopPeerEvent(raw,emit,activeName,available,media);
  if(op==='peerEdit'){
   const [seen,seq,ack]=JSON.parse(raw);
   return JSON.stringify(peerEdits.packet(media.wire(d),seen,seq,ack));
  }
  if(op==='draft')return JSON.stringify(d);
  if(op==='docx')return writer(strictModel());
  throw Error('无效操作');
 };
})();
function nativeRequest(action,raw){return windowsModel(action,raw)}
