// Hosted-only TextKit contract. Positions use UTF-16, like NSRange and
// setRangeText. Never commit marked text or patch a different editor session.
function decodeEdit(d,id,seq,source,max,materialize=true){
 const units=s=>typeof s==='string'&&s.length<=4096&&!/[\r\u0000]|[\ud800-\udfff]/u.test(s);
 const inside=(text,i)=>Number.isSafeInteger(i)&&i>=0&&i<=text.length&&!/[\udc00-\udfff]/.test(text.charAt(i));
 if(!['edit','plain','commit'].includes(d?.key)||d.id!==id||d.baseRevision!==seq||d.revision!==seq+1||d.beforeLength!==source.length||
    !units(d.removed)||!units(d.inserted)||d.removed===d.inserted||!inside(source,d.location))return null;
 const end=d.location+d.removed.length;
 if(!inside(source,end)||!source.startsWith(d.removed,d.location)||
    d.length!==source.length-d.removed.length+d.inserted.length||d.length>max)return null;
 // Check selection against the three segments without cloning the whole
 // letter on every native keystroke. Only the independent oracle needs next.
 const boundary=i=>i<=d.location?inside(source,i):
  i<=d.location+d.inserted.length?inside(d.inserted,i-d.location):
  inside(source,i-d.location-d.inserted.length+end);
 if(!Number.isSafeInteger(d.start)||!Number.isSafeInteger(d.count)||d.count<0||
    !boundary(d.start)||!boundary(d.start+d.count))return null;
 return materialize?{end,next:source.slice(0,d.location)+d.inserted+source.slice(end)}:{end};
}

async function exerciseTextKit({original,command,id}){
 const at=original.indexOf('现场',3000);
 const canvas=document.createElement('canvas');
 canvas.width=96;canvas.height=64;
 const ctx=canvas.getContext('2d');
 const blocks=Array.from({length:4},(_,i)=>{
  ctx.fillStyle='rgb(34,77,'+(78+i*25)+')';ctx.fillRect(0,0,96,64);
  return {kind:'photo',caption:'核验附图'+(i+1),pics:[{url:canvas.toDataURL('image/png'),w:96,h:64}]};
 });
 const marks={subject:[[0,2,1,'']],body:[[0,4,1,'FF0000'],[at-1,at+1,1,''],[at+9,at+12,2,'']]};
 const copy=s=>JSON.parse(JSON.stringify(s));
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const archive=d=>d.blocks.map(b=>[b.caption,b.pics.map(p=>[p.url,p.w,p.h])]);
 const originals=archive({blocks});
 input.style.display='none';
 restore({subject:'合成核对',to:'虚构单位',body:original,marks:copy(marks),closing:'特此函告。',blocks,attachment:'现场复核记录'});
 clearTimeout(storeTimer);await thumbnails;
 input.setSelectionRange(at,at);
 let version=revision;
 const snapshots=[copy(getDraft().marks)];
 const history=[0,1,2,1,0,1,2];
 await command({id,at,selection:1},'ready');
 await command('kitCancel','cancelled');
 ensure(input.value===original&&revision===version&&same(getDraft().marks,marks),'cancelled preedit leaked');
 let expected=original,refused=0,maxBytes=0;
 const changed=original.slice(0,at)+'𠮷检\n复测'+original.slice(at+2);
 const trimmed=original.slice(0,at)+'检\n复测'+original.slice(at+2);
 const order=['kitReplace','kitDelete','kitUndoDeletion','kitUndoReplacement','kitRedoReplacement','kitRedoDeletion'];
 for(let i=0;i<order.length;i++){
  const op=order[i],slot=history[i+1];
  const d=await command(op,'edit');
  maxBytes=Math.max(maxBytes,new TextEncoder().encode(JSON.stringify(d)).byteLength);
  const valid=v=>v.key==='edit'&&decodeEdit(v,id,i,input.value,input.maxLength);
  const bad=[{id:id-1},{revision:i},{revision:i+2},{baseRevision:i-1},{location:-1},{location:input.value.length+1},
             {beforeLength:d.beforeLength-1},{removed:'错'},{inserted:'\ud800'},{inserted:'\udc00'},
             {count:-1},{start:d.length+1},{key:'marked'},{inserted:'x'.repeat(4097)}];
  if(slot===1)bad.push({start:at+1,count:0});
  if(history[i]===1)bad.push({location:at+1});
  for(const diff of bad){ensure(!valid({...d,...diff}),'bad change accepted');refused++}
  const patch=valid(d);
  ensure(d.op===op&&patch&&input.value===expected&&revision===version,'delta context');
  ensure(decodeEdit(d,id,i,input.value,input.maxLength,false)?.end===patch.end,'bounded decode');
  expected=[original,changed,trimmed][slot];
  ensure(patch.next===expected,'native result');
  input.setSelectionRange(d.location,patch.end);
  input.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,inputType:'insertReplacementText',data:d.inserted}));
  input.setRangeText(d.inserted,d.location,patch.end,'end');
  input.setSelectionRange(d.start,d.start+d.count);
  input.dispatchEvent(new Event('input',{bubbles:true}));
  clearTimeout(storeTimer);
  if(i<2)snapshots.push(copy(getDraft().marks));
  else{
   // An undo can reintroduce a range that is no longer inferable from
   // the displayed string. Restore only marks, not a copy of the document.
   const state=getDraft();
   state.marks=copy(snapshots[slot]);
   formatUI.load(state,false);
  }
  ensure(revision===++version&&input.selectionStart===d.start&&input.selectionEnd===d.start+d.count,'selection/revision');
  ensure(!decodeEdit(d,id,i+1,input.value,input.maxLength),'replay');
  refused++;
  await tick();await tick();
  const draft=getDraft();
  ensure(draft.body===expected&&same(draft.marks,snapshots[slot])&&same(archive(draft),originals),'snapshot drift '+op);
  const values=[...paper.querySelectorAll('[data-offset]')].map(e=>e.textContent);
  ensure(values.join('\n')===expected,'preview text '+op);
  const visible=paper.innerHTML;
  resetMetrics();render();
  ensure(visible===paper.innerHTML,'full comparison '+op);
 }
 await command('kitDone','closed');
 const saved=copy(getDraft());
 restore(saved);
 clearTimeout(storeTimer);await thumbnails;
 const reopened=getDraft();
 ensure(reopened.body===expected&&same(archive(reopened),originals)&&same(reopened.marks,saved.marks),'reopen');
 ensure([...paper.querySelectorAll('.caption')].every((e,i)=>e.textContent===originals[i][0])&&
        paper.querySelectorAll('.caption').length===4,'caption drift');
 ensure(maxBytes<512,'unexpected large delta');
 return {revisionCount:order.length,rejected:refused,maxBytes,preeditCancelled:true,
  undo:2,redo:2,fullMatches:order.length,markedSelection:true,photos:4,reopened:true};
}
