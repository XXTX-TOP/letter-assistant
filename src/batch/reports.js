// These reports have dedicated draft shapes and never use a dispatch number.
;(()=>{
 'use strict';
 const daily='户内整改日报',handover='承接查验及整改进度汇报',job='工程维改工作报告',group='工程整改进度汇报（集团版）';
 const groupReason='集团版使用主标题和统计日期副标题，当前批量回读无法逐项核实双行标题。请在原编辑器核对 13 个专项及五方通话记录。';
 const need=(ok,message)=>{if(!ok)throw Error(message)};
 const core=['homes','total','closed','full'];
 const prose={focus:'工作重点',review:'复查说明',follow:'协调安排',indoor:'户内专项整改重点',rush:'加急跟进',
  intro:'公区统计说明',transfer:'承接查验资料移交情况',actions:'下一步工作安排',planNote:'次日计划补充'};
 const area={name:'板块名称',range:'涉及范围',total:'累计数',closed:'已闭环数',progress:'本期进度'};
 const system={name:'专业名称',basis:'统计口径',count:'数量',detail:'问题说明',next:'进展及下一步'};
 const firm={name:'施工单位',range:'涉及范围',issues:'问题及数量',homes:'涉及户数',reason:'协调原因',request:'请地产协调事项',due:'反馈时限'};
 const bySales={soldTotal:'已售累计问题',soldClosed:'已售正式销项',unsoldTotal:'未售累计问题',unsoldClosed:'未售正式销项'};
 function define(kind){
  if(![daily,handover,job,group].includes(kind))return null;
  const C=globalThis.letterBatchCatalog,fields=[C.identity()];
  const spec={mode:'Reports',fields,help:''};
  if(kind===group)return {...spec,blocked:groupReason};
  const add=(key,label,required=false,help='',format='text',choices=[])=>fields.push(C.field(key,label,required,help,'',format,choices));
  const count=(key,label,required=false)=>add(key,label,required,
   required?'请填已核实的非负整数，不能以 0 代替未知。':'非负整数。未知留空，确认是零才填 0。','number');
  function columns(prefix,section,labels,required=[],tips={}){
   for(const [key,label] of Object.entries(labels)){
    add(prefix+'_'+key,section+'·'+label,required.includes(key),
     (tips[key]||'')+'同一格内每项一行，同组各列按行对齐，选填列可整列留空。');
   }
  }
  add('project','项目名称',true,'请按本次记录填写，不代填默认项目。');
  if(kind===daily){
   add('month','汇报月',true,'原版仅保留月份和日期，月份填 1 至 12。','number');
   add('day','汇报日',true,'按当月实际日期填写，不填年份。','number');
  }else add('date',kind===job?'统计截止日':'汇报日期',true,
   kind===job?'填写 YYYY-MM-DD。':'填写 YYYY-MM-DD。标题沿用月日，草稿保留年份。','date');
  if(kind===job){
   add('title','报告标题',false,'留空沿用“工程维改工作报告”，自行填写时保留此结尾。');
   columns('area','板块',area,['name','total','closed','progress'],{progress:'每个板块一行，正文自动编号。'});
   add('body','重点协调及督办事项',true,'每行一项，原版自动编号。请勿手填序号或 > 续行标记。');
   add('precision','闭环率小数位',false,'留空沿用原版一位小数。','text',['1','2']);
   spec.help='一行一份报告，板块字段按行对应，共 1 至 12 个板块。合计及闭环率由原版计算。';
   return spec;
  }
  const R=dailyReport,H=R.handover;
  const labels=Object.assign({},...R.sections.map(s=>s[1]),{urgentClosed:'加急累计正式销项'});
  const numbers=kind===daily?Object.keys(labels).filter(k=>!R.ratios.some(([r])=>k===r)&&!R.balances.some(([b])=>k===b)):H.numeric;
  for(const k of numbers)count(k,labels[k],core.includes(k));
  if(kind===daily){
   for(const [k,label] of Object.entries(bySales))count(k,label);
   add('workRates','单位工种明细',false,'每行“施工单位｜工种｜累计问题｜正式销项”，各项以竖线分隔。');
   add('urgentUnits','加急户未整改明细',false,'每行“房号（数量条）：主要未整改内容”。留空不作无加急认定。');
   add('trades','专业整改明细',false,'每行“专业（数量条）｜区域：主要问题”。进展另起一行写“进展及下一步：内容”。');
   columns('firm','地产协调',firm,[],{name:'填写协调事项时，须填单位和问题。',issues:'每家一行，写“问题｜条数”，多项用分号隔开。',due:'按“月-日 小时”填写，小时 0 至 23。'});
   spec.help='每行一份日报。加急已计入总体，复查通过才计正式销项。未知留空，未填地产协调时略去该节。';
  }else{
   for(const [k,label] of Object.entries(prose))add(k,label,false,'按本次实情填写，允许同一单元格内换段。');
   for(const key of H.groups)add(key,H.profiles[key][0]+'未销项分布',false,'每行“名称｜条数”。根据对应未销项数计算占比。');
   columns('system','公区',system,[],{name:'如列公区事项，专业和问题说明必填。',basis:'只填“重点”或“登记”，也可留空。',count:'登记口径必须填写数量。'});
   spec.help='每行一份查验汇报。户内与公区分开统计，未提供的办理进展或移交结果不代填。';
  }
  return spec;
 }
 // Keep empty lines in optional lists so a missing range cannot move to another area.
 function aligned(v,prefix,labels,required,limit){
  const columns=Object.keys(labels).map(k=>{
   const raw=v[prefix+'_'+k];
   return [k,raw.trim()?raw.split('\n').map(s=>s.trim()):[]];
  });
  const n=Math.max(...columns.map(([,a])=>a.length));
  need(n<=limit&&columns.every(([,a])=>!a.length||a.length===n),'同组明细请逐行对齐，最多 '+limit+' 行。');
  return Array.from({length:n},(_,i)=>{
   const row=Object.fromEntries(columns.map(([k,a])=>[k,a[i]||'']));
   for(const k of required)need(row[k],'第 '+(i+1)+' 行缺少'+labels[k]+'。');
   return row;
  });
 }
 function parts(line,size,label){
  const cells=line.split(/[|｜\t]/).map(s=>s.trim());
  need(cells.length===size&&cells.every(Boolean),label+'请按填写说明逐项用竖线分隔。');
  return cells;
 }
 function pair(line,label){
  const [name,count]=parts(line,2,label);
  return {name,count};
 }
 function coordination(f){
  const q=dailyReport.firm();
  for(const key of ['name','range','homes','reason','request'])q[key]=f[key];
  q.issues=f.issues.split(/[;；]/).map(s=>{
   const {name:label,count}=pair(s,'协调问题'),n=dailyReport.digits(count);
   need(dailyReport.valid('count',n),'协调问题条数请填非负整数。');
   return {label,count:n};
  });
  q.total=String(q.issues.reduce((sum,r)=>sum+Number(r.count),0));
  if(f.due){
   const found=/^(\d{1,2})-(\d{1,2}) +(\d{1,2})$/.exec(f.due);
   need(found,'反馈时限请使用“月-日 小时”。');
   [q.dueMonth,q.dueDay,q.dueHour]=found.slice(1);
  }
  return q;
 }
 function fillDaily(q,v){
  if(v.urgentUnits)q.urgentUnits=dailyReport.parseDetails(v.urgentUnits);
  if(v.trades)q.trades=dailyReport.parseDetails(v.trades,true);
  if(v.workRates)q.workRates=v.workRates.split('\n').map(line=>{
   const [company,trade,total,closed]=parts(line,4,'单位工种');
   return {company,trade,total,closed};
  });
  q.firms=aligned(v,'firm',firm,['name','issues'],30).map(coordination);
  // An empty list alone prints “今日无须地产协调”. Omit instead of asserting that fact.
  q.omitCoordination=!q.firms.length;
 }
 function fillHandover(q,v){
  const H=dailyReport.handover;
  Object.assign(q,H.dateFields(v.date));
  for(const key of H.prose)q[key]=v[key];
  for(const key of H.groups)q[key]=v[key]?v[key].split('\n').map(line=>pair(line,H.profiles[key][0])):[];
  q.systems=aligned(v,'system',system,['name','detail'],H.cap).map(r=>({
   ...H.system(r.name,r.basis),count:r.count,detail:r.detail,next:r.next
  }));
 }
 function prepare(t,values,no){
  const spec=define(t.title);
  need(spec&&!t.blocked&&!spec.blocked,t.blocked||spec?.blocked||'请使用支持批量填写的专报。');
  need(!no&&!values.docNo&&!t.series,'此专报不使用发文字号。');
  const v={};
  for(const f of spec.fields){
   const raw=values[f.key]??'';
   need(typeof raw==='string'||Number.isFinite(raw),'请核对“'+f.label+'”的单元格格式。');
   const s=String(raw).replace(/\r\n?/g,'\n');
   need(!f.required||s.trim(),'请填写“'+f.label+'”。');
   // Do not trim a multi-row cell as a whole before aligning sibling columns.
   v[f.key]=/^(area|firm|system)_/.test(f.key)?s:s.trim();
  }
  need(!v.recordId.startsWith('EXAMPLE-'),'示例行不能生成专报。');
  const d=projectDocs.blank(t.title);
  Object.assign(d,{embed:false,branding:false,showDate:false,issuer:'',dept:'',recordCode:'',effective:'',date:''});
  if(t.title===job){
   d.title=v.title||job;d.date=v.date;d.body=v.body;
   need(maintenance.isTitle(d.title),'报告标题请以“工程维改工作报告”结尾。');
   d.job.project=v.project;d.job.precision=v.precision||d.job.precision;
   d.job.areas=aligned(v,'area',area,['name','total','closed','progress'],12);
   // The original writer converts these prefixes to automatic numbering or a continuation.
   const numbered=/^(?:> |\d+[.．、](?!\d))/;
   need([d.body,...d.job.areas.map(a=>a.progress)].every(s=>s.split('\n').every(line=>!numbered.test(line.trim()))),
    '请去掉进度和督办事项的手填序号或续行标记，沿用原版自动编号。');
   return projectDocs.prepare(d);
  }
  const q=d.daily||d.handover;
  q.project=v.project;
  for(const f of spec.fields)if(f.format==='number')q[f.key]=v[f.key];
  if(d.daily)fillDaily(q,v);else fillHandover(q,v);
  const ready=projectDocs.prepare(d),report=ready.d;
  const review=report.daily?dailyReport.reconcile({...report.daily}):dailyReport.handover.calculate(report.handover);
  // Zero is a valid explicit observation. In this case the original engine displays a dash.
  const issue=review.notes.find(s=>s!=='累计问题为 0，销项率显示为“—”。');
  if(issue)throw Error(issue);
  return ready;
 }
 globalThis.letterBatchReports=Object.freeze({define,prepare});
})();
