// Lightweight inline-style phrase candidates for committed text in the
// existing textarea editor. No input-method replacement, model, network,
// clipboard, history or document mutation until an explicit acceptance.
;(()=>{
 const {hasKind,eligible,resolve:resolveCandidate,validSuffix}=letterCompletionPolicy;
 let provider=null;
 function registerProvider(p){
  if(provider||!p||typeof p.enabled!=='function'||typeof p.suggest!=='function')return false;
  provider=Object.freeze({enabled:p.enabled,suggest:p.suggest});
  return true;
 }
 const attached=new Map();
 let overlay=null,mirror=null,mirrorPrefix=null,mirrorSuffix=null,ghostFrame=null;
 const composing=new WeakSet();
 let generation=0,timer=null,watch=null,controller=null,state=null,accepting=false,commitWait=null,commitTimer=null;
 const beforeIME=new WeakMap();
 function panel(field){
  if(attached.has(field))return attached.get(field);
  const el=document.createElement('div');el.className='letterCompletion';el.hidden=true;
  el.setAttribute('role','status');el.setAttribute('aria-live','polite');
  const text=document.createElement('span');text.className='letterCompletionText';
  const alternatives=document.createElement('span');alternatives.className='letterCompletionAlternatives';alternatives.hidden=true;alternatives.setAttribute('aria-label','可选词语');
  const button=document.createElement('button');button.type='button';button.textContent='采纳 Tab';button.tabIndex=-1;
  button.setAttribute('aria-label','采纳当前文字候选');
  // Keep the native textarea focus and native undo history intact.
  button.addEventListener('pointerdown',e=>e.preventDefault());
  button.addEventListener('click',()=>accept(field));
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent='关闭 Esc';cancel.tabIndex=-1;
  cancel.setAttribute('aria-label','关闭当前文字候选');
  cancel.addEventListener('pointerdown',e=>e.preventDefault());
  cancel.addEventListener('click',()=>clear());
  el.append(text,button,alternatives,cancel);field.insertAdjacentElement('afterend',el);
  const result={el,text,button,alternatives};attached.set(field,result);return result;
 }
 function activeKind(field){return typeof projectUI==='undefined'?null:field.id==='body'&&!projectUI.active?'工作联系函':field.id==='docBody'&&projectUI.active?projectUI.kind:null}
 // A candidate remains outside the textarea value. For the reliably
 // measurable single-line Chinese case, show muted fixed-position ghost text
 // at the actual caret's visual end. General technique also documented by
 // component/textarea-caret-position (MIT); this narrow implementation is
 // independently written, deliberately not importing its full-text mirror.
 // All uncertain geometry falls back to
 // the accessible below-field candidate. No mirrored document is retained.
 function ensureGhost(){
  if(overlay)return;
  overlay=document.createElement('span');overlay.className='letterCompletionGhost';overlay.hidden=true;
  overlay.setAttribute('aria-hidden','true');
  mirror=document.createElement('div');mirror.className='letterCompletionMirror';mirror.setAttribute('aria-hidden','true');
  mirrorPrefix=document.createElement('span');mirrorSuffix=document.createElement('span');
  mirror.append(mirrorPrefix,mirrorSuffix);document.body.append(overlay,mirror);
 }
 function hideGhost(){
  if(ghostFrame!=null){cancelAnimationFrame(ghostFrame);ghostFrame=null}
  if(overlay){overlay.hidden=true;overlay.textContent=''}
  if(mirrorPrefix){mirrorPrefix.textContent='';mirrorSuffix.textContent=''}
 }
 function reliableRect(field,rect){
  if(rect.left<0||rect.top<0||rect.right>window.innerWidth||rect.bottom>window.innerHeight||rect.width<20)return false;
  for(let node=field.parentElement;node&&node!==document.body;node=node.parentElement){
   const cs=getComputedStyle(node),box=node.getBoundingClientRect();
   if(/auto|scroll|hidden|clip/.test(cs.overflowX)&&(rect.left<box.left||rect.right>box.right))return false;
   if(/auto|scroll|hidden|clip/.test(cs.overflowY)&&(rect.top<box.top||rect.bottom>box.bottom))return false;
  }
  return true;
 }
 function paintGhost(s){
  const p=attached.get(s.field);
  if(!p||!s.suffix)return;
  hideGhost();p.text.classList.remove('letterCompletionTextHidden');p.el.dataset.presentation='strip';
  // Only claim reliable inline placement if the actual textarea contains
  // one entirely visible Chinese line, has no horizontal/vertical scroll,
  // and both the existing prefix and candidate fit without wrapping.
  const field=s.field;
  if(!same(s)||s.pos!==s.value.length||s.value.length>120||!validSuffix(s.value)||
     field.scrollTop!==0||field.scrollLeft!==0)return;
  const cs=getComputedStyle(field),rect=field.getBoundingClientRect();
  if(cs.direction!=='ltr'||cs.writingMode!=='horizontal-tb'||!reliableRect(field,rect)||
     cs.transform!=='none'||cs.textAlign!=='start'&&cs.textAlign!=='left')return;
  const px=k=>Number.parseFloat(cs[k]),line=px('lineHeight'),leftPad=px('paddingLeft'),rightPad=px('paddingRight'),
    topPad=px('paddingTop'),bottomPad=px('paddingBottom'),indent=px('textIndent');
  if(![line,leftPad,rightPad,topPad,bottomPad,indent].every(Number.isFinite)||line<=0||indent<0||
     field.clientHeight-topPad-bottomPad<line)return;
  const width=field.clientWidth-leftPad-rightPad;
  if(width<=0)return;
  ensureGhost();
  const properties=['fontFamily','fontSize','fontStyle','fontWeight','fontStretch','fontVariant','fontKerning',
   'fontFeatureSettings','fontVariationSettings','letterSpacing','wordSpacing','lineHeight','textRendering'];
  for(const key of properties){mirror.style[key]=cs[key];overlay.style[key]=cs[key]}
  mirror.style.textIndent=cs.textIndent;mirror.style.width=width+'px';mirror.style.direction='ltr';
  mirrorPrefix.textContent=s.value;mirrorSuffix.textContent=s.suffix;
  const a=mirror.getBoundingClientRect(),marker=mirrorSuffix.getBoundingClientRect();
  const x=marker.left-a.left,w=marker.width;
  mirrorPrefix.textContent='';mirrorSuffix.textContent='';
  // Margin for platform textarea clipping and fractional glyph metrics.
  if(!Number.isFinite(x)||!Number.isFinite(w)||x<0||w<=0||x+w+4>width)return;
  overlay.style.left=(rect.left+field.clientLeft+leftPad+x)+'px';
  overlay.style.top=(rect.top+field.clientTop+topPad)+'px';
  overlay.style.maxWidth=(width-x)+'px';overlay.style.height=line+'px';
  overlay.textContent=s.suffix;overlay.hidden=false;
  p.text.classList.add('letterCompletionTextHidden');p.el.dataset.presentation='ghost';
 }
 function refreshGhost(){
  if(!state?.suffix||ghostFrame!=null)return;
  ghostFrame=requestAnimationFrame(()=>{ghostFrame=null;if(state?.suffix)paintGhost(state)});
 }
 function current(field){
  if(!(field instanceof HTMLTextAreaElement)||!['body','docBody'].includes(field.id)||
     document.activeElement!==field||composing.has(field)||document.hidden||field.disabled||field.readOnly||
     !field.isConnected||field.closest('[hidden],[inert]')||!field.getClientRects().length||
     document.body.classList.contains('reading')||typeof projectUI==='undefined')return null;
  const kind=activeKind(field);
  if(!hasKind(kind))return null;
  const pos=field.selectionStart,value=field.value;
  if(pos!==field.selectionEnd||pos<1||(pos!==value.length&&value[pos]!=='\n'))return null;
  const stamp=field.id==='body'?revision:projectUI.stamp;
  let prefix=value.slice(Math.max(0,pos-120),pos).split('\n').pop();
  if(prefix.charCodeAt(0)>=0xdc00&&prefix.charCodeAt(0)<=0xdfff)prefix=prefix.slice(1);
  if(!eligible(kind,prefix))return null;
  return {field,kind,pos,value,stamp,prefix};
 }
 function same(s){
  const now=current(s.field);
  return !!now&&now.kind===s.kind&&now.pos===s.pos&&now.value===s.value&&now.stamp===s.stamp;
 }
 function clear(){
  generation++;
  clearTimeout(timer);timer=null;clearInterval(watch);watch=null;clearTimeout(commitTimer);commitTimer=null;commitWait=null;
  controller?.abort();controller=null;
  hideGhost();
  if(state){const p=attached.get(state.field);if(p){p.el.hidden=true;p.text.textContent='';p.alternatives.replaceChildren();p.alternatives.hidden=true;p.text.classList.remove('letterCompletionTextHidden');delete p.el.dataset.presentation;delete p.el.dataset.candidateSource}}
  state=null;
 }
 function show(s,suffix,source,options=[]){
  if(!same(s)||!validSuffix(suffix)||s.field.maxLength>=0&&s.value.length+suffix.length>s.field.maxLength){clear();return;}
  s.suffix=suffix;s.source=source;s.options=Object.freeze([suffix,...options.filter(x=>x!==suffix&&validSuffix(x))].slice(0,5));
  const p=panel(s.field);p.text.textContent=(source==='semantic'?'本地 AI 建议：':source==='general'?'开放术语：':source==='word'?'专业联想：':'常用表达：')+suffix;p.el.dataset.candidateSource=source;
  p.button.hidden=false;p.button.textContent='采纳 Tab';p.button.setAttribute('aria-label','采纳当前文字候选');
  renderAlternatives(p,s,s.options.slice(1));
  p.el.hidden=false;paintGhost(s);
 }
 function renderAlternatives(p,s,options,total=null){
  p.alternatives.replaceChildren();
  p.alternatives.setAttribute('aria-label',total===null?'可选词语':'开放术语备选，共'+total+'项');
  if(total!==null){
   const count=document.createElement('span');count.textContent=total>5?'共'+total+'项 · 前5项':'共'+total+'项';p.alternatives.append(count);
  }
  for(const option of options){
   const choice=document.createElement('button');choice.type='button';choice.tabIndex=-1;
   choice.textContent=option;choice.setAttribute('aria-label','采纳备选文字 '+option);
   choice.addEventListener('pointerdown',e=>e.preventDefault());choice.addEventListener('click',()=>{if(state===s)accept(s.field,option)});
   p.alternatives.append(choice);
  }
  p.alternatives.hidden=!options.length&&total===null;
 }
 function showGeneral(s,decision){
  if(decision?.type==='unique'){show(s,decision.suffix,'general');return}
  if(!same(s)||!['shared','choices'].includes(decision?.type)||!Number.isSafeInteger(decision.count)||decision.count<2||
     !Array.isArray(decision.alternatives)||decision.alternatives.length<2||decision.alternatives.length>5||
     new Set(decision.alternatives).size!==decision.alternatives.length||!decision.alternatives.every(validSuffix)){clear();return}
  const shared=decision.type==='shared'?decision.suffix:null;
  const fits=suffix=>validSuffix(suffix)&&(s.field.maxLength<0||s.value.length+suffix.length<=s.field.maxLength);
  if((decision.type==='shared'&&(!fits(shared)||!decision.alternatives.every(x=>x.startsWith(shared))))||
     (decision.type==='choices'&&decision.suffix!==null)){clear();return}
  const choices=decision.alternatives.filter(fits);
  if(!choices.length&&!shared){clear();return}
  s.suffix=shared;s.source=shared?'general-shared':'general-choices';s.options=Object.freeze(choices);
  const p=panel(s.field);p.el.dataset.candidateSource=s.source;
  p.text.textContent=shared?'共同补全：'+shared:'开放术语备选（请选择）：';
  p.button.hidden=!shared;p.button.textContent='采纳共同字 Tab';p.button.setAttribute('aria-label','采纳共同文字');
  renderAlternatives(p,s,choices.filter(x=>x!==shared),decision.count);
  p.el.hidden=false;
  if(shared){paintGhost(s)}else{hideGhost();p.text.classList.remove('letterCompletionTextHidden');p.el.dataset.presentation='strip'}
 }
 function schedule(field){
  const s=current(field);
  if(!s)return;
  const token=generation;state=s;
  watch=setInterval(()=>{if(state===s&&!same(s))clear()},150);
  const decision=resolveCandidate(s.kind,s.prefix);
  if(decision){
   if(decision.source==='dictionary'||decision.source==='word')show(s,decision.suffix,decision.source,decision.alternatives);
   else showGeneral(s,decision);
   return;
  }
  // Never load a model for each key. The optional provider is separately
  // registered and only considered after a committed-text idle interval.
  // No semantic catalog activation for the newly admitted minutes kind.
  if(!provider||s.kind==='纪要'||s.prefix.trim().length<3){clear();return}
  try{if(!provider.enabled()){clear();return}}catch(_){clear();return}
  timer=setTimeout(async()=>{
   timer=null;
   if(token!==generation||!same(s))return clear();
   const c=new AbortController();controller=c;
   try{
    if(!provider.enabled())return clear();
    const context=Object.freeze({kind:s.kind,prefix:s.prefix});
    const suffix=await provider.suggest(context,c.signal);
    if(token!==generation||c.signal.aborted||state!==s)return;
    if(!provider.enabled()||!validSuffix(suffix)||!same(s))return clear();
    show(s,suffix,'semantic');
   }catch(_){if(token===generation)clear()}
   finally{if(controller===c)controller=null;}
  },480);
 }
 // Wait briefly after committed input rather than resolving WebKit's caret on
 // every key. A semantic provider waits another 480ms (600ms total idle).
 function queue(field){
  const token=generation;
  timer=setTimeout(()=>{timer=null;if(token===generation)schedule(field)},120);
 }
 function accept(field,selected=null){
  const s=state;
  if(!s||s.field!==field||!same(s))return false;
  if(s.source==='semantic'){try{if(!provider?.enabled()){clear();return false}}catch(_){clear();return false}}
  if(selected!==null&&!s.options?.includes(selected))return false;
  const suffix=selected??s.suffix;
  if(!validSuffix(suffix)||field.maxLength>=0&&s.value.length+suffix.length>field.maxLength)return false;
  const expected=s.value.slice(0,s.pos)+suffix+s.value.slice(s.pos);
  clear();accepting=true;
  try{
   // insertText is the browser's native editing transaction, so existing
   // document input handlers, preview, undo and autosave all see it. Do not
   // substitute a direct .value write when native editing is unavailable.
   if(typeof document.execCommand!=='function')return false;
   const ok=document.execCommand('insertText',false,suffix);
   return !!ok&&field.value===expected;
  }catch(_){return false}
  finally{accepting=false;}
 }
 const isBody=e=>['body','docBody'].includes(e?.id)&&e instanceof HTMLTextAreaElement;
 document.addEventListener('compositionstart',e=>{
  if(isBody(e.target)){composing.add(e.target);beforeIME.set(e.target,{value:e.target.value,kind:activeKind(e.target)});clear();}
 },true);
 document.addEventListener('compositionend',e=>{
  const field=e.target;
  if(!isBody(field))return;
  const before=beforeIME.get(field);beforeIME.delete(field);composing.delete(field);clear();
  if(!before||!e.data)return;
  // The existing preview bind's capture listener queues its recovery
  // input/commit at 0ms. As a document bubble listener, enqueue AFTER it;
  // never predict from marked pinyin, and never synthesize another input.
  const token=generation;commitWait={field};
  commitTimer=setTimeout(()=>{
   commitWait=null;commitTimer=null;
   if(token!==generation||document.activeElement!==field||composing.has(field)||
      before.kind!==activeKind(field)||before.value===field.value)return;
   queue(field);
  },0);
 });
 document.addEventListener('input',e=>{
  if(!isBody(e.target)){if(state||timer||commitWait)clear();return}
  // WebKit's missing final input recovery is an ordinary Event; allow the
  // composition-end callback to observe that committed value afterward.
  if(commitWait?.field===e.target&&!e.isComposing&&
     (!e.inputType||e.inputType==='insertCompositionText'))return;
  clear();
  if(accepting||e.isComposing||composing.has(e.target)||!['insertText','insertFromComposition'].includes(e.inputType))return;
  queue(e.target);
 });
 document.addEventListener('keydown',e=>{
  if(!isBody(e.target)||e.isComposing||composing.has(e.target)||e.keyCode===229)return;
  if(e.key==='Tab'&&!e.shiftKey&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&state?.suffix&&same(state)){
   if(accept(e.target)){e.preventDefault();e.stopPropagation();}return;
  }
  if(e.key==='Escape'&&(state?.suffix||state?.options?.length)&&same(state)){
   clear();e.preventDefault();e.stopPropagation();return;
  }
  if(state||timer||commitWait)clear();
 },true);
 document.addEventListener('selectionchange',()=>{if(state&&!same(state))clear()});
 document.addEventListener('pointerdown',e=>{if((state||timer||commitWait)&&!e.target.closest('.letterCompletion'))clear()},true);
 document.addEventListener('focusout',e=>{if(isBody(e.target)){composing.delete(e.target);beforeIME.delete(e.target);clear()}},true);
 window.addEventListener('scroll',refreshGhost,true);window.addEventListener('resize',refreshGhost);
 window.addEventListener('blur',clear);window.addEventListener('pagehide',clear);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()});
 function providerChanged(){if(!['dictionary','general','general-shared','general-choices','word'].includes(state?.source))clear()}
 globalThis.letterCompletion=Object.freeze({registerProvider,providerChanged,clear});
})();
