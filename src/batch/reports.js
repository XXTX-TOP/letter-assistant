// These reports have dedicated draft shapes and never use a dispatch number.
;(()=>{
 'use strict';
 const daily='户内整改日报',handover='承接查验及整改进度汇报',job='工程维改工作报告',group='工程整改进度汇报（集团版）';
 const point={location:'楼栋或点位',result:'测试情况'};
 const topicKey=i=>'system'+String(i+1).padStart(2,'0')+'_';
 const filled=s=>/[^\s_＿—\-.\u200b-\u200f\u2060]/u.test(s);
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
  if(kind===group){
   const G=H.group;
   for(const key of G.numbers)count(key,labels[key],true);
   for(const key of H.groups)add(key,H.profiles[key][0]+'未销项分布',key==='priority',
    '每行“名称｜条数”。施工单位和楼栋至少填一组，加急单列，不能与总体相加。');
   for(const [key,label] of Object.entries(G.rowLabels))add(key,label,['follow','safety','support','actions'].includes(key),
    '按本次资料填写。核对说明须有对应分布，办理和移交情况需人工确认。');
   G.topics.flat().forEach((name,i)=>{
    const prefix=String(i+1).padStart(2,'0')+' '+name+'·';
    add(topicKey(i)+'status',prefix+'标题补充',false,'只写已核实的简短补充，留空不显示。');
    if(i===3)columns('point','五方通话',point,['location','result']);
    for(const [key,label] of Object.entries(G.labels)){
     add(topicKey(i)+key,prefix+(i===9&&key==='next'?'整改建议':label),key==='next'||(key==='detail'&&i!==3),
      '按原记录填写，可在格内换行。需核算的金额进度请填最后一列，勿重复。');
    }
   });
   add('amountProgress','专项金额与进度核对',false,
    '每行“专项序号｜统计口径｜金额（元）”，或“专项序号｜统计口径｜基准金额（元）｜累计金额（元）｜进度”。进度填 0 至 100，不带 %，按所填小数位四舍五入。数值最多两位小数。');
   spec.help='每行一份集团版，13 个专项依原顺序填写。五方通话点位和测试情况逐行对应。金额进度只核对同口径的数字，不推断付款、验收或移交结论。';
   return spec;
  }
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
 // Compare integer cents at the precision actually supplied. A single amount
 // carries no progress claim. Only the original metrics/progress text is saved.
 function fillAmounts(q,raw,limit){
  if(!raw)return;
  const lines=raw.split('\n'),seen=new Set();
  need(lines.length<=limit,'专项金额最多填写 '+limit+' 行。');
  lines.forEach((line,i)=>{
   const hint='专项金额第 '+(i+1)+' 行';
   const cells=line.split(/[|｜\t]/).map(s=>s.trim());
   need((cells.length===3||cells.length===5)&&cells.every(Boolean),hint+'请按说明填写三项或五项，口径、金额和进度不可缺项。');
   const [id,basis,base,done,rate]=cells,n=dailyReport.digits(id);
   need(/^\d{1,2}$/.test(n)&&+n>=1&&+n<=q.systems.length,hint+'请填原专项序号 01 至 13。');
   need(filled(basis)&&!/[万亿]元|[%％]/.test(basis),hint+'请注明按元统计的金额口径。');
   const key=+n+'|'+basis.normalize('NFKC').replace(/\s/g,'').toLowerCase();
   need(!seen.has(key),hint+'同一专项的金额口径重复，请先核对。');seen.add(key);
   const row=q.systems[+n-1];
   const money=s=>{
    const text=dailyReport.digits(s);
    need(/^\d{1,12}(?:\.\d{1,2})?$/.test(text),hint+'金额请填非负元数，最多两位小数。');
    const [whole,fraction='']=text.split('.');
    return BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
   };
   const total=money(base);
   if(cells.length===3){
    row.metrics=[row.metrics,basis+'：'+base+'元'].filter(Boolean).join('\n');
    return;
   }
   const current=money(done),percent=dailyReport.digits(rate);
   need(total>0n&&current<=total,hint+'基准金额须大于零，累计金额不能超过基准金额。');
   need(/^\d{1,3}(?:\.\d{1,2})?$/.test(percent),hint+'进度请填 0 至 100 的数值，最多两位小数。');
   const scale=10n**BigInt((percent.split('.')[1]||'').length);
   need((current*100n*scale+total/2n)/total===BigInt(percent.replace('.','')),hint+'进度与累计金额占基准金额的比例不符。');
   row.metrics=[row.metrics,basis+'：基准金额'+base+'元，累计金额'+done+'元'].filter(Boolean).join('\n');
   row.progress=[row.progress,basis+'金额进度：'+rate+'%'].filter(Boolean).join('\n');
  });
 }
 function fillGroup(q,v,H){
  const G=H.group;
  for(const key of Object.keys(G.rowLabels))q[key]=v[key];
  need(q.companies.length||q.buildings.length,'请至少填写施工单位或楼栋未销项分布，无法列明时请在原编辑器核实。');
  for(const key of H.groups){
   need(!q[key+'Note']||q[key].length,H.profiles[key][0]+'核对说明缺少对应分布。');
   need(q[key].every(r=>filled(r.name)),H.profiles[key][0]+'分布缺少名称。');
  }
  q.systems=G.topics.flat().map((name,i)=>{
   const row=G.topic(name);
   for(const key of ['status',...Object.keys(G.labels)])row[key]=v[topicKey(i)+key];
   return row;
  });
  q.points=aligned(v,'point',point,['location','result'],H.cap);
  need(q.points.length&&q.points.every(r=>filled(r.location)&&filled(r.result)),'五方通话请逐行填写点位和实际测试情况。');
  fillAmounts(q,v.amountProgress,H.cap);
 }
 function fillHandover(q,v){
  const H=dailyReport.handover;
  Object.assign(q,H.dateFields(v.date));
  for(const key of H.groups)q[key]=v[key]?v[key].split('\n').map(line=>pair(line,H.profiles[key][0])):[];
  if(H.group.is(q))return fillGroup(q,v,H);
  for(const key of H.prose)q[key]=v[key];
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
   need(!f.required||(t.title===group?filled(s):s.trim()),'请填写“'+f.label+'”。');
   // Do not trim a multi-row cell as a whole before aligning sibling columns.
   v[f.key]=/^(area|firm|system|point)_/.test(f.key)?s:s.trim();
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
  if(t.title===group){
   const [title,subtitle]=ready.m.items;
   need(title?.field==='handoverTitle'&&subtitle?.field==='handoverTitle'&&dailyReport.handover.group.isTitle(title.text,subtitle.text),
    '集团版主标题和统计日期副标题未能同时生成，请核对。');
  }
  return ready;
 }
 globalThis.letterBatchReports=Object.freeze({define,prepare});
})();
