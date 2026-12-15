// Mac only. The existing field remains mounted, with its input method,
// form listeners, keyboard undo and textMarks. No extra copy of the body.
(() => {
 const port=window.webkit?.messageHandlers?.documentSession;
 if(!port||!window.letterDocumentID)return;
 const root=document.documentElement,editor=document.querySelector('.editor');
 const el=()=>projectUI.active?$('docBody'):$('body');
 const attachment=()=>projectUI.active?document.querySelector('textarea[data-doc="attachments"]'):$('attachment');
 const supported=field=>!!field&&!field.disabled&&!field.readOnly&&!field.closest('[hidden]');
 const canAttach=()=>supported(attachment())&&(!projectUI.active||!!$('attachmentOptions')&&!$('attachmentOptions').hidden);
 const isWord=()=>document.body.classList.contains('reading');
 let current=null,ticket=null,camera=null,serial=0,switching=false,marked=null;
 let lastStyle='',scheduled=0,composition=null,resizeFrame=0;
 const markedHere=()=>!!current&&current.area===marked;
 function reflect(area,state){
  if(current?.area!==area||switching||markedHere())return;
  const value=JSON.stringify(state);
  if(lastStyle===value)return;
  lastStyle=value;
  // Share properties only, never document text. Repeated key presses in
  // the same style do not send repeated messages to the native toolbar.
  void port.postMessage({op:'bodyStyle',...state,font:officeFaces.get(state.face)?.cn||''}).catch(()=>{lastStyle=''});
 }
 function refreshStyle(){
  if(!current||scheduled||markedHere())return;
  scheduled=requestAnimationFrame(()=>{
   scheduled=0;
   if(current&&!markedHere())formatUI.selectionStyle(current.area);
  });
 }
 function focus(area){
  if(area!==document.activeElement&&marked!==area)area.focus({preventScroll:true});
 }
 function selection(area){
  return {a:area.selectionStart,b:area.selectionEnd,direction:area.selectionDirection,
   left:area.scrollLeft,top:area.scrollTop};
 }
 function restoreSelection(area,s){
  if(marked===area)return;
  focus(area);
  if(area.selectionStart!==s.a||area.selectionEnd!==s.b||area.selectionDirection!==s.direction)
   area.setSelectionRange(s.a,s.b,s.direction);
  area.scrollTop=s.top;area.scrollLeft=s.left;
 }
 // The same pixel offset points at a different paragraph after rewrapping.
 // Move only the viewport. Refocusing or rewriting the selection can accept
 // marked text, reset backward selections or disturb the browser undo stack.
 function revealCaret(area){
  if(!area.clientHeight)return;
  // After shrinking the window the field itself can now sit beneath the
  // footer. Scroll just its form, independently of the paper and selection.
  if(!current){
   const panel=editor.getBoundingClientRect(),box=area.getBoundingClientRect();
   const bar=$('formatBar')?.getBoundingClientRect();
   const top=bar&&bar.top<=panel.top+1?Math.max(panel.top,bar.bottom):panel.top;
   if(box.height<=panel.bottom-top){
    if(box.bottom>panel.bottom)editor.scrollTop+=Math.ceil(box.bottom-panel.bottom);
    else if(box.top<top)editor.scrollTop-=Math.ceil(top-box.top);
   }
  }
  if(area.scrollHeight<=area.clientHeight)return;
  const at=area.selectionDirection==='backward'?area.selectionStart:area.selectionEnd;
  if(!at){area.scrollTop=0;return}
  if(at===area.textLength){area.scrollTop=area.scrollHeight;return}
  // No second input. A short-lived typesetting ruler measures just the
  // nearer end through the current paragraph, only on a change of view.
  const css=getComputedStyle(area),text=area.value,tail=at>text.length/2;
  const start=tail?text.lastIndexOf('\n',at-1)+1:0,end=tail?-1:text.indexOf('\n',at);
  const ruler=document.createElement('div');
  ruler.setAttribute('aria-hidden','true');
  ruler.style.cssText='position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;contain:layout style;box-sizing:content-box;padding:0;border:0;margin:0';
  for(const key of ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing','wordSpacing','tabSize','whiteSpace',
   'lineBreak','wordBreak','overflowWrap','textIndent','direction'])ruler.style[key]=css[key];
  ruler.style.width=(area.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight))+'px';
  ruler.textContent=text.slice(start,end<0?undefined:end)+'\u200b';
  document.body.append(ruler);
  try{
   const range=document.createRange();
   range.setStart(ruler.firstChild,at-start);range.collapse(true);
   const row=range.getBoundingClientRect(),box=ruler.getBoundingClientRect();
   if(!row.height)return;
   const origin=tail?area.scrollHeight-parseFloat(css.paddingBottom)-box.height:parseFloat(css.paddingTop);
   const top=origin+row.top-box.top;
   if(top<area.scrollTop||top+row.height>area.scrollTop+area.clientHeight)
    area.scrollTop=top-(area.clientHeight-row.height)/2;
  }finally{ruler.remove()}
 }
 function unmask(state){
  root.classList.remove('la-writing');state.area.classList.remove('la-current');
  for(const node of state.muted){node.classList.remove('la-muted');node.removeAttribute('inert')}
  editor.scrollLeft=state.x;editor.scrollTop=state.y;
 }
 function mask(area){
  const state={area,muted:[],x:editor.scrollLeft,y:editor.scrollTop,
   width:area.clientWidth,height:area.clientHeight,panelHeight:editor.clientHeight,
   origin:selection(area),generation:letterDoc.generation};
  // Do not blur/reparent the input or disable any ancestor in its path.
  // Preserve inert regions owned by other dialogs.
  for(let node=area;node!==document.body;node=node.parentElement){
   for(const sibling of node.parentElement.children){
    if(sibling===node||sibling.hasAttribute('inert')||sibling.id==='flash'||
       sibling.matches('style,script,dialog,[role=dialog],svg'))continue;
    sibling.setAttribute('inert','');sibling.classList.add('la-muted');state.muted.push(sibling);
   }
  }
  area.classList.add('la-current');root.classList.add('la-writing');
  return state;
 }
 function available(){
  const area=el();
  return !document.body.inert&&!isWord()&&!document.body.classList.contains('pdfCapture')&&
   !document.querySelector('dialog[open]')&&supported(area)&&area.getClientRects().length>0;
 }
 async function toggle(){
  if(switching||ticket?.batch)return false;
  const enter=!current;
  if(enter&&!available()){notify('请在带正文输入框的文稿中展开编辑。');return false}
  const area=current?.area||el();
  if(enter&&marked&&marked!==area)return false;
  const prior=current;
  switching=true;ticket=camera=null;lastStyle='';
  try{
   if(enter){focus(area);current=mask(area)}
   const ok=await port.postMessage({op:'focusBody',active:enter,photos:!projectUI.active,names:canAttach()});
   if(!ok)throw Error();
   if(!enter){unmask(prior);current=null}
   // While the IME owns the caret, even setting its old range could accept
   // a candidate. Only scroll the original control as its lines rewrap.
   if(marked===area){
    if(composition)composition.rewrapped=true;
    revealCaret(area);
   }else{
    focus(area);
    if(!enter&&prior.width===area.clientWidth&&prior.height===area.clientHeight&&
       prior.panelHeight===editor.clientHeight&&prior.generation===letterDoc.generation&&prior.origin.a===area.selectionStart&&
       prior.origin.b===area.selectionEnd&&prior.origin.direction===area.selectionDirection){
     area.scrollLeft=prior.origin.left;area.scrollTop=prior.origin.top;
    }else revealCaret(area);
   }
   return true;
  }catch{
   if(enter&&current){
    const saved=current;unmask(saved);current=null;
    if(marked!==area&&saved.generation===letterDoc.generation){
     area.scrollLeft=saved.origin.left;area.scrollTop=saved.origin.top;
    }
   }
   notify('未能切换编辑视图，文稿已保留。');return false;
  }finally{switching=false;refreshStyle()}
 }
 const editable=()=>!!current&&!switching&&!isWord()&&current.area===el()&&supported(current.area);
 function snapshot(){
  if(!editable()||markedHere()||ticket?.batch)return null;
  const area=current.area;
  focus(area);
  const style=formatUI.selectionStyle(area);
  if(!style)return null;
  camera=null;
  ticket={id:++serial,area,generation:letterDoc.generation,...selection(area)};
  return {id:ticket.id,...style,project:!!projectUI.active,selected:ticket.a!==ticket.b,
   newGroup:!projectUI.active&&blocks.length<80,
   fonts:officeFaces.list.map((f,i)=>[f.id,$('fontRange')?.options?.[i+1]?.textContent||officeFaces.label(f.id)]),
   captions:projectUI.active?[]:blocks.map((b,i)=>b.kind==='photo'?[i,b.caption]:null).filter(Boolean),
   names:canAttach(),photos:!projectUI.active,groups:projectUI.active?[]:
    blocks.map((group,i)=>group.pics.length<2?[i,String(group.caption||group.place||group.problem||
     (group.kind==='photo'?'现场图片':'问题建议表')).slice(0,32)]:null).filter(Boolean)};
 }
 function valid(id){
  return editable()&&!markedHere()&&ticket?.id===id&&ticket.area===current.area&&
   ticket.generation===letterDoc.generation&&ticket.a===ticket.area.selectionStart&&
   ticket.b===ticket.area.selectionEnd;
 }
 function release(id,hold=false){
  if(ticket?.id!==id)return false;
  const t=ticket,canRestore=valid(id);
  if(hold&&canRestore&&!ticket.batch)camera=t;
  ticket=null;
  if(canRestore)restoreSelection(t.area,t);
  return canRestore;
 }
 function resumeCapture(id){
  if(!ticket&&camera?.id===id){ticket=camera;camera=null}
  return valid(id)&&!projectUI.active;
 }
 function attachNames(id,names){
  if(!valid(id)||!canAttach()||!Array.isArray(names)||!names.length||names.length>80||
     names.some(name=>typeof name!=='string'||!name.trim()||/[/\\\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(name)))return false;
  const field=attachment(),prefix=field.value&&!field.value.endsWith('\n')?'\n':'';
  const value=prefix+names.join('\n');
  const limit=projectUI.active?3000:50000;
  if(field.value.length+value.length>Math.min(limit,field.maxLength>0?field.maxLength:limit))return false;
  release(id);
  field.setRangeText(value,field.value.length,field.value.length,'end');
  field.dispatchEvent(new Event('input',{bubbles:true}));
  notify('已列出 '+names.length+' 个附件名称。请随文另附原文件。');
  return true;
 }
 function caption(id,index,text){
  if(!valid(id)||projectUI.active||blocks[index]?.kind!=='photo'||typeof text!=='string'||
     text.length>150||/[\r\n]/.test(text))return false;
  const input=$('materials').children[index]?.querySelector('[data-k="caption"]');
  if(!input)return false;
  release(id);
  if(input.value!==text){
   input.value=text;input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  return true;
 }
 // Pictures stay on their original attachment point. All members of a
 // selection are decoded before the form receives one change notification.
 function beginImages(id,group,count){
  if(!valid(id)||projectUI.active||ticket.batch||pending||!Number.isInteger(group)||group< -1||
     !Number.isInteger(count)||count<1||count>80||window.letterPeers?.guard())return false;
  const target=group<0?null:blocks[group];
  if(group<0?blocks.length+count>80:!target||target.pics.length+count>2)return false;
  const size=blocks.reduce((n,b)=>n+b.pics.reduce((s,p)=>s+
   (p.url.length-p.url.indexOf(',')-1)*.75-(p.url.endsWith('==')?2:p.url.endsWith('=')?1:0),0),0);
  ticket.batch={target,group,count,bytes:size,parts:[],length:0,pics:[]};
  return true;
 }
 function pushImage(id,part){
  const batch=ticket?.batch;
  if(!batch||!valid(id)||typeof part!=='string'||!part.length||part.length>196608||
     batch.length+part.length>27962028||batch.pics.length>=batch.count)return false;
  batch.length+=part.length;
  batch.parts.push(part);
  return true;
 }
 async function decodeImage(id,mime){
  const batch=ticket?.batch;
  if(!batch||!valid(id)||!batch.parts.length||!['jpeg','png'].includes(mime))return false;
  const encoded=batch.parts.join('');
  batch.parts=[];batch.length=0;
  const size=encoded.length*.75-(encoded.endsWith('==')?2:encoded.endsWith('=')?1:0);
  if(size>20*1024*1024||size+batch.bytes>75*1024*1024||encoded.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||
     !encoded.startsWith(mime==='png'?'iVBORw0KGgo':'/9j/'))return false;
  const url='data:image/'+mime+';base64,'+encoded;
  const image=new Image();image.src=url;
  try{await image.decode()}catch{return false}
  if(!valid(id)||ticket.batch!==batch||!image.naturalWidth||!image.naturalHeight||
     image.naturalWidth>60000||image.naturalHeight>60000)return false;
  batch.pics.push({url,w:image.naturalWidth,h:image.naturalHeight});batch.bytes+=size;
  return true;
 }
 function commitImages(id){
  const batch=ticket?.batch;
  if(!batch||!valid(id)||batch.pics.length!==batch.count||batch.parts.length||
     pending||projectUI.active||window.letterPeers?.guard())return false;
  const {target,group,pics}=batch;
  if(target?blocks[group]!==target||target.pics.length+pics.length>2:blocks.length+pics.length>80)return false;
  release(id);
  if(target)target.pics.push(...pics);
  else for(const pic of pics)blocks.push({kind:'photo',caption:'',trade:'',drawing:'',place:'',problem:'',advice:'',pics:[pic]});
  $('attachdetails').open=true;
  showBlocks();changed(target?'block:'+group:'');
  notify('已在正文后添加 '+pics.length+' 张图片。可在回形针菜单编辑图注。');
  return true;
 }
 function list(area,style){
  const at=area.selectionStart,head=area.value.slice(0,at),newLine=head&&!head.endsWith('\n')?'\n':'';
  const prefix=style==='bullet'?newLine+'• ':!projectUI.active?headingPrefix(style==='number'):
   newLine+(style==='heading'?'## ':String(head.split('\n').filter(s=>/^\d+[、.]/.test(s)).length+1)+'、');
  if(area.value.length+prefix.length>(area.maxLength>0?area.maxLength:50000)){
   notify('正文已达长度上限，请删减后再添加。');return false;
  }
  // Insert at the caret, never erase text that was selected. WK keeps
  // the insertion in the same native undo group as ordinary typing.
  area.setSelectionRange(at,at);
  if(!document.execCommand('insertText',false,prefix)){
   area.setRangeText(prefix,at,at,'end');
   area.dispatchEvent(new Event('input',{bubbles:true}));
  }
  return true;
 }
 function apply(id,action,value=''){
  if(!valid(id)){release(id);return false}
  const area=ticket.area;
  release(id);
  if(['heading','number','bullet'].includes(action))return list(area,action);
  if(['bold','underline','clear'].includes(action)||action==='font'&&(value===''||officeFaces.valid(value))||
     action==='color'&&/^[0-9A-F]{6}$/.test(value)){
   const direction=area.selectionDirection;
   formatUI.command(action,value);
   if(direction!==area.selectionDirection)area.setSelectionRange(area.selectionStart,area.selectionEnd,direction);
   return true;
  }
  return false;
 }
 for(const area of [$('body'),$('docBody')]){
  const row=area?.parentElement?.querySelector('.labelrow .actions2');
  if(!row)continue;
  const button=document.createElement('button');
  button.type='button';button.className='link la-expand';button.title='展开编辑（⌃⌘E）';
  button.setAttribute('aria-controls',area.id);button.setAttribute('aria-keyshortcuts','Control+Meta+E');
  button.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2h4.5v4.5M6.5 14H2V9.5M14 2L9 7M2 14l5-5"/></svg>展开编辑';
  button.addEventListener('mousedown',e=>e.preventDefault());
  button.addEventListener('click',()=>{if(area===el())void toggle()});
  row.prepend(button);
 }
 // WebKit and Chromium can send several input events for one candidate.
 // Let the control and format map see them. Publish a revision to the
 // document and the recovery cache only once the user commits the text.
 function deferBody(area,resume){
  if(!composition||area!==composition.area)return false;
  if(resume)composition.resume=resume;
  else composition.edited=true;
  return true;
 }
 function confirmed(){
  if(!marked)return true;
  notify('请先确认或取消输入法候选，再继续。');
  return false;
 }
 // An earlier edit can still have a preview frame queued when a new
 // composition starts. That reader must see text and styles from the
 // same committed revision, even if the candidate is later cancelled.
 function compositionBase(project){
  if(composition&&composition.project===!!project)return composition.base;
 }
 document.addEventListener('compositionstart',e=>{
  marked=e.target;
  if(marked===el()){
   const project=!!projectUI.active;
   composition={area:marked,project,edited:false,base:{text:marked.value,
    selection:[marked.selectionStart,marked.selectionEnd]}};
  }
 },true);
 document.addEventListener('compositionend',e=>{
  if(marked!==e.target)return;
  const commit=composition;
  marked=composition=null;
  if(commit?.area===e.target){
   if(commit.edited&&commit.base.text!==e.target.value){
    // Apply the edit once at the original selection. Transient candidates
    // must never consume a formatting undo step or split a styled range.
    formatUI.commitInput(e.target,{old:commit.base.text,selection:commit.base.selection});
    if(e.target===$('body'))changed('body');else projectUI.changeStyle('docBody');
   }else commit.resume?.(); // A preceding committed edit may still be waiting.
   if(commit.rewrapped)revealCaret(e.target);
  }
  refreshStyle();
 },true);
 document.addEventListener('selectionchange',refreshStyle);
 // AppKit can finish collapsing the sidebars after the JavaScript reply.
 // Coalesce resize notifications and never move an inactive form.
 window.addEventListener('resize',()=>{
  const area=el();
  if(resizeFrame||switching||!area||area!==document.activeElement)return;
  resizeFrame=requestAnimationFrame(()=>{
   resizeFrame=0;
   if(!switching&&area===document.activeElement&&area===el()&&supported(area))revealCaret(area);
  });
 });
 document.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229||marked||e.defaultPrevented||e.repeat)return;
  if((current&&e.key==='Escape'&&!e.altKey&&!e.metaKey&&!e.ctrlKey&&!document.querySelector('dialog[open]'))||
     (e.metaKey&&e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='e')){
   e.preventDefault();e.stopImmediatePropagation();void toggle();
  }
 },true);
 window.letterFocus={toggle,snapshot,release,apply,resumeCapture,attachNames,caption,reflect,deferBody,confirmed,
  beginImages,pushImage,decodeImage,commitImages,compositionBase,
  get composing(){return !!marked},get expanded(){return !!current}};
})();
