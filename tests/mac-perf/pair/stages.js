// Optional, isolated diagnosis only. One outstanding AppKit input, original
// textarea, unchanged preview, autosave and teardown checks. Never bundled.
async function inputStages({input,now,tick,fixture,setup,edit,verify,check,verifyInput,
 samples,warmup,setStage}){
 const out=[],request=previewSync.request;
 const channel=new MessageChannel();
 let pending=null,serial=0;
 function early(id){
  const item=pending;
  if(!item||item.id!==id||item.calls!==1||item.paints||!item.prompt)return;
  item.forced=true;
  previewSync.flush();
 }
 channel.port1.onmessage=e=>early(e.data);
 function capture(e){
  if(!pending||e.target!==input||!e.isTrusted||e.isComposing)return;
  pending.inputs++;
  pending.start=now();
 }
 function bubble(e){
  const item=pending;
  if(!item||e.target!==input||!e.isTrusted||e.isComposing)return;
  item.bubbles++;
  item.handled=now();
  const id=item.id;
  if(item.policy==='microtask')queueMicrotask(()=>early(id));
  if(item.policy==='message')channel.port2.postMessage(id);
 }
 async function measure(ctx,policy){
  const item=pending={id:++serial,policy,inputs:0,bubbles:0,calls:0,paints:0,forced:false};
  try{
   const observed=await edit(ctx,'plain');
   const first=now();
   await tick();
   const second=now();
   check(item.calls===1&&item.paints===1&&item.inputs===1&&item.bubbles===1,'stage counts');
   const {start,handled,painted,finished}=item;
   check(start<=handled&&handled<=painted&&painted<=finished&&finished<=first&&first<=second,'stage order');
   verifyInput(ctx);
   return {event:handled-start,queue:painted-handled,paint:finished-painted,
    throughPaint:finished-start,frame:first-start,next:second-start,
    inputToDOM:observed.inputToDOM,inputToFrame:observed.inputToFrame,
    prompt:item.prompt,forced:item.forced};
  }finally{pending=null}
 }
 try{
  input.addEventListener('input',capture,true);
  window.addEventListener('input',bubble);
  previewSync.request=function(paint,target,prompt,...extra){
   const item=pending;
   if(!item||target!=='body')return request.call(this,paint,target,prompt,...extra);
   item.calls++;
   item.prompt=Boolean(prompt);
   // Only the product path forwards the exact trusted event. The three
   // controls keep the pre-change timer/RAF schedule; two also race it.
   if(item.policy!=='product')extra=[];
   return request.call(this,function(...args){
    item.paints++;item.painted=now();
    try{return paint.apply(this,args)}
    finally{item.finished=now()}
   },target,prompt,...extra);
  };
  const policies=['product','timer','message','microtask'];
  // Rotate the first policy. The 2+20 edits are applied to the very same
  // two-character anchor after each completely independent restore.
  for(const [pages,position] of [[50,'end'],[100,'end'],[100,'middle']]){
   setStage(pages+'p fixture');
   input.blur();
   const f=fixture(pages);
   for(let round=0;round<policies.length;round++){
    for(let j=0;j<policies.length;j++){
     const policy=policies[(round+j)%policies.length];
     setStage(pages+'p '+position+' '+policy);
     input.blur();
     const ctx=await setup(f,pages,position),values=[];
     for(let i=0;i<warmup+samples;i++){
      const v=await measure(ctx,policy);
      if(i>=warmup)values.push(v);
     }
     const proof=await verify(ctx);
     check(proof.pagesAfter===pages,'physical page count changed');
     out.push({pages,position,round:round+1,policy,values,...proof});
    }
   }
  }
 }finally{
  previewSync.request=request;
  input.removeEventListener('input',capture,true);
  window.removeEventListener('input',bubble);
  channel.port1.close();channel.port2.close();
 }
 return out;
}
