// Inline AppKit controls are a view over a single mounted draft field. The
// field and its original listeners still own marks, preview and persistence.
;(()=>{
'use strict';
const bridge=globalThis.webkit?.messageHandlers?.letterFormFields;
if(!bridge||globalThis.letterFormFields)return;
const letter={subject:'函件主题',to:'收文单位',org:'公司名称',branch:'分公司 / 部门',agent:'发文经办人',
 receiver:'收文经办人',numberYear:'编号年份',numberMonth:'编号月份',seq:'流水号',date:'发文日期',
 signDate:'落款日期',stem:'编号前缀',body:'正文',closing:'结语',attachment:'附件名称'};
const block={trade:'专业',place:'图纸点位',drawing:'图纸名称',problem:'问题',advice:'建议',caption:'图片说明'};
const areas={name:'板块名称',range:'楼栋 / 范围',progress:'本期进度'};
const doc={title:'标题',to:'称谓 / 主送',number:'文号',date:'落款日期',issuer:'署名单位',dept:'分公司 / 部门',
 contact:'联系方式',body:'正文',closing:'结语',attachments:'附件名称',venue:'会议地点',clock:'会议时段',host:'主持人',
 recorder:'记录人',attendees:'参会人员',excused:'请假人员',theme:'会议主题',recordCode:'表单文件编号',
 effective:'表单生效时间',tableTitle:'表格标题',afterTable:'表后补充',confirmation:'确认文字',
 scope:'涉及范围',period:'时间安排',masthead:'版头文字'};
const rectificationFields={room:'楼栋与房号',phone:'收件人联系电话',basis:'依据与风险说明',actions:'整改要求',
 reply:'反馈时限',due:'完成时限',review:'资料提交与复查',late:'逾期处理',service:'送达说明',handDate:'手写日期留空线'};
const special={requestTerms:'费用及主要条件',requestDecision:'费用来源与请示事项',requestCenter:'客户服务中心',
 meetDate:'会议日期',jobDate:'统计截止日',topicName:'通知事项'};
const own=(map,key)=>Object.prototype.hasOwnProperty.call(map,key)?map[key]:null;
let enabled=true,active=null,marked=null,tab=false,frame=0,skipClick=false,intent=0;
const post=m=>bridge.postMessage(m);
function blocked(){
 return !enabled||document.hidden||marked||pending||previewSync.imePending||wordSession.busy||dispatchHub.active||
  letterGuide.active||filing.printing||globalThis.letterPeers?.summary()||globalThis.letterVault?.busy||
  document.body.matches('.reading,.pdfCapture,.preparingPrint')||
  document.documentElement.matches('.nativeBodySide,.macPaperOnly')||
  $('nativeBodyOpen')?.disabled||$('nativeDocBodyOpen')?.disabled||
  document.querySelector('dialog[open],.tplBox[open]')||
  Array.from(document.querySelectorAll('[aria-modal="true"]')).some(el=>el.getClientRects().length);
}
function writer(kind){
 try{photoDrafts.checkWriter(kind);return true}catch{return false}
}
// Never infer permission from visibility, a placeholder, or a parent label.
// In particular neither imported Word runs nor auxiliary forms qualify.
function describe(el){
 const other=projectUI.active,form=$(other?'docEditor':'entry');
 if(!el?.isConnected||el.form!==form||!form.contains(el)||el.richSource||el.list||
    /password|one-time-code|cc-/i.test(el.autocomplete)||
    !el.matches('textarea,input:not([type]),input[type=text],input[type=date],input[type=radio][name=level]')||
    el.matches(':disabled,[readonly]')||el.closest('dialog,[role=dialog],[hidden],[inert],[aria-hidden=true]')||
    !el.getClientRects().length||previewSync.composing(el))return;
 const {id,dataset:d}=el;
 let key=id,label,anchor=el;
 const kind=el.type==='radio'?'level':el.type==='date'?'date':el.tagName==='TEXTAREA'?'multiline':'text';
 if(!other){
  if(kind==='level'){
   anchor=el.closest('.priority .seg[role=radiogroup]');
   if(!anchor||!el.checked)return;
   const options=Array.from(anchor.querySelectorAll('input[type=radio][name=level]'));
   if(options.length!==3||options.some(x=>x.form!==form||x.matches(':disabled,[readonly]')||!letterTools.levels.includes(x.value)))return;
   key='level';label='紧急程度';
  }else if(id&&$(id)===el)label=own(letter,id);
  else if(!id&&el.closest('#materials .item')&&/^blocks\.\d+\.\w+$/.test(d.richPath)&&d.richPath.endsWith('.'+d.k)){
   key=d.richPath;label=own(block,d.k);
  }
 }else if(d.doc&&own(doc,d.doc)&&form.querySelector('[data-doc="'+d.doc+'"]')===el){
  key=d.doc;label=doc[key];
 }else if(/^dispatchPhoto\d+$/.test(id)&&$(id)===el&&el.closest('#dispatchPhotos .wfPhoto')&&
    d.richPath==='blocks.'+id.slice('dispatchPhoto'.length)+'.caption'){
  key=d.richPath;label='附图图注';
 }else if(id&&$(id)===el)label=own(special,id);
 else if(!id&&own(rectificationFields,d.rect)&&form.querySelector('[data-rect="'+d.rect+'"]')===el){
  key='rect.'+d.rect;label=rectificationFields[d.rect];
 }else if(!id&&/^headers\.[012]$/.test(d.richPath)&&el.closest('#columnNames')){
  key=d.richPath;label='表格列名';
 }else if(!id&&/^job\.areas\.\d+\.\w+$/.test(d.richPath)&&d.richPath.endsWith('.'+d.area)&&el.closest('#jobAreas .jobArea')){
  key=d.richPath;label=own(areas,d.area);
 }else if(!id&&/^rows\.\d+\.[12]$/.test(d.richPath)&&el.closest('#gridRows .gridLine')){
  // Column zero owns a three-column Excel paste handler; leave it in WebKit.
  key=d.richPath;label='明细表内容';
 }
 if(!label||el.onpaste&&!key.startsWith('rows.')||(kind==='date')!==['date','signDate','meetDate','jobDate'].includes(key))return;
 const limit=kind==='date'?10:kind==='level'?2:key==='topicName'?projectDocs.schema.title-2-$('topicEnd').textContent.length:
  el.maxLength>0?Math.min(50000,el.maxLength):key==='attachment'?50000:0;
 if(!Number.isInteger(limit)||limit<=0)return;
 return {el,anchor,form,kind,label,key,limit,other};
}
function valid(s,value,start,length){
 const edge=i=>Number.isSafeInteger(i)&&i>=0&&i<=value.length&&!/[\udc00-\udfff]/.test(value.charAt(i));
 return typeof value==='string'&&value.length<=s.limit&&!/[\r\0\ufffc]|[\ud800-\udfff]/u.test(value)&&
  (s.kind==='multiline'||!/[\n\v\f\u0085\u2028\u2029]/.test(value))&&Number.isSafeInteger(length)&&length>=0&&edge(start)&&edge(start+length)&&
  (s.kind!=='date'||!value||letterTools.dateOK(value))&&(s.kind!=='level'||letterTools.levels.includes(value));
}
function geometry(anchor){
 const {x,y,width:w,height:h}=anchor.getBoundingClientRect(),viewport={w:innerWidth,h:innerHeight};
 if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<8||h<8||x+w>innerWidth||y+h>innerHeight||
    (globalThis.visualViewport?.scale??1)!==1)return;
 // Test the visible interior, including sticky bars and clipped scroll panes.
 for(const dx of [4,w/2,w-4])for(const dy of [4,h/2,h-4]){
  const hit=document.elementFromPoint(x+dx,y+dy);
  if(!hit||!anchor.contains(hit))return;
 }
 return {rect:{x,y,w,h},viewport};
}
// Formatted fields keep WebKit's native editing history and mark operations.
// Never call formatUI.collect with a partial document to inspect formatting.
function styled(field){
 if(field.key==='body'&&formatUI.bodyStyled(field.other))return true;
 // The notice topic is just the middle of its actual formatted title.
 if(field.key==='topicName'&&formatUI.fieldStyled($('docTitle')))return true;
 return formatUI.fieldStyled(field.el);
}
function current(s){
 if(active!==s||s.identity!==letterIdentity||s.rev!==revision||s.stamp!==projectUI.stamp||
    s.documentKind!==projectUI.kind||blocked())return false;
 const field=describe(s.el);
 return !!field&&!styled(field)&&field.key===s.key&&field.kind===s.kind&&field.limit===s.limit&&field.anchor===s.anchor&&
  field.form===s.form&&previewSync.read(s.el)===s.value;
}
function suggest(s,suffix,alternatives,ranked){
 // Suggestions are optional. A refused hint must not reject an accepted edit.
 try{
  const message={op:'suggest',session:s.session,seq:s.seq,start:s.start,suffix};
  if(alternatives)message.alternatives=alternatives;
  if(ranked===true)message.ranked=true;
  post(message);s.offered=!!(suffix||alternatives);
 }catch{}
}
function withdraw(s,notify=true){
 if(!s)return;
 if(s.request){clearTimeout(s.request.timer);s.request.cancel?.();s.request=null}
 if(notify&&s.offered)suggest(s,'');
}
function queueHint(s,changed,length,atExistingBreak){
 const source=globalThis.letterCompletion,start=s.start,seq=s.seq;
 const body=s.key==='body'&&s.kind==='multiline';
 const title=s.key===(s.other?'title':'subject');
 if(!(body||title)||!source?.nativeOptions)return withdraw(s);
 // Count later paragraphs against the limit without passing them to the resolver.
 const room=s.limit-s.value.length;
 if(!changed||length||!start||room<=0||(start!==s.value.length&&!(body&&atExistingBreak)))return withdraw(s);
 withdraw(s,false);
 const fallback=body&&source.nativeFallback?.();
 const request=s.request={};
 const live=()=>s.request===request&&s.seq===seq&&s.start===start&&current(s)&&
  document.activeElement===s.el&&!activeSaves&&!photoDrafts.busy&&writer(s.documentKind)&&
  s.el.selectionStart===start&&s.el.selectionEnd===start&&!!geometry(s.anchor);
 request.timer=setTimeout(()=>{
  if(active!==s||s.request!==request||seq!==s.seq)return;
  let hint=null;
  try{
   if(current(s)&&s.el.selectionStart===start&&s.el.selectionEnd===start){
    // One extra unit distinguishes a 120-unit line from a truncated one.
    const tail=s.value.slice(Math.max(0,start-121),start),prefix=tail.slice(tail.lastIndexOf('\n')+1);
    hint=source.nativeContinuation?.(s.el,start,room);
    if(!hint&&prefix&&prefix.length<=120&&(body||prefix===s.value))hint=source.nativeOptions(s.el,prefix,room);
    if(!hint&&fallback&&live()){
     request.cancel=fallback(s.el,start,room,live,suffix=>{
      if(s.request===request&&active===s&&seq===s.seq)suggest(s,suffix);
     });
     // AppKit has already retired the previous seq. An empty offer here
     // would discard the new seq before its asynchronous reply arrives.
     if(request.cancel){s.offered=false;return}
    }
   }
  }catch{}
  if(s.request!==request)return;
  s.request=null;
  if(active===s&&seq===s.seq&&(hint||s.offered))suggest(s,hint?.suffix??'',hint?.alternatives,hint?.ranked);
 },source.localDelay);
}
function finish(s){
 withdraw(s);
 active=null;
 if(s.dirty)s.el.dispatchEvent(new Event('change',{bubbles:true}));
 // AppKit may already have taken first responder. Preserve the original
 // number formatter on a safe exit, including scrolling out of view.
 if(['seq','numberMonth'].includes(s.key)&&s.identity===letterIdentity&&s.rev===revision&&s.stamp===projectUI.stamp)
  s.el.dispatchEvent(new Event('blur'));
}
// Called only for a rejected host request. Do not blur, format, notify the
// host again or steal focus from the user who stayed in the ordinary field.
function release(session){
 if(!active||active.applying||session!==active.session)return false;
 withdraw(active,false);
 active=null;
 return true;
}
// Optional host notification for a marked-text start or withdrawal that
// AppKit does not mirror as an input. Never end the edit or touch its text.
function cancelHint(session,seq){
 if(!active||active.session!==session||active.seq!==seq)return false;
 withdraw(active);return true;
}
function setEnabled(value){
 if(typeof value!=='boolean'||active||marked||previewSync.imePending||
    previewSync.composing(document.activeElement))return false;
 enabled=value;tab=false;intent++;
 return true;
}
function invalidate(finalize=false){
 const s=active;
 if(!s)return;
 if(finalize===true&&!s.applying&&current(s))finish(s);
 else {withdraw(s);active=null}
 post({op:'invalidate',session:s.session});
}
function refresh(){
 frame=0;
 const s=active;
 if(!s)return;
 const pos=current(s)&&geometry(s.anchor);
 if(!pos)return invalidate(true);
 const key=JSON.stringify(pos);
 if(key!==s.position){s.position=key;post({op:'move',session:s.session,...pos})}
}
function schedule(){
 if(active&&!frame)frame=requestAnimationFrame(refresh);
}
function open(el){
 if(blocked()||activeSaves||photoDrafts.busy)return false;
 const field=describe(el);
 if(!field||styled(field))return false;
 const {anchor,kind,label,limit}=field,pos=geometry(anchor),documentKind=projectUI.kind;
 if(!pos||!writer(documentKind))return false;
 if(active?.anchor===anchor&&current(active))return true;
 invalidate(true);
 const value=el.value,text=kind==='text'||kind==='multiline';
 const start=text?el.selectionStart:0,length=text?el.selectionEnd-start:0;
 if(text&&!Number.isSafeInteger(el.selectionEnd)||!valid(field,value,start,length)||previewSync.read(el)!==value)return false;
 const session=crypto.randomUUID();
 active={...field,session,documentKind,seq:0,value,identity:letterIdentity,rev:revision,
  stamp:projectUI.stamp,position:JSON.stringify(pos),dirty:false,applying:false};
 try{globalThis.letterCompletion?.clear()}catch{}
 try{post({op:'open',session,kind,label,value,limit,start,length,...pos});return true}
 catch{active=null;return false}
}
function navigate(s,direction){
 const fields=Array.from(s.form.elements).filter(el=>el.tabIndex>=0&&describe(el));
 const index=fields.indexOf(s.el);
 if(index<0||fields.length<2)return;
 const target=fields[(index+direction+fields.length)%fields.length];
 target.focus({preventScroll:true});
 target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
 if(document.activeElement===target)open(target);
}
function apply(message){
 const s=active;
 if(!s||s.applying||message?.session!==s.session||message.seq!==s.seq+1)return false;
 const {value,start,length,action}=message;
 if(!['change','cancel','done','next','previous'].includes(action)||!valid(s,value,start,length)||
    action==='cancel'&&value!==s.value)return false;
 if(!current(s)){invalidate();return false}
 const text=s.kind==='text'||s.kind==='multiline',changed=value!==s.value;
 // A caret parked inside a bulk multiline replacement is not a line-end
 // edit. Check for an existing LF at the same offset from the end, without
 // slicing or comparing the rest of the draft.
 const atExistingBreak=value[start]==='\n'&&s.value[s.value.length-(value.length-start)]==='\n';
 s.applying=true;
 try{
  if(changed){
   // marks-ui captures the original selection here, before the replacement.
   if(text&&!s.el.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true})))return false;
   if(!current(s)){invalidate();return false}
   if(s.kind==='level'){
    const option=Array.from(s.anchor.querySelectorAll('input[type=radio][name=level]')).find(x=>x.value===value);
    if(!option)return false;
    option.checked=true;s.el=option;
   }else s.el.value=value;
  }
  if(text&&(changed||s.el.selectionStart!==start||s.el.selectionEnd!==start+length))s.el.setSelectionRange(start,start+length);
  if(changed){
   s.dirty=true;s.value=value;
   s.el.dispatchEvent(new Event('input',{bubbles:true}));
   if(s.other){
    // Topic fragments can legitimately leave the generated title unchanged.
    if(s.key!=='topicName'||projectUI.stamp!==s.stamp)s.stamp++;
   }else s.rev++;
   if(!current(s)){invalidate();return false}
  }
  s.seq=message.seq;s.start=start;
  if(action==='change'){
   schedule();
   try{queueHint(s,changed,length,atExistingBreak)}catch{}
   return true;
  }
  finish(s);
  if((action==='next'||action==='previous')&&s.identity===letterIdentity&&s.documentKind===projectUI.kind&&!blocked())
   navigate(s,action==='next'?1:-1);
  return true;
 }finally{s.applying=false}
}
// Use the browser's first click hit-test and its UTF-16 caret, never a focus
// listener on startup or an input event. An in-progress IME stays in WebKit.
document.addEventListener('compositionstart',e=>{marked=e.target;invalidate()},true);
document.addEventListener('compositionend',()=>{marked=null},true);
document.addEventListener('focusout',e=>{
 if(marked===e.target)marked=null;
 if(active?.el===e.target)withdraw(active);
},true);
globalThis.addEventListener('blur',()=>withdraw(active));
document.addEventListener('blur',e=>{
 if(active?.el===e.target&&['seq','numberMonth'].includes(active.key)&&current(active))e.stopImmediatePropagation();
},true);
document.addEventListener('focusin',e=>{
 if(active&&active.el!==e.target)invalidate(true);
 if(tab){
  tab=false;
  const token=++intent;
  queueMicrotask(()=>{if(token===intent&&document.activeElement===e.target)open(e.target)});
 }
},true);
document.addEventListener('keydown',e=>{intent++;tab=enabled&&e.isTrusted&&e.key==='Tab'&&!e.isComposing&&!marked&&!e.defaultPrevented&&!e.altKey&&!e.ctrlKey&&!e.metaKey},true);
document.addEventListener('keyup',()=>{tab=false},true);
document.addEventListener('pointerdown',()=>{intent++;tab=false;skipClick=!!marked||previewSync.imePending},true);
document.addEventListener('click',e=>{
 if(skipClick||!e.isTrusted||e.defaultPrevented||e.button!==0||e.detail>1||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
 const el=e.target;
 if(el.tagName!=='INPUT'&&el.tagName!=='TEXTAREA')return;
 if(el.type==='radio'){
  // Allow the original radio click/input to finish before recording revision.
  const identity=letterIdentity,token=++intent;
  setTimeout(()=>{if(token===intent&&identity===letterIdentity&&el.checked&&!active)open(el)},0);
 }else if(e.detail===1&&open(el)&&el.type==='date')e.preventDefault();
});
for(const type of ['beforeinput','input','change'])document.addEventListener(type,e=>{
 if(active&&!active.applying&&active.form===e.target.form)invalidate();
},true);
for(const type of ['resize','scroll']) {
 globalThis.addEventListener(type,schedule,true);
 globalThis.visualViewport?.addEventListener(type,schedule);
}
globalThis.addEventListener('storage',()=>{if(active&&!writer(active.documentKind))invalidate()});
globalThis.addEventListener('pagehide',invalidate);
document.addEventListener('visibilitychange',()=>{if(document.hidden)withdraw(active);schedule()});
document.addEventListener('selectionchange',()=>{
 const s=active;
 if(s?.request&&!s.applying&&(s.el.selectionStart!==s.start||s.el.selectionEnd!==s.start))withdraw(s);
});
document.addEventListener('keydown',e=>{
 if(active?.request&&e.key==='Escape'&&e.target===active.el)withdraw(active);
},true);
new MutationObserver(schedule).observe(document.body,{subtree:true,childList:true,attributes:true,
 attributeFilter:['class','style','hidden','open','disabled','readonly','inert','aria-hidden','aria-modal','type']});
Object.defineProperty(globalThis,'letterFormFields',{value:Object.freeze({apply,release,cancelHint,setEnabled,owns:el=>!!active&&active.el===el})});
})();
