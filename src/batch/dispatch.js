// Explicit, template-specific numbers only. Record IDs belong to the ledger, never to the printed form.
;(()=>{
 'use strict';
 const notice='印发通知',rect='整改通知书',request='项目请示';
 const need=(ok,msg)=>{if(!ok)throw Error(msg)};
 function define(kind){
  if(![notice,rect,request].includes(kind))return null;
  const C=globalThis.letterBatchCatalog,f=C.field;
  const isRect=kind===rect,isNotice=kind===notice;
  const numberHelp=isNotice?'按原件填写机关代字〔四位年份〕正整数号，不补零。':
   isRect?'填写完整整改编号，保留前导零，不含“编号：”。':'填写原请示页眉完整文号。';
  const fields=[
   C.identity(),{...C.serial(true),help:numberHelp+' 仅人工核号。'},
   f('date','成文日期',true,'按原件填写 YYYY-MM-DD。','','date'),
   f('title','标题',true,isRect?'只选标题，房号另填。':isNotice?'填以“通知”结尾的完整标题。':'完整标题包含项目简称，以“请示”结尾。',
    '','text',isRect?rectification.titles.slice():[]),
   f('to',isRect?'受送达人':'主送对象',true,isRect?'不含房号及“致”字。':'按原件填写。'),
   f('body',isRect?'现场情况':isNotice?'正文':'请示缘由与方案',true,'多段内容在同一单元格内换行。')
  ];
  if(isRect)fields.push(
   f('room','房号',true,'楼栋和房号用短横线连接，整列按文本填写。'),
   f('phone','受送人联系电话'),f('basis','依据与风险说明'),
   f('actions','整改要求',true),f('reply','反馈时限'),f('due','完成时限',true),
   f('review','资料提交与复查要求'),f('late','逾期处理要求')
  );
  if(kind===request)fields.push(
   f('project','项目简称',true),f('terms','费用与主要条件'),
   f('decision','提请决定事项',true,'仅填申请内容，审批意见另行办理。')
  );
  fields.push(f('closing','结束语'),f('attachments','附件说明',false,'每行一个名称，实际附件另行核对。'),
   f('contact','发文方联系方式'),f('issuer',isNotice?'主办机关':'署名单位',true),
   f('dept',isNotice?'联合发文机关':isRect?'署名部门':'分公司',kind===request));
  if(kind===request)fields.push(f('center','落款项目单位',true,'按原件填写完整名称。'));
  return {mode:'Dispatch',manualOnly:true,fields,
   help:numberHelp+' 仅生成草稿。会签、审批、发布、盖章及送达均需人工办理。'};
 }

 function prepare(t,v,no){
  const kind=t.title,spec=define(kind);
  need(spec&&!t.custom,'请选择支持的内置发文模板。');
  need(!t.blocked,t.blocked);
  need(!t.series,'此模板仅支持人工核号，请关闭自动编号。');
  const d=projectDocs.blank(kind);
  // Clear even the non-visible defaults before serializing a draft for later reuse.
  for(const key of Object.keys(projectDocs.schema))d[key]='';
  Object.assign(d,{embed:false,branding:false,weekday:false,showDate:true});
  if(d.rect){
   d.noticeLogos={left:'none',right:'none'};
   Object.assign(d.rect,{seal:false,log:false,handDate:'',receipt:'single'});
  }
  if(d.dispatch)d.dispatch.note=false;
  const detail=d.rect||d.request;
  for(const {key,label,required,choices} of spec.fields){
   const raw=Object.hasOwn(v,key)?v[key]??'':'';
   const value=key==='docNo'&&no?no:raw;
   need(typeof value==='string'&&(!required||value.trim()),'请核对'+label+'。');
   need(!choices.length||choices.includes(value),'请从列表选择'+label+'。');
   if(key==='recordId'){
    need(!value.trim().startsWith('EXAMPLE-'),'示例行不能生成文稿。');
   }else if(key==='docNo'){
    need(!raw||raw===value,'原文号与本次填写不一致，请核对。');
    // A reserved monthly letter number must not migrate to a different register.
    need(!/-\d{4}-\d{2}-\d{3}$/.test(value.normalize('NFKC').replace(/\s/g,'')),
     '请使用本模板独立文号，不能套用工作联系函流水号。');
    d.number=value;
   }else if(Object.hasOwn(projectDocs.schema,key))d[key]=value;
   else detail[key]=value;
  }
  if(kind===notice){
   need(d.title.trim().endsWith('通知'),'请填写完整通知标题。');
  }else{
   // The notice importer also accepts ASCII brackets. Preserve the request
   // template's own branch + project + [year] + three-digit serial first.
   const prefix=kind===request?d.dept.trim()+d.request.project.trim():'';
   const ownRequest=prefix&&d.number.startsWith(prefix)&&/^\[[1-9]\d{3}\]\d{3}号$/.test(d.number.slice(prefix.length));
   need(ownRequest||!projectDocs.dispatch.parseNumber(d.number),'不能套用印发通知文号。');
   if(kind===rect){
    need(!/\[\d{4}\]\d{1,3}号$/.test(d.number.normalize('NFKC')),'不能套用项目请示文号。');
   }else{
    need(!/整字.*第\s*\d+\s*号/.test(d.number),'不能套用整改编号。');
    need(d.title.includes(d.request.project.trim())&&d.title.trim().endsWith('请示'),'请示标题须包含项目简称并以“请示”结尾。');
   }
  }
  const ready=projectDocs.prepare(d);
  // The notice model splits its number into prefix/year/serial and clears d.number.
  need(ready.m.no===d.number,'文号排版后与原件不一致，请按原件核对完整文号。');
  return ready;
 }
 globalThis.letterBatchDispatch=Object.freeze({define,prepare});
})();
