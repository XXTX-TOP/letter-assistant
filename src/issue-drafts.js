// One matter, three explicit audiences. Build a fresh draft by allowlist.
// Never copy hidden properties, recipients, marks, photos or a source draft.
const issueDrafts=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const presets=node?require('./template-preset.js'):templatePreset;
 const letter=node?require('./letter.js'):letterTools;
 const docs=node?require('./project.js'):projectDocs;
 const common=[
  ['project','项目名称',60],['topic','事项简称',80],['date','发文日期',10,'date']
 ];
 const modes={
  developer:{label:'致地产',kind:'工作联系函',tip:'写已核实的事实和影响，列出需协调的事项。仅凭个别点位不推断整个项目的情况。',fields:[
   ['recipient','收文单位',90],['facts','现场情况',3000,'area'],['impact','已确认的影响',1500,'area',true],
   ['request','请协调事项',2000,'area'],['due','书面反馈时限',80,'text',true],
   ['company','发文单位',70],['branch','分公司或部门',50,'text',true],
   ['stem','文号前缀',12],['seq','流水号（最多三位数字）',3,'text',true]
  ]},
  owners:{label:'致业主',kind:'对外通知',tip:'只使用下方公开信息。请核对范围及服务电话，避免写入具体住户或内部分工。',fields:[
   ['salutation','称呼',120],['scope','影响范围和时间',1500,'area'],
   ['action','业主配合事项',1800,'area'],['contact','公开联络方式',200],['center','署名单位',80]
  ]},
  team:{label:'内部安排',kind:'通知',tip:'内部版可沿用致地产的现场情况。人员、任务与汇总时间仅出现在内部版。',fields:[
   ['team','接收部门或人员',120],['facts','现场情况（与致地产共用）',3000,'area',true],
   ['tasks','人员和任务，每行一项',4500,'area'],['returnBy','汇总时间及反馈要求',400,'area'],
   ['group','署名部门',80]
  ]}
 };
 const list=mode=>[...common,...modes[mode].fields];
 function make(mode,input){
  if(!Object.prototype.hasOwnProperty.call(modes,mode))throw Error('请选择接收对象。');
  const v={};
  for(const [key,label,max,type,optional] of list(mode)){
   const raw=input[key];
   const s=typeof raw==='string'?(type==='area'?letter.clean(raw).trim():letter.one(raw)):'';
   if(!s&&!optional)throw Error('请填写'+label+'。');
   if(s.length>max)throw Error(label+'过长，请控制在 '+max+' 字以内。');
   if(/\{\{|\}\}/.test(s))throw Error('请将'+label+'中的模板标记换为实际内容。');
   v[key]=s;
  }
  if(!letter.dateOK(v.date))throw Error('请填写有效的发文日期。');
  const d=presets.fresh(modes[mode].kind);
  const punct=s=>!s||/[。！？；.!?]$/.test(s)?s:s+'。';
  const lines=items=>items.filter(Boolean).map(punct).join('\n');
  const topic=v.topic.startsWith(v.project)?v.topic:v.project+v.topic;
  d.date=v.date;
  if(mode==='developer'){
   if(!/^[0-9]{0,3}$/.test(v.seq))throw Error('请填写最多三位数字的流水号。');
   const deadline=v.due.replace(/[，。；,;]+$/,'').replace(/前$/,'');
   Object.assign(d,{template:'november',subject:'关于'+topic+'的函',to:v.recipient,org:v.company,branch:v.branch,stem:v.stem,seq:v.seq,
    body:lines([v.facts,v.impact,'请贵单位协调处理以下事项。\n'+v.request,
      deadline?'请于'+deadline+'前书面反馈办理情况':'']),closing:'特此函达。',signDate:v.date});
   return letter.validateDraft(d);
  }
  d.dept='';
  if(mode==='owners'){
   Object.assign(d,{title:'关于'+topic+'的通知',to:v.salutation,issuer:v.center,
    body:lines([v.scope,v.action,'如有疑问，请联系'+v.contact]),closing:'感谢您的理解与配合！'});
  }else{
   const work=v.tasks.split('\n').map(x=>x.trim()).filter(Boolean);
   const numbered=work.map((x,i)=>/^(?:\d+[.、．]|[一二三四五六七八九十]+、)/.test(x)?x:(i+1)+'、'+x);
   Object.assign(d,{title:'关于'+topic+'工作安排的通知',to:v.team,issuer:v.group,
    body:lines([v.facts,...numbered,v.returnBy])});
  }
  return docs.normalize(d,true);
 }
 function preview(d){
  const sign=d.version===1?[d.org,d.branch]:[d.issuer,d.dept];
  return [d.subject||d.title,d.version===1?letter.letterModel(d).no:'',d.to.replace(/[：:]+$/,'')+'：',d.body,d.closing,...sign,
   d.date.replace(/^(\d+)-0?(\d+)-0?(\d+)$/,'$1年$2月$3日')].filter(Boolean).join('\n');
 }
 return {make,preview,list,modes,common};
})();
if(typeof module!=='undefined')module.exports=issueDrafts;
