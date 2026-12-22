// GitHub-hosted AppKit sidecar experiment only. The two paths share the
// existing observe() timer, layout code, draft representation and test page.
// The text view never receives a document through the script bridge.
const compareTextKit=async()=>{
 let quick=false,latch=0,exercise;
 let session=0,received=0,awaiting=null,response=null,captured=0;
 const photos=typeof textKitPictures==='boolean'&&textKitPictures;
 const samples=[],parts=photos?2799:2857;
 const fixed=photos?textKitAttachments():[];
 let exportCheck,burst,sparse;
 const original=Array.from({length:parts},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
 const oldDisplay=input.style.display;
 function command(op,want){
  ensure(!awaiting,'duplicate control request');
  return new Promise((ok,fail)=>{
   const timeout=setTimeout(()=>fail(Error('failed TextKit command '+want)),3000);
   awaiting={want,done:d=>{clearTimeout(timeout);ok(d)}};
   send.postMessage(photos&&typeof op==='object'?{...op,photos:4}:op);
  });
 }
 window.receiveFixture=delta=>{
  ensure(delta.id===session,'stale fixture session');
  if(awaiting){
   if(awaiting.want==='edit'&&delta.key==='edit'&&delta.revision===received+1)received++;
   ensure(awaiting.want===delta.key&&delta.revision===received,'unexpected TextKit state');
   const item=awaiting;awaiting=null;item.done(delta);
   return;
  }
  const start=now(),at=delta.offset-1;
  const patch=decodeEdit(delta,session,received,input.value,input.maxLength,false);
  ensure(patch&&response===null&&['commit','plain'].includes(delta.key),'lost or duplicated delta');
  ensure(patch.end===at&&delta.location===at&&delta.count===0&&delta.start===delta.offset&&
         input.selectionStart===at&&input.selectionEnd===at,'delta base mismatch');
  received=delta.revision;captured++;
  input.setRangeText(delta.inserted,delta.location,patch.end,'end');
  response={insert:delta.insert,layout:delta.layout,apply:now()-start};
  input.dispatchEvent(new Event('input',{bubbles:true}));
  // At most one early flush per frame, from the selected hosted experiment.
  // Later events use the usual pending frame and timeout. The native sender
  // never supplies executable code, editor IDs or arbitrary selection values.
  if(quick&&!latch){
   const id=session,seq=received;
   latch=requestAnimationFrame(()=>{latch=0});
   queueMicrotask(()=>{if(session===id&&received===seq)previewSync.flush()});
  }
 };
 async function series(page,mode){
  const kit=mode!=='existing';
  quick=mode==='bounded';
  input.blur();
  input.style.display=kit?'none':oldDisplay;
  restore({subject:'合成核对',to:'虚构单位',body:original,closing:'特此函告。',
   blocks:fixed.map(b=>({...b,pics:b.pics.map(pic=>({...pic}))})),attachment:photos?'现场复核记录':''});
  clearTimeout(storeTimer);
  if(photos)await thumbnails;
  ensure(paper.childElementCount===100&&original.length===(photos?38078:38890)&&input.value===original,'fixture');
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
  if(photos){
   const captions=[...paper.querySelectorAll('.caption')],draft=getDraft();
   ensure(captions.length===4&&draft.blocks.length===4&&fixed.every((b,i)=>
    captions[i].textContent===b.caption&&draft.blocks[i].caption===b.caption&&
    draft.blocks[i].pics[0].url===b.pics[0].url),'photo drift');
   if(quick&&page===79&&!exportCheck)exportCheck=await checkAttachmentExport(draft,fixed);
  }
  samples.push({page:page+1,photos:fixed.length,parts,offset:at,mode,rows,summary:summarize(rows),
   fullMatch:true,simulatedCommit:true,isolatedUndo:kit?true:null});
  input.blur();clearTimeout(storeTimer);previewSync.cancel();
 }
 try{
  exercise=await exerciseTextKit({original,command,id:++session});
  received=0;
  const order=[[1,'existing'],[1,'native'],[1,'bounded'],[79,'bounded'],[79,'native'],[79,'existing']];
  for(const args of [...order,...order.slice().reverse()]){
   try{await series(...args)}
   catch(e){throw Error('trial '+samples.length+' '+args.join('/')+' '+e.message)}
  }
  received=0;
  ({burst,sparse}=await delayedTextKitReceipt({original,command,id:++session,fixed}));
 }finally{if(latch)cancelAnimationFrame(latch);input.style.display=oldDisplay;delete window.receiveFixture}
 ensure(captured===8*23,'missing native text storage events');
 return JSON.stringify({samples,exercise,captured,exportCheck,burst,sparse,photoCount:fixed.length,systemIME:null,physicalDisplay:null});
};
