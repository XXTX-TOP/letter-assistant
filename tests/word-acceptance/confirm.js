'use strict';
// Only loaded from the private LA-01 site. This harness never writes to Word
// itself. A confirmed input goes through the packaged selection editor.
(()=>{
 const get=id=>document.getElementById(id);
 const selected=get('selected'),editor=get('selectionEditor'),panel=get('selectionPanel');
 const preview=get('reviewDate'),confirm=get('confirmDate'),cancel=get('cancelDate');
 const status=get('reviewStatus'),old='2026年12月15日',next='2026年12月16日';
 let serial=0,allowed=null,submitted=false;
 const visible=()=>!panel.hidden&&!editor.hidden&&!get('workspace').hidden;
 function clear(message=''){
  ++serial;
  status.textContent=message;
  confirm.hidden=cancel.hidden=true;
  preview.hidden=false;
  preview.disabled=submitted||selected.value!==old;
  selected.readOnly=true;
 }
 // The recognition panel is for comparison only in this candidate.
 const lockFields=()=>get('fields').querySelectorAll('textarea,input').forEach(el=>{el.readOnly=true});
 new MutationObserver(lockFields).observe(get('fields'),{childList:true,subtree:true});
 lockFields();
 new MutationObserver(()=>clear(submitted?'请另存为副本，重新打开后核对。':
   selected.value===old?'':'请只选择样函末尾的原落款日期。'))
   .observe(editor,{attributes:true,attributeFilter:['hidden']});
 new MutationObserver(()=>{if(!visible())clear()})
   .observe(panel,{attributes:true,attributeFilter:['hidden']});
 for(const type of ['beforeinput','compositionstart','compositionend','input']){
  document.addEventListener(type,e=>{
   if(e!==allowed&&(e.target===selected||get('fields').contains(e.target))){
    e.preventDefault();e.stopImmediatePropagation();
   }
  },true);
 }
 // Compare both the current selection and the unique body range. Merely
 // seeing the same string in a different location is not permission.
 async function onSample(){
  return Word.run(async ctx=>{
   const body=ctx.document.body,s=ctx.document.getSelection();
   body.load('text');s.load('text');
   const found=body.search(old,{matchWildcards:false,ignoreSpace:false,ignorePunct:false});
   found.load('items/text');await ctx.sync();
   // Never join a split document number or date by stripping all whitespace.
   // Paragraphs and manual breaks may separate the *lines* of a signature.
   const lines=body.text.split(/[\r\n\v\f\u0007\u2028\u2029]/)
    .map(line=>line.trim()).filter(Boolean);
   const meta=lines.filter(line=>line.includes('文件编号'));
   if(s.text!==old||found.items.length!==1||found.items[0].text!==old||
      meta.length!==1||!/^文件编号[:：]\s*LAB-2026-11-007\s*紧急程度[:：].*发文时间\s*2026\.12\.2$/.test(meta[0])||
      !lines.includes('本函为排版核对样稿，仅用于检查日期和版面。请核对现场记录。')||
      lines.at(-3)!=='示例物业管理有限公司'||lines.at(-2)!=='示例分公司'||lines.at(-1)!==old)return false;
   const same=s.compareLocationWith(found.items[0]);
   await ctx.sync();
   return same.value==='Equal';
  });
 }
 async function check(commit,event){
  if(!event.isTrusted||!visible()||submitted||selected.value!==old)return;
  const ticket=++serial;
  preview.disabled=confirm.disabled=true;
  try{
   const ready=await onSample();
   if(ticket!==serial||!visible())return;
   if(!ready||selected.value!==old)return clear('未能核对样函和当前选区。原文未改。');
   if(!commit){
    preview.hidden=true;
    confirm.hidden=cancel.hidden=false;
    status.textContent=old+' → '+next+'。发文时间和文号保持原样。';
    confirm.disabled=false;confirm.focus();
    return;
   }
   submitted=true;
   clear('已提交到选区编辑，请核对下方 Word 回读结果。');
   selected.value=next;
   allowed=new Event('input',{bubbles:true});
   try{selected.dispatchEvent(allowed)}finally{allowed=null}
  }catch(_){
   if(ticket===serial)clear('无法确认样函或选区。原文未改。');
  }finally{
   confirm.disabled=false;
   if(!submitted&&selected.value===old)preview.disabled=false;
  }
 }
 preview.onclick=e=>check(false,e);
 cancel.onclick=()=>clear('已取消。原文未改。');
 confirm.onclick=e=>check(true,e);
 clear();
})();
