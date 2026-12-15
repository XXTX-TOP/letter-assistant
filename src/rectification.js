// A notice is project-specific. Do not infer an inspection result, deadline, service or liability.
const rectification=(()=>{
 const {one,clean,lines,dateOK}=typeof module!=='undefined'?require('./letter.js'):letterTools;
 const kind='整改通知书',titles=['装修整改通知书','装修渗漏整改通知书','装修违规整改温馨提示',kind,'整改告知书'];
 // Known titles are reusable. A title with a unit or other private text is not.
 const advisory='整改告知书';
 const defaults=title=>title===advisory?
  {to:'业主及装修施工负责人',closing:'特此告知。',receipt:'both'}:
  {to:'业主/房屋使用人',closing:'特此通知。',receipt:'single'};
 function chooseTitle(d,title){
  const before=defaults(d.title),after=defaults(title);
  if(titles.includes(d.title)&&d.rect.mode==='fields'&&!d.rect.room&&!d.rect.serial&&!d.number&&!d.body&&!d.marks){
   if(d.to===before.to)d.to=after.to;
   if(d.closing===before.closing)d.closing=after.closing;
   if(d.rect.receipt===before.receipt)d.rect.receipt=after.receipt;
  }
  d.title=title;
 }
 // Editable observations, requests and follow-up. No default finding of fault or deadline.
 const cases=[
  ["结构与外观","墙体开槽或打孔","墙面可见开槽或钻孔痕迹，墙体性质及影响范围待核实。","请暂停该部位开槽、钻孔及封闭作业，核对原设计图纸。涉及结构的，请由具备相应资质的专业单位评估，并按确认的方案处理。","请提供部位照片、图纸核对结果及适用的处理记录，封闭前联系复查。"],
  ["结构与外观","拆改墙体或门洞","墙体或门洞有拆改痕迹，是否与设计及报备范围一致尚需核对。","请暂停相关拆改并保留现场，提交原设计图及拟调整方案。涉及结构变动的，请取得相应专业意见并按核定方案处理。","请提供处理前后对照照片及相关方案，约定现场复查时间。"],
  ["结构与外观","入户门移位或改变开启方向","入户门安装位置或开启方向有变化，需核对公共通行及相邻住户使用情况。","请核对原设计门位和开启方向，暂停扩大改动。对确认不符合要求的部位，请按核定方案恢复或调整，确保不影响公共通行。","请提供门位及开启状态照片，预约现场核对门扇开启范围和相邻通道。"],
  ["结构与外观","飘窗及企口拆改","飘窗或外墙连接部位可见拆改痕迹，相关防水及结构情况待核对。","请暂停该部位拆改及封闭，核对原设计及允许施工范围，按专业确认的方案修复受影响部位。","请保留隐蔽前照片和修复记录，覆盖前联系复查。"],
  ["结构与外观","封窗样式或外立面改动","现场窗框样式、颜色或开启方式与项目统一样式的一致性需核对。","请暂缓后续安装，提供拟用型材、颜色、玻璃、五金和开启方式资料，按本项目确认的范围和样式调整。","请提供样式确认资料和整改后外观照片，联系复核。"],
  ["结构与外观","空调外机超出设备平台","空调室外机或支架伸出设备平台边界，需核对设计机位。","请联系专业安装单位核对原设计机位，按确认的安装范围调整外机和支架，并核查冷凝水排放。","请提供机位、支架及排水走向照片，预约复查。"],
  ["防水与管线","装修用水或疑似渗漏","施工区域存在积水或相邻部位可见水迹，水源和影响范围尚待查明。","请先暂停该区域大量用水，清理积水并做好相邻区域保护，配合查明原因后按确认的方案处理。","请提供排查和处理记录，约定上下层相关点位的复查时间。"],
  ["防水与管线","防水层受损或试验待核","厨卫或阳台防水部位可见拆改，防水恢复及检查情况需核实。","请在覆盖前核对原防水设计，按适用要求恢复受影响部位并完成相应试验。","请留存施工过程、试验和相邻部位检查记录，预约隐蔽前复查。"],
  ["防水与管线","排水立管或检修口遮挡","排水立管、存水弯或检查口被包封，现场检修空间需核实。","请按原设计和检修需要调整封板，保留可正常操作的检修口，勿遮挡公共管道。","请提供调整后照片，现场核对检修口能否正常开启和使用。"],
  ["防水与管线","管道改接或排水异常","现场管线接口或排水走向有变化，接入位置和排水情况需核对。","请暂停相关接驳和隐蔽作业，核对原设计及现状管线，由专业人员按确认的方案调整。","请提供管线走向、接驳部位照片及适用的检查记录。"],
  ["公共区域","占用楼道或消防通道","公共通道内放置材料或个人物品，影响通行。","请清走占道物品，恢复通行，保持疏散通道、安全出口和消防设施前方畅通。","请反馈清理后的现场照片，并联系管家现场核查。"],
  ["公共区域","装修垃圾未按要求清运","装修废料堆放在约定区域以外，现场尚有散落物。","请将废料分类装袋，按项目约定的路线、地点和时间清运，清理沿途遗撒。","请提供清运完成后的照片，联系核查堆放点及运输通道。"],
  ["公共区域","电梯或公共区域保护不足","施工材料搬运路径及电梯轿厢的防护措施不完整。","请在继续搬运前按项目要求补齐防护，清理遗撒物，对已有损伤请配合共同记录和核查。","请提供防护照片，搬运前联系管家核对。"],
  ["公共区域","公共设施受损待核","公共区域设施出现破损，具体成因及责任尚待核实。","请保护现场，避免扩大影响，配合核对现场记录。处理范围及恢复方式以共同核查结果为准。","请提供相关作业记录，安排现场核实并记录处理结果。"],
  ["施工管理","施工内容与报备不一致","现场作业内容与已提交的装修资料存在差异，涉及范围需进一步核对。","请暂停存在差异的工序，补充实际施工范围、图纸和负责人信息，按本项目要求办理变更手续。","请提供更新后的资料及现场对照照片，联系核对后续安排。"],
  ["施工管理","非约定时段施工或噪声扰民","收到装修作业噪声反馈，具体作业时段及声源待核。","请核对本项目施工时段，停止时段外的噪声作业，并向施工人员交代允许的作业时间。","请反馈调整后的施工安排和现场负责人联系方式，便于后续巡查。"],
  ["施工管理","临时用电布置不规范","施工现场临时线路敷设及用电防护情况需进一步核实。","请暂停使用存在疑问的临时用电设施，由具备相应资格的人员检查处理，确认符合要求后再使用。","请提供检查处理记录和现场照片，并联系复查。"],
  ["施工管理","动火作业手续或防护待核","现场涉及动火作业，相关手续和现场防护措施尚待核对。","请暂停相关作业，按项目管理要求核对作业手续、人员资格和现场防护措施，落实后再安排施工。","请提供适用的作业资料及防护记录，作业前联系现场核查。"]
 ].map(([category,label,fact,action,review])=>({category,label,fact,action,review}));
 function draftCase(index,position){
  const c=cases[index];if(!c)return;
  const location=one(position),prefix=location?location+'：':'';
  return {body:prefix+c.fact,actions:prefix+c.action,review:prefix+c.review,
   message:'业主您好！关于'+(location?location+'的':'')+'“'+c.label+'”事项，想请您和施工负责人一起核对一下。'+c.fact+'\n'+c.action+'\n'+c.review+'如有疑问，请随时联系管家。感谢您的理解与配合！',
   revisit:'业主您好！想跟您确认一下'+(location?location+'的':'')+'“'+c.label+'”事项目前的处理进度。'+c.review+'如果还在处理中，麻烦告知预计完成时间，方便我们跟进。谢谢！'};
 }
 const schema={room:40,serial:8,phone:40,basis:3000,actions:10000,reply:250,due:250,review:3000,late:1600,service:1600,handDate:42,caseName:80,position:50,tone:10,message:5000,revisit:5000};
 const extra=['basis','actions','reply','due','review','late','service'];
 const blank=()=>({room:'',serial:'',phone:'',basis:'',actions:'',reply:'',due:'',review:'',late:'',service:'',
  caseName:'',position:'',tone:'message',message:'',revisit:'',handDate:'______年____月____日',seal:true,receipt:'single',log:false,mode:'fields'});
 const isTitle=s=>s.length<=120&&/整改(?:通知书|告知书|温馨提示)(?:[（(][^）)]{1,70}[）)])?$/.test(one(s));
 const check=(ok,why)=>{if(!ok)throw Error(why)};
 function normalize(d,strict){
  const r=blank(),v=d.rect;
  check(v&&typeof v==='object'&&!Array.isArray(v),'整改字段不完整。');
  for(const key of Object.keys(v)){
   check(Object.prototype.hasOwnProperty.call(r,key),'未知整改字段 '+key);
   r[key]=v[key];
  }
  for(const [k,n] of Object.entries(schema)){
   check(typeof r[k]==='string'&&r[k].length<=n,'整改栏位超出范围 '+k);
   r[k]=clean(r[k]);
   if(!['basis','actions','review','late','service','message','revisit'].includes(k))check(!r[k].includes('\n'),'请使用单行内容 '+k);
  }
  check(['message','revisit'].includes(r.tone)&&(!r.caseName||cases.some(c=>c.label===r.caseName)),'请核对整改话术类型。');
  check(typeof r.seal==='boolean'&&typeof r.log==='boolean'&&['single','contact','both','none'].includes(r.receipt)&&
   ['fields','whole'].includes(r.mode),'请核对整改通知书选项。');
  check(/^\d{0,8}$/.test(r.serial),'请用数字填写流水号，或改填完整编号。');
  check(!r.handDate||/^[\d_年月日 年　.-]+$/.test(r.handDate),'请核对手写日期留空线。');
  check(d.layout==='plain'&&!d.masthead&&!d.scope&&!d.period,'整改通知书请使用专用普通版式，将范围和时间填入整改栏。');
  check(r.mode==='fields'||!extra.some(k=>one(r[k])),'分项栏尚有文字，请先保留内容再改为整篇。');
  if(strict){
   check(d.body.trim(),'请填写现场情况或完整正文。');
   if(r.mode==='fields'){
    check(r.actions.trim(),'请填写具体整改要求。');
    check(r.due.trim(),'请明确完成时限或填写另行确定的安排。');
   }
  }
  return r;
 }
 function unit(s){
  const t=one(s),match=/^(\d+)\s*[-－~～栋幢#号楼]+\s*(\d+)室?$/.exec(t);
  return match?{title:match[1]+'-'+match[2]+'室',address:match[1]+'栋'+match[2]+'室'}:{title:t,address:t};
 }
 function label(d){
  const t=one(d.title),room=unit(d.rect.room);
  return t+(room.title?'（'+room.title+'）':'');
 }
 function number(d){
  const no=one(d.number).replace(/^编号\s*[:：]\s*/,'');
  if(no)return no;
  const stamp=d.showDate?d.date:d.rect.handDate;
  const y=(stamp.match(/\d{4}/)||['____'])[0];
  const issuer=one(d.issuer)||'____________';
  return '【'+issuer+'】整字〔'+y+'〕第'+(d.rect.serial?d.rect.serial.padStart(4,'0'):'____')+'号';
 }
 function sections(d){
  const r=d.rect;
  if(r.mode==='whole')return [['','body',d.body]];
  const due=[one(r.reply)&&'反馈时限：'+one(r.reply),one(r.due)&&'完成时限：'+one(r.due)].filter(Boolean).join('\n');
  return [['现场情况','body',d.body],['依据与风险说明','basis',r.basis],['整改要求','actions',r.actions],
   ['整改时限','due',due],['资料提交与复查','review',r.review],['逾期处理','late',r.late],['送达说明','service',r.service]]
   .filter(([,,v])=>v.trim());
 }
 function receipt(r){
  const date='______年____月____日',rows=[];
  if(r.receipt!=='none'){
   if(r.receipt==='both'){
    rows.push('业主 / 使用人签收：____________　日期：'+date,'施工方负责人签收：____________　日期：'+date);
   }else{
    rows.push('受送达人签字：____________　签收日期：'+date);
    if(r.receipt==='contact')rows.push('联系电话：________________________');
   }
  }
  if(r.log)rows.push('送达时间：'+date+'____时____分　经办人：________',
   '送达方式及现场情况：____________________________________');
  return rows;
 }
 function notes(raw){
  const a=lines(raw),s=a.join('\n'),out=[];
  if(/拒(?:绝)?(?:签|接收)[^\n。]{0,65}(?:视为|默认|等同)|发至[^\n。]{0,25}群[^\n。]{0,15}生效/.test(s))
   out.push('文中涉及拒签、送达或生效的判断，请核对依据。签收栏不预填处理结果。');
  if(a.filter(x=>/^(?:受送达人|业主)[^：:]{0,22}签(?:字|收|名)\s*[:：]/.test(x)).length>1)
   out.push('原稿有多处签收区。套用模板将合并重复的空白栏，已填写的签字请用原稿编辑。');
  if(!a.some(x=>/^(?:编号[：:])?.*整字.*第\s*\d+\s*号/.test(x)))out.push('编号未填写或采用其他格式，请核对发文台账。');
  return out;
 }
 const serialKey=raw=>{
  const no=lines(raw).find(x=>/^编号\s*[:：]/.test(x))||'';
  if(!/第\s*\d+\s*号/.test(no))return '';
  return no.replace(/^编号\s*[:：]/,'').replace(/[\s【】]/g,'');
 };
 // Only consume empty form lines that we can reproduce. Never discard a filled receipt.
 function parse(raw,d){
  const a=lines(raw);
  check(a.length>=3,'请至少粘贴标题、主送对象和正文。');
  const r=d.rect;
  d.title=a.shift().replace(/^#\s+/,'');
  const split=d.title.match(/^(.+?)[（(](\d+[-－~～]\d+室?)[）)]$/);
  if(split){d.title=split[1];r.room=split[2]}
  d.number=/^编号\s*[：:]/.test(a[0])?a.shift().replace(/^编号\s*[：:]\s*/,''):'';
  check(/^致\s*[:：]/.test(a[0]),'请核对“致：”一栏。无法可靠识别时请保留原稿编辑。');
  d.to=a.shift().replace(/^致\s*[:：]\s*/,'');
  if(r.room){
   const {address,title}=unit(r.room),prefix=[address,title].find(t=>d.to.startsWith(t));
   check(prefix,'标题与主送栏房号不同，请在原稿中核对。');
   d.to=d.to.slice(prefix.length).trim();
  }
  if(/^联系电话\s*[:：]/.test(a[0]))r.phone=a.shift().replace(/^联系电话\s*[:：]\s*/,'');
  const cut=a.findIndex((s,i)=>/^.*(?:服务中心|物业|公司|管理处|项目部|办公室|服务处|中心|工作组|委员会)(?:[（(](?:物业服务中心)?盖章[）)])?$/.test(s)&&
    /^(?:联系电话[：:]|[_\d ]+年|受送达人签字[：:]|业主.*签[字收][：:])/.test(a[i+1]||''));
  check(cut>0,'未找到独立署名、日期和签收区，请使用原稿编辑，或补齐后再套用。');
  const tail=a.splice(cut),sign=tail.shift();
  r.seal=/[（(](?:物业服务中心)?盖章[）)]$/.test(sign);
  d.issuer=sign.replace(/[（(](?:物业服务中心)?盖章[）)]$/,'');
  if(/^联系电话\s*[：:]/.test(tail[0]))d.contact=tail.shift().replace(/^联系电话\s*[：:]\s*/,'');
  d.showDate=false;d.date='';r.handDate='';
  if(/^[_\d ]+年[_\d ]+月[_\d ]+日$/.test(tail[0])){
   const label=tail.shift(),match=label.replace(/[_\s]/g,'').match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
   if(match){
    d.date=[match[1],match[2].padStart(2,'0'),match[3].padStart(2,'0')].join('-');
    check(dateOK(d.date),'原稿落款日期无效，请核对。');d.showDate=true;
   }else r.handDate=label;
  }
  r.receipt='none';
  const protect='落款后有已签收内容或其他文字，请在原稿编辑中保留，避免丢失。';
  const log=receipt({...r,log:true});
  if(tail.length>=2&&tail.slice(-2).join('\n')===log.join('\n')){r.log=true;tail.splice(-2)}
  const duo=receipt({...r,receipt:'both',log:false});
  if(tail.join('\n')===duo.join('\n'))r.receipt='both';
  else if(tail.length){
   check(/^(?:受送达人|业主\s*[/／]\s*使用人)签字\s*[：:]\s*_+(?:\s*签收日期[：:]_*年_*月_*日)?$/.test(tail.shift()),protect);
   r.receipt='single';
   if(/^联系电话[：:]\s*_+$/.test(tail[0])){r.receipt='contact';tail.shift()}
   if(/^签收日期[：:]\s*_+年_+月_+日$/.test(tail[0]))tail.shift();
   check(!tail.length,protect);
  }
  if(a.length>3&&/^物业服务中心（盖章）[：:]\s*_+$/.test(a[a.length-3])&&/^业主\s*[/／]\s*施工方签收[：:]\s*_+$/.test(a[a.length-2])&&/^签收日期[：:]\s*_+年_+月_+日$/.test(a[a.length-1])){
   r.receipt='both';a.splice(-3);
  }
  check(!a.some(s=>/^(?:受送达人|业主)[^：:]{0,24}签(?:字|收|名)[：:]/.test(s)),protect);
  d.closing=/^特此(?:通知|告知)[。！!]?$/u.test(a[a.length-1])?a.pop():'';
  r.mode='whole';d.body=a.join('\n');
  check(d.body.trim(),'未识别到完整正文。');
  return d;
 }
 return {kind,titles,advisory,defaults,chooseTitle,cases,draftCase,blank,schema,extra,normalize,unit,isTitle,label,number,sections,receipt,parse,notes,serialKey};
})();
if(typeof module!=='undefined')module.exports=rectification;
