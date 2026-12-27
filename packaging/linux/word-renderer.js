// Only the normal letter's Linux Word action uses this adapter. The existing
// browser/other-template generated records keep their original meaning.
async function saveLetterWordFile(blob,name,m,snapshot,source=getDraft(),current){
 const draft=filing.prepare(source,m,name,'Word');
 const a=document.createElement('a');
 const url=URL.createObjectURL(blob);
 let request,status,receipt;
 try{
  request=filing.capture(blob,name,'',draft,true);
  a.href=url;a.download=name;
  document.body.appendChild(a);
  $('export').textContent='等待保存…';
  const sha=await filing.digest(blob);
  const result=await window.saveLetterWord(url,blob.size,sha,name,()=>a.click());
  if(result?.status==='saved'&&result.sha===sha&&typeof result.name==='string'&&
    /\.docx$/i.test(result.name)&&!/[\\/\x00-\x1f\x7f]/.test(result.name)){
   receipt={name:result.name,sha};
   status='saved';
  }else status=['canceled','exists'].includes(result)?result:'failed';
 }catch{status='failed'}
 finally{
  a.remove();
  URL.revokeObjectURL(url);
  if(request)filing.saved(request,status==='saved',receipt);
 }
 if(status==='saved'){
  const changed=current?!current():revision!==snapshot||projectUI.active;
  notify(changed?'已保存导出时的 Word 版本，后续修改未写入该文件。':
   m.seq?'Word 文件已保存，请核对签发信息与分页。':'Word 文件已保存，流水号留空供补填。');
 }else if(status==='canceled')notify('已取消另存 Word，未登记发文号。');
 else if(status==='exists')notify('同名文件已保留，请换名另存。未登记发文号。');
 else notify('未确认 Word 保存成功，未登记发文号。请检查保存目录。');
}
