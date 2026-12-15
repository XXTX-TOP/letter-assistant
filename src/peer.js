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
 heading.append(title,hide);section.append(messages,setup,room,activity);panel.append(heading,section,foot);
 $('desk').before(bar);$('desk').after(panel);
 bar.setAttribute('aria-controls','peerPanel');bar.setAttribute('aria-expanded','false');
 const person=element('input'),label=element('label','我的显示名');
 person.id='peerName';label.htmlFor=person.id;person.autocomplete='off';person.maxLength=24;person.placeholder='填入同事认识的姓名';
 const nameKey='letter.peer.alias.1',findKey='letter.peer.find.1';
 const autoFind=element('input'),findLabel=element('label','','peerAuto');
 autoFind.type='checkbox';autoFind.id='peerAutoFind';
 findLabel.append(autoFind,document.createTextNode('下次打开协作面板时自动查找邀请'));
 try{person.value=localStorage.getItem(nameKey)||'';autoFind.checked=localStorage.getItem(findKey)==='1'}catch{}
 autoFind.onchange=()=>{
  try{localStorage.setItem(findKey,autoFind.checked?'1':'0')}catch{trouble('自动查找偏好仅本次有效。')}
 };
 const note=t=>element('p',t,'peerSub');
 const share=action('共享当前文稿',()=>start('host'),'primary'),browse=action('查找同网邀请',()=>start('browse'));
 share.id='peerHost';browse.id='peerBrowse';
 const networkHelp=note(''),networks=element('fieldset','','peerNetworks');
 networkHelp.id='peerNetworkHelp';networks.append(element('legend','连接方式'));
 function option(id,text){
  const radio=element('input'),choice=element('label','','peerAuto');
  radio.id=id;radio.type='radio';radio.name='peerNetwork';radio.onchange=networkMode;
  radio.setAttribute('aria-describedby',networkHelp.id);
  choice.append(radio,document.createTextNode(text));networks.append(choice);return radio;
 }
 const lan=option('peerLAN','局域网'),internet=option('peerInternet','跨网直连（内置）'),overlay=option('peerOverlay','已有 Tailscale');
 function networkMode(){
  browse.textContent=internet.checked?'粘贴直连邀请':overlay.checked?'粘贴跨网邀请':'查找同网邀请';
  findLabel.hidden=!lan.checked;
  networkHelp.textContent=internet.checked?
   '双方只需本软件。生成邀请或回码时，向 Cloudflare STUN 查询公网地址，文稿不经过该服务。部分网络无法直连。':
   overlay.checked?'双方需已连接获准的 Tailscale 网络。仅凭邀请加入，不在局域网广播。':
   '默认使用局域网，自动查找附近房间。找不到时可粘贴邀请。';
 }
 lan.checked=true;networkMode();
 setup.append(label,person,networks,networkHelp,
              share,browse,findLabel,note('请使用相同版本。Mac 与 Windows 可合写文字和表格，带图协作仅限支持照片的 Mac。加入者可以在本机保留副本。'));
 // A stable container keeps focus, selection and unsubmitted text while
 // incoming beacons update the nearby room list. Never read the clipboard.
 const invitation=element('div','','peerInvitation'),inviteLabel=element('label'),inviteRow=element('div','','peerRow');
 const code=element('input'),inviteHint=note(''),direct=action('申请加入',useInvite);
 code.type='text';code.id='peerInvite';code.autocomplete='off';code.spellcheck=false;code.maxLength=160;
 code.setAttribute('autocapitalize','off');code.setAttribute('autocorrect','off');
 code.placeholder='粘贴完整邀请（LA2-…）';direct.id='peerDirect';inviteLabel.htmlFor=code.id;
 code.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!direct.disabled)useInvite()}};
 code.oninput=()=>{if(!code.readOnly)direct.disabled=joining||closing||current?.phase==='connecting'||!code.value.trim()};
 const replyRow=element('div','','peerRow'),outgoing=element('input'),copyCode=action('',()=>copyInvite(outgoing));
 outgoing.id='peerExchange';outgoing.readOnly=true;outgoing.autocomplete='off';outgoing.spellcheck=false;
 copyCode.id='peerCopyExchange';replyRow.hidden=true;replyRow.append(outgoing,copyCode);
 invitation.hidden=true;inviteRow.append(code,direct);invitation.append(replyRow,inviteLabel,inviteRow,inviteHint);room.before(invitation);
 let inviteMode='';
 function clearInvite(){
  inviteMode='';code.value=outgoing.value='';invitation.hidden=replyRow.hidden=true;inviteHint.textContent='';
 }
 function renderInvite(s){
  const a=peer.access(s);
  refresh.hidden=!!s.internet&&!a.renew;
  refresh.textContent=s.internet?a.renew:'刷新网络';
  refresh.disabled=refresh.disabled||!!s.internet&&joining;
  if(s.internet){
   if(!a.hint)return clearInvite();
   const mode='direct-'+s.mode+'-'+(s.exchange||s.phase);
   if(inviteMode!==mode||outgoing.value!==a.out){
    inviteMode=mode;code.readOnly=false;code.value='';code.maxLength=256;
    inviteLabel.hidden=inviteRow.hidden=!a.input;
    inviteLabel.textContent=s.mode==='host'?'收到回码后':s.phase==='offline'?'重连原房间':'通过直连邀请加入';
    code.placeholder=a.input;direct.textContent=a.submit;inviteHint.textContent=a.hint;
    replyRow.hidden=!a.out;outgoing.value=a.out;copyCode.textContent=a.copy;
    outgoing.setAttribute('aria-label',s.mode==='host'?'本次直连邀请':'发给对方的回码');
   }
   direct.disabled=joining||closing||!a.input||!code.value.trim();
   copyCode.disabled=closing||!a.out;invitation.hidden=false;return;
  }
  replyRow.hidden=true;outgoing.value='';inviteLabel.hidden=inviteRow.hidden=false;
  code.maxLength=160;code.placeholder='粘贴完整邀请（LA2-…）';
  const publish=s.mode==='host'&&!!s.invite;
  const resume=s.mode==='guest'&&['offline','connecting'].includes(s.phase)&&joined;
  if(!publish&&s.mode!=='browse'&&!resume)return clearInvite();
  const mode=publish?'share':resume?'resume':'join';
  if(inviteMode!==mode||publish&&code.value!==s.invite){
   inviteMode=mode;code.readOnly=publish;code.value=publish?s.invite:'';
   direct.textContent=publish?'复制邀请':resume?'重新连接':'申请加入';
   inviteLabel.textContent=publish?'分享本次邀请':resume?'使用原房间的新邀请重连':'通过邀请加入';
   inviteHint.textContent=publish?'邀请含连接地址，请私发给同事。结束共享后失效。':
    s.overlay?'请向发起人索取跨网邀请，双方核对后才能看到文稿。':'可直接粘贴同一网段内的邀请。';
  }
  direct.disabled=joining||closing||s.phase==='connecting'||!code.value.trim();
  invitation.hidden=false;
 }
 async function copyInvite(field){
  const value=field.value;
  if(!current||closing||!value||value!==(field===code?current.invite:current.exchangeCode))return;
  field.focus();field.select();
  let copied=false;
  try{copied=document.execCommand('copy')}catch{}
  if(!copied&&navigator.clipboard?.writeText){
   try{await navigator.clipboard.writeText(value);copied=true}catch{}
  }
  if(current&&field.value===value)inviteHint.textContent=copied?
   current.internet?'已复制。'+peer.access(current).hint:'已复制，仅发给要加入的同事，结束共享后失效。':
   '已选中，请按 ⌘C 复制。';
 }
 function useInvite(){
  if(!current||joining||closing||invitation.hidden||inviteRow.hidden)return;
  const value=code.value.trim();
  if(!current.internet&&current.mode==='host')return copyInvite(code);
  if(value&&(current.internet?!!peer.access(current).input:
       current.mode==='browse'||current.mode==='guest'&&current.phase==='offline'&&joined)){
   joining=true;trouble('');redraw();send({cmd:'direct',code:value});
  }
 }
 const refresh=action('刷新网络',()=>{trouble('');send({cmd:'refresh'})},'link');
 const leave=action('结束共享',()=>stop(false),'peerDanger');leave.id='peerLeave';
 foot.append(refresh,leave);foot.hidden=true;
 let media=null,transferLabel='',preparing=false,launched=false,protecting=null;
 let current=null,joined=false,starting=false,closing=false,applying=false,ime=false,serial=0,seen='',template='';
 let pendingEdit=false,sendTimer,focusTimer,lastField='',deferred=null,showTimer,showHistory=false,historyTimer,entries=[];
 let drawing=0,lastSummary='',lastView='',latest='',invalid='',historyPerson='',joining=false;
 const stream=peer.editStream();
 const documentNow=()=>projectUI.active?projectUI.get():getDraft();
 const running=()=>!!current||starting||closing;
 const printing=()=>filing.printing||!!pdfPosition||document.body.classList.contains('preparingPrint')||$('export').disabled||$('printPdf').disabled||$('blankForm').disabled;
 const disconnected=()=>current?.phase==='offline'||current?.phase==='ended'||
  joined&&current?.mode==='guest'&&['connecting','waiting'].includes(current.phase);
 const unsent=()=>pendingEdit||serial>(current?.serial||0);
 const unsettled=()=>preparing||protecting||media?.busy||ime||unsent()||current?.dirty||current?.conflicts.length||deferred;
 function summary(){
  if(closing)return '正在退出协作';
  if(transferLabel)return transferLabel;
  if(protecting&&!protecting.stale)return '正在保留本机副本';
  if(starting)return '正在连接';
  if(!current)return '';
  if(disconnected())return peer.status(unsent()?{...current,dirty:true}:current);
  return invalid?'请检查填写内容':unsent()?'正在同步':peer.status(current);
 }
 function trouble(t){
  messages.textContent=t;messages.hidden=!t;
  if(t&&panel.hidden)notify(t);
 }
 // End of a room can precede the editor's debounced autosave, even when
 // the helper has already shut down. Keep the visible draft in its own slot.
 function saveLocal(){
  if(!joined)return;
  try{
   if(projectUI.active){if(projectUI.flush()||photoDrafts.busy)return}
   else{remember();if(savedRevision===revision||photoDrafts.busy)return}
  }catch{}
  trouble('本机暂存失败，请用“保存草稿”另存当前内容。');
 }
 function reset(){
  saveLocal();clearInvite();lan.checked=true;networkMode();
  clearTimeout(sendTimer);clearTimeout(showTimer);clearTimeout(historyTimer);historyTimer=0;clearTimeout(focusTimer);
  media?.close();media=null;protecting=null;transferLabel='';preparing=launched=false;
  current=deferred=null;pendingEdit=joined=closing=starting=showHistory=joining=false;historyPerson='';
  stream.reset();serial=0;latest=template=lastView=invalid=seen=lastField='';entries=[];redraw();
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
  trouble(e.message||'协作通道异常，请先保存本机草稿。');
  if(cmd==='host'||cmd==='browse'||cmd==='stop')reset();
  else stop(true);
 }
 // Text goes to the bounded shelf. A large draft needs a separate, pinned
 // record: its working slot will be overwritten by the next autosave.
 async function preserve(d,reason){
  try{return photoDrafts.large(d)?await photoDrafts.save(d,draftShelf.title(d),true):draftShelf.keep(d,reason)}
  catch{return false}
 }
 async function decide(s,command,question){
  const owner=media,view=seen,stamp=projectUI.stamp,version=revision;
  const restore=command.cmd==='restore',replace=restore||command.choice==='remote';
  const valid=()=>s&&joined&&owner===media&&current&&!closing&&!disconnected()&&!preparing&&
   !media.busy&&!pendingEdit&&!ime&&!deferred&&!printing()&&s.serial===serial&&current.serial===serial&&
   view===seen&&stamp===projectUI.stamp&&version===revision&&s.rev===current.rev&&
   s.choiceKey===current.choiceKey&&(!restore||!current.dirty&&!current.conflicts.length);
  if(protecting)return trouble('正在保留本机副本，请稍候。');
  if(!valid())return trouble('请等连接和本机输入同步后，重新核对内容。');
  if(!confirm(question+(replace?'操作前会在“最近草稿”保留本机副本。':'')))return;
  if(!valid())return trouble('文稿或连接已变化，请重新核对。');
  if(replace){
   const job=protecting={stale:false};redraw();
   let saved=false;
   try{
    const d=peer.match(documentNow(),template);
    owner.verify(d);
    saved=await preserve(d,restore?'恢复修改前':'采用对方前');
   }catch{}
   if(job!==protecting)return;
   protecting=null;redraw();
   if(closing)return;
   if(!saved)return trouble('未能在“最近草稿”保留本机副本，未替换内容。请先另存草稿，再检查可用空间。');
   if(job.stale||!valid())return trouble('文稿或连接已变化，副本已保留，未替换内容。请重新核对。');
  }
  trouble('');send(command);
 }
 async function start(cmd){
  if(running()||document.body.classList.contains('reading')||!ready()||printing())return;
  if(wordSession.busy)return trouble('正在处理原稿，请完成后再开始协作。');
  const name=person.value.trim();if(!name){person.focus();return trouble('请填写本次协作使用的显示名。')}
  try{
   const draft=cmd==='host'?peer.check(documentNow(),true):undefined;
   const attached=roomPhotos(post,t=>{if(media===attached){transferLabel=t;redraw()}},receiveDraft,
    t=>{if(media===attached&&!closing){trouble(t||'照片传输中断，已保留本机稿。');stop(true)}});
   if(draft){
    template=peer.heading(draft);
    const scope=attached.notice(draft);
    if(!confirm('共享当前“'+template.split(' · ')[0]+'”的全部文字和表格？'+scope+'你将逐台确认加入的电脑。'))return;
    preparing=true;
   }
   media=attached;
   try{localStorage.setItem(nameKey,name)}catch{}
   starting=true;trouble('');redraw();
   const command=internet.checked?{cmd,internet:true,directName:name,media:true}:{cmd,name,media:true};
   if(overlay.checked)command.overlay=true;
   if(!draft)return send(command);
   // A host stays in the same editor and bypasses the normal replacement
   // backup. Pin large originals before the first shared edit can replace them.
   const saved=await preserve(draft,'共享前');
   if(media!==attached||closing)return;
   if(!saved&&!confirm('未能在“最近草稿”保留共享前的版本。建议取消并先另存草稿。仍要共享吗？'))return reset();
   try{await attached.host(command,draft)}catch(err){
    if(media!==attached||closing)return;
    trouble(err.message||'共享准备失败，文稿保留在本机。');stop(true);
   }
  }catch(e){if(starting)reset();trouble(e.message||'请检查草稿中的内容和格式。')}
 }
 function stop(force){
  if(!running()||closing)return;
  if(!force&&joined){
   const waiting=current?.mode==='host'?peer.delivery(current).pending:0;
   if(!confirm(unsettled()?'还有未同步的修改或冲突。退出会保留当前本机内容，其他人可能看不到这些修改。继续退出吗？':
      waiting?'还有 '+waiting+' 台在线电脑未确认应用第 '+current.rev+' 版。建议继续等待并请同事各自保存。仍要结束共享吗？':
      current?.mode==='host'?'结束所有人的共享？本次修改记录将关闭，各自保留本机草稿。':'退出协作并保留本机草稿？本次修改记录将关闭。'))return;
  }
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
   if(!running()&&lan.checked&&autoFind.checked&&person.value.trim())start('browse');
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
   bar.title=str;bar.classList.toggle('warning',!!(s?.conflicts.length||invalid||s?.pending.length||disconnected()));
  }
  if(panel.hidden)return;
  setup.hidden=running();foot.hidden=!running();refresh.disabled=closing||starting||!!transferLabel&&!disconnected();leave.disabled=closing;
  if(!s){clearInvite();refresh.hidden=true;leave.textContent='取消';room.replaceChildren();activity.replaceChildren();title.textContent=caption||'同网协作';return}
  title.textContent=s.internet?'跨网直连 · '+(s.mode==='host'?'发起共享':'加入共享'):(s.overlay?'Tailscale · ':'')+(s.mode==='browse'?(s.overlay?'跨网加入':'附近的邀请'):s.mode==='host'?'我发起的共享':'已选文稿');
  renderInvite(s);
  leave.textContent=s.mode==='host'?'结束共享':s.mode==='browse'?(s.internet?'取消':'停止查找'):'退出协作';
  // Preserve keyboard focus and scrolling during routine transfer counters.
  const key=JSON.stringify([s.mode,s.phase,s.room,s.inviteOnly,s.pending,s.people.map(p=>[p.id,p.name,p.host,p.field]),s.rooms,s.choiceKey,s.dirty,showHistory,joined,joining]);
  if(lastView===key){updateReceipts(s);return}
  lastView=key;
  const nodes=[],stats=note('');stats.id='peerStats';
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
   if(!s.internet&&!s.overlay)nodes.push(note(s.inviteOnly?'当前网卡无法自动发现房间，请粘贴邀请加入。':s.rooms.length?'请选择对方展示的房间号。':'正在查找附近房间。若一直未显示，请向发起人索取邀请。'));
   for(const r of s.rooms){
    const join=action('加入房间 '+r.code,()=>{
     if(joining||closing||current?.mode!=='browse')return;
     trouble('');joining=true;redraw();send({cmd:'join',key:r.key});
    },'peerJoin');
    join.disabled=joining;nodes.push(join);
   }
  }else{
   if(disconnected()||!joined)nodes.push(note(peer.status(s)));
   if(disconnected()&&joined)nodes.push(note('请用“保存草稿”另存当前内容。'+(s.phase==='ended'?'退出协作后可继续单机编辑。':'重连后再核对同步结果。')));
   if(s.conflicts.length){
    nodes.push(note('请逐项核对。采用对方内容前会自动保留本机副本。'+(disconnected()?'请重连后再选择，离线时仍可另存草稿。':'全部核对后，未同步的修改将一起提交。')));
    s.conflicts.forEach((c,i)=>{
     const box=element('div','','peerVerify');
     box.append(element('b',(i+1)+' / '+s.conflicts.length+'　'+c.field),note('我的内容　'+c.local),note('对方内容　'+c.remote));
     const resolve=choice=>decide(s,peer.decision(s,i,choice),'将“'+c.field+'”采用'+(choice==='local'?'本机':'对方')+'内容？');
     box.append(action('保留我的',()=>resolve('local')),action('采用对方的',()=>resolve('remote')));
     nodes.push(box);
    });
   }
   nodes.push(element('h3','本次参与者'));
   for(const [index,p] of s.people.entries()){
    const row=element('div','','peerRow peerMember'),details=element('div');
    const status=element('small','','peerReceipt');status.dataset.index=index;
    details.append(element('span',peer.member({...p,field:''},s.self.id)),status);
    if(p.field){
     if(joined&&p.id!==s.self.id&&p.field!=='表单'&&targetField(p.field)){
      const jump=action('正在填写'+p.field+'  ↗',()=>locate(p.field),'link peerJump');
      jump.title='在表单中定位'+p.field;details.append(jump);
     }else details.append(element('small','正在填写'+p.field,'peerFocus'));
    }
    row.append(details);
    if(s.mode==='host'&&p.id!==s.self.id)row.append(action('移出',()=>{
      if(confirm('移出 '+peer.name(p)+' 并禁止这台电脑重新加入本次共享？'))send({cmd:'remove',key:p.id});
    },'link peerDanger'));
    nodes.push(row);
   }
   if(s.people.length>1)nodes.push(note(peer.receiptNote));
   if(joined)nodes.push(action(showHistory?'收起修改记录':'查看修改记录',()=>{
    showHistory=!showHistory;if(showHistory)askHistory();redraw();drawHistory();
   },'link peerHistory'));
  }
  room.replaceChildren(...nodes,stats);updateReceipts(s);drawHistory();
 }
 function updateReceipts(s){
  const hold=!!unsettled(),stats=$('peerStats'),text=peer.description(s,hold);
  if(stats.textContent!==text)stats.textContent=text;
  for(const node of room.querySelectorAll('.peerReceipt')){
   const p=s.people[node.dataset.index];
   const label=disconnected()?'连接已断开':p.id===s.self.id&&hold?'等待同步':peer.receipt(p,s.rev,hold);
   if(node.textContent!==label)node.textContent=label;
   node.classList.toggle('confirmed',!!s.rev&&p.applied===s.rev&&!disconnected()&&!hold);
  }
 }
 function askHistory(){
  clearTimeout(historyTimer);historyTimer=0;
  if(current&&showHistory&&!panel.hidden)send({cmd:'history'});
 }
 function drawHistory(){
  if(!showHistory||panel.hidden){activity.replaceChildren();return}
  const list=[note(entries.length?'近期修改摘要 · 连续输入会合并。恢复只作用于自己改过且未被覆盖的内容。':'还没有已确认的修改。')];
  const writers=new Map(entries.map(e=>[e.actor.id,peer.name(e.actor)]));
  if(!writers.has(historyPerson))historyPerson='';
  if(writers.size>1){
   const select=element('select');select.id='peerAuthor';select.setAttribute('aria-label','按修改人筛选');
   select.add(new Option('所有修改人',''));
   for(const [id,label] of writers)select.add(new Option(label,id));
   select.value=historyPerson;
   select.onchange=()=>{historyPerson=select.value;drawHistory()};
   list.push(select);
  }
  const visible=historyPerson?entries.filter(e=>e.actor.id===historyPerson):entries;
  if(visible.length)list.push(action(historyPerson?'另存所选人员的修改摘要':'另存修改摘要',()=>{
   const text=peer.summary(visible);
   download(new Blob(['\uFEFF',text],{type:'text/plain;charset=utf-8'}),'同网协作修改摘要-'+letterTools.today()+'.txt');
  },'link'));
  for(const e of visible){
   const row=element('article');
   row.append(element('b',peer.name(e.actor)+'　'+e.time+peer.revision(e)));
   for(const c of e.changes)row.append(element('p',peer.compact(c)));
   if(e.count>e.changes.length)row.append(note('另有 '+(e.count-e.changes.length)+' 处修改'));
   if(e.own)row.append(action('恢复这次修改前的内容',()=>{
    if(closing||disconnected()||unsettled())return trouble('请先等连接和同步完成并处理冲突。');
    decide(current,{cmd:'restore',key:e.token},'将这次修改恢复到修改前的内容，并同步给所有参与者？');
   },'link'));
   list.push(row);
  }
  const restoreFilter=document.activeElement?.id==='peerAuthor';
  activity.replaceChildren(...list);
  if(restoreFilter)$('peerAuthor')?.focus({preventScroll:true});
 }
 function changed(){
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
    // The editor applies captions by position. A moved local picture must
    // never inherit another group's text or produce a successful receipt.
    media.verify(peer.match(documentNow(),template));applyEdit(d);
   }else{
    if(!accept(d))return stop(true);
    template=peer.heading(d);joined=true;
    media.verify(peer.match(documentNow(),template));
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
   if(!closing&&!messages.textContent)trouble('当前协作已结束，文稿保留在本机。');
   reset();return;
  }
  if(closing)return;
  try{
   const e=JSON.parse(line);
   if(e.event==='chunk'){media.chunk(e);return}
   if(e.event==='draft'){
    if(e.serial!==serial||media.busy)return;
    if(!joined&&!preparing){
     try{if(media.receive(e))return}
     catch(err){trouble(err.message||'附页无法核验，本机文稿未更改。');stop(true);return}
    }
    receiveDraft(e);return;
   }
   if(e.event==='status'){
    const alert=(e.pending.length&&!current?.pending.length)||(e.conflicts.length&&!current?.conflicts.length);
    starting=false;current=e;if(e.mode!=='browse')joining=false;
    if(protecting&&disconnected())protecting.stale=true;
    if(e.internet&&(!e.exchangeCode||outgoing.value!==e.exchangeCode)&&panel.hidden)clearInvite();
    if(!e.internet&&e.mode==='guest'&&inviteMode&&!(joined&&['offline','connecting'].includes(e.phase)))clearInvite();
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
    if(showHistory&&!panel.hidden&&!historyTimer)historyTimer=setTimeout(()=>{historyTimer=0;askHistory()},200);
   }else if(e.event==='history'){entries=e.entries;drawHistory()}
   else if(e.event==='error'){joining=false;trouble(e.message);redraw()}
   else if(e.event==='closed'){closing=true;redraw()}
  }catch(_){trouble('无法读取协作消息，已停止共享。');stop(true)}
 }
 // Send a field label, never the current input, an imported filename, or
 // arbitrary text next to the control. The network helper filters labels.
 function fieldName(a){
  let field='';
  if(a?.closest('#entry,#docEditor')&&a.matches('input,select,textarea')){
   const k=a.dataset.doc||a.id;
   const named={subject:'主题',title:'标题',body:'正文',to:'收文单位',date:'日期',signDate:'落款日期',closing:'结语',
    dept:'部门',org:'署名',issuer:'署名',seq:'文件编号',number:'文件编号',contact:'联系人',attendees:'参会人员'};
   const label=a.closest('label')?.querySelector(':scope > span:first-child');
   const safe=label?.childNodes[0]?.nodeType===3?label.childNodes[0].textContent.trim():'';
   field=Object.prototype.hasOwnProperty.call(named,k)?named[k]:/^[\u4e00-\u9fa5、（） 0-9]{1,20}$/.test(safe)?safe:'表单';
  }
  return field;
 }
 function targetField(field){
  const visible=[...document.querySelectorAll('#entry :is(input,select,textarea),#docEditor :is(input,select,textarea)')]
   .filter(el=>fieldName(el)===field&&el.getClientRects().length);
  return visible.length===1?visible[0]:null;
 }
 function locate(field){
  const target=targetField(field);
  if(!target)return trouble('该字段暂不可见或有多处同名，请展开对应区域。');
  target.scrollIntoView({block:'center',inline:'nearest'});
  target.classList.add('peerLocated');setTimeout(()=>target.classList.remove('peerLocated'),1800);
 }
 function focus(){
  if(!joined||closing||applying)return;
  const field=fieldName(document.activeElement);
  if(field!==lastField){lastField=field;send({cmd:'focus',field})}
 }
 function scheduleFocus(){if(joined&&!applying){clearTimeout(focusTimer);focusTimer=setTimeout(focus,80)}}
 document.addEventListener('focusin',scheduleFocus);document.addEventListener('focusout',scheduleFocus);
 window.addEventListener('blur',()=>{if(joined&&!closing&&lastField){clearTimeout(focusTimer);lastField='';send({cmd:'focus',field:''})}});
 window.addEventListener('focus',scheduleFocus);
 document.addEventListener('compositionstart',e=>{if(e.target.closest('.editor'))ime=true},true);
 document.addEventListener('compositionend',()=>{
  ime=false;
  if(pendingEdit)changed();else if(deferred)setTimeout(resume,0);
 },true);
 document.addEventListener('click',e=>{
  if(!running()||applying)return;
  const b=e.target.closest('button');
  if(!b)return;
  if(b.matches('#materials button,#wfPhotos button,#wfAddPic')){
   notify('协作中照片与点位已锁定。可以修改说明和整改要求，结束协作后可调整照片。');
  }else if(b.matches('#dailyReadLedger')){
   notify('请先结束协作，再从完整问题台账汇总。协作中仍可逐项填写。');
  }else if(b.matches('#export,#printPdf,#blankForm')){
   if(!joined&&(joining||current?.mode==='guest'||media?.busy||deferred))notify('共享文稿尚未打开，请等待接收和核验完成。当前显示的仍是本机文稿。');
   else if(joined&&disconnected())notify('协作已断开。请先重连核对，或退出协作后导出本机文稿。');
   else if((joined||preparing)&&(closing||unsettled()))notify('请等待同步完成或先处理冲突。仍可保存本机草稿。');
   else return;
  }else if(!b.matches('#fresh,#open,#importWord,#shelfButton,#filingButton,#dailyNext,#dailyContinue,#dailyRoll,#wfFresh,#anotherRequest,#nextIssue,#teamAnother,#teamToReport')||!guard())return;
  e.preventDefault();e.stopImmediatePropagation();
 },true);
 return {changed,guard,receive,summary};
})();
