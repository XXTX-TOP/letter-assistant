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
   const d=projectUI.active?projectDocs.normalize(projectUI.get()):validDraft(getDraft());
   if(photoDrafts.large(d))await photoDrafts.save(d,title(d),true);
   else if(!keep(d,'手动保存'))throw Error('草稿太大或本机空间不足，请使用工具栏保存草稿文件。');
   search.value='';await show();note.textContent='已保存当前版本。';
  }catch(e){note.textContent=e.message||'无法保存，请检查填写内容。'}
 }
 // JSON.parse accepts duplicate keys. Scan structure first so an overwritten
 // field cannot make a changed draft appear identical. Bound nesting and the
 // number of entries before constructing or recursing through either object.
 function parseDraft(text){
  const stack=[];let entries=0;
  for(let i=0;i<text.length;i++){
   const c=text[i];
   if(c==='"'){
    const start=i;
    while(++i<text.length&&text[i]!=='"')if(text[i]==='\\')i++;
    let end=i+1;
    while(end<text.length&&/\s/.test(text[end]))end++;
    if(text[end]!==':')continue;
    if(i-start>1024)throw Error();
    const k=JSON.parse(text.slice(start,i+1)),keys=stack.at(-1);
    if(!keys||keys.has(k)||['__proto__','prototype','constructor'].includes(k))throw Error();
    keys.add(k);
   }else if(c==='{'||c==='['){
    if(stack.length>=32)throw Error();
    stack.push(c==='{'?new Set():null);
   }else if(c==='}'||c===']')stack.pop();
   else if(c===','&&++entries>100000)throw Error();
  }
  const raw=JSON.parse(text,(k,v)=>{
   if(typeof v==='number'&&(!Number.isFinite(v)||Math.abs(v)>Number.MAX_SAFE_INTEGER))throw Error();
   if(k==='url'&&(typeof v!=='string'||!/^data:image\/(?:png|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/.test(v)))throw Error();
   return v;
  });
  // Validate a separate copy: older files may gain defaults or normalized
  // fields on open. Compare exactly what was saved, including missing fields.
  if(raw?.format===projectDocs.format){
   const d=projectDocs.normalize(JSON.parse(text));
   const number=d.request?projectRequest.number(d):d.rect?rectification.number(d):d.number;
   return {raw,kind:d.kind,number};
  }
  if(raw?.format!=='letter-assistant/v1'&&(raw?.format!==undefined||raw?.version!==1))throw Error();
  const d=validDraft(JSON.parse(text));
  const number=letterTools.letterModel({...d,marks:null},[]).no;
  return {raw,kind:'工作联系函',number};
 }
 let comparison;
 function fileComparison(){
  const area=$('draftFiles'),button=$('shelfCompare'),run=$('draftCompareRun');
  const before=$('draftBefore'),after=$('draftAfter'),status=$('draftCompareStatus'),result=$('draftCompareResult');
  let ticket=0;
  function reset(){
   ticket++;status.textContent='';result.replaceChildren();
   run.disabled=!before.files.length||!after.files.length;
  }
  function toggle(open){
   before.value=after.value='';reset();area.hidden=!open;
   panel.classList.toggle('comparing',open);
   button.setAttribute('aria-expanded',String(open));button.textContent=open?'返回草稿列表':'比较两份草稿';
   if(!panel.hidden)(open?before:search).focus();
  }
  function display({onlyDate,count,changes,groups}){
   const other=count-(groups['日期']||0);
   status.textContent=!count?'两份草稿的字段一致。':onlyDate?'仅日期字段变化。':
    !other?'日期字段有新增、缺失或非标准值，请核对。':
    groups['日期']?'除日期外，还有 '+other+' 处差异。':'发现 '+count+' 处差异。';
   const add=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;result.append(node)};
   if(count)add('p',Object.entries(groups).map(([k,n])=>k+' '+n).join('　'));
   for(const item of changes)add('div',item.group+' · '+item.name+
    (item.line?'（原稿第 '+item.line+' 行）':'')+' · '+item.action);
   if(count>changes.length)add('p','仅展示前 '+changes.length+' 处差异，统计已包含全部变化。');
  }
  // Keep drops inside the picker out of the document-wide Word importer.
  for(const event of ['dragover','drop'])panel.addEventListener(event,e=>{
   if(area.hidden)return;
   e.stopPropagation();
   if(e.target!==before&&e.target!==after)e.preventDefault();
  });
  before.onchange=after.onchange=reset;
  run.onclick=async()=>{
   const files=[before.files[0],after.files[0]],id=++ticket;
   result.replaceChildren();
   if(files.some(f=>!f||!f.size||f.size>32*1024*1024||!f.name.toLowerCase().endsWith('.json'))){
    status.textContent='请选择两份非空的 .json 草稿，每份最多 32 MB。';return;
   }
   run.disabled=true;status.textContent='正在核对草稿…';
   let part='原稿';
   try{
    const pair=[];
    for(const file of files){
     if(pair.length)part='新稿';
     const bytes=await file.arrayBuffer();
     if(ticket!==id)return;
     pair.push(parseDraft(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
    }
    if(pair[0].kind!==pair[1].kind){status.textContent='文种不同，请选择同一文种的两份草稿。';return}
    display(archiveVersionDiff.compareDrafts(...pair));
   }catch(_){
    if(ticket===id)status.textContent=part+'无法校验，请选择本助手保存的完整草稿，检查格式、重复字段和图片引用。';
   }finally{if(ticket===id)run.disabled=false}
  };
  return toggle;
 }
 $('shelfCompare').onclick=()=>{
  if(!comparison)comparison=fileComparison();
  comparison($('draftFiles').hidden);
 };
 function close(){
  panel.hidden=true;comparison?.(false);
  $('shelfButton').setAttribute('aria-expanded','false');$('shelfButton').focus();
 }
 async function openRecord(r){
  try{
   if(!ready(true))return;
   const rev=revision,stamp=projectUI.stamp;
   const d=r.raw?JSON.parse(r.raw):await photoDrafts.read(r.id,r.revision);
   if(panel.hidden||rev!==revision||stamp!==projectUI.stamp||!ready(true))return;
   if(d.format===projectDocs.format){
    if(!projectUI.openDraft(d))return;
   }else{
    const letter=validDraft(d);
    if(!projectUI.openLetter(letter))return;
   }
   close();notify('已恢复所选版本，请核对项目、日期和编号。');
  }catch(e){note.textContent=e.message||'暂时无法恢复此版本，请先另存文件。'}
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
   tools.append(button('恢复',()=>openRecord(r)),button('另存文件',async()=>{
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
  if(panel.classList.contains('comparing')&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
   e.preventDefault();e.stopPropagation();return;
  }
  if(e.key!=='Tab')return;
  const focus=Array.from(panel.querySelectorAll('input,button')).filter(el=>!el.disabled&&el.getClientRects().length);
  const edge=e.shiftKey?0:focus.length-1;
  if(e.target===focus[edge]){e.preventDefault();focus[e.shiftKey?focus.length-1:0].focus()}
 });
 panel.onmousedown=e=>{if(e.target===panel)close()};
 return {before,keep,title};
})();
