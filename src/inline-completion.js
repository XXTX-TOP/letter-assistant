// Lightweight inline-style phrase candidates for committed text in the
// existing textarea editor. No input-method replacement, model, network,
// clipboard, history or document mutation until an explicit acceptance.
;(()=>{
 if(globalThis.letterCompletion)return;
 const {hasKind,eligible,shortWord,resolveInline:resolveCandidate,validSuffix}=letterCompletionPolicy;
 let provider=null,nativeAdapter=null,nativeReady=false,cancelNative=null;
 function registerProvider(p){
  if(provider||!p||typeof p.enabled!=='function'||typeof p.suggest!=='function')return false;
  provider=Object.freeze({enabled:p.enabled,suggest:p.suggest});
  // A portable provider may own the web slot. Only the actual local
  // provider can handle native fields; its grant belongs to the adapter.
  const adapter=globalThis.letterSemanticCompletion;
  if(adapter&&Object.isFrozen(adapter)&&Object.isFrozen(p)&&adapter.ownsProvider?.(p)===true)nativeAdapter=adapter;
  return true;
 }
 // Reading the active draft is confined to this callback, after the input
 // burst. Nothing is remembered, sent to a provider or copied from the right.
 // A word or model fallback must not revive an action withdrawn above
 // the current line. Read the same committed left window as continuation.
 function withdrawn(field,pos){
  return typeof letterContextCompletion!=='undefined'&&typeof field?.value==='string'&&
   Number.isInteger(pos)&&pos>0&&letterContextCompletion.afterWithdrawal?.(field.value.slice(Math.max(0,pos-640),pos))==='';
 }
 function continuation(field,pos,room){
  if(typeof letterContextCompletion==='undefined'||typeof projectUI==='undefined'||
     !field||field.selectionStart!==pos||field.selectionEnd!==pos||pos<1||composing.has(field))return null;
  const other=projectUI.active;
  const kind=other?projectUI.kind:'工作联系函';
  const bridge=globalThis.letterFormFields;
  let title,heading,experimental=false;
  if(bridge?.owns?.(field)&&typeof bridge.contextFor==='function'){
   // Only the active AppKit field knows the purpose of a table cell or
   // a short topic input. An ineligible or stale field has no fallback.
   const info=bridge.contextFor(field);
   if(!info||info.kind!==kind||typeof info.title!=='boolean'||typeof info.heading!=='string')return null;
   title=info.title;
   heading=info.heading.slice(0,180);
   experimental=bridge.experimentEnabled?.()===true&&field.id===(title?
    (other?'docTitle':'subject'):(other?'docBody':'body'));
  }else{
   title=other?field.id==='docTitle'&&field.dataset.doc==='title':field.id==='subject';
   if(!title&&field.id!==(other?'docBody':'body'))return null;
   const header=!title&&typeof $==='function'?$(other?'docTitle':'subject'):null;
   heading=header?.isConnected&&header.form===field.form&&!header.hidden&&!composing.has(header)
    ?header.value.slice(0,180):'';
  }
  const value=field.value;
  if(pos>value.length||(pos!==value.length&&(title||value[pos]!=='\n')))return null;
  const left=value.slice(Math.max(0,pos-640),pos);
  const decide=letterContextCompletion.resolve||letterContextCompletion.suggest;
  return decide({left,heading,kind,title,room,truncated:pos>640,experimental});
 }
 // Only retain a fixed origin for each live hint. Keep business objects and
 // the AppKit response unmodified, including frozen context results.
 const origins=new WeakMap();
 function marked(hint,source){
  if(globalThis.letterCompletionLog&&hint&&typeof hint==='object')origins.set(hint,source);
  return hint;
 }
 function nativeOrigin(hint){return origins.get(hint)||'rule'}
 function nativeContinuation(field,pos,room){
  if(!globalThis.letterFormFields?.owns?.(field))return null;
  const result=marked(continuation(field,pos,room),'context');
  if(!result)return result;
  const title=['subject','docTitle'].includes(field.id);
  if(!title&&!['body','docBody'].includes(field.id))return result;
  const prefix=field.value.slice(Math.max(0,pos-121),pos).split('\n').at(-1);
  if(!title){
   if(result.exploratory)return nativeOptions(field,prefix,room)||result;
   if(prefix.length>120)return result;
   if(!result.fromSlot&&!result.rootTie){
    // Let the user stop at an independently recognized word (消防) when
    // context suggests a longer noun (消防设施). Never truncate a phrase
    // ourselves, promote an ambiguous option or displace a visible choice.
    if(result.complete||!/^[\u3400-\u9fff]{2,}$/u.test(result.suffix)||
       (result.alternatives&&(!result.ranked||result.alternatives.length>=5)))return result;
    const word=nativeOptions(field,prefix,room);
    if(!word)return result;
    const choices=result.alternatives||[result.suffix];
    const shorter=(word.alternatives||[word.suffix]).filter(x=>
     x&&x.length<result.suffix.length&&result.suffix.startsWith(x)&&!choices.includes(x));
    if(!shorter.length)return result;
    return {...result,alternatives:[...choices,...shorter].slice(0,5),ranked:true};
   }
   // A one-character slot must not trump a recognised longer noun.
   // Keep richer contextual actions when the user has started a request.
   const noun=nativeOptions(field,prefix,room);
   if(result.rootTie)return noun?.alternatives?noun:result;
   if(noun?.suffix?.length===1&&noun.suffix!==result.suffix)return noun;
   return result;
  }
  const known=nativeOptions(field,field.value,room);
  if(!known){
   // Do not recover a rejected title via a personal address followed by
   // an action. Unfamiliar venues alone are not a reason to block typing.
   if(titleRemainder(prefix)===null&&addressedAction.test(prefix.replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'')))return null;
   const kind=projectUI.active?projectUI.kind:'工作联系函';
   const prior=resolveCandidate(['会议记录','会议纪要'].includes(kind)?'纪要':kind,prefix);
   // A factual assertion vetoed for a title must not be reintroduced
   // by truncating a catalogue completion at the first character.
   return prior?.suffix&&!neutralEnding('',prior.suffix)?null:result;
  }
  // Don't split a recognised compound at its last character. An unfinished
  // 给排 needs 水, not a fresh interpretation of 排 as 排查. Preserve the
  // existing unselected ambiguity picker and shared prefixes as well.
  if(known.alternatives||!known.suffix)return known;
  const typed=field.value,tail=result.suffix;
  if(typed.endsWith('的')||/(?:会议纪|会议记|工作总)$/u.test(typed))return result;
  if(known.suffix===tail)return result;
  if(result.completeTitle){
   const alternatives=[...new Set([...(result.alternatives||[tail]),known.suffix])].slice(0,5);
   return {suffix:tail,alternatives,ranked:true};
  }
  return known;
 }
 const attached=new Map();
 let overlay=null,mirror=null,mirrorPrefix=null,mirrorMarker=null,mirrorSuffix=null,ghostFrame=null;
 const composing=new WeakSet();
 let generation=0,timer=null,queuedCaret=null,watch=null,controller=null,state=null,accepting=false,commitWait=null,commitTimer=null;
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
  cancel.addEventListener('click',()=>{
   if(state?.field===field&&!el.hidden)state.trace?.end('CP_REJECT','explicit');
   clear();
  });
  el.append(text,button,alternatives,cancel);field.insertAdjacentElement('afterend',el);
  const result={el,text,button,alternatives};attached.set(field,result);return result;
 }
 function activeKind(field){return typeof projectUI==='undefined'?null:field.id==='body'&&!projectUI.active?'工作联系函':field.id==='docBody'&&projectUI.active?projectUI.kind:null}
 // A candidate remains outside the textarea value. A temporary mirror
 // follows the actual wrap geometry up to the committed caret; no document
 // content is retained by the mirror after measurement.
 function ensureGhost(){
  if(overlay)return;
  overlay=document.createElement('span');overlay.className='letterCompletionGhost';overlay.hidden=true;
  overlay.setAttribute('aria-hidden','true');
  mirror=document.createElement('div');mirror.className='letterCompletionMirror';mirror.setAttribute('aria-hidden','true');
  mirrorPrefix=document.createElement('span');mirrorMarker=document.createElement('span');mirrorSuffix=document.createElement('span');
  mirrorMarker.style.cssText='display:inline-block;width:0;vertical-align:top;padding:0;margin:0;border:0';
  mirrorSuffix.style.cssText='position:absolute;display:inline-block;white-space:pre;width:max-content;text-indent:0;left:0;top:0';
  mirror.append(mirrorPrefix,mirrorMarker,mirrorSuffix);document.body.append(overlay,mirror);
 }
 function hideGhost(){
  if(ghostFrame!=null){cancelAnimationFrame(ghostFrame);ghostFrame=null}
  if(overlay){overlay.hidden=true;overlay.textContent=''}
  if(mirrorPrefix){mirrorPrefix.textContent='';mirrorSuffix.textContent=''}
 }
 function reliableRect(field,rect){
  // Check the measured glyph rectangle, not the entire multiline textarea:
  // a clipped lower row must not hide a fully visible first-line caret.
  if(![rect.left,rect.top,rect.right,rect.bottom].every(Number.isFinite)||
     rect.left<0||rect.top<0||rect.right>window.innerWidth||rect.bottom>window.innerHeight||
     rect.right<=rect.left||rect.bottom<=rect.top)return false;
  for(let node=field;node;node=node.parentElement){
   const cs=getComputedStyle(node),box=node.getBoundingClientRect();
   // CSS transforms/zoom can change the relation between client metrics and
   // viewport coordinates; retain the accessible strip if it is uncertain.
   if(cs.transform!=='none'||node!==field&&cs.zoom&&cs.zoom!=='normal'&&Number(cs.zoom)!==1)return false;
   if(node===field||node===document.body||node===document.documentElement)continue;
   const left=box.left+node.clientLeft,top=box.top+node.clientTop;
   if(/auto|scroll|hidden|clip/.test(cs.overflowX)&&(rect.left<left||rect.right>left+node.clientWidth))return false;
   if(/auto|scroll|hidden|clip/.test(cs.overflowY)&&(rect.top<top||rect.bottom>top+node.clientHeight))return false;
  }
  return true;
 }
 const glyphStyle=['fontFamily','fontSize','fontStyle','fontWeight','fontStretch','fontVariant','fontKerning',
  'fontFeatureSettings','fontVariationSettings','letterSpacing','wordSpacing','lineHeight','textRendering'];
 const wrappingStyle=['textIndent','overflowWrap','wordBreak','lineBreak','hyphens','tabSize'];
 function paintGhost(s){
  const p=attached.get(s.field);
  if(!p||!s.suffix)return;
  hideGhost();p.text.classList.remove('letterCompletionTextHidden');p.el.dataset.presentation='strip';
  const field=s.field;
  // Inside a line use only the strip, never cover text to the right.
  if(s.middle)return;
  if(!same(s)||s.pos>54000||!/[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]$/u.test(s.prefix))return;
  const cs=getComputedStyle(field),rect=field.getBoundingClientRect();
  if(cs.direction!=='ltr'||cs.writingMode!=='horizontal-tb'||
     cs.transform!=='none'||cs.textAlign!=='start'&&cs.textAlign!=='left')return;
  // Native scrolling/client metrics use unzoomed CSS pixels. The element
  // rectangle maps them into viewport pixels, including inherited CSS zoom.
  const sx=rect.width/field.offsetWidth,sy=rect.height/field.offsetHeight;
  if(!Number.isFinite(sx)||!Number.isFinite(sy)||sx<=0||sy<=0||Math.abs(sx-sy)>.06)return;
  // Reject actual CSS transforms (rotation/perspective) on ancestors rather
  // than pretending that a scale-only coordinate mapping is reliable.
  for(let node=field.parentElement;node;node=node.parentElement)
   if(getComputedStyle(node).transform!=='none')return;
  const px=k=>Number.parseFloat(cs[k]),line=px('lineHeight'),leftPad=px('paddingLeft'),rightPad=px('paddingRight'),
    topPad=px('paddingTop'),bottomPad=px('paddingBottom'),indent=px('textIndent');
  if(![line,leftPad,rightPad,topPad,bottomPad,indent].every(Number.isFinite)||line<=0||indent<0||
     field.clientHeight-topPad-bottomPad<line)return;
  const width=field.clientWidth-leftPad-rightPad;
  if(width<=0)return;
  // Computed style is live. Snapshot the few values we actually use before
  // attaching or changing either probe, including after a zoom or font swap.
  const font=glyphStyle.map(key=>cs[key]),wrapping=wrappingStyle.map(key=>cs[key]);
  ensureGhost();
  for(let i=0;i<glyphStyle.length;i++){
   const key=glyphStyle[i];mirror.style[key]=font[i];overlay.style[key]=font[i];
  }
  for(let i=0;i<wrappingStyle.length;i++)mirror.style[wrappingStyle[i]]=wrapping[i];
  mirror.style.width=width+'px';mirror.style.direction='ltr';
  const wrap=field.wrap!=='off';
  mirror.style.whiteSpace=wrap?'pre-wrap':'pre';
  // A zero-width inline-block of one full line marks the insertion point,
  // while the preceding glyph Range proves it has not moved to the next
  // visual row. The separate, absolutely positioned suffix stays out of
  // line layout. Populate both probes before the first geometry read so
  // measuring the candidate cannot force a second style/layout pass.
  let left,top,visibleX,mirrorScale;
  try{
   mirrorPrefix.textContent=s.value.slice(0,s.pos);
   mirrorMarker.style.height=mirrorSuffix.style.height=line+'px';
   mirrorSuffix.textContent=s.suffix;
   const a=mirror.getBoundingClientRect(),marker=mirrorMarker.getBoundingClientRect(),last=mirrorPrefix.firstChild;
   if(!last||last.nodeType!==Node.TEXT_NODE)return;
   const range=document.createRange();range.setStart(last,last.length-1);range.setEnd(last,last.length);
   const glyph=range.getBoundingClientRect();
   mirrorScale=a.width/width;
   if(!Number.isFinite(mirrorScale)||mirrorScale<=0)return;
   const y=(marker.top-a.top)/mirrorScale,x=(marker.left-a.left)/mirrorScale;
   // A marker that wrapped or was displaced must not paint on the next
   // visible row. Font glyph bounds may be smaller than the actual linebox.
   if(glyph.width<=0||Math.abs(glyph.right-marker.left)>1.5*mirrorScale||
      glyph.top+glyph.height/2<marker.top||glyph.top+glyph.height/2>marker.bottom)return;
   const w=mirrorSuffix.getBoundingClientRect().width/mirrorScale;
   if(![x,y,w].every(Number.isFinite)||x<0||y<0||w<=0)return;
   // Read the scroll and clipping geometry before emptying the fixed,
   // off-screen mirror. A clipped suggestion keeps its accessible strip.
   visibleX=x-field.scrollLeft;
   const scrollTop=field.scrollTop,height=field.clientHeight-topPad-bottomPad;
   let visibleY=y-scrollTop;
   if(visibleX<0||visibleY<0||visibleX+w+4>width)return;
   if(visibleY+line>height){
    // At fractional zoom scrollTop can stop between CSS pixels while
    // scrollHeight and clientHeight are integers. Snap just the final
    // physical pixel inward, only if both layouts prove the same bottom.
    if(s.pos!==s.value.length||scrollTop<=0||
       (visibleY+line-height)*sy*(window.devicePixelRatio||1)>1||
       y+line+topPad+bottomPad!==field.scrollHeight)return;
    visibleY=height-line;
   }
   left=rect.left+(field.clientLeft+leftPad+visibleX)*sx;
   top=rect.top+(field.clientTop+topPad+visibleY)*sy;
   if(!reliableRect(field,{left,top,right:left+w*sx,bottom:top+line*sy,width:w*sx}))return;
  }finally{mirrorPrefix.textContent='';mirrorSuffix.textContent=''}
  overlay.style.left=(left/mirrorScale)+'px';overlay.style.top=(top/mirrorScale)+'px';
  overlay.style.maxWidth=(width-visibleX)+'px';overlay.style.height=line+'px';
  overlay.style.transformOrigin='top left';overlay.style.transform='scale('+(sx/mirrorScale)+','+(sy/mirrorScale)+')';
  overlay.textContent=s.suffix;overlay.hidden=false;
  p.text.classList.add('letterCompletionTextHidden');p.el.dataset.presentation='ghost';
 }
 function refreshGhost(){
  if(!state?.suffix||ghostFrame!=null)return;
  ghostFrame=requestAnimationFrame(()=>{ghostFrame=null;if(state?.suffix)paintGhost(state)});
 }
 function current(field){
  if(globalThis.letterFormFields?.owns?.(field))return null;
  if(!(field instanceof HTMLTextAreaElement)||!['body','docBody'].includes(field.id)||
     document.activeElement!==field||composing.has(field)||document.hidden||field.disabled||field.readOnly||
     !field.isConnected||field.closest('[hidden],[inert]')||!field.getClientRects().length||
     document.body.classList.contains('reading')||typeof projectUI==='undefined')return null;
  const kind=activeKind(field);
  if(!hasKind(kind))return null;
  const pos=field.selectionStart,value=field.value;
  if(pos!==field.selectionEnd||pos<1||withdrawn(field,pos))return null;
  const middle=pos<value.length&&value[pos]!=='\n';
  const stamp=field.id==='body'?revision:projectUI.stamp;
  let prefix=value.slice(Math.max(0,pos-120),pos).split('\n').pop();
  if(prefix.charCodeAt(0)>=0xdc00&&prefix.charCodeAt(0)<=0xdfff)prefix=prefix.slice(1);
  if(middle){
   const head=shortWord(kind,prefix)?.head;
   if(!head||value.startsWith(head,pos))return null;
  }else if(typeof letterContextCompletion==='undefined'&&!eligible(kind,prefix)&&!shortWord(kind,prefix))return null;
  return {field,kind,pos,value,stamp,prefix,middle};
 }
 function same(s){
  const now=current(s.field);
  return !!now&&now.kind===s.kind&&now.pos===s.pos&&now.value===s.value&&now.stamp===s.stamp;
 }
 function retireQueued(){
  if(queuedCaret?.bubble)window.removeEventListener('input',queuedCaret.bubble);
  clearTimeout(timer);timer=null;queuedCaret=null;
 }
 function clear(){
  queuedCaret?.trace?.end('CP_CANCEL','cancel');
  if(!accepting)state?.trace?.end('CP_CANCEL','cancel');
  generation++;
  cancelNative?.(true);
  retireQueued();clearInterval(watch);watch=null;clearTimeout(commitTimer);commitTimer=null;commitWait=null;
  controller?.abort();controller=null;
  hideGhost();
  if(state){const p=attached.get(state.field);if(p){p.el.hidden=true;p.text.textContent='';p.alternatives.replaceChildren();p.alternatives.hidden=true;p.text.classList.remove('letterCompletionTextHidden');delete p.el.dataset.presentation;delete p.el.dataset.candidateSource}}
  state=null;
 }
 function show(s,suffix,source,options=[]){
  if(!same(s)||!validSuffix(suffix)||s.field.maxLength>=0&&s.value.length+suffix.length>s.field.maxLength){s.trace?.end('CP_FILTER','invalid');clear();return;}
  s.suffix=suffix;s.source=source;
  const admitted=[suffix,...options.filter(x=>x!==suffix&&validSuffix(x))].slice(0,5);
  const rankStart=s.trace?.elapsed();
  let ordered=admitted;
  if(typeof letterAdaptiveCompletion!=='undefined'){
   try{
    ordered=letterAdaptiveCompletion.rank(s.kind,s.prefix,source,admitted);
    s.trace?.step('CP_RANK',undefined,ordered.length,s.trace.elapsed()-rankStart);
   }catch(_){
    s.trace?.step('CP_FALLBACK','error',admitted.length,s.trace.elapsed()-rankStart);
   }
  }
  const removed=options.length+(options.includes(suffix)?0:1)-admitted.length;
  if(removed>0)s.trace?.step('CP_FILTER','filtered',removed);
  s.options=Object.freeze(ordered);
  const p=panel(s.field);p.text.textContent=(source==='context'?'接着写：':source==='semantic'?'本地 AI 建议：':source==='general'?'开放术语：':source==='word'?'专业联想：':'常用表达：')+suffix;p.el.dataset.candidateSource=source;
  p.button.hidden=false;p.button.textContent='采纳 Tab';p.button.setAttribute('aria-label','采纳当前文字候选');
  renderAlternatives(p,s,s.options.slice(1));
  p.el.hidden=false;paintGhost(s);s.trace?.shown(ordered.length);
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
     new Set(decision.alternatives).size!==decision.alternatives.length||!decision.alternatives.every(validSuffix)){s.trace?.end('CP_FILTER','invalid');clear();return}
  const shared=decision.type==='shared'?decision.suffix:null;
  const fits=suffix=>validSuffix(suffix)&&(s.field.maxLength<0||s.value.length+suffix.length<=s.field.maxLength);
  if((decision.type==='shared'&&(!fits(shared)||!decision.alternatives.every(x=>x.startsWith(shared))))||
     (decision.type==='choices'&&decision.suffix!==null)){s.trace?.end('CP_FILTER','invalid');clear();return}
  const choices=decision.alternatives.filter(fits);
  if(!choices.length&&!shared){s.trace?.end('CP_FILTER','length');clear();return}
  s.suffix=shared;s.source=shared?'general-shared':'general-choices';s.options=Object.freeze(choices);
  const p=panel(s.field);p.el.dataset.candidateSource=s.source;
  p.text.textContent=shared?'共同补全：'+shared:'开放术语备选（请选择）：';
  p.button.hidden=!shared;p.button.textContent='采纳共同字 Tab';p.button.setAttribute('aria-label','采纳共同文字');
  renderAlternatives(p,s,choices.filter(x=>x!==shared),decision.count);
  p.el.hidden=false;
  if(shared){paintGhost(s)}else{hideGhost();p.text.classList.remove('letterCompletionTextHidden');p.el.dataset.presentation='strip'}
  s.trace?.shown(choices.length);
 }
 function schedule(field,localOnly,trace){
  trace?.request();
  const began=trace?.elapsed();
  const s=current(field);
  if(!s){trace?.end('CP_FILTER','guard');return}
  s.trace=trace;
  trace?.step('CP_CONTEXT',undefined,undefined,trace.elapsed()-began);
  const routeStart=trace?.elapsed();
  const token=generation;state=s;
  watch=setInterval(()=>{if(state===s&&!same(s))clear()},150);
  const writing=!s.middle&&continuation(field,s.pos,field.maxLength<0?64:field.maxLength-s.value.length);
  if(writing?.complete){trace?.end('CP_FILTER','complete');return}
  const decision=(!writing||writing.rootTie||writing.fromSlot)?resolveCandidate(s.kind,s.prefix):null;
  const preferShort=writing?.fromSlot&&decision?.suffix?.length===1&&decision.suffix!==writing.suffix;
  const preferChoices=writing?.rootTie&&['choices','shared'].includes(decision?.type);
  if(writing&&!preferShort&&!preferChoices){
   trace?.route('context',trace.elapsed()-routeStart);
   trace?.step('CP_GENERATE',undefined,writing.alternatives?.length||1,trace.elapsed()-routeStart);
   show(s,writing.suffix,'context',writing.alternatives);return}
  // Same-line completions are local short words only. An existing
  // continuation is never removed or replaced to accept a candidate.
  if(s.middle){
   const next=s.value[s.pos];
   // Reject the whole set if any click or Tab insertion would repeat
   // the right prefix (e.g. 工单位 + 单位到场). Never trim or re-rank.
   const overlaps=x=>{
    if(x.length>4||x.startsWith(next))return true;
    for(let i=1;i<x.length;i++)if(s.value.startsWith(x.slice(i),s.pos))return true;
    return false;
   };
   if(!decision||decision.alternatives.some(overlaps)||(decision.suffix&&overlaps(decision.suffix))){
    trace?.end('CP_FILTER',decision?'overlap':'empty');return clear();
   }
  }
  if(decision){
   trace?.route(decision.source||'general',trace.elapsed()-routeStart);
   trace?.step('CP_GENERATE',undefined,decision.count??decision.alternatives?.length??1,trace.elapsed()-routeStart);
   if(decision.type==='unique')show(s,decision.suffix,decision.source,decision.alternatives);
   else showGeneral(s,decision);
   return;
  }
  if(localOnly||s.kind==='纪要'||s.prefix.trim().length<3||!provider){
   trace?.route('rule',trace.elapsed()-routeStart);
   trace?.end('CP_FILTER','empty');clear();return
  }
  // An edit made without permission must not reserve the provider slot or
  // become eligible later. Recheck when a queued request actually starts.
  trace?.route(nativeAdapter?'bridge':'external',trace.elapsed()-routeStart);
  try{if(!provider.enabled()){trace?.end('CP_FILTER','unavailable');return clear()}}
  catch{trace?.end('CP_FAULT','error');return clear()}
  const c=new AbortController();controller=c;
  const live=()=>!c.signal.aborted&&token===generation&&state===s;
  const waitStart=trace?.wait(c.signal);
  return requestLatest(c.signal,async()=>{
   trace?.queued(waitStart);
   try{
    if(!live())return;
    if(!same(s)){trace?.end('CP_STALE','changed');return clear()}
    if(!provider.enabled()){trace?.end('CP_FILTER','revoked');return clear()}
    const contextStart=trace?.elapsed();
    const context=semanticContext(s.kind,s.prefix,s.value,s.pos);
    trace?.step('CP_CONTEXT',context?undefined:'guard',undefined,trace.elapsed()-contextStart);
    if(!context){trace?.end('CP_FILTER','guard');return clear()} // A privacy veto cannot fall back to a raw prefix.
    if(!live())return;
    const sent=trace?.elapsed();
    const suffix=await provider.suggest(context,c.signal);
    if(!live()){if(suffix)trace?.late();return}
    trace?.step('CP_GENERATE',undefined,suffix?1:0,trace.elapsed()-sent);
    if(!provider.enabled()||!validSuffix(suffix)||!same(s)){
     if(!same(s))trace?.end('CP_STALE','changed');
     else trace?.end('CP_FILTER',suffix?'invalid':'empty');
     return clear();
    }
    show(s,suffix,'semantic');
   }catch(_){if(live()){trace?.end('CP_FAULT','error');clear()}}
   finally{if(controller===c)controller=null}
  });
 }
 // Yield the input stack to finish syncing the current edit. No typing pause
 // is required. Dictionary hits never queue behind a slow local model.
 const COMMIT_DELAY_MS=0;
 // An abort may only request cancellation. Keep the slot until the provider
 // settles, replacing any waiting edit rather than building a Promise chain.
 let running=false,pending=null;
 function requestLatest(signal,run){
  if(signal.aborted)return;
  if(running){
   const next={signal,run};
   pending=next;
   signal.addEventListener('abort',()=>{if(pending===next)pending=null},{once:true});
   return;
  }
  running=true;
  return run().finally(()=>{
   running=false;
   const next=pending;pending=null;
   if(next&&!next.signal.aborted)requestLatest(next.signal,next.run);
  });
 }
 function semanticContext(kind,prefix,value,pos){
  const start=Math.max(0,pos-240);
  return globalThis.letterSemanticCompletion?.providerContext?.(kind,prefix,value.slice(start,pos),value[start-1]);
 }
 // Capture opt-in at the committed edit, not when a later timer wakes up.
 // The form owns the session and the local result. This controller alone
 // owns the registered provider, its privacy gate and cancellation.
 function ownsCurrentField(field){
  const form=globalThis.letterFormFields;
  return !!form?.owns?.(field)&&(typeof form.contextFor!=='function'||!!form.contextFor(field));
 }
 function nativePredictor(){
  if(!nativeAdapter||nativeAdapter!==globalThis.letterSemanticCompletion)return null;
  const send=nativeAdapter.predictor?.(),token=generation;
  if(!send)return null;
  return (field,pos)=>{
   if(token!==generation||!ownsCurrentField(field)||composing.has(field)||withdrawn(field,pos)||
      field.selectionStart!==pos||field.selectionEnd!==pos)return null;
   const context=globalThis.letterFormFields.contextFor(field);
   const title=context?.title&&['subject','docTitle'].includes(field.id);
   if(!context||!(title||isBody(field)))return null;
   if(title&&(pos!==field.value.length||addressedAction.test(field.value.replace(/\s+/gu,''))||
      /先生|女士|联系人|负责人|(?:公司|集团)(?:名称|地址|为|：)/u.test(field.value)))return null;
   return send(context.kind,title?'title':'body',field.value,pos);
  };
 }
 function nativeFallback(){
  if(!nativeReady)return null;
  const token=generation;
  return (field,pos,room,live,deliver,trace)=>{
   const kind=activeKind(field);
   if(token!==generation||!nativeReady||cancelNative||!ownsCurrentField(field)||!isBody(field)||!hasKind(kind)||kind==='纪要'||withdrawn(field,pos))return null;
   const value=field.value;
   if(pos<4||pos>value.length||pos<value.length&&value[pos]!=='\n')return null;
   const tail=value.slice(Math.max(0,pos-121),pos),line=tail.slice(tail.lastIndexOf('\n')+1);
   // Never send a sliced word or widen the 120-unit native input limit.
   // If a long paragraph ends in a full sentence, its final punctuation
   // belongs to that sentence, not to the previous one.
   let prefix=line;
   const boundary=line.slice(0,-1).search(/[。！？；][^。！？；]*$/u);
   const long=line.length>120;
   if(long&&boundary<0)return null;
   if(boundary>=0){
    const sentence=line.slice(boundary+1);
    // For an opening paragraph, give a still-open follow-up clause the same
    // contextual route as a newline. Do not displace an earlier paragraph.
    if(long||(pos===line.length&&sentence.trim().length>=4&&/[，：、][^。！？；，：、]+$/u.test(sentence)&&
       line.slice(0,boundary+1).split(/[。！？；]/u).length<=4))prefix=sentence;
   }
   if(prefix.trim().length<4||prefix.length>120)return null;
   const abort=new AbortController();let offered=false;
   const valid=()=>cancelNative===cancel&&token===generation&&nativeReady&&
    nativeAdapter===globalThis.letterSemanticCompletion&&
    ownsCurrentField(field)&&
    !composing.has(field)&&activeKind(field)===kind&&field.value===value&&
    field.selectionStart===pos&&field.selectionEnd===pos&&live()&&provider.enabled();
   function cancel(retract=false){
    if(cancelNative!==cancel)return;
    cancelNative=null;abort.abort();
    if(retract&&offered)deliver('');
   }
   cancelNative=cancel;
   trace?.route('bridge');
   const waiting=trace?.wait(abort.signal);
   requestLatest(abort.signal,async()=>{
    trace?.queued(waiting);
    try{
     if(!valid())return;
     // A deterministic result that did not fit is not a model invitation.
     const local=()=>continuation(field,pos,room)||resolveCandidate(kind,prefix)||
      (!long&&prefix!==line&&resolveCandidate(kind,line));
     if(local()){trace?.end('CP_FILTER','overlap');return}
     // Keep the original full window for the privacy gate. Do not use a
     // sentence boundary to drop a negative instruction or a closed issue.
     const left=value.slice(Math.max(0,pos-240),pos);
     if(/[\u200b-\u200f\u2060\ufeff]/u.test(left))return;
     const started=trace?.elapsed();
     const context=semanticContext(kind,prefix,value,pos);
     trace?.step('CP_CONTEXT',context?undefined:'guard',undefined,trace.elapsed()-started);
     if(!context||!valid()){trace?.end('CP_FILTER',context?'changed':'guard');return}
     if(!long&&prefix!==line&&context.recent!==line.slice(0,boundary+1).trim())return;
     const sent=trace?.elapsed();
     const suffix=await provider.suggest(context,abort.signal);
     if(abort.signal.aborted||!valid()){if(suffix)trace?.late();return}
     trace?.step('CP_GENERATE',undefined,suffix?1:0,trace.elapsed()-sent);
     if(!validSuffix(suffix)||suffix.length>room||local()){trace?.end('CP_FILTER',suffix?'filtered':'empty');return}
     offered=true;deliver(suffix);
    }catch{trace?.end('CP_FAULT','error')}finally{if(!offered){trace?.end('CP_CANCEL','cancel');cancel()}}
   });
   return cancel;
  };
 }
 // Titles allow only a whole engineering topic (not an arbitrary trailing
 // match after a name, organisation, address or code). All completions
 // still come from the same reviewed policy, never the semantic provider.
 // Exclude ordinary compounds such as 施工、员工、复工 and 分工.
 const addressedAction=/(?:经理|主任|师傅|老师|主管|工程师|[^施人完开复停返竣加手劳招用动分义民化文职工员临电木焊特技监代]工)(?:负责|组织|配合|协助|牵头|检查|核对|排查|复查|巡查|查验|检修|查看|检测|核查)/u;
 const titleTopic=/^(?:关于)?(?:检查|核查|排查|复查|现场|维修|更换)?(?:施工[单现人方]?|消防(?:系|设[施备]?|通|联动?)?|车道反|设备[故维检]|电梯(?:维保?|安|检)?|供水[管设]?|给排(?:水[管设]?)?|配电[箱柜室]?|排烟系?|排水管?|排污|照明灯|防水|渗漏|门禁|维保|维修|整改|工程)$/u;
 // Consume complete neutral work-title components from the left. Never
 // search for a safe-looking tail after an unknown person, entity or clause.
 // This only admits context: resolveCandidate still sees the *whole* title.
 const titleScope=/施工单位|相关单位|移交单位|各单位|公共区域|公共设施|地下车库|配电房|集水井|园区|小区|公区|地库|车库|屋面|外墙|墙脚|管道|渗漏|项目|工程|现场|设备|设施|材料|档案|电梯|消防|供水|排水|给排水|通风|防雷|防火|防水|监控|门禁|系统|施工|作业|安全|风险|隐患|成品|维修|维保|整改|交付|查验|验收|移交|资料|出行|通行|计量|边界|表计|倍率|同口径|会议|调度|警示|专项|管理|工作|记录|措施|通知|保护|标志|标识|标牌|清单|清册|纪要|能耗|通道|方案/uy;
 const titleAction=/组织|开展|加强|协调|协助|配合|会同|督促|安排|跟进|落实|解决|处理|完善|补充|提交|提供|整理|核实|核查|核对|检查|排查|复查|复核|更换|设置|做好|清场|离场|巡检|清理|清掏|及|与|和|并|对|的|、/uy;
 function titleRemainder(line){
  let i=/^(?:关于|针对|有关)?(?:请求|提请|请)?/u.exec(line)[0].length,scoped=false;
  while(i<line.length){
   const rest=line.slice(i);
   if(!rest.startsWith('关于')&&titleTopic.test(rest))return '';
   titleScope.lastIndex=titleAction.lastIndex=i;
   if(titleScope.test(line)){i=titleScope.lastIndex;scoped=true}
   else if(titleAction.test(line))i=titleAction.lastIndex;
   else return scoped&&rest.length===1?rest:null;
  }
  return scoped?'':null;
 }
 function neutralEnding(partial,suffix){
  if(!/^[\u3400-\u9fff]+$/u.test(suffix)||
     /缺失|已完成|已通过|承诺|确保|保证|必须|付款|金额|费用|限期|时限|期限|时间|日期|时点|不得|禁止|无需|取消|暂缓|姓名|电话|地址|编号|公司|[零〇一二三四五六七八九十百千万亿两][年月日时分元]/u.test(partial+suffix))return false;
  if(!partial)return true;
  // Only a known compound may complete the last unfinished character.
  titleScope.lastIndex=titleAction.lastIndex=0;
  return titleScope.test(partial+suffix)||titleAction.test(partial+suffix);
 }
 function nativeOptions(field,prefix,room=64){
  if(!field||typeof projectUI==='undefined'||!ownsCurrentField(field)||composing.has(field)||
     typeof prefix!=='string'||!prefix||prefix.length>120||withdrawn(field,field.selectionStart))return null;
  const title=projectUI.active?field.id==='docTitle'&&field.dataset.doc==='title':field.id==='subject';
  if(title?field.value!==prefix:!isBody(field))return null;
  const extended=title&&!titleTopic.test(prefix);
  const partial=extended?titleRemainder(prefix):'';
  if(partial===null)return null;
  // resolveInline rejects sensitive labels before it consults any dictionary.
  const documentKind=title?(projectUI.active?projectUI.kind:'工作联系函'):activeKind(field);
  // The two table-style meetings have separate catalogue entries. Share
  // their local minutes vocabulary without enabling other model providers.
  const kind=documentKind==='会议纪要'||documentKind==='会议记录'?'纪要':documentKind;
  if(!hasKind(kind))return null;
  const d=resolveCandidate(kind,prefix);
  const fits=x=>validSuffix(x)&&x.length<=room&&(!extended||neutralEnding(partial,x));
  // A reviewed primary is a single offer, even if a ranker also returned
  // lower-ranked options. Do not infer a primary from a list of choices.
  if(d?.type==='unique'&&['word','dictionary','general'].includes(d.source)&&fits(d.suffix))return marked({suffix:d.suffix},d.source);
  const options=d?.alternatives;
  if(!Array.isArray(options)||options.length<2||options.length>5||
     !Number.isSafeInteger(d.count)||d.count<options.length||new Set(options).size!==options.length||
     !options.every(validSuffix))return null;
  const shared=d.type==='shared'&&d.source==='general-shared'&&fits(d.suffix)&&options.every(x=>x.startsWith(d.suffix));
  if(!shared&&!(d.type==='choices'&&d.source==='general-choices'&&d.suffix===null))return null;
  const alternatives=options.filter(fits);
  return alternatives.length>=2?marked({suffix:shared?d.suffix:'',alternatives},d.source):null;
 }
 function nativeSuffix(field,prefix){return nativeOptions(field,prefix)?.suffix??''}
 function queue(field,localOnly=false,ime=false,event=null){
  const trace=globalThis.letterCompletionLog?.begin('body',ime);
  const token=generation,registered=provider;
  // Capture this edit before yielding. Any intermediate caret move retires it.
  // A programmatic restore or selection change need not fire another input.
  const pos=field.selectionStart,value=field.value,kind=activeKind(field);
  const stamp=field.id==='body'?revision:projectUI.stamp;
  if(pos!==field.selectionEnd){trace?.end('CP_FILTER','changed');return}
  const pending=queuedCaret={field,pos,trace};
  const run=()=>{
   if(queuedCaret!==pending||token!==generation)return;
   retireQueued();
   if(pos!==field.selectionStart||pos!==field.selectionEnd||kind!==activeKind(field)||
      stamp!==(field.id==='body'?revision:projectUI.stamp)||value!==field.value){trace?.end('CP_STALE','changed');return}
   return schedule(field,localOnly||provider!==registered,trace);
  };
  // During continuous typing even a zero-delay timer can wait behind a
  // frame. For an ordinary trusted insertion, after the edit has bubbled
  // through the editor, take the first available checkpoint. The timer
  // still owns IME recovery, stopped propagation, and non-browser hosts.
  timer=setTimeout(run,COMMIT_DELAY_MS);
  if(COMMIT_DELAY_MS||!event?.isTrusted||!event.bubbles||event.isComposing||
     event.inputType!=='insertText'||typeof queueMicrotask!=='function')return;
  pending.bubble=e=>{
   if(e!==event)return;
   queueMicrotask(run);
  };
  window.addEventListener('input',pending.bubble);
 }
 // The first trusted edit immediately following a verified insertion is
 // the only undo we can associate. Never store text to reconstruct history.
 let lastAcceptance=null;
 function accept(field,selected=null){
  const s=state;
  if(!s||s.field!==field||!same(s))return false;
  if(s.source==='semantic'){try{if(!provider?.enabled()){clear();return false}}catch(_){clear();return false}}
  if(selected!==null&&!s.options?.includes(selected))return false;
  const suffix=selected??s.suffix;
  if(!validSuffix(suffix)||field.maxLength>=0&&s.value.length+suffix.length>field.maxLength)return false;
  const expected=s.value.slice(0,s.pos)+suffix+s.value.slice(s.pos);
  accepting=true;clear();let verified=false;
  try{
   // insertText is the browser's native editing transaction, so existing
   // document input handlers, preview, undo and autosave all see it. Do not
   // substitute a direct .value write when native editing is unavailable.
   if(typeof document.execCommand!=='function')return false;
   const ok=document.execCommand('insertText',false,suffix);
   if(!ok||field.value!==expected)return false;
   verified=true;
   s.trace?.end('CP_ACCEPT','explicit');
   if(s.trace)lastAcceptance={field,trace:s.trace,prior:s.value.length,at:s.trace.elapsed()};
   // The native insertText input was deliberately ignored above. Continue
   // only after verified single-character acceptance, never call the model
   // on this path or automatically commit the next suggestion.
   if(!s.middle&&s.source==='word'&&suffix.length===1&&field.selectionStart===s.pos+1)queue(field,true);
   const proofKind=s.kind,proofStamp=field.id==='body'?revision:projectUI.stamp;
   try{letterAdaptiveCompletion.accepted({field,kind:proofKind,prefix:s.prefix,source:s.source,options:s.options,selected:suffix,
     pos:s.pos,oldLength:s.value.length,sameContext:()=>activeKind(field)===proofKind&&
       (field.id==='body'?revision:projectUI.stamp)===proofStamp})}catch(_){};
   return true;
  }catch(_){return false}
  finally{accepting=false;if(!verified)s.trace?.end('CP_FAULT','write');}
 }
 const isBody=e=>['body','docBody'].includes(e?.id)&&e instanceof HTMLTextAreaElement;
 document.addEventListener('compositionstart',e=>{
  if(isBody(e.target)){composing.add(e.target);beforeIME.set(e.target,{value:e.target.value,kind:activeKind(e.target)});clear();}
 },true);
 document.addEventListener('compositionend',e=>{
  const field=e.target;
  if(!isBody(field))return;
  const before=composing.delete(field)&&beforeIME.get(field);
  clear();
  // A cancelled composition can echo one or more input events, even with
  // nonempty data. Retain only the unchanged baseline until a real edit,
  // a new composition or focusout. Do not suppress a delayed final edit.
  if(!before||!e.data)return;
  // The existing preview bind's capture listener queues its recovery
  // input/commit at 0ms. As a document bubble listener, enqueue AFTER it;
  // never predict from marked pinyin, and never synthesize another input.
  const token=generation;commitWait={field,pos:field.selectionStart};
  commitTimer=setTimeout(()=>{
   commitWait=null;commitTimer=null;
   if(token!==generation||document.activeElement!==field||composing.has(field)||
      before.kind!==activeKind(field)||before.value===field.value)return;
   beforeIME.delete(field);
   queue(field,false,true);
  },0);
 });
 document.addEventListener('input',e=>{
  if(lastAcceptance){
   const previous=lastAcceptance;lastAcceptance=null;
   if(e.inputType==='historyUndo'&&e.isTrusted&&previous.field===e.target&&
      previous.trace.elapsed()-previous.at<30000&&previous.prior===e.target.value.length)previous.trace.undo();
  }
  if(!isBody(e.target)){if(state||timer||commitWait)clear();return}
  if(!composing.has(e.target)){
   const before=beforeIME.get(e.target);
   if(before&&before.value===e.target.value&&
      e.inputType!=='historyUndo'&&e.inputType!=='historyRedo')return;
   if(before)beforeIME.delete(e.target);
  }
  // WebKit's missing final input recovery is an ordinary Event; allow the
  // composition-end callback to observe that committed value afterward.
  if(commitWait?.field===e.target&&!e.isComposing&&
     (!e.inputType||e.inputType==='insertCompositionText'))return;
  clear();
  if(accepting||e.isComposing||composing.has(e.target)||globalThis.letterFormFields?.owns?.(e.target)||
     !['insertText','insertFromComposition'].includes(e.inputType))return;
  queue(e.target,false,e.inputType==='insertFromComposition',e);
 });
 document.addEventListener('keydown',e=>{
  if(!isBody(e.target)||e.isComposing||composing.has(e.target)||e.keyCode===229)return;
  if(e.key==='Tab'&&!e.repeat&&!e.defaultPrevented&&!e.shiftKey&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&state?.suffix&&same(state)){
   if(accept(e.target)){e.preventDefault();e.stopPropagation();}return;
  }
  if(e.key==='Escape'&&(state?.suffix||state?.options?.length)&&same(state)){
   state.trace?.end('CP_REJECT','explicit');clear();e.preventDefault();e.stopPropagation();return;
  }
  if(state||timer||commitWait)clear();
 },true);
 document.addEventListener('selectionchange',()=>{
  const captured=queuedCaret||commitWait;
  if(captured&&(captured.pos!==captured.field.selectionStart||captured.pos!==captured.field.selectionEnd))return clear();
  if(state&&!same(state))clear();
 });
 document.addEventListener('pointerdown',e=>{if((state||timer||commitWait)&&!e.target.closest('.letterCompletion'))clear()},true);
 document.addEventListener('focusout',e=>{if(isBody(e.target)){lastAcceptance=null;composing.delete(e.target);beforeIME.delete(e.target);clear()}},true);
 window.addEventListener('scroll',refreshGhost,true);window.addEventListener('resize',refreshGhost);
 window.addEventListener('blur',clear);window.addEventListener('pagehide',clear);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()});
 function providerChanged(){
  nativeReady=false;
  if(nativeAdapter&&nativeAdapter===globalThis.letterSemanticCompletion){
   try{nativeReady=provider.enabled()===true}catch{}
  }
  if(!['dictionary','general','general-shared','general-choices','word'].includes(state?.source))clear();
 }
 globalThis.letterCompletion=Object.freeze({registerProvider,providerChanged,clear,nativePredictor,nativeFallback,nativeSuffix,nativeOptions,nativeContinuation,nativeOrigin,localDelay:COMMIT_DELAY_MS});
})();
