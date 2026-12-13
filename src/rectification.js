// A notice is project-specific. Do not infer an inspection result, deadline, service or liability.
const rectification=(()=>{
 const {one,clean,lines,dateOK}=typeof module!=='undefined'?require('./letter.js'):letterTools;
 const kind='整改通知书',titles=['装修整改通知书','装修渗漏整改通知书','装修违规整改温馨提示',kind];
 const schema={room:40,serial:8,phone:40,basis:3000,actions:10000,reply:250,due:250,review:3000,late:1600,service:1600,handDate:42};
 const extra=['basis','actions','reply','due','review','late','service'];
 const blank=()=>({room:'',serial:'',phone:'',basis:'',actions:'',reply:'',due:'',review:'',late:'',service:'',
  handDate:'______年____月____日',seal:true,receipt:'single',log:false,mode:'fields'});
 const isTitle=s=>s.length<=120&&/整改(?:通知书|温馨提示)(?:[（(][^）)]{1,70}[）)])?$/.test(one(s));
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
   if(!['basis','actions','review','late','service'].includes(k))check(!r[k].includes('\n'),'请使用单行内容 '+k);
  }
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
  d.closing=/^特此通知[。！!]?$/u.test(a[a.length-1])?a.pop():'';
  r.mode='whole';d.body=a.join('\n');
  check(d.body.trim(),'未识别到完整正文。');
  return d;
 }
 return {kind,titles,blank,schema,extra,normalize,unit,isTitle,label,number,sections,receipt,parse,notes,serialKey};
})();
if(typeof module!=='undefined')module.exports=rectification;
