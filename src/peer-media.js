// One instance per explicit room. Neither the lookup tables nor uncommitted
// downloads outlive the session. Decouple data-URL and native network framing.
function roomPhotos(post,progress,accept,fail){
 const step=192*1024,encoded=step/3*4;
 const byHash=new Map(),byURL=new Map(),refs=new Map();
 const groups=d=>d.blocks||(d.sheet?.photos?.length?[{kind:'sheet',pics:d.sheet.photos}]:[]);
 const mb=n=>(n/1048576).toFixed(2)+' MB';
 let online=false,transfer=null,alive=true,timer=0,slots=null;
 const ensure=ok=>{if(!ok)throw Error('照片尺寸、内容或顺序无法核验。当前内容仍在本机，请另存草稿后重新共享。')};
 const shape=(a,b)=>a?.type===b.type&&(a.w===b.w&&a.h===b.h||a.w===b.h&&a.h===b.w);
 const matches=(a,b)=>a?.sha===b.sha&&a.w===b.w&&a.h===b.h&&a.type===b.type&&a.size===b.size;
 // Bind the room to its original groups and positions, including empty
 // groups and repeated images. Copy scalar metadata, never the image bytes.
 // Hosts pin data URLs before backup. Guests pin references before fetching.
 function pin(d,remote){
  ensure(alive&&!slots);
  peerPresentation.checkMedia(d,remote);
  slots=groups(d).map(({kind,pics})=>({kind,pics:pics.map(p=>Object.freeze({...p}))}));
  return slots.flatMap(b=>b.pics);
 }
 function verify(d){
  const now=groups(d);
  ensure(alive&&slots&&slots.length===now.length);
  slots.forEach(({kind,pics},i)=>{
   const b=now[i];
   ensure(b?.kind===kind&&b.pics?.length===pics.length);
   pics.forEach((slot,j)=>{
    const original=slot.sha?byHash.get(slot.sha):slot,p=b.pics[j];
    ensure(original&&p?.url===original.url&&p.w===original.w&&p.h===original.h);
   });
  });
 }
 function notice(d){
  const all=pin(d,false),urls=new Set(all.map(p=>p.url));
  const sum=[...urls].reduce((n,s)=>n+Math.floor((s.length-s.indexOf(',')-1)*.75),0);
  const note=d.attachment||d.attachments||d.sheet?.attachment?'附件栏只共享文字，不会读取另附的文件。':'';
  return note+(all.length?'将共享 '+all.length+' 处照片及说明，共 '+urls.size+' 张原图，约 '+mb(sum)+'。原图可能含拍摄时间和位置信息，请确认可以共享。':
   d.blocks?.length?'将同时共享 '+d.blocks.length+' 组附页。':'');
 }
 function wire(d){
  verify(d);
  return peerPresentation.wire(d,p=>{
   const r=byURL.get(p.url);
   ensure(r&&p.w===r.w&&p.h===r.h);
   return r;
  });
 }
 function unpack(d){
  peerPresentation.checkMedia(d,true);
  const draft=peerPresentation.mapPictures(d,r=>{
   ensure(matches(refs.get(r.sha),r)&&byHash.has(r.sha));return byHash.get(r.sha);
  });
  verify(draft);
  return peerPresentation.check(draft,true);
 }
 // Compute each content digest once and feed the native pipe with backpressure.
 // Never put original bytes in a draft change or the revision history.
 async function host(command,d){
  verify(d);
  const all=slots.flatMap(b=>b.pics);
  for(const [index,p] of all.entries()){
   if(!alive)return;
   if(byURL.has(p.url))continue;
   progress('校验原图 '+(index+1)+' / '+all.length);
   const source=photoSource(p.url),type=source.type.slice(6);
   ensure(source.size<=20*1024*1024);
   const sha=await filing.photoDigest(source);
   if(!alive)return;
   const r=Object.freeze({sha,type,size:source.size,w:p.w,h:p.h});
   ensure(!refs.has(sha)||matches(refs.get(sha),r));
   byURL.set(p.url,r);refs.set(sha,r);byHash.set(sha,p);
  }
  if(!alive)return;
  await post({...command,draft:wire(d)});
  let count=0;
  for(const [sha,p] of byHash){
   const s=p.url.slice(p.url.indexOf(',')+1);
   progress('准备共享照片 '+(++count)+' / '+byHash.size);
   for(let i=0,offset=0;i<s.length;i+=encoded,offset+=step){
    if(!alive)return;
    await post({cmd:'attach',key:sha,offset,bytes:s.slice(i,i+encoded)});
   }
  }
  if(alive)progress('');
 }
 function receive(e){
  const all=pin(e.draft,true);
  if(!all.length)return false;
  ensure(!transfer&&!byHash.size&&all.length<=160);
  let total=0;
  for(const r of all){
   ensure(/^[0-9a-f]{64}$/.test(r.sha)&&['jpeg','png'].includes(r.type)&&Number.isInteger(r.size)&&
    r.size>0&&r.size<=20*1024*1024&&Number.isInteger(r.w)&&Number.isInteger(r.h)&&r.w>0&&r.h>0&&
    Math.max(r.w,r.h)<=30000&&r.w*r.h<=45000000);
   if(refs.has(r.sha))ensure(matches(refs.get(r.sha),r));
   else{refs.set(r.sha,r);total+=r.size}
  }
  ensure(total<=75*1024*1024);
  if(!confirm('这份共享文稿包含 '+all.length+' 处照片，共 '+refs.size+' 张原图，约 '+mb(total)+'。接收并核验照片？核验完成后再确认打开文稿。')){
   abort('已取消接收，当前文稿未更改。');return true;
  }
  transfer={e,images:[...refs.values()],i:0,parts:[],offset:0,complete:0,total,waiting:null,checking:null};
  request();
  return true;
 }
 function status(s){
  online=s.mode==='guest'&&s.phase==='online';
  if(!transfer)return;
  if(!online){
   transfer.waiting=null;
   if(s.phase==='ended'){abort('共享已结束，当前文稿未更改。');return}
   progress('照片传输暂停 · 等待重连');
  }else request();
 }
 function request(){
  const t=transfer;
  if(!alive||!t||!online||t.waiting||t.checking||timer)return;
  // A digest may finish while disconnected. Release the validated view
  // only on the next online status, without fetching the final piece twice.
  if(t.i===t.images.length){
   transfer=null;progress('');accept(t.e);return;
  }
  const ticket=t.waiting={cmd:'fetch',key:t.images[t.i].sha,offset:t.offset};
  progress('接收照片 '+Math.floor(100*(t.complete+t.offset)/t.total)+'%');
  // The same offset may have been requested again on a new link. A late
  // failure from the old pipe does not describe that new request.
  const rejected=err=>{if(transfer===t&&t.waiting===ticket)abort(err?.message||'无法接收照片。')};
  try{Promise.resolve(post(ticket)).catch(rejected)}catch(err){rejected(err)}
 }
 async function chunk(e){
  try{
   const t=transfer;
   if(!alive||!t||!online)return;
   const r=t.images[t.i],done=byHash.get(e.key);
   // Duplicates can trail several other images. Compare directly with the
   // bytes already held, without storing another copy or moving the cursor.
   if(done||e.key===r.sha&&e.offset<t.offset){
    const size=done?refs.get(e.key).size:t.offset;
    ensure(Number.isSafeInteger(e.offset)&&e.offset>=0&&e.offset<size&&e.offset%step===0);
    const url=done?.url||t.checking,index=e.offset/step;
    if(url){
     const start=url.indexOf(',')+1+index*encoded;
     ensure(url.slice(start,start+encoded)===e.bytes);
    }else ensure(t.parts[index]===e.bytes);
    return;
   }
   ensure(t.waiting);
   const length=Math.min(step,r.size-t.offset);
   ensure(e.key===r.sha&&e.offset===t.offset&&typeof e.bytes==='string'&&e.bytes.length===Math.ceil(length/3)*4);
   t.parts.push(e.bytes);t.offset+=length;t.waiting=null;
   if(t.offset===r.size){
    const url=t.checking='data:image/'+r.type+';base64,'+t.parts.join('');
    t.parts.length=0;
    const data=from64(url);
    ensure(data.length===r.size&&shape(wordLetter.pictureInfo(data),r));
    ensure(await filing.digest(new Blob([data]))===r.sha);
    if(!alive)return;
    const img=new Image();img.src=url;await img.decode();
    if(!alive)return;
    ensure(img.naturalWidth===r.w&&img.naturalHeight===r.h);
    byHash.set(r.sha,Object.freeze({url,w:r.w,h:r.h}));byURL.set(url,r);
    t.complete+=t.offset;t.offset=0;t.i++;t.checking=null;
    if(t.i===t.images.length){request();return}
   }
   // Keep enough control-frame budget for typing, presence and reconnects.
   timer=setTimeout(()=>{timer=0;request()},6);
  }catch(err){abort(err.message)}
 }
 function abort(reason){
  if(!alive)return;
  close();fail(reason);
 }
 function close(){
  alive=false;clearTimeout(timer);byHash.clear();byURL.clear();refs.clear();transfer=null;slots=null;
 }
 return {notice,host,wire,unpack,verify,receive,status,chunk,close,get busy(){return !!transfer}};
}
