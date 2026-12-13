// Enterprise requests use an independent running header, not the red agency masthead.
const projectRequest=(()=>{
 const {clean,one,lines,dateOK}=typeof module!=='undefined'?require('./letter.js'):letterTools;
 const kind='项目请示';
 const presets={
  '其他事项':['','说明拟办理的事项、方案和理由。','列明涉及的费用、办理条件和时间安排。'],
  '固定资产采购':['采购固定资产的请示','说明使用场景、拟购资产名称、数量与采购方式。','列明采购金额、交付地点、验收和质保条件。'],
  '定制物料采购':['项目定制物料采购的请示','说明物料用途、主要品类、数量和拟选供应商。','列明含税价、税率、付款条件、交付与质保安排。'],
  '消杀服务合同':['四害消杀服务合同的请示','说明服务需求、拟选单位及服务区域。','列明服务期、频次、分期单价、总价、验收及结算方式。'],
  '物业责任险':['购买物业责任险的请示','说明拟投保项目、投保原因、保险产品与拟选承保单位。','分别列明保险期限、保障范围、赔偿限额、免赔条件与保费。'],
  '标识标牌制作':['物料标识标牌制作合同的请示','说明导视、标牌或物料的用途、制作与安装范围。','区分报价、议价结果与结算依据，说明开票、验收、付款和质保条件。'],
  '保安服务外包':['保安服务外包的合同请示','说明外包需求、拟选服务商与岗位职责。','列明合同期限、分期人数和月费、总价、考核与付款条件。']
 };
 const blank=()=>({project:'',category:'其他事项',paper:'original',year:'',serial:'',center:'',terms:'',decision:''});
 const isTitle=s=>/^.{1,178}请示$/.test(one(s));
 function title(q){
  const project=one(q.project),suffix=presets[q.category]?.[0];
  if(!project||!suffix)return '';
  return '关于'+project+(project.endsWith('项目')?suffix.replace(/^项目/,''):suffix);
 }
 const center=q=>one(q.center)||(one(q.project)?one(q.project)+'客户服务中心':'');
 const number=d=>one(d.number)||one(d.dept)+(one(d.request.project)||'________')+'['+
  (d.request.year||d.date.slice(0,4)||'____')+']'+(d.request.serial?d.request.serial.padStart(3,'0'):'___')+'号';
 function cells(s){
  let width=0;
  for(const c of s)width+=c.codePointAt(0)<128?0.5:1;
  return width;
 }
 function check(test,why){if(!test)throw Error(why)}
 function normalize(d,strict){
  const src=d.request,base=blank();
  check(src&&typeof src==='object'&&!Array.isArray(src)&&Object.keys(src).every(k=>Object.prototype.hasOwnProperty.call(base,k)),'项目请示字段无效。');
  const q={...base,...src};
  for(const [k,max] of Object.entries({project:48,center:80,terms:30000,decision:8000,category:18,paper:8,year:4,serial:3})){
   check(typeof q[k]==='string'&&q[k].length<=max,'请核对项目请示的文字长度。');
   q[k]=clean(q[k]);
   if(k!=='terms'&&k!=='decision')check(!q[k].includes('\n'),'项目名称、文号和落款需使用单行文字。');
  }
  check(Object.prototype.hasOwnProperty.call(presets,q.category)&&['original','a4'].includes(q.paper),'请选择有效的请示类别和纸型。');
  check(/^\d{0,3}$/.test(q.serial)&&/^\d{0,4}$/.test(q.year),'请使用数字填写年份和流水号。');
  check(d.layout==='plain'&&d.standard==='company'&&!d.masthead&&!d.scope&&!d.period&&!d.rows.length&&!d.afterTable,'请使用项目请示专用版式。');
  check(d.body.length+q.terms.length+q.decision.length<=50000,'请示正文各栏合计不得超过 5 万字。');
  if(strict){
   check(q.project.trim(),'请填写项目简称。');
   check(d.dept.trim()||d.number.trim(),'请填写分公司或自定文号。');
   check(d.number.trim()||!q.year||/^(?:19|[2-9]\d)\d{2}$/.test(q.year),'请填写完整的四位文号年份，或留空跟随日期。');
   check(d.number.trim()||q.year||dateOK(d.date),'请设置文号年份或日期。');
   check(q.decision.trim(),'请写明本次申请领导决定的事项。');
  }
  return q;
 }
 function style(d){
  const orig=d.request.paper==='original',sheet=10320,w=orig?sheet:11906,h=orig?12940:16838;
  // Center the original text area on both paper sizes.
  const width=sheet-2*850,l=(w-width)/2,t=orig?1360:1750,b=orig?567:1320;
  const footer=d.pageStyle==='none'?0:orig?300:640;
  const geo={w,h,l,r:l,width,t,b,printTop:t,header:orig?430:820,footer,safeBottom:b,original:orig};
  return {geo,size:12,line:orig?450:468,indent:2,family:'仿宋_GB2312'};
 }
 function header(d,g){
  const code=number(d),space=g.width/20-(d.branding?123:8);
  const pt=Math.min(15.5,Math.floor(2*space/Math.max(cells(code),1))/2);
  return {branding:d.branding,code,pt:Math.max(10.5,pt),wide:pt<10.5};
 }
 function write(d,{text,items,g,line,cnDate}){
  const q=d.request,body=[['body',d.body],['terms',q.terms],['decision',q.decision]];
  const sign=[one(d.issuer),one(d.dept),center(q),d.showDate?cnDate(d.date):''].filter(Boolean);
  const width=Math.min(g.width,Math.max(4380,Math.ceil(Math.max(0,...sign.map(cells))*252)+36));
  const label=one(d.title),recipient=one(d.to).replace(/[：:]+$/,'');
  const long=body.reduce((n,[,s])=>n+cells(s),0)>380&&g.original;
  text(label,'title',{role:'title',size:14,bold:true,align:'center',line:436,tracking:-10,after:long?30:480,keep:true,together:true});
  if(recipient)text(recipient+'：','to',{align:'left',line,tracking:12,keep:true,together:true});
  function para(s,field,offset,opts={}){
   // Some readers drop the final punctuation when justifying a line on A4.
   text(s,field,{align:g.original?'both':'left',indent:2,tracking:10,before:88,offset,...opts});
  }
  let last='';
  for(const [field,raw] of body){
   let at=0;
   for(const s of lines(raw)){
    const index=raw.indexOf(s,at);at=index+s.length;last=s;
    para(s,field,index);
   }
  }
  if(items.length&&items[items.length-1].field==='decision')items[items.length-1].keep=true;
  if(one(d.closing)&&last!==one(d.closing))para(one(d.closing),'closing',null,{keep:true,together:true});
  const list=lines(d.attachments);
  list.forEach((s,i)=>para((i?'':'附件：')+(list.length>1?(i+1)+'、':'')+s.replace(/^附件[：:]\s*/,''),'attachments',null,{keep:i===list.length-1}));
  if(one(d.contact))para('联系方式：'+one(d.contact),'contact',null,{keep:true});
  // Use one centered paragraph and line breaks. Manual first-line indents drift when the project or date changes.
  if(sign.length){
   const height=items.reduce((sum,p)=>{
    const cap=g.width/(p.size*20+(p.tracking||0));
    return sum+p.before+p.after+p.line*Math.ceil((cells(p.text)+p.indent)/cap);
   },0);
   const free=g.h-g.printTop-g.safeBottom-height-550*sign.length;
   const gap=Math.max(0,Math.min(g.original?2800:3440,free-560));
   text(sign.join('\n'),'issuer',{role:'signature',align:'center',left:g.width-width,line:550,tracking:12,before:gap,together:true});
  }
 }
 function splitNumber(code,dept,project){
  const prefix=dept+project;
  if(!code.startsWith(prefix))return null;
  return /^\[(\d{4}|____)\](\d{3}|___)号$/.exec(code.slice(prefix.length));
 }
 const serialKey=s=>s.replace(/\s+/g,'').replace(/[【〔［]/g,'[').replace(/[】〕］]/g,']');
 function filenameWarning(name,code){
  const match=/公文[-_ ]*(\d{1,3})(?!\d)/.exec(name),seq=/\](\d{1,3})号$/.exec(serialKey(code));
  return match&&seq&&+match[1]!==+seq[1]?'文件名序号与请示页眉文号不一致，请核对登记。':'';
 }
 function notes(d,filename=''){
  const no=number(d),warning=filenameWarning(filename,no),all=[d.body,d.request.terms,d.request.decision].join('\n');
  const year=/\[(\d{4})\]/.exec(serialKey(no));
  const issues=warning?[warning]:[];
  if(/_{3,}/.test(no))issues.push('文号留空，发文前请核对登记。');
  if(year&&d.date&&year[1]!==d.date.slice(0,4))issues.push('文号年份与落款年份不同，请核对。');
  if(/(该项|本项目|本合同|申请)\1/.test(all))issues.push('正文中有连续重复用词，请核对。');
  if((all.match(/[（(]/g)||[]).length!==(all.match(/[）)]/g)||[]).length)issues.push('正文中括号未成对，请核对。');
  if(/附件|附表/.test(all)||d.attachments.trim())issues.push('请另附对应文件，本稿只列附件名称。');
  if(d.request.project.trim()&&d.title.trim()&&!d.title.includes(one(d.request.project)))issues.push('标题未包含当前项目简称，请核对。');
  return issues;
 }
 function parse(raw,d,code=''){
  const a=lines(raw),q=d.request;
  if(/[\]〕】］][\d_]+号$/.test(a[0])&&!code)code=a.shift();
  d.title=(a.shift()||'').replace(/^#\s+/,'');
  check(isTitle(d.title)&&a.length>=6&&/[：:]$/.test(a[0]),'请核对请示标题、主送、正文、落款和日期，或保留原稿编辑。');
  d.to=a.shift().replace(/[：:]+$/,'');
  const day=/^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/.exec(a[a.length-1]);
  d.date='';d.showDate=!!day;
  if(day){
   d.date=day[1]+'-'+day[2].padStart(2,'0')+'-'+day[3].padStart(2,'0');a.pop();
   check(dateOK(d.date),'请先核对原稿中的落款日期。');
  }
  const prefix=one(code).match(/^(.+)[\[〔【［](?:\d{4}|____)[\]〕】］][\d_]+号$/)?.[1];
  const knownUnit=/(?:服务中心|管理处|项目部|办公室)$/.test(a[a.length-1])&&/(?:分公司|部门|公司|事业部)$/.test(a[a.length-2]);
  check(a.length>=5&&(knownUnit||prefix?.startsWith(a[a.length-2])),
   '未识别公司、分公司和项目落款，请保留原稿编辑或补齐落款后粘贴。');
  const unit=a.pop();d.dept=a.pop();d.issuer=a.pop();
  q.project=unit.replace(/(?:客户服务中心|服务中心|管理处|项目部|办公室)$/,'');
  if(prefix&&prefix.startsWith(d.dept)&&prefix.length>d.dept.length)q.project=prefix.slice(d.dept.length);
  if(center(q)!==unit)q.center=unit;
  const match=splitNumber(code,d.dept,q.project);
  if(match){
   q.year=match[1]==='____'?'':match[1];
   q.serial=match[2]==='___'?'':match[2];
  }else d.number=one(code);
  for(const key of Object.keys(presets)){
   if((presets[key][0]&&d.title.endsWith(presets[key][0]))||key!=='其他事项'&&d.title.includes(key)){q.category=key;break}
  }
  if(/^联系方式[：:]/.test(a[a.length-1]))d.contact=a.pop().replace(/^联系方式[：:]\s*/,'');
  const attach=a.findIndex(s=>/^附件[：:]/.test(s));
  if(attach>=0)d.attachments=a.splice(attach).map((s,i)=>s.replace(/^附件[：:]\s*/,'').replace(new RegExp('^'+(i+1)+'、'),'')).join('\n');
  d.closing=/^(?:妥否|以上妥否|以上请示|特此请示|请予批示|敬请批示)/.test(a[a.length-1])?a.pop():'';
  check(a.length>=2,'请保留请示缘由和具体请示事项，分别换行。');
  d.body=a.shift();q.decision=a.pop();q.terms=a.join('\n');
  return d;
 }
 return {kind,blank,presets,isTitle,title,center,number,normalize,style,header,write,parse,serialKey,filenameWarning,notes};
})();
if(typeof module!=='undefined')module.exports=projectRequest;
