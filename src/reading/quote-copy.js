// Optional pass over a DOCX copy. The only public unit of selection is a whole pair.
;(()=>{
 'use strict';
 const main='word/document.xml',mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const mismatch='引号、原文或保护状态已变化，请重新检查并成对选择。';
 const failed='无法核实引号副本的完整性，已停止另存。';
 const check=(ok,message=failed)=>{if(!ok)throw Error(message)};
 const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);

 // Word's parsed units identify the editable w:t nodes. Locate their original
 // spellings without serializing a run, normalizing entities or searching by text.
 function offsets(p,source,span){
  const part=p.parts[0];
  if(!span||p.parts.length!==1||part.kind!=='text'||!part.editable||part.base!==part.value||part.marks?.length)return null;
  const nodes=[p.node,...p.node.getElementsByTagName('*')],positions=new Map();
  let [pos,limit]=span,index=0,unit=0,base=0;
  while(pos<limit){
   const start=source.indexOf('<',pos);
   if(start<0||start>=limit||source[start+1]==='!'||source[start+1]==='?')return null;
   let end=start+1;
   while(end<limit&&source[end]!=='>'){
    const ch=source[end++];
    if(ch==='"'||ch==="'"){
     const close=source.indexOf(ch,end);
     if(close<0||close>=limit)return null;
     end=close+1;
    }
   }
   if(end>=limit)return null;
   pos=end+1;
   if(source[start+1]==='/')continue;
   const node=nodes[index++];
   if(!node||!source.startsWith(node.nodeName,start+1)||!' \t\n\r/>'.includes(source[start+1+node.nodeName.length]))return null;
   if(node.localName!=='t')continue;
   const u=part.units[unit++];
   if(!u||nodes[u.at+1]!==node||node.parentNode.parentNode!==p.node||u.original!==node.textContent)return null;
   if(!u.original.length)continue;
   const text=node.firstChild;
   if(node.childNodes.length!==1||text.nodeType!==3||source[end-1]==='/')return null;
   // DOM already decoded every entity. Consume one lexical token per Unicode
   // scalar, including numeric references, and reject any ambiguous mapping.
   let cursor=pos;
   for(let i=0;i<u.original.length;){
    const size=u.original.codePointAt(i)>65535?2:1,at=cursor;
    if(source[cursor]==='&'){
     const semi=source.indexOf(';',cursor+1);
     if(semi<0||semi>=limit)return null;
     cursor=semi+1;
    }else{
     if(source[cursor]==='<'||source.codePointAt(cursor)!==u.original.codePointAt(i))return null;
     cursor+=size;
    }
    if(u.original[i]==='"'||u.original[i]==="'")positions.set(base+i,{at,to:cursor,text,i});
    i+=size;
   }
   if(!source.startsWith('</'+node.nodeName,cursor))return null;
   base+=u.original.length;
  }
  return index===nodes.length&&unit===part.units.length&&base===part.value.length?positions:null;
 }

 function proposals(model){
  if(!model||model.released||model.locked||model.unsupported!==0||model.pkg?.template)return [];
  const {blocks,guarded}=letterSmartFormat.inspectWord(model,'套版副本.docx');
  if(guarded||blocks.length!==model.content.length)return [];
  const {pkg}=model,bytes=pkg.read(main);
  if(bytes[0]===255||bytes[0]===254||bytes[0]===239&&bytes[1]===187&&bytes[2]===191)return [];
  // Do not accidentally end a citation or fence at a table or opaque object.
  // Scan once, before filtering the slots that may be offered for editing.
  const lines=blocks.map(b=>b.kind==='paragraph'?b.text:'\uFFFC');
  const marks=letterQuoteReview.scan(lines.join('\n'));
  if(!marks.length)return [];
  check(marks.length%2===0);
  const spans=model.spans(),result=[];
  let offset=0,k=0;
  for(let slot=0;slot<blocks.length&&k<marks.length;slot++){
   const line=lines[slot],base=offset,b=blocks[slot],p=model.content[slot];
   offset+=line.length+1;
   let positions;
   while(k<marks.length&&marks[k].start<offset){
    const a=marks[k++],z=marks[k++],start=a.start-base,end=z.end-base;
    if(!a.group||a.group!==z.group||start<0||end>line.length||a.end>=z.start||
       a.end!==a.start+1||z.end!==z.start+1||line[start]!==a.before||line[end-1]!==z.before)continue;
    if(b.id!=='w:'+slot||b.kind!=='paragraph'||b.locked||b.numbering||p.kind!=='p'||!p.editable||
       p.locked||p.cell||p.header||p.omitted||p.role!=='body'||p.style.prefix||p.style.listLayout)continue;
    if(positions===undefined)positions=p.text()===line?offsets(p,pkg.source,spans.get(p.node)):null;
    const left=positions?.get(start),right=positions?.get(end-1);
    if(!left||!right||left.to>right.at)continue;
    const before=line.slice(start,end),after=a.after+before.slice(1,-1)+z.after;
    result.push({row:{slot,start,end,before,after},left,right});
   }
  }
  check(result.length<=6000);
  return result;
 }
 function inspect(model){
  try{return proposals(model).map(x=>x.row)}
  catch{return []}
 }
 function selections(items){
  check(Array.isArray(items)&&items.length<=6000,mismatch);
  const pending=new Map();
  for(let i=0;i<items.length;i++){
   const item=Object.getOwnPropertyDescriptor(items,i)?.value;
   check(item&&typeof item==='object'&&!Array.isArray(item)&&Reflect.ownKeys(item).length===5,mismatch);
   const get=k=>Object.getOwnPropertyDescriptor(item,k)?.value;
   const slot=get('slot'),start=get('start'),end=get('end'),before=get('before'),after=get('after');
   check([slot,start,end].every(n=>Number.isSafeInteger(n)&&n>=0)&&end>start+2,mismatch);
   const key=slot+':'+start;
   check(typeof before==='string'&&typeof after==='string'&&before.length===end-start&&after.length===before.length&&
    !pending.has(key),mismatch);
   pending.set(key,{end,before,after});
  }
  return pending;
 }
 async function apply(blob,selectedArray){
  try{
   check(blob instanceof Blob&&blob.size,'请选择普通 DOCX 副本。');
   const pending=selections(selectedArray);
   if(!pending.size)return blob;
   const open=b=>wordSource.open(new File([b],'套版副本.docx',{type:mime}),{snapshot:true});
   const model=await open(blob),{pkg}=model,edits=[];
   // Snapshot and re-scan. Caller-supplied replacement text never enters the XML.
   for(const {row,left,right} of proposals(model)){
    const key=row.slot+':'+row.start,want=pending.get(key);
    if(!want)continue;
    check(row.end===want.end&&row.before===want.before&&row.after===want.after,mismatch);
    pending.delete(key);
    edits.push([left,row.after[0]],[right,row.after.at(-1)]);
   }
   check(!pending.size,mismatch);
   const chunks=[];
   let cursor=0;
   for(const [{at,to,text,i},replacement] of edits){
    check(cursor<=at&&at<to);
    chunks.push(pkg.source.slice(cursor,at),replacement);
    cursor=to;
    // Independent expected DOM on the private, freshly opened copy.
    text.replaceData(i,1,replacement);
   }
   const xml=chunks.join('')+pkg.source.slice(cursor);
   const verify=doc=>check(pkg.doc.isEqualNode(doc));
   const result=await pkg.write(xml,verify),copy=await open(result);
   verify(copy.pkg.doc);
   check(copy.pkg.source===xml&&copy.content.length===model.content.length&&copy.paras.length===model.paras.length);
   check(same(pkg.paths,copy.pkg.paths));
   for(const path of pkg.paths){
    if(path!==main)check(same(await pkg.resource(path),await copy.pkg.resource(path)));
   }
   return result;
  }catch(error){
   if(error instanceof Error&&error.message===mismatch)throw error;
   throw Error(failed);
  }
 }
 globalThis.letterQuoteCopy=Object.freeze({inspect,apply});
})();
