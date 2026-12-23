// The catalog travels with the application. The files stay in the owner's storage.
// Read only the families actually requested by this draft or by the specimen.
const personalFonts=(()=>{
 const {list,get,used,valid}=officeFaces;
 const bar=$('formatBar'),panel=$('fontPanel'),toggle=$('fontToggle'),status=$('fontStatus');
 const title=$('fontTitle'),body=$('fontBody'),selection=$('fontRange');
 const native=new Set(),stored=new Set(),temporary=new Map(),loaded=new Map(),pending=new Map(),failed=new Set();
 let requested=[],lastStyle='',sample='',db,library,frame=0;
 const reading=()=>document.body.classList.contains('reading');
 const has=row=>native.has(row.sha)||stored.has(row.sha)||temporary.has(row.sha);
 const cacheRejected=name=>list.some(row=>row.cn===name&&has(row)&&failed.has(row.id));
 // A storage key alone proves neither readability nor the identity of the
 // face. A failed read invalidates this window's binding, never the file.
 function confirmed(row){
  return !!row&&get(row.id)===row&&!failed.has(row.id)&&
   (fontSources.confirmed(row,loaded.get(row.id))||fontSources.confirmed(row,originalFace));
 }
 async function available(names){
  for(const row of list){
   if(!['sunTtf','sun','fang'].includes(row.id)||!names.includes(row.cn))continue;
   if(confirmed(row)){
    if(!has(row))return true; // Native/single-file import, bound to this window only.
    try{if(await data(row))return true}catch(_){}
   }
   if(has(row)&&!failed.has(row.id)&&await load(row.id)&&confirmed(row))return true;
  }
  return false;
 }
 function rejectCache(row){
  let revoked=false;
  for(const entry of list){
   if(entry.sha!==row.sha)continue;
   const id=entry.id,face=loaded.get(id);
   failed.add(id);
   if(face){
    document.fonts.delete(face);loaded.delete(id);
    document.documentElement.style.removeProperty('--face-'+id);revoked=true;
   }
   if(fontSources.revoke(id))revoked=true;
  }
  refresh();
  if(revoked){fontSources.changed();redraw()}
 }
 async function data(row){
  if(!row||get(row.id)!==row)return;
  try{return await readStored(row)}
  catch(_){rejectCache(row);throw Error('字体校验失败')}
 }
 const options=[title,body,selection];
 for(const el of options){
  el.add(new Option(el===selection?'跟随所在段落':'按模板',''));
  for(const row of list)el.add(new Option(row.title,row.id));
 }
 function refresh(){
  const count=list.filter(confirmed).length,bad=list.filter(r=>has(r)&&failed.has(r.id)).length;
  const pending=list.filter(r=>has(r)&&!failed.has(r.id)&&!confirmed(r)).length;
  $('fontCount').textContent='已核验 '+count+' 款'+(bad?' · 校验失败 '+bad+' 款':'')+(pending?' · 待核验 '+pending+' 款':'');
  for(const el of options)for(const [i,row] of list.entries()){
   const option=el.options[i+1];
   option.textContent=row.title+(confirmed(row)?'（已核验）':!has(row)?'（待导入）':failed.has(row.id)?'（校验失败，需重新导入）':'（待核验）');
  }
 }
 function access(method,...args){
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('files',method==='put'?'readwrite':'readonly');
   const req=tx.objectStore('files')[method](...args);
   tx.oncomplete=()=>resolve(req.result);
   tx.onabort=()=>reject(tx.error);
  });
 }
 function catalog(){
  if(!library)library=(async()=>{
   if(window.webkit?.messageHandlers?.saveFile){
    try{for(const key of new TextDecoder().decode(await fontBytes('catalog')).split('\n'))native.add(key)}catch(_){}
   }
   if(window.linuxFonts)await refreshLinuxCatalog();
   if(!list.every(has))try{
    db=await new Promise((resolve,reject)=>{
     const req=indexedDB.open('LetterAssistant.fonts.1',1);
     req.onupgradeneeded=()=>req.result.createObjectStore('files');
     req.onsuccess=()=>resolve(req.result);req.onblocked=req.onerror=()=>reject();
    });
    for(const key of await access('getAllKeys'))stored.add(key);
   }catch(_){}
   refresh();
  })();
  return library;
 }
 const digest=letterSfnt.fingerprint;
 async function refreshLinuxCatalog(){
  if(!window.linuxFonts)return;
  try{
   const keys=await window.linuxFonts.catalog();
   for(const key of keys)if(list.some(row=>row.sha===key)){native.add(key);
    for(const row of list)if(row.sha===key)failed.delete(row.id);
   }
   // Imported copies and already-bound preview faces keep independent evidence.
   for(const key of [...native])if(!keys.includes(key))native.delete(key);
   refresh();
  }catch(_){}
 }
 async function readStored(row){
  await catalog();
  let raw=temporary.get(row.sha);
  if(!raw&&native.has(row.sha)){
   if(window.linuxFonts){const bytes=await window.linuxFonts.read(row.sha);if(bytes)raw=new Uint8Array(bytes);}
   else raw=await fontBytes(row.sha); // verified by the native handler
  }
  if(!raw&&stored.has(row.sha))raw=await access('get',row.sha);
  if(!raw&&!has(row))return;
  if(!(raw instanceof Uint8Array)||raw.length!==row.bytes||await digest(raw)!==row.sha)throw Error('字体校验失败');
  return row.source==='simsun.ttc'?songFace(raw,row.part):raw;
 }
 // A rejected local file must not make a public fallback look like a
 // pending private embedding. Use the same eligibility gate in both paths.
 function mayEmbed(row){
  return !!row&&get(row.id)===row&&officeFaces.editable(row)&&letterSfnt.embedding(row.bits).editable&&
   has(row)&&!failed.has(row.id);
 }
 async function forWord(row,unpacked=false){
  if(!row||get(row.id)!==row||!officeFaces.editable(row)||!letterSfnt.embedding(row.bits).editable)return;
  await catalog();
  if(!mayEmbed(row))return;
  if(['sunTtf','sun','fang'].includes(row.id)&&!confirmed(row)){
   if(!await load(row.id)||!confirmed(row))return;
  }
  // Keep the native compressed fast path only after validation. The handler
  // independently checks the raw digest before compressing the pinned face.
  if(!window.linuxFonts&&!unpacked&&confirmed(row)&&native.has(row.sha)&&!temporary.has(row.sha)&&row.source!=='simsun.ttc'){
   const key=wordFaceKeys[row.id==='fang'?0:1];
   try{return await fontBytes('word-'+key+'-'+row.sha)}catch(_){}
  }
  return data(row);
 }
 async function recheck(m){
  const ids=new Set(m.faceIDs||used(m));
  if(hasOriginalFang())ids.add('fang');
  if(fontSources.current?.known)ids.add(fontSources.current.id);
  for(const id of ids){
   const row=get(id);
   if(row&&has(row)&&!failed.has(id))await data(row);
  }
 }
 function evict(){
  if(loaded.size<=4)return;
  for(const [id,face] of loaded){
   if(id==='fang'||requested.includes(id)||sample===id||loaded.size<=4)continue;
   document.fonts.delete(face);loaded.delete(id);
   if(!fontSources.confirmed(get(id),originalFace))document.documentElement.style.removeProperty('--face-'+id);
   refresh();
  }
 }
 function redraw(){
  if(frame)return;
  frame=requestAnimationFrame(()=>{
   frame=0;resetMetrics();
   if(!reading())render();
  });
 }
 // Three verified legacy faces have overlapping Unicode private-use segments
 // in a format 4 cmap. Prepare a transient, non-overlapping view for FontFace.
 // Preserve the first mapping, all outlines, names and OS/2 bits. No writes to
 // imported files, storage, PDF or Word. Keep the browser's font checks enabled.
 function previewBytes(id,bytes){
  if(!['fzTitle','fzLi','fzSmall'].includes(id))return bytes;
  const src=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=i=>src.getUint16(i),u32=i=>src.getUint32(i);
  let cmap=0,head=0;
  for(let i=12;i<12+16*u16(4);i+=16){
   if(u32(i)===0x636d6170)cmap=i;
   if(u32(i)===0x68656164)head=u32(i+8);
  }
  if(!cmap||!head)return bytes;
  const start=u32(cmap+8),size=u32(cmap+12),off=start+u32(start+16),n=u16(off+6)/2;
  if(u16(start+2)!==2||u16(off)!==4||!Number.isInteger(n)||u16(off+2)!==16+8*n||off+16+8*n!==start+size)return bytes;
  const segments=[];
  let previous=-1;
  for(let i=0;i<n;i++){
   let a=u16(off+16+2*(n+i)),b=u16(off+14+2*i);
   if(u16(off+16+2*(3*n+i))||a>b)return bytes;
   if(a<=previous){
    if(a<0xe000||b>0xf8ff)return bytes;
    a=previous+1;
   }
   if(a<=b){segments.push([a,b,u16(off+16+2*(2*n+i))]);previous=b}
  }
  const count=segments.length,exponent=Math.floor(Math.log2(count)),search=2<<exponent;
  const out=bytes.slice(),v=new DataView(out.buffer);
  out.fill(0,off+14,start+size);
  v.setUint16(off+2,16+8*count);v.setUint16(off+6,2*count);
  v.setUint16(off+8,search);v.setUint16(off+10,exponent);v.setUint16(off+12,2*count-search);
  segments.forEach(([a,b,delta],i)=>{
   v.setUint16(off+14+2*i,b);v.setUint16(off+16+2*(count+i),a);v.setUint16(off+16+2*(2*count+i),delta);
  });
  const sum=(at,len)=>{let s=0;for(let i=at;i<at+len;i+=4)s=(s+v.getUint32(i))>>>0;return s};
  v.setUint32(cmap+4,sum(start,size));v.setUint32(head+8,0);
  v.setUint32(head+8,(0xb1b0afba-sum(0,out.length))>>>0);
  return out;
 }
 function load(id){
  if(!valid(id)||failed.has(id))return false;
  if(loaded.has(id)&&document.fonts.has(loaded.get(id))&&loaded.get(id).status==='loaded')return true;
  if(pending.has(id))return pending.get(id);
  const task=(async()=>{
   try{
    const raw=await data(get(id));
    if(!raw)throw Error('尚未导入');
    const face=await new FontFace('LA_'+id,previewBytes(id,raw)).load();
    await fontSources.register(face,raw,get(id),get(id).sha);
    document.fonts.add(face);loaded.set(id,face);
    document.documentElement.style.setProperty('--face-'+id,'LA_'+id);refresh();fontSources.changed();
    evict();redraw();return true;
   }catch(_){
    failed.add(id);refresh();return false;
   }finally{pending.delete(id)}
  })();
  pending.set(id,task);return task;
 }
 const ensure=ids=>Promise.all(ids.map(load));
 const hasOriginalFang=()=>confirmed(get('fang'));
 async function activateBase(){
  await catalog();
  await fontSources.base(row=>has(row)&&!failed.has(row.id),data,rejectCache);
  if(has(get('fang')))await load('fang');
  return hasOriginalFang();
 }
 const style=document.createElement('style');
 document.head.appendChild(style);
 // Font files whose embedding bits prohibit distribution are replaced only for PDF output.
 const printRules=list.filter(row=>row.bits&2).map(row=>'--face-'+row.id+':OriginalSong;').join('');
 style.textContent=':root{'+list.map(row=>'--face-'+row.id+':"'+fontSources.fallback(row.id)+'";').join('')+'}body.pdfCapture{'+printRules+'}@media print{body{'+printRules+'}}';
 const family=id=>'var(--face-'+id+',LA_'+id+'),OriginalSong,"Letter Song",serif';
 function apply(m){
  wordOutput.sync(m);
  const {title:t,body:b}=m.typography||{},key=(t||'')+'|'+(b||'');
  const label=fontSources.status(m,loaded);
  if($('bodyFont').textContent!==label)$('bodyFont').textContent=label;
  if(key!==lastStyle){
   for(const root of [$('sheets'),$('measure')]){
    root.classList.toggle('fontHeadingActive',valid(t));root.classList.toggle('fontBodyActive',valid(b));
    root.style.setProperty('--font-heading',valid(t)?family(t):'');
    root.style.setProperty('--font-body',valid(b)?family(b):'');
   }
   resetMetrics();lastStyle=key;
  }
  requested=m.faceIDs||used(m);
  if(requested.length)for(const id of requested)load(id);
  evict();
 }
 function source(id){
  if(!valid(id))return;
  if(!requested.includes(id))requested.push(id);
  load(id);
 }
 async function ready(forPDF=false,d){
  const ids=d?used(d):requested.slice();
  if(d)requested=ids;
  const ok=await ensure(ids);await document.fonts.ready;
  const missing=ids.filter((id,i)=>!ok[i]),restricted=forPDF?ids.filter(id=>get(id).bits&2&& !missing.includes(id)):[];
  const lines=[];
  if(missing.length)lines.push('未能载入 '+missing.map(id=>get(id).title).join('、')+'，预览将使用备用字体。');
  if(restricted.length)lines.push(restricted.map(id=>get(id).title).join('、')+' 限制嵌入，打印和 PDF 会回退到宋体，分页可能变化。');
  if(!forPDF&&ids.some(id=>!officeFaces.editable(get(id))))lines.push('部分字体只写入字体名称。请在另一台电脑安装同名字体后核对版式。');
  if(!forPDF&&new Set(ids.map(id=>get(id).cn)).size!==ids.length)lines.push('Word 无法区分同名字体的不同文件版本，将共用同一字款。');
  return !lines.length||confirm(lines.join('\n')+'\n继续导出吗？');
 }
 function sync(){
  const chosen=formatUI.typography(!!projectUI?.active);
  title.value=chosen.title||'';body.value=chosen.body||'';
  selection.value=formatUI.selectionFace()||'';
 }
 async function show(id){
  sample=id||'';
  $('fontSample').style.fontFamily=valid(id)?family(id):'OriginalSong,"Letter Song",serif';
  status.textContent=valid(id)?officeFaces.label(id):reading()?'选中原稿文字后更换字体。另存修订稿将保留其他格式，仅写入新字名。':'标题和正文设置随草稿保存。选中文字可以单独换字体。';
  if(!valid(id))return;
  const ok=await load(id);
  if(sample!==id)return;
  if(!ok)status.textContent='已选择 '+get(id).title+'，字库未确认。默认预览使用 '+fontSources.fallback(id)+'。'+(has(get(id))?'本地字库未通过校验，请重新导入。':'请导入 '+get(id).source+'。');
  else if(reading())status.textContent=get(id).title+' · 原稿另存仅写入字名，保留原有字体表。';
  else if(get(id).bits&2)status.textContent+='。打印或 PDF 将回退到宋体。';
 }
 function close(){
  panel.hidden=true;toggle.setAttribute('aria-expanded','false');sample='';evict();
 }
 function open(){
  sync();panel.hidden=false;toggle.setAttribute('aria-expanded','true');
  refresh();catalog();show(selection.value||(!reading()&&(body.value||title.value)));
 }
 toggle.onmousedown=e=>e.preventDefault();
 toggle.onclick=()=>panel.hidden?open():close();
 $('fontDismiss').onclick=close;
 document.addEventListener('pointerdown',e=>{if(!panel.hidden&&!bar.contains(e.target))close()},true);
 document.addEventListener('keydown',e=>{if(!panel.hidden&&e.key==='Escape'){e.preventDefault();close();toggle.focus()}});
 for(const el of [title,body])el.onchange=()=>{
  if(reading())return;
  formatUI.setTypography(title.value,body.value);show(el.value);
 };
 selection.onchange=()=>{
  const id=selection.value;formatUI.command('font',id);show(id);
 };
 $('fontReset').onclick=()=>{if(!reading()){formatUI.setTypography('','');sync();show('')}};
 $('fontPick').onclick=()=>$('fontFiles').click();
 $('fontFiles').onchange=async e=>{
  const files=Array.from(e.target.files);e.target.value='';
  if(!files.length)return;
  await catalog();
  const button=$('fontPick');button.disabled=true;
  const accepted=new Set();let session=0,other=0;
  try{
   for(const file of files){
    if(!list.some(row=>row.bytes===file.size)){other++;continue}
    const raw=new Uint8Array(await file.arrayBuffer()),sha=await digest(raw);
    const rows=list.filter(row=>row.sha===sha);
    if(!rows.length){other++;continue}
    if(native.has(sha)&&rows.some(r=>failed.has(r.id))){
     // An invalid native cache must not mask a newly selected good file.
     temporary.set(sha,raw);session++;
    }else if(!native.has(sha)){
     try{await access('put',raw,sha);stored.add(sha)}
     catch(_){temporary.set(sha,raw);session++}
    }
    accepted.add(sha);for(const row of rows)failed.delete(row.id);
   }
   fontSources.selected(accepted);refresh();await activateBase();await ensure(requested);refresh();
   const invalid=new Set(list.filter(row=>accepted.has(row.sha)&&failed.has(row.id)).map(row=>row.sha));
   status.textContent='已核对 '+(accepted.size-invalid.size)+' 个字库文件。'+(invalid.size?'有 '+invalid.size+' 个未能核验，请重新导入。':'')+(other?'跳过 '+other+' 个版本不匹配的文件。':'')+(session?session+' 个仅在本次窗口有效。':'');
  }catch(_){status.textContent='无法核对字体，请在本机应用或支持安全摘要的浏览器打开。'}
  finally{
   button.disabled=false;$('proofImport').textContent=status.textContent;
   fontProof.invalidate(true);
  }
 };
 return {apply,source,ready,data,forWord,mayEmbed,catalog,ensure,recheck,has:confirmed,listed:has,available,cacheRejected,close,activateBase,hasOriginalFang,refreshLinuxCatalog};
})();
