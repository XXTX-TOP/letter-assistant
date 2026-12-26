// Opt-in Mac editor only. The normal build contains neither the control
// nor this receiver. Reuse the tested TextKit delta contract from f790ae76.
;(()=>{
'use strict';
const bridge=globalThis.webkit?.messageHandlers?.nativeBody;
if(!bridge||globalThis.letterNativeBody)return;
const field=$('body'),button=document.createElement('button');
button.type='button';
button.className='link';
button.id='nativeBodyOpen';
button.textContent='原生编辑（试用）';
button.title='在 Mac 原生输入框中编辑纯文本正文，预览和草稿随确认的文字更新';
field.nextElementSibling.insertBefore(button,$('count'));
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
function current(s){
 return active===s&&s.identity===letterIdentity&&s.rev===revision&&s.stamp===projectUI.stamp&&
  field.isConnected&&$('body')===field&&!field.disabled&&!field.readOnly&&!projectUI.active&&
  !document.body.classList.contains('reading')&&!previewSync.composing(field)&&
  previewSync.read(field)===s.source&&field.value===s.source;
}
function release(s){
 if(active===s){active=null;button.disabled=false}
}
async function open(){
 if(active||!ready(true)||activeSaves||projectUI.active||pending||
    document.body.classList.contains('reading')||field.readOnly||field.disabled)return;
 if(previewSync.composing(field)||previewSync.read(field)!==field.value){
  notify('请先确认或取消当前输入。');return;
 }
 if(getDraft().marks?.body?.length){
  notify('正文有局部格式，请继续在原输入框编辑，已有格式会保留。');return;
 }
 const source=field.value,start=field.selectionStart,count=field.selectionEnd-start;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||count<0||start<0||start+count>source.length||
    /[\udc00-\udfff]/.test(source.charAt(start)+source.charAt(start+count))||source.length>field.maxLength||/[\r\u0000]|[\ud800-\udfff]/u.test(source)){
  notify('正文超长或含不支持的字符，请继续在原输入框编辑。');return;
 }
 const s=active={id:++nextID,identity:letterIdentity,rev:revision,stamp:projectUI.stamp,seq:0,source};
 button.disabled=true;
 try{
  const ok=await bridge.postMessage({key:'open',id:s.id,text:source,start,count});
  if(ok!==true)throw Error();
 }catch(_){
  if(active!==s)return;
  release(s);notify('原生编辑窗口未打开，仍可在原输入框编辑。');
 }
}
function apply(d){
 const s=active;
 if(!s||s.applying||!['edit','bulk'].includes(d?.key)||!current(s))return false;
 const source=s.source,limit=field.maxLength;
 const patch=d.key==='bulk'?decodeBulk(d,s.id,s.seq,source,limit):d.changes===undefined?decodeEdit(d,s.id,s.seq,source,limit):
  decodeSparse(d,s.id,s.seq,source,limit);
 if(!patch)return false;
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
   field.value=source;field.setSelectionRange(a,b,direction);return false;
  }
  s.source=field.value;
  // A programmatic event is not trusted input. It travels through the
  // normal preview, autosave, collaboration and revision handlers.
  field.dispatchEvent(new Event('input',{bubbles:true}));
  s.rev++;
  if(!current(s))return false;
  s.seq=d.revision;
  return true;
 }finally{s.applying=false}
}
function finish(id,seq,start,count){
 const s=active;
 if(!s||s.applying||id!==s.id||seq!==s.seq||!current(s))return false;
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
button.addEventListener('click',open);
Object.defineProperty(globalThis,'letterNativeBody',{value:Object.freeze({apply,finish,detach})});
})();
