'use strict';
// One schema for the desktop application, the Windows native adapter and tools.
process.env.TZ='Asia/Shanghai';
const fs=require('node:fs'),path=require('node:path');
const bundled=path.resolve(__dirname,'../engine/src/template-preset.js');
const sourceDir=fs.existsSync(bundled)?path.dirname(bundled):path.resolve(__dirname,'../../../src');
const preset=require(path.join(sourceDir,'template-preset.js'));
const docs=require(path.join(sourceDir,'project.js'));
// Field keys are relative to fieldScope. Empty scope means the draft itself.
// Input types describe the editor controls. Numbers and identifiers are still
// strings in the draft. Computed values should never become new input boxes.
function dailyFields(result){
 const report=require(path.join(sourceDir,'daily.js'));
 const fields=Object.assign({project:'项目名称',month:'报告月份',day:'报告日期（日）'},...report.sections.map(row=>row[1]));
 fields.urgentClosed='加急累计正式销项';
 report.sales.forEach((key,i)=>{
  fields[key+'Total']=report.salesNames[i]+fields.total;
  fields[key+'Closed']=report.salesNames[i]+fields.closed;
 });
 result.fieldScope='daily';
 result.fields=fields;
 result.ratios=report.ratios.map(([key,total,closed,label])=>({key,label,closed,total}));
 result.balances=report.balances.map(([key,total,closed,_,label])=>({key,label,total,closed}));
 for(const {key,label} of [...result.ratios,...result.balances]){
  fields[key]=label;
  result.fieldTypes[key]='computed';
 }
 for(const key of Object.keys(fields))result.fieldTypes[key]??=key==='project'?'text':'digits';
 result.workRates=Object.keys(report.workRate());
 const header=report.workGrid([]).rows[0];
 result.workRateFields=Object.fromEntries(result.workRates.map((key,i)=>[key,header[i+1]]));
}
function sheetFields(result){
 const forms=require(path.join(sourceDir,'forms.js')),def=forms.records.get(result.name);
 result.fieldScope='sheet';
 result.fields=def.labels;
 for(const key of Object.keys(def.labels)){
  const time=key==='time'||def.resident&&forms.resident.times.has(key);
  const choice=def.resident&&forms.resident.choices[key]||def.warning&&key==='level'||def.elevator&&key==='evaluation';
  result.fieldTypes[key]=forms.dates.has(key)?'date':time?'time':choice?'choice':
   def.multi?.includes(key)?'multiline':['paid','due'].includes(key)?'money':'text';
 }
 if(def.columns){
  result.columns=def.columns;
  result.columnPath='sheet.entries';
 }
 if(def.photo)result.photos=true;
 if(def.assessment)result.copies=forms.assessment.copies;
}
function contractFields(result){
 const c=require(path.join(sourceDir,'contract.js'));
 result.fieldScope='contract';
 result.variants=Object.fromEntries(c.variants.map(k=>[k,c.types[k].name]));
 // Only fields shared by all variants are advertised as common. The specific
 // clauses and quote/point tables belong to their selected contract kind.
 result.fields={type:'合同类别',project:'项目名称',number:'合同编号',address:'坐落位置或履行地点',
  'a.name':'甲方单位全称','b.name':'乙方单位全称',tax:'税率（%）',invoice:'发票类型',payment:'付款条件及时限',
  dispute:'争议解决方式',effective:'生效条件',copiesA:'甲方持有份数',copiesB:'乙方持有份数',extra:'补充约定',attachments:'附件名称'};
 for(const k of Object.keys(result.fields))result.fieldTypes[k]=k==='type'?'choice':c.integers.includes(k)?'digits':
  c.percentKeys.includes(k)?'percent':c.long.has(k)?'multiline':'text';
}
function documentFields(result,raw){
 if(raw.version===1){
  result.fields={subject:'主题',to:'收文单位',stem:'文件编号前缀',numberYear:'文号年份',numberMonth:'文号月份',
   seq:'流水号',date:'发文日期',level:'紧急程度',body:'正文',closing:'结语',attachment:'附件名称',
   org:'发文单位',branch:'分公司',agent:'发文经办人',receiver:'收文经办人',signDate:'落款日期',blocks:'现场问题及附图'};
  Object.assign(result.fieldTypes,{numberYear:'digits',numberMonth:'digits',seq:'digits',level:'choice',signDate:'date',blocks:'list'});
  return;
 }
 const common={title:'文书标题',to:'称谓 / 主送',number:'文号',body:'正文',closing:'结语',attachments:'附件说明',
  issuer:'署名单位 / 签署人',dept:'分公司 / 部门',date:'落款日期',contact:'联系方式'};
 if(raw.dispatch){
  result.fields={...common,title:'印发文件名或完整通知标题',to:'主送机关',issuer:'主办机关',dept:'联合发文机关（单独发文留空）',
   date:'成文日期',number:'完整发文字号（与分项二选一）','dispatch.prefix':'主办机关代字','dispatch.year':'年份（留空随成文日期）',
   'dispatch.serial':'发文序号（不加第、不补零）','dispatch.note':'附注此件公开发布（默认关闭）'};
  Object.assign(result.fieldTypes,{'dispatch.year':'digits','dispatch.serial':'digits','dispatch.note':'boolean'});
  return;
 }
 if(raw.request){
  result.fields={...common,body:'请示缘由与拟办方案','request.project':'项目简称','request.category':'请示类别','request.year':'文号年份',
   'request.serial':'流水号','request.center':'客户服务中心','request.terms':'费用及主要条件','request.decision':'费用来源与请示事项'};
  Object.assign(result.fieldTypes,{'request.category':'choice','request.year':'digits','request.serial':'digits',
   'request.terms':'multiline','request.decision':'multiline'});
  return;
 }
 if(raw.rect){
  result.fields={...common,body:'现场情况','rect.room':'房号','rect.serial':'流水号','rect.phone':'收件人联系电话',
   'rect.basis':'整改依据','rect.actions':'整改要求','rect.reply':'回复要求','rect.due':'整改期限',
   'rect.review':'复查要求','rect.late':'逾期处理','rect.service':'送达说明'};
  for(const key of ['basis','actions','review','late','service'])result.fieldTypes['rect.'+key]='multiline';
  result.fieldTypes['rect.serial']='digits';
  return;
 }
 if(raw.job){
  result.fields={title:'报告标题',date:'统计截止日','job.project':'项目名称','job.precision':'闭环率精度',body:'需重点协调及督办事项'};
  result.fieldTypes['job.precision']='choice';
  result.columnPath='job.areas';
  result.columns={name:'板块名称',range:'范围',total:'累计问题',closed:'已闭环',progress:'本期进度'};
  return;
 }
 if(docs.isMeeting(raw)){
  result.fields={title:'会议名称',date:'会议日期',clock:'会议时段',venue:'会议地点',host:'主持人',recorder:'记录人',
   theme:'会议主题',attendees:'参会人员',excused:'请假人员',body:'会议内容',confirmation:'参会人员确认'};
  if(raw.layout==='minutes')Object.assign(result.fields,{recordCode:'表单文件编号',effective:'表单生效时间'});
  else Object.assign(result.fields,{masthead:'版头',number:'文号'});
 }else{
  result.fields=common;
  if(docs.config(raw.kind).publicNotice&&raw.kind!==docs.meetingNotice.kind)Object.assign(result.fields,{scope:'涉及范围',period:'时间安排'});
  if(['red','letter','order'].includes(raw.layout))result.fields.masthead='版头单位';
  // These editors serialize the structured answers into body. Do not suggest
  // nonexistent JSON fields like attendees or plan to their callers.
  if(docs.team.is(raw.kind))result.bodySections=raw.kind===docs.team.plan?['姓名',docs.team.labels.plan,'汇总时间']:
   ['姓名',...Object.values(docs.team.labels),'汇总时间'];
  if(raw.kind===docs.meetingNotice.kind)result.bodySections=['会议时间','会议地点','参会人员','会议议程','会议要求'];
 }
 // Other layouts can optionally add a grid but don't use one by default.
 if(!docs.isMeeting(raw)&&raw.layout!=='table'&&!raw.rows.length&&raw.grid!=='custom')return;
 Object.assign(result.fields,{tableTitle:'明细表标题',afterTable:'表后补充说明'});
 result.columnPath='rows';
 // The first printed column is an automatic serial number, not part of a row.
 const headers=raw.grid==='custom'?raw.headers:docs.grids[raw.grid].slice(1);
 result.columns=Object.fromEntries(headers.entries());
}
function describeDraft(raw){
 const name=preset.kind(raw),info=docs.catalog.items.get(name),layout=raw.layout||info.layout;
 const result={name,group:info.group,layout:docs.catalog.layouts[layout]||layout,guide:info.guide,
  keepWording:!!preset.allowsText(raw),fieldScope:'',fieldTypes:{}};
 if(raw.sheet)sheetFields(result);
 else if(raw.daily)dailyFields(result);
 else if(raw.contract)contractFields(result);
 else{
  documentFields(result,raw);
  for(const key of Object.keys(result.fields))result.fieldTypes[key]??=key==='date'?'date':
   ['body','attachment','attachments','afterTable','confirmation','attendees','excused'].includes(key)?'multiline':'text';
 }
 return result;
}
const describe=name=>describeDraft(preset.fresh(name));
function read(file){
 if(!file||fs.statSync(file).size>120*1024*1024)throw Error('请输入 120 MB 以内的草稿或模板。');
 return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
}
function publish(data,file){
 if(!file||!file.endsWith('.json'))throw Error('输出文件名须以 .json 结尾。');
 const folder=fs.mkdtempSync(path.join(path.dirname(path.resolve(file)),'.preset-'));
 const tmp=path.join(folder,'new');
 try{
  const bytes=JSON.stringify(data,null,2);
  if(Buffer.byteLength(bytes)>2097152)throw Error('模板过大，请精简固定文字。');
  fs.writeFileSync(tmp,bytes,{mode:0o600,flag:'wx'});
  if(fs.readFileSync(tmp,'utf8')!==bytes)throw Error('模板写入后复核失败。');
  fs.linkSync(tmp,file);
 }finally{
  if(fs.existsSync(tmp))fs.unlinkSync(tmp);
  fs.rmdirSync(folder);
 }
}
// Older tools reject this prefix before dispatch, so they cannot silently
// write an incomplete draft for a caller relying on the shared library.
const shared=process.argv[2]==='--require-library';
function run(){
 if(shared&&typeof preset.validateName!=='function')throw Error('请同步更新文书助手的模板引擎和命令行工具。');
 const [task,source,file,name,...args]=process.argv.slice(shared?3:2);
 if(task==='list'&&!file&&(!source||source==='--details')){
  const names=preset.allKinds();console.log(JSON.stringify(source?names.map(describe):names));return;
 }
 if(task==='describe'&&source&&!file){console.log(JSON.stringify(describe(source),null,2));return}
 if(task==='inspect'&&source&&!file){
  const data=read(source),draft=preset.start(data);
  // Only the schema and validated switches leave this process. In particular
  // never echo the original rows, saved wording or organization.
  console.log(JSON.stringify({details:describeDraft(draft),options:data.options},null,2));return;
 }
 if(task==='make'&&name&&args.every(k=>['--organization','--wording','--no-rows'].includes(k))){
  const data=preset.create(read(source),name,{rows:!args.includes('--no-rows'),organization:args.includes('--organization'),wording:args.includes('--wording')});
  preset.start(data);publish(data,file);return;
 }
 if(task==='new'&&source&&file&&!name){publish(preset.fresh(source),file);return}
 if(task==='open'&&source&&file&&!name){publish(preset.start(read(source)),file);return}
 throw Error('用法　list [--details]  /  describe 文种  /  inspect 文件.模板.json  /  new 文种 新草稿.json  /  make 草稿.json 输出.模板.json 名称 [--organization] [--wording] [--no-rows]  /  open 文件.模板.json 新草稿.json');
}
// In shared mode reserve exit 1 for an older tool rejecting the prefix.
try{run()}catch(e){console.error(e.code==='EEXIST'?'输出已存在，请另起文件名。':e.message);process.exitCode=shared?2:1}
