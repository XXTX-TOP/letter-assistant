// One source of wording for the editable report, clipboard, Word and print preview.
// A blank string is unknown. In particular it must never enter an arithmetic sum as zero.
const dailyReport=(()=>{
 const {clean,dateOK,roomKey}=typeof module!=='undefined'&&module.exports?require('./letter.js'):letterTools;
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
   urgentHomes:'累计加急户数',urgentTotal:'累计加急问题',urgentClosed:'累计正式销项',urgentOpen:'尚未销项',urgentToday:'今日销项',affected:'仍受影响户数'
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
 const limits={room:60,trade:48,area:160,count:8,pending:1000,progress:600,project:48,name:100,range:400,label:120,reason:1000,request:1000,month:2,day:2,dueMonth:2,dueDay:2,dueHour:2};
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
    }else if(k==='urgentUnits'||k==='trades'){
     check(Array.isArray(v)&&v.length<=maxRows,'每组最多登记 '+maxRows+' 行整改明细。');
     defaults[k]=v.map(r=>detail(r,k==='trades'));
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
  const defaults=blank();
  for(const k of ['urgentUnits','trades'])if(d.daily&&Object.prototype.hasOwnProperty.call(d.daily,k))defaults[k]=[];
  const q=row(d.daily,defaults);
  if(!q.trades?.length)delete q.trades;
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
 function nextDay(q,iso,carryFirms=false,carryDetails=false){
  const date=plusDay(iso);
  check(q.project.trim()&&Number(q.month)===Number(iso.slice(5,7))&&Number(q.day)===Number(iso.slice(8)),'请先核对本稿的项目、月份和日期。');
  for(const [,a,b] of balances)check(!present(q[a])||!present(q[b])||+q[a]>=+q[b],'上日数据存在负差额，请核对后再沿用。');
  const next=blank(),previous={date:iso,project:q.project.trim()};
  for(const k of previousKeys)next[k]=previous[k]=q[k];
  next.project=previous.project;next.month=String(+date.slice(5,7));next.day=String(+date.slice(8));next.previous=previous;
  if(carryDetails){
   if(q.urgentUnits?.length)next.urgentUnits=q.urgentUnits.map(r=>({...r,count:''}));
   if(q.trades?.length)next.trades=q.trades.map(r=>({...r,count:'',progress:''}));
  }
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
 // Optional detail rows are distinct from cumulative issues and formal closures.
 // Missing, zero and a confirmed empty list must survive a round trip.
 const maxRows=100;
 const urgentUnit=()=>({room:'',count:'',pending:''});
 const trade=(name='')=>({trade:name,area:'',count:'',pending:'',progress:''});
 const trades=['地坪漆','燃气','消防','弱电','强电','给排水','电梯','暖通','门窗','土建','园林','公共照明'];
 const missingTrades=rows=>trades.slice(0,5).filter(name=>!rows?.some(r=>r.trade.trim()===name)).map(trade);
 const urgentTitle='加急户主要未整改内容',noUrgent='当前无加急户待整改。',tradeTitle='五、分专业整改进度';
 const follow='进展及下一步：';
 const slot=s=>/^[_＿]+$/.test(s.trim())?'':s.trim();
 function detail(source,professional){
  const r=professional?trade():urgentUnit();
  check(source&&typeof source==='object'&&!Array.isArray(source)&&
   Object.keys(source).every(k=>Object.prototype.hasOwnProperty.call(r,k)),'整改明细含无法识别的字段。');
  for(const k of Object.keys(r)){
   let v=source[k]===undefined?'':source[k];
   if(k==='count'&&Number.isFinite(v))v=String(v);
   check(typeof v==='string'&&v.length<=(limits[k]||8)&&!/[\r\n]/.test(v),'整改明细请逐行填写，核对各栏字数。');
   v=clean(v).trim();
   if(k==='count'){
    v=digits(v);check(valid(k,v),'未整改条数请填非负整数，无数据请留空。');
   }
   if(['room','trade','area'].includes(k))check(!/[：:｜|]/.test(v),'房号、专业和区域中请勿使用冒号或竖线。');
   r[k]=v;
  }
  return r;
 }
 function unitStats(rows){
  const seen=new Map(),notes=[];
  let amount=0,identified=true,complete=true;
  for(const [i,r] of rows.entries()){
   const id=roomKey(r.room),row='加急明细第 '+(i+1)+' 行';
   if(!id||/^[\-_]+$/.test(id)){
    notes.push(row+'缺少房号。');identified=false;
   }else if(seen.has(id)){
    notes.push(row+'与第 '+seen.get(id)+' 行是同一户，请合并核对，暂不合计条数。');complete=false;
   }else seen.set(id,i+1);
   if(!present(r.count)){notes.push(row+'未填条数。');complete=false}
   else{
    amount+=Number(r.count);
    if(!Number(r.count))notes.push(row+'的未整改条数为 0，请核对是否仍列入。');
   }
   if(!r.pending.trim())notes.push(row+'未填主要未整改内容。');
  }
  return {homes:identified?String(seen.size):'',total:complete&&identified?String(amount):'',notes};
 }
 const overview=(stats)=>urgentTitle+'（共'+show(stats.homes)+'户、'+show(stats.total)+'条）：';
 const label=(i,q)=>q.trades?.length&&i>=4?(i===4?'六、':'七、')+sections[i][0].slice(2):sections[i][0];
 const blankTrade=r=>!r.area&&!r.count&&!r.pending&&!r.progress;
 function itemText(r,i,professional){
  const name=professional?r.trade:r.room;
  const area=professional&&(r.area||blankTrade(r))?'｜'+show(r.area,12):'';
  return (i+1)+'. '+show(name,8)+'（'+show(r.count)+'条）'+area+'：'+show(r.pending,professional?30:34);
 }
 function detailLines(rows,professional){
  const result=[];
  if(!professional){
   if(!rows.length)return [[noUrgent,'daily3']];
   result.push([overview(unitStats(rows)),'dailyUnits',{strong:true,keep:true,together:true,indent:0,before:80}]);
  }
  for(const [i,r] of rows.entries()){
   const key=(professional?'dailyTrade':'dailyUnit')+i;
   const value=itemText(r,i,professional),next=professional&&(r.progress||blankTrade(r));
   const opts={flow:true,indent:0,align:'left',strong:!value.split('：',1)[0].includes('____'),together:value.length<=100,keep:!!next&&value.length<=90};
   result.push([value,key,opts]);
   if(next)result.push([follow+show(r.progress,44),key+'Next',{flow:true,indent:1,together:r.progress.length<=100}]);
  }
  // Keep short professional lists on one page. Longer ones may split between entries.
  if(professional&&result.length<=10&&result.every(([s])=>s.length<=70)){
   result.forEach((row,j)=>row[2].keep=j<result.length-1);
  }
  return result;
 }
 // Accept mixed Chinese/ASCII punctuation and numbering even when copied
 // without spaces. Reject the entire edit if a row was not understood.
 function parseDetails(raw,professional=false){
  check(typeof raw==='string'&&raw.length<=50000,'请分批粘贴整改明细。');
  const list=clean(raw).split('\n').map(s=>s.trim()).filter(Boolean);
  let summary;
  if(!professional&&list[0]===noUrgent&&list.length===1)return [];
  if(!professional&&list[0]?.startsWith(urgentTitle)){
   summary=/^加急户主要未整改内容[（(]共([\d_＿]+)户[、,，]([\d_＿]+)条[)）][：:]$/.exec(digits(list.shift()).replace(/\s/g,''));
   check(summary,'加急户明细汇总格式有误，请核对原文。');
  }
  if(professional&&list[0]===tradeTitle)list.shift();
  const out=[];
  for(const [i,s] of list.entries()){
   if(professional&&s.startsWith(follow)&&out.length&&!out[out.length-1].progress){
    const progress=s.slice(follow.length).trim();
    check(progress,'请填进展及下一步，或去掉空行。');
    out[out.length-1]=detail({...out[out.length-1],progress:slot(progress)},true);continue;
   }
   const m=/^(?:[0-9０-９]+\s*[.．、]\s*)?([^：:｜|]+?)\s*[（(]\s*([0-9０-９_＿]*)\s*条\s*[）)]\s*(?:[｜|]\s*([^：:｜|]+))?[：:]\s*(.*)$/.exec(s);
   check(m&&(!m[3]||professional),'第 '+(i+1)+' 行无法识别，请按“'+(professional?'专业（条数条）｜区域':'房号（条数条）')+'：主要未整改内容”填写。');
   const item=professional?{trade:slot(m[1]),area:slot(m[3]||'')}:{room:slot(m[1])};
   out.push(detail({...item,count:slot(m[2]),pending:slot(m[4])},professional));
  }
  check(out.length&&out.length<=maxRows,'请填写 1 至 '+maxRows+' 行明细。');
  if(summary){
   const info=unitStats(out);
   check(slot(summary[1])===info.homes&&slot(summary[2])===info.total,'原稿加急户汇总与逐户明细不符，请核对后再导入。');
  }
  return out;
 }
 function reportGroups(q){
  const out=[];
  for(const [i] of sections.entries()){
   if(i===4&&q.trades?.length)out.push([tradeTitle,'dailyTrades',detailLines(q.trades,true)]);
   const body=lines(q,i);
   if(i===3&&q.urgentUnits)body.push(...detailLines(q.urgentUnits,false));
   out.push([label(i,q),'daily'+i,body]);
  }
  return out;
 }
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
  return [title(q),...reportGroups(q).map(([name,,body])=>[name,...body.map(([s])=>s)].join('\n'))].join('\n\n');
 }
 function write(q,text){
  q=calculate({...q});
  text(title(q),'dailyTitle',{role:'title',font:'宋体',bold:true,size:18,line:580,align:'center',after:90,keep:true,together:true});
  reportGroups(q).forEach(([s,section,body])=>{
   text(s,section,{role:'heading',font:'宋体',bold:true,size:14,line:500,before:150,after:35,keep:true,together:true,align:'left'});
   const firm=section==='daily4';
   for(const [value,field,opts] of body)text(value,field,{flow:firm,indent:firm?0:2,align:'left',handLines:value.includes('____'),together:!firm,...opts});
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
  if(q.urgentUnits){
   const stats=unitStats(q.urgentUnits);
   notes.push(...stats.notes);
   subset(stats.homes,q.urgentHomes,'加急明细户数超过累计加急户数');
   subset(stats.total,q.urgentOpen,'加急明细条数超过加急未销项数');
   subset(stats.total,q.urgentTotal,'加急明细条数超过累计加急问题');
  }
  for(const [i,r] of (q.trades||[]).entries()){
   if(!r.trade||!r.pending)notes.push('专业明细第 '+(i+1)+' 行请补充专业和主要未整改内容。');
  }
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
  for(const [i,[,,template]] of sections.entries()){
   if(i===4&&rows[pos]===tradeTitle){
    const start=pos++;
    while(pos<rows.length&&rows[pos]!=='六、'+sections[4][0].slice(2))pos++;
    q.trades=parseDetails(rows.slice(start,pos).join('\n'),true);
   }
   const expected=label(i,q);
   check(rows[pos++]===expected,'日报缺少“'+expected+'”或前面有多余文字。');
   if(i!==4){
    extract(template,q);
    if(i===3&&(rows[pos]?.startsWith(urgentTitle)||rows[pos]===noUrgent)){
     const start=pos++;
     while(pos<rows.length&&rows[pos]!==tradeTitle&&rows[pos]!==sections[4][0])pos++;
     q.urgentUnits=parseDetails(rows.slice(start,pos).join('\n'));
    }
    continue;
   }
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
 return {kind,sections,blank,urgentUnit,trade,trades,missingTrades,unitStats,parseDetails,tradeTitle,label,maxRows,comparison,difference,plusDay,nextDay,balances,calculate,firm,issue,limits,digits,valid,normalize,title,rate,write,plain,reconcile,parse,isTitle};
})();
if(typeof module!=='undefined')module.exports=dailyReport;
