// Allocate on demand and keep at most one export in flight. A warm worker
// can reuse the already-obfuscated, compressed base faces for a short batch.
const exportThread=(()=>{
 let thread=null,job=null,counter=0,idle=0,watchdog=0,priorSong=null;
 const sentArt=new Set();
 const direct=m=>writeLetter(m,nativeSong);
 function stop(){
  clearTimeout(idle);clearTimeout(watchdog);
  if(thread){
   thread.onmessage=null;
   thread.removeEventListener('messageerror',onFailure);
   thread.removeEventListener('error',onFailure);
   thread.terminate();thread=null;
  }
  priorSong=null;sentArt.clear();
 }
 function failed(error){
  // A failed parallel font read can leave its sibling pending in the
  // worker's cache. Never reuse that worker or rerun its work on the UI.
  const active=job;job=null;stop();
  active?.reject(error);
 }
 function interrupted(message='Word 后台生成已中断，当前编辑内容保留，请重新导出。'){
  failed(new DOMException(message,'WordExportError'));
 }
 function onFailure(event){
  if(event.currentTarget!==thread)return;
  event.preventDefault();
  interrupted();
 }
 function cancel(){
  if(job)failed(new DOMException('已取消导出，当前编辑内容保留。','AbortError'));
 }
 function watch(id){
  clearTimeout(watchdog);
  watchdog=setTimeout(()=>{
   if(job?.id===id)interrupted('Word 后台生成超时，当前编辑内容保留，请重新导出。');
  },120000);
 }
 async function receive({target,data}){
  if(!job||target!==thread||data?.job!==job.id)return;
  if(data.token){
   watch(data.job);
   let bytes,error=false;
   try{
    bytes=data.type==='subset'?$('wordSubsetProgram').textContent:
     data.type==='bundled'?await fontResource(data.key,data.unpacked):await personalFonts.forWord(officeFaces.get(data.key),data.unpacked);
   }catch(_){error=true}
   if(target!==thread||job?.id!==data.job)return;
   // Native bundled resources are fresh response buffers. Other faces
   // may refer to the current preview and must not be detached.
   try{
    target.postMessage({token:data.token,bytes,error},
     data.type==='bundled'&&bytes instanceof Uint8Array?[bytes.buffer]:[]);
    watch(data.job);
   }catch(_){interrupted()}
   return;
  }
  if(data.error)return interrupted(data.error);
  if(!(data.file instanceof Blob)||!data.file.size)return interrupted();
  const current=job;job=null;clearTimeout(watchdog);
  idle=setTimeout(stop,90000);
  current.resolve(data.file);
 }
 // Replace just the photo leaves for structured clone. Do not walk or copy
 // the body, marks or other immutable model data on the editor thread.
 function binaryPhotos(m){
  if(!photoSources.size||typeof Blob.prototype.arrayBuffer!=='function')return m;
  const asBinary=pic=>{
   const blob=photoSources.get(pic.url)?.source;
   return blob?{...pic,url:blob}:pic;
  };
  if(!m.project)return m.blocks?.length?{...m,blocks:m.blocks.map(b=>({...b,pics:b.pics.map(asBinary)}))}:m;
  const line=b=>b.pics?{...b,pics:b.pics.map(p=>({...p,photo:asBinary(p.photo)}))}:b;
  const page=b=>b.type==='sheetPage'?{...b,rows:b.rows.map(r=>({...r,cells:r.cells.map(c=>({...c,paras:c.paras.map(line)}))}))}:line(b);
  return {...m,items:m.items.map(page)};
 }
 function send(model){
  if(job)return Promise.reject(Error('另一份文稿正在生成，请稍候。'));
  if(typeof Worker==='undefined')return direct(model);
  clearTimeout(idle);
  if(!thread){
   // A browser without Blob workers can still use the local writer.
   try{
    const code=$('exportWorkerSource').textContent;
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    try{thread=new Worker(url,{name:'Office DOCX'})}finally{URL.revokeObjectURL(url)}
   }catch(_){stop();return direct(model)}
   thread.onmessage=receive;
   // Some hosts allow an onmessageerror property without dispatching to it.
   thread.addEventListener('messageerror',onFailure);
   thread.addEventListener('error',onFailure);
  }
  const id=++counter;
  return new Promise((resolve,reject)=>{
   job={id,resolve,reject};
   try{
    const task={job:id,model:binaryPhotos(model),originalFang:personalFonts.hasOriginalFang()};
    task.art=documentArtwork(model,k=>editorArt[k],sentArt);
    if(model.embed&&priorSong!==nativeSong){task.song=nativeSong;priorSong=nativeSong}
    thread.postMessage(task);
    watch(id);
   }catch(_){interrupted()}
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
const docx=async m=>{
 const selected=wordOutput.model(m);
 try{
  const file=await exportThread.write(selected);
  wordOutput.record(selected,file);
  return file;
 }catch(e){
  if(selected.subsetFonts&&e.name!=='AbortError'&&e.name!=='WordExportError')throw Error('精简嵌字未完成，请在“Word 大小”中选择完整嵌字后重试。');
  throw e;
 }
};
