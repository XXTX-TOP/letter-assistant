// Reconstruct a fresh typed draft. Never use the current filled document as
// a template with a few private keys deleted. Unknown future fields stay out.
const templatePreset=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const docs=node?require('./project.js'):projectDocs;
 const letter=node?require('./letter.js'):letterTools;
 const forms=node?require('./forms.js'):workForms;
 const contracts=node?require('./contract.js'):projectContract;
 const daily=node?require('./daily.js'):dailyReport;
 const fix=node?require('./rectification.js'):rectification;
 const jobs=node?require('./maintenance.js'):maintenance;
 const format='project-template/v1',contact='工作联系函';
 const ensure=(ok,s)=>{if(!ok)throw Error(s||'模板格式不正确，请重新导出。')};
 const pick=(to,from,keys)=>{for(const k of keys)if(Object.hasOwnProperty.call(from,k))to[k]=from[k]};
 const flags=['organization','rows','wording'];
 const allKinds=()=>[...docs.catalog.items.keys()];
 const kind=d=>d.version===1?contact:d.kind;
 function fresh(name){
  if(name===contact)return {version:1,...letter.defaults(),to:'',sync:true,embed:letter.embedDefault,blocks:[],level:'普通'};
  const d=docs.blank(name);
  if(d.daily)d.daily.project='';
  if(d.sheet&&forms.records.get(name).resident){
   const issued=d.sheet.issued;
   d.sheet=forms.blank(name,true);
   if(issued)d.sheet.issued=issued;
  }
  return d;
 }
 // Legacy letter validation fills in missing defaults in place.
 const normalize=d=>d.version===1?letter.validateDraft({...d}):docs.normalize(d);
 function settings(src,opt){
  const family=kind(src);
  const d=fresh(family),{organization:org,rows,wording}=opt;
  if(family===contact){
   pick(d,src,['template','mode','salute','footerMode','embed','typography']);
   if(org)pick(d,src,['org','branch','stem','to']);
   else d.org=d.branch=d.stem=''; // Do not reintroduce a company via letter.defaults().
   if(wording)pick(d,src,['subject','body','closing']);
   if(rows)d.blocks=src.blocks.map(b=>({kind:b.kind,trade:'',place:'',drawing:'',problem:'',advice:'',caption:'',pics:[]}));
  }else{
   pick(d,src,[...Object.keys(docs.choices),...Object.keys(docs.ranges),
    'weekday','embed','branding','showDate','typography','headers','recordCode','effective','tableTitle']);
   if(org)pick(d,src,['issuer','dept','to','venue','masthead','noticeLogos']);
   else if(d.noticeLogos&&src.noticeLogos){
    for(const side of ['left','right']){
     const mark=src.noticeLogos[side];
     d.noticeLogos[side]=typeof mark==='string'?mark:'none';
    }
   }
   if(rows)d.rows=src.rows.map(()=>['','','']);
   if(d.daily){
    const q=d.daily,from=src.daily;
    if(org)q.project=from.project;
    q.omitCoordination=from.omitCoordination;
    q.firms=q.omitCoordination?[]:q.firms;
    if(rows){
     // A previous "no coordination today" is not a statement about the next day.
     if(from.firms.length)q.firms=from.firms.map(f=>({...daily.firm(),name:org?f.name:'',issues:f.issues.map(()=>daily.issue())}));
     if(from.workRates?.length)q.workRates=from.workRates.map(r=>({...daily.workRate(),company:org?r.company:'',trade:r.trade}));
     if(from.trades?.length)q.trades=from.trades.map(r=>daily.trade(r.trade));
     if(from.urgentUnits?.length)q.urgentUnits=from.urgentUnits.map(()=>daily.urgentUnit());
    }
   }else if(d.job){
    if(org)d.job.project=src.job.project;
    d.job.precision=src.job.precision;
    if(rows)d.job.areas=src.job.areas.map(r=>jobs.area(r.name));
   }else if(d.sheet){
    const def=forms.records.get(family);
    // RC-GW-57/58 use sheet.center for a confirmation, not an organization.
    if(org)pick(d.sheet,src.sheet,['issuer','project','organizer','department','company','venue']);
    if(def.assessment)pick(d.sheet,src.sheet,['effectiveOn','formNumber']);
    if(rows&&def.columns)d.sheet.entries=src.sheet.entries.map(()=>forms.entry(def));
    if(wording&&def.resident){
     for(const key of Object.keys(d.sheet))if(/^item\d+$/.test(key))delete d.sheet[key];
     pick(d.sheet,src.sheet,['intro','thanks','headline','salutation','blessing','cooperate','cleanup','itemOrder']);
     for(const key of Object.keys(src.sheet).filter(k=>/^item\d+$/.test(k))){
      const show='show'+key.slice(4);
      // Hidden household-specific text must not become visible on reuse.
      if(src.sheet[show]==='no')d.sheet[show]='no';
      else d.sheet[key]=src.sheet[key];
     }
    }
   }else if(d.contract){
    d.contract=contracts.blank(src.contract.type);
    d.contract.watermark=src.contract.watermark;
    if(org)pick(d.contract,src.contract,['project']);
    if(rows&&d.contract.quotes){
     const initial=d.contract.quotes;
     d.contract.quotes=src.contract.quotes.map((q,i)=>q.label===initial[i]?.label?initial[i]:contracts.quote());
     d.contract.points=src.contract.points.map(()=>contracts.point());
    }
   }else if(d.rect){
    if(fix.titles.includes(src.title)){
     d.title=src.title;
     const defaults=fix.defaults(d.title);
     if(!org)d.to=defaults.to;
     d.closing=defaults.closing;
    }
    pick(d.rect,src.rect,['receipt','log','seal','tone']);
    if(wording)pick(d.rect,src.rect,['basis','actions','reply','late']);
   }else if(d.request){
    pick(d.request,src.request,['category','paper']);
    if(org)pick(d.request,src.request,['project','center']);
   }else if(docs.team.is(family)){
    const v=docs.team.read(family,src.body);
    if(rows&&v)d.body=docs.team.compose(family,docs.team.initial(family,v.rows.length));
   }else if(wording)pick(d,src,['title','body','closing']);
   else if(org&&family===docs.meetingNotice.kind){
    // The structured notice stores its venue inside the full body.
    const m=docs.meetingNotice,parts=m.read(src.body);
    if(parts&&m.compose(parts)===src.body)d.body=m.compose({...m.defaults(),venue:parts.venue});
   }
  }
  // A caller can edit several drafts made from the same in-memory template.
  if(d.headers)d.headers=d.headers.slice();
  if(d.noticeLogos)d.noticeLogos=Object.fromEntries(Object.entries(d.noticeLogos).map(([side,value])=>
   [side,typeof value==='string'?value:{...value}]));
  if(d.typography)d.typography={...d.typography};
  if(src.marks){
   const get=(d,k)=>k.split('.').reduce((a,b)=>a&&Object.hasOwnProperty.call(a,b)?a[b]:undefined,d);
   const keep=Object.entries(src.marks).filter(([k])=>typeof get(d,k)==='string'&&get(d,k)===get(src,k));
   if(keep.length)d.marks=Object.fromEntries(keep.map(([key,ranges])=>[key,ranges.map(r=>r.slice())]));
  }
  return normalize(d);
 }
 // Review the reconstructed draft, never the original file or its name.
 // Keep the user's spelling in the draft. Only the comparison key uses aliases.
 function reviewFields(d){
  const sites=new Map(),details=new Set(),q=d.sheet;
  const knownNames=text=>text.match(/紫樾府|紫境雅苑|融泽府/g)||[];
  function note(label,name){
   const key=letter.projectKey(name);
   if(!key||!name||(!sites.has(key)&&sites.size>=4))return;
   if(!sites.has(key))sites.set(key,{name,labels:new Set()});
   sites.get(key).labels.add(label);
  }
  // Unbranded editions have no preconfigured sites. Compare explicit project
  // names and whole service-centre signatures for review only. Never guess the
  // ledger project from a recipient, phone, apartment, or partial title.
  function namedSite(label,text){
   const check=name=>{
    if(name && /^[一-鿿A-Za-z0-9·()\-]{2,36}$/.test(name)&&!/\d{7,}|^(?:本项目|项目名称|项目|待定|待核实|待填|未知)$/.test(name))note(label,name);
   };
   if(['项目名称','项目简称','项目'].includes(label))check(text);
   if(['署名','发文单位','分公司或部门','项目署名','署名单位','版头'].includes(label)){
    const match=/^(.{2,36}?)(?:客户|物业|社区)服务中心$/.exec(text);
    if(match)check(match[1]);
   }
   // NFKC also folds full-width commas and semicolons to ASCII.
   for(const [,name] of text.matchAll(/(?:^|[\r\n,;。、])项目(?:名称|简称)?:([^\r\n,;。、]{2,36})(?=$|[\r\n,;。、])/g))check(name);
  }
  function field(label,...values){
   for(const raw of values){
    if(typeof raw!=='string'||!raw)continue;
    const text=raw.normalize('NFKC').replace(/[ \t\u200b]+/g,'');
    const names=knownNames(text);
    if(names.length){for(const name of names)note(label,name)}
    else namedSite(label,text);
    if(/(?:^|\D)1[3-9]\d[-‐‑–—]?\d{4}[-‐‑–—]?\d{4}(?!\d)|(?:电话|热线|手机|联系方式)[:(]?\d/.test(text))details.add('联系电话');
    if(/(?:地址|地点|住址):[^_\n]|\d+(?:栋|幢|单元|号楼|室)|[路街巷]\d+号/.test(text))details.add('地址或楼栋');
    if(/(?:签字|签名|签发|签发人|经办人|审批人):[^_\n]/.test(text))details.add('签字或经办人');
   }
  }
  if(q){
   const def=forms.records.get(d.kind);
   if(def?.resident){
    // Hidden household items and conditional text must not trigger an alert.
    for(const row of forms.resident.lines(d.kind,q))field(def.labels[row.id]||'通知内容',row.text);
   }else{
    for(const k of ['project','issuer','company','organizer','department','venue','headline','salutation','scope','address'])
     if(q[k])field(def?.labels[k]||'表单',q[k]);
   }
  }else if(d.version===1||!d.kind&&d.org!=null){
   field('发文单位',d.org);field('分公司或部门',d.branch);field('收文单位',d.to);field('编号前缀',d.stem);
   field('主题',d.subject);field('正文',d.body);field('结语',d.closing);field('附件',d.attachment);
   for(const b of d.blocks||[]){
    if(b.kind==='point')field('图纸问题',b.trade,b.place,b.drawing,b.problem,b.advice);
    else field('图片说明',b.caption);
   }
  }else if(d.daily||d.contract||d.job){
   field('项目',d.daily?.project,d.contract?.project,d.job?.project);
  }else{
   const meeting=docs.isMeeting(d);
   if(d.request){
    field('项目简称',d.request.project);field('项目署名',d.request.center);
    field('请示内容',d.request.terms,d.request.decision);
   }
   if(!meeting){
    field('署名',d.issuer);field('分公司或部门',d.dept);field('主送',d.to);
    field('结语',d.closing);field('附件',d.attachments);field('联系方式',d.contact);
    if(!d.request){field('涉及范围',d.scope);field('时间安排',d.period)}
   }else{
    field('会议地点',d.venue);field('会议主题',d.theme);field('参会人员',d.attendees,d.excused);field('参会人员确认',d.confirmation);
   }
   if(!d.request&&!d.rect&&['red','letter','order','brief'].includes(d.layout))field('版头',d.masthead||d.issuer);
   field('标题',d.title);
   if(d.layout!=='minutes')field('文号',d.number);
   if(d.rect){
    field('房号',d.rect.room);
    for(const [label,,value] of fix.sections(d))field(label||'正文',value);
   }else field('正文',d.body);
   if(!d.request)field('表后说明',d.afterTable);
   if(!d.request&&(d.layout==='table'||d.rows?.some(r=>r.some(s=>s.trim())))){
    field('表格标题',d.tableTitle);
    if(d.grid==='custom')field('表头',...(d.headers||[]));
    for(const row of d.rows||[])field('表格明细',...row);
   }
  }
  const summary=Array.from(sites.values(),({name,labels})=>
   name+'（'+[...labels].slice(0,3).join('、')+(labels.size>3?'等':'')+'）').join('、');
  return {sites,summary,details:[...details]};
 }
 function reuseWarning(d,previous={}){
  const {sites,summary,details}=reviewFields(d),warnings=[];
  if(sites.size>1)warnings.push('模板涉及不同项目，请核对'+summary+'。');
  else if(sites.size){
   const prior=reviewFields(previous);
   if(prior.sites.size===1&&!prior.sites.has(sites.keys().next().value))
    warnings.push('当前稿涉及'+prior.summary+'，模板将带入'+summary+'。');
   else if(prior.sites.size!==1)warnings.push('模板将带入'+summary+'，请确认适用于本次文稿。');
  }
  if(details.length)warnings.push('模板文字可能含有'+details.join('、')+'，请逐项核对。');
  return warnings.join('\n');
 }
 function allowsText(d){
  return !d.daily&&!d.request&&!d.contract&&!d.job&&(!d.sheet||forms.records.get(d.kind).resident)&&!docs.team.is(d.kind);
 }
 function validateName(name){
  ensure(typeof name==='string'&&name.length<=52&&name&&name===name.trim()&&!/^[.]|[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name),'请填写不超过 52 个字符的模板名称，不含特殊符号。');
  return name;
 }
 function create(raw,name,options={}){
  validateName(name);
  ensure(options&&typeof options==='object'&&!Array.isArray(options)&&Object.keys(options).every(k=>flags.includes(k)&&typeof options[k]==='boolean'));
  const src=normalize(raw),opt={organization:false,rows:true,wording:false,...options};
  if(!allowsText(src))opt.wording=false;
  const draft=settings(src,opt);
  return {format,name,options:opt,draft};
 }
 function start(file){
  ensure(file?.format===format&&file.draft&&file.options,'请选择本软件导出的通用模板文件。');
  // Reapply the allowlist on every open. Issuance dates follow today's
  // defaults, while event dates and real decisions always start unconfirmed.
  return create(file.draft,file.name,file.options).draft;
 }
 return {format,kind,fresh,allowsText,allKinds,validateName,create,start,reviewFields,reuseWarning};
})();
if(typeof module!=='undefined')module.exports=templatePreset;
