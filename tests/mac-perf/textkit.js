// GitHub-hosted AppKit sidecar experiment only. The two paths share the
// existing observe() timer, layout code, draft representation and test page.
// The text view never receives a document through the script bridge.
const compareTextKit=async()=>{
 let session=0,received=0,awaiting=null,response=null;
 const samples=[],parts=2857;
 const original=Array.from({length:parts},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
 const oldDisplay=input.style.display;
 function command(op,want){
  ensure(!awaiting,'duplicate control request');
  return new Promise((ok,fail)=>{
   const timeout=setTimeout(()=>fail(Error('failed TextKit command '+want)),3000);
   awaiting={want,done:()=>{clearTimeout(timeout);ok()}};
   send.postMessage(op);
  });
 }
 window.receiveFixture=delta=>{
  ensure(delta.id===session,'stale fixture session');
  if(awaiting){
   ensure(awaiting.want===delta.key&&delta.revision===received,'unexpected TextKit state');
   const item=awaiting;awaiting=null;item.done();
   return;
  }
  const ch=delta.key==='commit'?'家':delta.key==='plain'?'甲':'';
  const at=delta.offset-1;
  ensure(ch&&response===null&&delta.revision===received+1,'lost or duplicated delta');
  ensure(input.value.length+1===delta.length&&input.selectionStart===at&&input.selectionEnd===at,'delta base mismatch');
  received=delta.revision;
  const start=now();
  input.setRangeText(ch,at,at,'end');
  response={insert:delta.insert,layout:delta.layout,apply:now()-start};
  input.dispatchEvent(new Event('input',{bubbles:true}));
 };
 async function series(page,kit){
  input.blur();
  input.style.display=kit?'none':oldDisplay;
  restore({subject:'合成核对',to:'虚构单位',body:original,closing:'特此函告。'});
  clearTimeout(storeTimer);
  ensure(paper.childElementCount===100&&original.length===38890&&input.value===original,'fixture');
  const nodes=paper.children[page].querySelectorAll('[data-offset]');
  const p=nodes[Math.floor(nodes.length/2)],line=p.textContent,offset=Number(p.dataset.offset),at=offset+5;
  ensure(original.startsWith(line,offset)&&line.length>5,'wrong anchor');
  const prefix=original.slice(0,at),suffix=original.slice(at);
  if(!kit)input.focus({preventScroll:true});
  input.setSelectionRange(at,at);
  received=0;response=null;
  if(kit)await command({id:++session,at},'ready');
  await tick();await tick();
  const rows=[];
  for(let i=1;i<=23;i++){
   const commit=i===23,prev='甲'.repeat(i-1),add=prev+(commit?'家':'甲');
   const expected=prefix+add+suffix;
   const middle={page,offset,text:line.slice(0,5)+add+line.slice(5)};
   if(commit){
    if(kit){
     const prior=revision;
     await command('kitMark','marked');
     ensure(revision===prior&&input.value===prefix+prev+suffix&&getDraft().body===input.value,'marked text escaped');
    }else await observe(input,'mark',prefix+prev+'jia'+suffix,0,middle);
   }
   response=null;
   const action=kit?(commit?'kitCommit':'kitPlain'):(commit?'commit':'plain');
   const item=await observe(input,action,expected,parts,middle);
   ensure(input.selectionStart===at+i&&input.selectionEnd===at+i&&input.value===expected,'insertion mismatch');
   if(kit)ensure(received===i&&response,'lost response');
   clearTimeout(storeTimer);
   if(i>2&&!commit)rows.push({...item,...response});
  }
  if(kit)await command('kitClose','closed');
  ensure(getDraft().body===input.value,'draft drift');
  ensure(Array.from(paper.querySelectorAll('[data-offset]'),el=>el.textContent).join('\n')===input.value,'paper drift');
  const old=paper.innerHTML,total=$('count').textContent;
  resetMetrics();render();
  ensure(old===paper.innerHTML&&total===$('count').textContent&&paper.childElementCount===100,'reflow drift');
  samples.push({page:page+1,offset:at,mode:kit?'native':'existing',rows,summary:summarize(rows),
   fullMatch:true,simulatedCommit:true,isolatedUndo:kit?true:null});
  input.blur();clearTimeout(storeTimer);previewSync.cancel();
 }
 try{
  const order=[[1,false],[1,true],[79,true],[79,false]];
  for(const args of [...order,...order.slice().reverse()])await series(...args);
 }finally{input.style.display=oldDisplay;delete window.receiveFixture}
 return JSON.stringify({samples,systemIME:null,physicalDisplay:null});
};
