let activeSaves=0;
function download(blob,name,request="",archive=null){
 const bridge=window.webkit?.messageHandlers?.fileStream;
 if(archive)request=filing.capture(blob,name,request,archive);
 if(bridge){
  activeSaves++;
  return saveInChunks(bridge,blob,name,request).finally(()=>{activeSaves--});
 }
 if(window.webkit?.messageHandlers?.saveFile){
  const reader=new FileReader();
  const failed=()=>{if(request)wordSession.saved(request,false);notify('未能提交保存，请重新导出。')};
  reader.onload=()=>{
   try{window.webkit.messageHandlers.saveFile.postMessage({name,request,data:reader.result.split(',')[1]})}
   catch(_){failed()}
  };
  reader.onerror=reader.onabort=failed;
  try{reader.readAsDataURL(blob)}catch(_){failed()}
  return;
 }
 const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(blob);document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
function fileName(m=model()){return m.date.replace(/-/g,'')+(m.seq?'-'+m.seq.padStart(3,'0'):'')+'-'+Array.from(m.subject||'工作联系函').slice(0,64).join('').replace(/[\\/:*?"<>|]/g,'_').replace(/[. ]+$/,'')}
let savedRevision=-1,letterWrite=null,letterIdentity,unopenedRecovery=false;
// Never overwrite a draft we deliberately did not reopen, even on pagehide.
function protectUnopenedLetter(){
 if(!unopenedRecovery)return true;
 try{
  photoDrafts.checkWriter('工作联系函');
  const prior=localStorage.getItem(KEY);
  if(!photoDrafts.active('工作联系函')&&(!prior||draftShelf.keep(validDraft(prior),'未恢复的旧稿'))){
   unopenedRecovery=false;return true;
  }
 }catch{}
 $('state').textContent='已保留上次草稿，请另存当前稿';
 return false;
}
function remember(){
 clearTimeout(storeTimer);
 if(globalThis.letterPersonal?.enabled('save')===false)return;
 if(savedRevision===revision||letterWrite?.revision===revision)return;
 if(!protectUnopenedLetter())return;
 const d=getDraft();
 const log=globalThis.letterLog?.measure?.('SAVE','write');
 if(photoDrafts.large(d)){
  const job=letterWrite={revision};
  if(!projectUI?.active)$('state').textContent='正在保存带图草稿…';
  photoDrafts.save(d,draftShelf.title(d)).then(saved=>{
   if(letterWrite!==job||revision!==job.revision||!saved){log?.('SAVE_CANCEL');return}
   savedRevision=revision;
   log?.('SAVE');
   if(!projectUI?.active)$('state').textContent='带图草稿已存本机';
  }).catch(err=>{
   if(letterWrite!==job||revision!==job.revision){log?.('SAVE_CANCEL');return}
   log?.('WRITE');
   if(!projectUI?.active)$('state').textContent='未缓存，请保存草稿';
   notify(err.message||'带图草稿暂存失败，请另存草稿文件。');
  }).finally(()=>{if(letterWrite===job)letterWrite=null});
  return;
 }
 try{
  photoDrafts.saveText('工作联系函',KEY,JSON.stringify(d));
  savedRevision=revision;
  log?.('SAVE');
  if(!projectUI?.active)$('state').textContent='草稿已存本机';
 }catch(e){
  log?.(e.name==='DraftConflict'?'CONFLICT':'WRITE');
   if(e.name==='DraftConflict'){
   $('state').textContent='草稿冲突，请另存';notify(e.message);return;
  }
  $('state').textContent='未缓存，请保存草稿';
  if(!$('state').dataset.warned){$('state').dataset.warned=1;notify('本机存储空间不足，请另存草稿文件。')}
 }
}
function resumeLetter(){
 if(revision||globalThis.letterDocumentCenter?.state().home||globalThis.letterPersonal?.enabled('restore')===false)return;
 photoDrafts.resume('工作联系函',()=>!projectUI.active&&!revision,d=>{
  restore(d);revision++;savedRevision=revision;globalThis.letterLog?.add('RESTORE');
 });
}
const letterCenter=$('letterCenter');
for(const {center} of residentNotices.centers)letterCenter.add(new Option(center,center));
function syncLetterCenter(){
 const org=$('org').value,dept=$('branch').value;
 letterCenter.value=org===defaults().org&&dept===defaults().branch?'company':
  !dept&&residentNotices.centers.some(row=>row.center===org)?org:'';
}
function changed(e){
 if(e?.target&&previewSync.held(e))return;
 window.letterPeers?.changed();
 const field=e&&e.target;
 if(field===letterCenter){
  if(!letterCenter.value){$('org').focus();return}
  const original=letterCenter.value==='company';
  $('org').value=original?defaults().org:letterCenter.value;
  $('branch').value=original?defaults().branch:'';
  if(original&&!$('stem').value.trim())$('stem').value=defaults().stem;
  notify('已切换发文单位，请核对编号前缀和经办人。');
 }
 if(field===$('org')||field===$('branch'))syncLetterCenter();
 if(field?.id==='template'){
  const profile=layout.profiles[field.value];
  if(profile){$('mode').value=profile.mode;$('footerMode').value=profile.footerMode}
 }else if(field?.id==='mode'||field?.id==='footerMode')$('template').value='legacy';
 const item=field&&field.closest('.item');
 const target=typeof e==='string'?e:item?'block:'+Array.from($('materials').children).indexOf(item):field?(field.id||field.name):'';
 if((target==='date'||target==='sync')&&$('sync').checked)$('signDate').value=$('date').value;
 if(!$('flash').hidden)$('flash').hidden=true;
 revision++;
 // Advance verified small edits only. The shared compositionend handler
 // also covers WebKit commits without a final input.
 const quick=target==='body'&&previewSync.promptInput(e)&&bodyPlan?.plainKey&&
  Math.abs(bodyPlan.source.length-field.value.length)<=2;
 previewSync.request(render,target,quick,e);
 showPendingDraft();
 clearTimeout(storeTimer);
 if(globalThis.letterPersonal?.enabled('save')!==false)storeTimer=setTimeout(remember,350);
}
$('entry').addEventListener('input',changed);$('mode').onchange=changed;
previewSync.bind($('entry'),'textarea,input[type="text"],input:not([type])');
document.addEventListener('visibilitychange',()=>{if(!document.hidden)previewSync.flush()});
window.addEventListener('pageshow',()=>previewSync.flush());
for(const ev of ['click','keyup'])$('body').addEventListener(ev,()=>followInput('body'));
$('follow').onchange=()=>followInput('body');
window.addEventListener('pagehide',()=>{if(revision)remember()});
function ready(switching=false){
 if(pending){notify('图片或草稿正在载入，请稍候。');return false}
 if(switching&&photoDrafts.busy){notify('正在保存带图草稿，请稍候。');return false}
 return true;
}
function receiveLetterEdit(d){
 const prior=getDraft();
 if(blocks.length!==d.blocks.length)throw Error('附页结构有变化，请重新共享。');
 for(let i=0;i<blocks.length;i++){
  const item=blocks[i],next=d.blocks[i],el=$('materials').children[i];
  for(const key of ['trade','place','drawing','problem','advice','caption'])if(item[key]!==next[key]){
   item[key]=next[key];
   const input=el?.querySelector('[data-k="'+key+'"]');if(input)input.value=item[key];
  }
 }
 if(JSON.stringify(d.marks)!==JSON.stringify(prior.marks)||JSON.stringify(d.typography)!==JSON.stringify(prior.typography)||
    Object.keys(prior.marks||{}).some(k=>textMarks.lookup(d,k)!==textMarks.lookup(prior,k)))formatUI.load(d,false);
 for(const k of ids)if(d[k]!==prior[k])$(k).value=d[k];
 $('sync').checked=d.sync!==false;$('embed').checked=d.embed!==false;
 for(const el of document.querySelectorAll('[name=level]'))el.checked=el.value===(d.level||'普通');
 syncLetterCenter();changed();
}
// Bulk restore only. In the macOS WebKit host, assigning a long multiline
// value to a rendered textarea can make every subsequent native insertion
// expensive. Populate the same control off-tree and return it synchronously.
// Never detach a focused field, touch live input, or create another editor.
function restoreBodyValue(field,value){
 if(!window.webkit?.messageHandlers?.letterDesktop||typeof value!=='string'||value.length<2048||
    !value.includes('\n')||!field.isConnected||field===document.activeElement){
  field.value=value;return;
 }
 const parent=field.parentNode,next=field.nextSibling;
 field.remove();
 try{field.value=value}
 finally{parent.insertBefore(field,next)}
}
function restore(d,resuming=false){
 globalThis.letterPersonal?.cancelReview();
 // Text and revision can coincide after restoring a different document.
 globalThis.letterCompletion?.clear?.();
 filing.reset();
 workspace.resetPaste();
 formatUI.load(d,false);
 $('report').hidden=true;
 // A restored or new letter can reuse the previous revision number.
 letterIdentity=Symbol();
 photoDrafts.restoredLetter?.(resuming);
 savedRevision=-1;letterWrite=null;resetMetrics();
 const def=defaults();
 for(const k of ids){
  const value=d[k]??def[k];
  if(k==='body')restoreBodyValue($(k),value);else $(k).value=value;
 }
 syncLetterCenter();
 $('sync').checked=d.sync!==false;$('embed').checked=d.embed!==false;
 for(const el of document.querySelectorAll('[name=level]'))el.checked=el.value===(d.level||'普通');
 blocks=d.blocks||[];$('attachdetails').open=!!(blocks.length||d.attachment);$('more').open=!$('sync').checked;
 previewSync.reset();showBlocks();render();$('desk').scrollTop=0;document.querySelector('.editor').scrollTop=0;
}
function validDraft(s){
 const d=typeof s==='string'?JSON.parse(s):s;
 return d?.format==='letter-assistant/v1'?prepare(d).d:validateDraft(d);
}
function canReplace(){
 const d=getDraft(),df=defaults();
 return !(blocks.length||ids.some(k=>d[k]!==df[k])||!d.sync||d.level!=='普通')||confirm('这会替换当前草稿。需要保留时，请先取消并点“保存草稿”。继续吗？')&&draftShelf.before(d);
}
$('fresh').onclick=()=>{
 if(window.letterPeers?.guard())return;
 if(projectUI?.active)return projectUI.fresh();
 if(!ready(true)||!canReplace())return;
 clearTimeout(storeTimer);
 if(!protectUnopenedLetter())return;
 try{photoDrafts.saveText('工作联系函',KEY,null)}catch(e){notify(e.message);return}
 revision=0;restore({});$('state').textContent='本机离线处理';$('subject').focus()
};
$('save').onclick=()=>{if(!ready())return;if(projectUI?.active)return projectUI.save();const d=getDraft();draftShelf.keep(d,'另存时');download(new Blob([JSON.stringify(d)],{type:'application/json'}),fileName()+'.草稿.json');notify('草稿已生成。把 .json 文件带到另一台电脑，用“打开草稿”继续填写。')};
$('open').onclick=()=>{if(ready())$('load').click()};
$('load').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';
 if(f&&await openDraftFile(f)&&!/\.(?:docx?|dotx|wps|docm)$/i.test(f.name))globalThis.letterDocumentCenter?.selected(f);
};
async function openDraftFile(f,canOpen=()=>true){
 if(!f)return false;
 if(/\.region\.json$/i.test(f.name)&&window.letterRegional?.openDraft){
  const rev=revision,at=projectUI.stamp,id=letterIdentity;
  return window.letterRegional.openDraft(f,()=>rev===revision&&at===projectUI.stamp&&id===letterIdentity&&
   canOpen()&&ready(true)&&!window.letterPeers?.guard());
 }
 if(/\.(?:docx?|dotx|wps|docm)$/i.test(f.name))return importFiles([f]);
 if(f.size>120*1024*1024)return notify('草稿超过 120 MB，无法读取。');
 try{
  const rev=revision,at=projectUI.stamp;
  const doc=JSON.parse(await f.text());
  if(at!==projectUI.stamp||rev!==revision||!ready(true))return false;
  return await openValidatedDraft(doc,f.name);
 }catch(_){notify('无法读取此文件，请选择本助手保存的 .草稿.json 文件。');return false}
}
async function openValidatedDraft(doc,name='',source=''){
  const rev=revision,at=projectUI.stamp,identity=letterIdentity;
  const current=()=>at===projectUI.stamp&&rev===revision&&identity===letterIdentity&&ready(true);
  const persisted=source==='recovery'||source==='activePhoto';
  if(doc?.format===projectDocs.format&&doc.kind===projectDocs.dispatch.kind&&doc.blocks?.length){
   await projectDocs.dispatch.verifyImages(doc);
   if(!current())return false;
  }
  if(doc?.format===templatePreset.format)return wordSession.presets.open(doc);
  if(doc?.format===projectDocs.format)return projectUI.openDraft(doc,persisted,name,persisted);
  const d=validDraft(doc);
  for(const b of d.blocks)for(const p of b.pics){const im=new Image();im.src=p.url;await im.decode();p.w=im.naturalWidth;p.h=im.naturalHeight}
  if(!current()||!canReplace()||!projectUI.choose('工作联系函'))return false;
  clearTimeout(storeTimer);restore(d,source==='recovery');revision++;
  if(persisted){
   unopenedRecovery=false;savedRevision=revision;
   $('state').textContent=source==='activePhoto'?'已恢复带图草稿':'已恢复本机草稿';
  }else if(globalThis.letterPersonal?.enabled('save')===false)showPendingDraft();
  else remember();
  notify('已打开草稿',{opened:true});
  return true;
}
function addBlock(kind){
 if(window.letterPeers?.guard('协作时不能添加附页或图片，请先另存草稿并结束协作。'))return;
 if(blocks.length>=80){notify('本函已达 80 组，请另附材料。');return}
 const b={kind,caption:'',trade:'',drawing:'',place:'',problem:'',advice:'',pics:[]};
 blocks.push(b);showBlocks();changed();
 const last=$('materials').lastElementChild;last.scrollIntoView({block:'nearest'});
 if(kind==='photo')last.querySelector('input[type=file]').click();else last.querySelector('input').focus();
}
function field(label,k,value,area=false){
 const open=area?`<textarea data-k="${k}" maxlength="5000" rows="2">${esc(value)}</textarea>`:`<input data-k="${k}" maxlength="150" value="${esc(value)}">`;
 return `<label class="field"><span>${label}</span>${open}</label>`;
}
function showBlocks(){
 const box=$('materials');box.replaceChildren();
 blocks.forEach((b,i)=>{
  const el=document.createElement('div');el.className='item';
  const fs=b.kind==='point'?`<div class="row">${field('专业','trade',b.trade)}${field('图纸点位','place',b.place)}</div>${field('图纸名称','drawing',b.drawing)}${field('问题','problem',b.problem,true)}${field('建议','advice',b.advice,true)}`:field('图片说明（选填）','caption',b.caption);
  el.innerHTML=`<div class="labelrow"><strong>${i+1} · ${b.kind==='point'?'问题建议表':'现场图片'}</strong><div class="actions2">${i?'<button type="button" class="link up">上移</button>':''}<button type="button" class="link remove">移除</button></div></div>${fs}
  <div class="thumbs">${b.pics.map((p,j)=>`<div class="thumb"><img alt="图片 ${j+1}" decoding="async" loading="lazy" src="${photoURL(p)}"><button type="button" data-index="${j}" aria-label="移除第${j+1}张图">×</button></div>`).join('')}</div><input type="file" hidden accept="image/jpeg,image/png" multiple><button class="pick" type="button" ${b.pics.length===2?'hidden':''}>选择图片（本组最多两张）</button>`;
  el.querySelectorAll('[data-k]').forEach(input=>{input.dataset.richPath='blocks.'+i+'.'+input.dataset.k;input.oninput=()=>{b[input.dataset.k]=input.value}});
  el.querySelector('.remove').onclick=()=>{if((b.pics.length||b.problem||b.advice||b.caption||b.trade||b.place||b.drawing)&&!confirm('移除这一组和组内图片吗？'))return;formatUI.reindex('blocks',i);blocks.splice(i,1);showBlocks();changed()};
  if(i)el.querySelector('.up').onclick=()=>{formatUI.reindex('blocks',i,1,1,true);blocks.splice(i,1);blocks.splice(i-1,0,b);showBlocks();changed()};
  el.querySelectorAll('[data-index]').forEach(btn=>btn.onclick=()=>{b.pics.splice(Number(btn.dataset.index),1);showBlocks();changed()});
  const picker=el.querySelector('[type=file]');
  el.querySelector('.pick').onclick=()=>picker.click();
  picker.onchange=async()=>{
   if(window.letterPeers?.guard('请结束协作后再更换图片。')){picker.value='';return}
   if(picker.files.length>2-b.pics.length){picker.value='';return notify('每组最多两张，请分组添加。')}
   const list=Array.from(picker.files);picker.value='';
   let sum=blocks.flatMap(x=>x.pics).reduce((a,p)=>a+p.url.length*.75,0);
   if(list.some(f=>f.size>20*1024*1024)||sum+list.reduce((a,f)=>a+f.size,0)>75*1024*1024)return notify('单张图片请控制在 20 MB 内，本函图片合计不超过 75 MB。');
   pending++;el.querySelector('.pick').disabled=true;
   try{
    const loaded=[];
    for(const f of list){
     const url=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=fail;r.readAsDataURL(f)});
     if(!/^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)/.test(url))throw Error();
     const im=new Image();im.src=url;await im.decode();loaded.push({url,w:im.naturalWidth,h:im.naturalHeight});
    }
    if(b.pics.length+loaded.length<=2)b.pics.push(...loaded);
   }catch(_){notify('图片读取失败，请使用完整的 JPG 或 PNG 文件。')}
   finally{pending--;showBlocks();changed('block:'+blocks.indexOf(b))}
  };
  box.appendChild(el);
 });
}
$('addPic').onclick=()=>addBlock('photo');$('addPoint').onclick=()=>addBlock('point');
function insertHeading(sub){
 const area=$('body'),v=area.value.slice(0,area.selectionStart),lead=v&&!v.endsWith('\n')?'\n':'';
 const num=sub?lines(v.split(/(?:^|\n)\s*[一二三四五六七八九十百]+、/).pop()).filter(s=>/^\d+、/.test(s)).length+1:lines(v).filter(s=>isHeading(s)).length+1;
 const zh='一二三四五六七八九',n=num<10?zh[num-1]:num<100?(num>=20?zh[Math.floor(num/10)-1]:'')+'十'+(zh[num%10-1]||''):num;
 area.setRangeText(lead+(sub?num:n)+'、',area.selectionStart,area.selectionStart,'end');area.focus();changed('body')
}
$('section').onclick=()=>insertHeading(false);$('subsection').onclick=()=>insertHeading(true);
for(const k of ['close1','close2'])$(k).onclick=()=>{$('closing').value=$(k).textContent;changed('closing')};
$('numberMonth').onblur=()=>{if(/^[1-9]$/.test($('numberMonth').value)){$('numberMonth').value='0'+$('numberMonth').value;changed('numberMonth')}};
$('resetNumber').onclick=()=>{
 $('numberYear').value='';$('numberMonth').value='';changed('numberYear');
};
$('useToday').onclick=()=>{$('date').value=today();changed('date')};
$('seq').onblur=()=>{if(/^\d{1,2}$/.test($('seq').value)){$('seq').value=$('seq').value.padStart(3,'0');changed()}};
$('subject').addEventListener('input',()=>{$('subject').style.height='42px';$('subject').style.height=Math.min(130,$('subject').scrollHeight+2)+'px'});
$('entry').onsubmit=e=>e.preventDefault();
$('review').onclick=async()=>{
 await songReady;await document.fonts.ready;
 if(projectUI?.active)return projectUI.check();
 render();const m=model();if(!reviewLayout(m).length)documentCheck.inspect(getDraft(),m);
};
let allowFallback=false;
$('export').onclick=async()=>{
 if(!ready())return;
 if(projectUI?.active)return projectUI.exportWord();
 const draft=getDraft(),m=letterModel(draft);
 const req=[['subject',m.subject],['to',m.to],['body',m.body.length],['org',one(m.org)],['stem',one(m.stem).replace(/-+$/,'')]];
 for(const [k,ok] of req)if(!ok){if($('more').contains($(k)))$('more').open=true;$(k).focus();notify('请先填写'+({subject:'函件主题',to:'收文单位',body:'正文',org:'公司名称',stem:'编号前缀'})[k]+'。');return}
 if($('more').querySelector(':invalid'))$('more').open=true;
 if(!$('entry').reportValidity())return;
 for(let i=0;i<blocks.length;i++){
  const b=blocks[i];
  if((b.kind==='photo'&&!b.pics.length)||(b.kind==='point'&&(!one(b.problem)||!one(b.advice)))){
   $('attachdetails').open=true;$('materials').children[i].scrollIntoView({block:'center'});notify('请补全第 '+(i+1)+' 组的图片或问题与建议，也可以移除该组。');return
  }
 }
 const name=fileName(m)+'.docx',btn=$('export'),html=btn.innerHTML;
 btn.disabled=true;btn.textContent='正在生成…';
 try{
  const source=letterIdentity,snapshot=revision,stamp=projectUI.stamp;
  const current=()=>source===letterIdentity&&snapshot===revision&&stamp===projectUI.stamp&&
   !projectUI.active&&!document.body.classList.contains('reading');
  await songReady;if(!await personalFonts.ready(false,m))return;
  if(!current())return notify('内容已变动，请重新导出。');
  previewSync.cancel();render('',m);
  const issues=reviewLayout(m);
  if(issues.length)return notify(issues[0]+'，请检查排版后再导出。');
  if(!documentCheck.inspect(draft,m,true))return;
  if(m.embed&&!nativeSong&&!allowFallback){
   if(!confirm('未加载可嵌入的 SimSun 宋体。使用内置备用宋体 Letter Song 导出吗？取消后可选择本机宋体。'))return;
   allowFallback=true;
  }
  const blob=await docx(m);if(!current())return notify('内容已变动，请重新导出。');
  download(blob,name,'',filing.prepare(draft,m,name,'Word'));if(!filing.nativeSave)documentCheck.record(m);remember();notify(m.seq?'已生成 Word 文件，请核对签发信息与分页。':'已生成 Word 文件，流水号留空供补填。')}
 catch(err){if(err.name==='AbortError'||err.message?.startsWith('精简嵌字'))return notify(err.message);notify('生成失败，请先保存草稿，并检查图片是否完整。')}finally{btn.disabled=false;btn.innerHTML=html}
};
window.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();$(document.body.classList.contains('reading')?'saveWord':'save').click()}});
let initial={};
try{
 const data=localStorage.getItem(KEY);
 photoDrafts.watchText('工作联系函',KEY,data);
 const photo=photoDrafts.observe('工作联系函');
 const recoveryOff=globalThis.letterPersonal?.enabled('restore')===false;
 if(globalThis.letterDocumentCenter?.state().home||recoveryOff){
  unopenedRecovery=!!(photo||data);
  if(unopenedRecovery)$('state').textContent=recoveryOff?'自动恢复已关闭 · 已保留上次草稿':'已保留上次草稿';
 }else if(!photo&&data){
  initial=validDraft(data);globalThis.letterLog?.add('RESTORE');$('state').textContent='已恢复本机草稿';
 }
}catch(_){$('state').textContent='请手动保存草稿'}
restore(initial,!!initial.version||initial.format==='letter-assistant/v1');
const songReady=Promise.all([loadSong(),personalFonts.activateBase()]);
if(document.fonts){
 const fontsChanged=()=>{resetMetrics();render()};
 document.fonts.addEventListener('loadingdone',fontsChanged);
}
