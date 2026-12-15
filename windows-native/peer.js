// All strings cross the native boundary as data. The controller, rather than
// a network packet, supplies the commands attached to an approval or undo.
function desktopPeerEvent(raw,emit,nameOf,kinds){
 const p=peerPresentation,e=JSON.parse(raw);
 if(e.event==='draft'){
  const d=p.check(e.draft),dest=nameOf(d);
  if(!kinds.includes(dest))throw Error('此文种暂不能在原生版协作。');
  emit('draft',e.serial,e.seen,dest);
  return JSON.stringify(d);
 }
 const cmd=(cmd,key,more)=>JSON.stringify({cmd,key,...more});
 if(e.event==='status'){
  const s=e,hold=!!(s.dirty||s.conflicts.length);
  const waiting=s.mode==='host'&&p.delivery(s).pending>0;
  const a=p.access(s);
  emit('status',p.status(s),s.mode,s.phase,s.room,s.serial,hold?'1':'0',p.description(s),waiting?'1':'0',
   !s.internet&&s.mode==='host'?s.invite||'':'',s.overlay?'1':'0',s.internet?'1':'0',a.out,a.copy,a.input,a.submit,a.hint,a.renew);
  for(const r of s.rooms)emit('row','room'+r.key,'房间 '+r.code,
   '请与同事确认房间号，再发出加入申请。','申请加入',cmd('join',r.key),'','');
  for(const r of s.pending)emit('row','pair'+r.key,'待核对　'+p.name(r.peer),
   '设备　'+p.name(r.peer)+'\n双方核对码　'+r.code+'\n请通过熟悉的渠道核对身份与数字。昵称由参与者自行填写。',
   '核对一致，允许',cmd('confirm',r.key,{code:r.code}),'拒绝',cmd('deny',r.key));
  s.conflicts.forEach((c,i)=>emit('row','issue'+s.choiceKey+'.'+i,'待核对　'+(i+1)+' / '+s.conflicts.length+'　'+c.field,
   '我的内容　'+c.local+'\n对方内容　'+c.remote,
   '保留我的',JSON.stringify(p.decision(s,i,'local')),'采用对方的',JSON.stringify(p.decision(s,i,'remote'))));
  if(s.mode==='host'||s.mode==='guest'&&s.phase==='online'){
   for(const a of s.people){
    const remove=s.mode==='host'&&a.id!==s.self.id;
    const label=p.member(a,s.self.id,s.rev,hold);
    emit('row','member'+a.id,label,label+'\n设备标识　'+a.id+'\n'+p.receiptNote,
     remove?'移出本次共享':'',remove?cmd('remove',a.id):'','','');
   }
  }
 }else if(e.event==='history'){
  emit('history');
  if(e.entries.length)emit('row','summary','本次修改摘要　可选中文字复制',p.summary(e.entries),'','','','');
  for(const a of e.entries){
   const more=a.changes.length<a.count?'\n另有 '+(a.count-a.changes.length)+' 处修改。':'';
   emit('row','edit'+a.token,a.time+p.revision(a)+'　'+p.name(a.actor)+'　'+(a.changes[0]?.name||'修改'),
    a.changes.map(p.compact).join('\n')+more,a.own?'恢复此次修改前':'',a.own?cmd('restore',a.token):'','','');
  }
 }else if(e.event==='change'){
  const a=e.entry;
  emit('change',a.own?'':p.name(a.actor)+' 修改了'+(a.changes[0]?.name||'文稿')+p.revision(a));
 }else if(e.event==='error')emit('error',e.message);
 else if(e.event==='closed')emit('closed');
 else throw Error('无法读取协作消息。');
 return '';
}
