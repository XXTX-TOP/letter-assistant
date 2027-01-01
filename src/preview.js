const $=id=>document.getElementById(id);
const ids=Object.keys(defaults()),KEY='bfwy.letter.draft.1';
let blocks=[],scale=0,flashTimeout,storeTimer,revision=0,pending=0;
// One pending frame per editor, always showing the latest values. Repeated
// input must not postpone the fallback when WebKit delays a frame.
function createLivePreview(){
 let pending=null,generation=0,advanced=null;
 const seen=new WeakMap(),markedBody=new WeakMap();
 function cancel(){
  globalThis.letterTrace?.cancel();unschedule();
  if(advanced){cancelAnimationFrame(advanced.frame);advanced=null}
 }
 function retireInput(ticket){
  if(ticket.insertTimer!=null){
   clearTimeout(ticket.insertTimer);ticket.insertTimer=null;
  }
  if(ticket.tail){
   document.removeEventListener('input',ticket.tail);ticket.tail=null;
  }
  if(!ticket.bubble)return;
  window.removeEventListener('input',ticket.bubble);
  ticket.bubble=null;
 }
 function unschedule(){
  if(!pending)return;
  retireInput(pending);
  if(pending!==advanced)cancelAnimationFrame(pending.frame);
  clearTimeout(pending.timer);pending=null;
 }
 function flush(ticket=pending){
  if(!ticket||pending!==ticket)return;
  unschedule();
  if(!document.body.classList.contains('reading'))ticket.paint(ticket.target);
 }
 // Limit early updates to the two actual Mac body editors. Form tables,
 // headers and other structured fields keep their own commit semantics.
 const isBody=el=>el?.id==='body'||el?.id==='docBody';
 const nativeBody=el=>isBody(el)&&!!window.webkit?.messageHandlers?.letterDesktop;
 function promptInput(e){
  const field=e?.target;
  if(e?.type!=='input'||e.isComposing||!nativeBody(field)||markedBody.get(field)===generation)return false;
  if(e.inputType==='insertText')return e.isTrusted===true&&e.data?.length<=2;
  if(!e.inputType&&globalThis.letterFormFields?.confirmedTail?.(e))return true;
  // Corrections, deletions and change/input repair can arrive without
  // insertText metadata. Prove a small edit against the last painted body
  // before advancing it. This hint changes scheduling only, never trust,
  // saving, or the layout checks. Avoid asking WebKit to resolve a caret.
  if(field.id!=='body'||!bodyPlan?.plainKey)return false;
  if(e.inputType&&(!e.isTrusted||!['deleteContentBackward','deleteContentForward','insertReplacementText'].includes(e.inputType)))return false;
  const prior=bodyPlan.source;
  // A bulk value write (including change-event recovery) has no editing
  // metadata. On long bodies the early timer contends with WebKit's field
  // layout. Leave the ordinary frame + timeout in charge and avoid scanning
  // the field here. The compositionend callback advances a final commit.
  if(!e.inputType&&prior.length>=2048)return false;
  const next=field.value;
  if(prior===next||Math.abs(next.length-prior.length)>2)return false;
  const limit=Math.min(next.length,prior.length);
  let i=0;
  while(i<limit&&prior.charCodeAt(i)===next.charCodeAt(i))i++;
  const shared=Math.max(0,Math.max(next.length,prior.length)-i-2);
  return (!shared||prior.endsWith(next.slice(-shared)))&&
   !/[\r\n]/.test(prior.slice(i,prior.length-shared)+next.slice(i,next.length-shared));
 }
 function advance(ticket){
  if(advanced||pending!==ticket)return;
  advanced=ticket;
  flush(ticket);
 }
 // Let a committed browser edit reach the current paint. Never advance a
 // scripted value write: rebuilding the entire textarea can consume a frame.
 // A second edit, document replacement or composition retires the hint.
 // Neither the frame nor its existing 64 ms deadline moves.
 function offerInsertion(ticket,event){
  const field=event?.target;
  if(field?.id!=='body'||nativeBody(field)||event.type!=='input'||event.isTrusted!==true||
     event.inputType!=='insertText'||event.isComposing||draftIME||active(field)||markedBody.get(field)===generation||
     !event.data||event.data.length>2||/[\r\n]/.test(event.data)||!bodyPlan?.plainKey||
     document.activeElement!==field||document.hidden)return;
  const prior=bodyPlan.source.length;
  if(prior>=2048){
   // Long letters get only the post-completion checkpoint, no eager timer.
   // Accept insertion or equal-length overtyping on a short line. This is
   // a scheduling hint: render still proves the entire prefix and suffix,
   // measures the real glyphs and may fall back to full pagination.
   if(!event.bubbles||typeof queueMicrotask!=='function')return;
   const text=field.value,end=field.selectionEnd,delta=text.length-prior;
   if((delta!==0&&delta!==event.data.length)||field.selectionStart!==end||
      end<event.data.length||text.slice(end-event.data.length,end)!==event.data)return;
   const start=Math.max(0,end-769),fragment=text.slice(start,end+769);
   const left=fragment.lastIndexOf('\n',end-start-1)+1,right=fragment.indexOf('\n',end-start);
   if((right<0?fragment.length:right)-left>768)return;
   ticket.longInsert=true;
   return;
  }
  if(field.value.length!==prior+event.data.length)return;
  ticket.insertTimer=setTimeout(()=>{
   if(ticket.insertTimer==null)return;
   ticket.insertTimer=null;
   if(field.isConnected&&document.activeElement===field&&!document.hidden&&!draftIME&&
      !active(field)&&markedBody.get(field)!==generation)advance(ticket);
  },0);
 }
 function atWindow(ticket,event){
  const field=event.target;
  ticket.bubble=e=>{
   if(e!==event)return;
   queueMicrotask(()=>{
    if(ticket.bubble&&pending===ticket&&field.isConnected&&document.activeElement===field&&
       !document.hidden&&!draftIME&&!active(field)&&markedBody.get(field)!==generation)advance(ticket);
   });
  };
  window.addEventListener('input',ticket.bubble);
 }
 function request(paint,target,prompt=false,event=null){
  if(pending){
   retireInput(pending);
   pending.target=target;pending.paint=paint;return;
  }
  const ticket=pending={paint,target};
  // Give a small committed Mac edit a chance to reach the next paint
  // instead of waiting for that frame to start. Preserve both fallbacks.
  // After an early paint, the outstanding frame only reopens the budget.
  // Subsequent input coalesces under the ordinary frame / 64 ms schedule.
  const early=prompt&&!advanced;
  ticket.frame=requestAnimationFrame(()=>{
   if(advanced===ticket)advanced=null;else flush(ticket);
  });
  ticket.timer=setTimeout(()=>early?advance(ticket):flush(ticket),early?0:64);
  if(!advanced&&!prompt&&target==='body'){
   offerInsertion(ticket,event);
   // An already due frame may run before a zero-delay timer. Register at
   // the tail of the document phase so completion's window checkpoint has
   // priority. A stopped event, IME start or replacement retires both hooks.
   if((ticket.insertTimer!=null||ticket.longInsert)&&event.bubbles&&typeof queueMicrotask==='function'){
    ticket.tail=e=>{
     if(e!==event||pending!==ticket||!ticket.tail)return;
     document.removeEventListener('input',ticket.tail);ticket.tail=null;
     atWindow(ticket,event);
    };
    document.addEventListener('input',ticket.tail);
   }
   return;
  }
  // The native control already owns the input. Keep its direct checkpoint.
  if(!early||target!=='body'||event?.target?.id!=='body'||event.inputType!=='insertText'||!event.data||
     !promptInput(event)||/[\r\n]/.test(event.data)||typeof queueMicrotask!=='function')return;
  atWindow(ticket,event);
 }
 // The native control owns the marked text. Keep a single committed string
 // for queued paints, autosaves and other reads, including selection replacement.
 // The editor's formatting listener runs above both forms. Share this
 // session without cancelling the control's own input or undo events.
 const guarded=el=>isBody(el)||el.id==='subject'||el.id==='docTitle';
 let draftIME=null;
 // A switch reuses the same textarea. Track the originating composition
 // independently of focus, which can already belong to the next draft.
 const sessions=new WeakMap();
 function observed(el){
  const value=el.value,session=sessions.get(el);
  // Observe both restores (including a delayed draft) and ordinary edits.
  // Keep the change-event repair baseline in seen independent of reads.
  if(session&&session.start!==generation){
   session.clean=value;session.owner=generation;
  }
  return value;
 }
 const read=el=>draftIME?.el===el?draftIME.value:observed(el);
 document.addEventListener('compositionstart',({target:el})=>{
  if(guarded(el))draftIME={el,value:el.value,first:true,ended:false};
 });
 // Printing can arrive after compositionend but before its final input or
 // the deferred repair. Only take a replacement already present at the
 // caret, with both sides unchanged. Never publish preedit text.
 function preparePrint(){
  if(!draftIME?.ended||!draftIME.data)return;
  const {el,value:old,data,repair}=draftIME,session=sessions.get(el);
  if(session?.start!==generation||!el.isConnected)return;
  const value=el.value,end=el.selectionEnd,start=end-data.length;
  if(value===old||start<0||value.slice(start,end)!==data)return;
  const left=value.slice(0,start),right=value.slice(end);
  if(left.length+right.length>old.length||!old.startsWith(left)||!old.endsWith(right))return;
  if(repair()===value)session.printed=seen.get(el);
 }
 function held(e){
  const session=sessions.get(e.target);
  if(session&&session.start!==generation&&(e.type==='compositionend'||e.isComposing||
   ['insertFromComposition','insertCompositionText','deleteCompositionText','deleteByComposition'].includes(e.inputType))){
   if(e.type!=='beforeinput'&&session.owner===generation&&e.target.value!==session.clean)e.target.value=session.clean;
   return true;
  }
  // Ignore only the same edit echoed before the deferred repair. A new
  // edit, history event, refocus or document change invalidates the echo.
  if(session?.printed&&e.type==='input'){
   if(session.start===generation&&session.printed===seen.get(e.target)&&
    !e.isComposing&&e.inputType!=='historyUndo'&&e.inputType!=='historyRedo'&&
    e.target.value===session.printed.value)return true;
   delete session.printed;
  }
  if(e.type==='compositionend'||!draftIME||e.target!==draftIME.el)return false;
  // Preserve the original selection for styled replacements.
  if(e.type==='beforeinput'){
   const first=draftIME.first;draftIME.first=false;
   return !first;
  }
  // A committed history event can precede compositionend. Do not let
  // blur roll it back. A cancelled beforeinput alone changes nothing.
  const history=e.type==='input'&&!e.isComposing&&(e.inputType==='historyUndo'||e.inputType==='historyRedo');
  if(!draftIME.ended&&!history)return true;
  if(e.type==='input'){
   // A cancellation can be followed by a redundant native input.
   if(!history&&e.target.value===draftIME.value)return true;
   draftIME=null;
  }
  return false;
 }
 function reset(){draftIME=null;generation++;cancel();globalThis.letterLog?.newDocument()}
 function bind(root,selector){
  // Some input methods commit the final characters on compositionend without
  // a final input event. Go through the ordinary edit path once, preserving
  // marks and draft revision handling. Never use an old field after a switch.
  const accepts=el=>el.matches?.(selector);
  // Keep the final edit tied to this field until its input arrives or the
  // edit session ends. A new focus/composition must not replace its baseline.
  const endings=new WeakMap();
  function remember(e){
   const {target:el,type}=e;
   if(!accepts(el)||type==='input'&&held(e))return;
   if(type!=='input')endings.get(el)?.();
   if(type==='compositionstart'){
    if(pending?.insertTimer!=null||pending?.longInsert)retireInput(pending);
    endings.delete(el);
    if(guarded(el))sessions.set(el,{start:generation});
    if(nativeBody(el))markedBody.set(el,generation);
   }
   seen.set(el,{value:observed(el),generation});
  }
  function finish(e){
   const {target:el,type}=e;
   if(!accepts(el)||held(e))return;
   const before=seen.get(el);
   if(before&&before.generation!==generation)return;
   if(type==='compositionend'){
    markedBody.delete(el);
    if(draftIME?.el===el)Object.assign(draftIME,{ended:true,data:e.data,repair});
   }
   const epoch=generation;
   // WebKit may deliver the final edit as a composing input before it
   // confirms the text. Reuse the existing compositionend callback, even
   // when there is no missing input to dispatch. Never commit twice.
   const bodyEnd=type==='compositionend'&&guarded(el);
   const final=bodyEnd&&nativeBody(el)?el.value:null;
   function repair(){
    if(epoch!==generation||!el.isConnected||document.body.classList.contains('reading'))return;
    if(draftIME?.el===el&&draftIME.ended)draftIME=null;
    const value=el.value;
    if(seen.get(el)?.value!==value)el.dispatchEvent(new Event('input',{bubbles:true}));
    return value;
   }
   function commit(){
    if(bodyEnd){
     if(endings.get(el)!==repair)return;
     endings.delete(el);
     const session=sessions.get(el);
     if(session?.printed)delete session.printed;
    }
    const value=repair();
    if(final!==null&&final===value&&pending?.target===el.id)advance(pending);
   }
   if(type==='compositionend'){
    if(bodyEnd)endings.set(el,repair);
    setTimeout(commit,0);
   }else repair();
  }
  for(const type of ['focusin','compositionstart','input'])root.addEventListener(type,remember,true);
  // Expose the revision to the save guard without laying out on blur.
  // Keep the timer for hosts that update the value after compositionend.
  root.addEventListener('focusout',({target:el})=>{
   markedBody.delete(el);
   if(draftIME?.el===el&&!draftIME.ended){
    // Blur can abandon a marked replacement without compositionend.
    const value=draftIME.value;
    draftIME=null;
    if(el.value!==value)el.value=value;
   }
   endings.get(el)?.();
  },true);
  for(const type of ['change','compositionend'])root.addEventListener(type,finish,true);
 }
 // Structured fields own their normalization and compare against the model.
 // Chromium/WebKit need real composition listeners, not oncomposition* expandos.
 const editors=new WeakMap(),composing=new WeakMap();
 const active=el=>composing.get(el)===generation;
 function field(el,commit){
  const bound=editors.has(el);
  editors.set(el,commit);
  if(bound)return;
  el.addEventListener('compositionstart',()=>composing.set(el,generation));
  el.addEventListener('compositionend',e=>{
   const epoch=composing.get(el);
   composing.delete(el);
   if(epoch===generation&&el.isConnected)editors.get(el)(e);
  });
  el.oninput=el.onchange=e=>{
   if(e?.isComposing){if(!composing.has(el))composing.set(el,generation);return}
   if(!active(el)&&el.isConnected)editors.get(el)(e);
  };
 }
 return {request,cancel,reset,flush,preparePrint,bind,field,read,held,promptInput,composing:active,get imePending(){return !!draftIME}};
}
const previewSync=createLivePreview();
function showPendingDraft(){
 globalThis.letterPersonal?.queueReview();
 // The native sidebar observes this node. Repeated assignments replace
 // its text node and wake the bridge on every edit in an unsaved burst.
 if(!$('report').hidden)$('report').hidden=true;
 const manual=globalThis.letterPersonal?.enabled('save')===false;
 const status=$('state'),pending=manual?'自动保存已关闭 · 请手动保存草稿':'正在暂存…';
 if(status.textContent!==pending&&!globalThis.letterAppLocale?.hasStatus?.(status,pending))status.textContent=pending;
}
function notify(s,notice){
 const flash=$('flash');
 flash.textContent=s;flash.hidden=false;
 if(notice?.opened)globalThis.letterAppLocale?.draftNotice?.(flash.firstChild,notice);
 globalThis.letterFormFields?.placeNotice?.();
 clearTimeout(flashTimeout);flashTimeout=setTimeout(()=>flash.hidden=true,4300);
}
function getDraft(){
 // Read the live selection after clicks and restores without enumerating a
 // RadioNodeList on every keystroke. Keep the search inside the editor form.
 const form=$('entry');
 const level=(form?.querySelector?.('[name=level]:checked')||document.querySelector('[name=level]:checked')).value;
 const d={version:1,embed:$('embed').checked,level,sync:$('sync').checked,blocks};
 for(const k of ids)d[k]=previewSync.read($(k));
 return formatUI.collect(d,false);
}
const model=()=>letterModel(getDraft());
const officeGrid=col.reduce((total,value)=>total+value,0);
function head(m){
 const boxes=levels.map(l=>'<i>'+(m.level===l?'☑':'□')+'</i>'+l).join(' ');
 return `<div class="headrule"><img alt="北方物业" src="${vectorData('color')}"></div><div class="lettername">工作联系函</div>
 <div class="code"><span>文件编号:<span class="n">${esc(m.no)}</span></span><span>紧急程度：${boxes}</span><span>发文时间${m.stamp}</span></div>
 <table class="offices" style="width:${officeGrid/20}pt;margin-left:${(m.geo.width-officeGrid)/40}pt"><colgroup>${col.map(n=>'<col style="width:'+n*100/officeGrid+'%">').join('')}</colgroup>${m.rows.map((row,i)=>'<tr>'+row.map((s,j)=>'<td>'+s.split('\n').map((t,k)=>textMarks.html(t,m.rich?.rows[i][j][k],esc)).join('<br>')+'</td>').join('')+'</tr>').join('')}</table>
 <div class="subject${m.marks?.subject?' richTitle':''}">${m.subject?m.subjectLines.map((s,i)=>m.marks?.subject?textMarks.subject(s,m.rich.title[i],esc):esc(s)).join('<br>'):'主题：<span class="dim">关于……的函</span>'}</div><div class="greeting">${textMarks.html(m.greeting,m.rich?.greeting,esc)}</div>`;
}
// A draft reload can replace every picture object while keeping the originals.
// Share both the backing Blob and in-flight work by the exact image URL.
const photoURLs=new Map(),photoSources=new Map(),thumbnailJobs=new Map(),thumbnailQueue=[];
let thumbnails=Promise.resolve(),usingOriginals=false,finishThumbnails,activeThumbnails=0,exclusiveThumbnail=false;
let thumbnailScheduled=false;
function photoSource(url){
 return photoSources.get(url)?.source||thumbnailJobs.get(url)?.source||
  new Blob([from64(url)],{type:url.startsWith('data:image/png;')?'image/png':'image/jpeg'});
}
function dropPhoto(pic,entry){
 photoURLs.delete(pic);
 if(--entry.refs)return;
 photoSources.delete(entry.url);
 URL.revokeObjectURL(entry.original);
 if(entry.small)URL.revokeObjectURL(entry.small);
 // An ongoing decode may still serve a reopened draft. Do not retain a
 // queued original after its last consumer has gone away.
 const job=thumbnailJobs.get(entry.url),at=thumbnailQueue.indexOf(job);
 if(at>=0){thumbnailQueue.splice(at,1);thumbnailJobs.delete(entry.url)}
 // Allow synchronous draft replacement to re-adopt the same original.
 else if(job?.abort)Promise.resolve().then(()=>{if(!liveThumbnail(job))job.abort?.()});
}
function liveThumbnail(job){
 return thumbnailJobs.get(job.url)===job&&photoSources.get(job.url)?.source===job.source;
}
async function nativeThumbnail(job){
 const {bridge,source,url,pair}=job,type=source.type,png=type==='image/png';
 // Reuse the Blob already held for print and export. Only one bounded binary
 // block is in flight. The final response is a Blob, never a public image URL.
 if(source.size>=65536&&typeof source.arrayBuffer==='function'&&typeof fetch==='function'){
  let id='',complete=false;
  const controller=typeof AbortController==='function'?new AbortController():null;
  job.abort=()=>controller?.abort();
  try{
   const ticket=await bridge.postMessage({op:'begin',size:source.size,png,compact:pair});
   if(ticket?.paused)return {};
   if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(ticket?.id))throw Error();
   id=ticket.id;
   const chunk=ticket.chunk;
   if(!Number.isInteger(chunk)||chunk<1024||chunk>1024*1024)throw Error();
   for(let at=0,index=0;at<source.size;at+=chunk,index++){
    if(!liveThumbnail(job))return {};
    const end=Math.min(source.size,at+chunk),bytes=await source.slice(at,end).arrayBuffer();
    if(!liveThumbnail(job))return {};
    const result=await fetch('letterfont://local/thumbnail/'+id+'/'+index,{
     method:'POST',body:bytes,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller?.signal
    });
    if(!result.ok)throw Error();
    if(end===source.size){
     const blob=await result.blob();
     if(!blob.size||blob.type!==type)throw Error();
     complete=true;
     return {blob,backend:result.headers.get('X-Photo-Backend')||'native'};
    }
    if(await result.text()!==String(end))throw Error();
   }
  }catch(_){
   // Older WebKit can drop a custom-scheme POST body. A preview has no
   // persistent side effect, so it is safe to retry with the previous bridge.
  }finally{
   job.abort=null;
   if(id&&!complete)try{await bridge.postMessage({op:'cancel',id})}catch(_){}
  }
 }
 if(!liveThumbnail(job))return {};
 const answer=await bridge.postMessage({content:url.slice(url.indexOf(',')+1),png,compact:pair});
 if(!liveThumbnail(job)||answer?.paused)return {};
 return {blob:new Blob([from64(answer.content)],{type}),backend:answer.backend};
}
async function makeThumbnail(job){
 const {url,source,w,h,bridge}=job,type=source.type;
 let blob,backend,retry=false;
 try{
  if(bridge){
   ({blob,backend}=await nativeThumbnail(job));
  }else if(typeof createImageBitmap==='function'){
   const ratio=1152/Math.max(w,h);
   const width=Math.max(1,Math.round(w*ratio)),height=Math.max(1,Math.round(h*ratio));
   const image=await createImageBitmap(source,{resizeWidth:width,resizeHeight:height,resizeQuality:'high'});
   let canvas;
   try{
    try{
     if(!liveThumbnail(job))return;
     canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
     canvas.getContext('2d').drawImage(image,0,0,width,height);
    }finally{image.close()}
    // The canvas owns its pixels now. Release the decoder before encoding.
    blob=await new Promise(resolve=>canvas.toBlob(resolve,type,.84));
    backend='bitmap';
   }finally{if(canvas)canvas.width=canvas.height=1}
  }
  const entry=photoSources.get(url);
  if(!blob?.size||!entry?.refs||!liveThumbnail(job)||entry.small)return;
  entry.small=URL.createObjectURL(blob);entry.backend=backend;
  if(!usingOriginals)for(const img of document.images)if(img.src===entry.original)img.src=entry.small;
 }catch(_){
  // Even when both native requests fail, bitmap decodes stay serial.
  retry=bridge&&liveThumbnail(job);
 }finally{
  activeThumbnails--;exclusiveThumbnail=false;
  if(retry){job.bridge=null;job.pair=false;thumbnailQueue.unshift(job)}
  else if(thumbnailJobs.get(url)===job)thumbnailJobs.delete(url);
  drainThumbnails();
 }
}
function drainThumbnails(){
 while(thumbnailQueue.length&&!exclusiveThumbnail&&activeThumbnails<2){
  if(activeThumbnails&&!thumbnailQueue[0].pair)break;
  const job=thumbnailQueue.shift();
  activeThumbnails++;exclusiveThumbnail=!job.pair;
  makeThumbnail(job);
 }
 if(!activeThumbnails&&finishThumbnails){finishThumbnails();finishThumbnails=null}
}
function photoURL(pic){
 let entry=photoURLs.get(pic);
 if(entry&&entry.url!==pic.url){dropPhoto(pic,entry);entry=null}
 if(!entry){
  const {url,w,h}=pic;
  entry=photoSources.get(url);
  if(!entry){
   const source=photoSource(url);
   entry={url,source,refs:0,original:URL.createObjectURL(source),small:'',backend:''};
   photoSources.set(url,entry);
  }
  entry.refs++;photoURLs.set(pic,entry);
  if(Math.max(w,h)>2048&&!entry.small&&!thumbnailJobs.has(url)){
   const source=entry.source,bridge=source.size<=9*1024*1024&&window.webkit?.messageHandlers?.photoThumbnail;
   // Only offer modest JPEGs in pairs. NativeMedia rechecks hardware,
   // encoded size and real dimensions before allowing two decoders.
   const pair=!!bridge&&source.type==='image/jpeg'&&source.size<=4*1024*1024&&w*h<=13000000;
   const job={url,source,w,h,bridge,pair};
   thumbnailJobs.set(url,job);thumbnailQueue.push(job);
   if(!finishThumbnails)thumbnails=new Promise(resolve=>{finishThumbnails=resolve});
   // Keep bridge serialization out of the synchronous layout pass. A picture
   // removed during the same render will never be sent for decoding.
   if(!thumbnailScheduled){
    thumbnailScheduled=true;
    Promise.resolve().then(()=>{thumbnailScheduled=false;drainThumbnails()});
   }
  }
 }
 return usingOriginals?entry.original:entry.small||entry.original;
}
function printPhotos(enabled){
 usingOriginals=enabled;
 if(!photoURLs.size)return;
 const replace=new Map();
 for(const {small,original} of photoSources.values())if(small)replace.set(enabled?small:original,enabled?original:small);
 for(const img of enabled?$('sheets').querySelectorAll('img'):document.images){
  const src=replace.get(img.src);
  if(src)img.src=src;
 }
}
// The print snapshot can run in the input task, before a queued frame.
// Paint the last committed values before selecting the full-size photos.
window.addEventListener('beforeprint',()=>{previewSync.preparePrint();previewSync.flush();printPhotos(true)});
window.addEventListener('afterprint',()=>printPhotos(false));
function releasePhotos(extra=[]){
 if(!photoURLs.size)return;
 const used=new Set([...blocks.flatMap(b=>b.pics),...extra]);
 // Adopt surviving originals before dropping their former object identities.
 for(const pic of used)if(!photoURLs.has(pic)&&photoSources.has(pic.url))photoURL(pic);
 for(const [pic,entry] of photoURLs)if(!used.has(pic))dropPhoto(pic,entry);
}
function previewBlock(b,geo,marks){
 const pics=b.pics.map(pic=>{const [w,h]=picDimensions(b,pic,geo);return `<img alt="插图" decoding="async" loading="lazy" src="${photoURL(pic)}" style="width:${w}pt;height:${h}pt">`}).join('');
 const row=pics?'<div class="pics">'+pics+'</div>':'';
 if(b.kind==='photo')return `<div class="picblock">${row}<div class="caption">${textMarks.html(b.caption,marks?.caption,esc)}</div></div>`;
 return `<div class="picblock"><table class="issue"><tr><td style="width:19%">专业：</td><td colspan="3">${textMarks.html(b.trade,marks?.trade,esc)}</td></tr>
 <tr><td>图纸名称：</td><td style="width:31%">${textMarks.html(b.drawing,marks?.drawing,esc)}</td><td>图纸点位</td><td>${textMarks.html(b.place,marks?.place,esc)}</td></tr>
 ${pics?'<tr><td colspan="4">'+row+'</td></tr>':''}
 <tr><td colspan="4" class="desc">问题：${textMarks.html(b.problem,marks?.problem,esc)}</td></tr><tr><td colspan="4" class="desc">建议：${textMarks.html(b.advice,marks?.advice,esc)}</td></tr></table></div>`;
}
// Retain one full measurement table and the current suffix, never an edit history.
let heights=new Map(),measuredWidth=0,bodyPlan=null,projectUI;
function resetMetrics(){heights=new Map();measuredWidth=0;bodyPlan=null;lineHints=new WeakMap()}
// A font can load between two keystrokes, before loadingdone is delivered.
// Discard the old height map AND pagination checkpoints before either fast path.
let metricContext;
function syncMetrics(){
 const faces=document.fonts,ratio=globalThis.devicePixelRatio||1;
 const print=document.body.classList.contains('pdfCapture');
 // A replaced face can have the same family, set size and ready promise.
 let swapped=false;
 if(faces?.forEach&&metricContext?.members){
  let i=0;
  const members=metricContext.members;
  faces.forEach(face=>{
   if(members[i]!==face||members[i+1]!==face.status)swapped=true;
   i+=2;
  });
  if(i!==members.length)swapped=true;
 }
 if(swapped||!metricContext||faces?.status==='loading'||metricContext.faces!==faces||
    metricContext.ready!==faces?.ready||metricContext.status!==faces?.status||
    metricContext.count!==faces?.size||metricContext.ratio!==ratio||metricContext.print!==print){
  resetMetrics();
  const members=[];
  faces?.forEach?.(face=>members.push(face,face.status));
  metricContext={faces,members,ready:faces?.ready,status:faces?.status,count:faces?.size,ratio,print};
 }
}
// Only live, unsplit, single-text paragraphs qualify. Use the actual host
// line boxes at this zoom, then shape two short samples at print width in
// one layout pass. The weak hint holds offsets only, never text or widths.
let lineHints=new WeakMap();
function verifyLineEdit(node,before,after,measure){
 if(!node?.isConnected||!document.createRange||document.fonts?.status==='loading'||
    document.body.classList.contains('pdfCapture'))return false;
 let mounted=false;
 try{
  const range=document.createRange(),text=node.firstChild;
  function glyph(el,i){
   range.setStart(el,i);range.setEnd(el,i+1);
   const rect=range.getBoundingClientRect();
   if(!(rect.height>0&&rect.width>0))throw Error('No glyph box');
   return rect;
  }
  const hint=lineHints.get(text);
  lineHints.delete(text);
  const span=northLayout.lineWindow(before,after,i=>glyph(text,i).top,hint);
  if(!span)return false;
  const {left,end,delta}=span;
  // Font fallback can return multiple rects on the same line. Require
  // a real vertical advance, not just an extra rect or a baseline shift.
  function wraps(el,i){
   const a=glyph(el,i-1),b=glyph(el,i);
   return b.top-a.top>=Math.max(a.height,b.height)/2?b:null;
  }
  if((left&&!wraps(text,left))||(end<before.length&&!wraps(text,end)))return false;
  function sample(value,stop){
   const el=node.cloneNode(false);
   if(left)el.style.textIndent='0';
   el.textContent=value.slice(left,stop+8);
   return el;
  }
  const old=sample(before,end),next=sample(after,end+delta);
  measure.replaceChildren(old,next);mounted=true;
  const cut=end-left,a=old.getBoundingClientRect(),b=next.getBoundingClientRect();
  if(!(a.height>0&&a.height===b.height&&a.width>0&&a.width===b.width))return false;
  if(end<before.length){
   const x=wraps(old.firstChild,cut),y=wraps(next.firstChild,cut+delta);
   if(!x||!y||x.top-a.top!==y.top-b.top)return false;
  }
  if(document.fonts?.status==='loading')return false;
  lineHints.set(text,{left,end:end+delta});
  return true;
 }catch{return false}
 finally{if(mounted)measure.replaceChildren()}
}
function patchParagraphText(node,value){
 const old=node.data;
 if(old.length<96||!node.replaceData||/[\ud800-\udfff]/.test(old+value)){node.data=value;return}
 let i=0,n=0;
 const limit=Math.min(old.length,value.length);
 while(i<limit&&old[i]===value[i])i++;
 while(n<limit-i&&old[old.length-1-n]===value[value.length-1-n])n++;
 node.replaceData(i,old.length-i-n,value.slice(i,value.length-n));
}
// Measure independent single-root paragraphs in bounded groups. Reading the
// first box flushes the group's layout. No height is estimated, and headings,
// tables, pictures and page breaks are still placed by the ordinary paginator.
function measureParagraphs(measure,known,collect){
 let batch=new Map();
 function finish(){
  if(!batch.size)return;
  measure.innerHTML=Array.from(batch.values()).join('');
  const nodes=measure.children;
  if(nodes.length===batch.size){
   let index=0;
   for(const key of batch.keys())known.set(key,nodes[index++].getBoundingClientRect().height);
  }
  batch.clear();
 }
 collect((key,value)=>{
  if(!known.has(key)&&!heights.has(key))batch.set(key,value);
  if(batch.size>=96)finish();
 });
 finish();
}
// A shifted page already owns its exact parts. Keep only the latest set
// until a comparison or edit actually needs the canonical string.
const frameMarkup=new class extends WeakMap {
 get(frame){
  const saved=super.get(frame);
  if(!saved||typeof saved==='string')return saved;
  const html=pageMarkup(saved.start,saved.parts,saved.footer);
  super.set(frame,html);
  return html;
 }
}();
function pageMarkup(start,parts,footer){return start+parts.join('')+footer+'</article>'}
const frameCursors=new WeakMap(),noticeHeaders=new WeakMap();
const projectFrames=new WeakMap();
const emptyLetterText='在左侧填写正文，内容将在这里自动排版。';
const emptyLetterParagraph='<div class="para dim" data-offset="0">'+emptyLetterText+'</div>';
// The first line and the empty hint have the same single caret anchor.
// Keep the measured wrapper, table and signature if every surrounding byte
// still matches. A heading, marked run, image, split or escaped text takes
// the full path. Preserve attribute order for a byte-identical cold render.
function patchFirstLine(frame,start,parts,footer){
 if(parts.length!==3)return false;
 const nodes=frameCursors.get(frame);
 if(nodes?.length!==1)return false;
 const node=nodes[0],text=node.firstChild,blank=parts[1]===emptyLetterParagraph;
 if(node.dataset.offset!=='0'||node.childNodes.length!==1||text.nodeType!==3||
    node.className!==(blank?'para':'para dim')||!frame.contains(node))return false;
 const value=blank?text.data:/^<div data-offset="0" class="para">([^<&]+)<\/div>$/.exec(parts[1])?.[1];
 if(!value||value.length>768||/[<&]/.test(value))return false;
 const from=blank?'<div data-offset="0" class="para">'+value+'</div>':emptyLetterParagraph;
 if(frameMarkup.get(frame)!==start+parts[0]+from+parts[2]+footer+'</article>')return false;
 if(blank)node.removeAttribute('data-offset');
 else node.removeAttribute('class');
 node.className=blank?'para dim':'para';
 if(blank)node.dataset.offset='0';
 text.data=blank?emptyLetterText:value;
 return true;
}
// A page may keep its text nodes when one plain paragraph changes.
// In a notice the later paragraphs can also shift by UTF-16 offsets. Check
// the whole page (including its original wrapper and footer) before writing
// any offsets. Rich text, split paragraphs and changed styles fall back.
function patchPlainParagraph(frame,before,after,priorMarkup){
 if(!before||before.length!==after.length)return false;
 if(priorMarkup&&frameMarkup.get(frame)!==priorMarkup)return false;
 const simple=priorMarkup?
  /^<div class="docP" data-field="body" data-offset="(\d+)"( data-block="\d+" data-shift="0" style="[^"]*")>([^<&]+)<\/div>$/:
  /^<div data-offset="(\d+)" class="para( head)?">([^<&]+)<\/div>$/;
 const nodes=frameCursors.get(frame);
 if(!nodes)return false;
 let edit=null,value,offsets,cursor=0;
 for(let i=0;i<after.length;i++){
  if(before[i]===after[i])continue;
  const prev=simple.exec(before[i]),next=simple.exec(after[i]);
  if(!prev||!next||prev[2]!==next[2])return false;
  while(cursor<nodes.length&&nodes[cursor].dataset.offset!==prev[1])cursor++;
  const el=nodes[cursor++];
  if(!el||el.childNodes.length!==1||el.firstChild.nodeType!==3||el.firstChild.data!==prev[3])return false;
  if(prev[1]!==next[1]){
   if(!priorMarkup)return false;
   (offsets??=[]).push(el,next[1]);
  }
  if(prev[3]!==next[3]){
   if(edit)return false;
   edit=el.firstChild;value=next[3];
  }
 }
 if(edit)patchParagraphText(edit,value);
 if(offsets)for(let i=0;i<offsets.length;i+=2)offsets[i].setAttribute('data-offset',offsets[i+1]);
 return !!(edit||offsets);
}
function plainParagraphNode(frame,offset,expected){
 const nodes=frameCursors.get(frame);
 if(!nodes)return null;
 for(let i=nodes.length-1;i>=0;i--){
  const el=nodes[i];
  if(el.dataset.offset!==offset)continue;
  return el.childNodes.length===1&&el.firstChild.nodeType===3&&el.firstChild.data===expected?el:null;
 }
 return null;
}
// For an equal-height, unstyled line inside fixed-size paper the whole paragraph
// can be proved visible before the write. Do not force another layout to read
// the new caret. At either edge, with zoom or when clipped, follow it exactly.
function needsCaretFollow(node){
 if(!$('follow').checked||innerWidth<=760)return false;
 const bounds=$('desk').getBoundingClientRect(),box=node.getBoundingClientRect();
 return !(box.width>0&&box.height>0&&box.top>=bounds.top+18&&box.bottom<=bounds.bottom-18&&
          box.left>=bounds.left+8&&box.right<=bounds.right-8);
}
// A length-changing insertion can converge on the old page boundary. The
// remaining characters are identical but all their selection offsets moved.
// Retain the actual DOM and update only its cursor positions.
const offsetPrefix='<div data-offset="';
function shiftedParts(parts,by,after=-1,positions=null){
 if(!by)return parts;
 return parts.map(s=>{
  if(!s.startsWith(offsetPrefix))return s;
  // The layout engine emits a decimal UTF-16 offset at this position.
  // Only replace that prefix. User text and inline markup are opaque.
  const end=s.indexOf('"',offsetPrefix.length);
  const offset=Number(s.slice(offsetPrefix.length,end));
  if(offset<=after){if(positions)positions.push(null);return s}
  const next=String(offset+by);
  if(positions)positions.push(next);
  return offsetPrefix+next+s.slice(end);
 });
}
function updateSheets(pp,m,px,skip,prior,until=pp.length,move=0,after=-1){
 const root=$('sheets'),g=m.geo;
 const css=`width:${g.w*px}px;height:${g.h*px}px;padding:${(g.printTop||g.t)*px}px ${g.r*px}px ${g.b*px}px ${g.l*px}px`;
 const header=m.header&&m.project?projectPreview.header(m):'';
 const start=`<article class="paper" style="${css}">${header}`;
 // Two custom stationery images may account for almost all of a page's
 // markup. Compare the exact prefix once and share it across these frames.
 // Only the current frames hold it. A different logo, position or page size
 // always requires fresh markup, even if the body did not change.
 let stationery;
 if(m.project&&m.header?.notice){
  const prev=noticeHeaders.get(root.firstElementChild);
  stationery=prev?.start===start?prev:{start};
 }
 document.body.classList.toggle('requestPaper',!!g.original);
 document.body.classList.toggle('landscapePaper',!!g.landscape);
 while(root.childElementCount>pp.length)root.lastElementChild.remove();
 const stop=move?pp.length:until;
 // The tail still has its old absolute offsets. Rebase each page once,
 // using one short scratch list for both the canonical markup and DOM.
 const positions=stop>until?[]:null;
 const added=stop>root.childElementCount?document.createDocumentFragment():null;
 for(let i=skip;i<stop;i++){
  if(i>=until){
   positions.length=0;
   pp[i]=shiftedParts(pp[i],move,after,positions);
  }
  const parts=pp[i];
  const footer=m.project?projectPreview.footer(m,i+1,pp.length):`<div class="pagenum ${m.footerMode}" style="bottom:${g.footer/20+13.1}pt">第<span class="latin"> ${i+1} </span>页<span class="latin"> </span>共<span class="latin"> ${pp.length} </span>页</div>`;
  let frame=root.children[i];
  if(!frame){frame=document.createElement('div');frame.className='frame';added.appendChild(frame)}
  const changedHeader=noticeHeaders.get(frame)!==stationery;
  // Only immutable project pages have stable identity. The stationery
  // includes the page dimensions, and the footer includes page numbering.
  if(m.project&&!changedHeader){
   const cached=projectFrames.get(frame);
   if(cached?.parts===parts&&cached.start===(stationery||start)&&cached.footer===footer)continue;
  }
  if(i>=until&&!changedHeader){
   const nodes=frameCursors.get(frame);
   if(nodes&&nodes.length===positions.length&&frameMarkup.has(frame)){
    // Keep the node order captured when this page was built. A differing
    // count falls through to canonical rendering, never a partial rebase.
    for(let j=0;j<positions.length;j++){
     if(positions[j]!==null)nodes[j].setAttribute('data-offset',positions[j]);
    }
    // shiftedParts allocated a fresh array. editPlainLine always reads
    // this page's markup before changing a part in place.
    frameMarkup.set(frame,{start:stationery?'':start,parts,footer});
    continue;
   }
  }
  const markup=pageMarkup(stationery?'':start,parts,footer);
  if(changedHeader||frameMarkup.get(frame)!==markup){
   const before=!changedHeader&&prior?.[i];
   const priorMarkup=before&&m.project&&pageMarkup(stationery?'':start,before,footer);
   const firstLine=!m.project&&!changedHeader&&pp.length===1&&!before&&patchFirstLine(frame,start,parts,footer);
   if(!firstLine&&(!before||!patchPlainParagraph(frame,before,parts,priorMarkup))){
    frame.innerHTML=stationery?stationery.start+markup:markup;
    if(changedHeader){
     if(stationery)noticeHeaders.set(frame,stationery);else noticeHeaders.delete(frame);
    }
    frameCursors.set(frame,frame.querySelectorAll('[data-offset]'));
   }
   frameMarkup.set(frame,markup);
  }
  if(m.project)projectFrames.set(frame,{parts,start:stationery||start,footer});
  else projectFrames.delete(frame);
 }
 if(added)root.appendChild(added);
}
// Compare raw text (including whitespace) so the stored UTF-16 cursor offsets stay valid.
// Never reuse the final paragraph. Its pagination depends on the closing and signature.
function resumePoint(plan,source,length=Infinity,caret=source.length){
 const points=plan.points,old=plan.source;
 let lo=0,hi=points.length,verified=0;
 if(!hi)return;
 // A caret can be stale after a paste, restore or scripted replacement.
 // It only chooses the first probe. Prove both sides against the raw source.
 let near=hi;
 if(points[hi-1].offset>caret||points[hi-1].index>=length){
  let low=0;
  while(low<near){
   const mid=(low+near)>>1,p=points[mid];
   if(p.offset<=caret&&p.index<length)low=mid+1;
   else near=mid;
  }
 }
 if(near){
  const p=points[near-1];
  // The first probe can span almost the whole document. Compare equal
  // UTF-16 slices directly, still checking every unit before reuse.
  if(source.length>=p.offset&&source.slice(0,p.offset)===old.slice(0,p.offset)){
   if(near===hi||points[near].index>=length)return p;
   const end=points[near].offset;
   if(!source.startsWith(old.slice(p.offset,end),p.offset))return p;
   lo=near+1;verified=end;
  }else hi=near-1;
 }else{
  // An early edit is common when revising a heading. Only compare the
  // first checkpoint before considering any part of a long document.
  const first=points[0];
  if(first.index>=length||!source.startsWith(old.slice(0,first.offset)))return;
  lo=1;verified=first.offset;
 }
 // Never rescan the prefix already proved by a successful probe.
 while(lo<hi){
  const mid=(lo+hi)>>1,p=points[mid];
  if(p.index<length&&source.startsWith(old.slice(verified,p.offset),verified)){
   lo=mid+1;verified=p.offset;
  }else hi=mid;
 }
 return points[lo-1];
}
// The cursor offset is not part of a paragraph's geometry. Keep only small
// corrections outside the initial table, refreshing their order on every hit.
function letterHeight(measure,known,prior,s,primed){
 const paragraph=s.startsWith('<div data-offset='),key=northLayout.metricKey(paragraph?s.slice(s.indexOf('class=')):s);
 let h=known.get(key)??heights.get(key)??bodyPlan?.base.get(key)??prior?.recent?.get(key);
 // A batch measured on this render is a miss on its first use. Count a
 // genuine second use of the same geometry as a hit, like single reads.
 globalThis.letterTrace?.height(h!==undefined&&!primed?.delete(key));
 if(h===undefined){measure.innerHTML=s;h=measure.getBoundingClientRect().height}
 if(prior&&paragraph&&key.length<=768&&!prior.base.has(key)){
  const recent=prior.recent||(prior.recent=new Map());
  recent.delete(key);
  recent.set(key,h);
  if(recent.size>16)recent.delete(recent.keys().next().value);
 }
 known.set(key,h);return h;
}
function plainLetterKey(d,previous){
 if(!d||!d.date||d.typography)return '';
 // A title or an earlier highlight need not disable a plain paragraph edit.
 // Include all ranges in the key. Font substitutions still use the normal
 // load, eviction and invalidation path.
 if(d.marks&&Object.values(d.marks).some(runs=>runs.some(r=>r[4])))return '';
 // The ordinary letter has only scalar settings apart from body and blocks.
 // Reuse the last proof only after reading every current value. Never retain
 // the draft, body, photos, or a mutable style object as the comparison key.
 if(!d.marks){
  const names=Object.keys(d);
  if(previous?.fields){
   let matched=0;
   for(const k of names){
    if(k==='body'||k==='blocks')continue;
    if(d[k]===undefined||d[k]!==previous.fields[k]){matched=-1;break}
    matched++;
   }
   if(matched===previous.count)return previous;
  }
  const fields=Object.create(null);
  let count=0;
  for(const k of names){
   if(k==='body'||k==='blocks')continue;
   const v=d[k];
   if(typeof v!=='string'&&typeof v!=='boolean'&&typeof v!=='number')return '';
   fields[k]=v;
   count++;
  }
  return {count,fields};
 }
 // Never serialize photo data on a keystroke. Check the mutable picture and
 // issue fields separately using the renderer's current source references.
 return JSON.stringify({...d,body:undefined,blocks:undefined});
}
const blockFields=['kind','caption','trade','drawing','place','problem','advice'];
function captureBlockLayout(){
 return blocks.map(b=>({
  fields:blockFields.map(k=>b[k]),
  pics:b.pics.map(pic=>{
   const entry=photoURLs.get(pic);
   return {src:entry?.small||entry?.original,w:pic.w,h:pic.h};
  })
 }));
}
function sameBlockLayout(snapshot){
 if(!snapshot||snapshot.length!==blocks.length||usingOriginals)return false;
 for(let i=0;i<blocks.length;i++){
  const b=blocks[i],old=snapshot[i];
  if(b.pics.length!==old.pics.length)return false;
  for(let k=0;k<blockFields.length;k++)if(b[blockFields[k]]!==old.fields[k])return false;
  for(let j=0;j<b.pics.length;j++){
   const pic=b.pics[j],prior=old.pics[j],entry=photoURLs.get(pic);
   if(!entry||(entry.small||entry.original)!==prior.src||entry.url!==pic.url||pic.w!==prior.w||pic.h!==prior.h)return false;
  }
 }
 return true;
}
// resumePoint already proved the raw prefix up to point.offset. The
// caret is a hint only: verify the rest of the prefix and the whole suffix.
function editPlainLine(plan,point,source,caret=$('body').selectionEnd){
 if(document.fonts?.status==='loading')return false;
 const old=plan.source,following=plan.points[point.slot+1];
 const terminal=point.index===plan.lines.length-1;
 // Before the last line, prove both boundaries around the one changed
 // paragraph. Inserting a line, joining lines or editing elsewhere must
 // go through pagination even if the total change is a single character.
 if(!terminal&&!following)return false;
 const move=source.length-old.length;
 const start=source.lastIndexOf('\n',caret-1)+1;
 const end=terminal?source.length:source.indexOf('\n',caret);
 if(start<point.offset||start<plan.markEnd||end<=start||end-start>768)return false;
 const oldEnd=end-move;
 if(oldEnd<=start||oldEnd-start>768)return false;
 if(terminal){
  if(start!==point.offset||old.length-start>768)return false;
 }else if(old[oldEnd]!=='\n'||!source.startsWith(old.slice(point.offset,start),point.offset)||
          !source.endsWith(old.slice(oldEnd)))return false;
 const text=source.slice(start,end),before=old.slice(start,oldEnd);
 // Keep whitespace, escaped characters, scalar pairs and headings on
 // the ordinary path. Character deltas below are exact for this subset.
 // letterModel removes the closing if the final paragraph repeats it.
 if(terminal&&plan.closing&&(before===plan.closing||text===plan.closing))return false;
 if(before===text||/[\s\x00-\x1f\ud800-\udfff\ufffe\uffff<>&"']/.test(before+text)||
    isHeading(before)||isHeading(text))return false;
 let row=point.index,at=point.searchAt;
 const stop=following?.index??plan.lines.length;
 for(;row<stop;row++){
  const line=plan.lines[row],offset=old.indexOf(line,at);
  if(offset===start&&line===before)break;
  if(offset<0||offset>=start)return false;
  at=offset+line.length;
 }
 if(row===stop)return false;
 const open='<div data-offset="'+start+'" class="para">',prev=open+before+'</div>';
 const key=prev.slice(prev.indexOf('class='));
 const height=heights.get(key)??plan.base.get(key)??plan.recent?.get(key);
 // A long paragraph must occur intact on one page and prove its line
 // boundary below. Never infer a split position from equal height.
 if(!(height>0))return false;
 // Header, pictures, captions and final signature reservation are unchanged.
 const lastPage=following?.page??plan.pp.length-1;
 for(let i=point.page;i<=lastPage;i++){
  const parts=plan.pp[i],index=parts.indexOf(prev);
  if(index<0)continue;
  const frame=$('sheets').children[i],markup=frameMarkup.get(frame);
  if(!markup?.includes(prev))return false;
  const next=open+textMarks.html(text,null,esc,start)+'</div>',measure=$('measure'),known=new Map();
  if(next!==open+text+'</div>')return false;
  const node=plainParagraphNode(frame,String(start),before);
  if(!node)return false;
  if(height>74){
   if(!verifyLineEdit(node,before,text,measure))return false;
   known.set(next.slice(next.indexOf('class=')),height);
  }
  const measured=letterHeight(measure,known,plan,next);
  // The off-screen fixed ruler has no effect on the sheet or the desk.
  // Read them before clearing it so a cache miss needs just one layout.
  // Clipped text still uses the live Range after the patch.
  let follow;
  try{
   if(measured!==height)return false;
   follow=needsCaretFollow(node);
   if(!follow)countPages();
  }finally{
   if(measure.firstChild)measure.replaceChildren();
  }
  patchParagraphText(node.firstChild,text);
  parts[index]=next;plan.lines[row]=text;plan.source=source;plan.reusedFrom=i+1;
  if(move&&!terminal){
   // The paragraph was placed intact and its measured advance is unchanged.
   // The suffix is byte-for-byte identical and after every style range.
   // Update absolute UTF-16 coordinates, including later rows on this page.
   for(let slot=point.slot+1;slot<plan.points.length;slot++){
    const p=plan.points[slot];
    p.searchAt+=move;p.offset+=move;p.characters+=move;
   }
   updateSheets(plan.pp,plan.paper,layout.units.px(1),i,null,i,move,start);
  }else frameMarkup.set(frame,markup.replace(prev,()=>next));
  if(move){
   plan.characters+=move;
   const raw=plan.characters+' 字';
   $('count').textContent=globalThis.letterAppLocale?.meter?.('count',raw)??raw;
  }
  heights=known;
  if(follow){followInput('body',node,caret);countPages()}
  if(globalThis.letterTrace&&globalThis.letterLog.enabled('排版')){
   globalThis.letterLog.add('PATCH',{page:i+1,paragraph:row+1,reused:plan.pp.length-1});
  }
  return true;
 }
 return false;
}
function render(target,m){
 if(projectUI?.active)return projectUI.render(target);
 syncMetrics();
 // The unchanged prefix has already been split and trimmed. Check the raw
 // string before reuse so identical paragraphs and whitespace keep their offsets.
 const draft=m?null:getDraft(),source=draft?.body??$('body').value;
 const caret=!m&&target==='body'&&bodyPlan?$('body').selectionEnd:undefined;
 const candidate=caret===undefined?null:resumePoint(bodyPlan,source,Infinity,caret);
 const plainKey=plainLetterKey(draft,bodyPlan?.plainKey);
 const unchangedBlocks=target==='body'&&plainKey&&bodyPlan?.plainKey===plainKey&&sameBlockLayout(bodyPlan.blockLayout);
 if(unchangedBlocks){
  // The first 32 paragraphs need no prefix checkpoint. All other paragraphs
  // still require the verified prefix, and editPlainLine verifies the suffix.
  const point=candidate||{index:0,slot:-1,page:0,offset:0,searchAt:0};
  if(editPlainLine(bodyPlan,point,source,caret))return;
 }
 const suffix=candidate?source.slice(candidate.searchAt):source;
 if(!m){
  let body;
  if(candidate){
   const rest=lines(suffix);
   // Keep the previous snapshot intact until pagination has finished.
   body=bodyPlan.lines.slice(0,candidate.index+rest.length);
   for(let j=0;j<rest.length;j++)body[candidate.index+j]=rest[j];
  }
  m=letterModel(draft,body,{preview:true});
 }
 personalFonts.apply(m);
 releasePhotos();
 const desk=$('desk');
 const g=m.geo,px=layout.units.px(1),room=(g.h-g.t-g.safeBottom)*px-.5,measure=$('measure');
 if($('prefix').textContent!==m.stem){$('prefix').textContent=m.stem;$('prefix').title=m.stem}
 const [year,month]=(m.date||'____-__-__').split('-');
 if($('numberYear').placeholder!==year)$('numberYear').placeholder=year;
 if($('numberMonth').placeholder!==month)$('numberMonth').placeholder=month;
 const manual=!!(m.numberYear||m.numberMonth);
 const resetLabel=manual?'恢复跟随':'随发文日期';
 if($('resetNumber').disabled===manual)$('resetNumber').disabled=!manual;
 if($('resetNumber').textContent!==resetLabel)$('resetNumber').textContent=resetLabel;
 if($('receive').hidden===m.two)$('receive').hidden=!m.two;
 if($('ownDate').hidden!==m.sync)$('ownDate').hidden=m.sync;
 if($('signDate').required===m.sync)$('signDate').required=!m.sync;
 if($('signDate').disabled!==m.sync)$('signDate').disabled=m.sync;
 if(m.sync&&$('signDate').value!==m.date)$('signDate').value=m.date;
 // WebKit paints the local calendar date in an empty, unfocused field.
 // Keep incomplete typing visible and leave the picker and validation live.
 if(target!=='body'){
  for(const field of [$('date'),$('signDate')]){
   field.classList.toggle('dateEmpty',field.value===''&&!field.validity?.badInput);
  }
 }
 const rawItems=blocks.length?blocks.length+' 组':m.attachments.length?m.attachments.length+' 项':'选填';
 const itemLabel=globalThis.letterAppLocale?.meter?.('itemcount',rawItems)??rawItems;
 if($('itemcount').textContent!==itemLabel)$('itemcount').textContent=itemLabel;
 measure.style.width=g.width*px+'px';
 let pp=[[]],used=0;
 if(measuredWidth!==g.width){resetMetrics();measuredWidth=g.width}
 const header=head(m);
 // resumePoint matched a raw prefix of an already clean source.
 // A short letter can still contain a multi-page paragraph. Keep those
 // documents off the small-edit path regardless of their final line.
 const shortPlain=plainKey&&m.body.length>0&&m.body.length<128&&m.body.every(line=>line.length<=768);
 const track=(m.body.length>=128||shortPlain)&&suffix===clean(suffix);
 const format=track?JSON.stringify([g,m.footerMode,m.marks,m.typography]):'';
 const prior=track&&target==='body'&&bodyPlan?.format===format&&bodyPlan.header===header?bodyPlan:null;
 const point=prior&&(candidate&&candidate.index<m.body.length?candidate:resumePoint(prior,source,m.body.length));
 const points=point?prior.points.slice(0,point.slot):[];
 if(point){
  pp=prior.pp.slice(0,point.page);
  pp.push(prior.pp[point.page].slice(0,point.count));
  used=point.used;
 }
 const nextHeights=new Map();
 let primed=null;
 const size=s=>letterHeight(measure,nextHeights,prior,s,primed);
 let paragraph=0,attachmentPhase=false;
 function next(reason='PAGE',height=0,reserve=0){
  if(used){
   globalThis.letterTrace?.page(attachmentPhase?'ATTACH':reason,pp.length,paragraph,room-used,height,reserve);
   pp.push([]);used=0;
  }
 }
 function put(s,h=size(s)){
  if(used+h>room)next('PAGE',h);
  pp[pp.length-1].push(s);used+=h;
 }
 const letterPara=(text,offset,head,marks,at=0)=>'<div '+(offset>=0?'data-offset="'+offset+'" ':'')+'class="para'+(head?' head':'')+'">'+textMarks.html(text,offset>=0?m.marks?.body:marks,esc,offset>=0?offset:at)+'</div>';
 function para(s,reserve=0,offset=-1,marks=null){
  let start=0;
  let first=true;
  const isH=isHeading(s);
  let positions=null,index=0;
  function split(){positions=northLayout.cursor(s)}
  const wrap=text=>letterPara(text,offset,!first||isH,marks,start);
  const prefix=n=>wrap(s.slice(positions.at(index),positions.at(index+n)));
  if(s.length>1200)split();
  while(!positions||index<positions.count){
   const left=positions?positions.count-index:0;
   const whole=!positions||left<=1200;
   const chunk=positions?prefix(Math.min(left,1200)):wrap(s),h=size(chunk);
   if(whole&&h+used+reserve<=room){put(chunk,h);return}
   if(isH||(whole&&h+reserve<=room&&h<=74)){next(reserve&&!isH?'SIGN':'PAGE',h,reserve);put(chunk,h);return}
   if(!positions)split();
   const remaining=positions.count-index;
   if(used&&room-used<70){next('PAGE',h,reserve);continue}
   const max=Math.min(remaining,1200);
   const probe=northLayout.prefixProbe(prefix,size);
   probe.seed(max,chunk,h);
   let a=probe.fit(max,room-used);
   if(a===remaining&&reserve&&h+reserve<=room&&h<180){next('SIGN',h,reserve);continue}
   a=northLayout.pageCut(s,positions,index,a,probe,northLayout.units.px(northLayout.rules.letter.body.line),
    (at,shift)=>size(letterPara(s.slice(at),offset<0?-1:offset+shift,true,marks,start+shift)),!!reserve,whole?h:0,
    used>0&&whole&&h+reserve<=room);
   if(!a&&used){next('SPLIT',h,reserve);continue}
   // A single oversize glyph must not discard the rest of a chunked draft.
   if(!a)a=1;
   const chosen=probe.at(a);put(chosen.html,chosen.height);
   const length=positions.at(index+a)-positions.at(index);
   if(offset>=0)offset+=length;else start+=length;index+=a;first=false;
   if(index<positions.count)next('SPLIT',h,reserve);
  }
 }
 const sig='<div class="sign" style="width:'+m.signWidth+'em">'+m.sign.map((t,i)=>'<div class="sigline"><span>'+textMarks.html(t,m.rich?.sign[i],esc)+'</span></div>').join('')+'</div>';
 const tail=[m.closing,...m.attachments].filter(Boolean);
 const tailMarks=m.rich?[...(m.closing?[m.rich.closing]:[]),...m.rich.attachments]:[];
 const end=tail.map((t,i)=>'<div class="para" data-source="'+(i||!m.closing?'attachment':'closing')+'">'+textMarks.html(t,tailMarks[i],esc)+'</div>').join('')+sig;
 const placeholder=emptyLetterParagraph;
 // On a fresh letter the title, signature and placeholder are independent
 // multi-element blocks. Give each its own formatting context at the same
 // width and origin as #measure. One write before the first layout read.
 // Keep the existing long-letter batch limit and never prime a local edit.
 const cold=!prior&&!heights.size&&m.body.length<24;
 if(cold||(!prior&&m.body.length>=24&&m.body.length>heights.size&&!m.marks?.body?.length)){
  measureParagraphs(measure,nextHeights,add=>{
   if(cold){
    const block=s=>add(s,'<div style="position:absolute;top:0;left:0;width:100%">'+s+'</div>');
    block(header);block(end);
    if(!m.body.length)block(placeholder);
    if(m.marks?.body?.length)return;
   }
   for(const s of m.body)if(s.length<=1200){
    const html=letterPara(s,0,isHeading(s));
    add(html.slice(html.indexOf('class=')),html);
   }
  });
  // Only count keys during an active diagnostic session. The keys stay
  // inside this render and never enter the diagnostic event or report.
  if(globalThis.letterTrace)primed=new Set(nextHeights.keys());
 }
 if(!point)put(header);
 if(!m.body.length)put(placeholder);
 const endSize=size(end);
 // Rejoin only at a verified common suffix with the same line, page,
 // vertical position and styling. Marks are validated in ascending order;
 // after the last run both copies of a shifted suffix are completely plain.
 const bodyRuns=m.marks?.body,markEnd=bodyRuns?.length?bodyRuns[bodyRuns.length-1][1]:0;
 let sameFrom=Infinity,reusedFrom=null;
 const move=prior?source.length-prior.source.length:0;
 if(prior&&((prior.noBlocks&&!blocks.length)||unchangedBlocks)&&end===prior.end&&
  m.body.length===prior.lines.length&&prior.points.length>points.length+1){
  sameFrom=source.length;
  const from=point?.offset||0;
  while(sameFrom>from&&sameFrom>move&&source.charCodeAt(sameFrom-1)===prior.source.charCodeAt(sameFrom-1-move))sameFrom--;
 }
 let searchAt=point?.searchAt??0,characters=point?.characters??0;
 for(let i=point?.index??0;i<m.body.length;i++){
  const s=m.body[i],offset=source.indexOf(s,searchAt);
  // Also checkpoint immediately before the last paragraph. On append the
  // old terminal checkpoint is removed by slice(0, point.slot), so the old
  // last paragraph is reflowed without its former signature reservation.
  if(track&&i&&(i%32===0||i===m.body.length-1)){
   const old=searchAt>=sameFrom&&prior.points[points.length];
   if(old&&old.index===i&&old.offset+move===offset&&old.searchAt+move===searchAt&&
      (!move||markEnd<=Math.min(old.offset,offset))&&old.page===pp.length-1&&old.used===used){
    const current=pp[old.page],delta=characters-old.characters,shift=current.length-old.count;
    pp[old.page]=current.concat(shiftedParts(prior.pp[old.page].slice(old.count),move));
    reusedFrom=old.page+1;
    const tailPages=prior.pp.slice(reusedFrom);
    pp=pp.concat(tailPages);
    for(let j=old.slot;j<prior.points.length;j++){
     const p=prior.points[j];
     points.push({...p,offset:p.offset+move,searchAt:p.searchAt+move,characters:p.characters+delta,count:p.count+(p.page===old.page?shift:0)});
    }
    characters=prior.characters+delta;
    break;
   }
   points.push({index:i,slot:points.length,offset,searchAt,characters,page:pp.length-1,count:pp[pp.length-1].length,used});
  }
  // Match the previous Array.from count, including astral characters.
  characters+=layout.characters(s);
  searchAt=offset+s.length;
  paragraph=i+1;
  para(s,isHeading(s)?36:i===m.body.length-1&&!blocks.length&&endSize<room*.65?endSize:0,offset);
 }
 const rawCount=characters+' 字';
 const count=globalThis.letterAppLocale?.meter?.('count',rawCount)??rawCount;
 if($('count').textContent!==count)$('count').textContent=count;
 paragraph=0;attachmentPhase=true;
 // A matched suffix already owns all picture blocks and the signature.
 if(reusedFrom===null)for(const [i,b] of blocks.entries()){
  const marks=m.rich?.blocks[i],html=previewBlock(b,g,marks);
  const h=size(html);if(h<=room)put(html,h);
  else if(b.kind==='point'){
   put(previewBlock({...b,problem:'',advice:''},g,marks).replace(/<tr><td colspan="4" class="desc">.*/s,'</table></div>'));
   for(const [label,k] of [['问题：','problem'],['建议：','advice']])para(label+b[k],0,-1,textMarks.clip(marks?.[k],0,b[k].length,label.length))
  }else{put(previewBlock({...b,caption:''},g,marks));para(b.caption,0,-1,marks?.caption)}
 }
 attachmentPhase=false;
 if(reusedFrom===null){
  if(endSize<room*.65)put(end,endSize);
  else{tail.forEach((s,i)=>para(s,i===tail.length-1?size(sig):0,-1,tailMarks[i]));put(sig)}
 }
 const unchangedPages=prior&&prior.pp.length===pp.length;
 // Partial updates beyond page one keep the same fixed-size frames. A
 // window resize or a change of zoom already re-fits the paper separately.
 const stableView=unchangedPages&&point?.page>0;
 const oldY=stableView?0:desk.scrollTop,oldX=stableView?0:desk.scrollLeft;
 if(measure.firstChild)measure.replaceChildren();
 heights=nextHeights;
 // A change in the total page count also invalidates every preceding footer.
 const logStart=globalThis.letterTrace&&performance.now();
 updateSheets(pp,m,px,unchangedPages&&point?point.page:0,unchangedPages?prior.pp:null,reusedFrom??pp.length,move);
 if(globalThis.letterTrace&&globalThis.letterLog.enabled('排版')){
  const elapsed=performance.now()-logStart;
  globalThis.letterLog.add('SHEETS',{pages:pp.length,reused:(unchangedPages&&point?point.page:0)+(reusedFrom==null?0:pp.length-reusedFrom)},elapsed);
  globalThis.letterLog.sample('SHEETS',elapsed);
 }
 bodyPlan=track?{format,header,source,lines:m.body,pp,points,characters,end,recent:prior?.recent,plainKey,markEnd,
  paper:{geo:g,footerMode:m.footerMode},
  closing:plainKey?one(draft.closing):'',blockLayout:plainKey?captureBlockLayout():null,
  noBlocks:!blocks.length,reusedFrom,base:point||reusedFrom?prior.base:nextHeights}:null;
 if(!stableView){zoom(false);desk.scrollTop=oldY;desk.scrollLeft=oldX}
 followInput(target);countPages();
}
function countPages(){
 if(document.body.classList.contains('reading'))return;
 const desk=$('desk'),sheets=$('sheets'),frames=sheets.children;if(!frames.length)return;
 const step=frames[0].offsetHeight+22;
 if(sheets.hasAttribute?.('data-la-resumed')&&step>22)paintResumedPages(desk,sheets,step);
 const row=Math.floor((desk.scrollTop+desk.clientHeight*.5)/step);
 const current=globalThis.letterSpread?.range(row,frames.length)??Math.min(frames.length,1+row);
 const raw=(document.body.classList.contains('requestPaper')?'原稿 · ':'A4 · ')+(frames.length>1?current+' / ':'')+frames.length+' 页';
 const label=globalThis.letterAppLocale?.meter?.('pages',raw)??raw;
 if($('pages').textContent!==label)$('pages').textContent=label;
}
// After the centre hides and reveals the editor, WebKit can leave a visible
// frame skipped. Pin the viewport plus a row either side, retaining no nodes.
let paintFirst=0,paintEnd=0;
function paintResumedPages(desk,sheets,step){
 const frames=sheets.children,columns=sheets.hasAttribute('data-la-pair')?2:1;
 const first=Math.max(2,(Math.floor(desk.scrollTop/step)-1)*columns);
 const end=Math.min(frames.length-2,(Math.floor((desk.scrollTop+desk.clientHeight)/step)+2)*columns);
 for(let i=paintFirst;i<paintEnd&&i<frames.length;i++){
  if(i<first||i>=end)frames[i].removeAttribute('data-la-paint');
 }
 for(let i=first;i<end;i++)frames[i].toggleAttribute('data-la-paint',true);
 paintFirst=first;paintEnd=end;
}
let viewFrame=0,resizePending=false,measuredDeskWidth=0;
function schedulePreviewView(resize){
 resizePending=resizePending||resize;
 if(!viewFrame)viewFrame=requestAnimationFrame(()=>{
  viewFrame=0;
  // A resize can already be queued when capture takes over the viewport.
  if(document.body.classList.contains('pdfCapture')){resizePending=false;return}
  if(resizePending)zoom();else countPages();
 });
}
$('desk').addEventListener('scroll',()=>schedulePreviewView(false),{passive:true});
function followInput(target,edited=null,knownCaret){
 if(!target||!$('follow').checked||innerWidth<=760)return;
 const desk=$('desk'),s=$('sheets'),bounds=desk.getBoundingClientRect();
 let rect=null;
 if(target==='footerMode'){
  rect=s.querySelector('.pagenum').getBoundingClientRect();
 }else if(target==='body'||target==='docBody'){
  const caret=knownCaret??$(target).selectionEnd;let node=edited;
  let page=node?-1:s.childElementCount-1;
  if(page>0&&target==='body'&&bodyPlan?.pp.length===page+1){
   // A checkpoint records the page before its paragraph is placed.
   // The first checkpoint strictly after the caret bounds the search,
   // even if that paragraph or the preceding one spans several pages.
   const points=bodyPlan.points;
   let lo=0,hi=points.length-1;
   if(hi>=0&&points[hi].offset>caret){
    while(lo<hi){
     const mid=(lo+hi)>>1;
     if(points[mid].offset<=caret)lo=mid+1;else hi=mid;
    }
    page=points[lo].page;
   }
  }
  for(let i=page;i>=0&&!node;i--){
   const parts=frameCursors.get(s.children[i]);
   if(!parts?.length||+parts[0].dataset.offset>caret)continue;
   for(let j=parts.length-1;j>=0;j--){
    if(+parts[j].dataset.offset<=caret){node=parts[j];break}
   }
  }
  if(!node)node=s.querySelector('[data-offset]');
  if(!node||!node.firstChild)return;
  const range=document.createRange();
  let at=Math.max(0,caret-Number(node.dataset.offset)),text=node.firstChild;
  // Both selectionEnd and DOM text offsets are UTF-16. Keep the fast
  // path for a plain paragraph, even when a stale caret exceeds its end.
  if(text.nodeType!==Node.TEXT_NODE||!text.length||(at>text.length&&node.childNodes.length>1)){
   const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
   text=null;
   for(let next=walker.nextNode();next;next=walker.nextNode()){
    if(!next.length)continue;
    if(text)at-=text.length;
    text=next;
    if(at<=text.length)break;
   }
   if(!text)return;
  }
  range.setStart(text,Math.min(at,text.length));
  range.collapse(true);
  rect=range.getBoundingClientRect();
  if(!rect.height)rect=node.getBoundingClientRect();
 }else if(projectUI?.active){
  const e=s.querySelector('[data-field="'+target+'"]');
  if(e)rect=e.getBoundingClientRect();
 }else if(target.startsWith('block:')){
  const e=s.querySelectorAll('.picblock')[Number(target.split(':')[1])];
  if(e)rect=e.getBoundingClientRect();
 }else if(['closing','attachment','signDate','sync'].includes(target)){
  const e=s.querySelector('.sign');if(e)rect=e.getBoundingClientRect();
 }else if(['subject','to','seq','numberYear','numberMonth','date','stem','agent','receiver','level','salute','mode','org','branch'].includes(target)){
  const e=s.querySelector(['subject','to','salute'].includes(target)?'.subject':'.code');
  if(e)rect=e.getBoundingClientRect();
 }
 if(!rect)return;
 if(rect.top<bounds.top+18||rect.bottom>bounds.bottom-18){
  const gap=rect.height>bounds.height*0.6?24:bounds.height*(target==='body'||target==='docBody'?0.58:0.39);
  desk.scrollTop+=rect.top-bounds.top-gap;
 }
 if(rect.width<bounds.width&& (rect.left<bounds.left+8||rect.right>bounds.right-8))desk.scrollLeft+=rect.left-bounds.left-bounds.width/2;
}
let previewGutter=null;
function previewDeskWidth(desk){
 const inner=desk.clientWidth;if(!inner)return 0;
 const css=getComputedStyle(desk);
 return inner-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
}
function zoom(recount=true){
 // An explicit render (including the one before export) fits immediately.
 if(viewFrame){cancelAnimationFrame(viewFrame);viewFrame=0}
 const scheduled=resizePending;resizePending=false;
 const desk=$('desk'),previous=measuredDeskWidth,held=previewGutter;
 if(held){
  // A height-only drag inside the same threshold must not toggle the gutter.
  if(scheduled&&!scale&&desk.clientHeight<held.fullHeight&&previewDeskWidth(desk)===previous)return countPages();
  desk.style[held.prop]=held.prior;previewGutter=null;
 }
 measuredDeskWidth=previewDeskWidth(desk);
 if(measuredDeskWidth<=0)return;
 const fullHeight=!scale&&previous>measuredDeskWidth?desk.scrollHeight:0;
 if(document.body.classList.contains('reading'))wordView.zoom(measuredDeskWidth);
 else fitPaperFrames(measuredDeskWidth-2,recount);
 if(scale||(!held&&!fullHeight))return;
 // If fitting beside the scrollbar removes it and restores the previous
 // width, hold that gutter until the wider paper fits or the layout changes.
 const after=previewDeskWidth(desk);
 if(fullHeight>desk.clientHeight&&after===previous){
  const prop='scrollbarGutter' in desk.style?'scrollbarGutter':'overflowY';
  previewGutter={fullHeight,prop,prior:desk.style[prop]};
  desk.style[prop]=prop==='scrollbarGutter'?'stable':'scroll';
 }else if(held&&after!==measuredDeskWidth){
  // Releasing and regaining the same gutter in one frame is invisible to RO.
  schedulePreviewView(true);
 }
}
function fitPaperFrames(avail,recount){
 const page=document.querySelector('.paper');if(!page)return;
 const w=page.offsetWidth,h=page.offsetHeight;
 if(avail<=0||!w||!h)return;
 const root=$('sheets');
 const spread=globalThis.letterSpread?.layout(root,avail,w,scale);
 const factor=scale||Math.min(1.14,(spread?.width??avail)/w);
 root.style.setProperty('--paper-width',w*factor+'px');
 root.style.setProperty('--paper-height',h*factor+'px');
 root.style.setProperty('--paper-scale',String(factor));
 spread?.restore?.();
 const label=Math.round(factor*100)+'%';
 if($('zoom').textContent!==label)$('zoom').textContent=label;
 if(recount!==false)countPages();
}
$('less').onclick=()=>{scale=Math.max(.25,parseInt($('zoom').textContent)/100-.1);zoom()};
$('plus').onclick=()=>{scale=Math.min(1.8,parseInt($('zoom').textContent)/100+.1);zoom()};
$('fit').onclick=()=>{scale=0;zoom()};
window.addEventListener('resize',()=>schedulePreviewView(true));
// Scrollbars and padding change the usable content box without resizing
// the window or the outer pane. Never observe the scaled paper itself.
if(typeof ResizeObserver!=='undefined'){
 const desk=$('desk');
 new ResizeObserver(()=>{
  // Capture temporarily expands the whole page. finishPDF restores zoom itself.
  if(document.body.classList.contains('pdfCapture'))return;
  if(previewDeskWidth(desk)!==measuredDeskWidth||(previewGutter&&desk.clientHeight>=previewGutter.fullHeight))schedulePreviewView(true);
 }).observe(desk);
}
$('look').onclick=()=>document.querySelector('.view').scrollIntoView();
$('edit').onclick=()=>window.scrollTo(0,0);

// A full check is reserved for explicit review and export, never the typing path.
function reviewLayout(m){
 return withMeasuredSheets(reviewLetterSheets,m);
}
function reviewLetterSheets(m){
 const pages=[...document.querySelectorAll('.paper')],issues=[];
 const text=[...$('sheets').querySelectorAll('[data-offset]')].map(n=>n.textContent).join('');
 if(!m.subject||!m.to||!m.body.length)issues.push('请填写主题、收文单位和正文');
 else if(text!==m.body.join(''))issues.push('正文与预览不一致');
 if($('sheets').querySelectorAll('.offices tr').length!==m.rows.length)issues.push('表头行数有误');
 const sign=$('sheets').querySelector('.sign');
 if(!sign||sign.textContent!==m.sign.join('')||!pages[pages.length-1]?.contains(sign))issues.push('落款或日期不完整');
 const g=m.geo;
 pages.forEach((p,i)=>{
  const footer=p.querySelector('.pagenum');
  if(footer?.textContent.replace(/\s/g,'')!=='第'+(i+1)+'页共'+pages.length+'页')issues.push('第 '+(i+1)+' 页页码异常');
  if(Math.abs(p.offsetWidth-layout.units.px(g.w))>1||Math.abs(p.offsetHeight-layout.units.px(g.h))>1)issues.push('页面尺寸异常');
  // Chromium includes the right padding after a wide centered table in
  // scrollWidth. Measure actual ink containers before calling it overflow.
  const grid=p.querySelector('.offices'),contentWidth=layout.units.px(g.width);
  let wide=p.querySelector('.code')?.scrollWidth>contentWidth+1;
  if(p.scrollWidth>p.clientWidth+1){
   if(grid&&officeGrid>g.width){
    const box=p.getBoundingClientRect(),table=grid.getBoundingClientRect();
    wide=wide||table.left<box.left-1||table.right>box.right+1||
     p.scrollWidth>p.clientWidth+layout.units.px(officeGrid-g.width)/2+2||
     [...p.children].some(el=>el!==grid&&el.scrollWidth>el.clientWidth+1);
   }else wide=true;
  }
  if(wide)issues.push('第 '+(i+1)+' 页内容过宽');
  const last=footer?.previousElementSibling;
  if(last&&last.getBoundingClientRect().bottom>footer.getBoundingClientRect().top+1)issues.push('第 '+(i+1)+' 页正文接近页码');
 });
 const report=$('report');
 const fmt=v=>layout.units.mm(v).toFixed(2);
 report.textContent=issues.length?[...new Set(issues)].slice(0,3).join('。'):'预览检查通过 · '+pages.length+' 页 · 版心宽 '+fmt(g.width)+' mm · 左右页边距 '+fmt(g.l)+' / '+fmt(g.r)+' mm。当前为模拟排版预览。可点“精准校验”核对实际分页。';
 report.hidden=false;
 return issues;
}
