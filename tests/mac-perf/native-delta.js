// Hosted-only TextKit contract. Positions use UTF-16, like NSRange and
// setRangeText. Never commit marked text or patch a different editor session.
function decodeEdit(d,id,seq,source,max,materialize=true){
 const units=s=>typeof s==='string'&&s.length<=4096&&!/[\r\u0000]|[\ud800-\udfff]/u.test(s);
 const inside=(text,i)=>Number.isSafeInteger(i)&&i>=0&&i<=text.length&&!/[\udc00-\udfff]/.test(text.charAt(i));
 if(d?.changes!==undefined||!['edit','plain','commit'].includes(d?.key)||d.id!==id||d.baseRevision!==seq||d.revision!==seq+1||d.beforeLength!==source.length||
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

// Only plain text can take this fallback. All locations are relative to one
// base revision; no partial DOM update is allowed on a malformed second edit.
function decodeSparse(d,id,seq,source,max){
 if(d?.key!=='edit'||!Array.isArray(d.changes)||d.changes.length<1||d.changes.length>16||
    'inserted' in d||'removed' in d||'location' in d)return null;
 let count=0,growth=0,prior=-1;
 const pieces=[];
 for(const part of d.changes){
  if(typeof part?.inserted!=='string'||typeof part.removed!=='string')return null;
  const {location,inserted,removed}=part;
  count+=Math.max(inserted.length,removed.length);
  if(count>4096||!Number.isSafeInteger(location)||location<=prior)return null;
  const delta=inserted.length-removed.length;
  const single={id:d.id,key:d.key,revision:d.revision,baseRevision:d.baseRevision,beforeLength:d.beforeLength,
   length:source.length+delta,location,inserted,removed,start:0,count:0};
  const patch=decodeEdit(single,id,seq,source,Number.MAX_SAFE_INTEGER,false);
  if(!patch)return null;
  pieces.push({location,end:patch.end,inserted});
  prior=patch.end;
  growth+=delta;
 }
 if(d.length!==source.length+growth||d.length>max)return null;
 // Translate the final caret through the preceding edits without joining
 // the document, and reject a caret between a pair of UTF-16 surrogates.
 const boundary=at=>{
  if(!Number.isSafeInteger(at)||at<0||at>d.length)return false;
  let offset=0;
  for(const p of pieces){
   const begin=p.location+offset;
   if(at<begin)break;
   if(at<=begin+p.inserted.length)return !/[\udc00-\udfff]/.test(p.inserted.charAt(at-begin));
   offset+=p.inserted.length-(p.end-p.location);
  }
  return !/[\udc00-\udfff]/.test(source.charAt(at-offset));
 };
 if(!Number.isSafeInteger(d.count)||d.count<0||!boundary(d.start)||!boundary(d.start+d.count))return null;
 return {pieces,count};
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

function textKitAttachments(){
 const canvas=document.createElement('canvas');
 canvas.width=360;canvas.height=240;
 const ctx=canvas.getContext('2d');
 return Array.from({length:4},(_,i)=>{
  ctx.fillStyle='rgb(50,90,'+(60+i*30)+')';ctx.fillRect(0,0,360,240);
  return {kind:'photo',caption:'合成附图'+i,pics:[{url:canvas.toDataURL('image/jpeg'),w:360,h:240}]};
 });
}

// Exercise the unchanged export from the real draft, outside timed samples.
// Resolve the actual relationships in document order, not the ZIP file order.
async function checkAttachmentExport(draft,fixed){
 const data=model();
 const pathsSent=[],photoRequests=[],post=Worker.prototype.postMessage;
 let blob;
 try{
  Worker.prototype.postMessage=function(task,...args){
   if(task.model)pathsSent.push(task.model.blocks.every(b=>b.pics[0].url.imageBlob instanceof Blob)?'blob':'original');
   if(task.token&&typeof task.bytes==='string'&&task.bytes.startsWith('data:image/'))
    photoRequests.push(fixed.findIndex(b=>b.pics[0].url===task.bytes));
   return post.call(this,task,...args);
  };
  blob=await docx(data);
 }catch(e){throw Error('encode docx embed='+!!data.embed+' paths='+pathsSent.join('/')+' '+e.message)}
 finally{Worker.prototype.postMessage=post}
 ensure(exportThread.running&&pathsSent.join('/')==='blob','unexpected encoding path '+pathsSent);
 ensure(!photoRequests.includes(-1)&&new Set(photoRequests).size===photoRequests.length,'duplicate or stale photo requested');
 const file=new File([blob],'合成四图长函.docx');
 const archive=await wordArchive.open(file).catch(async error=>{
  // Separate a WebKit Blob/File transport failure from OOXML validation.
  // Diagnostics never accept a failed read, even when a second read succeeds.
  const control=new Blob(['abc']);
  const sizes=await Promise.all([blob,file,file.slice(0,4),control].map(async value=>{
   try{return (await value.arrayBuffer()).byteLength}catch(e){return e.name}
  }));
  throw Error('open docx size='+blob.size+' embed='+!!data.embed+' reads='+sizes.join('/')+' '+error.message);
 });
 const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const paragraphs=[...archive.doc.getElementsByTagNameNS(ns,'p')];
 const values=paragraphs.map(p=>[...p.getElementsByTagNameNS(ns,'t')].map(t=>t.textContent).join(''));
 const body=draft.body.split('\n'),begin=values.indexOf(body[0]);
 ensure(begin>=0&&values.slice(begin,begin+body.length).join('\n')===draft.body,'exported body mismatch');
 const paths=new Set();
 for(let i=0;i<fixed.length;i++){
  const row=begin+body.length+2*i,images=paragraphs[row].getElementsByTagNameNS('*','blip');
  ensure(images.length===1&&values[row+1]===fixed[i].caption,'export image/caption alignment');
  const path=archive.rels.get(images[0].getAttributeNS(rel,'embed'));
  ensure(path&&!paths.has(path),'repeated or missing photograph');
  paths.add(path);
  const bytes=await archive.resource(path),source=atob(fixed[i].pics[0].url.split(',')[1]);
  ensure(bytes.length===source.length&&bytes.every((b,j)=>b===source.charCodeAt(j)),'exported photo bytes mismatch');
 }
 return {paragraphs:body.length,matchedImages:paths.size,captions:fixed.length,pathsSent,photoRequests};
}

// Drive a slow reader without timers or a second editor session. The first
// receipt is sent only after comparing the rendered text with a full reflow.
async function delayedTextKitReceipt({original,command,id,fixed}){
 const at=original.indexOf('现场',3000),insertions=['𠮷','字'.repeat(24)+'核'];
 input.style.display='none';
 restore({subject:'合成核对',to:'虚构单位',body:original,closing:'特此函告。',
  blocks:fixed.map(b=>({...b,pics:b.pics.map(pic=>({...pic}))})),attachment:fixed.length?'现场复核记录':''});
 clearTimeout(storeTimer);
 if(fixed.length)await thumbnails;
 input.setSelectionRange(at,at);
 await command({id,at,burst:1},'ready');
 let confirmed=0,accepted='',version=revision;
 for(const text of insertions){
  const request=confirmed?{id,ack:confirmed}:'kitBurst';
  const d=await command(request,'edit');
  const patch=decodeEdit(d,id,confirmed,input.value,input.maxLength,false);
  ensure(patch&&d.location===at+accepted.length&&d.inserted===text&&!d.removed,'invalid deferred change');
  input.setRangeText(d.inserted,d.location,patch.end,'end');
  input.dispatchEvent(new Event('input',{bubbles:true}));
  clearTimeout(storeTimer);
  accepted+=text;confirmed++;
  ensure(!decodeEdit(d,id,confirmed,input.value,input.maxLength,false),'duplicate delivery accepted');
  await tick();await tick();
  const expected=original.slice(0,at)+accepted+original.slice(at);
  ensure(input.value===expected&&getDraft().body===expected&&revision===++version,'deferred snapshot');
  ensure(d.count===0&&input.selectionStart===d.start&&input.selectionEnd===d.start,'deferred selection');
  ensure([...paper.querySelectorAll('[data-offset]')].map(p=>p.textContent).join('\n')===expected,'deferred preview');
  const snapshot=paper.innerHTML;
  resetMetrics();render();ensure(snapshot===paper.innerHTML,'deferred full layout mismatch');
 }
 const prior=input.value;
 const update=await command({id,ack:confirmed},'edit');
 const decode=d=>decodeSparse(d,id,confirmed,prior,input.maxLength);
 const [first,last]=update.changes;
 const invalid=[{id:id-1},{baseRevision:0},{beforeLength:prior.length+1},{length:update.length+1},
  {start:30002},{changes:[last,first]},{changes:[first,{...last,removed:'错'}]},
  {changes:[first,{...last,location:first.location}]},{changes:[first,{...last,inserted:'\udc00'}]},
  {changes:[first,{...last,inserted:'甲'.repeat(4096)}]},{changes:[first,null]},{inserted:'旧'}];
 for(const change of invalid)ensure(!decode({...update,...change}),'invalid batch accepted');
 const batch=decode(update);
 ensure(batch&&batch.pieces.length===2&&batch.count===3&&update.start===401&&!update.count,'invalid disjoint edits '+JSON.stringify({
  id:update.id===id,seq:update.baseRevision,revision:update.revision,length:update.length-prior.length,
  source:update.beforeLength===prior.length,caret:[update.start,update.count],
  pieces:update.changes.map(p=>[p.location,p.removed?.length,p.inserted?.length]),count:batch?.count}));
 const bytes=new TextEncoder().encode(JSON.stringify(update)).byteLength;
 ensure(bytes<512&&input.value===prior&&revision===version,'excess or partial transmission');
 // All offsets address the original. Apply from the right, then issue one
 // input for the complete pair. Do not admit styled text into this trial.
 ensure(!getDraft().marks?.body?.length,'unexpected marks on plain specimen');
 for(const p of batch.pieces.reverse())input.setRangeText(p.inserted,p.location,p.end,'end');
 input.setSelectionRange(update.start,update.start+update.count);
 input.dispatchEvent(new Event('input',{bubbles:true}));
 clearTimeout(storeTimer);
 await tick();await tick();
 const want=prior.slice(0,400)+'核'+prior.slice(400,30000)+'𠮷'+prior.slice(30000);
 ensure(revision===++version&&getDraft().body===want&&input.value===want,'distant edits diverged');
 ensure(input.selectionStart===401&&input.selectionEnd===401,'distant caret');
 ensure(!decodeSparse(update,id,confirmed+1,want,input.maxLength),'replayed distant edit');
 const paragraphs=[...paper.querySelectorAll('[data-offset]')];
 ensure(paragraphs.map(p=>p.textContent).join('\n')===want,'distant preview');
 const snapshot=paper.innerHTML;
 resetMetrics();render();ensure(snapshot===paper.innerHTML,'distant reflow mismatch');
 await command({id,ack:confirmed+1},'closed');
 const saved=getDraft();
 ensure(saved.blocks.length===fixed.length&&saved.blocks.every((b,i)=>
  b.caption===fixed[i].caption&&b.pics[0].url===fixed[i].pics[0].url),'deferred photo mismatch');
 return {burst:{edits:Array.from(accepted).length,messages:confirmed,receipts:confirmed,
  fullMatches:confirmed,committedOnly:true,photos:fixed.length},
  sparse:{bytes,units:batch.count,gap:last.location-first.location,refused:invalid.length+1,
   fields:batch.pieces.length,oneRevision:true,fullMatch:true,photos:fixed.length}};
}
