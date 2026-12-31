// The offline manual is independent of the draft, history and paper.
const letterGuide=(()=>{
 let root,query,toc,body,summary,topics,selected=0,previous;
 const active=()=>!!root&&root.hasAttribute('open');
 const text=(tag,value)=>{const node=document.createElement(tag);node.textContent=value;return node};
 function choose(index){
  selected=index;
  for(const b of toc.children)b.setAttribute('aria-current',String(+b.dataset.idx===index));
  if(index<0){
   body.replaceChildren(text('h3','没有找到相关内容'),text('p','换一个关键词，例如“编号”“保存”或“销项”。'));return;
  }
  const [title,...lines]=topics[index];
  body.replaceChildren(text('h3',title),...lines.map(v=>text('p',v)));body.scrollTop=0;
 }
 function search(){
  const words=query.value.trim().toLowerCase().split(/\s+/);
  const ids=[];
  toc.replaceChildren();
  topics.forEach((topic,index)=>{
   const content=topic.join(' ').toLowerCase();
   if(!words.every(w=>content.includes(w)))return;
   const b=text('button',topic[0]);b.type='button';b.dataset.idx=index;
   b.onclick=()=>choose(index);ids.push(index);toc.append(b);
  });
  summary.textContent=ids.length+' 个主题';
  choose(ids.includes(selected)?selected:ids[0]??-1);
 }
 function close(){
  if(!active())return;
  if(root.close)root.close();else root.removeAttribute('open');
  document.body.classList.remove('guideActive');
  if(previous?.isConnected)previous.focus({preventScroll:true});
  previous=null;
 }
 function init(){
  topics=JSON.parse($('guideData').textContent);
  root=document.createElement('dialog');root.id='guideDialog';
  root.setAttribute('aria-modal','true');root.setAttribute('aria-labelledby','guideHeading');
  root.setAttribute('role','dialog');
  root.innerHTML=`<div class="guideBox">
   <header><h2 id="guideHeading">使用手册</h2><span>v%%VERSION%%</span>
    <button type="button" id="guideClose" class="link">关闭</button></header>
   <div class="guideFind"><input id="guideSearch" type="search" autocomplete="off" aria-label="搜索手册" placeholder="搜索操作，如编号、标红、恢复">
    <span role="status"></span></div>
   <div class="guideContent"><nav aria-label="手册目录"></nav><article tabindex="0" aria-live="polite"></article></div>
  </div>`;
  document.body.append(root);query=$('guideSearch');toc=root.querySelector('nav');body=root.querySelector('article');
  summary=root.querySelector('[role="status"]');query.oninput=search;
  $('guideClose').onclick=close;root.onclick=e=>{if(e.target===root)close()};
  root.oncancel=e=>{e.preventDefault();close()};
  toc.onkeydown=e=>{
   if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
   const list=[...toc.children],i=list.indexOf(e.target);if(i<0)return;
   e.preventDefault();
   const n=e.key==='Home'?0:e.key==='End'?list.length-1:(i+(e.key==='ArrowUp'?-1:1)+list.length)%list.length;
   list[n].focus();list[n].click();
  };
 }
 function show(topic,fallback=false){
  const route=typeof topic==='string'?topic:'home';
  if(!fallback&&window.webkit?.messageHandlers?.nativeGuide){
   window.webkit.messageHandlers.nativeGuide.postMessage(route);
   return;
  }
  if(!root)init();
  if(!active()){
   previous=document.activeElement;
   if(root.showModal)root.showModal();else root.setAttribute('open','');
   document.body.classList.add('guideActive');query.value='';selected=0;search();toc.scrollTop=0;
  }
  if(route==='updates'){
   query.value='';search();choose(topics.findIndex(([name])=>name==='更新日志'));
   toc.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'});
  }
  query.focus();query.select();
 }
 window.addEventListener('keydown',e=>{
  if(e.key==='F1'&&!e.isComposing){e.preventDefault();e.stopImmediatePropagation();show();return}
  if(!active())return;
  if(!e.isComposing&&e.key==='Escape'){e.stopImmediatePropagation();e.preventDefault();close();return}
  if((e.ctrlKey||e.metaKey)&&['s','p','e','b','u','k','f'].includes(e.key.toLowerCase())){
   e.preventDefault();e.stopImmediatePropagation();if(e.key.toLowerCase()==='f'){query.focus();query.select()}return;
  }
  if(e.key==='Tab'){
   const targets=[...root.querySelectorAll('input,button,article')],idx=targets.indexOf(document.activeElement);
   if(idx<0||idx===(e.shiftKey?0:targets.length-1)){e.preventDefault();targets[e.shiftKey?targets.length-1:0].focus()}
  }
 },true);
 $('guideButton').onclick=show;
 return {show,close,get active(){return active()}};
})();

// The release note and the font notice share one dismissible, non-modal row.
// On the next version only new findings should interrupt the normal editor.
(()=>{
 const news=$('officeNews'),note=$('fontReminder'),manage=$('remindImport');
 const version=$('changesButton').textContent,key='letter.notice.version',fontKey='letter.notice.fonts';
 const read=k=>{try{return localStorage.getItem(k)}catch(_){return null}};
 const remember=(k,v)=>{try{localStorage.setItem(k,v)}catch(_){}};
 const missing=['宋体','仿宋_GB2312'];
 const seen=read(key)===version;
 let dismissed=false;
 const hide=()=>{dismissed=true;news.hidden=true;document.removeEventListener('la-locale-change',refreshNote);finding=null};
 let finding;
 function refreshNote(){if(finding&&!dismissed)note.textContent=finding.text}
 const showLog=()=>{hide();letterGuide.show('updates')};
 $('changesButton').onclick=$('whatsNew').onclick=showLog;
 $('dismissNews').onclick=hide;
 manage.onclick=()=>{
  hide();$('formatBar').scrollIntoView({block:'nearest'});
  if($('fontPanel').hidden)$('fontToggle').click();
  $('fontPick').focus({preventScroll:true});
 };
 async function load(){
  const log=globalThis.letterLog?.measure?.('FONT','check');
  try{await songReady}catch(_){} // A failed lookup is not evidence of absence.
  if(dismissed){log?.('FONT_CANCEL');return}
  let known;
  try{known=await fontAvailability.check(missing)}
  catch(e){log?.('FONT_FAIL');throw e}
  if(dismissed){log?.('FONT_CANCEL');return}
  const list=missing.filter(k=>known.get(k)!=='library'&&
    !(k==='宋体'&&nativeSong)&&!(k==='仿宋_GB2312'&&personalFonts.hasOriginalFang()));
  log?.(list.length?'FALLBACK':'FONT',{count:list.length});
  const reminder=fontAvailability.reminder(list),mark=reminder.mark,warn=!!mark&&read(fontKey)!==mark;
  remember(fontKey,mark);
  if(seen&&!warn)return;
  if(warn){
   finding=reminder;
   refreshNote();
   document.addEventListener('la-locale-change',refreshNote);
   note.hidden=manage.hidden=false;
  }
  news.hidden=false;remember(key,version);
 }
 load().catch(()=>{if(!seen&&!dismissed)news.hidden=false});
})();
