// Lightweight inline-style phrase candidates for committed text in the
// existing textarea editor. No input-method replacement, model, network,
// clipboard, history or document mutation until an explicit acceptance.
;(()=>{
 const groups=Object.freeze({
  letter:Object.freeze([
   '烦请贵中心协助核实相关情况。','烦请贵单位协助核实相关情况。',
   '建议贵单位结合实际情况统筹安排。','请协助核实相关情况，并反馈处理意见。',
   '现就有关事项函告如下：','以上事项，烦请协助核实并反馈。',
   '敬请核实有关情况。','特此函达。','感谢贵单位的支持与配合。'
  ]),
  request:Object.freeze([
   '现将有关事项请示如下：','妥否，请批示。','是否可行，请予批示。',
   '拟请予以审议。','有关事项请予审核。'
  ]),
  report:Object.freeze([
   '现将有关情况报告如下：','下一步，拟结合实际情况持续推进。',
   '具体情况以实际核实结果为准。','以上情况，特此报告。'
  ]),
  notice:Object.freeze([
   '现将有关事项通知如下：','请相关人员提前做好相关准备。',
   '请结合实际合理安排。','感谢您的理解与配合。','具体安排以实际通知为准。'
  ])
 });
 const types=Object.freeze({'工作联系函':'letter','函':'letter','协调函':'letter','整改函':'letter','催办函':'letter','回复函':'letter',
  '请示':'request','项目请示':'request','报告':'report','工作报告':'report','专题报告':'report','通知':'notice','对外通知':'notice',
  '公告':'notice','通告':'notice','会议通知':'notice','温馨提示':'notice','整改通知书':'notice','纪要':'minutes'});
 const owns=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
 // No inferred facts, amounts, codes, URLs, identifiers or line breaks in
 // any candidate; semantic providers pass the identical output gate.
 function validSuffix(s){return typeof s==='string'&&s.length>0&&s.length<=64&&/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u.test(s)}
 // Build-generated data is schema-checked and includes only dictionary fields.
 // Parse the fixed catalogue as before, but do not allocate its prefix
 // search structures for an idle editor that has never requested a candidate.
 const catalogue=()=>(/* PROFESSIONAL_PHRASES_V1 */ null);
 let indexed=null;
 const index=()=>indexed||(indexed=letterPhraseIndex.create(groups,types,catalogue()));
 const phrases=(kind,line)=>index().find(kind,line);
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
 // A candidate remains outside the textarea value. A temporary mirror
 // follows the actual wrap geometry up to the committed caret; no document
 // content is retained by the mirror after measurement.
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
 function paintGhost(s){
  const p=attached.get(s.field);
  if(!p||!s.suffix)return;
  hideGhost();p.text.classList.remove('letterCompletionTextHidden');p.el.dataset.presentation='strip';
  const field=s.field;
  // current() already admits only end of the active logical line, including
  // a caret before a newline. Never position over existing same-line text.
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
  ensureGhost();
  const properties=['fontFamily','fontSize','fontStyle','fontWeight','fontStretch','fontVariant','fontKerning',
   'fontFeatureSettings','fontVariationSettings','letterSpacing','wordSpacing','lineHeight','textRendering'];
  for(const key of properties){mirror.style[key]=cs[key];overlay.style[key]=cs[key]}
  mirror.style.textIndent=cs.textIndent;mirror.style.width=width+'px';mirror.style.direction='ltr';
  const wrap=field.wrap!=='off';
  mirror.style.whiteSpace=wrap?'pre-wrap':'pre';
  for(const key of ['overflowWrap','wordBreak','lineBreak','hyphens','tabSize'])mirror.style[key]=cs[key];
  // A zero-width inline-block of one full line marks the insertion point,
  // while the preceding glyph Range proves it has not moved to the next
  // visual row. Measure the suggestion separately so it cannot reflow text.
  let x,y,w,mirrorScale;
  try{
   mirrorPrefix.textContent=s.value.slice(0,s.pos);
   mirrorSuffix.style.cssText='display:inline-block;width:0;height:'+line+'px;vertical-align:top;padding:0;margin:0;border:0';
   const a=mirror.getBoundingClientRect(),marker=mirrorSuffix.getBoundingClientRect(),last=mirrorPrefix.firstChild;
   if(!last||last.nodeType!==Node.TEXT_NODE)return;
   const range=document.createRange();range.setStart(last,last.length-1);range.setEnd(last,last.length);
   const glyph=range.getBoundingClientRect();
   mirrorScale=a.width/width;
   if(!Number.isFinite(mirrorScale)||mirrorScale<=0)return;
   y=(marker.top-a.top)/mirrorScale;x=(marker.left-a.left)/mirrorScale;
   // A marker that wrapped or was displaced must not paint on the next
   // visible row. Font glyph bounds may be smaller than the actual linebox.
   if(glyph.width<=0||Math.abs(glyph.right-marker.left)>1.5*mirrorScale||
      glyph.top+glyph.height/2<marker.top||glyph.top+glyph.height/2>marker.bottom)return;
   mirrorSuffix.style.cssText='position:absolute;display:inline-block;white-space:pre;width:max-content;height:'+line+'px;text-indent:0;left:0;top:0';
   mirrorSuffix.textContent=s.suffix;w=mirrorSuffix.getBoundingClientRect().width/mirrorScale;
  }finally{mirrorPrefix.textContent='';mirrorSuffix.textContent='';mirrorSuffix.style.cssText=''}
  if(![x,y,w].every(Number.isFinite)||x<0||y<0||w<=0)return;
  const visibleX=x-field.scrollLeft,visibleY=y-field.scrollTop;
  // Do not paint a wrapped or clipped candidate on top of another line;
  // the accessible strip remains available in these cases.
  if(visibleX<0||visibleY<0||visibleX+w+4>width||
     visibleY+line>field.clientHeight-topPad-bottomPad)return;
  const left=rect.left+(field.clientLeft+leftPad+visibleX)*sx,top=rect.top+(field.clientTop+topPad+visibleY)*sy;
  if(!reliableRect(field,{left,top,right:left+w*sx,bottom:top+line*sy,width:w*sx}))return;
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
  if(!(field instanceof HTMLTextAreaElement)||!['body','docBody'].includes(field.id)||
     document.activeElement!==field||composing.has(field)||document.hidden||field.disabled||field.readOnly||
     !field.isConnected||field.closest('[hidden],[inert]')||!field.getClientRects().length||
     document.body.classList.contains('reading')||typeof projectUI==='undefined')return null;
  const kind=activeKind(field);
  if(!owns(types,kind))return null;
  const pos=field.selectionStart,value=field.value;
  if(pos!==field.selectionEnd||pos<1||(pos!==value.length&&value[pos]!=='\n'))return null;
  const stamp=field.id==='body'?revision:projectUI.stamp;
  let prefix=value.slice(Math.max(0,pos-120),pos).split('\n').pop();
  if(prefix.charCodeAt(0)>=0xdc00&&prefix.charCodeAt(0)<=0xdfff)prefix=prefix.slice(1);
  if(prefix.trim().length<3&&!index().findShort(kind,prefix)&&!letterProfessionalWordCandidates.find(kind,prefix).length&&!letterOriginalOfficeCompletion.short(kind,prefix))return null;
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
  s.suffix=suffix;s.source=source;
  const admitted=[suffix,...options.filter(x=>x!==suffix&&validSuffix(x))].slice(0,5);
  let ordered=admitted;
  try{ordered=letterAdaptiveCompletion.rank(s.kind,s.prefix,source,admitted)}catch(_){}
  s.options=Object.freeze(ordered);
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
  const suggestion=phrases(s.kind,s.prefix);
  const words=letterProfessionalWordCandidates.find(s.kind,s.prefix);
  // A much longer explicit original phrase prefix is stronger evidence than
  // a trailing short dictionary hit; equal-length reviewed hits retain
  // their original priority. No model or unbounded fuzzy match.
  const originalPhrase=letterOriginalOfficeCompletion.matchPhrase(s.kind,s.prefix);
  if(originalPhrase&&originalPhrase.matchedLength>=8&&(!suggestion||(index().findMatch(s.kind,s.prefix)?.matchedLength??0)<originalPhrase.matchedLength)){
   if(originalPhrase.decision.type==='unique'){show(s,originalPhrase.decision.suffix,'dictionary');return;}showGeneral(s,originalPhrase.decision);return;
  }
  if(suggestion){
   const ranked=words.length&&index().findShort(s.kind,s.prefix)===suggestion?letterProfessionalWordCandidates.rankDouble(s.kind,s.prefix,suggestion,words):null;
   if(ranked){show(s,ranked[0],'word',ranked);return;}
   show(s,suggestion,'dictionary',words);return;
  }
  if(words.length){const ranked=letterProfessionalWordCandidates.rankDouble(s.kind,s.prefix,words[0],words)||words;show(s,ranked[0],'word',ranked);return;}
  const general=letterGeneralOfficeLexicon.resolve(s.prefix);
  if(general){showGeneral(s,general);return;}
  const original=letterOriginalOfficeCompletion.resolve(s.kind,s.prefix,letterGeneralOfficeLexicon.allowsExtension(s.prefix));
  if(original){if(original.source==='phrase'&&original.decision.type==='unique'){show(s,original.decision.suffix,'dictionary');return;}showGeneral(s,original.decision);return;}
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
   if(!ok||field.value!==expected)return false;
   const proofKind=s.kind,proofStamp=field.id==='body'?revision:projectUI.stamp;
   try{letterAdaptiveCompletion.accepted({field,kind:proofKind,prefix:s.prefix,source:s.source,options:s.options,selected:suffix,
     pos:s.pos,oldLength:s.value.length,sameContext:()=>activeKind(field)===proofKind&&
       (field.id==='body'?revision:projectUI.stamp)===proofStamp})}catch(_){};
   return true;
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
