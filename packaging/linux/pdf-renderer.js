// The shared print button has already validated and paginated this draft,
// replaced thumbnails with originals, and waited for image decoding.
async function saveA4Preview(version,stamp){
 if(document.body.classList.contains('requestPaper')){
  notify('此稿采用专用表单尺寸。请导出 Word，保留原纸型。');return;
 }
 const kind=projectUI.kind,active=projectUI.active,count=$('sheets').childElementCount;
 if(!count)throw Error('没有可导出的预览页');
 await document.fonts.ready;
 window.previewPDFCurrent=()=>version===revision&&stamp===projectUI.stamp&&kind===projectUI.kind&&
  active===projectUI.active&&!document.body.classList.contains('reading')&&
  document.body.classList.contains('preparingPrint')&&
  $('sheets').querySelectorAll(':scope > .frame > .paper').length===count;
 try{
  const status=await window.savePreviewPDF();
  notify(({
   saved:'已另存 A4 PDF，共 '+count+' 页。请核对字体、落款和分页。',
   canceled:'已取消 PDF 导出。',
   changed:'稿件已变动，请核对预览后重新导出 PDF。',
   exists:'同名文件已保留，请换一个文件名。'
  })[status]||'未能保存 PDF，请检查本机目录权限和剩余空间后重试。');
  return status;
 }finally{delete window.previewPDFCurrent}
}
