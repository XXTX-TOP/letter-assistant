// Optional last step on an already styled DOCX copy. Never operates on the editor.
;(()=>{
 'use strict';
 const papers=new Map([['A4',[11906,16838]],['A5',[8391,11906]],['Letter',[12240,15840]]]);
 const keys=['paper','w','h','t','l','r','b'];
 const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const failed='无法确认副本只改变纸张和页边距，已停止另存。';
 const check=(ok,message=failed)=>{if(!ok)throw Error(message)};
 const fits=({w,h,l,r,t,b})=>w-l-r>=1440&&h-t-b>=1440;
 // Match reading/styles.js without importing preferences or falling back to A4.
 function target(input){
  const error='请选择有效的 A4、A5 或 Letter 纵向纸张，版心宽高须至少各留 25.4 毫米。';
  check(input&&typeof input==='object'&&!Array.isArray(input)&&Reflect.ownKeys(input).length===keys.length,error);
  const box={};
  for(const key of keys){
   const field=Object.getOwnPropertyDescriptor(input,key);
   check(field&&Object.hasOwn(field,'value'),error);
   box[key]=field.value;
  }
  const size=papers.get(box.paper);
  check(size&&box.w===size[0]&&box.h===size[1]&&keys.slice(3).every(k=>Number.isInteger(box[k])&&box[k]>=0)&&fits(box),error);
  return box;
 }
 const simple='仅支持单节、单栏、纵向的普通文字稿。含图表、域或特殊版式时，请在 Word 中调整。';
 const restricted='文稿有签署、保护或不可编辑内容，未更改版心。';
 const conflict='页眉页脚、装订线或打印设置可能与新版心冲突，请在 Word 中核对。';
 function inspect(model,box){
  const {pkg}=model,{doc}=pkg,{child,attr,kids}=wordStyle;
  const root=doc.documentElement,body=child(root,'body'),section=child(body,'sectPr');
  check(root.childElementCount===1&&section&&section===body.lastElementChild&&
   doc.getElementsByTagNameNS('*','sectPr').length===1&&model.paras.length&&
   !model.unsupported&&!model.media.length&&model.content.every(p=>p.kind==='p'),simple);
  const {guarded,blocks}=letterSmartFormat.inspectWord(model,'套版副本.docx');
  check(!guarded&&blocks.every(b=>(b.kind==='paragraph'&&!b.locked)||letterFormatSource.readonlyByline(model,b)),restricted);
  check(!pkg.headers.size&&!pkg.footers.size&&!pkg.rels.size,conflict);
  // No opaque parts, alternate settings, header dependencies or linked art.
  const allowed=/^(?:\[Content_Types\]\.xml|_rels\/\.rels|docProps\/(?:app|custom|core)\.xml|word\/(?:_rels\/document\.xml\.rels|(?:document|styles|stylesWithEffects|settings|webSettings|numbering|fontTable|theme\/theme\d+)\.xml))$/;
  check(pkg.paths.every(p=>p.endsWith('/')||allowed.test(p)),simple);
  for(const path of ['_rels/.rels','word/_rels/document.xml.rels']){
   const links=pkg.xml(path);
   if(!links)continue;
   for(const link of links.getElementsByTagNameNS('*','Relationship')){
    const kind=link.getAttribute('Type')||'';
    check(!/\/(?:header|footer|image|printerSettings|signature|origin)$/i.test(kind)&&
     (!/\/settings$/i.test(kind)||path.startsWith('word/')&&
      ['settings.xml','/word/settings.xml'].includes(link.getAttribute('Target'))&&pkg.paths.includes('word/settings.xml')),conflict);
   }
  }
  for(const n of pkg.xml('[Content_Types].xml').getElementsByTagNameNS('*','Override')){
   const type=n.getAttribute('ContentType')||'';
   check(!/\.(?:header|footer|printerSettings)\+/i.test(type)&&
    (!/\.wordprocessingml\.settings\+xml$/i.test(type)||n.getAttribute('PartName')==='/word/settings.xml'),conflict);
  }
  const settings=pkg.xml('word/settings.xml');
  if(settings)for(const node of settings.getElementsByTagName('*')){
   check(!/^(?:writeProtection|documentProtection|trackRevisions|readOnlyRecommended)$/.test(node.localName),restricted);
   check(!/^(?:mirrorMargins|gutterAtTop|bookFoldPrinting|bookFoldRevPrinting|printTwoOnOne|evenAndOddHeaders|usePrinterMetrics)$/.test(node.localName),conflict);
  }
  for(const part of [doc,pkg.xml('word/styles.xml'),pkg.xml('word/stylesWithEffects.xml'),pkg.xml('word/numbering.xml')]){
   if(!part)continue;
   for(const n of part.getElementsByTagName('*')){
    check(!/^(?:framePr|numPicBullet|drawing|pict|object|fitText|signatureLine|sectPrChange|permStart|permEnd|tbl|altChunk|AlternateContent)$/i.test(n.localName),simple);
   }
  }
  const {sections,truncated}=wordSections.inspect(doc,settings,()=>null);
  check(!truncated&&sections.length===1&&!sections[0].warnings.length,simple);
  const old=sections[0].box;
  check([...papers.values()].some(([w,h])=>w===old.w&&h===old.h)&&fits(old),simple);
  check(old.header<=Math.min(old.t,box.t)&&old.footer<=Math.min(old.b,box.b),conflict);
  const size=child(section,'pgSz'),margin=child(section,'pgMar');
  const cols=child(section,'cols'),grid=child(section,'docGrid');
  check([...section.children].every(n=>n.namespaceURI===root.namespaceURI&&!n.childElementCount&&
   /^(?:pgSz|pgMar|cols|docGrid|pgNumType)$/.test(n.localName)),simple);
  check(kids(section,'cols').length<=1&&(!cols||!cols.hasAttributeNS(root.namespaceURI,'num')||attr(cols,'num')==='1')&&
   (!grid||!grid.hasAttributeNS(root.namespaceURI,'type')||attr(grid,'type')==='default'),simple);
  check(['header','footer'].every(k=>/^\d+$/.test(attr(margin,k)))&&!size.hasAttributeNS(root.namespaceURI,'code')&&
   (!margin.hasAttributeNS(root.namespaceURI,'gutter')||attr(margin,'gutter')==='0'),conflict);
  return [size,margin];
 }
 // Restrict the lexical edit to the verified trailing section. Re-serializing
 // the entire document would also rewrite namespaces, entities and whitespace.
 function rewrite(model,box){
  const [size,margin]=inspect(model,box);
  const {source}=model.pkg;
  const end=model.spans().get(model.paras.at(-1).node)?.[1];
  check(end&&!/<[!?]/.test(source.slice(end)));
  const fields=new Map([[size.nodeName,[size,{w:box.w,h:box.h}]],
   [margin.nodeName,[margin,{top:box.t,left:box.l,right:box.r,bottom:box.b}]]]);
  const tail=source.slice(end).replace(/<([^\s<>/]+)[^<>]*>/gu,(tag,name)=>{
   if(!fields.has(name))return tag;
   const [node,values]=fields.get(name);
   fields.delete(name);
   const updates=new Map();
   for(const [key,value] of Object.entries(values)){
    const a=node.getAttributeNodeNS(node.namespaceURI,key);
    check(a&&/^\d+$/.test(a.value));
    if(+a.value!==value){updates.set(a.name,String(value));a.value=String(value)}
   }
   const result=tag.replace(/(\s)([^\s="'<>/]+)(\s*=\s*)(["'])(.*?)\4/gs,(whole,space,key,eq,q,raw)=>{
    if(!updates.has(key))return whole;
    check(/^\d+$/.test(raw));
    const value=updates.get(key);
    updates.delete(key);
    return space+key+eq+q+value+q;
   });
   check(!updates.size);
   return result;
  });
  check(!fields.size);
  return source.slice(0,end)+tail;
 }
 async function apply(blob,layout){
  try{
   const box=target(layout);
   check(blob instanceof Blob&&blob.size,'请选择已套版的 DOCX 副本。');
   const open=file=>wordSource.open(new File([file],'套版副本.docx',{type:mime}),{snapshot:true});
   const model=await open(blob),{pkg}=model;
   // Reject byte-order marks and UTF-16 transcodes instead of silently
   // changing the encoding of an imported main part.
   const bytes=pkg.read('word/document.xml');
   check(!(bytes[0]===255||bytes[0]===254||bytes[0]===239&&bytes[1]===187&&bytes[2]===191),
    '请将原稿另存为普通 UTF-8 版 DOCX，保留原件后再套版。');
   const text=rewrite(model,box);
   // The in-memory DOM represents the expected result, independently of the
   // text splice. Verify both the writer input and the actual output archive.
   const verify=doc=>check(pkg.doc.isEqualNode(doc));
   const result=await pkg.write(text,verify);
   const copy=await open(result);
   verify(copy.pkg.doc);
   check(copy.pkg.source===text&&copy.box.sections===1&&keys.slice(1).every(k=>copy.box[k]===box[k]));
   check(copy.paras.length===model.paras.length&&copy.paras.every((p,i)=>p.text()===model.paras[i].text()));
   check(pkg.paths.length===copy.pkg.paths.length);
   for(const [i,path] of pkg.paths.entries()){
    check(copy.pkg.paths[i]===path);
    if(path==='word/document.xml')continue;
    const a=await pkg.resource(path),b=await copy.pkg.resource(path);
    check(a.length===b.length&&a.every((byte,j)=>byte===b[j]));
   }
   return result;
  }catch(error){
   if(error instanceof Error&&/[\u4e00-\u9fff]/.test(error.message))throw error;
   throw Error(failed);
  }
 }
 globalThis.letterPageCopy=Object.freeze({apply});
})();
