// Table field names and template identifiers are separate. Rendering always uses the project's real model.
;(()=>{
 'use strict';
 const need=(ok,m)=>{if(!ok)throw Error(m)};
 const field=(key,label,required=false,help='',example='',format='text',choices=[])=>({key,label,required,help,example,format,choices});
 const identity=()=>field('recordId','记录ID',true,'同一份文件终身沿用的唯一文本，如 A-0001。切勿用 Excel 行号。EXAMPLE- 开头的行只作演示。','EXAMPLE-001');
 const serial=(required=false)=>field('docNo','文号',required,'填完整已核文号，或在导入时启用独立编号。更新同一记录保留原号。');
 const day=(label='成文日期')=>field('date',label,true,'按原稿填写 YYYY-MM-DD，保留为文本。','2026-12-31','date');
 const subject=(label='标题')=>field('title',label,true,'填写完整标题，勿省略文种。','关于核对设备资料的通知');
 const paragraphs=(label='正文')=>field('body',label,true,'多段内容在同一单元格内换行。','请核对资料清单及原始记录。');
 const issuer=()=>field('issuer','署名单位',true,'按实际单位填写，系统不会代填。','示例服务中心');
 const officialName='工作联系函',revision='2027.01-b1';
 const adapters=()=>[globalThis.letterBatchResident,globalThis.letterBatchDispatch,globalThis.letterBatchReports];
 function descriptor(id,title,group,fields,mode,help='',blocked=''){
  const labels=new Set();
  for(const f of fields){
   const original=f.label;let i=1;
   while(labels.has(f.label))f.label=original+'（'+(++i)+'）';
   labels.add(f.label);
  }
  const numbered=fields.some(f=>f.key==='docNo');
  return {id,title,group,fields,version:revision,mode,help,blocked,numbered};
 }
 function define(kind){
  const c=documentCatalog.items.get(kind);need(c,'请选择已有模板。');
  const id='catalog/'+kind,group=c.group;
  function make(mode,fields,help){return descriptor(id,kind,group,[identity(),...fields],mode,help)}
  function unsupported(reason){return descriptor(id,kind,group,[],'unavailable','',reason)}
  for(const adapter of adapters()){
   const spec=adapter?.define(kind);
   if(spec)return {...descriptor(id,kind,group,spec.fields,spec.mode,spec.help,spec.blocked),manualOnly:!!spec.manualOnly};
  }
  if(kind===officialName)return make('letter',[
   serial(true),day('发文日期'),field('subject','主题',true,'与联系函编辑器使用同一个主题栏。','关于核对设备台账的函'),
   field('to','收文单位',true,'请填写完整接收方。','示例工程部'),field('org','发文单位',true,'按实际单位填写。','示例服务中心'),
   field('branch','发文部门'),field('agent','发文经办人'),field('receiver','收文经办人'),
   field('level','紧急程度',false,'留空使用普通。','普通','text',['普通','加急','紧急']),paragraphs(),
   field('closing','结束语'),field('attachment','附件说明',false,'每行一项，仅列名称，请单独核对实际附件。')
  ],'完整文号须为「前缀-年份-月份-三位流水号」，如 LH-2026-12-001。首期必须核对号码。');
  if(workForms.records.has(kind)){
   const def=workForms.records.get(kind);
   if(def.resident)return unsupported('此模板包含可增删的住户通知事项。请在原模板核对事项顺序和日期。');
   if(def.assessment||def.interview)return unsupported('涉及考核或逐段约谈，需在原表单核实人员、权限与签署栏。');
   const use=Object.entries(def.labels).filter(([k,label])=>!/Sign$|^(?:officer|director)(?:Date)?$/.test(k)&&!/签章|签字|签名|盖章|签发|签收|审批意见|签署|签批/.test(label));
   if(!use.length)return unsupported('当前表格没有可安全填写的普通字段。');
   const fields=use.map(([k,title])=>{
    const date=workForms.dates.has(k),money=k==='paid'||k==='due';
    return field('sheet_'+k,title,k==='project'||k==='job'||k==='day'&&kind===workForms.incident,
      date?'日期使用 YYYY-MM-DD。':money?'非负金额，最多两位小数。':k==='evaluation'?'仅使用此表已有的评价代码。':'最多 '+workForms.limit(def,k)+' 字。','',date?'date':money?'decimal':'text',k==='evaluation'?['1','2']:[]);
   });
   for(const [k,title] of Object.entries(def.columns||{})){
    fields.push(field('column_'+k,'明细·'+title,false,'每个明细一行，所有明细列行数相同。每项最多 '+workForms.limit(def,k,true)+' 字。'));
   }
   return make('form',fields,'采用源表的普通文字和明细字段。签章、图片与附件在原编辑器核对。表单代号不占用发文流水。');
  }
  if(projectDocs.team.is(kind)){
   const report=kind===projectDocs.team.report;
   const fields=[subject(report?'日报标题':'分工标题'),field('name','人员或班组',true,'一行一份文稿，填写该份的责任人或班组。','示例班组')];
   for(const [key,label] of Object.entries(projectDocs.team.labels))if(report||key==='plan'){
    fields.push(field('team_'+key,label,key==='plan','按本期实际填写。',key==='plan'?'核对设备台账':''));
   }
   fields.push(field('when','汇总时间',false,'24 小时制 HH:MM。','17:00'),field('summary','汇总说明'));
   return make('team',fields,'使用原分工或工作日报模型。每条生成单独一份，留空的状态不会替你推断。');
  }
  const special=projectDocs.blank(kind);
  if(special.dispatch||special.job||special.handover||special.daily||special.request||special.contract||special.rect){
   return unsupported('需要核实原模板的分项、计算、会签或专用编号。请暂在原编辑器填写。');
  }
  if(projectDocs.isMeeting(special)){
   return make('meeting',[subject('会议名称'),day('会议日期'),field('venue','会议地点',true,'按实填写。','示例会议室'),
    field('clock','会议时间'),field('host','主持人'),field('recorder','记录人'),field('theme','会议主题'),field('attendees','参会人员'),
    field('excused','请假人员'),paragraphs('会议内容'),field('recordCode','表单标识',false,'原表格栏内标识。与发文字号分开。'),
    ...(special.layout==='minutes'?[field('effective','表单生效日期',false,'沿用原表标识。')]:[])],
    '复用会议类模板，会议表头标识独立填写，不使用工作联系函的文号。');
  }
  const fields=[subject(),day(),issuer(),field('dept','部门'),field('to','主送对象',!!c.recipient,'收文对象，按实际情况填写。'),paragraphs(),
   field('closing','结束语'),field('attachments','附件说明',false,'多项按行填写。'),field('contact','联系方式')];
  if(['red','letter','order'].includes(c.layout))fields.push(field('masthead','版头单位',false,'留空时使用已填写的署名单位。'));
  if(c.layout!=='table')fields.splice(1,0,serial(c.layout==='order'));
  if(c.layout==='table'){
   fields.find(k=>k.key==='body').required=false;
   for(let j=0;j<3;j++)fields.push(field('grid'+j,'明细·'+special.headers[j],false,'单元格内每行一条。第一栏不能为空。'));
  }
  return make('general',fields,c.guide+(c.layout==='table'?'。正文与工作事项至少填写一项。':'。保持现有模板的段落和版式。'));
 }
 function linesFor(keys,values){
  const lists=keys.map(k=>values[k]?String(values[k]).replace(/\r\n?/g,'\n').split('\n'):[]);
  const size=Math.max(0,...lists.map(a=>a.length));
  need(size<=200&&lists.every(a=>!a.length||a.length===size),'请核对明细列的行数，最多 200 条。');
  return Array.from({length:size},(_,r)=>lists.map(a=>a[r]||''));
 }
 function makeForm(d,v){
  const def=workForms.records.get(d.kind),q=workForms.blank(d.kind);
  for(const k of Object.keys(def.labels))q[k]=v['sheet_'+k]||'';
  const cols=Object.keys(def.columns||{});
  if(cols.length){
   const rows=linesFor(cols.map(k=>'column_'+k),v);
   q.entries=rows.map(row=>Object.fromEntries(cols.map((k,i)=>[k,row[i]])));
   need(!rows.some(row=>!row.some(s=>s.trim())),'表单明细含完全空白的行，请先清理。');
  }
  need(Object.keys(def.labels).some(k=>q[k].trim())||q.entries?.length,'请至少填入一项表单内容。');
  d.sheet=q;
 }
 function prepare(t,v,number=''){
  need(!t.blocked&&!t.custom,'请选择当前版本支持的内置模板。');
  for(const adapter of adapters()){
   if(!adapter)continue;
   const spec=adapter.define(t.title);
   if(!spec)continue;
   need(t.mode===spec.mode&&!spec.blocked,'需要重新选择对应的模板。');
   return adapter.prepare(t,v,number);
  }
  const get=k=>v[k]||'';
  if(t.mode==='letter'){
   const match=/^(.+[^-]|[^-])-((?:19|[2-9]\d)\d{2})-(0[1-9]|1[0-2])-(\d{3})$/.exec(number);
   need(match&&match[4]!=='000','工作联系函请先填写有效完整文号，或确认按月编号。');
   const data={date:v.date,signDate:v.date,stem:match[1],numberYear:match[2],numberMonth:match[3],seq:match[4],level:get('level')||'普通',embed:false};
   for(const k of ['subject','to','org','branch','agent','receiver','body','closing','attachment'])data[k]=get(k);
   const prepared=letterTools.prepare(data);need(prepared.m.no===number,'文号经格式化发生变化，请核对原值。');
   return prepared;
  }
  const d=projectDocs.blank(t.title);
  Object.assign(d,{embed:false,branding:false,issuer:'',dept:'',venue:'',date:'',body:'',to:''});
  if(t.mode==='form')makeForm(d,v);
  else if(t.mode==='team'){
   need(!get('when')||/^([01]\d|2[0-3]):[0-5]\d$/.test(v.when),'汇总时间请使用 HH:MM。');
   const q=projectDocs.team.initial(t.title,1);
   q.when=get('when');q.summary=get('summary');q.rows[0].name=get('name');
   for(const k of projectDocs.team.keys)q.rows[0][k]=get('team_'+k);
   d.title=get('title');d.body=projectDocs.team.compose(t.title,q);
   need(projectDocs.team.read(t.title,d.body),'工作日报和人员分工各栏请使用单行文字。');
  }else{
   for(const f of t.fields)if(Object.hasOwn(projectDocs.schema,f.key))d[f.key]=get(f.key);
   d.number=number;
   if(d.layout==='table'){
    d.rows=linesFor(['grid0','grid1','grid2'],v);
    need(get('body').trim()||d.rows.length,'请填写正文或工作事项。');
   }
  }
  const ready=projectDocs.prepare(d);
  need(!number||ready.d.number===number,'文号与模板生成的显示结果不同，请按照原模板格式填写。');
  return ready;
 }
 let all;
 function list(){
  return all||=(Array.from(documentCatalog.items.keys(),define));
 }
 globalThis.letterBatchCatalog=Object.freeze({list,prepare,field,identity,serial,revision});
})();
