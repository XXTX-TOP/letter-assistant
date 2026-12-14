// One selection in an imported Word text field. Keep an exact snapshot until
// confirmation, never locate the target by searching the document for text.
function makeWordReplacement({guard,inputFor}){
 const box=$('wordReplace'),before=$('wordBefore'),after=$('wordAfter'),apply=$('wordReplaceApply'),undo=$('wordReplaceUndo');
 document.body.append(box);
 let pending,last;
 const boundary=(text,at)=>!(/[\udc00-\udfff]/.test(text.charAt(at)));
 const same=(t,s)=>t.value===s.value&&t.marks===s.marks&&t.allocation===s.allocation;
 const snapshot=t=>({value:t.value,marks:t.marks,allocation:t.allocation});
 function location(t,a,b){
  // This preview is a continuous sheet. Use the measured text, not a fixed
  // number of characters per page. Page breaks in Word may differ.
  const root=$('wordPaper'),whole=root.getBoundingClientRect(),css=getComputedStyle(root);
  const inner=parseFloat(css.minHeight)-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom);
  const scale=whole.width/root.offsetWidth;
  const fallback='连续预览无法确定页码。请在 Word 中核对分页。';
  if(!(inner>0&&scale>0))return fallback;
  const r=document.createRange(),walker=document.createTreeWalker(t.el,NodeFilter.SHOW_TEXT);
  let start=0,found=false;
  for(let n;n=walker.nextNode();){
   if(!found&&a<start+n.length){r.setStart(n,a-start);found=true}
   if(b<=start+n.length){
    if(!found)return fallback;
    r.setEnd(n,b-start);
    if(r.toString()!==t.value.slice(a,b))return fallback;
    const rect=r.getBoundingClientRect();
    if(!rect.height)return fallback;
    const page=y=>Math.max(1,1+Math.floor(((y-whole.top)/scale-parseFloat(css.paddingTop))/inner));
    const first=page(rect.top),end=page(rect.bottom-.1);
    return '选区约在第 '+first+(end>first?'–'+end:'')+' 页。连续预览为估算，改动可能影响本页及后续分页。请在 Word 中复核。';
   }
   start+=n.length;
  }
  return fallback;
 }
 function close(){
  pending=null;
  if(box.open&&box.close)box.close();
  else box.removeAttribute('open');
  before.textContent=after.value=$('wordReplaceWhere').textContent=$('wordReplaceDelta').textContent='';
 }
 function clear(){
  close();last=null;undo.hidden=true;
 }
 function refresh(){
  if(!pending)return;
  const change=after.value.length-pending.selected.length;
  const invalid=clean(after.value)!==after.value||after.value.length>after.maxLength||!boundary(after.value,0)||/[\ud800-\udbff]$/.test(after.value);
  apply.disabled=invalid||after.value===pending.selected;
  apply.textContent=after.value?'确认替换':'删除选中文字';
  $('wordReplaceDelta').textContent=invalid?'请检查特殊字符或文字长度。':!after.value?'仅删除本次选中的文字。':
   change===0?'字数不变。':'比原文'+(change>0?'增加 ':'减少 ')+Math.abs(change)+' 个字符。';
 }
 function open(input){
  if(!guard()||!input?.isConnected||!input.richSource?.editable||pending)return;
  const t=input.richSource,a=input.selectionStart,b=input.selectionEnd;
  if(a>=b||input.value!==t.value||!boundary(t.value,a)||!boundary(t.value,b)){
   notify('请先在同一段或同一单元格内选中要修改的完整文字。');return;
  }
  const selected=t.value.slice(a,b);
  pending={input,t,a,b,selected,prior:snapshot(t)};
  $('wordReplaceWhere').textContent=t.label+' · 第 '+(t.p.index+1)+' 段。'+location(t,a,b);
  before.textContent=selected;
  after.maxLength=Math.max(selected.length,input.maxLength-input.value.length+selected.length);
  after.value=selected;refresh();
  formatUI.forget();
  if(box.showModal)box.showModal();else box.setAttribute('open','');
  after.focus();after.select();
 }
 function sync(input,a,b){
  input.value=input.richSource.value;
  input.oninput();input.focus({preventScroll:true});
  input.setSelectionRange(a,b);input.scrollIntoView({block:'nearest'});
 }
 function cancel(){
  if(!pending)return;
  const {input,a,b}=pending;
  close();
  if(input.isConnected){input.focus({preventScroll:true});input.setSelectionRange(a,b)}
 }
 after.oninput=refresh;
 $('wordReplaceCancel').onclick=cancel;
 box.oncancel=e=>{e.preventDefault();cancel()};
 box.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();cancel()}
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();apply.click()}
  e.stopPropagation();
 };
 apply.onclick=()=>{
  if(!pending||!guard())return;
  refresh();if(apply.disabled)return;
  const {t,a,b,input,prior}=pending,added=after.value;
  if(!input.isConnected||input.value!==prior.value||!same(t,prior)){
   close();notify('原稿已经变化，请重新选中文字。');return;
  }
  const value=prior.value.slice(0,a)+added+prior.value.slice(b);
  const marks=textMarks.edit(t.marks,prior.value,value,null,[a,b]);
  wordSource.editText(t,value,[a,b]);
  t.marks=marks.length?marks:undefined;
  close();
  last={t,a,b,prior,result:snapshot(t)};undo.hidden=false;
  sync(input,a,a+added.length);
  notify('已修改一处。请用“另存 Word”保存修订稿。');
 };
 undo.onclick=()=>{
  if(!last||!guard())return;
  const {t,a,b,prior,result}=last;
  if(!same(t,result)){
   last=null;undo.hidden=true;notify('本段又有修改，已保留最新内容。');return;
  }
  const input=inputFor(t);
  if(!input)return;
  formatUI.forget();Object.assign(t,prior);last=null;undo.hidden=true;
  sync(input,a,b);
 };
 return {open,clear};
}
