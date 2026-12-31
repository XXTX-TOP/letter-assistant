// The imported table is immutable. A plan is a preview, never an authority to replace a file.
;(()=>{
 'use strict';
 const C=letterBatchCatalog,R=letterBatchRender,L=letterBatchLedger;
 const ensure=(ok,why)=>{if(!ok)throw Error(why)};
 const clean=v=>String(v??'').normalize('NFKC').trim().toLowerCase();
 const pending=x=>['create','update'].includes(x.action);
 const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
 const readable=error=>error?.name==='QuotaExceededError'?'本机存储空间不足。当前行未写入。':String(error?.message||'本行生成失败。').slice(0,260);
 const manifestName='生成清单.json';
 async function read(t,file){
  const result=await letterBatchReader.read(file),meta=result.template;
  ensure(!meta||meta.id===t.id,'该填写表来自另一模板。请切换到「'+meta?.title+'」，或下载本模板的样表。');
  ensure(!meta||meta.version===t.version,'原样表所用的模板已经变化。请下载新样表，对照字段后再填入。');
  const sheet=result.sheets[0],warnings=[...result.warnings];
  if(!meta)warnings.push('此表缺少模板标识，请逐一确认列对应关系。');
  const mapping=autoMap(t,sheet.headers);
  return {sheet,warnings,mapping,meta};
 }
 function autoMap(t,headers){
  const map=Object.create(null),occupied=new Set();
  for(const f of t.fields){
   // Custom slot numbers are implementation details and can change when a
   // paragraph moves. Never treat them as aliases for human column names.
   const names=t.custom?[clean(f.label)]:[clean(f.key),clean(f.label)];
   const hits=headers.flatMap((v,i)=>names.includes(clean(v))?[i]:[]);
   const found=hits.length===1&&!occupied.has(hits[0]);
   map[f.key]=found?hits[0]:-1;
   if(found)occupied.add(hits[0]);
  }
  return map;
 }
 function fields(t,sheet,mapping){
  const cols=new Set();
  for(const f of t.fields){
   const i=mapping[f.key];
   ensure(i===-1||Number.isInteger(i)&&i>=0&&i<sheet.headers.length,'列对应关系无效。');
   ensure(i>=0||!f.required||f.key==='docNo'&&t.series,'请选择「'+f.label+'」的对应列。');
   if(i<0)continue;
   ensure(!cols.has(i),'同一列不能重复分配。请核对「'+f.label+'」。');
   cols.add(i);
  }
  return sheet.headers.flatMap((header,i)=>cols.has(i)?[]:[header||'第 '+(i+1)+' 列']);
 }
 function configure(t,options={}){
  ensure(t&&!t.blocked&&t.fields.length,'请选择支持的模板。');
  const series=options.series;
  if(!series)return {...t,series:null};
  ensure(t.numbered,'该文种不使用公文编号。');
  ensure(!t.manualOnly,'该模板须逐份核对完整文号，不能套用其他流水。');
  const {prefix,start,width}=series;
  ensure(typeof prefix==='string'&&prefix.trim()===prefix&&/^[^\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]{1,52}$/u.test(prefix),'请填写已确认的完整编号前缀，不能含控制字符。');
  ensure(Number.isSafeInteger(start)&&start>=1&&Number.isInteger(width)&&width>0&&width<=12&&String(start).length<=width,'请按台账填写起始序号及 1 至 12 位流水号宽度。');
  if(t.mode==='letter')ensure(width===3&&/^.+-(?:19|[2-9]\d)\d{2}-(?:0[1-9]|1[0-2])-$/.test(prefix),'联系函请明确指定「前缀-年份-月份-」及三位流水号。');
  return {...t,series:{scope:t.id,prefix,start,width}};
 }
 function validateMask(mask){
  ensure(typeof mask==='string'&&mask.trim()&&mask.length<=110&&!/[{}\\/:*?"<>|\u0000-\u001f]/.test(mask.replace(/\{(模板|标题|记录ID|序号|文号)\}/g,'')),
    '文件名可用普通文字和 {序号}、{模板}、{标题}、{记录ID}、{文号}。');
  return mask;
 }
 // A contract may have an explicitly agreed number. It is never a dispatch
 // request. Reserve only within this template, on the same output transaction.
 function agreementNumbers(t,rows,previous,claims){
  const history=new Map(previous.map(h=>[h.id,h]));
  const used=new Map(),batch=new Map();
  for(const c of claims)if(c.templateId===t.id&&c.contractNo)used.set(L.agreementKey(c.contractNo),c.id);
  for(const r of rows){
   const v=r.values,id=String(v.recordId||'').trim().normalize('NFC');
   if(letterBatchRecords.example(id))continue;
   const prior=history.get(id)?.contractNo;
   if(prior){
    if(v.contractNo&&L.agreementKey(v.contractNo)!==L.agreementKey(prior))r.issues.push('原合同编号已登记，不能随导入表自动更改。');
    v.contractNo=prior;
   }
   if(!v.contractNo)continue;
   const key=L.agreementKey(v.contractNo);
   if(!key||/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u.test(v.contractNo)){
    r.issues.push('合同编号含空白或不可见控制字符，请重新核对。');continue;
   }
   if(used.has(key)&&used.get(key)!==id)r.issues.push('合同编号已由其他记录登记。');
   if(!batch.has(key))batch.set(key,[]);
   batch.get(key).push(r);
  }
  for(const list of batch.values())if(list.length>1)for(const r of list)r.issues.push('本批合同编号重复。');
 }
 async function plan(t,sheet,mapping,options={}){
  t=configure(t,options);
  const mask=validateMask(options.mask??'{序号}-{标题}');
  const ignored=fields(t,sheet,mapping);
  ensure(!ignored.length||options.ignore===true,'请先确认未映射列将被忽略。');
  const identifiers=new Set(['recordId','docNo','contractNo','sheet_employeeId']);
  const rows=sheet.rows.map(row=>{
   const values=Object.create(null),issues=[...row.issues];
   for(const f of t.fields){
    const i=mapping[f.key];
    values[f.key]=i<0?'':row.cells[i]??'';
    const kind=i<0?null:row.kinds?.[i];
    if(!kind||!values[f.key])continue;
    if(identifiers.has(f.key)&&kind!=='text'&&kind!=='padded')
     issues.push('「'+f.label+'」须为文本或已明确补零的编号。请核对前导零。');
    else if(['money','currency','amount','decimal','金额'].includes(f.format)&&!['number','text'].includes(kind))
     issues.push('「'+f.label+'」需要明确的原始数值，请核对格式和单位。');
   }
   return {line:row.line,values,issues};
  });
  ensure(rows.length,'请填写「数据」表。示范表不会用于生成。');
  await filing.flush();
  const epoch=L.epoch(),{previous,claims,reserved}=await L.snapshot(t);
  if(t.mode==='Contract')agreementNumbers(t,rows,previous,claims);
  const occupied=claims.filter(c=>c.docNo).map(c=>({...c,scope:t.id}));
  for(const docNo of reserved)occupied.push({scope:t.id,docNo});
  const validated=new Set();
  let proposing=0;
  async function checkAllocation(item,candidate){
   if(++proposing%24===0)await pause();
   if(t.mode==='letter'&&!t.series.prefix.endsWith('-'+item.values.date.slice(0,7)+'-'))
    return '发文日期与选择的编号年月不一致。请按台账分批核对。';
   if(!t.custom){
    try{C.prepare(t,item.values,candidate);validated.add(item)}
    catch(e){return readable(e)}
   }
  }
  const result=await letterBatchRecords.plan({template:t,rows,previous,occupied,complete:!!options.complete,checkAllocation});
  const omitted=t.fields.filter(f=>mapping[f.key]===-1&&f.key!=='docNo');
  const warn=(r,m)=>{r.issues.push(m);r.action='blocked'};
  for(const [i,row] of result.items.entries()){
   if(i&&i%24===0)await pause();
   if(!pending(row))continue;
   if(row.previous&&row.previous.templateVersion!==t.version&&!options.revised){
    warn(row,'模板内容已变化，请在设置中确认新模板后另存版本。');continue;
   }
   if(t.custom&&row.previous){
    try{await difference(t,row)}
    catch(error){warn(row,readable(error));continue}
   }
   if(row.previous&&omitted.length){
    // An absent column does not express intent to clear data in a previous revision.
    try{
     const {values}=await L.files(row.previous);
     const lost=omitted.filter(f=>values?.[f.key]);
     if(lost.length){
      warn(row,'原稿中「'+lost.map(f=>f.label).join('、')+'」有内容，请先映射对应列。确需清空请在该列明确留空。');continue;
     }
    }catch(error){warn(row,readable(error));continue}
   }
   if(t.mode==='letter'&&!row.docNo){warn(row,'请填入联系函文号，或明确选择自动编号。');continue}
   try{if(!t.custom&&!validated.has(row))C.prepare(t,row.values,row.docNo)}
   catch(e){warn(row,readable(e))}
  }
  const used=new Set(result.items.filter(x=>x.id).map(x=>x.id));
  return {...result,template:t,epoch,mask,ignored,retained:previous.filter(r=>!used.has(r.id)),stamp:crypto.randomUUID()};
 }
 async function difference(t,item){
  const previous=item.previous?await L.files(item.previous):null;
  if(t.custom)return letterBatchCustomDiff.compare(t,previous,item.values);
  const changes=[];
  for(const f of t.fields){
   const key=f.key,old=previous?.values?.[key]||'',value=item.values[key]||'';
   if(previous&&old===value)continue;
   changes.push({label:f.label,old,value});
  }
  if(previous&&previous.templateVersion!==t.version)changes.unshift({label:'模板版本',old:previous.templateVersion,value:t.version});
  return changes;
 }
 async function createOne(p,item,index,signal){
  const {template:t,mask,stamp,epoch}=p,prior=item.previous;
  const active=()=>!signal?.aborted&&(!t.numbered||L.epoch()===epoch);
  ensure(active(),'发文台账变化或操作停止，请重新比对。');
  if(prior){
   const current=await L.latest(t.id,item.id);
   ensure(current?.token===prior.token,'此记录已被其他窗口修改。请重新比对。');
   await L.files(prior);
  }
  const made=await R.render(t,item,(prior?.version||0)+1,mask,index+1);
  ensure(active(),'本机记录已变化或任务停止。未提交本行。');
  if(item.docNo){
   ensure(!documentCheck.recentNumbers().some(x=>L.code(x)===L.code(item.docNo)),'该号码已有导出记录。请核号。');
  }
  // Keep provenance with this version only. Never copy other rows or ignored
  // headers into a per-document receipt.
  made.delivery={title:t.title,mode:t.mode,line:item.line,action:item.action,
   single:p.items.length===1&&!p.missing.length&&!p.ignored.length};
  return L.commit(t,item,made,prior,stamp,active);
 }
 async function run(p,{signal,progress=()=>{}}={}){
  ensure(!p.running&&!p.finished,'这批记录已执行，请重新比对后再试。');
  p.running=true;
  try{
   const eligible=p.items.filter(pending);
   ensure(eligible.length,'没有需要生成的文稿。');
   let completed=0,failures=0,stopped=false;
   for(let i=0;i<p.items.length;i++){
    const x=p.items[i];
    if(!pending(x))continue;
    if(signal?.aborted||p.template.numbered&&L.epoch()!==p.epoch){stopped=true;break}
    try{x.head=await createOne(p,x,i,signal);completed++}
    catch(error){
     if(signal?.aborted){stopped=true;break}
     x.failure=readable(error);failures++;
     if(error?.name==='QuotaExceededError'||p.template.numbered&&L.epoch()!==p.epoch)stopped=true;
    }
    progress({completed,failures,total:eligible.length,row:x});
    if(stopped)break;
    await pause();
   }
   p.finished={completed,failures,stopped};
   return p.finished;
  }finally{p.running=false}
 }
 function deliverable(item){return item.head||(item.action==='keep'?item.previous:null)}
 function report(p){
  return {format:'letter-batch/report-v1',template:p.template.title,templateId:p.template.id,templateVersion:p.template.version,batchId:p.stamp,
   generated:p.finished||null,ignored:p.ignored,rows:p.items.map(x=>{
    const head=deliverable(x);
    return {line:x.line,recordId:x.id,action:x.action,outcome:x.head?'saved':x.failure?'failed':pending(x)?'pending':x.action,
     docNo:head?.docNo||'',...(p.template.mode==='Contract'?{contractNo:head?.contractNo||''}:{}),
     version:head?.version||null,filename:head?.filename||'',sha256:head?.sha||'',errors:x.failure?[x.failure]:x.issues};
   }),missing:p.missing.map(x=>x.id)};
 }
 function chunks(p,includeKept=false){
  const groups=[];let bytes=0,rows=[];
  for(const item of p.items){
   if(!includeKept&&item.action==='keep')continue;
   const h=deliverable(item);if(!h)continue;
   const size=h.bytes+(h.draftBytes||0)+2048;
   if(rows.length&&(bytes+size>160*1024*1024||rows.length>=250)){
    groups.push(rows);rows=[];bytes=0;
   }
   rows.push(h);bytes+=size;
  }
  if(rows.length)groups.push(rows);
  return groups;
 }
 function include(files,h,entry,mode){
  ensure(typeof h.filename==='string'&&/^[^./\\][^/\\]*\.docx$/iu.test(h.filename)&&h.filename===entry.filename,
   '本机版本的文件名不一致。请核对原始记录。');
  const draft=h.filename.slice(0,-5)+(mode==='regional'?'.region.json':'.草稿.json');
  files.push({name:h.filename,data:entry.docx},{name:draft,data:entry.draft});
  return {recordId:h.id,word:h.filename,draft,draftSha256:entry.draftSha,wordSha256:h.sha,version:h.version};
 }
 function pack(files,manifest){
  files.push({name:manifestName,data:JSON.stringify(manifest,null,2)});
  return letterBatchWorkbook.zip(files);
 }
 async function bundle(p,heads,signal){
  const files=[],included=[];
  for(const h of heads){
   ensure(!signal?.aborted,'已停止打包，已生成的文稿仍保存在本机。');
   included.push(include(files,h,await L.files(h),p.template.mode));
  }
  return pack(files,{...report(p),included});
 }
 // History/keep: read the pinned revision, never re-plan, render or issue.
 async function recover(t,head,version=head.version,signal){
  ensure(head.templateId===t.id,'该记录属于另一模板。');
  const active=()=>{if(signal?.aborted)throw new DOMException('已停止取回。','AbortError')};
  active();
  const entry=version===head.version?await L.files(head):await L.revision(head,version);
  active();
  ensure(entry.templateId===t.id&&entry.id===head.id&&entry.version===version,'本机版本不匹配。');
  const d=entry.delivery,files=[],mode=d?.mode??t.mode;
  const included=[include(files,entry,entry,mode)];
  const template={id:entry.templateId,title:d?.title??t.title,version:entry.templateVersion,mode};
  // A single committed row without omissions has a deterministic report.
  // A partial/legacy record cannot stand in for a complete original batch.
  const original=d?.single===true&&typeof d.title==='string'&&Number.isSafeInteger(d.line)&&
   d.line>0&&['create','update'].includes(d.action);
  let manifest;
  if(original){
   const item={head:entry,id:entry.id,line:d.line,action:d.action,issues:[]};
   const p={template,stamp:entry.stamp,items:[item],missing:[],ignored:[],
    finished:{completed:1,failures:0,stopped:false}};
   manifest={...report(p),included};
  }else{
   manifest={format:'letter-batch/recovery-v1',scope:'仅取回指定版本，不代表原批次完整清单。',
    templateId:entry.templateId,templateVersion:entry.templateVersion,batchId:entry.stamp,
    docNo:entry.docNo,...(mode==='Contract'?{contractNo:entry.contractNo||''}:{}),included};
  }
  const zip=await pack(files,manifest);
  active();
  return {zip,manifest,original,filename:entry.filename.slice(0,-5)+'.zip'};
 }
 globalThis.letterBatchFlow=Object.freeze({read,autoMap,fields,configure,plan,run,report,chunks,bundle,recover,difference,deliverable,pending,readable});
})();
