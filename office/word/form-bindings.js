// These adapters bind desktop form models to named controls. The forms and
// the mathematics still come from the desktop sources. No recognition on
// an uploaded document implies permission to install or update controls.
const letterFormBindings=(()=>{
 const daily=dailyReport,project=projectDocs,token=wordTemplate.token;
 const names={project:'项目名称',month:'汇报月份',day:'汇报日期',...Object.assign({},...daily.sections.map(s=>s[1])),
  urgentClosed:'加急累计正式销项',urgentOpen:'加急尚未销项'};
 const defaults={work:3,urgent:0,trades:0};
 const rows=Array.from({length:daily.maxRows},(_,i)=>i);
 const urgent=rows.map(i=>['房号','条数','主要未整改问题'].map(k=>'加急户'+(i+1)+k));
 const trades=rows.map(i=>['名称','条数','区域','主要未整改问题','进展及下一步'].map(k=>'专业'+(i+1)+k));
 const detailTotals=n=>['加急明细户数','加急明细条数'].map(k=>k+'（'+n+'行）');
 for(const [i,key] of daily.sales.entries()){
  for(const [k,label] of Object.entries({Total:'累计问题',Closed:'正式销项',Open:'未销项',Rate:'销项率'}))
   names[key+k]=daily.salesNames[i].slice(0,2)+label;
 }
 const outputs=new Map(),numbers=new Map(),pairs=new Map();
 function pair(total,done,open,rate,key='count'){
  const spec={total,done,open,rate};
  numbers.set(total,key);numbers.set(done,key);
  pairs.set(total,spec);pairs.set(done,spec);
  for(const k of [open,rate])if(k)outputs.set(k,spec);
 }
 for(const [key,total,done] of daily.balances){
  const rate=daily.ratios.find(([,a,b])=>a===total&&b===done);
  pair(names[total],names[done],names[key],rate?names[rate[0]]:'');
 }
 for(const key of Object.keys(names))if(key!=='project'&&!outputs.has(names[key]))numbers.set(names[key],key);
 const work=rows.map(i=>{
  numbers.set(urgent[i][1],'count');numbers.set(trades[i][1],'count');
  for(const title of detailTotals(i+1))outputs.set(title,{detail:true});
  const row=['施工单位','工种','累计','销项','未销项','销项率'].map(s=>'明细'+(i+1)+s);
  pair(...row.slice(2));return row;
 });
 // The numbers in a row are meaningful only for this company/trade or room.
 // Read these controls in the same preflight as the edit, not all 500 slots.
 const identities=new Map();
 for(const [group,indexes] of [[work,[0,1]],[trades,[0,2]],[urgent,[0]]])for(const row of group){
  const fields=indexes.map(i=>row[i]);
  for(const title of row)identities.set(title,fields);
 }
 const keys=s=>Array.from(s.matchAll(/\{(\w+)\}/g),m=>names[m[1]]);
 const slots={dailyTitle:[names.project,names.month,names.day],dailyUrgentRates:keys(daily.urgentProgress),
  dailyFirm0:['需协调施工单位','涉及范围'],dailyFirm0Issues:['问题一','问题一条数','问题二','问题二条数','协调涉及户数','协调问题合计'],
  dailyFirm0Reason:['需协调原因'],dailyFirm0Request:['请地产协调事项','反馈月份','反馈日期','反馈时限']};
 for(const [i,section] of daily.sections.entries())if(section[2])slots['daily'+i]=keys(section[2]);
 for(const title of [...slots.dailyFirm0,...slots.dailyFirm0Issues,...slots.dailyFirm0Reason,...slots.dailyFirm0Request])
  identities.set(title,slots.dailyFirm0);
 for(const [i,key] of daily.sales.entries())slots['dailySales'+i]=['Total','Closed','Open','Rate'].map(k=>names[key+k]);
 for(const [i,k] of slots.dailyFirm0Request.slice(1).entries())numbers.set(k,['dueMonth','dueDay','dueHour'][i]);
 for(const k of slots.dailyFirm0Issues.slice(1).filter(k=>k!=='问题二'))numbers.set(k,'count');
 function dailyModel(d,options=defaults,mark=token){
  const {work:n,urgent:u,trades:t}={...defaults,...options};
  wordArchive.ensure([n,u,t].every(v=>Number.isInteger(v)&&v>=0&&v<=daily.maxRows)&&n>0,
   '工种请填 1 至 '+daily.maxRows+' 行，加急户和专业各填 0 至 '+daily.maxRows+' 行。');
  const selected=work.slice(0,n),fields={...slots};
  d.daily.project='';d.daily.workRates=selected.map(()=>daily.workRate());
  if(u){
   d.daily.urgentUnits=urgent.slice(0,u).map((row,i)=>{
    fields['dailyUnit'+i]=row;return daily.urgentUnit();
   });
   fields.dailyUnits=detailTotals(u);
  }
  if(t)d.daily.trades=trades.slice(0,t).map((row,i)=>{
   fields['dailyTrade'+i]=row.slice(0,4);fields['dailyTrade'+i+'Next']=row.slice(4);
   return daily.trade();
  });
  const count=Object.values(fields).flat().length+selected.length*6;
  wordArchive.ensure(count<=500,'当前共 '+count+' 个填写位置，Word 窗格最多支持 500 个。请减少行数。');
  const {m}=project.emptyForm(d),cursor={};
  for(const item of m.items){
   if(item.rateGrid){
    selected.forEach((row,i)=>item.rows[i+1]=[String(i+1),...row.map(mark)]);
    continue;
   }
   if(!fields[item.field]||item.role==='heading')continue;
   item.text=item.text.replace(/_{2,}%?/g,()=>{
    const i=cursor[item.field]||0;cursor[item.field]=i+1;
    return mark(fields[item.field][i]);
   });
  }
  for(const [key,labels] of Object.entries(fields))
   wordArchive.ensure(cursor[key]===labels.length,'日报字段与当前排版不匹配，请更新文书助手。');
  return m;
 }
 function numeric(title,raw){
  const key=numbers.get(title),value=daily.digits(raw.trim());
  if(!key||!value)return value;
  if(!daily.valid(key,value))return null;
  if(['month','dueMonth'].includes(key)&&(+value<1||+value>12)||
     ['day','dueDay'].includes(key)&&(+value<1||+value>31)||key==='dueHour'&&+value>23)return null;
  return value;
 }
 // The count on both summary controls survives reopening a DOCX. If
 // even the last row was deleted, never write a partial sum over the old one.
 function detailGroup(fields){
  const active=urgent.filter(row=>row.some(k=>fields.has(k)));
  if(!active.length&&!Array.from(fields.keys()).some(k=>outputs.get(k)?.detail))return;
  const totals=detailTotals(active.length),keys=[...active.flat(),...totals];
  const complete=active.length&&active.every((row,i)=>row===urgent[i])&&
   keys.every(k=>fields.get(k)?.rows.length===1)&&
   Array.from(fields.keys()).filter(k=>outputs.get(k)?.detail).length===2;
  return {keys,complete,read(source){
   const units=readUnits(source,active).items;
   const stats=units.length?daily.unitStats(units):{homes:'',total:''};
   return {updates:new Map([[totals[0],stats.homes],[totals[1],stats.total]])};
  }};
 }
 function readUnits(read,list=urgent,count=k=>numeric(k,read(k))??''){
  const items=[],at=[];
  for(const [i,[room,n,description]] of list.entries()){
   const r={room:read(room).trim(),count:count(n),pending:read(description).trim()};
   if(!r.room&&!read(n).trim()&&!r.pending)continue;
   at.push(i+1);items.push(r);
  }
  return {items,at};
 }
 function calculations(title,source){
  const spec=pairs.get(title);
  if(!spec)return;
  const a=numeric(spec.total,source(spec.total)),b=numeric(spec.done,source(spec.done));
  if(a===null||b===null)return {invalid:'请检查这组数值，仅填写非负整数。'};
  const value=daily.tally(a,b),updates=new Map([[spec.open,value.open]]);
  if(spec.rate)updates.set(spec.rate,value.rate);
  return {updates,note:a&&b&&+b>+a?'销项数超过累计数。请核对原始数据。':''};
 }
 // Review a disposable copy only. Desktop reconciliation may calculate
 // derived fields, but must never fill missing Word values on a read.
 function reviewDaily(read){
  const data=daily.blank(),notes=[],firm=data.firms[0];
  const count=title=>{
   const value=numeric(title,read(title));
   if(value!==null)return value;
   notes.push('请核对「'+title+'」的数值。');
   return '';
  };
  for(const [key,title] of Object.entries(names))
   if(numbers.has(title))data[key]=count(title);
  ['dueMonth','dueDay','dueHour'].forEach((key,i)=>firm[key]=count(slots.dailyFirm0Request[i+1]));
  firm.issues.forEach((row,i)=>row.count=count(slots.dailyFirm0Issues[i*2+1]));
  firm.total=count(slots.dailyFirm0Issues[5]);
  const positions=[];
  data.workRates=[];
  for(const [i,[company,trade,total,closed]] of work.entries()){
   const row={company:read(company).trim(),trade:read(trade).trim(),total:count(total),closed:count(closed)};
   if(!Object.values(row).some(Boolean))continue;
   positions.push(i+1);data.workRates.push(row);
  }
  const units=readUnits(read,urgent,count),professional=[];
  if(units.items.length)data.urgentUnits=units.items;
  data.trades=[];
  for(const [i,[name,n,area,pending,progress]] of trades.entries()){
   if(!trades[i].some(k=>read(k).trim()))continue;
   professional.push(i+1);
   data.trades.push({trade:read(name).trim(),count:count(n),area:read(area).trim(),pending:read(pending).trim(),progress:read(progress).trim()});
  }
  for(const msg of daily.reconcile(data).notes){
   const lines=msg.startsWith('加急明细第')?units.at:msg.startsWith('专业明细第')?professional:positions;
   notes.push(msg.replace(/第 (\d+) 行/g,(_,i)=>'第 '+(lines[i-1]||i)+' 行'));
  }
  return notes;
 }
 function teamModel(d){
  const isPlan=d.kind===project.team.plan;
  const q=project.team.initial(d.kind,isPlan?7:2);
  q.rows.forEach((row,i)=>{
   row.name=token('姓名 '+(i+1));
   for(const k of project.team.keys)row[k]=token(project.team.labels[k]+' '+(i+1));
  });
  d.title=token('工作日期')+'｜'+token('项目及班组')+d.kind;
  q.summary||=token('汇总情况');
  d.body=project.team.compose(d.kind,q);
  return project.model(d);
 }
 function residentModel(d,initial){
  const {m,d:paper}=project.emptyForm(d);
  const q=paper.sheet,labels=residentNotices.defs.get(d.kind).labels;
  const source=residentNotices.lines(d.kind,q);
  const fields=new Map(),used=new Set();
  for(const item of m.items){
   const row=source.find(r=>'wf'+r.id===item.field);
   if(!row)continue;
   item.text=row.pattern.replace(/\{(\w+)\}/g,(_,key)=>{
    if(!fields.has(key)){
     const name=(labels[key]||key).replace(/[^\u3400-\u9fff0-9a-zA-Z（）()· ._-]/g,'').trim().slice(0,35);
     let title=name,index=1;
     while(used.has(title))title=name+' '+(++index);
     used.add(title);fields.set(key,title);
     if(q[key]?.trim())initial.set(title,q[key].trim());
    }
    return token(fields.get(key));
   });
  }
  return m;
 }
 function requestModel(d){
  d.title='关于'+token('请示事项')+'的请示';
  d.body=token('请示缘由');d.request.terms=token('主要内容及费用');
  d.request.decision=token('提请审议事项');
  d.request.center=token('项目服务中心');
  d.issuer||=token('发文单位');
  return project.model(d);
 }
 // Handover reports use a different rounding rule and two denominators.
 // The fixed Word form shares the desktop paragraphs and calculations.
 function reportBindings(grouped=false){
  const h=daily.handover,shape=grouped?h.group.initial():h.fresh(),title={project:names.project,month:names.month,day:names.day,
   homeRate:'整户销项率',focus:'当前工作重点',review:'复查说明',follow:'协调安排',indoor:'户内专项整改重点',rush:'加急跟进',
   transfer:'资料移交情况',actions:'工作重点',planNote:'跟进要求'};
  const pairs=new Map(),outputs=new Map(),numbers=new Map(),positions=new Map();
  const detailGroup=()=>null,identities=new Map();
  if(grouped)Object.assign(title,h.group.rowLabels);
  for(const k of ['month','day',...(grouped?h.group.numbers:h.numeric)]){
   title[k]=names[k];numbers.set(title[k],k);
  }
  for(const k of ['open','partial','rate','urgentOpen','urgentPartial','urgentRate','urgentHomeRate'])title[k]=names[k];
  for(const k of grouped?['urgentOpen']:['month','day','open'])positions.set(title[k],2);
  function pair(a,b,c,r,groups=[]){
   const inputs=[a,b],out=[c,r];
   for(const k of groups){
    const label=h.profiles[k][0];
    shape[k].forEach((_,i)=>{
     const path=k+'.'+i+'.';
     title[path+'name']=label+(i+1);title[path+'count']=label+(i+1)+'未销项';
     numbers.set(title[path+'count'],'count');
     inputs.push(path+'name',path+'count');
    });
    title[k+'.total']=label+'合计';title[k+'.share']=label+'占比';out.push(k+'.total',k+'.share');
   }
   const spec={total:title[a],inputs,out,keys:[...inputs,...out].map(k=>title[k])};
   for(const k of inputs)pairs.set(title[k],spec);
   for(const k of out)outputs.set(title[k],spec);
  }
  pair('total','closed','open','rate',['companies','buildings']);
  pair('homes','full','partial','homeRate');
  pair('urgentTotal','urgentClosed','urgentOpen','urgentRate',['priority']);
  pair('urgentHomes','urgentFull','urgentPartial','urgentHomeRate');
  shape.systems.forEach((r,i)=>{
   const path='systems.'+i+'.';
   if(grouped){
    const prefix=String(i+1).padStart(2,'0')+' '+r.name+' ';
    for(const [key,label] of Object.entries({status:'标题补充',...h.group.labels}))
     title[path+key]=prefix+(i===9&&key==='next'?'整改建议':label);
    return;
   }
   if(r.basis){
    title[path+'count']=r.name+r.basis+'数量';
    numbers.set(title[path+'count'],'count');
   }
   title[path+'detail']=r.name+'情况';title[path+'next']=r.name+'安排';
  });
  if(grouped)shape.points.forEach((_,i)=>{
   title['points.'+i+'.location']='五方通话点位 '+(i+1);
   title['points.'+i+'.result']='五方通话测试情况 '+(i+1);
  });
  function model(d,initial,make=token){
   for(const k of grouped?['month','day','intro']:['month','day'])if(d.handover[k])initial?.set(title[k],d.handover[k]);
   return project.model(d,false,k=>make(title[k]));
  }
  function number(key,raw){
   const k=numbers.get(key),v=daily.digits(raw.trim());
   if(!v||!k)return v;
   return daily.valid(k,v)&&(k!=='month'||+v>=1&&+v<=12)&&(k!=='day'||+v>=1&&+v<=31)?v:null;
  }
  function evaluate(keys,read){
   const q=grouped?h.group.initial():h.fresh();
   for(const k of keys){
    const name=title[k],v=number(name,read(name));
    if(v===null)return {invalid:'请核对「'+name+'」，数量限填非负整数。'};
    const [group,i,part]=k.split('.');
    if(part)q[group][i][part]=v;
    else q[group]=v;
   }
   return h.calculate(q);
  }
  function calculations(key,read){
   const spec=pairs.get(key),a=evaluate(spec.inputs,read);
   if(a.invalid)return a;
   const updates=new Map();
   for(const k of spec.out){
    const [group,part]=k.split('.');updates.set(title[k],part?a[group][part]:a[k]);
   }
   return {updates,note:a.notes[0]||''};
  }
  function reviewDaily(read){
   const keys=Object.keys(title).filter(k=>numbers.has(title[k])||pairs.has(title[k])||!grouped&&k.endsWith('.detail'));
   const a=evaluate(keys,read);return a.invalid?[a.invalid]:a.notes;
  }
  const sections=grouped?['total','companies.0.name','safety',...[0,2,4,6,9].map(i=>'systems.'+i+'.status')].map((k,i)=>[title[k],h.group.chapters[i]]):
   ['homes','added','waiting','urgentHomes','systems.0.detail','transfer','actions'].map((k,i)=>[title[k],h.headings[i]]);
  return {kind:grouped?h.group.kind:h.kind,positions,model,outputs,numbers,pairs,identities,sections,detailGroup,numeric:number,calculations,reviewDaily};
 }
 const handover=reportBindings(),groupReport=reportBindings(true);
 function builtIn(d,initial){
  if(d.handover)return (daily.handover.group.is(d.handover)?groupReport:handover).model(d,initial);
  if(d.daily)return dailyModel(d);
  if(d.request)return requestModel(d);
  if(project.team.is(d.kind))return teamModel(d);
  if(residentNotices.defs.has(d.kind))return residentModel(d,initial);
  return project.emptyForm(d).m;
 }
 const sections=[[names.project,'项目与日期'],[names.homes,'总体整改进度'],[names.soldTotal,'已售与未售房源'],
  [work[0][0],'单位及工种'],[names.added,'今日整改及复查'],[names.unassigned,'未销项分布'],[names.urgentHomes,'加急整改'],
  [urgent[0][0],'加急户明细'],[trades[0][0],'分专业整改'],[slots.dailyFirm0[0],'需地产协调'],[names.plan,'下一步安排']];
 return {builtIn,handover,groupReport,dailyModel,detailGroup,dailyKind:daily.kind,calculations,reviewDaily,numeric,outputs,numbers,pairs,sections,identities};
})();
