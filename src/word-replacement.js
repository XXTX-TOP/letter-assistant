// Explicit selections have reliable source offsets even for identical words.
// Mixed typing, overlapping replacements or character formatting are reviewed
// together as a text block. Never infer a deletion position from a string diff.
const wordSelections=(()=>{
 function entries(t){
  const log=t.selections;
  if(!log||t.marks?.length||log.value!==t.value||log.allocation!==t.allocation)return;
  return log.items;
 }
 function record(t,prior,a,b,added){
  delete t.selections;
  if(t.value===t.base||t.marks?.length||prior.marks?.length)return;
  const old=prior.value===t.base?[]:entries(prior);
  if(!old||old.length>=100)return;
  let delta=0,index=0;
  for(const item of old){
   const start=item.start+delta,end=start+item.added.length;
   if(b<=start)break;
   if(a<end)return;
   delta+=item.added.length-(item.end-item.start);
   index++;
  }
  const items=old.slice();
  items.splice(index,0,{start:a-delta,end:b-delta,added});
  t.selections={value:t.value,allocation:t.allocation,items};
 }
 // Rebuild on a copy so restored words return to their original styled runs.
 // Replay from right to left, keeping every remaining source offset stable.
 function restore(t,target){
  const items=entries(t);
  const at=items?.indexOf(target)??-1;
  if(at<0)return false;
  function replay(copy,last,first){
   for(let i=last;i>=first;i--){
    const {start,end,added}=items[i];
    wordSource.editText(copy,copy.value.slice(0,start)+added+copy.value.slice(end),[start,end]);
   }
   return copy;
  }
  // Both replays start with exactly the same edits to the right of the
  // selection. editText replaces allocation, never mutates its pieces.
  const right=replay({base:t.base,units:t.units,value:t.base},items.length-1,at+1);
  const check=replay({...right},at,0);
  if(check.value!==t.value||JSON.stringify(wordSource.distribute(check))!==JSON.stringify(wordSource.distribute(t)))return false;
  const remaining=items.filter(item=>item!==target);
  const {value,allocation}=replay(right,at-1,0);
  t.value=value;t.allocation=allocation;
  t.selections=value===t.base?undefined:{value,allocation,items:remaining};
  return true;
 }
 return {entries,record,restore};
})();

// One selection in an imported Word text field. Keep an exact snapshot until
// confirmation, never locate the target by searching the document for text.
function makeWordReplacement({guard,inputFor}){
 const box=$('wordReplace'),before=$('wordBefore'),after=$('wordAfter'),apply=$('wordReplaceApply'),undo=$('wordReplaceUndo');
 document.body.append(box);
 let pending,last;
 const boundary=(text,at)=>!(/[\udc00-\udfff]/.test(text.charAt(at)));
 const same=(t,s)=>t.value===s.value&&t.marks===s.marks&&t.allocation===s.allocation&&t.selections===s.selections;
 const snapshot=t=>({value:t.value,marks:t.marks,allocation:t.allocation,selections:t.selections});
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
  wordSelections.record(t,prior,a,b,added);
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

// Keep the source preview and source bytes available for undo. The pending
// file is read just once, so confirmation and saving use identical bytes.
function makeWordPhoto({guard,current,allowed,changed,fail}){
 const {ensure}=wordArchive;
 const box=$('photoCompare'),pick=$('pickAttachment'),check=$('photoConfirm'),apply=$('photoApply');
 prepareTemplateDialog(box);
 let selected,pending,edit,reading=false;
 function discard(){
  if(pending)URL.revokeObjectURL(pending.url);
  pending=null;
  $('photoBefore').removeAttribute('src');$('photoAfter').removeAttribute('src');
  $('photoInfo').textContent='';check.checked=false;apply.disabled=true;
 }
 function clear(){
  if(box.open)box.close();
  discard();
  selected=null;pick.value='';
  if(edit)URL.revokeObjectURL(edit.url);
  edit=null;
 }
 function restore(){
  if(!edit)return;
  const {img,original,url}=edit;
  img.src=original;img.classList.remove('swappedPhoto');
  URL.revokeObjectURL(url);edit=null;status();
 }
 function status(){
  $('restorePhoto').hidden=!edit;
  $('photoHint').textContent=edit?'已更换第 '+(edit.p.index+1)+' 段附图。另存后重新导入可更换下一幅。':
   '点预览中可选的正文附图，用同格式、同比例的图片替换。每次只改一幅。';
 }
 function start(m){
  const choices=wordSource.attachments(m);
  $('photoTools').hidden=!choices.size;status();
  for(const [pic,{p,type}] of choices){
   const img=pic.el;
   img.classList.add('choosePhoto');img.tabIndex=0;img.setAttribute('role','button');
   img.title='替换第 '+(p.index+1)+' 段附图（'+type.slice(6).toUpperCase()+'）';
   img.setAttribute('aria-label',img.title);
   img.onclick=e=>{
    e.stopPropagation();
    if(!guard())return;
    if(!allowed())return notify('请在普通原稿编辑模式下替换附图。');
    if(edit)return notify('请先还原附图，或另存后重新导入修订稿。');
    if(!img.complete||!img.naturalWidth)return notify('请等原图显示完整后再试。');
    selected={m,p,pic,type,img,original:img.src};
    pick.accept=type;pick.click();
   };
   img.onkeydown=e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();img.click()}
   };
  }
 }
 pick.onchange=async()=>{
  const file=pick.files[0],target=selected;pick.value='';selected=null;
  if(!file||!target||target.m!==current()||!guard()||!allowed()||edit)return;
  discard();reading=true;
  try{
   const {img,type,p,pic,original}=target;
   ensure(file.size&&file.size<=20*1024*1024,'请选择不超过 20 MiB 的 JPG 或 PNG 图片。');
   const old=await wordLetter.image(target.m,pic);
   const bytes=new Uint8Array(await file.arrayBuffer()),info=wordLetter.pictureInfo(bytes);
   ensure(info&&'image/'+info.type===type&&old?.blob.type===type,'图片内容或格式不匹配，请使用与原图相同的 '+type.slice(6).toUpperCase()+' 格式。');
   ensure(old.w*info.h===info.w*old.h,'新图与原图宽高比不同。请按 '+old.w+' × '+old.h+' 的比例裁好后再选择。');
   const url=URL.createObjectURL(new Blob([bytes],{type}));
   pending={...target,url,bytes};
   const next=$('photoAfter');
   $('photoBefore').src=original;next.src=url;
   try{await Promise.all([next.decode(),$('photoBefore').decode()])}
   catch(_){throw Error('图片无法完整显示，已保留原图。请选择有效的 JPEG 或 PNG。')}
   ensure(img.naturalWidth===old.w&&img.naturalHeight===old.h&&next.naturalWidth===info.w&&next.naturalHeight===info.h,
    '图片方向或尺寸无法确认，请导出为正向的静态图片再试。');
   $('photoInfo').textContent='第 '+(p.index+1)+' 段 · '+old.w+' × '+old.h+' → '+info.w+' × '+info.h+' 像素。原位置和显示尺寸保留。';
   formatUI.forget();box.showModal();
  }catch(e){discard();fail(e)}finally{reading=false}
 };
 check.onchange=()=>{apply.disabled=!check.checked};
 box.onclose=()=>{if(!box.open&&!reading)discard()};
 box.onkeydown=e=>e.stopPropagation();
 $('photoCancel').onclick=()=>box.close();
 apply.onclick=()=>{
  if(!pending||!check.checked||!box.open)return;
  const {img,m,original,url}=pending;
  if(m!==current()||!img.isConnected||img.src!==original||!allowed()){
   box.close();return notify('原稿已变化，请重新选择附图。');
  }
  edit=pending;pending=null;
  img.src=url;img.classList.add('swappedPhoto');box.close();
  status();changed();notify('已替换选定附图。请点“另存 Word”保存修订稿。');
 };
 $('restorePhoto').onclick=()=>{if(guard()&&edit){restore();changed()}};
 return {start,clear,restore,get edit(){return edit},get busy(){return reading||box.open}};
}

// Render a bounded page on demand. Rows refer to the open original only and
// are discarded on close, including the before/after image elements.
function makeWordChanges({guard,current,photo,locate,revert}){
 const {make}=wordView,box=$('changeReview'),list=$('changeRows'),limit=10;
 prepareTemplateDialog(box);
 let rows=[],start=0;
 function collect(){
  const image=photo(),changes=[];
  for(const p of current().paras){
   if(p.override)changes.push({p,kind:'段落样式',style:p.override});
   for(const t of p.parts){
    if(image&&image.pic===t)changes.push({p,kind:'附图',image});
    if(t.index==null||t.base===t.value&&!t.marks?.length)continue;
    const common={p,t,value:t.value,allocation:t.allocation,marks:t.marks};
    const items=wordSelections.entries(t);
    if(!items){
     const kind=t.base===t.value?'文字格式':t.marks?.length?'文字及格式':'文字块';
     changes.push({...common,kind});continue;
    }
    let delta=0;
    for(const item of items){
     const a=item.start+delta,b=a+item.added.length;
     changes.push({...common,kind:item.added?'选区替换':'选区删除',item,a,b});
     delta+=item.added.length-(item.end-item.start);
    }
   }
  }
  return changes;
 }
 function valid(row){
  const {p,t,image,style,item}=row;
  if(current()?.paras[p.index]!==p)return false;
  if(image)return photo()===image;
  if(style)return p.override===style;
  return t.value===row.value&&t.marks===row.marks&&t.allocation===row.allocation&&(!item||wordSelections.entries(t)?.includes(item));
 }
 function side(row,before){
  const {t,p,item,image}=row,el=make('div','changeValue');
  if(image){
   const preview=make('img');preview.alt=before?'原图':'替换后的附图';
   preview.src=before?image.original:image.url;el.append(preview);
  }else if(row.style){
   el.textContent=wordStyle.description(before?p.style:row.style);
  }else if(item){
   const s=before?t.base:t.value,a=before?item.start:row.a,b=before?item.end:row.b;
   // Slice on code point boundaries even next to emoji.
   let left=Math.max(0,a-18),right=Math.min(s.length,b+18);
   if(/[\udc00-\udfff]/.test(s.charAt(left)))left--;
   if(/[\udc00-\udfff]/.test(s.charAt(right)))right++;
   el.append((left?'…':'')+s.slice(left,a),make('mark','',s.slice(a,b)||'〔已删除〕'),s.slice(b,right)+(right<s.length?'…':''));
  }else{
   const value=before?t.base:t.value;
   if(!value)el.textContent=before?'〔原为空白〕':'〔已清空〕';
   else if(t.marks?.length)wordView.drawText({...t,p:before?{}:p,value,marks:before?null:t.marks,el});
   else el.textContent=value;
  }
  return el;
 }
 function render(){
  rows=collect();
  if(!rows.length){close();notify('本次修改已全部还原。已另存的副本不受影响。');return}
  if(start>=rows.length)start=Math.floor((rows.length-1)/limit)*limit;
  list.replaceChildren();
  const stop=Math.min(start+limit,rows.length);
  $('changeRange').textContent='第 '+(start+1)+'–'+stop+' 项，共 '+rows.length+' 项';
  $('changePrev').disabled=start===0;$('changeNext').disabled=stop===rows.length;
  for(const row of rows.slice(start,stop)){
   const {p,t,item,kind}=row,card=make('li');
   const bar=make('div','changeBar'),pair=make('div','changePair');
   const label=t?.label||p.label||'正文';
   const where=item?' · 原文第 '+(Array.from(t.base.slice(0,item.start)).length+1)+' 字起':'';
   const jump=make('button','link','定位'),undo=make('button','link',item?'还原此处':t?'还原此块':row.image?'还原附图':'还原段落样式');
   jump.type=undo.type='button';
   bar.append(make('strong','',kind+' · 第 '+(p.index+1)+' 段 · '+label+where),jump,undo);
   for(const before of [true,false]){
    const col=make('div');
    col.append(make('small','',before?'导入时':'当前'),side(row,before));pair.append(col);
   }
   function ready(){
    if(!box.open||!card.isConnected)return false;
    if(valid(row))return true;
    render();notify('原稿已变化，请重新核对修改。');return false;
   }
   jump.onclick=()=>{if(ready()){close();locate(row)}};
   undo.onclick=()=>{
    if(!ready())return;
    const text=item?'只还原这一处选区修改':t?'还原这个文字块内的全部文字和字符格式':row.image?'恢复这幅原图':'恢复这段的原有段落样式';
    if(!confirm(text+'？已另存的副本不受影响。')||!ready())return;
    if(revert(row)){
     const top=list.scrollTop;
     render();list.scrollTop=top;
     if(box.open)list.focus({preventScroll:true});
    }
   };
   card.append(bar,pair);list.append(card);
  }
  list.scrollTop=0;
 }
 function forget(){rows=[];start=0;list.replaceChildren();$('changeRange').textContent=''}
 function close(){if(box.open)box.close();forget()}
 $('wordCompare').onclick=()=>{
  if(!guard()||box.open)return;
  formatUI.forget();start=0;render();
  if(rows.length)box.showModal();
 };
 $('changePrev').onclick=()=>{start=Math.max(0,start-limit);render()};
 $('changeNext').onclick=()=>{start+=limit;render()};
 $('changeClose').onclick=close;
 box.onkeydown=e=>e.stopPropagation();
 box.onclose=()=>{if(!box.open)forget()};
 return {close,get open(){return box.open}};
}
