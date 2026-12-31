// Allocate on demand and keep at most one export in flight. A warm worker
// can reuse the already-obfuscated, compressed base faces for a short batch.
const exportThread=(()=>{
 let thread=null,job=null,counter=0,idle=0,priorSong=null,useBlobs=true;
 const sentArt=new Set();
 // A fallback writer may keep computing after Cancel. Only its own live
 // job may publish a result or release the slot for the next export.
 let writing=false;
 async function direct(active){
  // A cancelled writer cannot be interrupted. Keep only the current job
  // waiting for it. A healthy worker can still start immediately.
  active.fallback=true;
  if(writing)return;
  writing=true;
  try{
   const file=await writeLetter(active.model,nativeSong);
   if(job===active){job=null;active.resolve(file)}
  }catch(error){
   if(job===active){job=null;active.reject(error)}
  }finally{
   writing=false;
   if(job?.fallback&&job!==active)direct(job);
  }
 }
 function stop(){
  clearTimeout(idle);thread?.terminate();thread=null;priorSong=null;useBlobs=true;sentArt.clear();
 }
 function cancel(){
  // The operation also owns the time spent checking fonts and reopening
  // the package. A cancellation there must invalidate the pending result.
  if(!job){
   if(fontProof.cancel())stop();
   return;
  }
  const active=job;stop();job=null;
  active.reject(new DOMException('已取消导出，当前编辑内容保留。','AbortError'));
 }
 function failed(){
  globalThis.letterLog?.add("WORKER");
  stop();
  if(job)direct(job);
 }
 async function receive({target,data}){
  if(!job||target!==thread||data.job!==job.id)return;
  if(data.token){
   try{
    const bytes=data.type==='subset'?$('wordSubsetProgram').textContent:
     data.type==='bundled'?await fontResource(data.key,data.unpacked):await personalFonts.forWord(officeFaces.get(data.key),data.unpacked);
    // Native bundled resources are fresh response buffers. Other faces
    // may refer to the current preview and must not be detached.
    if(target===thread&&job?.id===data.job)target.postMessage({token:data.token,bytes},
     data.type==='bundled'&&bytes instanceof Uint8Array?[bytes.buffer]:[]);
   }catch(e){if(target===thread&&job?.id===data.job)target.postMessage({token:data.token,error:true})}
   return;
  }
  if(data.error&&data.retryPhotos===true&&job.usedBlobs){
   // Keep the immutable editor model and loaded worker resources. No save
   // has begun yet. Retire the failed id before accepting a single replay.
   useBlobs=false;job.usedBlobs=false;job.id=++counter;
   try{target.postMessage({job:job.id,model:job.model,originalFang:job.originalFang})}
   catch(_){failed()}
   return;
  }
  const current=job;job=null;clearTimeout(idle);
  idle=setTimeout(stop,90000);
  if(data.error)current.reject(Error(data.error));
  else current.resolve(data.file);
 }
 // Replace just the photo leaves for structured clone. Do not walk or copy
 // the body, marks or other immutable model data on the editor thread.
 function binaryPhotos(m,active){
  if(!useBlobs||!photoSources.size||typeof Blob.prototype.arrayBuffer!=='function')return m;
  const asBinary=pic=>{
   const blob=photoSources.get(pic.url)?.source;
   if(!blob)return pic;
   active.usedBlobs=true;return {...pic,url:blob};
  };
  // A workbook can contain thousands of cells and only one photo. Walk
  // the existing shape but path-copy only the ancestors of a changed leaf.
  // postMessage takes the snapshot. The retry keeps the untouched original.
  function mapChanged(parent,key,visit){
   const items=parent[key];
   let changed;
   for(let i=0;i<items.length;i++){
    const item=items[i],next=visit(item);
    if(next!==item)(changed??=items.slice())[i]=next;
   }
   return changed?{...parent,[key]:changed}:parent;
  }
  if(!m.project)return m.blocks?.length?mapChanged(m,'blocks',b=>mapChanged(b,'pics',asBinary)):m;
  const picture=p=>{
   const photo=asBinary(p.photo);
   return photo===p.photo?p:{...p,photo};
  };
  const line=b=>b.pics?.length?mapChanged(b,'pics',picture):b;
  const cell=c=>mapChanged(c,'paras',line),row=r=>mapChanged(r,'cells',cell);
  return mapChanged(m,'items',b=>b.type==='sheetPage'?mapChanged(b,'rows',row):line(b));
 }
 function send(model){
  if(job)return Promise.reject(Error('另一份文稿正在生成，请稍候。'));
  const id=++counter;
  return new Promise((resolve,reject)=>{
   job={id,model,resolve,reject};clearTimeout(idle);
   if(typeof Worker==='undefined'){direct(job);return}
   try{
    job.originalFang=personalFonts.hasOriginalFang();
    const task={job:id,model:binaryPhotos(model,job),originalFang:job.originalFang};
    if(!thread){
     const code=$('exportWorkerSource').textContent;
     const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
     try{thread=new Worker(url,{name:'Office DOCX'})}finally{URL.revokeObjectURL(url)}
     thread.onmessage=receive;
     thread.onmessageerror=thread.onerror=e=>{if(thread===e.target){e.preventDefault();failed()}};
    }
    task.art=documentArtwork(model,k=>editorArt[k],sentArt);
    if(model.embed&&priorSong!==nativeSong){task.song=nativeSong;priorSong=nativeSong}
    thread.postMessage(task);
   }catch(_){failed()}
  });
 }
 async function write(model){
  const status=$('wordBuilding');
  const id=setTimeout(()=>{if(job)status.hidden=false},260);
  try{return await send(model)}
  finally{clearTimeout(id);if(!job)status.hidden=true}
 }
 $('cancelWordBuild').onclick=cancel;
 window.addEventListener('pagehide',()=>{cancel();stop()});
 return {write,cancel,stop:()=>{if(!job)stop()},get running(){return !!thread}};
})();
// The toolbar, native menu, project forms and layout-check copies all pass
// through the same guard. Original Word revision only preserves existing parts.
const docx=async (m,method=fontProof.mode(),empty=false)=>{
 const log=globalThis.letterLog?.measure?.('WORD','prepare');
 try{
  const file=await fontProof.write(m,method,empty,log);
  log?.('WORD',{bytes:file.size});
  return file;
 }catch(e){
  log?.(e.name==='AbortError'?'WORD_CANCEL':'WORD_FAIL');
  throw e;
 }
};
