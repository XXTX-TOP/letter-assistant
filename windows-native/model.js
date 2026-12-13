// UI-neutral adapter. All rates, grouping, checks, typography, serial numbers,
// seal positions, headers and OOXML originate in the shared application files.
const windowsModel=(()=>{
 const letter='工作联系函';
 const order=[letter,dailyReport.kind,workForms.elevator[2],...workForms.elevator.slice(0,2),
  '对外通知','公告','温馨提示','会议通知','会议纪要',projectDocs.team.plan,projectDocs.team.report,
  rectification.kind,...workForms.records.keys()];
 const available=Array.from(new Set(order.filter(k=>k===letter||documentCatalog.items.has(k))));
 const emit=(...v)=>__emit(...v.map(x=>String(x??'')));
 const data=(n,png=false)=>(png?'data:image/png;base64,@':'data:image/jpeg;base64,@')+n;
 const writer=makeDocx(letterTools,{logo:data(103),brandVectors:%%ART%%,liftPaper:()=>data(104,true),projectWriter:writeProject,
  requestLogo:data(105),recordLogos:[data(106,true),data(107,true)],contractImages:{service:data(108),job:data(109),watermark:data(110)},
  extra:%%EXTRA%%,footerXml:%%FOOTER%%,packedFont:(i,guid)=>({face:i,guid}),hasOriginalFang:()=>false,
  packageWriter:files=>{
   for(const [name,value] of files){
    if(Number.isInteger(value.face)){__fontpart(name,value.face,value.guid);continue}
    const bytes=typeof value==='string'?encoder.encode(value):value;
    __part(name,bytes.buffer,bytes.byteOffset,bytes.byteLength);
   }
   return 'OK';
  }});
 let d,userKeys=new Set();
 const blank=kind=>{
  if(!available.includes(kind))throw Error('此版本暂未开放该文种。');
  const item=kind===letter?{...defaults(),version:1,sync:true,level:'普通',embed:true,blocks:[]}:projectDocs.blank(kind);
  if(item.sheet?.entries)item.sheet.entries.push(workForms.entry(workForms.records.get(kind)));
  if(kind===workForms.elevator[2])item.sheet.headline='电梯维保进行中';
  return item;
 };
 function at(path){
  const keys=path.split('.'),key=keys.pop();
  let obj=d;
  for(const name of keys){
   if(!Object.prototype.hasOwnProperty.call(obj,name))throw Error('未识别的字段');
   obj=obj[name];
  }
  if(!Object.prototype.hasOwnProperty.call(obj,key))throw Error('未识别的字段');
  return [obj,key];
 }
 function fields(){
  userKeys=new Set();
  function field(k,label,rows=1,max=250){
   const [obj,key]=at(k);
   if(typeof obj[key]!=='string')return;
   userKeys.add(k);
   emit('field',k,label,obj[key],rows,max);
  }
  const section=name=>emit('section',name);
  const date=(k,label)=>field(k,label+'  YYYY-MM-DD',1,10);
  emit('kind',d.kind||letter,d.embed?'1':'0');
  if(!d.kind){
   field('subject','函件主题',1,180);field('to','收文单位',1,90);
   field('body','正文',10,50000);field('closing','结语',2,300);
   section('编号与日期');
   date('date','发文日期');field('seq','流水号',1,3);field('numberYear','编号年份 · 留空跟随发文日期',1,4);
   field('numberMonth','编号月份 · 留空跟随发文日期',1,2);
   field('level','紧急程度 · 普通 / 紧急 / 加急',1,2);field('attachment','附件名称 · 每行一项',3,4000);
   section('发文单位与经办人');
   for(const [k,n] of Object.entries({org:'公司名称',branch:'分公司',stem:'编号前缀',agent:'经办人',receiver:'收文经办人'}))field(k,n);
   if(!d.sync)date('signDate','落款日期');
   return;
  }
  if(d.daily){
   field('daily.project','项目',1,48);
   field('daily.month','月',1,2);field('daily.day','日',1,2);
   const computed=new Set(['open','rate','partial','urgentOpen']);
   for(const [title,group] of dailyReport.sections){
    section(title);
    for(const [k,label] of Object.entries(group))if(!computed.has(k))field('daily.'+k,label,1,8);
    if(!title.startsWith('五、'))continue;
    d.daily.firms.forEach((firm,i)=>{
     const prefix='daily.firms.'+i+'.';
     field(prefix+'name','施工单位 '+(i+1));field(prefix+'range','涉及范围',2,400);
     firm.issues.forEach((_,j)=>{
      field(prefix+'issues.'+j+'.label','问题 '+(j+1));field(prefix+'issues.'+j+'.count','数量',1,8);
     });
     for(const [key,label] of Object.entries({homes:'户数',total:'问题合计',reason:'协调原因',request:'协调事项',
      dueMonth:'反馈月',dueDay:'反馈日',dueHour:'反馈时'}))field(prefix+key,label,['reason','request'].includes(key)?2:1,1000);
    });
   }
   emit('repeat','添加施工单位');return;
  }
  if(d.sheet){
   const def=workForms.records.get(d.kind);
   for(const [key,label] of Object.entries(def.labels)){
    if(key==='itemOrder')continue;
    const multi=def.multi?.includes(key)||/^(?:item\d+|access|remark|intro|thanks|review|message|advice|cooperate|blessing)$/.test(key);
    if(workForms.dates.has(key))date('sheet.'+key,label);
    else field('sheet.'+key,label,multi?3:1,workForms.limit(def,key));
   }
   if(def.columns){
    d.sheet.entries.forEach((row,i)=>{
     section((def.schedule?'维保区域 ':'明细 ')+(i+1));
     for(const [k,label] of Object.entries(def.columns)){
      field('sheet.entries.'+i+'.'+k,label+(k==='days'?' · 多个日期用逗号分隔':''),k==='area'||k==='content'?2:1,workForms.limit(def,k,true));
     }
    });
    emit('repeat',def.schedule?'添加维保区域':'添加明细');
   }
   return;
  }
  field('title',projectDocs.noticeEnding(d.kind)?'通知事项或完整标题':'标题',1,180);
  if(projectDocs.isMeeting(d)){
   field('venue','会议地点');field('clock','会议时间');field('host','主持人');field('recorder','记录人');
   field('attendees','出席人员',3,2500);field('excused','请假人员',2);field('recordCode','记录编号');
  }else if(!projectDocs.team.is(d.kind))field('to','称谓或主送对象',1,150);
  if(d.rect){
   field('rect.room','房号');field('rect.serial','整改编号');field('rect.phone','联系电话');
   field('rect.basis','整改依据',2,3000);
  }
  field('body',d.rect?'现场事实':'正文',9,50000);
  if(d.rect)for(const [k,n] of Object.entries({actions:'整改要求',reply:'反馈时限',due:'整改时限',review:'复查要求',late:'逾期处理',service:'送达说明'}))
   field('rect.'+k,n,k==='due'||k==='reply'?1:3,rectification.schema[k]);
  field('closing','结语',2,300);field('issuer','署名单位');field('dept','部门');
  if(d.showDate||projectDocs.isMeeting(d))date('date','日期');
  if(!d.rect)field('number','文件编号');
  field('attachments','附件清单',3,3000);
 }
 function inputs(values){
  for(const [path,value] of Object.entries(values)){
   if(path==='embed'){d.embed=value==='1';continue}
   if(!userKeys.has(path)||typeof value!=='string')throw Error('字段格式错误');
   const [obj,key]=at(path),old=obj[key],v=value.replace(/\r\n?/g,'\n');
   if(v===old)continue;
   if(d.marks?.[path]){
    const next=textMarks.edit(d.marks[path],old,v);
    if(next.length)d.marks[path]=next;else delete d.marks[path];
   }
   obj[key]=v;
  }
  if(d.daily)dailyReport.calculate(d.daily);
  if(!d.kind&&d.sync)d.signDate=d.date;
 }
 function modelFor(doc,strict){
  if(!doc.kind){
   if(strict){
    if(!doc.org.trim()||!doc.subject.trim()||!doc.body.trim())throw Error('请填写发文单位、函件主题和正文。');
    return prepare(doc).m;
   }
   return letterModel(doc);
  }
  if(projectDocs.noticeEnding(doc.kind))doc={...doc,title:projectDocs.completeTitle(doc.kind,doc.title)};
  return strict?projectDocs.prepare(doc).m:projectDocs.model(projectDocs.normalize(doc),true);
 }
 function draw(m){
  const g=m.geo;
  emit('page',g.w,g.h,g.l,g.printTop||g.t,g.width,g.h-g.safeBottom,m.liftPaper?104:!m.project?103:m.record?106:0,
   m.project&&m.pageStyle==='none'?0:1,m.subject||d.kind||letter);
  function paragraph(p){
   emit('p',p.text,p.size,p.line,p.align,p.indent||0,p.before||0,p.after||0,p.left||0,p.bold?1:0,p.font==='宋体'?1:0,
    p.color||'161616',p.keep?1:0,p.underline?1:0,
    (p.marks||[]).map(([a,b,bits,c])=>[a,b,bits,c||'-'].join(' ')).join(';'));
  }
  function put(text,size=14,opts={}){
   if(text)paragraph({text,size,line:520,align:'left',...opts});
  }
  function table(widths,rows,pad){
   emit('table',widths.join(','),pad);
   for(const row of rows){
    emit('row',row.height);
    for(const c of row.cells){
     emit('cell',c.span,c.down||1,c.merge==='continue'?1:0,c.fill||'',c.top?1:0);
     for(const p of c.paras)paragraph({...p,font:'宋体'});
    }
   }
   emit('end');
  }
  if(!m.project){
   emit('logo');
   put(letter,22,{line:730,before:120,align:'center',font:'宋体'});
   put('文件编号：'+m.no+'　　紧急程度：'+m.level+'　　 发文时间 '+m.stamp,10.5,{line:465,font:'宋体'});
   table(col,m.rows.map((row,i)=>({height:813,cells:row.map((text,j)=>({span:1,paras:text.split('\n').map((value,k)=>
    ({text:value,size:10.5,line:340,align:'center',marks:m.rich?.rows[i][j][k]}))}))})),35);
   put(m.subjectLines.join('\n'),14,{marks:textMarks.join(m.subjectLines,m.rich?.title),before:100,after:60,bold:true,underline:true,font:'宋体',keep:true});
   put(m.greeting,14,{keep:true,marks:m.rich?.greeting});
   m.body.forEach((p,i)=>put(p,14,{indent:isHeading(p)?0:2,keep:isHeading(p),marks:m.rich?.body[i]}));
   put(m.closing,14,{indent:2,marks:m.rich?.closing});
   m.attachments.forEach((s,i)=>put(s,14,{indent:2,marks:m.rich?.attachments[i]}));
   put(m.sign.join('\n'),14,{align:'center',left:Math.max(0,g.width-Math.round(280*m.signWidth)),before:520,line:480,marks:textMarks.join(m.sign,m.rich?.sign)});
  }else{
   if(m.record)put(m.kind,16,{font:'宋体',align:'center',bold:true,before:20,after:150});
   for(const b of m.items){
    if(b.pageBefore)emit('break');
    if(b.type==='p')paragraph(b);
    else if(b.type==='sheetPage'){
     table(b.widths,b.rows,b.margin);
     if(b.note)put(b.note,10.5,{line:290,font:'宋体'});
    }else if(b.type==='grid'||b.type==='form'){
     const form=b.type==='form';
     table(b.widths,b.rows.map((row,i)=>({height:b.heights?.[i]||420,
      cells:row.map((s,j)=>({span:form&&i===1&&j===1?3:1,paras:[{text:s,size:11,line:310,align:'center'}]}))})),38);
    }else if(b.type==='signBox')put(b.label,12,{after:b.height});
   }
  }
  const q=d.daily;
  emit('status',q?'未销项 '+(q.open||'—')+' 条    销项率 '+(q.rate||'—')+'    未整户销项 '+(q.partial||'—')+' 户    加急未销项 '+(q.urgentOpen||'—')+' 条':
   m.liftPaper?'本月维保 '+workForms.visits(d.sheet).rows.length+' 次 · 已按区域和日期排序':m.no||d.kind||letter);
 }
 return async(op,raw)=>{
  if(op==='list'){available.forEach(k=>emit('menu',k));return ''}
  if(op==='init'){d=blank(raw);fields();return ''}
  if(op==='load'){
   const saved=JSON.parse(raw);
   const next=saved.format===projectDocs.format?projectDocs.normalize(saved):validateDraft(saved);
   if(!available.includes(next.kind||letter))throw Error('该文种请用完整编辑器打开。');
   if(next.blocks?.length||next.sheet?.photos?.length)throw Error('带现场图片的草稿请用完整编辑器打开，避免遗漏附件。');
   d=next;fields();return '';
  }
  if(op==='set'){inputs(JSON.parse(raw));return ''}
  if(op==='mark'){
   const [name,start,end,mode]=JSON.parse(raw);
   if(!userKeys.has(name)||!['color','bold','underline','clear'].includes(mode))throw Error('请在正文中选择需要处理的文字。');
   const [obj,key]=at(name),value=obj[key];
   if(!(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&start<end&&end<=value.length))throw Error('请先选中文字。');
   const list=textMarks.set(d.marks?.[name],start,end,mode,'C00000',name==='subject'&&(mode==='bold'||mode==='underline'));
   const marks={...d.marks};
   if(list.length)marks[name]=list;else delete marks[name];
   textMarks.validate({...d,marks});
   if(Object.keys(marks).length)d.marks=marks;else delete d.marks;
   return '';
  }
  if(op==='append'){
   if(d.daily){if(d.daily.firms.length>=30)throw Error('每份日报最多 30 家施工单位。');d.daily.firms.push(dailyReport.firm())}
   else if(d.sheet?.entries){if(d.sheet.entries.length>=100)throw Error('请分批填报。');d.sheet.entries.push(workForms.entry(workForms.records.get(d.kind)))}
   fields();return '';
  }
  if(op==='preview'){draw(modelFor(d,false));return ''}
  if(op==='print'){draw(modelFor(d,true));return ''}
  if(op==='review')return JSON.stringify(dispatchRules.extract(d,modelFor(d,true)));
  if(op==='draft')return JSON.stringify(d);
  if(op==='docx')return writer(modelFor(d,true));
  throw Error('无效操作');
 };
})();
async function nativeRequest(action,raw){return await windowsModel(action,raw)}
