// The draft, original Word editor and existing Word size settings are untouched.
const fontProof=(()=>{
 const panel=$('proofPanel'),body=$('proofBody'),toggle=$('proofToggle'),roles=$('proofRoles');
 const strict=$('proofStrict'),rights=$('proofRights'),alternative=$('proofFallback');
 const badge=$('proofBadge'),status=$('proofStatus'),upload=$('proofFile');
 const current=()=>projectUI.active?projectDocs.model(projectDocs.normalize(projectUI.get())):model();
 const stamp=()=>[revision,projectUI?.stamp,projectUI?.kind,fontSources.serial,strict.checked,rights.checked,
  document.body.classList.contains('reading')].join('/');
 let previous='',generation=0,timer=0,alt=false,running=false,latest,blank=false,writing=false;
 function cancel(){
  if(!writing)return false;
  generation++;
  return true;
 }
 const mode=()=>alt?'fallback':strict.checked?'strict':'normal';
 const suffix=method=>method==='fallback'?'-字体替代版.docx':'.docx';
 let acceptedFallbackStamp=null;
 function fallbackAccepted(){return acceptedFallbackStamp===stamp()}
 async function prepare(m,method){
  if(method==='fallback')return true;
  if(method==='strict'){
   await personalFonts.ensure(m.faceIDs||officeFaces.used(m));
   await document.fonts.ready;
   return true;
  }
  if(!await personalFonts.ready(false,m))return false;
  if(!m.embed||nativeSong||fallbackAccepted())return true;
  if(!confirm('未确认可嵌入的 SimSun 宋体。此稿在内容和字体不变时，使用内置备用宋体 Letter Song 导出吗？也可以取消后选择不嵌字的替代版。'))return false;
  acceptedFallbackStamp=stamp();
  return true;
 }
 function line(root,key,value){
  const dt=document.createElement('dt'),dd=document.createElement('dd');
  dt.textContent=key;dd.textContent=value;root.append(dt,dd);
 }
 function report(p,doc){
  roles.replaceChildren();
  const summary=r=>{
   const src=r.src;
   if(!src)return '实际字款待核';
   const name=(src.origin==='open'?'备用 ':'')+src.name;
   return r.missing?.count?'主字体缺字 '+r.missing.examples[0]+' · '+name:name+
    (src.known?' · 已核验':src.origin==='open'?'':' · 版本未确认');
  };
  const main=summary(p.roles.body),headingText=summary(p.roles.title);
  $('bodyFont').textContent=main+' '+p.size+' 磅';
  $('songInfo').textContent='标题 '+headingText;
  $('proofMini').textContent='标题预览 '+headingText+'　正文预览 '+main+'。实际嵌入情况请查看「字体核对」。';
  $('bodyFontMenu').title='正文要求 '+p.roles.body.expected.join('、')+' · 预览 '+main+' · 点击管理字体';
  $('bodyFontMenu').setAttribute('aria-label',$('bodyFontMenu').title);
  for(const r of Object.values(p.roles)){
   const item=document.createElement('div'),heading=document.createElement('strong'),list=document.createElement('dl');
   heading.textContent=r.label;
   const target=r.defaults.join('、')+(r.selected?' · 稿件选择 '+officeFaces.get(r.selected).title:'');
   line(list,'模板',target);
   if(r.system)line(list,'系统发现',r.system);
   line(list,'预览',r.preview);
   if(r.src){
    const meta=r.src.meta;
    const bits='0x'+meta.fsType.toString(16).toUpperCase().padStart(4,'0');
    line(list,'许可位',bits+(meta.editable?meta.subset?' · 允许完整或子集嵌入':' · 仅允许完整嵌入':' · 未确认可编辑嵌入'));
   }
   const data=doc?.out[r.key];
   line(list,'Word',!data?'待导出核对':(data.names.join('、')||'未确认'));
   if(data)line(list,'嵌入',data.note);
   item.dataset.role=r.key;item.append(heading,list);
   if(r.src||data?.hash){
    const hash=document.createElement('code');
    hash.textContent='SHA-256 前 12 位 · 预览 '+(r.src?.hash.slice(0,12)||'—')+' / Word '+(data?.hash?.slice(0,12)||'—');
    item.append(hash);
   }
   if(r.issues.length){
    const reason=document.createElement('p');reason.className='proofReason';
    reason.textContent=r.issues.join('。');item.append(reason);
   }
   roles.append(item);
  }
 }
 function show(open){
  body.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
 }
 function message(label,text,state='neutral'){
  badge.textContent=label;status.textContent=text;panel.dataset.state=state;
 }
 function begin(){
  clearTimeout(timer);previous=stamp();
  const id=++generation;
  return ()=>id===generation&&previous===stamp();
 }
 function describe(p){
  const gap=Object.values(p.roles).find(r=>r.missing?.count);
  const notes=gap?gap.label+'主字体缺字 '+gap.missing.examples[0]:p.unsupported.length?'部分结构待核对 · '+p.unsupported.join('、'):
   p.ready?'预览字库及用字已核对':'预览字库待核对';
  message(notes,'当前预览 '+p.pages+' 页。'+(p.ready?'导出后再核对嵌入的常规字面。':
   '请查看下方原因，可导入匹配字库或选用替代版。'),p.ready?'neutral':'warn');
 }
 async function inspect(){
  if(running||document.body.classList.contains('reading'))return;
  if(body.hidden&&!strict.checked)return;
  const live=begin();
  try{
   await songReady;
   if(!live())return;
   const plan=await fontRoles.inspect(current());
   if(!live())return;
   report(plan);describe(plan);
  }catch(_){
   if(live()){roles.replaceChildren();message('暂时无法核对','请先补全稿件，并确认预览已更新。','warn')}
  }
 }
 function invalidate(force=false){
  const key=stamp();
  if(!force&&key===previous)return;
  previous=key;generation++;clearTimeout(timer);setBlank(false);
  if(roles.childElementCount)roles.replaceChildren();
  const label=strict.checked?'精确模式 · 待核对':'查看预览与 Word 字体';
  if(badge.textContent!==label)message(label,'请按当前稿件重新核对。');
  // Computing the visible typeface walks every paragraph. Do it on demand
  // for a collapsed panel. Explicit exports always re-inspect the live draft.
  if(!body.hidden||strict.checked)timer=setTimeout(inspect,220);
 }
 function stop(label,reason){
  show(true);message(label,reason,'warn');panel.scrollIntoView({block:'nearest'});
  throw new DOMException(reason,'AbortError');
 }
 function fresh(live){
  if(!live())throw new DOMException('稿件或字体已变动，请重新核对后导出。','AbortError');
 }
 function locked(value){
  running=value;
  for(const el of [alternative,strict,rights,$('proofPick'),$('proofReopen'),$('proofInspect'),$('proofExport')])el.disabled=value;
 }
 function setBlank(value){
  blank=value;
  const label=value?'仅本次导出空白模板替代版（不嵌字）':'仅本次导出替代版（不嵌字）';
  if(alternative.textContent!==label)alternative.textContent=label;
 }
 function summary(p,result,method,proven=true){
  report(p,result);
  if(result.mismatch){
   message('字库身份不符','Word 声明和实际字库不一致。请核对下方内部名称，勿将这份文件当作原字库版本。','warn');
  }else if(result.exact&&rights.checked&&proven){
   message('标题与正文嵌字一致','已从 DOCX 复核字名、用字和完整常规字面。当前预览 '+p.pages+' 页，Word 分页待核。','ok');
  }else if(method==='fallback'){
   const verified=result.aligned&&Object.values(result.out).every(r=>r.valid);
   message('替代版 · 未嵌字',(verified?'已核对 Word 字名。':'段落或字名待核。')+'收件端可能换字或重新分页。','warn');
  }else{
   const note=!result.aligned?'文稿段落不匹配。':!proven?'与本窗口最近一次导出无法逐字节确认。':
    !rights.checked&&result.exact?'尚未确认授权。':'';
   message('已检查 · 字体待确认',note+'请查看标题和正文的字名及实际嵌入情况。当前预览 '+p.pages+' 页，Word 分页待核。','warn');
  }
 }
 async function digest(file){
  if(file.size>64000000||!globalThis.crypto?.subtle)return;
  return filing.digest(file);
 }
 async function write(m,method,empty=false,log){
  if(running)throw new DOMException('正在核对字体，请稍候。','AbortError');
  if(method!==mode()&&method!=='fallback')throw new DOMException('导出选项已改变，请重试。','AbortError');
  const live=begin(),exact=method==='strict';
  const chosen=exact?{...m,embed:true,subsetFonts:false}:method==='fallback'?{...m,embed:false,subsetFonts:false}:wordOutput.model(m);
  locked(true);writing=true;setBlank(empty);
  try{
   if(empty&&exact)stop('空白模板待核','空白模板与当前填写稿不同，无法按预览核对。可导出不嵌字的空白模板替代版。');
   if(chosen.embed)try{await personalFonts.recheck(m)}
   catch(_){stop('字库校验失败','本次未生成文件。请重新导入或选择不嵌字的替代版。')}
   fresh(live);
   const p=await fontRoles.inspect(m);fresh(live);report(p);
   if(exact&&!p.ready)stop('精确导出已停止','有字库、字形或段落未能核验。'+(p.unsupported.length?p.unsupported.join('、')+'待复核。':'')+'可导入原字库或导出替代版。');
   const personal=nativeSong||personalFonts.hasOriginalFang()||(m.faceIDs||officeFaces.used(m)).some(id=>{
    const row=officeFaces.get(id);
    return personalFonts.mayEmbed(row);
   });
   if(chosen.embed&&(exact||personal)&&!rights.checked)stop('请确认嵌入授权','本次未导出。请确认您有权嵌入字体，或选择不嵌字的替代版。');
   message('正在核对 Word','正在检查生成文件中的字体声明和实际字库。');
   let file;
   log?.at('copy');
   try{file=await exportThread.write(chosen)}
   catch(err){
    fresh(live);
    if(err.name==='AbortError'){message('已取消','未生成文件。');throw err}
    stop('本次未导出',chosen.subsetFonts?'精简嵌字未完成，请选择完整嵌字或不嵌字。':'Word 生成失败，请检查图片及字体文件。');
   }
   fresh(live);
   let result;
   log?.at('verify');
   try{result=await fontDocxProof.examine(file,p)}
   catch(_){
    fresh(live);
    if(exact||method==='fallback')stop('本次导出已停止','未能从 DOCX 复核字体或不嵌字状态。请检查文件与字库。');
    message('字库待确认','未能读取生成文件的字库。请在 Word 中复核。','warn');
   }
   fresh(live);
   if(result){
    report(p,result);
    if(result.mismatch)stop('字库身份不符','Word 声明与实际字库不一致，本次未下载。可选择仅导出不嵌字的替代版。');
    if(method==='fallback'&&result.embedded)stop('替代版已停止','文件仍包含嵌入字库，本次未下载。');
    if(exact&&!result.exact)stop('精确导出已停止','声明、实际嵌字或用字核对未通过。本次没有下载。');
   }
   const hash=result?.packageHash||await digest(file).catch(()=>undefined);
   fresh(live);
   latest=hash;
   if(empty)message('空白模板 · 字体待核',chosen.embed?'空白模板请在 Word 中复核用字。':'空白模板未嵌字，请在 Word 中核对。','warn');
   else if(result)summary(p,result,method);
   wordOutput.record(chosen,file);return file;
  }finally{writing=false;locked(false);if(!live())invalidate(true)}
 }
 async function reopen(file){
  if(!file||running)return;
  const live=begin();locked(true);
  message('正在复核','正在只读核对所选文件。');
  try{
   await songReady;
   const p=await fontRoles.inspect(current());
   const result=await fontDocxProof.examine(file,p);
   const same=!!latest&&latest===await digest(file);
   if(live())summary(p,result,'reopen',same);
  }catch(_){
   if(live()){roles.replaceChildren();message('文件未通过核对','请选择本助手导出的有效 DOCX，当前内容已保留。','warn')}
  }finally{locked(false);if(!live())invalidate(true)}
 }
 toggle.onclick=()=>{show(body.hidden);if(!body.hidden&&(!roles.childElementCount||previous!==stamp()))inspect()};
 $('proofPick').onclick=()=>$('fontFiles').click();
 $('proofInspect').onclick=async()=>{
  if(window.linuxFonts&&!running){
   await personalFonts.refreshLinuxCatalog();
   await personalFonts.activateBase();
   await loadSong();
   await new Promise(requestAnimationFrame);
  }
  await inspect();
 };
 $('proofReopen').onclick=()=>upload.click();
 upload.onchange=()=>{const file=upload.files[0];upload.value='';reopen(file)};
 alternative.onclick=()=>{
  const action=$(blank?'blankForm':'export');
  if(running||action.disabled||$('export').disabled)return;
  alt=true;try{action.click()}finally{alt=false}
 };
 $('proofExport').onclick=()=>{
  if(running||$('export').disabled)return;
  if(!strict.checked){strict.checked=true;strict.onchange()}
  $('export').click();
 };
 rights.onchange=strict.onchange=()=>{
  $('proofHint').textContent=strict.checked?'精确模式启用。本窗口导出和校验用的 Word 均须完整嵌字。未通过时停止生成，替代版除外。':
   '精确模式仅用于当前窗口的「导出 Word」。无法验证时会停止下载。';
  wordOutput.sync({embed:projectUI.active?projectUI.get().embed:$('embed').checked});
  invalidate(true);
 };
 document.addEventListener('la-font-change',()=>{
  rights.checked=false;
  invalidate(true);
 });
 // Invalidate on edits and on programmatic draft switches.
 document.addEventListener('input',e=>{if(!panel.contains(e.target))queueMicrotask(()=>invalidate())});
 new MutationObserver(()=>invalidate()).observe($('sheets'),{subtree:true,childList:true,characterData:true});
 return {mode,prepare,suffix,write,invalidate,cancel,fallbackAccepted,forgetFallback:()=>{acceptedFallbackStamp=null}};
})();
