// Home-only draft workspace. No editor instance, shared autosave or cross-window messaging.
;(()=>{
 'use strict';
 const maxOpen=12, maxRecent=6, maxBytes=4*1024*1024;
 const keys=['subject','body'];
 const limits={subject:180,body:50000};
 // A project draft keeps its original shape. Only its two text fields are
 // projected into the panel; derived titles and generated marks are not safe.
 const layouts=new Map([['公告','plain'],['通知','plain'],['对外通知','plain'],['温馨提示','plain'],
  ['通报','plain'],['报告','report'],['会议纪要','minutes']]);
 const project=d=>d.format==='project-document/v1';
 const field=(d,k)=>k==='subject'&&project(d)?'title':k;
 const subject=d=>d[field(d,'subject')];
 const protectedField=(d,k)=>!!d.marks?.[field(d,k)]?.length;
 function requireDraft(condition){if(!condition)throw Error('draft')}
 function projectDraft(d){
  requireDraft(layouts.has(d.kind)&&layouts.get(d.kind)===d.layout&&!Object.hasOwn(d,'generated'));
  // The centre starts before the editor. Only permit the portable v1 subset
  // on cold start. When loaded, the editor's own normalizer is authoritative.
  const text={title:180,to:150,number:68,date:10,issuer:95,dept:80,contact:240,body:50000,closing:300,attachments:3000,
   venue:90,clock:80,host:90,recorder:90,attendees:1400,excused:1000,theme:400,recordCode:30,effective:25,
   tableTitle:100,afterTable:10000,confirmation:900,scope:500,period:250,masthead:100};
  const enums={standard:['company','official','custom'],box:['normal','large','none'],pageStyle:['none','total','dash','single'],
   family:['仿宋_GB2312','宋体'],grid:['tasks','handover','action','approval','custom']};
  const ranges={size:[10.5,18],leading:[14,42],indent:[0,4],top:[16,45],bottom:[16,45],left:[16,42],right:[16,42]};
  const flags=['embed','weekday','branding','showDate'];
  const allowed=new Set(['format','kind','layout','rows','headers','marks','typography',...flags,
   ...Object.keys(text),...Object.keys(enums),...Object.keys(ranges)]);
  if(['公告','通知','对外通知','温馨提示'].includes(d.kind)){
   allowed.add('noticeLogos');
   requireDraft(d.noticeLogos&&Object.keys(d.noticeLogos).length===2);
   requireDraft([d.noticeLogos.left,d.noticeLogos.right].every(x=>['none','north','key'].includes(x)));
  }
  requireDraft(Object.keys(d).every(k=>allowed.has(k))&&flags.every(k=>typeof d[k]==='boolean'));
  for(const [k,max] of Object.entries(text)){
   requireDraft(typeof d[k]==='string'&&d[k].length<=max&&!/[\x00-\x08\x0b-\x1f\ufffe\uffff]/.test(d[k]));
   if(!['body','attachments','afterTable','confirmation','attendees','excused'].includes(k))requireDraft(!d[k].includes('\n'));
  }
  for(const [k,list] of Object.entries(enums))requireDraft(list.includes(d[k]));
  for(const [k,[lo,hi]] of Object.entries(ranges))requireDraft(d[k]>=lo&&d[k]<=hi&&Number.isFinite(d[k])&&Number.isInteger(d[k]*2));
  requireDraft(d.standard!=='custom'||d.leading>=d.size+2);
  requireDraft(!d.date||/^(?:19|[2-9]\d)\d\d-\d\d-\d\d$/.test(d.date)&&new Date(d.date).toISOString().startsWith(d.date));
  const row=(r,n)=>Array.isArray(r)&&r.length===3&&r.every(v=>typeof v==='string'&&v.length<=n&&!/[\r\n]/.test(v));
  requireDraft(row(d.headers,28)&&d.headers.every(v=>v.trim())&&Array.isArray(d.rows)&&d.rows.length<=200&&d.rows.every(r=>row(r,200)));
  if(typeof projectDocs!=='undefined')projectDocs.normalize(structuredClone(d));
  // No guessing font IDs, special ranges or custom image metadata.
  requireDraft(d.typography===undefined&&(d.marks===undefined||d.marks&&typeof d.marks==='object'&&!Array.isArray(d.marks)));
  let count=0;
  for(const [key,list] of Object.entries(d.marks||{})){
   requireDraft(Object.hasOwn(text,key)&&Array.isArray(list)&&list.length>0&&list.length<=10000);
   let end=0;
   for(const range of list){
    requireDraft(Array.isArray(range)&&range.length===4&&++count<=10000);
    const [a,b,f,c]=range;
    requireDraft(Number.isInteger(a)&&Number.isInteger(b)&&a>=end&&a<b&&b<=d[key].length&&
     !/[\udc00-\udfff]/.test(d[key].charAt(a)+d[key].charAt(b))&&Number.isInteger(f)&&f>=0&&f<=15&&
     (f&5)!==5&&(f&10)!==10&&typeof c==='string'&&/^(?:[0-9A-F]{6})?$/.test(c)&&(f||c));
    end=b;
   }
  }
  return d;
 }
 const temporary=t=>t.reader||t.excerpt;
 // One dedicated local checkpoint. A fresh revision on every write prevents
 // another tab (including a stale session after deletion) from overwriting it.
 const maxPack=8*1024*1024;
 function conflict(){return Error('conflict')}
 function checkpoint(expected,write){
  return new Promise((resolve,reject)=>{
   const req=indexedDB.open('letter.tabs.recovery.v1',1);
   let blocked=false;
   req.onblocked=()=>{blocked=true;reject(Error('blocked'))};
   req.onerror=()=>reject(req.error);
   req.onupgradeneeded=()=>req.result.createObjectStore('session');
   req.onsuccess=()=>{
    const db=req.result;
    if(blocked){db.close();return}
    try{
     const tx=db.transaction('session',write===undefined?'readonly':'readwrite');
     const store=tx.objectStore('session'),get=store.get('workspace');
     let result,failure;
     tx.oncomplete=()=>resolve(result);
     tx.onabort=()=>reject(failure||tx.error||Error('abort'));
     get.onsuccess=()=>{
      result=get.result;
      if(write===undefined)return;
      if((expected===null?result!==undefined:!expected||result?.revision!==expected)){
       failure=conflict();tx.abort();return;
      }
      if(write===null){store.delete('workspace');return}
      if(result?.text===write)return;
      try{
       result={revision:crypto.randomUUID(),text:write};
       store.put(result,'workspace');
      }catch(err){failure=err;tx.abort()}
     };
    }catch(err){reject(err)}
    finally{db.close()}
   };
  });
 }
 function pack(tabs,closed,current){
  let budget=maxPack;
  function encode(t){
   const {id,data,imported,field,start,end,direction,scroll,group,pinned,saved,undo,redo}=t;
   // Only these two fields can change after a validated import. Never
   // replace a usable checkpoint with text the reader would later reject.
   if(project(data))requireDraft(!/[\x00-\x08\x0b-\x1f\ufffe\uffff]/.test(data.title+data.body));
   requireDraft(!/[\r\n]/.test(subject(data))&&!data.body.includes('\r')&&subject(data).length<=180&&data.body.length<=50000);
   const source=JSON.stringify(data);
   requireDraft(new Blob([source]).size<=maxBytes);
   const item=JSON.stringify({id,source,imported,field,start,end,direction,scroll,group,pinned,saved,undo,redo});
   budget-=item.length;
   requireDraft(budget>=0);
   return item;
  }
  const drafts=tabs.filter(t=>!temporary(t));
  const active=drafts.includes(current)?current:drafts[0];
  const text=JSON.stringify({v:1,active:active?.id??null,tabs:drafts.map(encode),closed:closed.map(encode)});
  requireDraft(new Blob([text]).size<=maxPack);
  return text;
 }
 function unpack(text){
  requireDraft(typeof text==='string'&&text.length<=maxPack&&new Blob([text]).size<=maxPack);
  const doc=JSON.parse(text),seen=new Set();
  requireDraft(doc?.v===1&&Array.isArray(doc.tabs)&&doc.tabs.length<=maxOpen&&Array.isArray(doc.closed)&&doc.closed.length<=maxRecent);
  function decode(encoded){
   const {id,source,imported,field,start,end,direction,scroll,group,pinned,saved,undo,redo}=JSON.parse(encoded);
   requireDraft(Number.isSafeInteger(id)&&id>0&&id<1e9&&!seen.has(id)&&typeof group==='string'&&group.length<=20&&
    typeof imported==='boolean'&&typeof pinned==='boolean'&&typeof source==='string'&&new Blob([source]).size<=maxBytes&&
    Array.isArray(undo)&&Array.isArray(redo)&&undo.length+redo.length<=60);
   seen.add(id);
   const data=parse(source);
   const equal={subject:subject(data),body:data.body};
   for(const v of [saved,...undo,...redo,{...equal,field,start,end,direction,scroll}]){
    requireDraft(v&&keys.includes(v.field)&&typeof v.subject==='string'&&!/[\r\n]/.test(v.subject)&&typeof v.body==='string'&&
     !v.body.includes('\r')&&keys.every(k=>v[k].length<=limits[k]&&(!protectedField(data,k)||equal[k]===v[k]))&&
     (v.direction===undefined||['none','forward','backward'].includes(v.direction))&&
     Number.isInteger(v.start)&&Number.isInteger(v.end)&&v.start>=0&&v.end>=v.start&&v.end<=v[v.field].length&&Number.isFinite(v.scroll));
   }
   return {id,data,imported,field,start,end,direction,scroll,group,pinned,saved,undo,redo};
  }
  const tabs=doc.tabs.map(decode),closed=doc.closed.map(decode);
  requireDraft(tabs.length?tabs.some(t=>t.id===doc.active):doc.active===null);
  return {tabs,closed,active:doc.active,serial:Math.max(0,...seen)};
 }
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
  if(data&&project(data))return projectDraft(data);
  const schema=blank();
  if(!data||Object.keys(data).some(k=>!Object.hasOwn(schema,k)&&!['marks','typography'].includes(k))||data.version!==1||data.format!==undefined||!Array.isArray(data.blocks)||
     data.blocks.length>80||!['普通','加急','紧急'].includes(data.level)||
     !['both','one'].includes(data.mode)||!['auto','colon','zhi'].includes(data.salute)||
     Object.entries(schema).some(([k,v])=>typeof data[k]!==typeof v)||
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
  return {subject:subject(t.data),body:t.data.body,field:t.field,start:t.start,end:t.end,direction:t.direction,scroll:t.scroll};
 }
 const dirty=t=>!t.reader&&(subject(t.data)!==t.saved.subject||t.data.body!==t.saved.body);
 const name=t=>t.reader?'只读 · '+t.reader.name:subject(t.data).trim()||'未命名'+(t.data.kind||'函件')+' '+t.id;
 function makePanel(parent,t,changed){
  const pane=element(parent,'section','lt-panel');
  const page=element(pane,'div','lt-paper');
  const fields={};
  const lifetime=new AbortController();
  const note=element(page,'div','lt-kicker',(t.data.kind||'工作联系函')+'  /  标题与正文');
  if(project(t.data))note.textContent+=' · 保留 '+t.data.rows.length+' 行表格、附件及落款';
  else if(t.excerpt)note.textContent+=' · 纯文字摘录，不参与恢复，请另存';
  else if(t.imported)note.textContent+=' · 另存将保留收发信息和 '+t.data.blocks.length+' 组附图或点位';
  let lastInput=null, composing=false;
  function remember(){
   // A popup may close before compositionend. Its marked range belongs
   // to the provisional DOM value, not the text kept in the checkpoint.
   // Keyboard tab switches can blur the field after display:none, when
   // scrollTop is already zero. select() captured the visible state first.
   if(composing||pane.hidden)return;
   const el=fields[t.field];
   t.start=el.selectionStart;t.end=el.selectionEnd;t.direction=el.selectionDirection;t.scroll=fields.body.scrollTop;
  }
  function restore(){
   const el=fields[t.field];
   const {start,end,direction,scroll}=t;
   el.focus({preventScroll:true});
   el.setSelectionRange(start,end,direction??'none');
   fields.body.scrollTop=scroll;
   remember();
  }
  function record(key,initial,type){
   const el=fields[key];
   if(el.value===t.data[field(t.data,key)])return;
   const stamp=Date.now();
   if(type!=='insertText'||lastInput?.key!==key||lastInput.end!==initial.start||
      initial.start!==initial.end||stamp-lastInput.stamp>750){
    t.undo.push(initial);
    if(t.undo.length>60)t.undo.shift();
   }
   t.redo.length=0;
   t.data[field(t.data,key)]=el.value;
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
   for(const k of keys)fields[k].value=t.data[field(t.data,k)]=state[k];
   t.field=state.field;t.start=state.start;t.end=state.end;t.direction=state.direction;t.scroll=state.scroll;
   lastInput=null;
   restore();changed();
  }
  for(const key of keys){
   const title=key==='subject';
   const el=fields[key]=element(page,title?'input':'textarea','lt-'+key);
   el.placeholder=title?(project(t.data)?'输入文书标题':'输入函件主题'):'从这里开始起草正文…';
   el.setAttribute('aria-label',(project(t.data)?'文书':'函件')+(title?'主题':'正文'));
   el.autocomplete='off';el.spellcheck=false;el.maxLength=limits[key];el.value=t.data[field(t.data,key)];
   el.readOnly=protectedField(t.data,key);
   if(el.readOnly)note.textContent+=' · '+(title?'主题':'正文')+'含格式，请在原编辑器修改';
   let prior;
   el.onfocus=()=>{if(!composing){t.field=key;remember()}};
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
 // Only retain plain text. The parser, archive, media and original File are
 // local to this call. Reuse the same protection rules as the format preview.
 const wordLimit=4;
 async function readWord(file){
  const {guarded,blocks}=await globalThis.letterSmartFormat.file(file);
  if(guarded!==false)throw Error('protected');
  const sections=[];
  let length=0,omitted=0,section=null;
  for(const b of blocks){
   if(b.kind!=='paragraph'||b.locked!==false){
    omitted++;section=null;continue;
   }
   const text=b.text.replace(/\r\n?/g,'\n');
   if(!text.trim())continue;
   length+=text.length;
   if(length>200000)throw Error('long');
   // Never let a selection silently bridge a table, field or protected run.
   if(!section||b.level||section.length===12||section.size+text.length>4000){
    section={size:0,length:0,text:''};
    sections.push(section);
   }
   section.text+=(section.length?'\n':'')+text;
   section.size+=text.length;
   section.length++;
  }
  if(!sections.length)throw Error('protected');
  return {name:file.name.slice(0,255),sections,length,omitted};
 }
 function makeReader(parent,doc,excerpt){
  const pane=element(parent,'section','lt-panel lt-reader');
  const paper=element(pane,'div','lt-paper');
  element(paper,'strong','lt-word-title','Word 只读 · '+doc.name);
  element(paper,'div','lt-kicker','仅分段显示普通正文，不还原分页、自动编号及页眉页脚。'+
   (doc.omitted?'已略过 '+doc.omitted+' 处图表、域或受保护内容。':'')+'关闭即移除，不参与恢复。');
  const nav=element(paper,'div','lt-word-nav');
  const prev=button(nav,'上一节',()=>show(index-1));
  const select=element(nav,'select');
  select.setAttribute('aria-label','跳转阅读小节');
  doc.sections.forEach(({text},i)=>element(select,'option','',
   (i+1)+' / '+doc.sections.length+'　'+text.trimStart().slice(0,28).replace(/\s+/g,' ')));
  const next=button(nav,'下一节',()=>show(index+1));
  const area=element(paper,'textarea','lt-word-text');
  area.setAttribute('aria-label','Word 只读正文');
  area.readOnly=true;area.spellcheck=false;area.ondragstart=stop;area.ondrop=stop;
  let index=0;
  button(paper,'选中文字另起草稿',()=>{
   if(area.value===doc.sections[index].text)excerpt(area.value.slice(area.selectionStart,area.selectionEnd));
  },'lt-extract');
  function show(i){
   if(!doc.sections[i])return;
   index=select.selectedIndex=i;
   area.value=doc.sections[i].text;
   area.setSelectionRange(0,0);area.scrollTop=0;
   prev.disabled=i===0;next.disabled=i===doc.sections.length-1;
  }
  select.onchange=()=>show(select.selectedIndex);
  show(0);
  return {pane,restore(){area.focus({preventScroll:true})},retire(){area.value='';pane.remove()}};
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
  importButton.title='工作联系函、通知、对外通知、公告、温馨提示、通报、报告、会议纪要 · 仅限助手 JSON 草稿';
  const wordButton=button(bar,'打开 Word',()=>{if(!locked())wordPicker.click()});
  wordButton.title='只读普通 DOCX，可多选，最多同时阅读 4 份，每份不超过 8 MiB';
  const reopen=button(bar,'最近关闭',recent);
  // File picking and reopening are distinct even as new tools are added or labels switch language.
  wordButton.dataset.ltAction='word';
  reopen.dataset.ltAction='reopen';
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
  group.dataset.ltAction='group';
  const left=button(tools,'左移',()=>step(-1));
  const right=button(tools,'右移',()=>step(1));
  const split=button(tools,'分离窗口',detach);
  split.dataset.ltAction='detach';
  const close=button(tools,'关闭标签',()=>closeTab(current));
  const check=button(tools,'核对副本',()=>choose(true));
  const save=button(tools,'另存草稿',saveCopy,'lt-primary');
  const stage=element(dialog,'div','lt-stage');
  const empty=element(stage,'div','lt-empty');
  element(empty,'h2','','继续写一份工作联系函');
  element(empty,'p','','新建工作联系函或打开助手 .草稿.json。表格和附件随稿保留。');
  button(empty,'新建函件',()=>add(blank()),'lt-primary');
  const foot=element(dialog,'footer','lt-foot');
  const status=element(foot,'span');
  status.setAttribute('role','status');
  const count=element(foot,'span');
  const picker=element(dialog,'input');
  picker.type='file';picker.hidden=true;picker.accept='.json';
  const wordPicker=element(dialog,'input');
  wordPicker.type='file';wordPicker.hidden=true;wordPicker.multiple=true;wordPicker.accept='.docx';
  wordPicker.onchange=openWords;
  const tabs=[],closed=[];
  let current=null,serial=0,popup=null,ask=null,reading=false,drag=null;
  const edit=()=>current&&!current.reader&&current!==popup?.tab?current.view:null;
  const locked=()=>reading||ask||edit()?.composing||popup?.view.composing;
  const announce=message=>{status.textContent=message};
  let revision=null, timer, queued=Promise.resolve(), syncing=false, problem='';
  const toggle=button(bar,'本机恢复 · 关',settings,'lt-resume');
  toggle.title='开启、恢复或清除本浏览器的工作台恢复点';
  toggle.setAttribute('aria-pressed','false');
  function indicator(){
   toggle.setAttribute('aria-pressed',String(!!revision));
   toggle.textContent='本机恢复 · '+(problem?'异常':!revision?'关':syncing?'写入中':'开');
  }
  function schedule(){
   if(!revision||problem||reading||workspace!==dialog)return;
   clearTimeout(timer);
   timer=setTimeout(()=>savePoint(),900);
  }
  function warn(err){
   problem=err?.message==='conflict'?'其他窗口已更新或清除恢复点，本窗口不会覆盖。请另存当前稿。':
    '恢复点不可用，请检查本机存储、稿件内容或 8 MiB 上限。旧恢复点可能仍在本机。';
   announce(problem);indicator();
  }
  function savePoint(){
   clearTimeout(timer);
   queued=queued.then(async()=>{
    if(!revision||problem||workspace!==dialog)return;
    if(edit()?.composing||popup?.view.composing){schedule();return}
    syncing=true;indicator();
    try{
     edit()?.remember();popup?.view.remember();
     const text=pack(tabs,closed,current);
     const result=await checkpoint(revision,text);
     revision=result.revision;
    }catch(err){warn(err)}
    finally{syncing=false;indicator()}
   });
   return queued;
  }
  async function busyRecovery(task){
   clearTimeout(timer);
   reading=true;stage.inert=true;sync();
   try{await queued;await task()}
   catch(err){warn(err)}
   finally{
    reading=false;stage.inert=false;
    if(workspace===dialog){indicator();sync()}
   }
  }
  function clearLocal(token){
   busyRecovery(async()=>{
    await checkpoint(token||revision,null);
    problem='';revision=null;
    announce('本机恢复点已删除，后续修改仅留在当前工作台。');
   });
  }
  function settings(){
   if(locked())return;
   if(popup){announce('请先收回独立窗口。');return}
   if(revision){
    promptBox('本机恢复已开启',problem||'本浏览器仅保留一个工作台恢复点，包括最近关闭和撤销记录。关闭会删除本机恢复点，当前编辑内容保留。',[
     ['立即保存恢复点',async()=>{
      await queued;
      problem='';await savePoint();
      if(!problem&&revision)announce('本机恢复点已更新，正式稿仍需另存。');
     }],
     ['关闭并清除',()=>clearLocal()]
    ]);
    return;
   }
   let stored;
   busyRecovery(async()=>{stored=await checkpoint();problem=''}).then(()=>{
    if(problem||workspace!==dialog)return;
    if(stored===undefined){
     promptBox('开启本机恢复？','仅助手草稿（含最近关闭）、附件、撤销内容会以明文自动保存在本浏览器，退出后保留。Word 只读标签及摘录不参与恢复。共用设备请勿开启。随时可关闭并清除。',[
      ['同意并开启',()=>busyRecovery(async()=>{
       edit()?.remember();
       revision=(await checkpoint(null,pack(tabs,closed,current))).revision;
       announce('已开启本机恢复。下次进入工作台请点击本机恢复，选择恢复。');
      })]
     ]);
     return;
    }
    if(typeof stored?.revision!=='string'||!stored.revision){announce('恢复记录标识损坏，未覆盖。请检查浏览器站点存储。');return}
    const token=stored.revision;
    const options=[['删除恢复点',()=>promptBox('确认删除本机恢复点？','包括其中的草稿、最近关闭和撤销记录。已另存的文件不受影响。',[
     ['确认删除',()=>clearLocal(token)]
    ])]];
    let restored;
    try{restored=unpack(stored.text)}catch{}
    if(restored)options.unshift(['恢复并继续自动保存',()=>{
     if(tabs.length>1||closed.length||current&&(current.imported||current.pinned||current.group||current.undo.length||current.redo.length||dirty(current))){
      announce('当前已有稿件，请先另存并退出，再从空工作台恢复。');return;
     }
     if(current){current.view.retire();current.head.remove();current=null;tabs.length=0}
     serial=restored.serial;
     for(const t of restored.tabs)add(null,t);
     closed.push(...restored.closed);
     revision=token;indicator();
     if(current)select(tabs.find(t=>t.id===restored.active));else organize();
     clearTimeout(timer);
     announce('已从本机恢复，修改会自动更新本机恢复点。');
    }]);
    promptBox('本机恢复',restored?'找到 '+restored.tabs.length+' 个标签和 '+restored.closed.length+' 份最近关闭。恢复后将继续在本浏览器明文保存稿件、附件及撤销内容，直到关闭并清除。':
     '恢复点损坏或包含当前无法安全打开的稿件。已保留原记录，未加载任何文稿。',options);
   });
  }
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
   globalThis.letterWorkbenchRefresh?.(box);
   return box;
  }
  function sync(){
   const t=current;
   if(!workspace)return;
   schedule();
   const frozen=!!(reading||edit()?.composing||popup?.view.composing);
   for(const item of tabs){
    const text=(item.pinned?'◆ ':'')+(item===popup?.tab?'↗ ':'')+name(item)+(dirty(item)?' •':'');
    if(item.label.textContent!==text)item.label.textContent=item.label.title=text;
    item.label.setAttribute('aria-pressed',String(item===t));
    item.label.disabled=frozen;item.close.disabled=frozen||item===popup?.tab;
   }
   for(const b of [back,newButton,importButton,wordButton,reopen,toggle])b.disabled=frozen;
   reopen.disabled=frozen||!closed.length;
   reopen.textContent='最近关闭 ('+closed.length+')';
   for(const b of tools.children)b.disabled=frozen||!edit();
   split.disabled=frozen||!t||!!t.reader||!!popup&&popup.tab!==t;
   split.textContent=t&&t===popup?.tab?'收回窗口':'分离窗口';
   empty.hidden=!!t;
   count.textContent=t?.reader?t.reader.length+' 字符 · 只读':t?(dirty(t)?'未保存 · ':'')+t.data.body.length+' 字符':'';
   globalThis.letterWorkbenchRefresh?.(count,reopen,split);
   if(!t)return;
   pin.textContent=t.pinned?'取消固定':'固定';
   globalThis.letterWorkbenchRefresh?.(pin);
   if(t.reader&&!frozen){
    pin.disabled=group.disabled=close.disabled=false;
    left.disabled=!neighbor(-1);right.disabled=!neighbor(1);
   }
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
   if(t.reader){
    globalThis.letterWorkbenchRefresh?.(dialog);
    announce(problem||'只读文稿 · 原件保持不变。关闭后请重新选择文件。');
    t.view.restore();
   }else if(t.excerpt&&edit()){
    announce(problem||'临时纯文字稿 · 退出前请另存助手草稿。');
    t.view.restore();
   }else if(edit()){
    announce(problem||(revision?'已开启本机恢复，正式文件仍需另存。':'仅在本次工作台保留修改。另存后可从文档中心打开副本，继续排版。'));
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
  function add(data,t,imported=false,excerpt=false){
   if(locked())return;
   if(tabs.length>=maxOpen){announce('最多同时打开 12 份，请先关闭一份。');return}
   if(!t){
    t={id:++serial,data,imported,field:'subject',start:0,end:0,scroll:0,group:'',pinned:false,undo:[],redo:[]};
    t.saved=snapshot(t);
    if(excerpt){t.excerpt=true;t.field='body';t.saved.body=''}
   }else if(closed.includes(t))closed.splice(closed.indexOf(t),1);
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
   t.view=t.reader?makeReader(stage,t.reader,text=>extract(t,text)):makePanel(stage,t,sync);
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
   promptBox('最近关闭',revision?'已开启本机恢复，• 表示未另存。':'只在本次工作台中保留，• 表示未保存。',closed.map(t=>[
    name(t)+(dirty(t)?' •':''),()=>add(null,t)
   ]));
  }
  function closeTab(t){
   if(locked()||!t||!tabs.includes(t)||t===popup?.tab)return;
   const victim=closed.length===maxRecent?closed.findLast(item=>!dirty(item)):null;
   const full=closed.length===maxRecent&&!victim;
   function remove(){
    if(!temporary(t)&&victim)closed.splice(closed.indexOf(victim),1);
    if(current===t&&!t.reader)t.view.remember();
    const at=tabs.indexOf(t);
    tabs.splice(at,1);if(!full&&!temporary(t))closed.unshift(t);
    t.view.retire();t.head.remove();
    delete t.view;delete t.head;delete t.label;delete t.close;
    if(current===t)current=tabs[at]||tabs.at(-1)||null;
    organize();
    if(temporary(t)){announce('已关闭，不保留临时副本。');return}
    announce(full?'已关闭。':revision?'已移至最近关闭。':'已移至最近关闭，退出工作台后不再保留。');
   }
   if(temporary(t)){
    if(dirty(t)||t.pinned)promptBox('关闭临时标签？','关闭后无法恢复。'+(dirty(t)?'尚未另存或核对，修改可能丢失。':''),[
     ['关闭此稿',remove],...(dirty(t)?[['先另存',()=>{select(t);saveCopy()}]]:[])
    ]);
    else remove();
   }else if(full){
    if(dirty(t))announce('最近关闭中已有六份未保存稿，请先另存当前稿。');
    else promptBox('关闭标签？','最近关闭已满，本稿关闭后不会在列表中保留。',[['关闭此稿',remove]]);
   }else if(dirty(t)||t.pinned)promptBox('关闭标签？',name(t)+' 将保留在最近关闭中。'+(dirty(t)?'修改尚未保存。':''),[
    ['移至最近关闭',remove],...(dirty(t)?[['先另存',()=>{select(t);saveCopy()}]]:[])
   ]);
   else remove();
  }
  function extract(t,text){
   if(locked()||current!==t||!t.reader)return;
   if(!text.trim()||text.length>limits.body){announce('请先在当前小节选中 1 至 50000 个字符。');return}
   if(tabs.length>=maxOpen){announce('请先关闭一份文稿。');return}
   promptBox('用选中文字新建草稿？','仅复制所选的 '+text.length+' 个字符，不带格式、图表、域或原文件信息。只读标签保留。新稿不进入本机恢复或最近关闭，需要保留请另存助手草稿。',[
    ['新建纯文字稿',()=>{if(current===t)add({...blank(),body:text},null,false,true)}]
   ]);
  }
  async function openWords(){
   const room=Math.min(wordLimit-tabs.filter(t=>t.reader).length,maxOpen-tabs.length);
   if(!wordPicker.files.length||locked()||workspace!==dialog){wordPicker.value='';return}
   if(wordPicker.files.length>room){
    wordPicker.value='';announce('工作台最多同时阅读 4 份 Word，当前还可打开 '+room+' 份。');return;
   }
   const files=Array.from(wordPicker.files);
   wordPicker.value='';
   const docs=[],errors=[];
   reading=true;stage.inert=true;sync();
   try{
    for(const file of files){
     if(workspace!==dialog)return;
     announce('正在读取第 '+(docs.length+errors.length+1)+' / '+files.length+' 份 Word…');
     if(!/\.docx$/i.test(file.name)||!file.size||file.size>8*1024*1024){
      errors.push(file.name+' 仅支持不超过 8 MiB 的普通 DOCX');continue;
     }
     try{docs.push(await readWord(file))}
     catch(err){
      errors.push(file.name+' '+(err.message==='long'?'正文超过 20 万字符':
       err.message==='protected'?'已签发、受保护或无可读普通正文':'无法安全读取，请用 Word 核对原件'));
     }
    }
   }finally{reading=false;stage.inert=false;sync()}
   if(workspace!==dialog)return;
   for(const reader of docs)add(null,{id:++serial,reader,group:'',pinned:false,imported:true});
   if(errors.length)announce('已打开 '+docs.length+' 份。未打开 '+errors.join('；'));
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
    if(!/\.json$/i.test(file.name)){announce('仅支持助手 JSON 草稿，不能直接编辑 Office 文件。');return}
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
     announce(target?'副本不一致或无法读取，未变更保存状态。':'仅支持完整的联系函、通知、对外通知、公告、温馨提示、通报、报告及会议纪要草稿。特殊格式、已签发归档或损坏文件请回首页核对。');
    }finally{reading=false;stage.inert=false;sync()}
    if(data)add(data,null,true);
   };
   picker.click();
  }
  function saveCopy(){
   if(locked()||!edit())return;
   const t=current;
   const text=JSON.stringify(t.data);
   try{parse(text)}catch{announce('内容未通过草稿检查，已停止另存。');return}
   const blob=new Blob([text],{type:'application/json'});
   if(blob.size>maxBytes){announce('草稿超过 4 MiB，请缩短新增内容后再保存。');return}
   const filename=(t.data.kind||'工作联系函')+'-'+t.id+'-'+Date.now()+'.草稿.json';
   const native=!!window.webkit?.messageHandlers?.fileStream;
   if(!native&&typeof window.showSaveFilePicker!=='function'){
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
     if(native){
      const ok=await saveWorkbenchCopy(blob,filename);
      if(ok!==true||current!==t||JSON.stringify(t.data)!==text)throw Error('verify');
      t.saved=snapshot(t);announce('草稿已保存，回读内容一致。');return;
     }
     const handle=await window.showSaveFilePicker({suggestedName:filename,types:[
      {description:'文书草稿',accept:{'application/json':['.json']}}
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
   if(locked()||!current||current.reader)return;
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
    clearTimeout(timer);
    window.removeEventListener('beforeunload',beforeLeave);
    window.removeEventListener('pagehide',pageHide);
    for(const tab of tabs)tab.view.retire();
    dialog.close();dialog.remove();
    tabs.length=closed.length=0;current=drag=workspace=null;
    origin?.focus?.();
   }
   if(revision){
    const excerpt=pending.find(t=>t.excerpt);
    if(excerpt){select(excerpt);announce('摘录未另存或核对，不参与恢复。请先另存或关闭此标签。');return}
    promptBox('退出工作台',problem||'仅恢复助手草稿、最近关闭及撤销记录。Word 只读标签与摘录均不保留。清除并退出会丢弃未另存的修改。',[
     ['保留并退出',()=>busyRecovery(async()=>{
      problem='';await savePoint();
      if(!problem)finish();
     })],
     ['清除并退出',()=>busyRecovery(async()=>{await checkpoint(revision,null);revision=null;finish()})],
     ...(problem?[['放弃本窗口修改并退出',finish]]:[])
    ]);
    return;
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
  dialog.rejoin=()=>{
   if(!popup||locked())return false;
   join(popup);
   return !popup;
  };
  workspace=dialog;
  dialog.showModal();
  add(blank());
  globalThis.letterWorkbenchRefresh?.(dialog);
  return true;
 }
 globalThis.letterTabs=Object.freeze({open,rejoin:()=>workspace?.rejoin()===true,get isOpen(){return !!workspace}});
})();
