// This is an export option. A legacy draft's boolean still round-trips;
// opening an original Word document never changes how its parts are saved.
const wordOutput=(()=>{
 const key='letter.word.subset.1',button=$('wordSize'),panel=$('sizeOptions');
 const choices=[...panel.querySelectorAll('input[name=wordMode]')];
 const labels={full:'完整嵌字',subset:'精简嵌字',none:'不嵌字'};
 let compact=false,last='';
 try{compact=localStorage.getItem(key)==='yes'}catch(_){}
 const control=()=>projectUI.active?document.querySelector('[data-doc="embed"]'):$('embed');
 function mode(enabled){return !enabled?'none':compact?'subset':'full'}
 function sync(m){
  const current=mode(m.embed);
  if(button.dataset.mode===current)return;
  button.dataset.mode=current;
  $('wordSizeLabel').textContent=labels[current];
  button.title='Word 大小 · '+labels[current];
  button.setAttribute('aria-label',button.title);
 }
 // Preserve the saved choice in older drafts. Resolve against this
 // computer only for the current export, before starting the worker.
 function available(m){
  const ids=m.faceIDs||officeFaces.used(m);
  const usable=row=>officeFaces.editable(row)&&personalFonts.has(row);
  const selected=ids.map(officeFaces.get).filter(usable);
  const song=selected.find(row=>row.cn==='宋体')||(!nativeSong&&officeFaces.list.find(row=>row.cn==='宋体'&&usable(row)));
  const missing=[];
  if(!personalFonts.hasOriginalFang())missing.push('仿宋_GB2312');
  if(!nativeSong&&!song)missing.push('宋体');
  const extra=selected.some(row=>row.id!=='fang'&&row.cn!=='宋体');
  return {missing,any:missing.length<2||extra,ids:song?[song.id,...ids.filter(id=>id!==song.id)]:ids};
 }
 function model(m){
  if(!m.embed)return m;
  if(!packagedOfficeFonts){
   const {ids,any,missing}=available(m);
   if(!any)return {...m,embed:false,subsetFonts:false};
   m={...m,faceIDs:ids,partialFonts:missing.length>0};
  }
  return compact?{...m,subsetFonts:true}:m;
 }
 function confirmFonts(m){
  if(!m.embed||packagedOfficeFonts)return true;
  const {missing,any}=available(m);
  if(!any)return confirm('未找到可嵌入的本机字体。此次仅保存字体名称，继续导出吗？');
  return !missing.length||confirm(missing.join('、')+' 没有可嵌入的文件。此次只嵌入已导入且允许嵌入的字体，其余记录字体名称，继续导出吗？');
 }
 function record(m,blob){
  const size=blob.size>=1000000?(blob.size/1000000).toFixed(2)+' MB':Math.ceil(blob.size/1000)+' KB';
  last=labels[m.embed?m.subsetFonts?'subset':'full':'none']+(m.partialFonts?'（部分字库）':'')+' · '+size;
  $('wordLastSize').textContent='最近生成的 Word　'+last;
  return size;
 }
 const opened=()=>panel.hasAttribute('open');
 function close(){
  if(!opened())return;
  if(panel.close)panel.close();else panel.removeAttribute('open');
  button.focus({preventScroll:true});
 }
 function show(){
  if(opened()||document.body.classList.contains('reading')||$('export').disabled)return;
  const current=mode(control().checked);
  for(const input of choices){
   input.checked=input.value===current;
   input.disabled=input.value==='subset'&&typeof WebAssembly==='undefined';
  }
  if(panel.showModal)panel.showModal();else panel.setAttribute('open','');
  choices.find(n=>n.checked)?.focus();
 }
 button.onclick=show;
 $('sizeCancel').onclick=close;
 $('sizeSave').onclick=()=>{
  const selected=choices.find(n=>n.checked&&!n.disabled)?.value;
  if(!selected)return;
  const box=control();
  if(box.disabled||$('export').disabled)return notify('请先结束当前操作。');
  if(selected!=='none'){
   compact=selected==='subset';
   try{localStorage.setItem(key,compact?'yes':'no')}catch(_){}
  }
  if(box.checked!==(selected!=='none'))box.click();
  sync({embed:box.checked});close();
  notify('Word 导出已设为'+labels[selected]+'。');
 };
 panel.oncancel=e=>{e.preventDefault();close()};
 panel.onclick=e=>{if(e.target===panel){
  const r=panel.getBoundingClientRect();
  if(e.clientY<r.top||e.clientY>r.bottom||e.clientX<r.left||e.clientX>r.right)close();
 }};
 document.addEventListener('change',e=>{
  if(e.target.matches('#embed,[data-doc="embed"]'))sync({embed:e.target.checked});
 });
 return {show,sync,model,confirmFonts,record,get active(){return opened()}};
})();
