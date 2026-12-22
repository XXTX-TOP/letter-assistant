// Read back the generated package, not the user's export preferences.
// Only the writer's own layout is understood. Unmapped content fails closed.
const fontDocxProof=(()=>{
 const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const P='http://schemas.openxmlformats.org/package/2006/relationships';
 const T='http://schemas.openxmlformats.org/package/2006/content-types';
 const children=(el,tag,ns=W)=>Array.from(el?.children||[]).filter(x=>x.namespaceURI===ns&&x.localName===tag);
 const all=(el,tag)=>Array.from(el.getElementsByTagNameNS(W,tag));
 const attr=(el,key)=>el?.getAttributeNS(W,key);
 const need=(ok,msg)=>{if(!ok)throw Error(msg||'字体关系或文档结构异常')};
 function one(el,tag){
  const list=children(el,tag);return list.length===1?list[0]:null;
 }
 function declarations(doc,p){
  const expected=p.lines,actual=[],out={};
  for(const r of Object.values(p.roles))out[r.key]={names:new Set(),runs:0,valid:true};
  const root=one(doc.documentElement,'body');
  need(root,'文档主体未确认');
  for(const para of children(root,'p')){
   const runs=children(para,'r').map(n=>({
    node:n,text:children(n,'t').map(t=>t.textContent).join('')
   })).filter(x=>x.text.length);
   const text=all(para,'t').map(t=>t.textContent).join('');
   if(text.trim())actual.push({runs,text});
  }
  let aligned=actual.length===expected.length;
  for(const [i,line] of expected.entries()){
   const row=actual[i];
   if(line.key==='meta'){
    if(!row?.text.startsWith('文件编号:'))aligned=false;
    continue;
   }
   if(!row||row.text!==line.text||row.runs.map(r=>r.text).join('')!==row.text){
    aligned=false;continue;
   }
   const info=out[line.key];
   for(const run of row.runs){
    const fonts=one(one(run.node,'rPr'),'rFonts');
    const attrs=['ascii','hAnsi','eastAsia','cs'].map(a=>attr(fonts,a));
    for(const name of attrs)info.names.add(name||'未声明');
    if(attrs.some(name=>name!==line.chosen)||Array.from(fonts?.attributes||[]).some(a=>/theme$/i.test(a.localName)))info.valid=false;
    info.runs++;
   }
  }
  for(const r of Object.values(p.roles)){
   const info=out[r.key];
   info.valid=aligned&&info.valid&&info.runs>0;
   info.names=[...info.names];
  }
  return {out,aligned};
 }
 function relationships(zip,path){
  const root=zip.xml(path,1048576)?.documentElement;
  need(root?.namespaceURI===P&&root.localName==='Relationships');
  const map=new Map();
  for(const rel of children(root,'Relationship',P)){
   const id=rel.getAttribute('Id'),type=rel.getAttribute('Type'),target=rel.getAttribute('Target');
   need(id&&type&&target&&!map.has(id)&&!rel.hasAttribute('TargetMode'));
   map.set(id,{type,target});
  }
  return map;
 }
 function table(zip){
  const rels=relationships(zip,'word/_rels/document.xml.rels');
  const link=[...rels.values()].filter(e=>e.type===R+'/fontTable');
  const parts=zip.paths.filter(n=>/^word\/fonts\//i.test(n)||/\.(?:odttf|ttf|otf)$/i.test(n));
  const settings=zip.xml('word/settings.xml',1048576)?.documentElement;
  const doc=zip.xml('word/fontTable.xml',1048576);
  if(!doc){
   need(!link.length&&!parts.length&&!zip.paths.includes('word/_rels/fontTable.xml.rels')&&
    !children(settings,'embedTrueTypeFonts').length,'存在未关联的嵌字资源');
   return {rows:new Map(),full:false};
  }
  const types=zip.xml('[Content_Types].xml',1048576).documentElement;
  const entry=children(types,'Override',T).filter(x=>x.getAttribute('PartName')==='/word/fontTable.xml');
  const format=children(types,'Default',T).filter(x=>x.getAttribute('Extension')==='odttf');
  need(entry.length===1&&entry[0].getAttribute('ContentType')==='application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml');
  need(format.length===1&&format[0].getAttribute('ContentType')==='application/vnd.openxmlformats-officedocument.obfuscatedFont');
  need(!children(types,'Override',T).some(x=>x.getAttribute('PartName')?.endsWith('.odttf')));
  need(link.length===1&&link[0].target==='fontTable.xml'&&doc.documentElement.namespaceURI===W&&doc.documentElement.localName==='fonts');
  const rows=new Map(),targets=new Set(),fonts=relationships(zip,'word/_rels/fontTable.xml.rels');
  const setting=one(settings,'embedTrueTypeFonts');
  const full=!!setting&&/^(1|on|true)$/.test(attr(setting,'val')??'1')&&!children(settings,'saveSubsetFonts').length;
  for(const font of children(doc.documentElement,'font')){
   const name=attr(font,'name'),alt=attr(one(font,'altName'),'val');
   need(name&&!rows.has(name)&&children(font,'altName').length<=1);
   const embeds=Array.from(font.children).filter(c=>c.namespaceURI===W&&c.localName.startsWith('embed'));
   if(!embeds.length){rows.set(name,{name,alt});continue}
   need(embeds.length===1&&embeds[0].localName==='embedRegular','存在无法核对的独立字重');
   const embed=embeds[0],rel=fonts.get(embed.getAttributeNS(R,'id'));
   need(rel&&rel.type===R+'/font'&&/^fonts\/font\d+\.odttf$/.test(rel.target));
   const path='word/'+rel.target;
   need(!targets.has(path)&&parts.includes(path));
   targets.add(path);
   rows.set(name,{name,alt,path,key:attr(embed,'fontKey'),subset:attr(embed,'subsetted')!=='0'});
  }
  need(targets.size===parts.length&&fonts.size===parts.length);
  return {rows,full};
 }
 async function examine(blob,p){
  const file=blob.name?blob:new File([blob],'draft.docx',{type:blob.type});
  const generated=!blob.name&&!!globalThis.crypto?.subtle;
  const zip=await wordArchive.open(file,{exportProof:generated});
  // Work on this package only. Each compressed member is still individually
  // hashed before reusing an approved binding. Never retain the ZIP buffer.
  const digest=generated&&zip.original&&zip.original.byteLength<=16*1024*1024
   ?letterSfnt.fingerprint(zip.original).catch(()=>undefined):undefined;
  const result=declarations(zip.doc,p);
  const {rows,full}=table(zip),read=fontIdentity.reader(zip,!blob.name);
  // A changed body can prevent paragraph alignment. A demonstrably wrong
  // font-table binding remains wrong, even when the text cannot be mapped.
  const conflicts=new Map();
  for(const entry of rows.values()){
   if(!entry.path||!letterSfnt.canonical(entry.name))continue;
   const info=await read(entry);
   if(info.state==='mismatch')conflicts.set(entry.name,info);
  }
  for(const role of Object.values(p.roles)){
   const r=result.out[role.key];
   const row=rows.get(role.target);
   const entry=row?.path?row:rows.get(row?.alt);
   r.exact=false;
   const conflict=conflicts.get(entry?.name)||r.names.map(name=>conflicts.get(name)).find(Boolean);
   if(conflict){Object.assign(r,conflict);continue}
   if(!r.valid){r.note=result.aligned?'字名混用或声明不完整':'段落或顺序不匹配，无法确认对应字款';continue}
   if(!entry?.path){r.note=rows.size?'未关联到嵌入字库':'未嵌字 · 收件端按字名匹配';continue}
   const info=await read(entry,role.text),backup=entry!==row;
   Object.assign(r,info,{family:entry.name,subset:entry.subset,same:false});
   // A renamed fallback can share every byte with the preview, yet it is
   // still not the declared face. Never promote that hash into a success.
   if(info.state!=='matched')continue;
   if(entry.subset){r.note='声明子集 '+entry.name+' · 未核对完整字库';continue}
   const issues=[];
   if(!full)issues.push('设置未声明完整嵌入');
   if(info.missing)issues.push('缺少 '+info.missing+' 个字形');
   r.same=!!role.src&&role.src.hash===info.hash;
   if(!r.same)issues.push('未确认与预览同一文件');
   if(backup?role.src?.origin!=='open':role.src?.known!==true)issues.push('字库来源未确认');
   if(!backup&&role.issues.length)issues.push('预览用字待核对');
   if(issues.length){r.note=info.note+' · '+issues.join('、');continue}
   r.exact=!backup;
   r.note=backup?'已嵌备用 '+entry.name+' · 与预览同字库':'常规字面匹配 · '+entry.name+' · 与预览同字库';
  }
  if(digest)result.packageHash=await digest;
  result.embedded=Array.from(rows.values()).some(row=>!!row.path);
  result.mismatch=conflicts.size>0||Object.values(result.out).some(r=>r.state==='mismatch');
  result.exact=!result.mismatch&&p.ready&&Object.values(result.out).every(r=>r.exact);
  return result;
 }
 return {examine};
})();
