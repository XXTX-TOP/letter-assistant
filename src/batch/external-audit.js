// Read-only comparison against ledger heads. Never open the DOCX package.
;(()=>{
 'use strict';
 const maxBytes=120*1024*1024;
 const warnings=Object.freeze([
  '仅核对本次选择的 Word 副本和该模板的当前历史记录。未提供不代表已删除，其他位置的修改无法检测。',
  '字节不同可能只是另存或元数据变化，不能证明正文已改。改名提示只表示字节相同，不能确认归属。',
  '核对不会写入或解除保护。请先核实差异、重名和未能核对的文件，再决定是否更新。'
 ]);
 function key(name){
  if(typeof name!=='string'||/[\\/\0]/.test(name)||!name.toLowerCase().endsWith('.docx'))return '';
  return name.normalize('NFC').toLowerCase().normalize('NFC');
 }
 function sizeMatches(head,entry){
  return head.bytes==null||head.bytes===entry.size;
 }
 function digest(value){
  return typeof value==='string'&&/^[0-9a-f]{64}$/i.test(value)?value.toLowerCase():'';
 }
 // Missing key = absent, null = multiple entries. Never pick a winner by selection order.
 function add(map,k,entry){
  if(k)map.set(k,map.has(k)?null:entry);
 }
 async function scan(template,heads,files,{signal,progress}={}){
  function check(){
   if(signal?.aborted)throw new DOMException('已取消核对。','AbortError');
  }
  check();
  if(!template?.id||!Array.isArray(heads)||heads.some(h=>h?.templateId!==template.id))
   throw new TypeError('请仅使用当前模板的历史记录。');
  const total=files?.length;
  if(!Number.isSafeInteger(total)||total<0||total>20000)throw new RangeError('请一次选择不超过 20000 份文件。');
  const render=globalThis.letterBatchRender;
  if(typeof render?.fingerprint!=='function'||!globalThis.crypto?.subtle)
   throw Error('当前环境无法核对 Word 文件摘要。');

  const byName=new Map(),bySha=new Map(),selected=new Map(),digests=new Map();
  const rows=heads.map(head=>{
   const row={head,key:key(head.filename),sha:digest(head.sha)};
   add(byName,row.key,row);
   add(bySha,row.sha,row);
   return row;
  });
  // Snapshot File references before yielding. Only one file is hashed at a time.
  const pending=Array.from({length:total},(_,i)=>files[i]??files.item?.(i));
  const entries=[];
  for(let index=0;index<total;index++){
   check();
   const file=pending[index];
   pending[index]=null;
   const filename=typeof file?.name==='string'?file.name:'';
   const entry={index,filename,key:key(filename),size:file?.size};
   entries.push(entry);
   add(selected,entry.key,entry);
   if(!entry.key)entry.issue='unsupported';
   else if(!Number.isSafeInteger(entry.size)||entry.size<=0)entry.issue='unreadable';
   else if(entry.size>maxBytes)entry.issue='tooLarge';
   else{
    try{entry.sha=digest(await render.fingerprint(file))}
    catch{entry.sha=''}
    check();
    if(!entry.sha)entry.issue='unreadable';
    add(digests,entry.sha,entry);
   }
   progress?.({completed:index+1,total});
   check();
  }

  const items=rows.map(row=>{
   const {head,key:k,sha}=row;
   const entry=selected.get(k);
   if(!k)return {head,status:'unverifiable'};
   if(byName.get(k)===null||entry===null)return {head,status:'ambiguous'};
   if(entry){
    let status=entry.issue;
    if(!status){
     if(!sha)status='unverifiable';
     else if(entry.sha!==sha)status='changed';
     else status=sizeMatches(head,entry)?'same':'unverifiable';
    }
    return {head,status,index:entry.index,filename:entry.filename};
   }
   if(!sha)return {head,status:'unverifiable'};
   // Only an unclaimed, one-to-one digest can suggest a rename. It remains unmatched.
   const hint=digests.get(sha);
   if(hint===undefined||byName.has(hint?.key))return {head,status:'missing'};
   if(!hint||bySha.get(sha)!==row||selected.get(hint.key)!==hint)return {head,status:'ambiguous'};
   if(!sizeMatches(head,hint))return {head,status:'unverifiable'};
   hint.rename=true;
   return {head,status:'renamed',index:hint.index,filename:hint.filename};
  });
  const unmatched=[];
  for(const entry of entries){
   const {index,filename,key:k,issue}=entry;
   const row=byName.get(k);
   if(row&&selected.get(k)===entry)continue;
   const status=row===null||selected.get(k)===null?'ambiguous':issue||(entry.rename?'renamed':'unmatched');
   unmatched.push({index,filename,status,...(issue?{issue}:{})});
  }
  return {items,unmatched,warnings};
 }
 globalThis.letterBatchExternalAudit=Object.freeze({scan});
})();
