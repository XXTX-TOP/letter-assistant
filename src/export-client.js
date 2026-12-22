// Allocate on demand and keep at most one export in flight. A warm worker
// can reuse the already-obfuscated, compressed base faces for a short batch.
const exportThread=(()=>{
 let thread=null,job=null,counter=0,idle=0,priorSong=null;
 const sentArt=new Set();
 const direct=m=>writeLetter(m,nativeSong);
 function stop(){
  clearTimeout(idle);thread?.terminate();thread=null;priorSong=null;sentArt.clear();
 }
 function cancel(){
  if(!job)return;
  const active=job;stop();job=null;
  active.reject(new DOMException('已取消导出，当前编辑内容保留。','AbortError'));
 }
 function failed(){
  globalThis.letterLog?.add("WORKER");
  const active=job;job=null;stop();
  if(active)direct(active.model).then(active.resolve,active.reject);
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
   }catch(e){if(target===thread)target.postMessage({token:data.token,error:true})}
   return;
  }
  // The in-memory draft contains the unchanged original data URLs. Recover
  // only a failed worker Blob read, once, without re-reading the editor,
  // requesting permissions or switching to a lower-resolution thumbnail.
  if(data.error&&data.photoRead===true&&job.retryOriginals){
   job.retryOriginals=false;
   job.id=++counter;
   try{
    target.postMessage({job:job.id,model:job.model,originalFang:job.originalFang,art:{}});
    return;
   }catch(_){/* report the original failure; never publish a partial file */}
  }
  const current=job;job=null;clearTimeout(idle);
  idle=setTimeout(stop,90000);
  if(data.error)current.reject(Error(data.error));
  else current.resolve(data.file);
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
  const id=++counter,task={job:id,model:binaryPhotos(model),originalFang:personalFonts.hasOriginalFang()};
  return new Promise((resolve,reject)=>{
   job={id,model,resolve,reject,originalFang:task.originalFang,retryOriginals:task.model!==model};clearTimeout(idle);
   try{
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
const docx=async m=>{
 const selected=wordOutput.model(m),start=globalThis.letterLog&&performance.now();
 try{
  const file=await exportThread.write(selected);
  wordOutput.record(selected,file);
  globalThis.letterLog?.add('WORD',{bytes:file.size},performance.now()-start);
  return file;
 }catch(e){
  if(e.name!=='AbortError')globalThis.letterLog?.add('WORD_FAIL');
  if(selected.subsetFonts&&e.name!=='AbortError')throw Error('精简嵌字未完成，请在“Word 大小”中选择完整嵌字后重试。');
  throw e;
 }
};
