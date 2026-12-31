// Only the selected styles are projected into a separate copy. A session owns
// a file or a string and never borrows the editable Word window's mutable fields.
;(() => {
 'use strict';
 const kinds={letter:'联系函',notice:'通知',request:'请示',report:'报告',academic:'论文',unknown:'待确定'};
 const roles={title:'文稿标题',recipient:'主送或称谓',body:'正文',heading1:'一级标题',heading2:'二级标题',
  heading3:'三级标题',heading4:'四级标题',heading5:'五级标题',signer:'落款',date:'成文日期',
  attachment:'附件说明',tableCaption:'表题',figureCaption:'图题',abstract:'摘要',keywords:'关键词',references:'参考文献'};
 const choices={office:'单位常用',reference:'公文参考',paper:'论文通用',custom:'自定义'};
 function profile(id,custom){
  if(id==='saved'){
   if(custom?.format!=='letter-styles/1'||!custom.profile||!Object.keys(custom.profile).length)
    throw Error('请先在页面与样式中选用有效的规则。');
   return custom.profile;
  }
  // Reference profiles are illustrative. They do not assert compliance.
  const paper=id==='paper', official=id==='reference';
  const size=paper?12:official?16:14;
  const body={...wordReview.standard,font:paper?'宋体':wordReview.standard.font,size,
   line:paper?440:official?560:520,indent:40*size,align:'both',widow:true};
  if(id==='custom'){
   const sample=wordReview.styleSample(custom);
   if(!sample)throw Error('请检查自定义字体、字号、行距和缩进。');
   Object.assign(body,sample.style);
  }
  const flat={...body,indent:0,chars:'',align:'left'};
  function heading(font,points,align='left'){
   return {...flat,font,size:points,line:Math.max(points*24,body.line),rule:'exact',
    align,keepNext:true,keepLines:true};
  }
  const right={...flat,align:'right'};
  const caption={...flat,font:'宋体',size:Math.min(size,12),align:'center',keepLines:true};
  return {
   body,recipient:flat,title:heading('宋体',paper?18:official?22:20,'center'),
   heading1:heading('黑体',Math.max(body.size,16)),heading2:heading(paper?'黑体':'楷体',Math.max(body.size,14)),
   heading3:heading('黑体',body.size),heading4:heading('宋体',body.size),heading5:heading(body.font,body.size),
   signer:right,date:right,attachment:flat,tableCaption:{...caption,keepNext:true},figureCaption:caption,
   abstract:{...body,indent:0,chars:''},keywords:flat,references:heading('黑体',Math.max(14,body.size),'center')
  };
 }
 function checkedText(source){
  if(typeof source!=='string'||!source.trim())throw Error('请粘贴一段有内容的文稿。');
  if(source.length>50000)throw Error('文稿超过 5 万字符，请分段处理。');
  if(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\ud800-\udfff]/u.test(source))
   throw Error('文稿含 Word 无法保存的字符。请在原文中核对后重试。');
  const {blocks}=letterFormatSource.fromText(source);
  if(blocks.length>6000)throw Error('请拆分为不超过 6000 段的文稿。');
  return blocks;
 }
 // Respect both application flags and text markers. Only inspect known XML
 // parts of the local archive. Never follow a relationship outside the file.
 function restrictedPackage(pkg){
  const max=1024*1024;
  const entries=new Set(pkg.paths);
  const check=new Set(pkg.paths.filter(p=>/^(?:docProps\/(?:app|custom)|word\/settings)\.xml$/i.test(p)));
  try{
   for(const [path,base] of [['_rels/.rels',''],['word/_rels/document.xml.rels','word/']]){
    const links=pkg.xml(path,max);
    if(!links)continue;
    for(const r of links.getElementsByTagNameNS('*','Relationship')){
     if(!/\/(?:custom-properties|extended-properties|settings)$/i.test(r.getAttribute('Type')||''))continue;
     const target=decodeURIComponent(r.getAttribute('Target')||'');
     if(!target||/[:\\%?#]|\.\.(?:\/|$)|^\/\//.test(target))return true;
     const resolved=target.startsWith('/')?target.slice(1):base+target.replace(/^\.\//,'');
     if(!entries.has(resolved))return true;
     check.add(resolved);
    }
   }
   // Also recognize an alternate part name explicitly declared in the package.
   const types=pkg.xml('[Content_Types].xml',max);
   for(const o of types.getElementsByTagNameNS('*','Override')){
    if(!/\.(?:custom-properties|extended-properties|wordprocessingml\.settings)\+xml$/i.test(o.getAttribute('ContentType')||''))continue;
    const path=decodeURIComponent(o.getAttribute('PartName')||'').replace(/^\//,'');
    if(!entries.has(path))return true;
    check.add(path);
   }
   if(check.size>8)return true;
   for(const path of check){
    const xml=pkg.xml(path,max);
    if(!xml)return true;
    if(xml.getElementsByTagNameNS('*','writeProtection').length)return true;
    for(const p of xml.getElementsByTagNameNS('*','documentProtection')){
     if(!/^(?:0|false|off)$/i.test(p.getAttributeNS(p.namespaceURI,'enforcement')||''))return true;
    }
    for(const p of xml.getElementsByTagNameNS('*','DocSecurity')){
     if(!/^0+$/.test(p.textContent.trim()))return true;
    }
    for(const p of xml.getElementsByTagNameNS('*','property')){
     if(/^_MarkAsFinal$/i.test((p.getAttribute('name')||'').trim())&&
        (p.childElementCount!==1||!/^(?:0|false)$/i.test(p.textContent.trim())))return true;
    }
   }
  }catch{return true}
  return false;
 }
 function inspect(blocks,name,original){
  const prediction=letterFormatDetect.detect(blocks);
  // Read only an exact status marker locally. Signature/byline paragraphs
  // themselves remain opaque to the detector, even in a right-aligned run.
  const finalMark=s=>/^[【\[（(]?(?:签发状态|文件状态|文稿状态|状态)?[\s:：]*(?:已签发|归档定稿|已签章|已归档|签发稿|正式签发稿|盖章件|签章件|签发定稿|已盖章)(?:$|[】\]）)：:，。\s])/u.test(s.trim());
  const guarded=blocks.some(b=>finalMark(b.text))||!!original&&(restrictedPackage(original.pkg)||
   original.paras.some(p=>!p.omitted&&finalMark(p.text())));
  if(guarded)for(const b of blocks)b.locked=true;
  const profileId=prediction.kind==='academic'?'paper':'office';
  return {blocks,name,original,prediction,profileId,guarded};
 }
 function text(source,name='粘贴文稿'){
  return inspect(checkedText(source),name,null);
 }
 async function file(input){
  if(/\.txt$/i.test(input.name)){
   if(input.size>512*1024)throw Error('文本文件超过 512 KB，请拆分后再试。');
   let value;
   try{value=new TextDecoder('utf-8',{fatal:true}).decode(await input.arrayBuffer())}
   catch{throw Error('请使用 UTF-8 编码的文本文件。')}
   return text(value,input.name);
  }
  if(!/\.docx$/i.test(input.name))throw Error('请选择普通 DOCX 或 UTF-8 文本文件。');
  return inspectWord(await wordSource.open(input),input.name);
 }
 function inspectWord(original,name){return inspect(letterFormatSource.fromWord(original).blocks,name,original)}
 function initial(row){
  const role=row.role==='heading'?row.role+row.level:row.role;
  return Object.hasOwn(roles,role)?role:'';
 }
 function plan(doc,id,custom,edits){
  if(id!=='saved'&&!Object.hasOwn(choices,id))throw Error('请选择排版样式。');
  const selected=new Set(),rows=doc.prediction.rows.map((row,i)=>{
   const pick=edits.get(row.id),block=doc.blocks[i];
   if(!block||block.locked||!block.text.trim())return row;
   const type=pick?.type??initial(row);
   if(!Object.hasOwn(roles,type))return row;
   const manual=!!pick?.confirmed;
   if(pick?.use??(!row.uncertain&&doc.prediction.kind!=='unknown'))selected.add(row.id);
   if(!manual)return row;
   if(type.startsWith('heading'))return {id:row.id,role:'heading',level:Number(type.at(-1)),uncertain:false};
   return {id:row.id,role:type,uncertain:false};
  });
  return letterFormatPlan.plan(doc.blocks,rows,profile(id,custom),selected,id==='saved'?custom.latin:undefined);
 }
 // A new Word file for plain text has no letterhead, assumed recipient, date,
 // numbering, project identity or generated closing. Preserve tabs and blanks.
 async function neutralWord(blocks){
  const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const body=blocks.map(b=>'<w:p><w:r>'+b.text.split('\t').map(t=>
   '<w:t xml:space="preserve">'+letterTools.esc(t)+'</w:t>').join('<w:tab/>')+'</w:r></w:p>').join('');
  const doc='<w:document xmlns:w="'+w+'"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'+
   '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>'+
   '</w:sectPr></w:body></w:document>';
  const parts=[
   ['[Content_Types].xml',xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Default Extension="xml" ContentType="application/xml"/>'+
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
   ['_rels/.rels',xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
   ['word/document.xml',xml+doc]
  ];
  const blob=await makeDocx({},{}).packParts(parts);
  const model=await wordSource.open(new File([blob],'文稿.docx'));
  if(model.content.length!==blocks.length || blocks.some((b,i)=>model.content[i].text()!==b.text))
   throw Error('纯文本转换后与原文不一致，未保存。');
  return model;
 }
 function filename(name,index,copy){
  const stem=Array.from(name.replace(/\.(?:docx|txt)$/i,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim()).slice(0,70).join('')||'文稿';
  return stem+'-套版副本'+(index?'-'+index:'')+(copy>1?'-第'+copy+'次':'')+'.docx';
 }
 async function output(doc,id,custom,edits,index=0,copy=1){
  const {changes}=plan(doc,id,custom,edits);
  if(!changes.length||doc.guarded)throw Error('请先确认需要套版的段落。');
  const original=doc.original||await neutralWord(doc.blocks);
  const changed=new Map(changes.map(x=>[x.id,x])),overrides=new Map(),assignments=[];
  let latinOnly=0;
  for(let i=0;i<doc.blocks.length;i++){
   const block=doc.blocks[i],change=changed.get(block.id),after=change?.after;
   if(!after)continue;
   const slot=doc.original?Number(block.id.slice(2)):i;
   const p=original.content[slot];
   if(!p?.editable||p.kind!=='p'||block.locked||p.text()!==block.text||!wordReview.compatible(after))
    throw Error('段落内容或格式已变化，请重新识别。');
   if(change.latin)assignments.push({slot,text:block.text,font:change.latin});
   if(change.latinOnly){latinOnly++;continue}
   const override=wordReview.applicable(after,p.style);
   if(p.style.listLayout||p.style.prefix)override.keepListIndent=true;
   overrides.set(p,override);
  }
  if(overrides.size+latinOnly!==changes.length)throw Error('原文段落无法逐一匹配，请重新核对。');
  const paras=original.paras.map(p=>overrides.has(p)?{...p,override:overrides.get(p)}:p);
  let blob=await wordSource.save({...original,paras});
  if(id==='saved'&&custom?.applyLayout){
   if(!globalThis.letterPageCopy?.apply)throw Error('当前版本尚未提供页面写入，请保留原页面。');
   blob=await globalThis.letterPageCopy.apply(blob,custom.layout);
  }
  if(assignments.length)blob=await globalThis.letterLatinCopy.apply(blob,assignments);
  if(id==='saved'&&custom?.applyGrid){
   if(!custom.applyLayout||!custom.grid||!globalThis.letterGridCopy?.apply)
    throw Error('请先确认目标网格、纸张与页边距。');
   blob=await globalThis.letterGridCopy.apply(blob,custom.layout,custom.grid);
  }
  if(id==='saved'&&custom?.applyFooter){
   if(!custom.footer||!globalThis.letterFooterCopy?.apply)throw Error('请先确认页码设置。');
   blob=await globalThis.letterFooterCopy.apply(blob,custom.footer);
  }
  const name=filename(doc.name,index,copy);
  const result=await wordSource.open(new File([blob],name));
  if(result.paras.length!==original.paras.length||result.paras.some((p,i)=>p.text()!==original.paras[i].text())||
     result.media.length!==original.media.length||result.box.sections!==original.box.sections)
   throw Error('副本的正文、图片数或节数不匹配，已停止另存。');
  return {name,blob,count:changes.length};
 }
 globalThis.letterSmartFormat=Object.freeze({kinds,roles,choices,profile,text,file,inspectWord,initial,plan,output});
})();
