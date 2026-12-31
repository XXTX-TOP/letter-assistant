// Personal templates describe the page only. Row data always comes from the catalog's own prepare().
;(()=>{
 'use strict';
 const limit=2*1024*1024,registered=new WeakMap();
 const need=(ok,msg)=>{if(!ok)throw Error(msg)};
 const note='本次只套版式，请手动确认后继续。单位、正文、文号、日期、金额和明细以本次填写及核号为准。模板中的固定文字、表头、图片、徽标、签章和局部文字格式不带入。';
 async function read(file){
  need(file&&Number.isSafeInteger(file.size)&&file.size>0&&file.size<=limit&&typeof file.text==='function',
   '请选择 2 MB 以内的非空 .模板.json 文件。');
  try{
   const text=await file.text();
   need(typeof text==='string'&&text.length<=limit);
   const raw=new Blob([text]);
   need(raw.size<=limit);
   const data=JSON.parse(text.replace(/^\uFEFF/,''),(key,value)=>{
    need(key!=='__proto__'&&key!=='prototype'&&key!=='constructor');
    return value;
   });
   need(data?.format==='project-template/v1'&&typeof data.name==='string'&&
    !/[\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff\ud800-\udfff]/u.test(data.name));
   // Reapply the normal opener's validation, even to settings we will discard.
   return {raw,label:data.name,draft:templatePreset.start(data)};
  }catch(_){throw Error('无法验证“我的模板”。请选择本软件导出的有效 .模板.json，普通草稿和 Word 文件请使用对应入口。')}
 }
 function layout(base,d){
  // The existing letter writer inserts fixed company artwork even with branding disabled.
  need(base.mode!=='letter','工作联系函的原写入器固定带企业徽标，无法只套版式。请在原编辑器核对后使用。');
  need(!base.blocked&&['general','meeting','team','Dispatch','Reports'].includes(base.mode)&&
   !d.request&&!d.sheet&&!d.contract&&!d.daily&&!d.handover,
   '该文种使用专用表单、固定版心或签署区，不能安全地单独套用版式。请改用原文种入口。');
  const blank=projectDocs.blank(base.title);
  const prose=s=>s==='plain'||s==='report';
  need((blank.layout===d.layout||base.mode==='general'&&prose(blank.layout)&&prose(d.layout))&&
   (d.layout!=='table'||d.grid===blank.grid),
   '模板改变了原文种的版头、表格列或专用结构。请在原编辑器核对。');
  // No dynamic keys from the file. Page size itself belongs to the original writer.
  const style={};
  for(const k of ['standard','layout','pageStyle','family','size','leading','indent','top','right','bottom','left'])
   style[k]=d[k];
  if(d.typography){
   const faces={};
   for(const k of ['title','body'])if(Object.hasOwn(d.typography,k))faces[k]=d.typography[k];
   style.typography=Object.freeze(faces);
  }
  return {preset:Object.freeze(style),sourceLayout:blank.layout};
 }
 // A descriptor may change without a revision bump. Bind only the actual column contract.
 function definition(t){
  need(Array.isArray(t.fields)&&t.fields.length,'模板字段无效，请重新导入。');
  return JSON.stringify([!!t.numbered,!!t.manualOnly,t.fields.map(f=>
   [f.key,f.label,!!f.required,f.format||'text',f.choices||[]])]);
 }
 async function importFile(file){
  const {raw,label,draft}=await read(file),kind=templatePreset.kind(draft);
  const C=globalThis.letterBatchCatalog,base=C.list().find(x=>x.title===kind&&x.id==='catalog/'+kind);
  need(base,'未找到该模板对应的原文种，请核对软件版本。');
  const {preset,sourceLayout}=layout(base,draft);
  // A rename on disk is harmless. A change to the selected file or row schema requires a new workbook.
  const hash=parts=>globalThis.letterBatchRender.fingerprint(new Blob(parts));
  const fields=base.fields.map(f=>({...f,choices:[...(f.choices||[])],example:''}));
  const shape=definition(base);
  const id='preset/'+await hash([JSON.stringify([base.id,label.normalize('NFC')])]);
  const version=await hash([JSON.stringify(['preset-layout/v2',base.id,base.mode,base.version,C.revision,shape]),'\n',raw]);
  const columns=fields.map(f=>f.key).filter(k=>Object.hasOwn(projectDocs.schema,k));
  // configure() spreads the descriptor. Keep the registration on the immutable style, never on a File.
  registered.set(preset,{id,version,title:kind,mode:base.mode,label,sourceLayout,columns,shape});
  return {...base,id,version,fields,preset,presetLabel:label,presetNote:note};
 }
 function prepare(t,ready){
  const preset=t?.preset,bound=registered.get(preset),src=ready?.d,old=ready?.m;
  need(bound&&!t.custom&&!t.blocked&&bound.id===t.id&&bound.version===t.version&&bound.label===t.presetLabel&&
   bound.mode===t.mode&&bound.title===t.title,'模板版本或文种已变化，请重新导入“我的模板”。');
  need(bound.shape===definition(t),'模板字段已变化，请重新导入“我的模板”并核对列对应关系。');
  need(src?.format===projectDocs.format&&src.kind===t.title&&src.layout===bound.sourceLayout&&old?.project&&old.kind===t.title,
   '待排版文稿与所选模板不符，请重新核对。');
  const d=JSON.parse(JSON.stringify(src));
  Object.assign(d,preset,{branding:false,embed:false});
  if(d.typography)d.typography={...d.typography};
  if(d.noticeLogos)d.noticeLogos={left:'none',right:'none'};
  // blank() keeps these meeting-form defaults even in other document kinds.
  for(const k of ['recordCode','effective','tableTitle'])if(!bound.columns.includes(k))d[k]='';
  const next=projectDocs.prepare(d);
  need(next.m.no===old.no&&next.m.date===old.date&&next.m.subject===old.subject&&
   !next.m.header?.branding&&bound.columns.every(k=>next.d[k]===src[k]),
   '版式影响了原文号、页眉或已填写的内容，请在原编辑器核对。');
  return next;
 }
 globalThis.letterBatchPreset=Object.freeze({importFile,prepare});
})();
