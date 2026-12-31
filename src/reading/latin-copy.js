// Optional final pass over a styled copy. Slots are top-level content indexes,
// not paragraph indexes (one table can contain many paragraphs).
;(()=>{
 'use strict';
 const faces=new Set(['Times New Roman','Arial','Calibri','Cambria','Georgia','Helvetica','Courier New','Aptos']);
 const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const mismatch='目标段落或原文已变化，请重新识别后再设置西文字体。';
 const locked='文稿或所选段落受保护、含域或复杂对象，未更改西文字体。';
 const failed='无法核实西文字体副本的完整性，已停止另存。';
 const check=(ok,message=failed)=>{if(!ok)throw Error(message)};
 function selections(items){
  check(Array.isArray(items)&&items.length<=6000,mismatch);
  const selected=new Map();
  for(let i=0;i<items.length;i++){
   const item=Object.getOwnPropertyDescriptor(items,i)?.value;
   check(item&&typeof item==='object'&&!Array.isArray(item)&&Reflect.ownKeys(item).length===3,mismatch);
   const get=k=>Object.getOwnPropertyDescriptor(item,k)?.value;
   const slot=get('slot'),text=get('text'),font=get('font');
   check(Number.isSafeInteger(slot)&&slot>=0&&!selected.has(slot)&&typeof text==='string'&&text.trim(),mismatch);
   check(faces.has(font),'请从支持的西文字体列表中选择字体。');
   selected.set(slot,{text,font});
  }
  return selected;
 }
 // Pair the original start tags with the parsed elements in document order.
 // Rewriting whole paragraphs would normalize entities, whitespace and prefixes.
 function positions(xml,p){
  check(!/<[!?]/.test(xml),locked);
  const nodes=[p,...p.getElementsByTagName('*')],at=new Map(),stack=[];
  let i=0;
  for(const m of xml.matchAll(/<(?:[^<>"']|"[^"]*"|'[^']*')+>/g)){
   const tag=m[0],start=m.index,end=start+tag.length;
   if(tag.startsWith('</')){
    const n=stack.pop();
    check(n&&tag.slice(2,-1).trim()===n.nodeName);
    at.get(n).close=start;
   }else{
    const n=nodes[i++];
    check(n&&tag.slice(1).split(/[\s/>]/,1)[0]===n.nodeName);
    at.set(n,{tag,start,end});
    if(!tag.endsWith('/>'))stack.push(n);
   }
  }
  check(!stack.length&&i===nodes.length);
  return at;
 }
 function paragraph(xml,p,font){
  const {kids}=wordStyle,ns=p.namespaceURI,at=positions(xml,p);
  const chunks=[];
  let cursor=0,found=false;
  function edit(start,end,replacement){
   check(start>=cursor&&end>=start);
   chunks.push(xml.slice(cursor,start),replacement);
   cursor=end;
  }
  for(const run of kids(p,'r')){
   if(!kids(run,'t').some(t=>t.textContent.length))continue;
   found=true;
   const props=kids(run,'rPr'),rp=props[0],list=kids(rp,'rFonts'),fonts=list[0];
   check(props.length<=1&&(!rp||rp===run.firstElementChild)&&list.length<=1,locked);
   const parent=fonts||rp||run,prefix=parent.prefix||parent.lookupPrefix(ns);
   check(prefix,locked);
   const q=key=>prefix+':'+key;
   if(fonts){
    check(!fonts.childElementCount,locked);
    const {start,end,tag}=at.get(fonts);
    const remove=new Set(),replace=new Set();
    let extra='';
    for(const key of ['ascii','hAnsi']){
     const theme=fonts.getAttributeNodeNS(ns,key+'Theme');
     if(theme){remove.add(theme.name);fonts.removeAttributeNode(theme)}
     const current=fonts.getAttributeNodeNS(ns,key);
     if(current){
      if(current.value!==font){replace.add(current.name);current.value=font}
     }else{
      fonts.setAttributeNS(ns,q(key),font);
      extra+=' '+q(key)+'="'+font+'"';
     }
    }
    if(!remove.size&&!replace.size&&!extra)continue;
    const changed=tag.replace(/(\s)([^\s="'<>/]+)(\s*=\s*)(["'])(.*?)\4/gs,(all,space,name,eq,quote)=>{
     if(remove.delete(name))return '';
     return replace.delete(name)?space+name+eq+quote+font+quote:all;
    });
    check(!remove.size&&!replace.size);
    edit(start,end,changed.replace(/\/?>$/,extra+'$&'));
   }else{
    // Preserve inherited East Asian and complex-script attributes. rStyle
    // must precede rFonts, which in turn precedes bold, size and other props.
    const node=key=>p.ownerDocument.createElementNS(ns,q(key));
    const propsNode=rp||node('rPr'),f=node('rFonts');
    const style=kids(propsNode,'rStyle');
    check(!style.length||style.length===1&&style[0]===propsNode.firstElementChild,locked);
    const before=style.length?style[0].nextElementSibling:propsNode.firstElementChild;
    for(const k of ['ascii','hAnsi'])f.setAttributeNS(ns,q(k),font);
    propsNode.insertBefore(f,before);
    let value='<'+q('rFonts')+' '+q('ascii')+'="'+font+'" '+q('hAnsi')+'="'+font+'"/>';
    if(!rp){
     run.insertBefore(propsNode,run.firstElementChild);
     value='<'+q('rPr')+'>'+value+'</'+q('rPr')+'>';
     const start=at.get(propsNode.nextElementSibling).start;
     edit(start,start,value);
    }else{
     const {end,close}=at.get(rp);
     if(close===undefined)edit(end-2,end,'>'+value+'</'+rp.nodeName+'>');
     else{
      const pos=before?at.get(before).start:close;
      edit(pos,pos,value);
     }
    }
   }
  }
  check(found,mismatch);
  return chunks.join('')+xml.slice(cursor);
 }
 function rewrite(model,selected){
  const {blocks,guarded}=letterSmartFormat.inspectWord(model,'套版副本.docx');
  check(!guarded&&!model.locked&&!model.unsupported,locked);
  const rows=new Map(blocks.map(b=>[b.id,b])),spans=model.spans(),{source}=model.pkg;
  const result=[];
  let cursor=0;
  for(const slot of [...selected.keys()].sort((a,b)=>a-b)){
   const {text,font}=selected.get(slot),p=model.content[slot],block=rows.get('w:'+slot);
   check(p?.kind==='p'&&p.editable&&!p.cell&&!p.locked&&block?.kind==='paragraph'&&!block.locked,locked);
   check(block.text===text&&p.text()===text,mismatch);
   const [start,end]=spans.get(p.node)||[];
   check(cursor<=start&&start<end);
   result.push(source.slice(cursor,start),paragraph(source.slice(start,end),p.node,font));
   cursor=end;
  }
  return result.join('')+source.slice(cursor);
 }
 async function apply(blob,assignments){
  try{
   check(blob instanceof Blob&&blob.size,'请选择已套版的 DOCX 副本。');
   const selected=selections(assignments);
   if(!selected.size)return blob;
   const open=file=>wordSource.open(new File([file],'套版副本.docx',{type:mime}),{snapshot:true});
   const model=await open(blob),{pkg}=model;
   const bytes=pkg.read('word/document.xml');
   check(bytes[0]!==255&&bytes[0]!==254&&!(bytes[0]===239&&bytes[1]===187&&bytes[2]===191),
    '主文档编码需要转换，请在 Word 中核对后另存。');
   const text=rewrite(model,selected);
   // Expected DOM was edited independently from the lexical splice above.
   const verify=doc=>check(pkg.doc.isEqualNode(doc));
   const result=await pkg.write(text,verify);
   const copy=await open(result);
   verify(copy.pkg.doc);
   check(copy.pkg.source===text&&copy.content.length===model.content.length&&
    copy.paras.length===model.paras.length&&copy.paras.every((p,i)=>p.text()===model.paras[i].text()));
   check(pkg.paths.length===copy.pkg.paths.length);
   for(const [i,path] of pkg.paths.entries()){
    check(copy.pkg.paths[i]===path);
    if(path==='word/document.xml')continue;
    const a=await pkg.resource(path),b=await copy.pkg.resource(path);
    check(a.length===b.length&&a.every((v,j)=>v===b[j]));
   }
   return result;
  }catch(error){
   if(error instanceof Error&&/[\u4e00-\u9fff]/.test(error.message))throw error;
   throw Error(failed);
  }
 }
 globalThis.letterLatinCopy=Object.freeze({apply});
})();
