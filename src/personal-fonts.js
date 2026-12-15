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
 const options=[title,body,selection];
 for(const el of options){
  el.add(new Option(el===selection?'跟随所在段落':'按模板',''));
  for(const row of list)el.add(new Option(row.title,row.id));
 }
 function refresh(){
  const count=list.filter(has).length;
  $('fontCount').textContent='本机 '+count+' / '+list.length+' 款';
  for(const el of options)for(const [i,row] of list.entries()){
   const option=el.options[i+1];
   option.textContent=row.title+(failed.has(row.id)?'（预览失败）':has(row)?'':'（待导入）');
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
 async function digest(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 }
 async function data(row){
  if(get(row.id)!==row)return;
  await catalog();
  let raw=temporary.get(row.sha);
  if(!raw&&native.has(row.sha))raw=await fontBytes(row.sha); // verified by the native handler
  if(!raw&&stored.has(row.sha)){
   raw=await access('get',row.sha);
   if(!(raw instanceof Uint8Array)||raw.length!==row.bytes||await digest(raw)!==row.sha)throw Error('字体校验失败');
  }
  if(!raw||raw.length!==row.bytes)return;
  return row.source==='simsun.ttc'?songFace(raw,row.part):raw;
 }
 async function forWord(row,unpacked=false){
  if(get(row.id)!==row||!officeFaces.editable(row))return;
  await catalog();
  if(!unpacked&&native.has(row.sha)&&!temporary.has(row.sha)&&row.source!=='simsun.ttc'){
   const key=row.id==='fang'?wordFaceKeys[0]:row.cn==='宋体'?wordFaceKeys[1]:row.sha.slice(0,32).toUpperCase();
   try{return await fontBytes('word-'+key+'-'+row.sha)}catch(_){}
  }
  return data(row);
 }
 function evict(){
  if(loaded.size<=4)return;
  for(const [id,face] of loaded){
   if(id==='fang'||requested.includes(id)||sample===id||loaded.size<=4)continue;
   document.fonts.delete(face);loaded.delete(id);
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
  if(loaded.has(id))return true;
  if(pending.has(id))return pending.get(id);
  const task=(async()=>{
   try{
    const raw=await data(get(id));
    if(!raw)throw Error('尚未导入');
    const face=await new FontFace('LA_'+id,previewBytes(id,raw)).load();
    document.fonts.add(face);loaded.set(id,face);
    if(id==='fang')document.documentElement.style.setProperty('--face-fang','LA_fang');
    evict();redraw();return true;
   }catch(_){
    failed.add(id);refresh();return false;
   }finally{pending.delete(id)}
  })();
  pending.set(id,task);return task;
 }
 const ensure=ids=>Promise.all(ids.map(load));
 const hasOriginalFang=()=>loaded.has('fang');
 async function activateBase(){
  await catalog();
  if(has(get('fang')))await load('fang');
  return hasOriginalFang();
 }
 const style=document.createElement('style');
 document.head.appendChild(style);
 // Font files whose embedding bits prohibit distribution are replaced only for PDF output.
 const printRules=list.filter(row=>row.bits&2).map(row=>'--face-'+row.id+':OriginalSong;').join('');
 const localRules=list.map(row=>'--face-'+row.id+':LA_'+row.id+',"'+row.cn+'","'+row.en+'";').join('');
 const baseFang=packagedOfficeFonts?'"Letter Fang"':'"仿宋_GB2312",FangSong_GB2312,"仿宋",FangSong,STFangsong,"华文仿宋"';
 style.textContent=':root{'+localRules+'--face-fang:'+baseFang+'}body.pdfCapture{'+printRules+'}@media print{body{'+printRules+'}}';
 const family=id=>'var(--face-'+id+',LA_'+id+'),'+(id==='fang'?'"Letter Fang",':'')+'OriginalSong,"Letter Song",serif';
 let systemFang=false;
 function setSystemFang(installed){
  if(systemFang!==installed){systemFang=installed;redraw()}
 }
 function apply(m){
  wordOutput.sync(m);
  const {title:t,body:b}=m.typography||{},key=(t||'')+'|'+(b||'');
  const bodyName=officeFaces.name(b,m.family||'仿宋_GB2312');
  const label=(bodyName==='仿宋_GB2312'&&!hasOriginalFang()&&!systemFang?
   (packagedOfficeFonts?'仿宋（开源备用）':'仿宋（系统替代）'):bodyName)+' '+(m.size||14)+' 磅';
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
  if(missing.length)lines.push('本机未能加载 '+missing.map(id=>get(id).title).join('、')+'，预览将使用备用字体。');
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
  if(!ok)status.textContent=get(id).title+' 暂用备用字体。'+(has(get(id))?'本机无法解析此版本。':'请导入 '+get(id).source+'。');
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
    if(!native.has(sha)){
     try{await access('put',raw,sha);stored.add(sha)}
     catch(_){temporary.set(sha,raw);session++}
    }
    accepted.add(sha);for(const row of rows)failed.delete(row.id);
   }
   refresh();await activateBase();await ensure(requested);
   status.textContent='已核对 '+accepted.size+' 个字库文件。'+(other?'跳过 '+other+' 个版本不匹配的文件。':'')+(session?session+' 个仅在本次窗口有效。':'');
  }catch(_){status.textContent='无法核对字体，请在本机应用或支持安全摘要的浏览器打开。'}
  finally{button.disabled=false}
 };
 return {apply,source,ready,data,forWord,catalog,ensure,has,close,activateBase,hasOriginalFang,setSystemFang};
})();
