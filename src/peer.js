// AppKit owns the child process and anonymous pipes. Drawing this control
// never touches the network. The user must opt in for each document.
window.letterPeers=(()=>{
 const peer=peerPresentation,bridge=window.webkit?.messageHandlers?.letterPeer;
 const element=(tag,text='',cls='')=>{
  const node=document.createElement(tag);node.className=cls;
  if(text)node.textContent=text;
  return node;
 };
 function action(text,run,style=''){
  const b=element('button',text,style);b.type='button';b.onclick=run;return b;
 }
 const entry=action('同网协作',()=>toggle()),bar=action('',()=>toggle());
 entry.id='peerButton';entry.setAttribute('aria-controls','peerPanel');entry.setAttribute('aria-expanded','false');
 $('review').before(entry);
 if(!bridge){entry.disabled=true;entry.hidden=true;return}
 const panel=element('section'),section=element('div','','peerScroll'),setup=element('div'),room=element('div'),
       messages=element('div','','peerAlert'),activity=element('div'),foot=element('div','','peerFoot');
 bar.id='peerBar';panel.id='peerPanel';panel.hidden=bar.hidden=true;
 panel.setAttribute('aria-label','同网协作');panel.setAttribute('role','dialog');
 messages.setAttribute('role','status');messages.hidden=true;
 const heading=element('div','','peerRow peerHead'),title=element('h2','同网协作');
 const hide=action('收起',()=>toggle(false),'link');
 const localNote=element('p','','peerSub'),retry=action('重试暂存',()=>saveLocal(true),'link');
 localNote.setAttribute('role','status');localNote.hidden=retry.hidden=true;
 heading.append(title,hide);section.append(messages,localNote,retry,setup,room,activity);panel.append(heading,section,foot);
 $('desk').before(bar);$('desk').after(panel);
 bar.setAttribute('aria-controls','peerPanel');bar.setAttribute('aria-expanded','false');
 const person=element('input'),label=element('label','我的显示名');
 person.id='peerName';label.htmlFor=person.id;person.autocomplete='off';person.maxLength=24;person.placeholder='填入同事认识的姓名';
 const nameKey='letter.peer.alias.1';
 try{person.value=localStorage.getItem(nameKey)||''}catch{}
 const note=t=>element('p',t,'peerSub');
 const share=action('共享当前文稿',()=>start('host'),'primary'),browse=action('查找同网邀请',()=>start('browse'));
 share.id='peerHost';browse.id='peerBrowse';
 setup.append(label,person,note('连接同一局域网后核对设备和数字。仅共享当前文稿，草稿箱、原件和发文台账保持私有。'),
              share,browse,note('请使用相同版本。Mac 与 Windows 可合写文字、表格及印发通知附图的图注，其他带图稿请使用支持该文种的客户端。加入者可以在本机保留副本。'));
 const refresh=action('刷新网络',()=>send({cmd:'refresh'}),'link');
 const leave=action('结束共享',()=>stop(false),'peerDanger');leave.id='peerLeave';
 foot.append(refresh,leave);foot.hidden=true;
 let media=null,transferLabel='',preparing=false,launched=false,protecting=null;
 let opening;
 function closeOpening(outcome){
  if(!opening)return;
  if(outcome==='ready')opening.ok();
  else if(outcome==='failed')opening.fail();
  else opening.cancel();
  opening=null;
 }
 let current=null,joined=false,starting=false,closing=false,applying=false,ime=null,serial=0,seen='',template='';
 let imeSequence=0,pendingEdit=false,sendTimer,focusTimer,lastField='',deferred=null,showTimer,showHistory=false,historyTimer,entries=[];
 let drawing=0,lastSummary='',lastView='',latest='',invalid='';
 let localWrite=null,connection=0,lastDelivery=0,historyID=0,historyKey='',historyReady=false;
 const stream=peer.editStream();
 const documentNow=()=>projectUI.active?projectUI.get():getDraft();
 const running=()=>!!current||starting||closing;
 const printing=()=>filing.printing||!!pdfPosition||document.body.classList.contains('preparingPrint')||$('export').disabled||$('printPdf').disabled||$('blankForm').disabled;
 const disconnected=()=>current?.phase==='offline'||current?.phase==='ended'||
  joined&&current?.mode==='guest'&&current.phase!=='online';
 const unsent=()=>pendingEdit||serial>(current?.serial||0);
 const unsettled=()=>preparing||protecting||media?.busy||ime||unsent()||current?.dirty||current?.conflicts.length||deferred;
 function summary(){
  if(closing)return '正在退出协作';
  if(transferLabel)return transferLabel;
  if(protecting?.connection===connection)return '正在保留本机副本';
  if(starting)return '正在连接';
  if(!current)return '';
  const status=disconnected()?peer.status(unsent()?{...current,dirty:true}:current):
   invalid?'请检查填写内容':unsent()?'正在同步':peer.status(current);
  return localNote.hidden?status:status+(retry.hidden?' · 正在暂存':' · 本机暂存失败');
 }
 function trouble(t){
  messages.textContent=t;messages.hidden=!t;
  if(t&&panel.hidden)notify(t);
 }
 // A seen frame only advances the visible view. A queue draining, even
 // without an exception, is not a receipt for this editor revision.
 function editorVersion(){
  const stamp=projectUI.stamp,version=revision,active=projectUI.active;
  return ()=>stamp===projectUI.stamp&&version===revision&&active===projectUI.active;
 }
 function clearLocal(){
  localWrite=null;localNote.hidden=retry.hidden=true;localNote.textContent='';
 }
 async function saveLocal(again=false){
  if(again){
   if(!localWrite?.current())return clearLocal();
   if(starting||closing||retry.hidden)return;
  }else if(!joined||localWrite?.current())return;
  const job=localWrite={current:editorVersion()};
  retry.hidden=true;redraw();
  const written=()=>projectUI.active?!projectUI.unwritten:savedRevision===revision;
  try{
   // Some desktop builds enqueue remember() without returning its promise.
   // In that case wait for the existing queue, then check the revision.
   const wait=projectUI.active?(projectUI.flush()?null:photoDrafts.flush()):
    remember()??(letterWrite?.revision===revision?photoDrafts.flush():null);
   if(!written()&&wait){
    localNote.textContent='正在暂存当前文稿…';localNote.hidden=false;
    await wait;
   }
  }catch{}
  if(job!==localWrite)return;
  if(!job.current())return clearLocal();
  if(written()){
   localNote.hidden=true;localNote.textContent='';redraw();
   return;
  }
  localNote.textContent='本机暂存失败。请重试或用“保存草稿”另存文件。';
  localNote.hidden=retry.hidden=false;redraw();
  if(panel.hidden)notify(localNote.textContent);
 }
 function reset(){
  closeOpening('cancel');
  saveLocal();
  clearTimeout(sendTimer);clearTimeout(showTimer);clearTimeout(focusTimer);
  media?.close();media=null;protecting=null;transferLabel='';preparing=launched=false;
  current=deferred=null;pendingEdit=joined=closing=starting=showHistory=false;
  connection++;ime=null;imeSequence++;clearHistory();stream.reset();serial=lastDelivery=0;latest=template=lastView=invalid=seen=lastField='';redraw();
 }
 function post(data){
  const result=bridge.postMessage(JSON.stringify(data));
  if(data.cmd==='host'||data.cmd==='browse')launched=true;
  return Promise.resolve(result);
 }
 function send(data){
  const owner=media;
  try{
   post(data).catch(e=>{if(owner===media)failed(e,data.cmd)});
  }catch(e){failed(e,data.cmd)}
 }
 function failed(e,cmd){
  if(!running())return;
  closeOpening('failed');
  trouble(joined?'协作通道异常。请核对本机暂存状态。':e.message||'无法启动协作。');
  if(cmd==='host'||cmd==='browse'||cmd==='stop')reset();
  else stop(true);
 }
 async function start(cmd){
  if(running()||document.body.classList.contains('reading')||!ready()||printing())return;
  if(wordSession.busy)return trouble('正在处理原稿，请完成后再开始协作。');
  const name=person.value.trim();if(!name){person.focus();return trouble('请填写本次协作使用的显示名。')}
  const log=globalThis.letterLog?.operation?.(cmd==='host'?'PEER_HOST':'PEER_FIND','web','verify');
  try{
   const draft=cmd==='host'?peer.check(documentNow(),true):undefined;
   const attached=roomPhotos(post,t=>{if(media===attached){transferLabel=t;redraw()}},receiveDraft,
    t=>{if(media===attached&&!closing){trouble(t||'照片传输中断，已保留本机稿。');stop(true)}});
   if(draft){
    template=peer.heading(draft);
    const scope=attached.notice(draft);
    if(!confirm('共享当前“'+template.split(' · ')[0]+'”的全部文字和表格？'+scope+'你将逐台确认加入的电脑。')){log?.cancel('declined');return}
    preparing=true;
   }
   clearLocal();media=attached;opening=log;
   try{localStorage.setItem(nameKey,name)}catch{}
   starting=true;trouble('');redraw();
   const command={cmd,name,media:true,dispatch:projectDocs.dispatch?.kind==='印发通知',dispatchPhotos:!!projectDocs.dispatch?.photos};
   if(!draft){log?.at('host');return send(command)}
   // A host stays in the same editor and bypasses the normal replacement
   // backup. Pin large originals before the first shared edit can replace them.
   let saved=false;
   log?.at('write');
   try{
    saved=photoDrafts.large(draft)?await photoDrafts.save(draft,draftShelf.title(draft),true):draftShelf.keep(draft,'共享前');
   }catch{}
   if(media!==attached||closing)return;
   if(!saved&&!confirm('未能在“最近草稿”保留共享前的版本。建议取消并先另存草稿。仍要共享吗？'))return reset();
   log?.at('host');
   try{await attached.host(command,draft)}catch(err){
    if(media!==attached||closing)return;
    closeOpening('failed');
    trouble(err.message||'共享准备失败，文稿保留在本机。');stop(true);
   }
  }catch(e){log?.fail();if(starting)reset();trouble(e.message||'请检查草稿中的内容和格式。')}
 }
 function stop(force){
  if(!running()||closing)return;
  if(!force&&joined){
   if(!confirm(unsettled()?'还有未同步的修改或冲突。退出时会尝试暂存本机内容，其他人可能看不到这些修改。继续退出吗？':
      current?.mode==='host'?'结束所有人的共享？本次修改记录将关闭，请各自核对暂存结果。':'退出协作并尝试暂存本机草稿？本次修改记录将关闭。'))return;
  }
  closeOpening(force?'failed':'cancel');
  // Cancelling a backup or local image digest has no child process to stop.
  if(!launched)return reset();
  saveLocal();media?.close();closing=true;redraw();send({cmd:'stop'});
 }
 function guard(message='协作期间请先保存本机草稿，再结束协作并切换文稿。'){
  if(applying||!running())return false;
  notify(message);return true;
 }
 let returnFocus=null;
 function dock(open){
  const desk=$('desk'),sheet=$('sheets').firstElementChild;
  const position=sheet&&desk.scrollTop/(sheet.offsetHeight+22);
  if(open&&!panel.contains(document.activeElement))returnFocus=document.activeElement;
  panel.hidden=!open;
  for(const b of [entry,bar])b.setAttribute('aria-expanded',String(open));
  document.documentElement.classList.toggle('peerOpen',open);
  requestAnimationFrame(()=>{
   if(document.body.classList.contains('reading')||pdfPosition)return;
   zoom();
   if(sheet?.isConnected&&position)desk.scrollTop=position*(sheet.offsetHeight+22);
  });
 }
 function toggle(open=panel.hidden){
  const inside=panel.contains(document.activeElement);
  dock(open);
  if(open){
   lastView='';draw();
   if(!running())person.focus();else hide.focus({preventScroll:true});
   if(showHistory)askHistory();
  }else if(inside){
   const target=returnFocus?.isConnected&&returnFocus.getClientRects().length&&returnFocus!==document.body?
    returnFocus:!bar.hidden?bar:entry.offsetWidth?entry:($('docBody').offsetWidth?$('docBody'):$('body'));
   target.focus({preventScroll:true});returnFocus=null;
  }
 }
 panel.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){e.stopPropagation();toggle(false)}});
 function redraw(){if(!drawing)drawing=requestAnimationFrame(draw)}
 function draw(){
  cancelAnimationFrame(drawing);drawing=0;
  const s=current,caption=summary();
  if(caption!==lastSummary){
   lastSummary=caption;
   entry.textContent=caption?'协作中':'同网协作';entry.title=caption||'同网协作';
  }
  bar.hidden=!caption;
  if(caption){
   const str=(s?.room&&s.mode!=='browse'?'房间 '+s.room+'　·　':'')+caption+(latest?'　｜　'+latest:'');
   if(bar.textContent!==str)bar.textContent=str;
   bar.title=str;bar.classList.toggle('warning',!!(s?.conflicts.length||invalid||s?.pending.length||!retry.hidden||disconnected()));
  }
  if(panel.hidden)return;
  setup.hidden=running();foot.hidden=!running();refresh.disabled=closing||starting||!!transferLabel&&!disconnected();leave.disabled=closing;
  if(!s){leave.textContent='取消';room.replaceChildren();activity.replaceChildren();title.textContent=caption||'同网协作';return}
  title.textContent=s.mode==='browse'?'附近的邀请':s.mode==='host'?'我发起的共享':'已选文稿';
  leave.textContent=s.mode==='host'?'结束共享':s.mode==='browse'?'停止查找':'退出协作';
  // Preserve keyboard focus and scrolling during routine transfer counters.
  const epoch=connection;
  const key=JSON.stringify([epoch,s.mode,s.phase,s.room,s.pending,s.people,s.rooms,s.choiceKey,s.dirty,showHistory,joined]);
  if(lastView===key){$('peerStats').textContent=peer.description(s);return}
  lastView=key;
  const nodes=[],stats=note(peer.description(s));stats.id='peerStats';
  if(s.room&&s.mode!=='browse')nodes.push(element('strong','房间 '+s.room,'peerCode'));
  for(const p of s.pending){
   const box=element('div','','peerVerify');
   box.append(element('b',peer.name(p.peer)),element('strong',p.code,'peerCode'),
    note('请与对方当面或通过熟悉的渠道核对数字和身份。显示名由本人填写。'),
    action('核对一致，允许',()=>send({cmd:'confirm',key:p.key,code:p.code}),'primary'),
    action('拒绝',()=>send({cmd:'deny',key:p.key})));
   nodes.push(box);
  }
  if(s.mode==='browse'){
   nodes.push(note(s.rooms.length?'请选择对方展示的房间号。':'正在查找邀请。请确保连接同一网络，允许本地网络权限，路由器未开启设备隔离。'));
   for(const r of s.rooms){
    nodes.push(action('加入房间 '+r.code,()=>{trouble('');send({cmd:'join',key:r.key})},'peerJoin'));
   }
  }else{
   if(disconnected()||!joined)nodes.push(note(peer.status(s)));
   if(disconnected()&&joined)nodes.push(note('请用“保存草稿”另存当前内容。'+(s.phase==='ended'?'退出协作后可继续单机编辑。':'重连后再核对同步结果。')));
   if(s.conflicts.length){
    nodes.push(note('请逐项核对。采用对方内容前会自动保留本机副本。'+(disconnected()?'请重连后再选择，离线时仍可另存草稿。':'全部核对后，未同步的修改将一起提交。')));
    s.conflicts.forEach((c,i)=>{
     const box=element('div','','peerVerify');
     box.append(element('b',(i+1)+' / '+s.conflicts.length+'　'+c.field),note('我的内容　'+c.local),note('对方内容　'+c.remote));
     const resolve=choice=>epoch===connection&&decide(s,peer.decision(s,i,choice),'将“'+c.field+'”采用'+(choice==='local'?'本机':'对方')+'内容？');
     box.append(action('保留我的',()=>resolve('local')),action('采用对方的',()=>resolve('remote')));
     nodes.push(box);
    });
   }
   nodes.push(element('h3','本次参与者'));
   for(const p of s.people){
    const row=element('div','','peerRow');
    row.append(element('span',peer.member(p,s.self.id)));
    if(s.mode==='host'&&p.id!==s.self.id)row.append(action('移出',()=>{
      if(confirm('移出 '+peer.name(p)+' 并禁止这台电脑重新加入本次共享？'))send({cmd:'remove',key:p.id});
    },'link peerDanger'));
    nodes.push(row);
   }
   if(joined)nodes.push(action(showHistory?'收起修改记录':'查看修改记录',()=>{
    showHistory=!showHistory;if(showHistory)askHistory();else clearHistory();redraw();drawHistory();
   },'link peerHistory'));
  }
  room.replaceChildren(...nodes,stats);drawHistory();
 }
 // Match each native reply to one panel request. A drop and reconnect
 // can return to the same room and revision with different pending edits.
 function clearHistory(){
  clearTimeout(historyTimer);historyTimer=0;
  historyKey='';historyReady=false;entries=[];
 }
 function askHistory(){
  clearHistory();drawHistory();
  if(!current||!joined||!showHistory||panel.hidden||closing||disconnected())return;
  historyKey=String(++historyID);
  send({cmd:'history',key:historyKey});
 }
 function readHistory(e){
  if(!historyKey||historyKey!==e.key||!current||e.rev!==current.rev||disconnected())return;
  historyKey='';
  let before=e.rev+1;
  for(const item of e.entries){
   if(!item.token||item.own!==(item.actor.id===current.self.id)||
      !Number.isSafeInteger(item.first)||!Number.isSafeInteger(item.last)||
      item.first<1||item.first>item.last||item.last>=before)return trouble('修改记录与当前版本不符，请重新查看。');
   before=item.first;
  }
  entries=e.entries;historyReady=true;drawHistory();
 }
 function drawHistory(){
  if(!showHistory||panel.hidden){activity.replaceChildren();return}
  if(!historyReady){
   activity.replaceChildren(note(disconnected()?'重连后会重新读取修改记录。':'正在读取当前版本的修改记录…'));return;
  }
  const records=entries;
  const list=[note(entries.length?'近期修改摘要 · 连续输入会合并。恢复只作用于自己改过且未被覆盖的内容。':'还没有已确认的修改。')];
  if(entries.length)list.push(action('另存修改摘要',()=>{
   if(records!==entries)return;
   const text=peer.summary(records);
   download(new Blob(['\uFEFF',text],{type:'text/plain;charset=utf-8'}),'同网协作修改摘要-'+letterTools.today()+'.txt');
  },'link'));
  for(const e of entries){
   const row=element('article');
   row.append(element('b',peer.name(e.actor)+'　'+e.time+peer.revision(e)));
   for(const c of e.changes)row.append(element('p',peer.compact(c)));
   if(e.count>e.changes.length)row.append(note('另有 '+(e.count-e.changes.length)+' 处修改'));
   if(e.own)row.append(action('恢复这次修改前的内容',()=>{
    if(records!==entries||closing||disconnected()||unsettled())return trouble('请先等连接和同步完成并核对最新记录。');
    return decide(current,{cmd:'restore',key:e.token,rev:current.rev},'将这次修改恢复到修改前的内容，并同步给所有参与者？');
   },'link'));
   list.push(row);
  }
  activity.replaceChildren(...list);
 }
 // The working slot may be overwritten immediately after a conflict choice.
 // Save a separate version before asking the helper to replace visible text.
 async function decide(s,command,question){
  const owner=media,view=seen,unchanged=editorVersion(),records=entries;
  const restore=command.cmd==='restore',replace=restore||command.choice==='remote';
  const valid=()=>s&&joined&&owner===media&&current&&!closing&&!disconnected()&&!preparing&&
   !media.busy&&!pendingEdit&&!ime&&!deferred&&!printing()&&s.serial===serial&&current.serial===serial&&
   view===seen&&unchanged()&&s.rev===current.rev&&s.room===current.room&&
   s.choiceKey===current.choiceKey&&(!restore||records===entries&&!current.dirty&&!current.conflicts.length);
  if(protecting)return trouble('正在保留本机副本，请稍候。');
  if(!valid())return trouble('请等连接和本机输入同步后，重新核对内容。');
  if(!confirm(question+(replace?'操作前会在“最近草稿”保留本机副本。':'')))return;
  if(!valid())return trouble('文稿或连接已变化，请重新核对。');
  if(replace){
   const job=protecting={connection};redraw();
   let saved=false;
   try{
    const d=peer.match(documentNow(),template);
    media.verify(d);
    saved=photoDrafts.large(d)?await photoDrafts.save(d,draftShelf.title(d),true):
     draftShelf.keep(d,restore?'恢复修改前':'采用对方前');
   }catch{}
   if(job!==protecting)return;
   protecting=null;redraw();
   if(closing)return;
   if(!saved)return trouble('未能在“最近草稿”保留本机副本，未替换内容。请先另存草稿，再检查可用空间。');
   if(job.connection!==connection||!valid())return trouble('文稿或连接已变化，副本已保留，未替换内容。请重新核对。');
  }
  trouble('');send(command);
 }
 function changed(){
  if(localWrite)clearLocal();
  if(applying||closing)return;
  if(preparing){pendingEdit=true;return}
  if(!joined)return;
  pendingEdit=true;clearTimeout(sendTimer);
  if(!ime)sendTimer=setTimeout(flush,100);
  redraw();
 }
 function flush(){
  if(!pendingEdit||ime||!joined||closing)return;
  try{
   const draft=peer.match(media.wire(documentNow()),template);
   if(invalid){invalid='';trouble('')}
   pendingEdit=false;deferred=null;
   const command=stream.packet(draft,seen,serial+1,current?.serial);
   serial++;send(command);
  }catch(e){
   const reason=e.message||'当前填写内容暂时无法同步，请检查草稿。';
   if(reason!==invalid){invalid=reason;trouble(reason)}
  }
  redraw();
 }
 function accept(d){
  if(!ready(true)||!confirm('打开对方共享的“'+(d.kind||'工作联系函')+'”并在本机暂存？当前文稿不会发送。可取消并先保存本机草稿。'))return false;
  if(d.format===projectDocs.format)return projectUI.choose(d.kind,d);
  // A startup in another document leaves the letter's large working slot
  // unloaded. The hidden form cannot stand in for that older photo draft.
  if(projectUI.active&&!revision&&photoDrafts.active('工作联系函')&&
     !confirm('本机还有一份尚未打开的带图联系函。新的带图暂存会替换它。需要保留请先取消，从“最近草稿”另存旧稿。仍要打开共享文稿吗？'))return false;
  if(!draftShelf.before(getDraft(),d)||!projectUI.choose('工作联系函'))return false;
  restore(d);revision++;remember();return true;
 }
 function applyEdit(d){
  const form=document.querySelector('.editor'),desk=$('desk'),a=document.activeElement;
  const key=a?.id,field=a?.closest('.editor')&&a.matches('textarea,input,select');
  const saved=field&&[a.value,a.selectionStart,a.selectionEnd,a.selectionDirection,a.scrollTop,a.scrollLeft];
  const index=field&&!key?[...form.querySelectorAll('textarea,input,select')].indexOf(a):-1;
  const scroll=[form.scrollTop,desk.scrollTop,desk.scrollLeft];
  if(projectUI.active)projectUI.receiveEdit(d);else receiveLetterEdit(d);
  const el=field&&(a.isConnected?a:key?$(key):form.querySelectorAll('textarea,input,select')[index]);
  if(el&&el.tagName===a.tagName&&el.type===a.type){
   if(el!==a)el.focus({preventScroll:true});
   if(saved[1]!=null&&(el!==a||saved[0]!==el.value)){
    const [start,end]=peer.move(saved[0],el.value,saved[1],saved[2]);
    el.setSelectionRange(start,end,saved[3]);el.scrollTop=saved[4];el.scrollLeft=saved[5];
   }
  }
  form.scrollTop=scroll[0];desk.scrollTop=scroll[1];desk.scrollLeft=scroll[2];
 }
 // Go may reorder object keys. Array order and explicit empty values matter.
 function sameView(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&sameView(a[k],b[k]));
 }
 function receiveDraft(e){
  if(e.serial!==serial||closing)return;
  if(ime||pendingEdit||printing()){
   deferred=e;clearTimeout(showTimer);
   if(!ime&&!pendingEdit)showTimer=setTimeout(resume,120);
   return;
  }
  applying=true;
  try{
   const d=media.unpack(e.draft);
   if(joined){
    peer.match(d,template);
    const local=peer.match(documentNow(),template);
    media.verify(local);
    // A fresh delivery needs a receipt, but reapplying an identical view
    // would invalidate the outstanding save or erase its retry state.
    const tracked=localWrite?.current();
    if(!tracked||!sameView(peer.check(local,true),d)){
     const outstanding=tracked&&!localNote.hidden;
     applyEdit(d);
     if(outstanding)saveLocal(); // bind verification to the new editor stamp
    }
   }else{
    if(!accept(d))return stop(true);
    template=peer.heading(d);joined=true;
   }
   stream.reset();seen=e.seen;send({cmd:'seen',seen,serial});redraw();
  }catch(err){
   trouble(err.message||'对方的文稿无法核验。当前内容已保留。');stop(true);
  }finally{applying=false}
 }
 function resume(){const e=deferred;deferred=null;if(e)receiveDraft(e)}
 function receive(line){
  if(!running())return;
  if(!line){
   closeOpening(closing?'cancel':'failed');
   if(!closing&&!messages.textContent)trouble('协作已结束，当前文稿仍在编辑器中。');
   reset();return;
  }
  if(closing)return;
  try{
   const e=JSON.parse(line);
   if(e.event==='chunk'){media.chunk(e);return}
   if(e.event==='draft'){
    if(e.serial!==serial||media.busy)return;
    // A reconnect or a conflict choice can redisplay the same revision.
    // Only the helper's local delivery order distinguishes these views.
    if(e.delivery!==undefined){
     if(!Number.isSafeInteger(e.delivery)||e.delivery<=lastDelivery)return;
     lastDelivery=e.delivery;
    }else if(lastDelivery||seen===e.seen)return;
    if(!joined&&!preparing&&media.receive(e))return;
    receiveDraft(e);return;
   }
   if(e.event==='status'){
    // Within one room the helper never rolls either counter back. An
    // older status must not discard a newer history request or conflict.
    if(joined&&current&&e.room===current.room&&e.self.id===current.self.id&&
       (e.rev<current.rev||e.serial<current.serial))return;
    if(e.conflicts.length&&!current?.conflicts.length)globalThis.letterLog?.add('PEER',{count:e.conflicts.length});
    if(!e.conflicts.length&&current?.conflicts.length)globalThis.letterLog?.add('RESOLVE');
    const alert=(e.pending.length&&!current?.pending.length)||(e.conflicts.length&&!current?.conflicts.length);
    const wasOffline=disconnected(),previous=current;
    starting=false;current=e;
    closeOpening('ready');
    if(!wasOffline&&disconnected()){connection++;saveLocal()}
    if(previous&&(wasOffline!==disconnected()||previous.rev!==e.rev||previous.room!==e.room)){
     clearHistory();
     if(disconnected()||previous.room!==e.room)latest='';
     if(showHistory&&!panel.hidden){
      drawHistory();
      if(wasOffline)askHistory();
      else if(!disconnected())historyTimer=setTimeout(askHistory,200);
     }
    }
    if(preparing&&e.mode==='host'){
     preparing=false;joined=true;
     if(pendingEdit)changed();
    }
    media.status(e);
    if(alert&&panel.hidden){
     dock(true);lastView='';
    }
    redraw();
   }else if(e.event==='change'){
    const item=e.entry,c=item.changes[0];
    if(!item.own&&c)latest=peer.name(item.actor)+' 修改了'+c.name;
    redraw();
    if(showHistory&&!panel.hidden&&!historyTimer)historyTimer=setTimeout(askHistory,200);
   }else if(e.event==='history')readHistory(e);
   else if(e.event==='error'){closeOpening('failed');trouble(e.message)}
   else if(e.event==='closed'){closing=true;redraw()}
  }catch(_){trouble('无法读取协作消息，已停止共享。');stop(true)}
 }
 // Send a field label, never the current input, an imported filename, or
 // arbitrary text next to the control. The network helper filters labels.
 function focus(){
  if(!joined||closing||applying)return;
  const a=document.activeElement;
  let field='';
  if(a?.closest('#entry,#docEditor')&&a.matches('input,select,textarea')){
   const k=a.dataset.doc||a.id;
   const named={subject:'主题',title:'标题',body:'正文',to:'收文单位',date:'日期',signDate:'落款日期',closing:'结语',
    dept:'部门',org:'署名',issuer:'署名',seq:'文件编号',number:'文件编号',contact:'联系人',attendees:'参会人员'};
   const label=a.closest('label')?.querySelector(':scope > span:first-child');
   const safe=label?.childNodes[0]?.nodeType===3?label.childNodes[0].textContent.trim():'';
   field=Object.prototype.hasOwnProperty.call(named,k)?named[k]:/^[\u4e00-\u9fa5、（） 0-9]{1,20}$/.test(safe)?safe:'表单';
  }
  if(field!==lastField){lastField=field;send({cmd:'focus',field})}
 }
 function scheduleFocus(){if(joined&&!applying){clearTimeout(focusTimer);focusTimer=setTimeout(focus,80)}}
 document.addEventListener('focusin',scheduleFocus);document.addEventListener('focusout',scheduleFocus);
 window.addEventListener('blur',()=>{if(joined&&!closing&&lastField){clearTimeout(focusTimer);lastField='';send({cmd:'focus',field:''})}});
 window.addEventListener('focus',scheduleFocus);
 document.addEventListener('compositionstart',e=>{
  if(e.target.closest('.editor')){ime=e.target;imeSequence++}
 },true);
 function finishComposition(e){
  if(ime!==e.target)return;
  // If a field blurs without compositionend, the preview guard restores
  // its original text during focusout. Only release this field afterwards.
  const sequence=++imeSequence;
  // Document capture runs before the form schedules its commit repair.
  // Defer past that task even when native listeners have separate microtask
  // checkpoints. Reset and a new composition invalidate this completion.
  // A transport disconnect alone does not end the editor session.
  setTimeout(()=>setTimeout(()=>{
   if(sequence!==imeSequence)return;
   ime=null;
   if(pendingEdit)changed();else if(deferred)resume();
  },0),0);
 }
 document.addEventListener('compositionend',finishComposition,true);
 document.addEventListener('focusout',finishComposition,true);
 document.addEventListener('click',e=>{
  if(!running()||applying)return;
  const b=e.target.closest('button');
  if(!b)return;
  if(b.matches('#materials button,#wfPhotos button,#wfAddPic')){
   notify('协作中照片与点位已锁定。可以修改说明和整改要求，结束协作后可调整照片。');
  }else if(b.matches('#dailyReadLedger')){
   notify('请先结束协作，再从完整问题台账汇总。协作中仍可逐项填写。');
  }else if(b.matches('#export,#printPdf,#blankForm')){
   if(!joined&&(current?.mode==='guest'||media?.busy||deferred))notify('共享文稿尚未打开，请等待接收和核验完成。当前显示的仍是本机文稿。');
   else if(joined&&disconnected())notify('协作已断开。请先重连核对，或退出协作后导出本机文稿。');
   else if((joined||preparing)&&(closing||unsettled()))notify('请等待同步完成或先处理冲突。仍可保存本机草稿。');
   else return;
  }else if(!b.matches('#fresh,#open,#importWord,#shelfButton,#filingButton,#dailyNext,#dailyContinue,#dailyRoll,#wfFresh,#anotherRequest,#nextIssue,#teamAnother,#teamToReport')||!guard())return;
  e.preventDefault();e.stopImmediatePropagation();
 },true);
 return {changed,guard,receive,summary};
})();
