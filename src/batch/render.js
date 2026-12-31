// Each row starts with immutable input. This path never loads the values into an active editor.
;(()=>{
 'use strict';
 const C=letterBatchCatalog;
 const need=(ok,msg)=>{if(!ok)throw Error(msg)};
 async function fingerprint(blob){
  const bytes=await blob.arrayBuffer();
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 }
 function checkOriginal(original,name){
  const meta=letterSmartFormat.inspectWord(original,name);
  need(!meta.guarded,'此模板带有定稿、签发或保护标记，不能批量改写。');
  const slots=wordTemplate.inspect(original);
  need(slots.count>0,'未发现可写的 {{字段名}}。请先在普通正文或常规表格中定义填写项。');
  for(const [name,items] of slots.names){
   need(!/(签章|签字|签名|签署|签批|签发|盖章|印章|审批意见|审核意见|公章|手写签|^印鉴)/u.test(name),'模板有签署类填写项。请保留人工签署区，不得批量代填。');
   for(const item of items){
    const p=item.t.p;
    need(!p.omitted&&p.editable&&p.text().replace(/\{\{[^{}]+\}\}/g,'').search(/签(?:字|章|名|署|批|发)|盖章|印章|审批意见|手写签|印鉴/u)<0,
     '填写项落在签署或保护段落。请核对原件。');
   }
  }
  return slots;
 }
 function customKeys(plan){
  let seq=0,hasNo=false;
  const fields=[C.identity()],keys=[];
  for(const name of plan.names.keys()){
   const number=/^(?:文号|发文字号|发文编号)$/.test(name);
   need(!number||!hasNo,'同一模板请使用一种发文字号字段，避免混用。');
   hasNo||=number;
   const key=number?'docNo':'slot'+(++seq);
   const label=name==='记录ID'?'模板记录ID':name;
   need(!fields.some(f=>f.label===label),'请避免使用与记录ID重名的填写项。');
   fields.push(number?{...C.serial(true),label}:C.field(key,label,true,'原模板的 {{'+name+'}}，同名位置一起填写。'));
   keys.push([key,name]);
  }
  return {fields,keys,numbered:hasNo};
 }
 async function custom(file,stableName=''){
  need(file&&/\.do[ct]x$/i.test(file.name)&&file.size>0&&file.size<=32*1024*1024,'请使用不超过 32 MiB 的普通 DOCX 或 DOTX 模板。');
  const original=new File([await file.arrayBuffer()],file.name);
  const model=await wordSource.open(original,{snapshot:true});
  const info=customKeys(checkOriginal(model,file.name));
  const tag=(stableName.trim()||file.name.replace(/\.do[ct]x$/i,'')).normalize('NFC');
  need(Array.from(tag).length<=72&&/^[^\\/:*?"<>|\u0000-\u001f]{1,144}$/u.test(tag),'请提供 1 至 72 字的稳定模板名称，不含路径符号。');
  const template={id:'word/'+tag,version:await fingerprint(original),title:tag,group:'自定义 Word',custom:true,original,
   help:'每个填写项均必填。签章区及复杂域保持原样。以后更新同一批次时沿用这个模板名称。',...info};
  // Validate the version map before offering an XLSX, never halfway through a batch.
  letterBatchCustomDiff.capture(template);
  return template;
 }
 async function customWord(t,v,no){
  const model=await wordSource.open(t.original,{snapshot:true}),plan=checkOriginal(model,t.original.name);
  const values=new Map(t.keys.map(([k,name])=>[name,k==='docNo'?no:v[k]||'']));
  need([...values.values()].every(x=>x.trim()),'模板填写项不能为空。');
  wordTemplate.fill(plan,values);
  const expected=model.paras.map(p=>p.text());
  need(expected.every(x=>!wordTemplate.has(x)),'模板仍含未处理的填写项。');
  const blob=await wordSource.save(model);
  return {blob,expected,draft:{format:'letter-batch/custom-v1',templateId:t.id,version:t.version,number:no,recordId:v.recordId,values:v}};
 }
 async function prepare(t,values,no){
  if(t.custom)return customWord(t,values,no);
  if(t.mode==='regional')return letterBatchRegional.output(t,values,no);
  const {d,m}=C.prepare(t,values,no);
  // Reuse the same engine, styles and layout, with no implicit font embedding or user-preference writes.
  const blob=await exportThread.write(m);
  return {blob,draft:d,model:m};
 }
 function safeName(value){
  let slug=String(value||'').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,'_').replace(/[. ]+$/g,'').replace(/^\.+/,'').trim();
  if(/^(?:con|prn|aux|nul|(?:com|lpt)\d)(?:\.|$)/i.test(slug))slug='_'+slug;
  return Array.from(slug||'文稿').slice(0,38).join('');
 }
 async function filename(t,item,version,mask,part){
  const values={模板:t.title,记录ID:item.id,标题:item.values.title||item.values.subject||item.values.sheet_title||t.title,文号:item.docNo||'',序号:String(part).padStart(5,'0')};
  const title=mask.replace(/\{(模板|记录ID|标题|文号|序号)\}/g,(_,k)=>values[k]);
  const stable=(await fingerprint(new Blob([JSON.stringify([t.id,item.id])]))).slice(0,16);
  const id=Array.from(safeName(item.id)).slice(0,12).join('');
  return (safeName(title)+'-'+id+'-'+stable+'-v'+version).replace(/%/g,'_');
 }
 function norm(s){return String(s).normalize('NFC').replace(/[\s\u3000\u200b]/gu,'')}
 async function render(t,item,version,mask,part){
  const {blob,draft,expected,model}=await prepare(t,item.values,item.docNo);
  need(blob instanceof Blob&&blob.size>0&&blob.size<120*1024*1024,'未生成可核对的 Word 文件。');
  const copy=await wordSource.open(new File([blob],'核对.docx'),{snapshot:true});
  const paras=copy.paras.map(p=>p.text());
  if(expected)need(paras.length===expected.length&&paras.every((s,i)=>s===expected[i]),'回读结果与模板填写内容不一致。');
  else{
   const full=norm(paras.join(''));
   need(full.length>0,'成品正文为空。');
   if(t.mode==='Dispatch'&&draft.kind==='项目请示'){
    need(item.docNo&&copy.requestHead?.code===item.docNo,'项目请示页眉文号与台账不一致，请核对。');
   }else if(item.docNo)need(full.includes(norm(item.docNo)),'实际成品未找到对应文号，请核对模板。');
   // Check the title and authored content, not a separately generated preview.
   const specialist=t.mode==='regional'
    ?letterBatchRegional.verify(t,draft,model,full,norm)
    :C.verify(t,draft,model,full,item.values);
   const fields=specialist?[]:t.mode==='letter'?[draft.subject.replace(/^主题\s*[:：]\s*/,''),draft.body]:t.mode==='team'?[draft.title,item.values.name]:
    t.mode==='Resident'?workForms.resident.lines(draft.kind,draft.sheet).map(line=>line.text):
    t.mode==='Reports'&&model?.items?.[0]?.field==='handoverTitle'&&model.items[1]?.field==='handoverTitle'?
      [model.items[0].text,model.items[1].text,draft.body]:
    t.mode==='form'?[]:[draft.title,draft.body,...(draft.rows||[]).flat()];
   for(const text of fields.filter(Boolean)){
    for(const line of text.split(/\r?\n/)){
     const probe=norm(line.trimStart().replace(/^#{1,3}\s+/,''));
     if(probe)need(full.includes(probe),'实际成品中未找到完整标题或正文。请在编辑器复核原稿。');
    }
   }
  }
  const root=await filename(t,item,version,mask,part),raw=JSON.stringify(draft);
  const round=JSON.parse(raw);
  if(t.mode==='regional')letterBatchRegional.readback(t,raw,model.values);
  else if(!t.custom){
   if(t.mode==='letter')letterTools.validateDraft(round);
   else projectDocs.normalize(round,true);
  }
  return {docx:blob,draft:new Blob([raw],{type:'application/json'}),root,sha:await fingerprint(blob),bytes:blob.size,
   preview:paras.filter(Boolean).join('\n')};
 }
 globalThis.letterBatchRender=Object.freeze({custom,prepare,render,safeName,fingerprint});
})();
