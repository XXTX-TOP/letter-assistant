// Reduce a large save to one small unacknowledged chunk. The native side
// owns the destination URL, temporary file, readback and atomic replacement.
async function saveInChunks(bridge,blob,name,request){
 let id='';
 const done=(ok,out={})=>{if(request)wordSession.saved(request,ok,out)};
 try{
  const reply=await bridge.postMessage({op:'begin',size:blob.size,name});
  if(reply.cancelled){done(false);notify('已取消保存。');return false}
  id=reply.id;
  const chunk=reply.chunk;
  if(!id||!Number.isInteger(chunk)||chunk<1024||chunk>1024*1024)throw Error();
  let index=0;
  for(let at=0;at<blob.size;at+=chunk){
   const end=Math.min(blob.size,at+chunk);
   const raw=await new Promise((ok,fail)=>{
    const r=new FileReader();
    r.onload=()=>ok(r.result.slice(r.result.indexOf(',')+1));r.onerror=()=>fail(r.error);
    r.readAsDataURL(blob.slice(at,end));
   });
   const wrote=await bridge.postMessage({op:'part',id,index:index++,data:raw});
   if(wrote!==end)throw Error();
  }
  const final=await bridge.postMessage({op:'commit',id});
  id='';
  if(!final?.sha||!final.name)throw Error();
  done(true,final);notify('已保存并校验 '+final.name);return true;
 }catch(error){
  if(id)try{await bridge.postMessage({op:'cancel',id})}catch(_){}
  done(false);notify('未完成保存，请核对目标位置和可用空间。当前编辑内容仍保留。');return false;
 }
}
