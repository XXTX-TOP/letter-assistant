// Loaded before appkit.js only in the isolated queue experiment. Use its
// fixture responder and exact preview check. No polling, trusted events only.
const compareQueues=async()=>{
 const channel=new MessageChannel(),original=previewSync.request;
 const out={queues:{},systemIME:null,physicalDisplay:null};
 const order=['actual','message','microtask','frame'];
 const routes=[...order,...order.slice().reverse()];
 for(const n of [6,2770]){
  const base=Array.from({length:n},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
  const rows=Object.fromEntries(order.map(k=>[k,[]]));
  for(const policy of routes){
   input.blur();
   restore({subject:'队列测试',to:'合成单位',body:base});
   clearTimeout(storeTimer);
   input.focus({preventScroll:true});input.setSelectionRange(base.length,base.length);
   await tick();await tick();
   let prompts=0,paints=0;
   channel.port1.onmessage=()=>previewSync.flush();
   previewSync.request=(paint,target,prompt)=>{
    original(id=>{paints++;paint(id)},target,policy==='actual'&&prompt);
    if(!prompt)return;
    prompts++;
    if(policy==='microtask')queueMicrotask(()=>previewSync.flush());
    if(policy==='message')channel.port2.postMessage(1);
   };
   try{
    for(let i=0;i<22;i++){
     const begin=now(),sample=await observe(input,'plain','甲',n);
     await tick();sample.secondFrame=now()-begin;
     clearTimeout(storeTimer);
     ensure(input.value===base+'甲'.repeat(i+1)&&input.selectionEnd===input.value.length,'wrong input or caret');
     ensure(paints===i+1,'missing or duplicate paint');
     if(i>=2)rows[policy].push(sample);
    }
    ensure(prompts===22,'missed fast input '+policy+' '+prompts);
    const before=paper.innerHTML;
    resetMetrics();render();
    ensure(before===paper.innerHTML,'fresh pagination mismatch '+policy);
   }finally{
    previewSync.request=original;
    input.blur();previewSync.cancel();
   }
  }
  out.queues[n]=Object.fromEntries(Object.entries(rows).map(([key,samples])=>[key,summarize(samples)]));
 }
 channel.port1.close();channel.port2.close();
 return JSON.stringify(out);
};
