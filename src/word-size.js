// This is an export option. A legacy draft's boolean still round-trips;
// opening an original Word document never changes how its parts are saved.
const wordOutput=(()=>{
 const key='letter.word.subset.1',button=$('wordSize'),panel=$('sizeOptions');
 const choices=[...panel.querySelectorAll('input[name=wordMode]')];
 const labels={full:'完整嵌字',subset:'精简嵌字',none:'不嵌字',strict:'精确 · 完整嵌字'};
 let compact=false,last='';
 try{compact=localStorage.getItem(key)==='yes'}catch(_){}
 const control=()=>projectUI.active?document.querySelector('[data-doc="embed"]'):$('embed');
 function mode(enabled){return !enabled?'none':compact?'subset':'full'}
 function sync(m){
  const current=$('proofStrict').checked?'strict':mode(m.embed);
  if(button.dataset.mode===current)return;
  button.dataset.mode=current;
  $('wordSizeLabel').textContent=labels[current];
  button.title='Word 大小 · '+labels[current];
  button.setAttribute('aria-label',button.title);
 }
 function model(m){return m.embed&&compact?{...m,subsetFonts:true}:m}
 function record(m,blob){
  const size=blob.size>=1000000?(blob.size/1000000).toFixed(2)+' MB':Math.ceil(blob.size/1000)+' KB';
  last=labels[m.embed?m.subsetFonts?'subset':'full':'none']+' · '+size;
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
  $('sizeProofHint').hidden=!$('proofStrict').checked;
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
  if($('proofStrict').checked){
   if($('proofStrict').disabled)return notify('请先结束字体核对。');
   $('proofStrict').click();
  }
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
  if(!e.target.matches('#embed,[data-doc="embed"]'))return;
  const strict=$('proofStrict');
  if(strict.checked&&e.isTrusted&&!strict.disabled){
   strict.checked=false;strict.onchange();
   notify('已按嵌字选项退出精确模式。');
  }
  sync({embed:e.target.checked});
 });
 return {show,sync,model,record,get active(){return opened()}};
})();
