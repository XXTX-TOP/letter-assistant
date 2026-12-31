// Home-only draft workspace. No editor instance, shared autosave, storage or messaging.
;(()=>{
 'use strict';
 const maxOpen=12, maxRecent=6, maxBytes=4*1024*1024;
 const keys=['subject','body'];
 const limits={subject:180,body:50000};
 function blank(){
  const now=new Date();
  const date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
  return {version:1,template:'legacy',mode:'both',footerMode:'standard',level:'普通',
   subject:'',to:'',numberYear:'',numberMonth:'',seq:'',date,body:'',closing:'',attachment:'',
   org:'',branch:'',stem:'',agent:'',receiver:'',salute:'auto',signDate:date,sync:true,embed:false,blocks:[]};
 }
 // The home route can be active before letter.js is loaded. Accept only the
 // complete editor v1 shape. Preserve opaque fields, never render HTML or images.
 function parse(text){
  const data=JSON.parse(text.replace(/^\uFEFF/,''));
  if(!data||data.version!==1||data.format!==undefined||!Array.isArray(data.blocks)||
     data.blocks.length>80||!['普通','加急','紧急'].includes(data.level)||
     !['both','one'].includes(data.mode)||!['auto','colon','zhi'].includes(data.salute)||
     Object.entries(blank()).some(([k,v])=>typeof data[k]!==typeof v)||
     keys.some(k=>data[k].length>limits[k])||/[\n\r]/.test(data.subject)||/\r/.test(data.body))
   throw Error('draft');
  if(typeof letterTools!=='undefined')letterTools.validateDraft(structuredClone(data));
  return data;
 }
 function element(parent,tag,cls='',text=''){
  const node=parent.ownerDocument.createElement(tag);
  node.className=cls;
  if(text)node.textContent=text;
  parent.append(node);
  return node;
 }
 function button(parent,label,fn,cls=''){
  const b=element(parent,'button',cls,label);
  b.type='button';
  b.onclick=fn;
  return b;
 }
 function stop(e){
  e.preventDefault();
  e.stopPropagation();
 }
 function snapshot(t){
  return {subject:t.data.subject,body:t.data.body,field:t.field,start:t.start,end:t.end,scroll:t.scroll};
 }
 const dirty=t=>t.data.subject!==t.saved.subject||t.data.body!==t.saved.body;
 const name=t=>t.data.subject.trim()||'未命名函件 '+t.id;
 function makePanel(parent,t,changed){
  const pane=element(parent,'section','lt-panel');
  const page=element(pane,'div','lt-paper');
  const fields={};
  const lifetime=new AbortController();
  const note=element(page,'div','lt-kicker','工作联系函  /  标题与正文');
  if(t.imported)note.textContent+=' · 另存将保留收发信息和 '+t.data.blocks.length+' 组附图或点位';
  let lastInput=null, composing=false;
  function remember(){
   const el=fields[t.field];
   t.start=el.selectionStart;t.end=el.selectionEnd;t.scroll=fields.body.scrollTop;
  }
  function restore(){
   const el=fields[t.field];
   const {start,end,scroll}=t;
   el.focus({preventScroll:true});
   el.setSelectionRange(start,end);
   fields.body.scrollTop=scroll;
   remember();
  }
  function record(key,initial,type){
   const el=fields[key];
   if(el.value===t.data[key])return;
   const stamp=Date.now();
   if(type!=='insertText'||lastInput?.key!==key||lastInput.end!==initial.start||
      initial.start!==initial.end||stamp-lastInput.stamp>750){
    t.undo.push(initial);
    if(t.undo.length>60)t.undo.shift();
   }
   t.redo.length=0;
   t.data[key]=el.value;
   remember();
   lastInput=type==='insertText'?{key,end:t.end,stamp}:null;
   changed();
  }
  function history(back){
   if(composing)return;
   const from=back?t.undo:t.redo;
   if(!from.length)return;
   remember();
   (back?t.redo:t.undo).push(snapshot(t));
   const state=from.pop();
   for(const k of keys)fields[k].value=t.data[k]=state[k];
   t.field=state.field;t.start=state.start;t.end=state.end;t.scroll=state.scroll;
   lastInput=null;
   restore();changed();
  }
  for(const key of keys){
   const title=key==='subject';
   const el=fields[key]=element(page,title?'input':'textarea','lt-'+key);
   el.placeholder=title?'输入函件主题':'从这里开始起草正文…';
   el.setAttribute('aria-label',title?'函件主题':'函件正文');
   el.autocomplete='off';el.spellcheck=false;el.maxLength=limits[key];el.value=t.data[key];
   el.readOnly=!!t.data.marks?.[key]?.length;
   if(el.readOnly)note.textContent+=' · '+(title?'主题':'正文')+'含格式，请在原编辑器修改';
   let prior;
   el.onfocus=()=>{t.field=key;remember()};
   el.onblur=()=>{remember();lastInput=null};
   el.addEventListener('compositionstart',()=>{
    remember();prior=snapshot(t);composing=true;changed();
   },{signal:lifetime.signal});
   el.addEventListener('compositionend',()=>{
    composing=false;record(key,prior||snapshot(t),'composition');prior=null;changed();
   },{signal:lifetime.signal});
   el.onbeforeinput=e=>{
    if(composing||e.isComposing)return;
    if(e.inputType==='historyUndo'||e.inputType==='historyRedo'){
     stop(e);history(e.inputType==='historyUndo');return;
    }
    remember();prior=snapshot(t);
   };
   el.oninput=e=>{
    if(composing||e.isComposing)return;
    record(key,prior||snapshot(t),e.inputType);prior=null;
   };
   el.ondragstart=stop;el.ondrop=stop;
  }
  // Retire DOM listeners before handing the model to another owner. Late input
  // or history events on a detached field must never edit the live document.
  function retire(){
   lifetime.abort();
   for(const el of Object.values(fields)){
    el.oninput=el.onbeforeinput=el.onfocus=el.onblur=null;
    el.value='';
   }
   pane.remove();
  }
  return {pane,restore,remember,history,retire,get composing(){return composing}};
 }
 let workspace=null;
 function open(){
  if(workspace)return true;
  const center=globalThis.letterDocumentCenter;
  if(center&&!center.state().home)return false;
  const host=document.getElementById('documentRoot')||document.body;
  if(host.hidden||document.querySelector('dialog[open]'))return false;
  const origin=document.activeElement;
  const dialog=element(host,'dialog','lt-work');
  dialog.setAttribute('aria-label','多文档工作台');
  const bar=element(dialog,'header','lt-bar');
  const back=button(bar,'‹ 文档中心',()=>exit());
  element(bar,'strong','','多文档工作台');
  const newButton=button(bar,'＋ 新建',()=>add(blank()));
  const importButton=button(bar,'打开草稿',()=>choose(false));
  const reopen=button(bar,'最近关闭',recent);
  const pref=element(bar,'label','lt-pref');
  const middle=element(pref,'input');middle.type='checkbox';
  pref.append('中键关闭');
  const strip=element(dialog,'div','lt-tabs');
  strip.setAttribute('aria-label','打开的文档');
  const tools=element(dialog,'div','lt-tools');
  const undo=button(tools,'撤销',()=>edit()?.history(true));
  const redo=button(tools,'重做',()=>edit()?.history(false));
  const pin=button(tools,'固定',()=>{current.pinned=!current.pinned;organize()});
  const group=button(tools,'分组',grouping);
  const left=button(tools,'左移',()=>step(-1));
  const right=button(tools,'右移',()=>step(1));
  const split=button(tools,'分离窗口',detach);
  const close=button(tools,'关闭标签',()=>closeTab(current));
  const check=button(tools,'核对副本',()=>choose(true));
  const save=button(tools,'另存草稿',saveCopy,'lt-primary');
  const stage=element(dialog,'div','lt-stage');
  const empty=element(stage,'div','lt-empty');
  element(empty,'h2','','继续写一份工作联系函');
  element(empty,'p','','新建或打开 .草稿.json，分别编辑主题和正文。');
  button(empty,'新建函件',()=>add(blank()),'lt-primary');
  const foot=element(dialog,'footer','lt-foot');
  const status=element(foot,'span');
  status.setAttribute('role','status');
  const count=element(foot,'span');
  const picker=element(dialog,'input');
  picker.type='file';picker.hidden=true;picker.accept='.json';
  const tabs=[],closed=[];
  let current=null,serial=0,popup=null,ask=null,reading=false,drag=null;
  const edit=()=>current&&current!==popup?.tab?current.view:null;
  const locked=()=>reading||ask||edit()?.composing||popup?.view.composing;
  const announce=message=>{status.textContent=message};
  function promptBox(title,message,options){
   if(locked())return;
   const box=ask=element(dialog,'dialog','lt-question');
   const heading=element(box,'h2','',title);
   box.setAttribute('aria-label',heading.textContent);
   element(box,'p','',message);
   const input=element(box,'div','lt-options');
   function cancel(){box.close();box.remove();ask=null}
   box.oncancel=e=>{stop(e);cancel()};
   button(input,'取消',cancel);
   for(const [label,fn] of options)button(input,label,()=>{cancel();fn()});
   box.showModal();
   return box;
  }
  function sync(){
   const t=current;
   if(!workspace)return;
   const frozen=!!(reading||edit()?.composing||popup?.view.composing);
   for(const item of tabs){
    const text=(item.pinned?'◆ ':'')+(item===popup?.tab?'↗ ':'')+name(item)+(dirty(item)?' •':'');
    if(item.label.textContent!==text)item.label.textContent=item.label.title=text;
    item.label.setAttribute('aria-pressed',String(item===t));
    item.label.disabled=frozen;item.close.disabled=frozen||item===popup?.tab;
   }
   for(const b of [back,newButton,importButton,reopen])b.disabled=frozen;
   reopen.disabled=frozen||!closed.length;
   reopen.textContent='最近关闭 ('+closed.length+')';
   for(const b of tools.children)b.disabled=frozen||!edit();
   split.disabled=frozen||!t||!!popup&&popup.tab!==t;
   split.textContent=t&&t===popup?.tab?'收回窗口':'分离窗口';
   empty.hidden=!!t;
   count.textContent=t?(dirty(t)?'未保存 · ':'')+t.data.body.length+' 字符':'';
   if(!t)return;
   pin.textContent=t.pinned?'取消固定':'固定';
   if(!frozen&&edit()){
    undo.disabled=!t.undo.length;redo.disabled=!t.redo.length;
    left.disabled=!neighbor(-1);right.disabled=!neighbor(1);
   }
  }
  function select(t){
   if(locked()||!tabs.includes(t))return;
   if(current!==t){
    edit()?.remember();
    if(current)current.view.pane.hidden=true;
    current=t;
   }
   t.view.pane.hidden=false;
   sync();
   t.label.scrollIntoView({block:'nearest',inline:'nearest'});
   if(edit()){
    announce('仅在本次工作台保留修改。另存后可从文档中心打开副本，继续排版。');
    t.view.restore();
   }else announce('本稿正在独立窗口中编辑，请先收回再保存。');
  }
  function neighbor(direction){
   const other=tabs[tabs.indexOf(current)+direction];
   return other&&other.pinned===current.pinned&&other.group===current.group?other:null;
  }
  function step(dir){
   const other=neighbor(dir);
   if(other)move(current,other);
  }
  function move(t,target){
   if(locked()||!tabs.includes(t)||t===target)return;
   if(t.pinned!==target.pinned||t.group!==target.group){
    announce('请在同一分组及固定区域内排序。');return;
   }
   const i=tabs.indexOf(target);
   tabs.splice(tabs.indexOf(t),1);tabs.splice(i,0,t);
   organize();
  }
  function organize(){
   const groups=[...new Set(tabs.map(t=>t.group))];
   tabs.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||groups.indexOf(a.group)-groups.indexOf(b.group));
   strip.replaceChildren();
   let last;
   for(const item of tabs){
    if(item.group&&(last?.group!==item.group||last.pinned!==item.pinned))element(strip,'span','lt-group',item.group);
    last=item;
    strip.append(item.head);
   }
   if(current)select(current);else sync();
  }
  function add(data,t,imported=false){
   if(locked())return;
   if(tabs.length>=maxOpen){announce('最多同时打开 12 份，请先关闭一份。');return}
   if(!t){
    t={id:++serial,data,imported,field:'subject',start:0,end:0,scroll:0,group:'',pinned:false,undo:[],redo:[]};
    t.saved=snapshot(t);
   }else closed.splice(closed.indexOf(t),1);
   const head=t.head=element(strip,'div','lt-head');
   t.label=button(head,'',()=>select(t),'lt-tab');
   t.close=button(head,'×',()=>closeTab(t),'lt-close');
   t.close.setAttribute('aria-label','关闭此标签');
   head.draggable=true;
   head.onauxclick=e=>{if(e.button===1&&middle.checked){stop(e);closeTab(t)}};
   head.ondragstart=e=>{
    if(locked()){stop(e);return}
    drag=t;
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('application/x-letter-tab','move');
   };
   head.ondragend=()=>{drag=null};
   head.ondragover=e=>{if(drag)stop(e)};
   head.ondrop=e=>{stop(e);if(drag)move(drag,t);drag=null};
   t.view=makePanel(stage,t,sync);
   t.view.pane.hidden=true;
   tabs.push(t);select(t);organize();
  }
  function grouping(){
   let field;
   const box=promptBox('标签分组','填写组名，或选择已有分组。留空即可移出分组。',[
    ['应用',()=>{current.group=field.value.trim();organize()}]
   ]);
   if(!box)return;
   field=element(box,'input','lt-name');field.maxLength=20;field.value=current.group;
   field.setAttribute('aria-label','组名');
   box.insertBefore(field,box.lastElementChild.previousElementSibling);
   const names=element(box,'div','lt-options');
   for(const text of new Set(tabs.map(t=>t.group).filter(Boolean)))button(names,text,()=>{field.value=text});
   field.focus();field.select();
  }
  function recent(){
   promptBox('最近关闭','只在本次工作台中保留，• 表示未保存。',closed.map(t=>[
    name(t)+(dirty(t)?' •':''),()=>add(null,t)
   ]));
  }
  function closeTab(t){
   if(locked()||!t||!tabs.includes(t)||t===popup?.tab)return;
   const victim=closed.length===maxRecent?closed.findLast(item=>!dirty(item)):null;
   const full=closed.length===maxRecent&&!victim;
   function remove(){
    if(victim)closed.splice(closed.indexOf(victim),1);
    if(current===t)t.view.remember();
    const at=tabs.indexOf(t);
    tabs.splice(at,1);if(!full)closed.unshift(t);
    t.view.retire();t.head.remove();
    delete t.view;delete t.head;delete t.label;delete t.close;
    if(current===t)current=tabs[at]||tabs.at(-1)||null;
    organize();
    announce(full?'已关闭。':'已移至最近关闭，退出工作台后不再保留。');
   }
   if(full){
    if(dirty(t))announce('最近关闭中已有六份未保存稿，请先另存当前稿。');
    else promptBox('关闭标签？','最近关闭已满，本稿关闭后不会在列表中保留。',[['关闭此稿',remove]]);
   }else if(dirty(t)||t.pinned)promptBox('关闭标签？',name(t)+' 将保留在最近关闭中。'+(dirty(t)?'修改尚未保存。':''),[
    ['移至最近关闭',remove],...(dirty(t)?[['先另存',()=>{select(t);saveCopy()}]]:[])
   ]);
   else remove();
  }
  function choose(verify){
   if(locked()||verify&&!edit())return;
   if(!verify&&tabs.length>=maxOpen){announce('请先关闭一份文稿。');return}
   const target=verify?current:null;
   picker.value='';
   picker.onchange=async()=>{
    const file=picker.files[0];
    if(!file||locked()||workspace!==dialog||target&&current!==target)return;
    picker.value='';
    if(file.size>maxBytes){announce('单份草稿上限 4 MiB，请用原编辑器打开大文件。');return}
    reading=true;stage.inert=true;sync();
    let data;
    try{
     const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
     if(target){
      if(text!==JSON.stringify(target.data))throw Error('mismatch');
      target.saved=snapshot(target);
      announce('已核对所选副本，内容与当前稿一致。');
     }else data=parse(text);
    }catch{
     announce(target?'副本不一致或无法读取，未变更保存状态。':'无法读取，请选择完整的工作联系函 v1 草稿。其他文种请回首页打开。');
    }finally{reading=false;stage.inert=false;sync()}
    if(data)add(data,null,true);
   };
   picker.click();
  }
  function saveCopy(){
   if(locked()||!edit())return;
   const t=current;
   const text=JSON.stringify(t.data);
   const blob=new Blob([text],{type:'application/json'});
   if(blob.size>maxBytes){announce('草稿超过 4 MiB，请缩短新增内容后再保存。');return}
   const filename='工作联系函-'+t.id+'-'+Date.now()+'.草稿.json';
   if(typeof window.showSaveFilePicker!=='function'){
    const a=element(dialog,'a');
    a.download=filename;
    a.href=URL.createObjectURL(blob);
    try{a.click();announce('已请求下载。请点「核对副本」选择下载文件，核对成功后才标记为已保存。')}
    finally{a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
    return;
   }
   reading=true;stage.inert=true;sync();
   (async()=>{
    try{
     const handle=await window.showSaveFilePicker({suggestedName:filename,types:[
      {description:'工作联系函草稿',accept:{'application/json':['.json']}}
     ]});
     if((await handle.getFile()).size){announce('已停止写入，请另选新文件，避免覆盖原件。');return}
     const writer=await handle.createWritable();
     try{await writer.write(blob);await writer.close()}
     catch(err){await writer.abort().catch(()=>{});throw err}
     const saved=await handle.getFile();
     if(saved.size!==blob.size||await saved.text()!==text||JSON.stringify(t.data)!==text)throw Error('verify');
     t.saved=snapshot(t);
     announce('草稿已保存，回读内容一致。');
    }catch(e){announce(e.name==='AbortError'?'已取消另存。':'未能确认保存成功，请保留当前标签。')}
    finally{reading=false;stage.inert=false;sync()}
   })();
  }
  function detach(){
   if(locked()||!current)return;
   if(popup){if(current===popup.tab)join(popup);return}
   promptBox('分离当前稿件？','编辑权会移至独立窗口，原标签暂停编辑。关闭独立窗口会收回稿件。请保持主窗口打开。',[
    ['分离',()=>splitWindow(current)]
   ]);
  }
  function splitWindow(t){
   let win;
   try{
    win=window.open('about:blank','_blank','popup,width=850,height=760');
    if(!win||win.closed)throw Error('blocked');
    win.opener=null;
    const doc=win.document;
    doc.title='工作联系函 · 独立编辑';
    // Only the scoped stylesheet travels. Never clone the editor, fonts or scripts.
    const sheet=Array.from(document.styleSheets).find(s=>{
     try{return [...s.cssRules].some(r=>r.selectorText?.startsWith('.lt-work'))}catch{return false}
    });
    if(!sheet)throw Error('style');
    element(doc.head,'style','',[...sheet.cssRules].filter(r=>r.cssText.includes('.lt-work')).map(r=>r.cssText).join('\n'));
    const root=element(doc.body,'main','lt-work lt-child');
    const bar=element(root,'header','lt-bar');
    element(bar,'strong','','独立编辑');
    const entry={win,tab:t};
    const merge=button(bar,'收回主窗口',()=>join(entry),'lt-primary');
    const undoChild=button(bar,'撤销',()=>entry.view.history(true));
    const redoChild=button(bar,'重做',()=>entry.view.history(false));
    element(bar,'span','','修改保留在主窗口，收回后另存。');
    function update(){
     if(popup!==entry)return;
     merge.disabled=entry.view.composing;
     undoChild.disabled=merge.disabled||!t.undo.length;
     redoChild.disabled=merge.disabled||!t.redo.length;
     sync();
    }
    t.view.remember();
    entry.view=makePanel(root,t,update);
    root.onkeydown=e=>keysFor(e,entry.view,true);
    root.ondragover=root.ondrop=stop;
    win.addEventListener('pagehide',()=>join(entry,true),{once:true});
    t.view.retire();
    const pane=element(stage,'div','lt-empty');
    element(pane,'h2','','本稿已移至独立窗口');
    button(pane,'收回并继续编辑',()=>join(entry),'lt-primary');
    t.view={pane};
    popup=entry;
    entry.view.restore();update();
    announce('独立窗口正在编辑，主窗口保持打开。');
   }catch{
    if(popup?.win===win&&popup)join(popup,true);
    win?.close();
    announce('此环境无法分离窗口，请在当前标签继续编辑。');
   }
  }
  function join(entry,leaving=false){
   if(popup!==entry||(!leaving&&entry.view.composing))return;
   const t=entry.tab;
   entry.view.remember();
   entry.view.retire();
   popup=null;
   t.view.pane.remove();
   t.view=makePanel(stage,t,sync);
   t.view.pane.hidden=current!==t;
   if(!leaving)entry.win.close();
   if(!leaving&&!ask&&!reading)select(t);
   else if(current===t&&!ask&&!reading)t.view.restore();
   sync();announce('稿件已收回主窗口，未确认的输入法组词不会写入。');
  }
  function unsaved(){return [...tabs,...closed].filter(dirty)}
  function beforeLeave(e){
   if(reading||popup||edit()?.composing||unsaved().length){e.preventDefault();e.returnValue=true}
  }
  function exit(){
   if(locked())return;
   if(popup){select(popup.tab);announce('请先收回独立窗口，再退出工作台。');return}
   const pending=unsaved();
   function finish(){
    window.removeEventListener('beforeunload',beforeLeave);
    window.removeEventListener('pagehide',pageHide);
    for(const tab of tabs)tab.view.retire();
    dialog.close();dialog.remove();
    tabs.length=closed.length=0;current=drag=workspace=null;
    origin?.focus?.();
   }
   if(!pending.length){finish();return}
   promptBox('退出并放弃未保存的修改？','共 '+pending.length+' 份未保存或未核对（含最近关闭）。退出后无法恢复。',[
    ['查看未保存稿',()=>{
     const t=pending[0];
     if(tabs.includes(t))select(t);else add(null,t);
    }],['放弃修改并退出',finish]
   ]);
  }
  function pageHide(){
   if(!popup)return;
   const entry=popup;
   join(entry,true);
   entry.win.close();
  }
  function keysFor(e,view,child=false){
   e.stopPropagation();
   if(e.isComposing||e.keyCode===229||view?.composing||ask||e.altKey||!(e.ctrlKey||e.metaKey))return;
   const k=e.key.toLowerCase();
   if(!['s','o','n','z','y'].includes(k))return;
   e.preventDefault();
   if(reading||e.repeat)return;
   if(k==='z'||k==='y')view?.history(k==='z'&&!e.shiftKey);
   else if(child){if(k==='s'){join(popup);announce('稿件已收回，请在主窗口另存草稿。')}}
   else if(k==='s')saveCopy();
   else if(k==='o')choose(false);
   else add(blank());
  }
  dialog.onkeydown=e=>keysFor(e,edit());
  dialog.oncancel=e=>{stop(e);if(!ask)exit()};
  dialog.ondrop=dialog.ondragover=stop;
  window.addEventListener('beforeunload',beforeLeave);
  window.addEventListener('pagehide',pageHide);
  workspace=dialog;
  dialog.showModal();
  add(blank());
  return true;
 }
 globalThis.letterTabs=Object.freeze({open,get isOpen(){return !!workspace}});
})();
