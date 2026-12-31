// Only the Mac desktop advertises this capability. Keep the existing
// form as the single owner of formatting, preview, undo history and saving.
;(()=>{
'use strict';
const bridge=globalThis.webkit?.messageHandlers?.nativeBody;
if(!bridge||globalThis.letterNativeBody)return;
let active=null,nextID=0;
function decodeEdit(d,id,seq,source,max){
 const units=s=>typeof s==='string'&&s.length<=4096&&!/[\r\u0000]|[\ud800-\udfff]/u.test(s);
 const inside=(text,i)=>Number.isSafeInteger(i)&&i>=0&&i<=text.length&&!/[\udc00-\udfff]/.test(text.charAt(i));
 if(d?.changes!==undefined||d?.key!=='edit'||d.id!==id||d.baseRevision!==seq||d.revision!==seq+1||d.beforeLength!==source.length||
    !units(d.removed)||!units(d.inserted)||d.removed===d.inserted||!inside(source,d.location))return null;
 const end=d.location+d.removed.length;
 if(!inside(source,end)||!source.startsWith(d.removed,d.location)||
    d.length!==source.length-d.removed.length+d.inserted.length||d.length>max)return null;
 // Check selection against the three segments without cloning the whole
 // letter on every native keystroke.
 const boundary=i=>i<=d.location?inside(source,i):
  i<=d.location+d.inserted.length?inside(d.inserted,i-d.location):
  inside(source,i-d.location-d.inserted.length+end);
 if(!Number.isSafeInteger(d.start)||!Number.isSafeInteger(d.count)||d.count<0||
    !boundary(d.start)||!boundary(d.start+d.count))return null;
 return {end};
}

// Only plain text can take this fallback. All locations are relative to one
// base revision; no partial DOM update is allowed on a malformed second edit.
function decodeSparse(d,id,seq,source,max){
 if(d?.key!=='edit'||!Array.isArray(d.changes)||d.changes.length<1||d.changes.length>16||
    'inserted' in d||'removed' in d||'location' in d)return null;
 let count=0,growth=0,prior=-1;
 const pieces=[];
 for(const part of d.changes){
  if(typeof part?.inserted!=='string'||typeof part.removed!=='string')return null;
  const {location,inserted,removed}=part;
  count+=Math.max(inserted.length,removed.length);
  if(count>4096||!Number.isSafeInteger(location)||location<=prior)return null;
  const delta=inserted.length-removed.length;
  const single={id:d.id,key:d.key,revision:d.revision,baseRevision:d.baseRevision,beforeLength:d.beforeLength,
   length:source.length+delta,location,inserted,removed,start:0,count:0};
  const patch=decodeEdit(single,id,seq,source,Number.MAX_SAFE_INTEGER);
  if(!patch)return null;
  pieces.push({location,end:patch.end,inserted});
  prior=patch.end;
  growth+=delta;
 }
 if(d.length!==source.length+growth||d.length>max)return null;
 // Translate the final caret through the preceding edits without joining
 // the document, and reject a caret between a pair of UTF-16 surrogates.
 const boundary=at=>{
  if(!Number.isSafeInteger(at)||at<0||at>d.length)return false;
  let offset=0;
  for(const p of pieces){
   const begin=p.location+offset;
   if(at<begin)break;
   if(at<=begin+p.inserted.length)return !/[\udc00-\udfff]/.test(p.inserted.charAt(at-begin));
   offset+=p.inserted.length-(p.end-p.location);
  }
  return !/[\udc00-\udfff]/.test(source.charAt(at-offset));
 };
 if(!Number.isSafeInteger(d.count)||d.count<0||!boundary(d.start)||!boundary(d.start+d.count))return null;
 return {pieces,count};
}
// A paste or replace-all beyond the compact channel is bounded by the
// actual field capacity. This channel is never used for typing or stale data.
function decodeBulk(d,id,seq,source,limit){
 if(d.id!==id||d.baseRevision!==seq||d.revision!==seq+1||d.beforeLength!==source.length||
    typeof d.text!=='string'||d.length!==d.text.length||d.length>limit||d.text===source||
    Math.max(source.length,d.length)<=4096||/[\r\u0000]|[\ud800-\udfff]/u.test(d.text)||
    ['inserted','removed','changes','location'].some(k=>k in d))return null;
 const edge=i=>Number.isSafeInteger(i)&&i>=0&&i<=d.length&&!/[\udc00-\udfff]/.test(d.text.charAt(i));
 if(!Number.isSafeInteger(d.count)||d.count<0||!edge(d.start)||!edge(d.start+d.count))return null;
 return {pieces:[{location:0,end:source.length,inserted:d.text}]};
}
function editing(field,other){
 return field.isConnected&&field===$(other?'docBody':'body')&&projectUI.active===other&&
  !field.disabled&&!field.readOnly&&!field.closest('[hidden],[inert]')&&
  !document.body.classList.contains('reading')&&!document.body.classList.contains('pdfCapture')&&
  !document.body.classList.contains('preparingPrint')&&!globalThis.letterPeers?.summary();
}
function writing(kind){
 try{photoDrafts.checkWriter(kind);return true}catch{return false}
}
function current(s){
 const {field,other}=s;
 return active===s&&!s.displaced&&s.identity===letterIdentity&&s.rev===revision&&s.stamp===projectUI.stamp&&
  (!other||s.kind===projectUI.kind)&&editing(field,other)&&!formatUI.bodyStyled(other)&&
  !previewSync.imePending&&!previewSync.composing(field)&&previewSync.read(field)===s.source&&field.value===s.source;
}
function release(s){
 if(active!==s)return;
 active=null;
 s.button.disabled=false;
 if(s.sideButton)s.sideButton.disabled=false;
 if(s.side){
  document.documentElement.classList.remove('nativeBodySide');
  schedulePreviewView(true);
 }
}
// Avoid synchronous storage reads on each keystroke. A concurrent write in
// another window invalidates this session; checkWriter also runs at save/exit.
globalThis.addEventListener('storage',()=>{
 if(active&&!writing(active.kind))active.displaced=true;
});
const entries=new Map();
async function openCurrent(side=false){
 const other=projectUI.active;
 const {field,button,sideButton}=entries.get(other);
 if(active||dispatchHub.active||letterGuide.active||filing.printing||
    document.querySelector('dialog[open],.tplBox[open]'))return false;
 if(!editing(field,other)||!field.getClientRects().length){
  notify('请先打开含纯文本正文的可编辑文稿。');return false;
 }
 if(side&&(!sideButton||innerWidth<=760||document.documentElement.classList.contains('macPaperOnly'))){
  notify('当前窗口无法分栏，请改用“独立编辑”。');return false;
 }
 if(!ready(true))return false;
 if(activeSaves||globalThis.letterVault?.busy){notify('请等当前保存或恢复完成后再编辑。');return false}
 if(previewSync.imePending||previewSync.composing(field)||previewSync.read(field)!==field.value){
  notify('请先确认或取消当前输入。');return false;
 }
 if(formatUI.bodyStyled(other)){
  notify('正文有局部格式，请继续在原输入框编辑，已有格式会保留。');return false;
 }
 const source=field.value,start=field.selectionStart,count=field.selectionEnd-start;
 const kind=other?projectUI.kind:'工作联系函';
 if(!writing(kind)){notify('当前草稿的存储状态已变化，请先另存一份。');return false}
 if(other&&projectUI.get().body!==source){notify('该模板有专用正文，请继续在原输入框编辑。');return false}
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||count<0||start<0||start+count>source.length||
    /[\udc00-\udfff]/.test(source.charAt(start)+source.charAt(start+count))||source.length>field.maxLength||
    source.length>50000||/[\r\u0000]|[\ud800-\udfff]/u.test(source)){
  notify('正文超长或含不支持的字符，请继续在原输入框编辑。');return false;
 }
 const s=active={id:++nextID,identity:letterIdentity,rev:revision,stamp:projectUI.stamp,seq:0,source,field,other,button,sideButton,kind,side};
 button.disabled=true;
 if(sideButton)sideButton.disabled=true;
 const log=globalThis.letterLog?.operation?.('MAC_BODY',side?'split':'window','host');
 try{
  if(side){
   document.documentElement.classList.add('nativeBodySide');
   schedulePreviewView(true);
  }
  const ok=await bridge.postMessage({key:side?'openSide':'open',id:s.id,text:source,start,count});
  if(ok!==true)throw Error();
  if(active===s)log?.ok();else log?.cancel('changed');
  return active===s;
 }catch(_){
  if(active!==s){log?.cancel('changed');return false}
  log?.fail();
  release(s);notify('未能打开正文窗口，仍可在原输入框编辑。');return false;
 }
}
function apply(d){
 const s=active;
 if(!s||s.applying||!['edit','bulk'].includes(d?.key)||!current(s))return false;
 const log=globalThis.letterLog?.operation?.('MAC_WRITE',s.side?'split':'window','verify');
 try{
  const result=applyPatch(s,d,log);
  if(result)log?.ok();else log?.cancel('changed');
  return result;
 }catch(e){log?.fail();throw e}
}
function applyPatch(s,d,log){
 const {source,field}=s,limit=Math.min(field.maxLength,50000);
 const patch=d.key==='bulk'?decodeBulk(d,s.id,s.seq,source,limit):d.changes===undefined?decodeEdit(d,s.id,s.seq,source,limit):
  decodeSparse(d,s.id,s.seq,source,limit);
 if(!patch){log?.fail('invalid');return false}
 log?.at('write');
 // All ranges refer to the same source. Validate every part before making
 // any change, apply from right to left and notify the editor exactly once.
 const pieces=patch.pieces||[{location:d.location,end:patch.end,inserted:d.inserted}];
 const a=field.selectionStart,b=field.selectionEnd,direction=field.selectionDirection;
 s.applying=true;
 try{
  try{
   for(let i=pieces.length-1;i>=0;i--){
    const p=pieces[i];
    field.setRangeText(p.inserted,p.location,p.end,'preserve');
   }
   if(field.value.length!==d.length)throw Error();
   field.setSelectionRange(d.start,d.start+d.count);
  }catch(_){
   log?.fail('write');field.value=source;field.setSelectionRange(a,b,direction);return false;
  }
  s.source=field.value;
  // A programmatic event is not trusted input. It travels through the
  // normal preview, autosave, collaboration and revision handlers.
  field.dispatchEvent(new Event('input',{bubbles:true}));
  if(s.other)s.stamp++;else s.rev++;
  if(!current(s))return false;
  s.seq=d.revision;
  return true;
 }finally{s.applying=false}
}
// Only the confirmed revision being resolved can borrow the form's local
// context. Do not give a background model, a later timer or another editor
// ownership of this field. A sheet does not implicitly opt in to title reuse.
let resolving=null;
function contextFor(field){
 const q=resolving,s=active;
 if(!q||s!==q.session||s.field!==field||s.seq!==q.seq||s.applying||s.displaced||
    s.identity!==letterIdentity||s.rev!==revision||s.stamp!==projectUI.stamp||
    field.selectionStart!==q.start||field.selectionEnd!==q.start||
    document.hidden||activeSaves||photoDrafts.busy||globalThis.letterVault?.busy||
    previewSync.imePending||previewSync.composing(field))return null;
 return q.context;
}
// Keep the original boolean API for older hosts. Exactly one ordinary
// apply, including one input event. A missing or bad offer cannot undo it.
function hintReceipt(session,seq,action,metrics){
 if(active?.id===session)globalThis.letterCompletionLog?.received(active,seq,action,metrics);
}
function applyWithOffer(d,choices=false){
 const ok=apply(d);
 if(!ok)return ok;
 let trace;
 try{
  const s=active,engine=globalThis.letterCompletion,form=globalThis.letterFormFields;
  if(!s||!engine||!form||resolving||s.id!==d.id||s.seq!==d.revision||d.key!=='edit'||
     d.changes!==undefined||!d.inserted||d.inserted.length>64||d.inserted.includes('\n')||
     d.count||d.start!==d.location+d.inserted.length)return ok;
  const {field}=s,start=d.start,room=Math.min(field.maxLength,50000)-s.source.length;
  if(room<=0||(start!==s.source.length&&s.source[start]!=='\n'))return ok;
  trace=globalThis.letterCompletionLog?.begin(s.side?'split':'window');
  trace?.request();
  const began=trace?.elapsed();
  const context=Object.freeze({kind:s.kind,title:false,heading:''});
  resolving={session:s,seq:s.seq,start,context};
  try{
   if(form.contextFor?.(field)!==context||!form.owns?.(field)){trace?.end('CP_FILTER','guard');return ok}
   trace?.step('CP_CONTEXT',undefined,undefined,trace.elapsed()-began);
   const routed=trace?.elapsed();
   let hint=engine.nativeContinuation?.(field,start,room);
   if(!hint){
    const prefix=s.source.slice(Math.max(0,start-121),start).split('\n').at(-1);
    if(prefix&&prefix.length<=120)hint=engine.nativeOptions?.(field,prefix,room);
   }
   if(hint?.complete){trace?.end('CP_FILTER','complete');return ok}
   const prediction=choices===true&&engine.nativePredictor?.()?.(field,start);
   const elapsed=trace&&trace.elapsed()-routed;
   trace?.route(!hint&&prediction?'prediction':engine.nativeOrigin?.(hint)||'rule',elapsed);
   if(!hint&&!prediction){trace?.end('CP_FILTER','empty');return ok}
   if(hint)trace?.step('CP_GENERATE',undefined,hint.alternatives?.length||1,elapsed);
   // Older editors can display only the primary suffix or a shared prefix.
   // A choices-capable editor can also show a list with no default insertion.
   const {suffix,alternatives,ranked}=hint||{suffix:''};
   const fits=x=>letterCompletionPolicy.validSuffix(x)&&x.length<=room;
   const listOnly=choices===true&&suffix===''&&alternatives!==undefined;
   if(!listOnly&&!fits(suffix)&&!(prediction&&!hint)){trace?.end('CP_FILTER','invalid');return ok}
   const response={session:String(s.id),seq:s.seq,start,suffix};
   if(prediction)response.prediction=prediction;
   if(alternatives!==undefined){
    if(!Array.isArray(alternatives)||alternatives.length<2||alternatives.length>5||
       !alternatives.every(fits)||new Set(alternatives).size!==alternatives.length||
       !(ranked===undefined?alternatives.every(x=>x.startsWith(suffix)):ranked===true&&alternatives[0]===suffix)){trace?.end('CP_FILTER','invalid');return ok}
    if(choices===true){
     response.alternatives=alternatives.slice();
     if(ranked===true)response.ranked=true;
     if(listOnly&&hint.exploratory===true&&form.experimentEnabled?.()===true)response.previewChoices=true;
    }
   }else if(ranked!==undefined){trace?.end('CP_FILTER','invalid');return ok}
   if(contextFor(field)!==context||!current(s)){trace?.late();return ok}
   globalThis.letterCompletionLog?.offered(s,s.seq,trace,response,alternatives?.length||(suffix?1:0));
   return [true,response];
  }finally{resolving=null}
 }catch{trace?.end('CP_FAULT','error');return ok}
}
// Keep the TextKit session and its undo stack. The caller waits for every
// delta before requesting the same preflight as a main-window PDF.
async function preparePDF(id,seq){
 const s=active,button=$('printPdf');
 const valid=()=>s&&s.id===id&&s.seq===seq&&!s.applying&&current(s)&&writing(s.kind);
 if(!valid()||!button||button.disabled||filing.printing||!globalThis.webkit?.messageHandlers?.printDoc)return false;
 let log;
 try{
  const title=await button.onclick(null,true,scope=>{log=scope});
  if(typeof title!=='string'||!filing.printing)return false;
  if(!valid()||filing.printChanged){filing.finishPDF(false);return false}
  log?.ok('requested');log=null;
  return title;
 }finally{log?.cancel('changed')}
}
function finish(id,seq,start,count){
 const s=active;
 if(!s||s.applying||id!==s.id||seq!==s.seq||!current(s)||!writing(s.kind))return false;
 const {field}=s;
 const boundary=i=>Number.isSafeInteger(i)&&i>=0&&i<=s.source.length&&!/[\udc00-\udfff]/.test(s.source.charAt(i));
 if(!Number.isSafeInteger(count)||count<0||!boundary(start)||!boundary(start+count))return false;
 field.setSelectionRange(start,start+count);
 release(s);
 field.focus({preventScroll:true});
 return true;
}
function detach(id){
 if(!active||active.applying||active.id!==id)return false;
 release(active);return true;
}
for(const other of [false,true]){
 const field=$(other?'docBody':'body'),button=document.createElement('button');
 button.type='button';
 button.className='link';
 button.id=other?'nativeDocBodyOpen':'nativeBodyOpen';
 button.textContent='独立编辑';
 button.title='在独立窗口编辑纯文本正文（⌥⌘E），预览和草稿同步更新';
 button.setAttribute('aria-keyshortcuts','Alt+Meta+E');
 button.addEventListener('mousedown',e=>{if(previewSync.imePending)e.preventDefault()});
 button.addEventListener('click',()=>projectUI.active===other&&openCurrent());
 // Completion panels may also be inserted immediately after the textarea.
 const counter=$(other?'docCount':'count');
 let sideButton=null;
 if(document.documentElement?.classList.contains('macOffice')&&globalThis.webkit.messageHandlers.letterDesktop){
  sideButton=document.createElement('button');
  sideButton.type='button';
  sideButton.className='link nativeSideButton';
  sideButton.id=other?'nativeDocBodySide':'nativeBodySide';
  sideButton.textContent='分栏编辑';
  sideButton.title='左侧原生输入，右侧查看排版（⇧⌥⌘E）';
  sideButton.setAttribute('aria-keyshortcuts','Shift+Alt+Meta+E');
  sideButton.addEventListener('mousedown',e=>{if(previewSync.imePending)e.preventDefault()});
  sideButton.addEventListener('click',()=>projectUI.active===other&&openCurrent(true));
  const modes=document.createElement('span');
  modes.className='nativeBodyModes';
  modes.append(sideButton,button);
  counter.before(modes);
 }else counter.before(button);
 entries.set(other,{field,button,sideButton});
}
Object.defineProperty(globalThis,'letterNativeBody',{value:Object.freeze({openCurrent,apply,applyWithOffer,contextFor,preparePDF,finish,detach,hintReceipt})});
})();
