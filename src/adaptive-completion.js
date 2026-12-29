// Explicit, local experimental preference for reviewed public word alternatives.
// No storage of text, document IDs, time, paths, keyboard history or model output.
const letterAdaptiveCompletion=(()=>{
 const KEY='letter.completion.preferences.v1',MAX_COUNT=31,WAIT=2000;
 const validID=/^w[0-9a-f]{8}$/;
 function createPreferences(publicIds,storage){
  const allowed=new Set(publicIds);
  if(allowed.size!==publicIds.length||allowed.size>1024||[...allowed].some(id=>!validID.test(id)))throw Error('invalid public IDs');
  let enabled=false,counts=new Map(),raw=null,available=!!storage,recoverable=false;
  function fail(){available=false;enabled=false;counts.clear();return false}
  function parse(value){
   if(value===null)return {enabled:false,counts:new Map()};
   if(typeof value!=='string'||value.length>24000)return null;
   try{
    const d=JSON.parse(value);
    if(!d||Object.keys(d).sort().join(',')!=='counts,enabled,v'||d.v!==1||typeof d.enabled!=='boolean'||!Array.isArray(d.counts)||d.counts.length>allowed.size)return null;
    const next=new Map();
    for(const row of d.counts){
     if(!Array.isArray(row)||row.length!==2)return null;
     const [id,n]=row;
     if(!allowed.has(id)||next.has(id)||!Number.isInteger(n)||n<1||n>MAX_COUNT)return null;
     next.set(id,n);
    }
    return {enabled:d.enabled,counts:next};
   }catch(_){return null}
  }
  if(storage)try{
   raw=storage.getItem(KEY);const state=parse(raw);
   if(!state){recoverable=true;fail()}else{enabled=state.enabled;counts=state.counts}
  }catch(_){fail()}
  function serialize(){return JSON.stringify({v:1,enabled,counts:[...counts].sort(([a],[b])=>a<b?-1:a>b?1:0)})}
  function persist(){
   if(!available)return false;
   try{
    // Never overwrite another window's newer preferences from stale state.
    if(storage.getItem(KEY)!==raw)return fail();
    const next=serialize();storage.setItem(KEY,next);raw=next;return true;
   }catch(_){return fail()}
  }
  function setEnabled(on){
   if(typeof on!=='boolean'||!available)return false;
   enabled=on;
   if(persist())return true;
   // Explicitly disabling should stay disabled after reload. If the same
   // stale enabled blob could not be replaced (e.g. quota), only remove our
   // own unchanged blob; never erase another window's newer preferences.
   if(!on&&storage)try{
    if(storage.getItem(KEY)===raw){storage.removeItem(KEY);raw=null;available=true;recoverable=false;return true}
   }catch(_){}
   return false;
  }
  function clear(){
   if(!available){
    if(!recoverable||!storage)return false;
    try{
     if(storage.getItem(KEY)!==raw){recoverable=false;return false}
     storage.removeItem(KEY);raw=null;available=true;recoverable=false;enabled=false;counts.clear();return true;
    }catch(_){return false}
   }
   counts.clear();return persist();
  }
  function change(id,delta){
   if(!enabled||!available||!allowed.has(id)||![1,-1].includes(delta))return 0;
   const old=counts.get(id)||0,n=Math.min(MAX_COUNT,Math.max(0,old+delta));
   if(n===old)return 0;
   if(n)counts.set(id,n);else counts.delete(id);
   return persist()?n-old:0;
  }
  function rank(rows){
   // Primary is immutable even when a learned alternative gets 31 accepts.
   // At most a single adjacent swap among alternatives of the same admitted
   // public anchor. No global or source-crossing preference.
   if(!Array.isArray(rows))return [];
   if(rows.length>5||rows.some(x=>!x||!allowed.has(x.id)))return rows.slice();
   const out=rows.slice();
   if(!enabled||!available)return out;
   for(let i=2;i<out.length;i++){
    const next=counts.get(out[i].id)||0,previous=counts.get(out[i-1].id)||0;
    if(next>=3&&next>=previous+2){[out[i-1],out[i]]=[out[i],out[i-1]];break}
   }
   return out;
  }
  return Object.freeze({enabled:()=>enabled&&available,available:()=>available,rank,
   setEnabled,clear,change,serialize,canClear:()=>available||recoverable,invalidate:()=>{recoverable=false;return fail()},
   count:()=>[...counts.values()].reduce((a,b)=>a+b,0)});
 }
 if(typeof document==='undefined')return Object.freeze({createPreferences,KEY,WAIT});
 let storage=null;try{storage=window.localStorage}catch(_){}
 // Keep the default-off path allocation-free until the settings are opened.
 // An existing explicitly saved preference is still restored immediately.
 // Cross-window changes before initialization fail closed, just like a
 // change after initialization; do not adopt another window's state.
 let prefs=null,initialRaw=null,invalidated=false;
 try{initialRaw=storage?.getItem(KEY)??null}catch(_){invalidated=true}
 function prepare(){
  if(!prefs){
   try{if((storage?.getItem(KEY)??null)!==initialRaw)invalidated=true}catch(_){invalidated=true}
   prefs=createPreferences(letterProfessionalWordCandidates.learningIds,storage);
   if(invalidated)prefs.invalidate();
  }
  return prefs;
 }
 if(initialRaw!==null||invalidated)prepare();
 let tracker=null,timer=null,dialog=null,checkbox=null,status=null,clearButton=null;
 function reset(){
  if(timer!==null){clearTimeout(timer);timer=null}
  tracker=null;
 }
 function msg(key,raw,values){
  return globalThis.letterAppLocale?.text?.('learn.'+key,raw,values)||raw;
 }
 function sentence(a,b){
  return a+(/[.!?]$/.test(a)?' ':'')+b;
 }
 function refresh(){
  if(!checkbox)return;
  checkbox.checked=prefs.enabled();checkbox.disabled=!prefs.available();clearButton.disabled=!prefs.canClear();
  if(prefs.available()){
   const count=prefs.count();
   status.textContent=msg('total','本机已确认采纳次数：'+count+'。首选不变，仅调整少量专业备选。',{count});
  }else status.textContent=prefs.canClear()?msg('invalid','原偏好数据格式异常，可明确清空后再开启。'):
   msg('unavailable','本机偏好储存不可用或其他窗口已更改，请刷新后重试。');
 }
 function mounted(){
  const footer=document.querySelector('footer.byline');
  if(!footer||document.getElementById('letterLearnSettings'))return;
  const open=document.createElement('button');open.type='button';open.id='letterLearnSettings';open.className='link';open.setAttribute('aria-haspopup','dialog');
  function setName(){
   open.textContent=globalThis.letterAppLocale?.text?.('surface.learnButton','联想设置')||'联想设置';
  }
  setName();
  document.addEventListener('la-locale-change',setName);
  footer.insertBefore(open,footer.querySelector('#guideButton'));
  open.addEventListener('click',()=>{reset();prepare();mountDialog();refresh();if(typeof dialog.showModal==='function'){if(!dialog.open)dialog.showModal()}else dialog.setAttribute('open','')});
 }
 function mountDialog(){
  if(dialog)return;
  dialog=document.createElement('dialog');dialog.id='letterLearnDialog';
  const title=document.createElement('h3'),explain=document.createElement('p');
  const label=document.createElement('label'),caption=document.createTextNode('');
  checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.id='letterLearnToggle';label.append(checkbox,caption);
  status=document.createElement('p');status.id='letterLearnStatus';status.setAttribute('role','status');
  clearButton=document.createElement('button');clearButton.type='button';clearButton.id='letterLearnClear';
  const close=document.createElement('button');close.type='button';close.id='letterLearnClose';
  dialog.append(title,explain,label,status,clearButton);
  globalThis.letterFormFields?.mountSuggestionPreferences?.(dialog);
  dialog.append(close);document.body.append(dialog);
  function labels(){
   dialog.lang=globalThis.letterAppLocale?.get?.().ui||'zh-Hans-CN';
   title.textContent=msg('heading','本机词语联想偏好');dialog.setAttribute('aria-label',title.textContent);
   const privacy=msg('privacy','仅记住明确采纳的公开专业词编号和次数，原文不保存、不联网、不读取历史稿。首选和专业语境规则不变。');
   explain.textContent=globalThis.letterPersonal?privacy:sentence(msg('off','默认关闭。'),privacy);
   caption.data=' '+msg('toggle','启用本机备选词学习（实验）');
   clearButton.textContent=msg('clear','清空已学习次数');
   close.textContent=globalThis.letterAppLocale?.text?.('menu.close','关闭')||'关闭';
   refresh();
  }
  labels();
  document.addEventListener('la-locale-change',labels);
  close.addEventListener('click',()=>{if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open')});
  checkbox.addEventListener('change',()=>{reset();prefs.setEnabled(checkbox.checked);refresh();globalThis.letterCompletion?.clear()});
  clearButton.addEventListener('click',()=>{reset();prefs.clear();refresh();globalThis.letterCompletion?.clear()});
 }
 mounted();
 function rows(kind,prefix,source,options){
  return source==='word'&&prefs?.enabled()?letterProfessionalWordCandidates.learningRows(kind,prefix,options):null;
 }
 function rank(kind,prefix,source,options){
  const r=rows(kind,prefix,source,options);return r?prefs.rank(r).map(x=>x.suffix):options;
 }
 function intact(t,checkCaret=true){
  const f=t.field;
  return prefs.enabled()&&!document.hidden&&document.activeElement===f&&f.isConnected&&
    t.sameContext()&&f.value.length===t.newLength&&f.value.slice(t.pos,t.pos+t.suffix.length)===t.suffix&&
    (!checkCaret||(f.selectionStart===t.pos+t.suffix.length&&f.selectionEnd===f.selectionStart));
 }
 function accepted({field,kind,prefix,source,options,selected,pos,oldLength,sameContext}){
  reset();
  const r=rows(kind,prefix,source,options),id=r?.find(x=>x.suffix===selected)?.id;
  if(!id||typeof sameContext!=='function'||!Number.isInteger(oldLength)||!Number.isInteger(pos)||pos<0||pos>oldLength)return;
  // Only transient proof of the public insertion. No original value,
  // document ID or preceding text is retained.
  const t={field,id,pos,suffix:selected,newLength:oldLength+selected.length,sameContext,delta:0,undo:false};
  if(!intact(t))return;
  tracker=t;timer=setTimeout(()=>{
   timer=null;if(tracker!==t||!intact(t)){reset();return}
   t.delta=prefs.change(t.id,1);refresh();
   if(t.delta!==1)reset();
  },WAIT);
 }
 function retractable(type){return type==='historyUndo'||['deleteContentBackward','deleteContentForward','deleteByCut','deleteContent','deleteWordBackward','deleteWordForward'].includes(type)}
 document.addEventListener('beforeinput',e=>{
  const t=tracker;if(!t)return;
  // Any other edit invalidates association; pending insertions never learn.
  if(e.target!==t.field||!e.isTrusted||t.delta!==1||!retractable(e.inputType)||!intact(t,false)){reset();return}
  const f=t.field,caret=t.pos+t.suffix.length;
  if(f.selectionStart!==caret||f.selectionEnd!==caret){
   if(f.selectionStart!==t.pos||f.selectionEnd!==caret){reset();return}
  }
  t.undo=true;
 },true);
 document.addEventListener('input',e=>{
  const t=tracker;if(!t)return;
  if(e.target===t.field&&e.isTrusted&&t.delta===1&&t.undo&&retractable(e.inputType)&&
     t.field.value.length<t.newLength&&t.field.value.slice(t.pos,t.pos+t.suffix.length)!==t.suffix){
   prefs.change(t.id,-1);refresh();
  }
  reset();
 },true);
 document.addEventListener('selectionchange',()=>{
  const t=tracker;if(!t||t.undo)return;
  if(intact(t))return;
  // After confirmation an exact selection of the inserted public text can
  // still be immediately deleted. Any other movement forgets the proof.
  if(t.delta===1&&intact(t,false)&&t.field.selectionStart===t.pos&&t.field.selectionEnd===t.pos+t.suffix.length)return;
  reset();
 });
 document.addEventListener('compositionstart',reset,true);
 document.addEventListener('focusout',e=>{if(tracker?.field===e.target)reset()},true);
 window.addEventListener('blur',reset);window.addEventListener('pagehide',reset);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()});
 window.addEventListener('storage',e=>{if(e.key===KEY||e.key===null){reset();invalidated=true;prefs?.invalidate();refresh();globalThis.letterCompletion?.clear()}});
 globalThis.letterPersonal?.bindLearning({
  enabled:()=>prepare().enabled(),available:()=>prepare().available(),
  setEnabled(value){
   reset();
   const ok=prepare().setEnabled(value);
   refresh();globalThis.letterCompletion?.clear();
   return ok;
  }
 },initialRaw!==null||invalidated);
 return Object.freeze({rank,accepted,contextChanged:reset});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterAdaptiveCompletion;
