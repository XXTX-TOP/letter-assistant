// AppKit can defer an exit decision. Browsers cannot await pagehide, so start
// committing on backgrounding and warn only while uncommitted data remains.
(()=>{
 const writing=()=>pending||activeSaves||wordSession.busy||filing.printing||filing.pending||backupUI.busy||
  window.letterVault?.busy||pdfPosition||document.body.classList.contains('preparingPrint')||
  $('export').disabled||$('printPdf').disabled;
 const regionalDirty=()=>window.letterRegional?.hasUnsaved?.()===true;
 const dirty=()=>revision&&revision!==savedRevision||projectUI.unwritten;
 const save=()=>{if(revision)remember();projectUI.flush()};
 window.letterFinishWrites=async()=>{
  const rev=revision,stamp=projectUI.stamp;
  save();
  if(proofCenter.busy)return '排版校验或副本清理尚未完成，请在精准校验中取消或稍候再退出。';
  await Promise.all([photoDrafts.flush(),filing.flush()]);
  if(regionalDirty())return window.letterAppLocale?.text?.('regional.closeWarning','地区文稿尚未保存。请返回地区编辑器，先将草稿保存到文件。')||'地区文稿尚未保存。请返回地区编辑器，先将草稿保存到文件。';
  if(rev!==revision||stamp!==projectUI.stamp)return '等待期间文稿又有改动，请先核对最新内容。';
  if(writing()||photoDrafts.busy)return '图片、文稿或档案还在处理，请稍候再退出。';
  if(dirty()&&globalThis.letterPersonal?.enabled('save')===false)return '自动保存已关闭。请返回编辑，在「最近草稿」中保留当前版本，或将草稿另存为文件。';
  if(dirty())return '最新修改没有完整暂存。请返回编辑，将草稿另存为文件。';
  if(filing.failures.size)return '有成品尚未存入发文台账。请返回台账重试或将成品另存为文件。';
  return '';
 };
 window.addEventListener('storage',photoDrafts.otherWrite);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)save()});
 if(!window.webkit?.messageHandlers?.wordDirty)window.addEventListener('beforeunload',e=>{
  save();
  if(regionalDirty()||dirty()||photoDrafts.busy||writing()||filing.failures.size){
   e.preventDefault();e.returnValue='';
  }
 });
})();
