// Bounded local recovery for explicitly saved drafts and replacement actions.
// Never store a partial draft or silently drop attachments. Regular autosave
// still owns its original slot and does not serialize this history on input.
const draftShelf=(()=>{
 const key='bfwy.draft.recent.1',limit=12,capacity=550000;
 const panel=$('draftShelf'),search=$('shelfFind'),list=$('shelfList'),note=$('shelfNote');
 const text=s=>typeof s==='string'?s.trim():'';
 function load(){
  const raw=localStorage.getItem(key);
  if(!raw)return [];
  const records=JSON.parse(raw);
  if(!Array.isArray(records)||records.length>limit||!records.every(r=>r&&typeof r.raw==='string'&&typeof r.label==='string'&&Number.isFinite(r.time)))throw Error();
  return records;
 }
 function title(d){
  const label=text(d.kind)||'工作联系函';
  const names=[d.sheet?.headline,d.title,d.subject,d.daily?.project,d.request?.project,d.rect?.room,d.contract?.project,
   d.sheet?.room,d.sheet?.project,d.sheet?.place,d.sheet?.site,d.job?.project,d.sheet?.issuer,d.issuer,d.org];
  return [...new Set([label,...names.map(text).filter(Boolean)])].join(' · ').slice(0,220);
 }
 function keep(d,reason,nextDraft){
  try{
   // Skip oversized photo payloads before allocating another full JSON string.
   let sizeHint=0;
   for(const b of d.blocks||[])for(const p of b.pics||[])sizeHint+=p.url?.length||0;
   for(const p of d.sheet?.photos||[])sizeHint+=p.url?.length||0;
   if(sizeHint>capacity)return false;
   const raw=JSON.stringify(d);
   if(nextDraft&&raw===JSON.stringify(nextDraft))return true;
   if(!raw||raw.length>capacity)return false;
   const records=load().filter(item=>item.raw!==raw);
   records.unshift({raw,label:title(d),time:Date.now(),reason});
   let size=0;
   const next=records.slice(0,limit).filter(r=>(size+=r.raw.length)<=capacity);
   localStorage.setItem(key,JSON.stringify(next));return true;
  }catch(_){return false}
 }
 function before(d,nextDraft){
  if(!d)return true;
  if(photoDrafts.large(d)){
   if(photoDrafts.active(d.kind||'工作联系函'))return confirm('上次带图暂存会保留在「最近草稿」，同类文书只保留最近一次替换前的版本。长期保留请先另存。继续替换吗？');
  }else if(keep(d,'替换前',nextDraft))return true;
  return confirm('本机空间不足或草稿太大，无法留存替换前的版本。需要保留请取消并另存草稿文件，仍要继续替换吗？');
 }
 async function save(){
  if(!ready())return;
  try{
   const manual=globalThis.letterPersonal?.enabled('save')===false;
   const project=projectUI.active,original=manual&&letterIdentity,rev=manual&&revision,at=manual&&projectUI.stamp;
   const d=project?projectDocs.normalize(projectUI.get()):validDraft(getDraft());
   if(photoDrafts.large(d))await photoDrafts.save(d,title(d),true);
   else if(!keep(d,'手动保存'))throw Error('草稿太大或本机空间不足，请使用工具栏保存草稿文件。');
   if(manual&&globalThis.letterPersonal?.enabled('save')===false&&original===letterIdentity&&
      at===projectUI.stamp&&rev===revision&&projectUI.active===project){
    if(project)projectUI.pinned();else savedRevision=rev;
    $('state').textContent='已手动保存至最近草稿';
   }
   search.value='';await show();note.textContent='已保存当前版本。';
  }catch(e){note.textContent=e.message||'无法保存，请检查填写内容。'}
 }
 function close(){panel.hidden=true;$('shelfButton').setAttribute('aria-expanded','false');$('shelfButton').focus()}
 async function openRecord(r){
  const log=globalThis.letterLog?.operation?.('SHELF_OPEN','web','read');
  const report=text=>{note.textContent=text};
  const rev=revision,stamp=projectUI.stamp;
  const shared=typeof beginDraftRead==='function',ticket=shared&&request;
  const current=shared?beginDraftRead(()=>!panel.hidden&&ticket===request,report):
   ()=>!panel.hidden&&rev===revision&&stamp===projectUI.stamp;
  try{
   if(!ready(true))return;
   const d=r.raw?JSON.parse(r.raw):await photoDrafts.read(r.id,r.revision);
   log?.at('verify');
   if(r.raw&&d.kind==='印发通知'&&d.blocks?.length)await projectDocs.dispatch.verifyImages(d);
   if(!current()||!ready(true))return;
   const letter=d.format===projectDocs.format?null:validDraft(d);
   const apply=()=>{
    log?.at('restore');
    if(!letter){
     if(!projectUI.openDraft(d))return;
    }else if(shared){
     if(!projectUI.openLetter(letter))return;
    }else{
     photoDrafts.checkWriter('工作联系函');
     if(photoDrafts.active('工作联系函')&&!photoDrafts.large(getDraft())&&
        !confirm('本机还有尚未打开的带图联系函。继续替换并保留上次暂存吗？'))return;
     if(!canReplace()||!projectUI.choose('工作联系函'))return;
     photoDrafts.willReplace('工作联系函');restore(letter);revision++;remember();
    }
    close();log?.ok();
    if(shared)reportOpenedDraft('已打开所选版本，请核对项目、日期和编号。');
    else notify('已恢复所选版本，请核对项目、日期和编号。');
   };
   if(shared)await withSavedDraft(current,apply,report);
   else{
    // Editors without the shared handoff cannot wait for a pending save.
    if(window.letterPeers?.guard())return;
    if(photoDrafts.busy||(projectUI.active?projectUI.unwritten:revision&&revision!==savedRevision))
     return report('最新修改未能暂存，已保留当前稿。请另存草稿或重试。');
    apply();
   }
  }catch(e){
   if(!current())return;
   log?.fail();report(e.message||'暂时无法恢复此版本，请先另存文件。');
  }finally{log?.cancel('changed')}
 }
 let request=0,photoList;
 async function show(refresh=true){
  const ticket=++request,q=search.value.trim().toLowerCase();
  list.replaceChildren();
  let records=[],warning='';
  try{records=load()}catch(_){warning='小稿暂时不可用。'}
  if(refresh||!photoList)photoList=photoDrafts.list();
  if(records.length)render(records,q,warning);
  try{
   const rows=await photoList;
   if(rows.length)records=records.concat(rows).sort((a,b)=>b.time-a.time);
   else if(records.length)return;
  }catch(_){warning+='带图草稿暂时不可用。'}
  if(ticket!==request||panel.hidden)return;
  render(records,q,warning);
 }
 function render(records,q,warning){
  const ticket=request;
  list.replaceChildren();
  const button=(s,action)=>{
   const b=document.createElement('button');b.type='button';b.className='link';b.textContent=s;
   b.onclick=async()=>{b.disabled=true;try{await action()}catch(e){note.textContent=e.message||'操作未完成，请检查本机存储。'}finally{b.disabled=false}};
   return b;
  };
  for(const r of records){
   const date=new Date(r.time),stamp=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
   const reason=r.raw?r.reason||'本机':(r.previous?'替换前':r.pinned?'手动保存':'最近暂存')+' · '+r.photos.length+' 处照片';
   if(q&&!(r.label+' '+stamp+' '+reason).toLowerCase().includes(q))continue;
   const row=document.createElement('li'),label=document.createElement('b'),meta=document.createElement('span'),tools=document.createElement('div');
   label.textContent=r.label;meta.textContent=reason+' · '+stamp+' '+date.toTimeString().slice(0,5);
   tools.append(button('恢复',()=>request===ticket&&openRecord(r)),button('另存文件',async()=>{
    const raw=r.raw||JSON.stringify(await photoDrafts.read(r.id,r.revision));
    const name=r.label.slice(0,50).replace(/[\\/:*?"<>|]/g,'_')+'.草稿.json';
    download(new Blob([raw],{type:'application/json'}),name);
   }),button('删除',async()=>{
    if(!confirm('只从本机草稿箱删除这一版？当前编辑内容和已另存的文件不变。'))return;
    if(r.raw)localStorage.setItem(key,JSON.stringify(load().filter(x=>x.raw!==r.raw||x.time!==r.time)));
    else{
     await photoDrafts.remove(r);
     if(!r.pinned&&r.kind===projectUI.kind)$('state').textContent='已移除暂存，请另存当前草稿';
    }
    show();
   }));
   row.append(label,meta,tools);list.append(row);
  }
  note.textContent=warning+(list.childElementCount?'共 '+list.childElementCount+' 份':q?'没有找到匹配的草稿。':'暂无记录。新建替换前会自动保留最近版本。');
 }
 $('shelfButton').onclick=()=>{
  if(!panel.hidden)return close();
  panel.hidden=false;$('shelfButton').setAttribute('aria-expanded','true');
  search.value='';show();search.focus();
 };
 $('shelfSave').onclick=save;$('shelfClose').onclick=close;search.oninput=()=>show(false);
 panel.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.stopPropagation();close()}
  if(e.key!=='Tab')return;
  const focus=Array.from(panel.querySelectorAll('input,button'));
  const edge=e.shiftKey?0:focus.length-1;
  if(e.target===focus[edge]){e.preventDefault();focus[e.shiftKey?focus.length-1:0].focus()}
 });
 panel.onmousedown=e=>{if(e.target===panel)close()};
 return {before,keep,title};
})();
