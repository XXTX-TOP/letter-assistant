// Local export ledger. Output, dispatch and verification are separate facts.
// Pure functions so CI and both desktop editions share the same test cases.
const dispatchRules=(()=>{
 const str=s=>typeof s==='string'?s.trim():'';
 const clip=(v,n=250)=>str(v).slice(0,n);
 const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
 const normalize=s=>str(s).normalize('NFKC').replace(/\s+/g,'').toLowerCase();
 const {projectKey,roomKey:unit,uncertainRoom}=typeof module!=='undefined'?require('./letter.js'):letterTools;
 function day(s){
  const v=String(s||'');
  if(!/^\d{4}-\d\d-\d\d$/.test(v))return false;
  const date=new Date(v+'T12:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().slice(0,10)===v;
 }
 function local(at=new Date()){
  return new Date(at.getTime()-at.getTimezoneOffset()*60000).toISOString().slice(0,16);
 }
 function dateHint(text){
  const m=/^(\d{4})[年./-](\d{1,2})[月./-](\d{1,2})日?(?:前)?$/.exec(str(text));
  const stamp=m&&[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-');
  return day(stamp)?stamp:'';
 }
 function explicitProject(d){
  return clip(d.daily?.project||d.job?.project||d.sheet?.project||d.request?.project||d.contract?.project,100);
 }
 function extract(d={},m={},name=''){
  const q=d.sheet||{},r=d.rect||{};
  const issuer=clip(q.issuer||d.issuer||d.org),room=clip(r.room||q.room,80);
  const title=clip(m.subject||d.title||d.subject||q.headline||name.replace(/\.[^.]+$/,'')||d.kind||'原稿',300);
  const matches=[...new Set([issuer,title,d.dept,q.salutation].flatMap(x=>str(x).match(/紫境雅苑|融泽府|紫樾府/g)||[]))];
  const explicit=explicitProject(d);
  const project=explicit||(matches.length&&new Set(matches.map(projectKey)).size===1?matches[0]:'');
  const num=clip(m.no||d.number||q.number||r.serial||d.request?.serial,140);
  const interview=d.kind==='约谈记录表';
  const assessment=d.kind==='考核单'||d.kind==='警告通知书';
  const date=interview||assessment?q.day:d.showDate===false?'':d.date;
  return {kind:clip(d.kind||m.publicKind||m.sheetKind||(d.org?'工作联系函':'Word 原稿'),100),
   title,number:num.includes('_')?'':num,project,room,issuer:interview?clip(q.organizer):issuer,recipient:clip(assessment?q.employee:interview?q.target:d.to||q.salutation),
   date:day(date)?date:'',due:dateHint(interview?q.feedbackBy:r.due),requirement:clip(interview?q.feedback:r.actions||r.caseName||d.reason,600),limit:clip(interview?q.feedbackBy:r.due)};
 }
 // Compare only facts present in the saved draft. Inferred project names,
 // output numbers and signature dates are not reliable pairing evidence.
 function snapshotFacts(d,project){
  if(!project)return {kind:'工作联系函',project:'',room:'',recipient:clip(d.to)};
  const {kind,room,recipient}=extract(d);
  return {kind,project:explicitProject(d),room,recipient};
 }
 // A name may start with a floor like -1层. Only whole-field placeholders are missing.
 const missingName=value=>!value||/^(?:[-_—–]+|待核(?:实)?|待定|未知|未确认|待确认)$/.test(value);
 const compatible=(a,b)=>a===b||missingName(a)||missingName(b);
 // Preserve a signed floor before roomKey collapses adjacent separators.
 const snapshotRoom=s=>unit(normalize(s)
  .replace(/(^|栋|幢|号楼|单元|[-#~—])[-−](?=[\d一二三四五六七八九十]+[层楼])/g,'$1负')
  .replace(/(^|栋|幢|号楼|单元|[-#~—])(负?)([一二三四五六七八九])(?=[层楼])/g,
   (_,prefix,sign,n)=>prefix+sign+'〇一二三四五六七八九'.indexOf(n))
  .replace(/([\d一二三四五六七八九十])[层楼]/g,'$1层')
  .replace(/层(?=[^-])/g,'层-'));
 const floorPart=v=>/^负?[\d一二三四五六七八九十]+层$/.test(v);
 // A level adds a field, never a slot in place of a known unit. Keep leading
 // zeroes. Unrecognised layouts may match exactly but cannot use a wildcard.
 function addressFields(tokens,source){
  const level=tokens.findIndex(floorPart);
  if(level>=0&&(level<tokens.length-2||tokens.slice(level+1).some(floorPart)))return null;
  const prefix=tokens.slice(0,level<0?-1:level);
  if(prefix.length>2)return null;
  const unitOnly=prefix.length===1&&normalize(source).includes('单元');
  return [unitOnly?'':prefix[0],unitOnly?prefix[0]:prefix[1],level<0?'':tokens[level],
   tokens[level<0?tokens.length-1:level+1]];
 }
 function checkSnapshot(first,facts){
  const error='可编辑文稿与首次归档的文种、项目、房号或收文方不符，请保留原文件并核对备份。';
  ensure(first&&first.kind===facts.kind,error);
  const project=projectKey(first.project);
  ensure(compatible(project,projectKey(facts.project))&&compatible(normalize(first.recipient),normalize(facts.recipient)),error);
  const room=snapshotRoom(first.room),draftRoom=snapshotRoom(facts.room);
  if(room!==draftRoom){
   const a=room.split('-'),b=draftRoom.split('-');
   ensure(a.some(missingName)||b.some(missingName),error);
   const left=addressFields(a,first.room),right=addressFields(b,facts.room);
   ensure(left&&right&&left.every((v,i)=>compatible(v,right[i])),error);
  }
  // Transient evidence for other registrations of this exact household draft.
  return !missingName(project)&&!draftRoom.split('-').some(missingName)?project:'';
 }
 function identity(meta){
  return JSON.stringify([meta.kind,projectKey(meta.project),unit(meta.room),normalize(meta.number),
   normalize(meta.title),normalize(meta.issuer),normalize(meta.recipient),meta.date]);
 }
 const modes={generated:'已生成',saved:'已保存',copied:'已复制',manual:'已补录'};
 const actionLabels={dispatch:'登记发出',delivered:'送达',received:'签收',follow:'催办',reply:'已回复',
  inspect:'申请复查',failed:'复查未通过',rework:'返修中',passed:'复查通过',close:'销项',reopen:'复发',
  withdraw:'撤回',correct:'更正登记',memo:'补充记录'};
 // A form filled in Word is a self-contained DOCX, just like a
 // revision. Neither has a desktop draft or detached photo references.
 const wordCopies=Object.freeze(['Word 修订稿','Word 填报件']);
 const isWordCopy=r=>wordCopies.includes(r.output);
 const isRect=r=>/整改(?:通知|告知书|温馨提示)/.test(r.kind);
 function actions(r){
  const keys=['memo','correct'];
  if(!r.sent)return (r.withdrawn?[]:['dispatch']).concat(keys);
  if(r.closed)return ['reopen',...keys];
  if(!r.delivered&&!r.received)keys.unshift('delivered');
  if(!r.received)keys.unshift('received');
  const next=[];
  if(isRect(r)){
   if(r.step==='passed')next.push('close');
   if(r.step==='failed'||r.step==='reopen')next.push('rework');
   if(r.step!=='inspect')next.push('inspect');
   next.push('failed','passed');
  }
  return [...next,'follow','reply',...keys,'withdraw'];
 }
 function state(r){
  if(r.withdrawn)return '已撤回';
  if(!r.sent)return modes[r.mode];
  if(r.closed)return '已销项';
  if(isRect(r)&&r.step)return ({failed:'待返修',rework:'返修中',inspect:'待复查',passed:'复查通过',reopen:'已复发'})[r.step]||'待跟进';
  if(r.replied)return '已回复';
  return r.received?'已签收':r.delivered?'已送达':'已发出';
 }
 function pending(r){return !!r.sent&&!r.withdrawn&&(isRect(r)?!r.closed:!r.replied)}
 function overdue(r,day){return !!(pending(r)&&r.due&&r.due<day)}
 // Derive the work list from recorded facts only. Do not extend the
 // persisted summary: older archives replay it and compare every field.
 const periods=Object.freeze({late:'已逾期',today:'今天到期',soon:'未来7天',missing:'缺少期限',later:'7天以后'});
 function period(r,today){
  if(!pending(r))return '';
  if(!r.due)return 'missing';
  if(r.due<today)return 'late';
  if(r.due===today)return 'today';
  // Date-only ISO strings are UTC midnight, independent of DST transitions.
  return Date.parse(r.due)-Date.parse(today)<=7*86400000?'soon':'later';
 }
 function followList(rows,today,selected=''){
  const buckets={late:[],today:[],soon:[],missing:[],later:[]};
  for(const r of rows){
   const key=period(r,today);
   if(key)buckets[key].push(r);
  }
  const items=[],counts={};
  for(const [key,group] of Object.entries(buckets)){
   counts[key]=group.length;
   if(selected&&key!==selected)continue;
   if(key!=='today'&&key!=='missing')group.sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:0);
   for(const r of group)items.push(r);
  }
  return {items,counts};
 }
 const limits={project:100,room:80,title:300,number:140,recipient:250,channel:100,actor:80,
   proof:800,note:1200,requirement:600,due:10,when:16,action:20};
 function event(r,source,now=local()){
  ensure(source&&typeof source==='object'&&actions(r).includes(source.action),'该记录状态已变化，请重新选择操作。');
  const e={};
  for(const [k,max] of Object.entries(limits)){
   if(!Object.hasOwnProperty.call(source,k))continue;
   const text=str(source[k]);
   ensure(text.length<=max,'填写内容过长，请精简或填写凭据的存放位置。');
   e[k]=text;
  }
  ensure(e.when&&day(e.when.slice(0,10))&&/T([01]\d|2[0-3]):[0-5]\d$/.test(e.when),'请填写实际日期和时间。');
  ensure(e.when<=now,'不能将未来的计划登记为已经发生。');
  ensure(!e.due||day(e.due),'请核对跟进期限。');
  ensure(e.actor,'请填写经办人。');
  if(e.action==='dispatch')ensure(e.recipient&&e.channel,'请填写实际接收方和发出渠道。');
  if(['correct','memo'].includes(e.action))ensure(e.note,'请说明补充内容或更正原因。');
  if(['dispatch','withdraw','delivered','received','reply','failed','passed','close','reopen'].includes(e.action))
   ensure(e.proof,'请填写对应依据，例如回执、签收单或复查记录的位置。');
  if(e.action==='correct'&&'title' in e)ensure(e.title,'标题不能为空。');
  if(e.action==='close')ensure(r.step==='passed','尚未登记复查通过，不能销项。');
  if(['failed','passed','rework','inspect','reopen','close'].includes(e.action)&&r.stepTime)
   ensure(e.when>=r.stepTime,'本次时间早于上一项整改记录，请核对。');
  if(r.sent&&e.action!=='correct'&&e.action!=='memo')ensure(e.when>=r.sent,'请核对发出时间和本次时间。');
  return e;
 }
 function reduce(record,e){
  const r={...record,events:(record.events||0)+1,last:e.action,latest:e.when};
  switch(e.action){
   case 'dispatch':r.sent=e.when;r.channel=e.channel;r.recipient=e.recipient;r.sender=e.actor;break;
   case 'delivered':r.delivered=e.when;break;
   case 'received':r.received=e.when;break;
   case 'reply':r.replied=e.when;break;
   case 'follow':r.reminders=(r.reminders||0)+1;break;
   case 'failed':case 'rework':case 'passed':case 'inspect':
    r.step=e.action;r.stepTime=e.when;break;
   case 'close':r.closed=e.when;r.stepTime=e.when;break;
   case 'reopen':r.closed='';r.step='reopen';r.stepTime=e.when;r.returns=(r.returns||0)+1;break;
   case 'withdraw':r.withdrawn=e.when;r.sent='';break;
   case 'correct':
    for(const key of ['project','room','title','number','recipient','channel'])if(key in e)r[key]=e[key];
    break;
  }
  if(['correct','dispatch','follow','failed','reopen','rework'].includes(e.action)){
   for(const key of ['due','requirement'])if(key in e)r[key]=e[key];
  }
  return r;
 }
 function inScope(r,scope,now){
  switch(scope){
   case 'letters':return r.kind==='工作联系函';
   case 'rect':return isRect(r);
   case 'pending':return pending(r);
   case 'late':return overdue(r,now);
   case 'notice':return /通知|公告|提示|播报/.test(r.kind)&&!isRect(r);
   default:return true;
  }
 }
 function keys(r,cache){
  let words=cache?.get(r);
  if(!words){
   words={project:projectKey(r.project),room:unit(r.room)};
   cache?.set(r,words);
  }
  return words;
 }
 // One immutable ledger refresh owns the keys and cross-version indexes.
 function catalog(rows){
  const words=new WeakMap(),versions=new Map(),numbers=new Map();
  for(const r of rows){
   if(!versions.has(r.family))versions.set(r.family,[]);
   versions.get(r.family).push(r);
   const number=normalize(r.number);
   if(!number||/^_+$/.test(number))continue;
   if(!numbers.has(r.kind))numbers.set(r.kind,new Map());
   const num=numbers.get(r.kind);
   if(!num.has(number))num.set(number,r.family);
   else if(num.get(number)!==r.family)num.set(number,null);
  }
  return {
   list:(filters,today)=>list(rows,filters,today,words),
   stats:(filtered,today)=>stats(filtered,today,words),
   versions:r=>versions.get(r.family)||[],
   duplicate:r=>!!r.number&&numbers.get(r.kind)?.get(normalize(r.number))===null
  };
 }
 // Match a whole normalized address. A trailing separator selects all
 // rooms in one building/unit. Never let 5-704 select 15-704 or 5-7041.
 function roomMatches(room,query){
  if(query.endsWith('-'))return room.startsWith(query);
  if(query.includes('-'))return room===query;
  return room===query||room.startsWith(query+'-')||room.endsWith('-'+query);
 }
 function list(rows,f={},now=local().slice(0,10),cache){
  const q=projectKey(f.q),p=projectKey(f.project),u=unit(f.room),sender=normalize(f.sender);
  return rows.filter(r=>{
   if(f.kind&&r.kind!==f.kind||f.rect&&!isRect(r)||!inScope(r,f.scope,now))return false;
   if(sender&&normalize(r.sender)!==sender)return false;
   const when=(f.by==='dispatch'?r.sent:f.by==='due'?r.due:r.created)?.slice(0,10);
   // A blank deadline still belongs in the list until an actual date range is specified.
   if(!when&&(f.by!=='due'||f.from||f.to))return false;
   if(f.from&&when<f.from||f.to&&when>f.to)return false;
   if(f.state){
    const ok=f.state==='逾期'?overdue(r,now):f.state==='待跟进'?pending(r):f.state==='有发出记录'?!!r.sent:
     f.state==='有签收记录'?!!r.received:f.state==='有回复记录'?!!r.replied:
     f.state==='未登记签收'?r.sent&&!r.withdrawn&&!r.received:f.state==='未登记回复'?r.sent&&!r.withdrawn&&!r.replied:
     f.state==='未发出'?!r.sent&&!r.withdrawn:state(r)===f.state;
    if(!ok)return false;
   }
   if(!q&&!p&&!u)return true;
   const index=keys(r,cache);
   // A project filter also scopes the backup of snapshots and photos.
   // Keep partial matches in the independent keyword search only.
   if(p&&index.project!==p||u&&!roomMatches(index.room,u))return false;
   if(!q)return true;
   if(!index.text)index.text=[r.title,r.number,r.project,r.kind,r.room,r.recipient,r.channel,r.issuer,r.name,r.sender,r.sha].map(projectKey);
   return index.text.some(x=>x.includes(q));
  });
 }
 function stats(rows,now=local().slice(0,10),cache){
  const households=new Set(),families=new Set();
  let output=0,sent=0,past=0,closed=0,unknown=0,waiting=0;
  for(const r of rows){
   if(r.mode!=='manual'){output++;families.add(r.family)}
   if(!r.sent||r.withdrawn)continue;
   sent++;if(overdue(r,now))past++;if(pending(r))waiting++;
   if(isRect(r)){
    if(r.closed)closed++;
    const word=keys(r,cache);
    if(word.project&&!/^(?:[-_]+|待核(?:实)?|待定|未知|未确认)$/.test(word.project)&&!uncertainRoom(word.room)){
     if(!word.house)word.house=JSON.stringify([word.project,word.room]);
     households.add(word.house);
    }
    else unknown++;
   }
  }
  return {output,families:families.size,sent,households:households.size,unknown,past,closed,waiting};
 }
 function csv(rows,now=local().slice(0,10)){
  const lines=[['归档时间','类型','项目','房号','编号','标题','版本','成品','状态','发出时间','渠道','跟进期限','逾期','销项时间','文件 SHA-256']];
  for(const r of rows)lines.push([r.created,r.kind,r.project,r.room,r.number,r.title,r.version,r.output,state(r),r.sent,r.channel,r.due,overdue(r,now)?'是':'',r.closed,r.sha]);
  return encodeCsv(lines);
 }
 function followCsv(rows,today){
  const lines=[['统计日','期限分组','跟进期限','文种','项目','房号','编号','版本','当前状态','发出时间','签收时间','回复时间','催办次数']];
  for(const r of rows){
   const key=period(r,today);
   if(key)lines.push([today,periods[key],r.due,r.kind,r.project,r.room,r.number,r.version,state(r),r.sent,r.received,r.replied,r.reminders||0]);
  }
  return encodeCsv(lines);
 }
 function encodeCsv(lines){
  return '\ufeff'+lines.map(row=>row.map(value=>{
   let s=String(value??'').replace(/[\r\n\t\0]/g,' ');
   if(/^[=+\-@]/.test(s.normalize('NFKC').trimStart()))s="'"+s;
   return '"'+s.replace(/"/g,'""')+'"';
  }).join(',')).join('\r\n')+'\r\n';
 }
 return {str,clip,ensure,day,local,extract,snapshotFacts,checkSnapshot,identity,modes,actionLabels,wordCopies,isWordCopy,isRect,actions,state,pending,overdue,event,reduce,list,stats,csv,periods,period,followList,followCsv,projectKey,numberKey:normalize,unit,catalog};
})();
if(typeof module!=='undefined')module.exports=dispatchRules;
