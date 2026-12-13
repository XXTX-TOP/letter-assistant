// One source of wording for the editable report, clipboard, Word and print preview.
// A blank string is unknown. In particular it must never enter an arithmetic sum as zero.
const dailyReport=(()=>{
 const {clean,dateOK}=typeof module!=='undefined'&&module.exports?require('./letter.js'):letterTools;
 const kind='户内整改日报',suffix='户内整改进度汇报';
 const sections=[
  ['一、总体整改进度',{
   homes:'累计涉及户数',total:'累计问题',closed:'累计正式销项',open:'尚未销项',rate:'销项率',full:'整户销项',partial:'未整户销项'
  },'户内问题累计涉及{homes}户、{total}条，累计正式销项{closed}条，尚未销项{open}条，销项率{rate}。按户统计，已整户销项{full}户，未整户销项{partial}户。'],
  ['二、今日整改及复查',{
   added:'新增问题',returnedFirms:'返单单位',returned:'返单数量',checked:'现场复查',passed:'通过并销项',failed:'退回返修'
  },'今日新增问题{added}条，收到{returnedFirms}家施工单位返单，共{returned}条。物业现场复查{checked}条，其中通过并销项{passed}条，未通过退回返修{failed}条。'],
  ['三、未销项问题分布',{
   unassigned:'未安排整改',assigned:'已安排未返单',waiting:'已返单待复查',rework:'未通过待返修'
  },'尚未销项的事项中，未安排整改{unassigned}条，已安排但未返单{assigned}条，已返单待复查{waiting}条，复查未通过待返修{rework}条。按每条问题的当前状态统计，不重复计入。'],
  ['四、加急整改进度',{
   urgentHomes:'加急涉及户数',urgentTotal:'加急问题',urgentClosed:'累计正式销项',urgentOpen:'尚未销项',urgentToday:'今日销项',affected:'仍受影响户数'
  },'加急整改涉及{urgentHomes}户、{urgentTotal}条，累计正式销项{urgentClosed}条，尚未销项{urgentOpen}条，其中今日销项{urgentToday}条。目前仍有{affected}户因整改影响收房、装修或入住。加急事项已计入总体数据，不另行累加。'],
  ['五、需地产协调的施工单位及原因',{},''],
  ['六、下一步安排',{plan:'计划跟进整改',planCheck:'计划现场复查'},
   '下一工作日计划跟进整改{plan}条、现场复查{planCheck}条。请施工单位负责人及地产专业工程师签字返单，物业按原点位复查，通过后销项，并向业主反馈进度。']
 ];
 const labels=Object.assign({},...sections.map(s=>s[1]));
 const summary='涉及户数：{homes}户；问题合计：{total}条。',due='需反馈时间：{dueMonth}月{dueDay}日{dueHour}时前。';
 const noFirms='今日无须地产协调。';
 const issue=()=>({label:'',count:''});
 const firm=()=>({name:'',range:'',issues:[issue(),issue()],homes:'',total:'',reason:'',request:'',dueMonth:'',dueDay:'',dueHour:''});
 const balances=[
  ['open','total','closed','sourceOpen','未销项条数'],
  ['partial','homes','full','sourcePartial','未整户销项户数'],
  ['urgentOpen','urgentTotal','urgentClosed','sourceUrgentOpen','加急未销项条数']
 ];
 const blank=()=>({previous:null,sourceOpen:'',sourcePartial:'',sourceUrgentOpen:'',project:'紫境雅苑一期',month:'',day:'',...Object.fromEntries(Object.keys(labels).map(k=>[k,''])),sourceRate:'',firms:[firm()]});
 const limits={project:48,name:100,range:400,label:120,reason:1000,request:1000,month:2,day:2,dueMonth:2,dueDay:2,dueHour:2};
 const digits=v=>v.replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/．/g,'.');
 function valid(k,v){
  if(v==='')return true;
  return /^\d+$/.test(v)&&v.length<=(limits[k]||8);
 }
 function check(ok,message){if(!ok)throw Error(message)}
 function normalize(d){
  check(d.layout==='report'&&d.standard==='company'&&!d.rows.length&&!d.showDate&&!d.date&&
   ![d.body,d.to,d.number,d.closing,d.issuer,d.dept,d.contact,d.scope,d.period,d.afterTable,d.attachments,d.masthead].some(Boolean),
   '户内整改日报请使用专用字段，日期只填月、日。');
  function row(source,defaults){
   check(source&&typeof source==='object'&&!Array.isArray(source)&&
    Object.keys(source).every(k=>Object.prototype.hasOwnProperty.call(defaults,k)),'日报含无法识别的字段。');
   for(const k of Object.keys(defaults)){
    const v=source[k]===undefined?defaults[k]:source[k];
    if(k==='rate')continue; // Always recompute from the two counts, including when reopening JSON.
    if(k==='previous'){
     if(v===null)continue;
     check(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(part=>['date','project',...previousKeys].includes(part)),'上日记录字段无效。');
     plusDay(v.date);
     const old=row({project:v.project,...Object.fromEntries(previousKeys.map(key=>[key,v[key]]))},{project:'',...Object.fromEntries(previousKeys.map(key=>[key,'']))});
     check(old.project,'上日记录缺少项目。');defaults.previous={date:v.date,...old};
    }else if(k==='sourceRate'){
     check(typeof v==='string'&&/^(?:\d{1,3}(?:\.\d{1,6})?%|—)?$/.test(v),'请核对原稿中的销项率。');
     defaults[k]=v;
    }else if(k==='firms'||k==='issues'){
     const companies=k==='firms';
     check(Array.isArray(v)&&v.length<=30&&(companies||v.length),companies?'最多登记 30 家单位。':'每家单位请登记 1 至 30 项问题。');
     defaults[k]=v.map(r=>row(r,companies?firm():issue()));
    }else if(['project','name','range','label','reason','request'].includes(k)){
     check(typeof v==='string'&&v.length<=limits[k]&&!/[\r\n]/.test(v),'项目、单位、问题、范围和协调内容请分别单行填写，注意字数限制。');
     defaults[k]=clean(v).trim();
     if(k==='label')check(!/条；/.test(v),'问题之间请用“添加问题”分别填写。');
    }else{
     const s=typeof v==='string'?v.trim():Number.isFinite(v)?String(v):null;
     check(s!==null&&valid(k,digits(s)),'请核对日期、时限及数量，数量只填非负整数。');
     defaults[k]=digits(s);
    }
   }
   return defaults;
  }
  const q=row(d.daily,blank());
  calculate(q,true);
  check(JSON.stringify(q).length<50000,'日报内容过长，请分批整理。');
  return q;
 }
 const present=v=>v!==''&&v!=null;
 const show=(s,n=4)=>present(s)?String(s):'_'.repeat(n);
 // Round half up to a hundredth of a percentage point, using exact integer intermediates.
 function rate({closed,total}){
  if(!present(total))return '';
  const n=Number(total),done=Number(closed);
  if(!n)return '—';
  if(!present(closed))return '';
  if(done>n)return '—';
  return Math.floor((done*20000+n)/(2*n))/100+'%';
 }
 // Keep conflicting imported values in the draft, never in a computed field.
 // Callers editing a total must not turn the last computed result into a source value.
 function calculate(q,importing=false){
  q.rate=rate(q);
  for(const [key,total,done,source] of balances){
   const enough=present(q[total])&&present(q[done]);
   const next=enough&&+q[done]<=+q[total]?String(+q[total]-+q[done]):'';
   if(importing&&!q[source]&&present(q[key])&&(!next||+q[key]!==+next))q[source]=String(q[key]);
   q[key]=next;
  }
  return q;
 }
 // The printed report deliberately remains month/day only. A carry-over
 // keeps an internal, explicitly confirmed ISO date, never a guessed year.
 const previousKeys=['total','closed','urgentClosed','homes','full','urgentTotal','urgentHomes'];
 const plusDay=iso=>{
  check(typeof iso==='string'&&dateOK(iso)&&iso!=='9999-12-31','请确认上报年份和有效日期。');
  return new Date(Date.parse(iso)+86400000).toISOString().slice(0,10);
 };
 const rollFields=[['total','added','累计问题'],['closed','passed','累计正式销项'],['urgentClosed','urgentToday','加急累计销项']];
 function nextDay(q,iso,carryFirms=false){
  const date=plusDay(iso);
  check(q.project.trim()&&Number(q.month)===Number(iso.slice(5,7))&&Number(q.day)===Number(iso.slice(8)),'请先核对本稿的项目、月份和日期。');
  for(const [,a,b] of balances)check(!present(q[a])||!present(q[b])||+q[a]>=+q[b],'上日数据存在负差额，请核对后再沿用。');
  const next=blank(),previous={date:iso,project:q.project.trim()};
  for(const k of previousKeys)next[k]=previous[k]=q[k];
  next.project=previous.project;next.month=String(+date.slice(5,7));next.day=String(+date.slice(8));next.previous=previous;
  if(carryFirms&&q.firms.length){
   next.firms=q.firms.map(({name,range,issues})=>({...firm(),name,range,issues:issues.map(({label})=>({label,count:''}))}));
  }
  return calculate(next);
 }
 function comparison(q){
  const prior=q.previous;
  if(!prior)return {changes:[],notes:[]};
  const date=plusDay(prior.date),changes=[],notes=[];
  if(prior.project!==q.project.trim()||Number(q.month)!==Number(date.slice(5,7))||Number(q.day)!==Number(date.slice(8))){
   return {changes,blocked:true,notes:['当前项目或日期与上日记录不连续，已停用跨日复算。请核对或解除关联。']};
  }
  for(const [key,delta,label] of rollFields){
   if(!present(prior[key])||!present(q[delta]))continue;
   const expected=String(+prior[key]+Number(q[delta]));
   if(!valid(key,expected)){notes.push(label+'超出允许范围，请核对。');continue}
   if(!present(q[key])||+q[key]!==+expected){
    changes.push({key,expected,label});
    notes.push(label+'按上日 '+prior[key]+' 加今日 '+q[delta]+' 应为 '+expected+'，请核对是否另有增减。');
   }
  }
  return {changes,notes,blocked:false};
 }
 function difference(q){
  const prior=q.previous;
  if(!prior)return '';
  const check=comparison(q);
  if(check.blocked)return check.notes[0];
  const delta=(key,base)=>{
   if(!present(q[key])||!present(base))return '待核';
   const n=Number(q[key])-Number(base);
   return (n>0?'+':'')+n;
  };
  const last=calculate({...prior});
  return '较 '+prior.date+'　累计问题 '+delta('total',prior.total)+' 条，销项 '+delta('closed',prior.closed)+' 条，未销项 '+delta('open',last.open)+' 条，整户销项 '+delta('full',prior.full)+' 户。';
 }
 const title=q=>show(q.project,8)+'｜'+show(q.month)+'月'+show(q.day)+'日'+suffix;
 const fill=(s,obj)=>s.replace(/\{(\w+)\}/g,(_,k)=>k==='rate'?rate(obj)||'____%':show(obj[k]));
 function lines(q,index){
  if(index!==4)return [[fill(sections[index][2],q),'daily'+index]];
  if(!q.firms.length)return [[noFirms,'daily4']];
  return q.firms.flatMap((f,i)=>{
   const field='dailyFirm'+i;
   const rows=[
    ['施工单位：'+show(f.name,32),field,{keep:true,before:i?160:0,strong:true}],
    ['涉及范围（楼栋、单元或房号）：'+show(f.range,32),field,{keep:f.range.length<=50}],
    ['具体问题及数量：'+f.issues.map(r=>show(r.label,8)+'，'+show(r.count)+'条').join('；')+'。',field+'Issues',{keep:f.issues.length<=3}],
    [fill(summary,f),field+'Issues',{}],
    ['需协调原因：'+show(f.reason,48),field+'Reason',{keep:f.reason.length<=45}],
    ['请地产协调事项：'+show(f.request,48),field+'Request',{keep:f.request.length<=80}],
    [fill(due,f),field+'Request',{together:true}]
   ];
   // Short blocks travel as a unit. Keep long descriptions independently splittable.
   if(rows.reduce((n,[s])=>n+s.length,0)<=350){
    rows.forEach((row,j)=>Object.assign(row[2],{keep:j<rows.length-1,together:true}));
   }
   return rows;
  });
 }
 function plain(q){
  q=calculate({...q});
  return [title(q),...sections.map(([name],i)=>[name,...lines(q,i).map(([s])=>s)].join('\n'))].join('\n\n');
 }
 function write(q,text){
  q=calculate({...q});
  text(title(q),'dailyTitle',{role:'title',font:'宋体',bold:true,size:18,line:580,align:'center',after:90,keep:true,together:true});
  sections.forEach(([s],i)=>{
   text(s,'daily'+i,{role:'heading',font:'宋体',bold:true,size:14,line:500,before:150,after:35,keep:true,together:true,align:'left'});
   for(const [value,field,opts] of lines(q,i))text(value,field,{flow:i===4,indent:i===4?0:2,align:'left',handLines:value.includes('____'),together:i!==4,...opts});
  });
 }
 // Suggest only uniquely determined quantities. No inference from receipt to inspection or closure.
 function reconcile(q,fillGaps=false){
  const notes=[];let filled=0;
  function compare(obj,k,keys,op,message){
   const values=keys.map(key=>obj[key]);
   if(!values.every(present))return;
   const expected=op(...values.map(Number));
   if(!Number.isFinite(expected)||expected<0)return;
   if(!present(obj[k])){
    const s=String(expected);
    if(fillGaps&&valid(k,s)){obj[k]=s;filled++}
   }else if(+obj[k]!==expected)notes.push(message+'，复算为 '+expected+'。');
  }
  function subset(s,t,message){
   if(present(s)&&present(t)&&+s>+t)notes.push(message+'。');
  }
  function calendar(m,d,h,label){
   if(present(m)&&(+m<1||+m>12)||present(d)&&(+d<1||+d>([0,31,29,31,30,31,30,31,31,30,31,30,31][+m]||31)))notes.push(label+'的月、日超出范围。');
   if(present(h)&&+h>23)notes.push(label+'的小时请填 0 至 23。');
  }
  const sum=(...a)=>a.reduce((t,x)=>t+x,0);
  calendar(q.month,q.day,null,'汇报日期');
  calculate(q);
  for(const [key,,,source,label] of balances){
   if(present(q[source])&&(!present(q[key])||+q[key]!==+q[source]))
    notes.push('原稿'+label+'为 '+q[source]+(present(q[key])?'，自动计算为 '+q[key]:'，请核对总数和销项数')+'。');
  }
  if(present(q.total)&&+q.total===0)notes.push('累计问题为 0，销项率显示为“—”。');
  if(q.sourceRate&&q.sourceRate!==rate(q))notes.push('原稿销项率为 '+q.sourceRate+'，当前按累计正式销项和累计问题重算，请核对数量。');
  compare(q,'checked',['passed','failed'],sum,'今日通过与退回之和与现场复查不符');
  if(present(q.open))compare(q,'open',['unassigned','assigned','waiting','rework'],sum,'四种当前状态合计与未销项不符');
  for(const [a,b,label] of [
   ['closed','total','销项超过累计问题'],['full','homes','整户销项超过涉及户数'],['homes','total','涉及户数超过累计问题'],
   ['urgentClosed','urgentTotal','加急销项超过加急总数'],['urgentHomes','homes','加急户数超过累计户数'],['urgentTotal','total','加急问题超过累计问题'],
   ['urgentClosed','closed','加急销项超过总体销项'],['urgentOpen','open','加急未销项超过总体未销项'],['urgentToday','urgentClosed','今日加急销项超过累计加急销项'],
   ['urgentToday','passed','今日加急销项超过今日通过并销项'],['affected','urgentHomes','仍受影响户数超过加急户数'],['passed','closed','今日销项超过累计销项']
  ])subset(q[a],q[b],label);
  q.firms.forEach((f,i)=>{
   const name='单位 '+(i+1);
   calendar(f.dueMonth,f.dueDay,f.dueHour,name+'反馈时限');
   const counts=f.issues.map(r=>r.count);
   if(counts.every(present)){
    const expected=sum(...counts.map(Number));
    if(!present(f.total)){
     if(fillGaps&&valid('total',String(expected))){f.total=String(expected);filled++}
    }else if(+f.total!==expected)notes.push(name+' 的问题合计与明细不符，复算为 '+expected+'。');
   }
  });
  notes.push(...comparison(q).notes);
  return {notes,filled};
 }

 const headline=/^(.+?)[｜|]\s*([0-9０-９_＿]*)月\s*([0-9０-９_＿]*)日户内整改进度汇报$/;
 const isTitle=s=>headline.test(s.trim());
 // Match complete sections in order. Do not drop extra sentences during an import.
 function parse(raw,d){
  const rows=clean(raw).split('\n').map(x=>x.trim().replace(/^#{1,3}\s+/,'')).filter(Boolean);
  const first=headline.exec(rows.shift()||'');
  check(first,'首行请使用“项目｜月日户内整改进度汇报”的格式。');
  const read=s=>/^[_＿]*$/.test(s.trim())?'':s.trim();
  const q={...blank(),project:read(first[1]),month:read(first[2]),day:read(first[3]),firms:[]};
  let pos=0;
  function extract(template,out){
   const keys=[];
   const pattern=template.replace(/\{(\w+)\}/g,(_,k)=>{keys.push(k);return k==='rate'?'([0-9０-９.．_＿%—]*)':'([0-9０-９_＿]*)'});
   const match=new RegExp('^'+pattern+'$').exec((rows[pos++]||'').replace(/\s/g,'').replace(/％/g,'%'));
   check(match,'日报文字或数字格式与模板不一致，请检查第 '+(pos+1)+' 行，原稿未改动。');
   keys.forEach((k,j)=>out[k]=read(match[j+1]));
  }
  function after(label){
   const line=rows[pos++]||'';
   check(line.startsWith(label),'请按模板顺序填写“'+label+'”。');
   return read(line.slice(label.length));
  }
  for(const [i,[label,,template]] of sections.entries()){
   check(rows[pos++]===label,'日报缺少“'+label+'”或前面有多余文字。');
   if(i!==4){extract(template,q);continue}
   if(rows[pos]===noFirms){pos++;continue}
   do{
    const f=firm();
    f.name=after('施工单位：');f.range=after('涉及范围（楼栋、单元或房号）：');
    const issues=after('具体问题及数量：').replace(/。$/,'').split('条；');
    f.issues=issues.map((s,j)=>{
     const a=/^(.*)[，,]\s*([0-9０-９_＿]*)条$/.exec(j===issues.length-1?s:s+'条');
     check(a,'每项问题请写成“问题，数量条”，多项之间用中文分号分隔。');
     return {label:read(a[1]),count:read(a[2])};
    });
    extract(summary,f);
    f.reason=after('需协调原因：');f.request=after('请地产协调事项：');
    extract(due,f);q.firms.push(f);
   }while(rows[pos]?.startsWith('施工单位：'));
  }
  check(pos===rows.length,'末尾还有未识别的内容，请保留原稿并核对。');
  const imported=digits(q.rate).replace(/^[_＿]*%?$/,'');
  q.rate=rate({closed:digits(q.closed),total:digits(q.total)});
  if(imported&&imported!==q.rate&&parseFloat(imported)!==parseFloat(q.rate))q.sourceRate=imported;
  return {...d,title:title(q),daily:q};
 }
 return {kind,sections,blank,comparison,difference,plusDay,nextDay,balances,calculate,firm,issue,limits,digits,valid,normalize,title,rate,write,plain,reconcile,parse,isTitle};
})();
if(typeof module!=='undefined')module.exports=dailyReport;
