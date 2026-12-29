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
  const log=globalThis.letterLog?.operation?.(edit?'LIBRARY_WRITE':'LIBRARY_READ','web','host');
  try{
   const result=await transaction(edit,work,log);
   log?.ok();return result;
  }catch(e){
   log?.fail(e?.name==='ConstraintError'?'conflict':e?.name==='QuotaExceededError'?'quota':'error');
   throw e;
  }
 }
 async function transaction(edit,work,log){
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
    log?.at(edit?'write':'read');
    const tx=db.transaction(['index','files'],edit?'readwrite':'readonly');
    tx.onabort=()=>fail(tx.error);
    let result;
    try{result=work(tx.objectStore('index'),tx.objectStore('files'))}
    catch(e){tx.abort();fail(e);return}
    tx.oncomplete=()=>ok(result?.result);
   });
  }finally{db.close()}
 }
 // Each record is stored in the directory and the content store in the
 // same transaction. A quota error or a concurrent insert rolls both back.
 async function storeAll(items){
  const time=Date.now();
  try{
   await transact(true,(index,files)=>{
    for(const {name,keys,mode,data} of items){
     index.add({name,keys,mode,time});
     files.add(data,name);
    }
   });
   return time;
  }catch(e){
   throw Error(e?.name==='ConstraintError'?'已有同名模板，请换一个名字，旧模板没有改动。':'本机模板库暂不可写，请先用导出按钮保存模板文件。');
  }
 }
 async function store(name,blob,keys,mode='word'){
  await storeAll([{name,keys,mode,data:blob instanceof ArrayBuffer?blob:await blob.arrayBuffer()}]);
 }
 const preset=makePersonalPresets({store,guard});
 const add=$('libraryImport'),picker=$('libraryFiles'),status=$('libraryStatus');
 let generation=0,busy=false;
 const show=(text='',error=false)=>{
  status.hidden=!text;status.textContent=text;status.classList.toggle('error',error);
 };
 const toggle=working=>{
  busy=working;
  for(const control of [add,find,$('libraryOpen'),$('presetStart'),$('loadPreset'),$('startIssue'),$('fileAudit')])control.disabled=working;
  for(const b of list.querySelectorAll('button'))b.disabled=working;
  list.setAttribute('aria-busy',String(working));
 };
 async function prepare(file,name){
  if(/\.dotx$/i.test(file.name)){
   const m=await wordSource.open(file,{snapshot:true});
   const {names}=wordTemplate.inspect(m);
   if(!names.size)throw Error('没有填写项，请先用“导入 Word → 制作模板”标记。');
   return {name,keys:[...names.keys()],mode:'word',data:m.pkg.original};
  }
  const raw=await preset.readFile(file);
  // A file can contain a populated draft. Keep only the documented
  // template fields, exactly as when opening a new draft from this file.
  const draft=templatePreset.start(raw);
  const clean={format:templatePreset.format,name,draft,options:raw.options};
  const data=new TextEncoder().encode(JSON.stringify(clean,null,2)).buffer;
  if(data.byteLength>2*1024*1024)throw Error('模板文件过大，请精简固定文字。');
  return {name,keys:[templatePreset.kind(draft)],mode:'preset',data};
 }
 const byTime=rows=>rows.sort((a,b)=>b.time-a.time);
 add.onclick=()=>{if(!busy&&guard())picker.click()};
 picker.onchange=async()=>{
  const files=Array.from(picker.files);picker.value='';
  if(!files.length||busy||!dialog.open||!guard())return;
  const run=generation,active=()=>run===generation&&dialog.open;
  toggle(true);
  try{
   if(files.length>100||files.reduce((s,f)=>s+f.size,0)>120*1024*1024)throw Error('请分批选择，每批最多 100 份，合计不超过 120 MB。');
   const rows=await transact(false,index=>index.getAll());
   if(!active())return;
   const existing=new Set(rows.map(r=>r.name.normalize('NFC'))),seen=new Set(),items=[],skip=[];
   for(const file of files){
    if(!active())return;
    if(!/(\.dotx|\.模板\.json)$/i.test(file.name))throw Error('“'+file.name+'”不是 DOTX 或 .模板.json 模板。');
    const name=file.name.replace(/(\.dotx|\.模板\.json)$/i,'').normalize('NFC');
    try{templatePreset.validateName(name)}
    catch(e){throw Error('“'+file.name+'”　'+e.message)}
    if(seen.has(name))throw Error('本次选择有两份“'+name+'”，请先改名区分。');
    seen.add(name);
    if(existing.has(name)){skip.push(name);continue}
    show('正在核对 '+seen.size+' / '+files.length+'　'+name);
    try{items.push(await prepare(file,name))}
    catch(e){throw Error('“'+name+'”　'+e.message)}
   }
   if(!active())return;
   const skipped=skip.length?' 跳过已有的 '+skip.length+' 份同名模板。':'';
   if(!items.length){show('本机已有这些模板，未覆盖。要并存请先改文件名。');return}
   const names=items.slice(0,5).map(r=>'“'+r.name+'”').join('、')+(items.length>5?'等':'');
   const word=items.filter(t=>t.mode==='word').length;
   if(!confirm('将 '+names+' 存入本机？\nWord 原稿 '+word+' 份，内置文种模板 '+(items.length-word)+' 份。'+skipped+'\n以文件名作为模板名，原稿未标记内容及模板保留的单位、文字将一起存入。请先核对个人信息和签名。')){
    show('已取消，模板库未改动。');return;
   }
   if(!active())return;
   const time=await storeAll(items);
   if(!active())return;
   entries=[...items.map(({name,keys,mode})=>({name,keys,mode,time})),...byTime(rows)];
   find.value='';draw();list.scrollTop=0;
   show('已存入 '+items.length+' 份模板。'+skipped+' 当前文稿未改动。');
  }catch(e){if(active())show('本批未存入。'+e.message,true)}
  finally{if(active())toggle(false)}
 };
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
       const saved=new File([bytes],name+'.模板.json',{type:'application/json'});
       if(text==='填写'){dialog.close();await preset.load(saved);return}
       // A record stored by an older build can still contain a confirmation
       // or hidden text. Rebuild it before sharing. DOTX bytes stay untouched.
       const clean=await prepare(saved,name);
       if(!dialog.open||!btn.isConnected||!guard())return;
       dialog.close();
       download(new Blob([clean.data],{type:saved.type}),saved.name);
       return;
      }
      const file=new File([bytes],name+'.dotx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.template'});
      dialog.close();
      if(text==='填写')await open([file]);else download(file,file.name);
     }catch(_){note.textContent='未完成操作。请重新打开模板库核对，或导入另存的模板文件。'}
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
  const run=++generation;
  $('presetCommands').hidden=document.body.classList.contains('reading');
  find.value='';show();note.textContent='正在读取本机模板…';dialog.showModal();toggle(true);
  try{
   const rows=await transact(false,index=>index.getAll());
   if(dialog.open&&run===generation){entries=byTime(rows);draw()}
  }catch(_){if(dialog.open&&run===generation)note.textContent='此窗口无法使用本机模板库。可直接打开另存的 DOTX 或模板文件。'}
  finally{if(run===generation)toggle(false)}
 };
 find.oninput=()=>{if(!busy)draw()};
 dialog.onclose=()=>{generation++;toggle(false);list.replaceChildren();entries=[];find.value='';show()};
 $('libraryClose').onclick=()=>dialog.close();
 $('libraryOpen').onclick=()=>{dialog.close();$('importWord').click()};
 return {store,preset};
}
