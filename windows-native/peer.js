// For a dispatch, pin position ID + digest + geometry once per session.
// Keep binary content in the editor. Neither field edits nor receipts copy it.
function desktopPeerPhotos(inspect){
 const p=peerPresentation,refs=new Map(),originals=new Map();
 let slots=null,download=null,online=false,upload=[],at=0,offset=0,accepted=false;
 const ensure=ok=>{if(!ok)throw Error('附图或图注位置无法核验，本机原稿未替换。')};
 const dispatch=d=>d.kind==='印发通知'&&d.format===projectDocs.format;
 function wire(d){
  if(!slots?.length){
   ensure(!d.blocks?.length);return p.wire(d);
  }
  ensure(dispatch(d)&&d.blocks?.length===slots.length);
  let i=0;
  return p.wire(d,photo=>{
   const {id,ref}=slots[i],b=d.blocks[i++],known=originals.get(ref.sha);
   ensure(id===b.id&&known&&known.url===photo.url&&ref.w===photo.w&&ref.h===photo.h);
   return ref;
  });
 }
 function host(d,emit){
  if(!dispatch(d)||!d.blocks?.length){slots=[];return p.wire(d)}
  const checked=p.check(d,true),byURL=new Map();
  slots=checked.blocks.map(({id,pics:[photo]})=>{
   const ref=byURL.get(photo.url)||inspect(photo);
   ensure(ref.w===photo.w&&ref.h===photo.h);
   byURL.set(photo.url,ref);
   if(refs.has(ref.sha))ensure(p.matches(refs.get(ref.sha),ref));
   else{refs.set(ref.sha,ref);originals.set(ref.sha,photo);upload.push(ref)}
   return {id,ref};
  });
  emit('photos',slots.length,upload.length);
  return wire(checked);
 }
 function seed(){
  const ref=upload[at];
  if(!ref)return '';
  const url=originals.get(ref.sha).url,start=url.indexOf(',')+1+offset/3*4;
  const data={cmd:'attach',key:ref.sha,offset,bytes:url.slice(start,start+p.encoded)};
  offset+=p.step;
  if(offset>=ref.size){at++;offset=0}
  return JSON.stringify(data);
 }
 function stage(d,emit,event){
  if(!dispatch(d)||d.blocks===undefined){ensure(!slots?.length);slots=[];return false}
  p.checkMedia(d,true);ensure(d.blocks.length);
  const header={...d};delete header.blocks;
  if(d.marks){
   // Validate caption offsets while the reference list still exists.
   // A header without pictures cannot resolve blocks.N.caption by itself.
   textMarks.validate(d);
   header.marks=Object.fromEntries(Object.entries(d.marks).filter(([path])=>!path.startsWith('blocks.')));
  }
  p.check(header);
  if(slots){
   ensure(slots.length===d.blocks.length&&slots.every(({id,ref},i)=>
    id===d.blocks[i].id&&p.matches(ref,d.blocks[i].pics[0])));
   // A repeat of the unanswered invitation must neither re-prompt nor
   // discard the partial original or a request on the replacement link.
   if(download){
    ensure(event&&event.seen===download.seen&&event.delivery===download.delivery&&event.serial===download.serial);
    emit('photoIdle');return true;
   }
   return false;
  }
  slots=d.blocks.map(({id,pics:[ref]})=>({id,ref:{...ref}}));
  download=p.photoTransfer(slots.map(s=>s.ref),refs,originals);
  download.seen=event.seen;download.delivery=event.delivery;download.serial=event.serial;
  emit('offerPhotos',slots.length,refs.size,download.total);
  return true;
 }
 function unpack(d){
  if(!slots?.length)return p.check(d);
  stage(d,()=>ensure(false));
  return p.check(p.mapPictures(d,ref=>originals.get(ref.sha)),true);
 }
 function status(s){
  online=s.mode==='guest'&&s.phase==='online';
  if(!online&&download)download.waiting=null;
 }
 function fetch(consent){
  if(consent)accepted=true;
  if(!accepted||!download||!online)return '';
  const request=download.next();return request?JSON.stringify(request):'';
 }
 function chunk(e,emit){
  if(!download||!online){emit('photoIdle');return ''}
  ensure(accepted);
  const ref=download.images[download.i],url=download.push(e);
  if(url){
   const actual=inspect({url,w:ref.w,h:ref.h});
   ensure(p.matches(actual,ref));
   download.commit();
   if(download.i===download.images.length){download=null;emit('photosReady');return ''}
  }
  emit('photoProgress',Math.floor((download.complete+download.offset)*100/download.total));
  return fetch(false);
 }
 return {host,wire,seed,stage,unpack,status,fetch,chunk};
}

// All strings cross the native boundary as data. The controller, rather than
// a network packet, supplies the commands attached to an approval or undo.
function desktopPeerEvent(raw,emit,nameOf,kinds,media){
 const p=peerPresentation,e=JSON.parse(raw);
 if(e.event==='chunk'&&media)return media.chunk(e,emit);
 if(e.event==='draft'){
  if(media?.stage(e.draft,emit,e))return '';
  const d=media?media.unpack(e.draft):p.check(e.draft),dest=nameOf(d);
  if(!kinds.includes(dest))throw Error('此文种暂不能在原生版协作。');
  emit('draft',e.serial,e.seen,dest,e.delivery??0);
  // Pass compact references back through the private peerLoad operation.
  return JSON.stringify(media&&d.blocks?.length?e.draft:d);
 }
 const cmd=(cmd,key,more)=>JSON.stringify({cmd,key,...more});
 if(e.event==='status'){
  const s=e;media?.status(s);
  emit('status',p.status(s),s.mode,s.phase,s.room,s.serial,s.dirty||s.conflicts.length?'1':'0',p.description(s));
  for(const r of s.rooms)emit('row','room'+r.key,'房间 '+r.code,
   '请与同事确认房间号，再发出加入申请。','申请加入',cmd('join',r.key),'','');
  for(const r of s.pending)emit('row','pair'+r.key,'待核对　'+p.name(r.peer),
   '设备　'+p.name(r.peer)+'\n双方核对码　'+r.code+'\n请通过熟悉的渠道核对身份与数字。昵称由参与者自行填写。',
   '核对一致，允许',cmd('confirm',r.key,{code:r.code}),'拒绝',cmd('deny',r.key));
  s.conflicts.forEach((c,i)=>emit('row','issue'+s.choiceKey+'.'+i,'待核对　'+(i+1)+' / '+s.conflicts.length+'　'+c.field,
   '我的内容　'+c.local+'\n对方内容　'+c.remote,
   '保留我的',JSON.stringify(p.decision(s,i,'local')),'采用对方的',JSON.stringify(p.decision(s,i,'remote'))));
  if(s.mode!=='browse'){
   for(const a of s.people){
    const remove=s.mode==='host'&&a.id!==s.self.id;
    emit('row','member'+a.id,p.member(a,s.self.id),p.member(a,s.self.id)+'\n设备标识　'+a.id,
     remove?'移出本次共享':'',remove?cmd('remove',a.id):'','','');
   }
  }
 }else if(e.event==='history'){
  emit('history');
  if(e.entries.length)emit('row','summary','本次修改摘要　可选中文字复制',p.summary(e.entries),'','','','');
  for(const a of e.entries){
   const more=a.changes.length<a.count?'\n另有 '+(a.count-a.changes.length)+' 处修改。':'';
   emit('row','edit'+a.token,a.time+p.revision(a)+'　'+p.name(a.actor)+'　'+(a.changes[0]?.name||'修改'),
    a.changes.map(p.compact).join('\n')+more,a.own?'恢复此次修改前':'',a.own?cmd('restore',a.token,{rev:e.rev}):'','','');
  }
 }else if(e.event==='change'){
  const a=e.entry;
  emit('change',a.own?'':p.name(a.actor)+' 修改了'+(a.changes[0]?.name||'文稿')+p.revision(a));
 }else if(e.event==='error')emit('error',e.message);
 else if(e.event==='closed')emit('closed');
 else throw Error('无法读取协作消息。');
 return '';
}
