// Built-ins are resolved by name at export. Keep uploads local to the draft
// and discard EXIF, file names and metadata before adding an image.
function makeNoticeBrand({input,changedDoc,kind}){
 const root=$('noticeBrand'),enable=$('noticeBranded'),slots=$('logoSlots'),tip=$('logoTip');
 const names={north:'北方物业',key:'金钥匙',none:'不显示',custom:'自定义图片'};
 const normal=tip.textContent,base=input('branding'),controls={};
 // Switching to a built-in should not require opening the same file again.
 // Remember one image per side only while this draft is being edited.
 let logos=null,revision=0,uploading=false,recent={};
 const type=value=>typeof value==='string'?value:'custom';
 const guard=()=>window.letterPeers?.guard('请先结束同网协作，再导入自定义标识。');
 function sync(){
  root.hidden=!projectDocs.noticeBrand(kind());
  if(root.hidden)return;
  enable.checked=base.checked;
  slots.hidden=!base.checked;
  $('logoChoice').textContent=base.checked?[names[type(logos.left)],names[type(logos.right)]].join(' · '):'已关闭';
  for(const [side,{select,image,empty,custom,upload}] of Object.entries(controls)){
   const value=logos[side],id=type(value);
   if(id==='custom')recent[side]=value;
   if(!recent[side])custom.remove();
   else if(custom.parentNode!==select)select.add(custom);
   select.value=id;
   image.hidden=id==='none';empty.hidden=!image.hidden;
   if(image.hidden)image.removeAttribute('src');
   else image.src=id==='custom'?value.url:vectorData(id==='north'?'gold':'seal');
   image.alt=names[id];
   upload.disabled=uploading;
  }
 }
 function update(next,message=normal){
  revision++;uploading=false;logos=next;tip.textContent=message;
  sync();changedDoc('noticeLogos');
 }
 async function load(file){
  if(!(file.size>0&&file.size<=8*1024*1024))throw Error('请选择 8 MB 以内的 PNG 或 JPG。');
  const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71;
  if(!png&&!(bytes[0]===255&&bytes[1]===216&&bytes[2]===255))throw Error('图片格式不符，请使用 PNG 或 JPG。');
  const url=URL.createObjectURL(file.slice(0,file.size,png?'image/png':'image/jpeg')),img=new Image();
  try{
   img.src=url;await img.decode();
   const a=img.naturalWidth,b=img.naturalHeight;
   if(!a||!b||a*b>24000000||a>12000||b>12000)throw Error('请先缩小图片，建议使用透明背景的标识原图。');
   const canvas=document.createElement('canvas');
   try{
    for(let scale=Math.min(1,1600/a,1600/b);scale>0;scale*=.74){
     const w=canvas.width=Math.max(1,Math.round(a*scale)),h=canvas.height=Math.max(1,Math.round(b*scale));
     const ctx=canvas.getContext('2d');
     ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,w,h);
     const data=canvas.toDataURL('image/png');
     if(data.startsWith('data:image/png;base64,')&&data.length<=245782)return {url:data,w,h};
     if(Math.max(w,h)<160)break;
    }
   }finally{canvas.width=canvas.height=0}
   throw Error('请改用背景更简洁的图片。');
  }finally{URL.revokeObjectURL(url)}
 }
 for(const side of ['left','right']){
  const label=side==='left'?'左侧':'右侧',box=document.createElement('div');
  box.className='logoSlot';
  box.innerHTML='<div class="logoImage"><img hidden><span>不显示</span></div><label class="field"><span>'+label+'标识</span><select id="logo-'+side+'"></select></label>'+
   '<input type="file" hidden accept="image/png,image/jpeg,.png,.jpg,.jpeg"><button class="link" type="button" id="upload-'+side+'">上传'+label+'图片</button>';
  slots.appendChild(box);
  const select=box.querySelector('select'),picker=box.querySelector('input'),upload=box.querySelector('button');
  for(const [id,name] of Object.entries(names))select.add(new Option(name,id));
  controls[side]={select,image:box.querySelector('img'),empty:box.querySelector('.logoImage span'),custom:select.lastChild,upload};
  select.onchange=()=>{
   if(!Object.prototype.hasOwnProperty.call(names,select.value)){sync();return}
   const custom=select.value==='custom';
   if(custom&&(!recent[side]||guard())){sync();return}
   update({...logos,[side]:custom?recent[side]:select.value});
  };
  let pickedAt;
  upload.onclick=()=>{if(guard())return;pickedAt=revision;picker.value='';picker.click()};
  picker.onchange=async()=>{
   const file=picker.files[0];picker.value='';
   if(!file||pickedAt!==revision||guard())return;
   const ticket=++revision,original=kind();
   uploading=true;sync();tip.textContent='正在处理图片…';
   try{
    const logo=await load(file);
    if(ticket!==revision||kind()!==original)return;
    if(guard()){tip.textContent=normal;return}
    const next={...logos,[side]:logo};
    projectDocs.validateLogos(next);
    update(next,label+'图片已替换。会随本稿保存，原文件不受影响。');
   }catch(e){
    if(ticket===revision)tip.textContent=e.name==='Error'?e.message:'图片无法读取，原标识已保留。';
   }finally{if(ticket===revision){uploading=false;sync()}}
  };
 }
 enable.onchange=()=>{base.checked=enable.checked;update(logos)};
 $('logoReset').onclick=()=>{recent={};base.checked=true;update(projectDocs.logoDefaults())};
 return {
  write(d){revision++;uploading=false;recent={};logos=d.noticeLogos||projectDocs.logoDefaults();tip.textContent=normal;sync()},
  get(d){if(projectDocs.noticeBrand(d.kind))d.noticeLogos=logos||projectDocs.logoDefaults()},
  sync,get busy(){return uploading}
 };
}
