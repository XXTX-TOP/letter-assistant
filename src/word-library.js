// Older system web views lack HTMLDialogElement.showModal. Limit this
// compatibility path to these dialogs and keep the close handlers working.
function prepareTemplateDialog(box){
 document.body.append(box);
 if(typeof box.showModal==='function')return;
 if(!('open' in box))Object.defineProperty(box,'open',{get:()=>box.hasAttribute('open')});
 const cover=document.createElement('div');
 cover.className='tplShade';
 let previous;
 box.showModal=()=>{
  if(box.open)return;
  previous=document.activeElement;box.before(cover);
  box.setAttribute('open','');box.querySelector('input,button')?.focus();
 };
 box.close=()=>{
  if(!box.open)return;
  box.removeAttribute('open');cover.remove();previous?.focus();
  box.onclose?.();
 };
 box.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();box.close()}
  if(e.key!=='Tab')return;
  const items=[...box.querySelectorAll('input,button,textarea')].filter(x=>!x.disabled&&x.getClientRects().length);
  const first=items[0],last=items[items.length-1];
  if(e.target===(e.shiftKey?first:last)){e.preventDefault();(e.shiftKey?last:first)?.focus()}
 });
}
// The local library is opt in. Keep the small directory separate from the DOTX
// bytes so looking up a document does not load all the user's pictures.
function makeWordLibrary({open,guard}){
 const {make}=wordView;
 const dialog=$('templateLibrary'),list=$('libraryRows'),note=$('libraryNote'),find=$('libraryFind');
 prepareTemplateDialog(dialog);
 let entries=[];
 async function transact(edit,work){
  const db=await new Promise((ok,fail)=>{
   const req=indexedDB.open('bfwy.wordTemplates',1);
   req.onupgradeneeded=()=>{
    req.result.createObjectStore('index',{keyPath:'name'});
    req.result.createObjectStore('files');
   };
   req.onsuccess=()=>ok(req.result);
   req.onerror=()=>fail(req.error);
  });
  try{
   return await new Promise((ok,fail)=>{
    const tx=db.transaction(['index','files'],edit?'readwrite':'readonly');
    tx.onabort=()=>fail(tx.error);
    let result;
    try{result=work(tx.objectStore('index'),tx.objectStore('files'))}
    catch(e){tx.abort();fail(e);return}
    tx.oncomplete=()=>ok(result?.result);
   });
  }finally{db.close()}
 }
 async function store(name,blob,keys,mode='word'){
  const data=await blob.arrayBuffer();
  try{
   await transact(true,(index,files)=>{
    index.add({name,keys,mode,time:Date.now()});
    files.add(data,name);
   });
  }catch(e){
   throw Error(e?.name==='ConstraintError'?'已有同名模板，请换一个名字，旧模板没有改动。':'本机模板库暂不可写，请先用导出按钮保存模板文件。');
  }
 }
 const preset=makePersonalPresets({store,guard});
 function draw(){
  const q=find.value.trim().toLowerCase();
  list.replaceChildren();
  for(const {name,keys,time,mode} of entries){
   const regular=mode==='preset';
   if(q&&![name,...keys].some(s=>s.toLowerCase().includes(q)))continue;
   const row=make('div','libraryRow'),info=make('div'),actions=make('div','tplButtons');
   info.append(make('strong','',name),make('p','hint',(regular?keys[0]+' · 内置文种':keys.length+' 项 · '+keys.slice(0,5).join('、')+(keys.length>5?'…':''))+' · '+new Date(time).toLocaleDateString()));
   for(const text of ['填写','导出','移除']){
    if(regular&&text==='填写'&&document.body.classList.contains('reading'))continue;
    const btn=make('button',text==='填写'?'primary':'link',text);btn.type='button';
    btn.setAttribute('aria-label',text+' '+name);
    btn.onclick=async()=>{
     if(!guard())return;
     btn.disabled=true;
     try{
      if(text==='移除'){
       if(!confirm('从本机模板库移除“'+name+'”？已另存的文档和模板文件不受影响。'))return;
       await transact(true,(index,files)=>{
        const req=index.get(name);
        req.onsuccess=()=>{
         if(req.result?.time!==time){index.transaction.abort();return}
         index.delete(name);files.delete(name);
        };
       });
       entries=entries.filter(x=>x.name!==name);draw();return;
      }
      const bytes=await transact(false,(_,files)=>files.get(name));
      if(!dialog.open||!btn.isConnected)return;
      if(!(bytes instanceof ArrayBuffer))throw Error();
      if(regular){
       dialog.close();
       const saved=new File([bytes],name+'.模板.json',{type:'application/json'});
       if(text==='填写')await preset.load(saved);else download(saved,saved.name);
       return;
      }
      const file=new File([bytes],name+'.dotx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.template'});
      dialog.close();
      if(text==='填写')await open([file]);else download(file,file.name);
     }catch(_){note.textContent='模板可能已变化，请关闭再打开模板库，或导入另存的 DOTX。'}
     finally{btn.disabled=false}
    };
    actions.append(btn);
   }
   row.append(info,actions);list.append(row);
  }
  const reading=document.body.classList.contains('reading');
  note.textContent=reading?'编辑原稿时可使用 Word 模板。要新建内置文书，请先返回草稿。':entries.length?(list.childElementCount?'本机共 '+entries.length+' 份。换电脑前请先导出模板文件。':'没有匹配的模板。'):
   '还没有模板。导入一份 Word，点“制作模板”，选择要填写的位置。';
 }
 $('wordLibrary').onclick=async()=>{
  if(!guard()||dialog.open)return;
  $('presetCommands').hidden=document.body.classList.contains('reading');
  find.value='';note.textContent='正在读取本机模板…';dialog.showModal();
  try{
   const rows=await transact(false,index=>index.getAll());
   if(dialog.open){entries=rows.sort((a,b)=>b.time-a.time);draw()}
  }catch(_){note.textContent='此窗口无法使用本机模板库。可直接打开另存的 DOTX 或模板文件。'}
 };
 find.oninput=draw;
 dialog.onclose=()=>{list.replaceChildren();entries=[];find.value=''};
 $('libraryClose').onclick=()=>dialog.close();
 $('libraryOpen').onclick=()=>{dialog.close();$('importWord').click()};
 return {store,preset};
}
