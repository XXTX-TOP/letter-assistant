// Reduce a large save to one small unacknowledged chunk. The native side
// owns the destination URL, temporary file, readback and atomic replacement.
async function streamNative(bridge,blob,details,timing){
 let id='';
 try{
  const copy=details.copyOnly===true;
  const reply=await bridge.postMessage({...details,op:copy?'beginCopy':'begin',size:blob.size});
  if(copy&&reply?.existing===true)return reply;
  if(reply.cancelled)return reply;
  timing?.at('write',true);
  id=reply.id;
  const chunk=reply.chunk;
  if(!id||!Number.isInteger(chunk)||chunk<1024||chunk>1024*1024)throw Error();
  let index=0,binary=reply.binary===true&&blob.size>=65536&&typeof blob.arrayBuffer==='function'&&
   typeof fetch==='function'&&/^[0-9a-f-]{36}$/i.test(id);
  for(let at=0;at<blob.size;at+=chunk){
   const end=Math.min(blob.size,at+chunk),part=blob.slice(at,end);
   if(binary){
    try{
     const result=await fetch('letterfile://local/write/'+id+'/'+index,
      {method:'POST',body:await part.arrayBuffer(),credentials:'omit'});
     if(!result.ok||await result.text()!==String(end))throw Error();
     index++;continue;
    }catch(_){
     // Some older WebKit releases omit a custom-scheme POST body. Retire
     // the binary channel first. A write with a lost reply must not repeat.
     binary=false;
     const position=await bridge.postMessage({op:'resumeText',id});
     if(position.size===end&&position.index===index+1){index++;continue}
     if(position.size!==at||position.index!==index)throw Error();
    }
   }
   const raw=await new Promise((ok,fail)=>{
    const r=new FileReader();
    r.onload=()=>{const value=r.result;ok(value.slice(value.indexOf(',')+1))};
    r.onerror=()=>fail(r.error);
    r.readAsDataURL(part);
   });
   const wrote=await bridge.postMessage({op:'part',id,index:index++,data:raw});
   if(wrote!==end)throw Error();
  }
  timing?.at('commit');
  const final=await bridge.postMessage({op:'commit',id});
  id='';
  return final;
 }catch(error){
  if(id)try{await bridge.postMessage({op:'cancel',id})}catch(_){}
  throw error;
 }
}
// Distinguish actual native commit from an unconfirmed browser download.
// A copy cannot change a file at an existing path, including the import source.
async function saveWorkbenchCopy(blob,name){
 const handlers=window.webkit?.messageHandlers,wire=handlers?.fileStream;
 if(!wire){
  if(handlers?.letterDesktop||handlers?.saveFile)throw Error('当前应用无法确认副本保存，请保留原稿。');
  return download(blob,name);
 }
 if(!(blob instanceof Blob)||!blob.size||!/^([^.\\/:][^\\/:]*)\.(docx|xlsx|json|zip)$/iu.test(name))
  throw Error('请核对另存的文件名、格式和内容。');
 if(blob.size>300*1024*1024)throw Error('副本超过 300 MiB，请分批另存。');
 const log=globalThis.letterLog?.measure?.('FILE','chooseFile');
 activeSaves++;
 try{
  let final;
  try{final=await streamNative(wire,blob,{name,copyOnly:true},log)}
  catch{log?.('FILE_FAIL');throw Error('副本未保存，请核对文件名、可用空间与目标位置。')}
  if(final?.cancelled){log?.('FILE_CANCEL');throw new DOMException('已取消另存。','AbortError')}
  if(final?.existing){log?.('FILE_FAIL');throw Error('已保留现有文件。请使用新的副本名称。')}
  log?.at?.('verify');
  if(!/^[0-9a-f]{64}$/.test(final?.sha)||!final?.name){
   log?.('FILE_FAIL');throw Error('未收到完整保存回执，请核对目标位置。');
  }
  log?.('FILE',{bytes:blob.size});
  return true;
 }finally{activeSaves--}
}
async function saveInChunks(bridge,blob,name,request){
 const log=globalThis.letterLog?.measure?.('FILE','chooseFile');
 const done=(ok,out={})=>{if(request)wordSession.saved(request,ok,out)};
 try{
  const final=await streamNative(bridge,blob,{name},log);
  if(final?.cancelled){log?.('FILE_CANCEL');done(false);notify('已取消保存。');return false}
  log?.at('verify');
  if(!final?.sha||!final.name)throw Error();
  log?.('FILE',{bytes:blob.size});done(true,final);notify('已保存并校验 '+final.name);return true;
 }catch(_){
  log?.('FILE_FAIL');done(false);notify('未完成保存，请核对目标位置和可用空间。当前编辑内容仍保留。');return false;
 }
}
