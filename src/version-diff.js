// Read-only comparison of verified archive snapshots or user-selected drafts.
// Never expose raw field paths, image data or values from external files.
const archiveVersionDiff=(()=>{
 const R=typeof module!=='undefined'&&module.exports?require('./register.js'):dispatchRules;
 const key=R.numberKey,hidden='敏感或编码内容已隐藏';
 const known=s=>!!s&&!/(?:^|-)(?:_+|待核(?:实)?|未知|待定|未确认)(?:-|$)|^[-_]+$|-$/.test(s);
 const same=(a,b)=>!!key(a)&&key(a)===key(b);
 function relation(a,b){
  if(!a?.id||!b?.id||a.id===b.id||!a.sha||!b.sha||a.mode==='manual'||b.mode==='manual'||a.kind!==b.kind)return '';
  const project=R.projectKey(a.project),room=R.unit(a.room);
  if(project!==R.projectKey(b.project)||room!==R.unit(b.room))return '';
  const family=a.family&&a.family===b.family;
  // A live dispatch row may name the receiving agent. Compare the immutable
  // recipients again when the user opens a pair, including older families.
  if(key(a.recipient)&&key(b.recipient)&&!same(a.recipient,b.recipient)&&
   (!family||!a.events&&!b.events))return '';
  if(family)return 'family';
  // Date and number are part of the archive identity. A separate family
  // is only a suggestion, never an inferred merge or a dispatch event.
  if((room&&(!known(room)||!known(project)))||(project&&!known(project)))return '';
  const title=same(a.title,b.title);
  if(!project)return title&&same(a.issuer,b.issuer)&&same(a.recipient,b.recipient)?'possible':'';
  const daily=a.kind==='户内整改日报'&&[a,b].every(r=>R.projectKey(r.title).replace(/[|｜]\d+月\d+日户内整改进度汇报$/,'')===project);
  return title||daily||same(a.number,b.number)?'possible':'';
 }
 function excerpt(value,offset=0){
  if(value===undefined)return '未设置';
  if(value===''||value===null)return '空白';
  if(typeof value==='boolean')return value?'是':'否';
  const s=String(value);
  if(/data:|base64|密[码钥]|口令|私钥|令牌|授权码|access[_-]?key|api[_-]?key|pass(?:word|phrase)|secret|token|bearer\s|private.key|凭据|\b(?:key|pwd|auth(?:orization)?)\b\s*[:=]|(?:sk|ghp)[_-][\w-]{8}|[a-z0-9+/_=-]{32,}/i.test(s))return hidden;
  const start=Math.max(0,offset-32),end=start+120;
  return (start?'…':'')+s.slice(start,end)+(end<s.length?'…':'');
 }
 const labels={
  date:'发文日期',signDate:'落款日期',handDate:'手填日期',issued:'发布日期',month:'月',day:'日',
  subject:'主题',title:'标题',to:'主送',org:'发文单位',issuer:'署名单位',recipient:'收文方',dept:'部门',branch:'分公司',
  stem:'编号前缀',serial:'流水号',seq:'流水号',number:'文号',numberYear:'编号年份',numberMonth:'编号月份',recordCode:'表单编号',
  contact:'联系方式',agent:'经办人',receiver:'收文人',level:'紧急程度',salute:'称谓',salutation:'称呼',
  body:'正文',closing:'结语',afterTable:'表后内容',attachment:'附件',attachments:'附件',caption:'图注',
  branding:'显示页眉标识',masthead:'版头',effective:'生效日期',venue:'地点',attendees:'参会人',scope:'范围',period:'时间安排',
  drawing:'图纸名称',trade:'专业',place:'点位',problem:'问题',advice:'建议',room:'房号',project:'项目',
  description:'说明',name:'名称',label:'事项',total:'累计',closed:'销项',added:'新增',passed:'通过',pending:'未完成内容',count:'数量',
  urgentTotal:'加急问题',urgentClosed:'加急销项',homes:'涉及户数',full:'整户销项',company:'单位',reason:'原因',request:'协调事项',
  due:'期限',actions:'整改要求',summary:'概况',progress:'进展',remarks:'备注',phone:'电话',pageStyle:'页码',
  returned:'返单数量',checked:'现场复查',failed:'退回返修',waiting:'待复查',rework:'待返修',urgentToday:'加急今日销项',
  urgentFull:'加急整户销项',urgentHomes:'加急户数',soldTotal:'已售累计',soldClosed:'已售销项',unsoldTotal:'未售累计',unsoldClosed:'未售销项',
  range:'范围',position:'位置',basis:'依据',review:'复查',dueMonth:'反馈月',dueDay:'反馈日',dueHour:'反馈时限',terms:'费用及条件',
  headline:'标题',intro:'引言',site:'范围',schedule:'时间安排',theme:'主题',host:'主持人',recorder:'记录人',tableTitle:'表格名称',
  footerMode:'页脚',template:'模板',size:'字号',family:'字体',leading:'行距',indent:'缩进',embed:'嵌入字体'
 };
 const areas={blocks:'附页',rows:'表格',headers:'表头',rect:'整改',job:'维改',sheet:'表单',request:'请示',daily:'日报',
  firms:'协调单位',issues:'问题',workRates:'单位工种',trades:'专业',urgentUnits:'加急户',contract:'合同',entries:'明细'};
 const dates=new Set(['date','signDate','rect.handDate','sheet.issued','sheet.day','daily.day','daily.month']);
 const own=(obj,k)=>Object.prototype.hasOwnProperty.call(obj,k);
 const object=x=>x!==null&&typeof x==='object';
 function equal(a,b){
  if(a===b)return true;
  if(!object(a)||!object(b)||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>own(b,k)&&equal(a[k],b[k]));
 }
 function compare(a,b,left,right){
  if(!relation(a,b))throw Error('无法比较，请选择同一事项的两份归档成品。');
  return differences(left,right,{a,b});
 }
 function compareDrafts(before,after){
  if(!before?.raw||!after?.raw||!before.kind||before.kind!==after.kind)throw Error('请选择同一文种的两份草稿。');
  return differences(before.raw,after.raw,null,before.number!==after.number);
 }
 function differences(left,right,archive,derivedNumber=false){
  const missing=!left||!right,groups={},changes=[];
  let count=0,changedDate=false,uncertainDate=false;
  function add(group,name,x,y,show=true){
   count++;groups[group]=(groups[group]||0)+1;
   if(changes.length>=100)return;
   const action=x===undefined?'新增':y===undefined?'移除':'更改';
   const item={group,name,action};
   if(show&&!object(x)&&!object(y)){
    let at=0;
    if(typeof x==='string'&&typeof y==='string')while(at<x.length&&x[at]===y[at])at++;
    if(archive){
     item.before=excerpt(x,at);item.after=excerpt(y,at);
     if(item.before===hidden||item.after===hidden)item.before=item.after=hidden;
    }
    if(group==='正文')item.line=String(x??'').slice(0,at).split('\n').length;
   }
   changes.push(item);
  }
  function visit(x,y,path){
   if(x===y)return;
   const k=path.at(-1),full=path.join('.'),parent=path.at(-2);
   const where=path.slice(0,-1).map(s=>own(areas,s)?areas[s]:/^\d+$/.test(s)?'第 '+(+s+1)+' 项':'').filter(Boolean).join(' · ');
   if(parent==='pics'||parent==='photos'){
    if(!equal(x,y))add('图片',[where,'第 '+(+k+1)+' 张'].filter(Boolean).join(' · '),x,y,false);
    return;
   }
   if(parent==='noticeLogos'||k==='typography'||k==='marks'||k==='previous'){
    if(!equal(x,y))add(parent==='noticeLogos'?'页眉':k==='previous'?'字段':'格式',
     parent==='noticeLogos'?(k==='left'?'左侧标识':'右侧标识'):k==='previous'?'上日关联数据':k==='marks'?'局部文字格式':'排版设置',x,y,false);
    return;
   }
   if(object(x)||object(y)){
    if((x===undefined||object(x))&&(y===undefined||object(y))&&
      (x===undefined||y===undefined||Array.isArray(x)===Array.isArray(y))){
     const keys=new Set([...Object.keys(x||{}),...Object.keys(y||{})]);
     if(keys.size){
      for(const s of keys)visit(x&&own(x,s)?x[s]:undefined,y&&own(y,s)?y[s]:undefined,[...path,s]);
      return;
     }
     if(x!==undefined&&y!==undefined)return;
    }
   }
   const group=dates.has(full)&&!path.some(s=>s.includes('.'))?'日期':['number','numberYear','numberMonth','seq','stem','serial','recordCode'].includes(k)?'编号':
    ['body','closing','afterTable','attachment','attachments','problem','advice'].includes(k)?'正文':k==='caption'?'图注':
    ['branding','masthead','effective','org','branch'].includes(k)?'页眉':
    ['template','pageStyle','footerMode','family','size','leading','indent','embed'].includes(k)?'格式':'字段';
   if(group==='日期'){
    if(x!==undefined&&y!==undefined)changedDate=true;
    if(!archive&&![x,y].every(v=>full==='daily.day'||full==='daily.month'?
     /^\d{1,2}$/.test(String(v))&&+v>=1&&+v<=(full==='daily.day'?31:12):typeof v==='string'&&R.day(v)))uncertainDate=true;
   }
   const cell=['rows','headers'].includes(path[0])&&/^\d+$/.test(k);
   const known=own(labels,k)||cell;
   const label=cell?'第 '+(+k+1)+' 列':known?labels[k]:own(areas,k)?areas[k]:'其他内容';
   const name=[where,label].filter(Boolean).join(' · ');
   add(group,name,x,y,known&&!path.some(s=>/password|secret|token|key|url|credential|密钥/i.test(s)));
  }
  if(!missing)visit(left,right,[]);
  if(!archive){
   if(derivedNumber&&!groups['编号'])add('编号','联动生成的文号',null,null,false);
   return {count,groups,changes,onlyDate:changedDate&&!uncertainDate&&count===groups['日期']};
  }
  const {a,b}=archive;
  // Also compare the effective output number, which can change when the
  // issue date changes even if there is no user-entered number.
  for(const k of ['date','number','title','issuer','recipient','project','room']){
   if(a[k]===b[k])continue;
   const source=k==='recipient'?'to':k;
   if(!missing&&left[source]===a[k]&&right[source]===b[k])continue;
   add(k==='date'?'日期':k==='number'?'编号':'字段','归档'+labels[k],a[k],b[k]);
  }
  const onlyDate=!missing&&changedDate&&a.output===b.output&&count===groups['日期'];
  return {missing,onlyDate,count,groups,changes,sameFile:a.sha===b.sha};
 }
 return {relation,compare,compareDrafts,excerpt};
})();
if(typeof module!=='undefined')module.exports=archiveVersionDiff;
