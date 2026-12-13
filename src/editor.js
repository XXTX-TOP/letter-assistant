function download(blob,name){
 if(window.webkit?.messageHandlers?.saveFile){
  const reader=new FileReader();
  reader.onload=()=>window.webkit.messageHandlers.saveFile.postMessage({name,data:reader.result.split(',')[1]});
  reader.onerror=()=>notify('无法读取生成的文件，请重新导出。');reader.readAsDataURL(blob);return;
 }
 const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(blob);document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
function fileName(){const m=model();return m.date.replace(/-/g,'')+(m.seq?'-'+m.seq.padStart(3,'0'):'')+'-'+Array.from(m.subject||'工作联系函').slice(0,64).join('').replace(/[\\/:*?"<>|]/g,'_').replace(/[. ]+$/,'')}
function remember(){
 clearTimeout(storeTimer);
 try{localStorage.setItem(KEY,JSON.stringify(getDraft()));$('state').textContent='草稿已存本机'}
 catch(e){
  try{localStorage.removeItem(KEY)}catch(_){}
  $('state').textContent='未缓存，请保存草稿';
  if(!$('state').dataset.warned){$('state').dataset.warned=1;notify('浏览器存储受限或图片较大，请点“保存草稿”保留完整内容。')}
 }
}
function changed(e){
 const field=e&&e.target;
 const item=field&&field.closest('.item');
 const target=typeof e==='string'?e:item?'block:'+Array.from($('materials').children).indexOf(item):field?(field.id||field.name):'';
 $('flash').hidden=true;
 revision++;
 cancelAnimationFrame(renderTimer);renderTimer=requestAnimationFrame(()=>render(target));
 $('state').textContent='正在暂存…';clearTimeout(storeTimer);storeTimer=setTimeout(remember,350);
}
$('entry').addEventListener('input',changed);$('mode').onchange=changed;
for(const ev of ['click','keyup'])$('body').addEventListener(ev,()=>followInput('body'));
$('follow').onchange=()=>followInput('body');
window.addEventListener('pagehide',()=>{if(revision)remember()});
function ready(){if(pending){notify('图片正在载入，请稍候。');return false}return true}
function restore(d){
 const def=defaults();
 for(const k of ids)$(k).value=d[k]??def[k];
 $('sync').checked=d.sync!==false;$('embed').checked=d.embed!==false;
 for(const el of document.querySelectorAll('[name=level]'))el.checked=el.value===(d.level||'普通');
 blocks=d.blocks||[];$('attachdetails').open=!!(blocks.length||d.attachment);$('more').open=!$('sync').checked;
 showBlocks();render();$('desk').scrollTop=0;document.querySelector('.editor').scrollTop=0;
}
function validDraft(s){
 const d=JSON.parse(s);
 if(d?.version!==1||typeof d.sync!=='boolean'||!levels.includes(d.level)||!['both','one'].includes(d.mode)||!['auto','colon','zhi'].includes(d.salute)||!Array.isArray(d.blocks)||d.blocks.length>80)throw Error();
 if(d.footerMode==null)d.footerMode='standard';
 for(const k of ids){if(typeof d[k]!=='string'||d[k].length>($(k).maxLength>0?$(k).maxLength:50000))throw Error()}
 for(const b of d.blocks){
  if(!['photo','point'].includes(b.kind)||!Array.isArray(b.pics)||b.pics.length>2)throw Error();
  for(const k of ['caption','trade','drawing','place','problem','advice'])if(typeof b[k]!=='string'||b[k].length>5000)throw Error();
  for(const p of b.pics){
   if(!Number.isInteger(p.w)||!Number.isInteger(p.h)||p.w<=0||p.h<=0||p.w>60000||p.h>60000||typeof p.url!=='string'||!/^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[a-zA-Z0-9+/]+={0,2}$/.test(p.url))throw Error();
  }
 }
 if(!['standard','high','classic'].includes(d.footerMode))d.footerMode='standard';
 return d;
}
function canReplace(){
 const d=getDraft(),df=defaults();
 return !(blocks.length||ids.some(k=>d[k]!==df[k])||!d.sync||d.level!=='普通')||confirm('这会替换当前草稿。需要保留时，请先取消并点“保存草稿”。继续吗？');
}
$('fresh').onclick=()=>{
 if(!ready()||!canReplace())return;
 clearTimeout(storeTimer);revision=0;
 try{localStorage.removeItem(KEY)}catch(_){}
 restore({});$('state').textContent='本机离线处理';$('subject').focus()
};
$('save').onclick=()=>{if(!ready())return;download(new Blob([JSON.stringify(getDraft())],{type:'application/json'}),fileName()+'.草稿.json');notify('草稿已生成。把 .json 文件带到另一台电脑，用“打开草稿”继续填写。')};
$('open').onclick=()=>{if(ready())$('load').click()};
$('load').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 if(f.size>120*1024*1024)return notify('草稿超过 120 MB，无法读取。');
 try{
  const d=validDraft(await f.text());
  for(const b of d.blocks)for(const p of b.pics){const im=new Image();im.src=p.url;await im.decode();p.w=im.naturalWidth;p.h=im.naturalHeight}
  if(!ready()||!canReplace())return;restore(d);changed();notify('已打开草稿');
 }catch(_){notify('无法读取此文件，请选择本助手保存的 .草稿.json 文件。')}
};
function addBlock(kind){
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
  <div class="thumbs">${b.pics.map((p,j)=>`<div class="thumb"><img alt="图片 ${j+1}" src="${p.url}"><button type="button" data-index="${j}" aria-label="移除第${j+1}张图">×</button></div>`).join('')}</div><input type="file" hidden accept="image/jpeg,image/png" multiple><button class="pick" type="button" ${b.pics.length===2?'hidden':''}>选择图片（本组最多两张）</button>`;
  el.querySelectorAll('[data-k]').forEach(input=>input.oninput=()=>{b[input.dataset.k]=input.value});
  el.querySelector('.remove').onclick=()=>{if((b.pics.length||b.problem||b.advice||b.caption||b.trade||b.place||b.drawing)&&!confirm('移除这一组和组内图片吗？'))return;blocks.splice(i,1);showBlocks();changed()};
  if(i)el.querySelector('.up').onclick=()=>{blocks.splice(i,1);blocks.splice(i-1,0,b);showBlocks();changed()};
  el.querySelectorAll('[data-index]').forEach(btn=>btn.onclick=()=>{b.pics.splice(Number(btn.dataset.index),1);showBlocks();changed()});
  const picker=el.querySelector('[type=file]');
  el.querySelector('.pick').onclick=()=>picker.click();
  picker.onchange=async()=>{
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
$('seq').onblur=()=>{if(/^\d{1,2}$/.test($('seq').value)){$('seq').value=$('seq').value.padStart(3,'0');changed()}};
$('subject').addEventListener('input',()=>{$('subject').style.height='42px';$('subject').style.height=Math.min(130,$('subject').scrollHeight+2)+'px'});
$('entry').onsubmit=e=>e.preventDefault();
$('export').onclick=async()=>{
 if(!ready())return;
 render();const m=model();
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
 const name=fileName()+'.docx',btn=$('export'),html=btn.innerHTML;
 btn.disabled=true;btn.textContent='正在生成…';
 try{const blob=await docx(m);download(blob,name);remember();notify(m.seq?'已生成 Word 文件，请核对签发信息与分页。':'已生成 Word 文件，流水号留空供补填。')}
 catch(err){notify('生成失败，请先保存草稿，并检查图片是否完整。');console.error(err)}finally{btn.disabled=false;btn.innerHTML=html}
};
window.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();$('save').click()}});
let initial={};
try{const data=localStorage.getItem(KEY);if(data){initial=validDraft(data);$('state').textContent='已恢复本机草稿'}}catch(_){$('state').textContent='请手动保存草稿'}
restore(initial);
loadSong();
if(document.fonts)document.fonts.ready.then(()=>render());
