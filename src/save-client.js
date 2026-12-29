// Reduce a large save to one small unacknowledged chunk. The native side
// owns the destination URL, temporary file, readback and atomic replacement.
async function streamNative(bridge,blob,details,timing){
 let id='';
 try{
  const reply=await bridge.postMessage({...details,op:'begin',size:blob.size});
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
