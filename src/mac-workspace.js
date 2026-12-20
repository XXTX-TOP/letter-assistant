// Only the macOS build includes this adapter. No draft fields cross the
// navigation channel. AppKit owns the window, the web editor owns each draft.
const macWorkspace=(()=>{
 const host=window.webkit?.messageHandlers?.letterDesktop;
 if(!host)return;
 const controls=['fresh','open','importWord','save','export','printPdf','backDraft','saveWord','filingButton','shelfButton','wordLibrary','peerButton'];
 const rail=$('quickTypes'),selected=()=>rail.querySelector('[aria-pressed=true]')?.textContent||'';
 const names=Array.from(rail.children,b=>[b.tagName==='H3'?'group':'pinned',b.textContent]);
 const catalog=[...projectDocs.catalog.items].map(([name,item])=>[item.group,name,item.guide]);
 let previous='',frame=0,inspecting=false;
 const embed=()=>projectUI.active?document.querySelector('[data-doc="embed"]'):$('embed');
 const footer=()=>projectUI.active?document.querySelector('[data-doc="pageStyle"]'):$('footerMode');
 const edit=$('edit');edit.textContent='返回填写';
 edit.onclick=()=>{viewOnly(false,true);update()};
 const only=()=>document.documentElement.classList.contains('macPaperOnly');
 let marked=null,returnPoint=null,followFrame=0;
 const composing=()=>marked?.isConnected&&marked===document.activeElement;
 document.addEventListener('compositionstart',e=>{if(e.target.closest('.editor'))marked=e.target},true);
 for(const event of ['compositionend','focusout'])document.addEventListener(event,e=>{
  if(marked===e.target)marked=null;
 },true);
 // The split view may resize the paper without another keystroke. The shared
 // resize listener queues zoom first. Follow only the still-active edit.
 const current=p=>p&&p.rev===revision&&p.stamp===projectUI.stamp&&
  !document.body.classList.contains('reading')&&p.el.isConnected&&!p.el.disabled&&!p.el.readOnly;
 function followAfterFit(){
  const el=document.activeElement;
  if(followFrame||only()||composing()||!$('follow').checked||el!==$(projectUI.active?'docBody':'body'))return;
  const point={el,rev:revision,stamp:projectUI.stamp};
  followFrame=requestAnimationFrame(()=>{
   followFrame=0;
   if(current(point)&&el===document.activeElement&&!only()&&!composing()&&$('follow').checked)followInput(el.id);
  });
 }
 window.addEventListener('resize',followAfterFit);
 function viewOnly(value,resume=false){
  if(only()===value)return;
  const el=document.activeElement,point=returnPoint;
  returnPoint=value&&el?.selectionStart!=null&&el.closest('.editor')&&!document.body.classList.contains('reading')?
   {el,rev:revision,stamp:projectUI.stamp,start:el.selectionStart,end:el.selectionEnd,direction:el.selectionDirection}:null;
  document.documentElement.classList.toggle('macPaperOnly',value);requestAnimationFrame(zoom);
  if(!value&&resume&&current(point)&&point.el.getClientRects().length){
   point.el.focus({preventScroll:true});
   if(point.el.selectionStart!==point.start||point.el.selectionEnd!==point.end||point.el.selectionDirection!==point.direction)
    point.el.setSelectionRange(point.start,point.end,point.direction);
   followAfterFit();
  }
 }
 function inspectorState(reading){
  const fonts=formatUI.typography(projectUI.active);
  const allowPages=!reading&&!footer().closest('[hidden]')&&!footer().disabled;
  return {body:fonts.body||'',title:fonts.title||'',selection:formatUI.selectionFace()||'',
   fontCount:$('fontCount').textContent+(reading?'':' · '+$('bodyFont').textContent),range:$('formatHint').textContent,
   bold:$('formatBold').getAttribute('aria-pressed')==='true',line:$('formatUnderline').getAttribute('aria-pressed')==='true',
   pages:reading?'原稿 · 连续预览':$('pages').textContent,zoom:$('zoom').textContent,follow:$('follow').checked,
   embed:embed().checked,pageOptions:allowPages?[...footer().options].map(o=>[o.value,o.text]):[],
   page:footer().value,paper:only()};
 }
 function publish(){
  frame=0;
  const reading=document.body.classList.contains('reading');
  const status=reading?$('wordLabel').textContent:(window.letterPeers?.summary()||$('state').textContent);
  const state={reading,kind:projectUI.kind,pinned:selected(),status,
   appearance:$('themeMenu').querySelector('[aria-checked=true]').dataset.theme,
   disabled:letterGuide.active?controls:controls.filter(id=>$(id).disabled)};
  if(inspecting)state.options=inspectorState(reading);
  const value=JSON.stringify(state);
  if(previous!==value){host.postMessage(state);previous=value}
 }
 function update(){if(!frame)frame=requestAnimationFrame(publish)}
 const watcher=new MutationObserver(update);
 for(const id of ['state','wordLabel','quickTypes','peerButton'])watcher.observe($(id),{childList:true,subtree:true,characterData:true});
 watcher.observe(document.body,{attributes:true,attributeFilter:['class']});
 for(const id of controls)watcher.observe($(id),{attributes:true,attributeFilter:['disabled']});
 watcher.observe($('themeMenu'),{attributes:true,subtree:true,attributeFilter:['aria-checked']});
 document.addEventListener('keydown',e=>{
  if(!e.isComposing&&(e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='k'){
   e.stopImmediatePropagation();if(composing())return;
   e.preventDefault();host.postMessage({search:true});
  }
 },true);
 for(const id of ['pages','zoom','fontCount','bodyFont','formatHint'])watcher.observe($(id),{childList:true,subtree:true,characterData:true});
 for(const id of ['formatBold','formatUnderline'])watcher.observe($(id),{attributes:true,attributeFilter:['aria-pressed']});
 for(const event of ['change','focusin','select','pointerup'])document.addEventListener(event,()=>{if(inspecting)update()},true);
 const fonts=officeFaces.list.map(r=>[r.id,r.title,r.title+' · '+(officeFaces.editable(r)?'仅代表选择。实际预览与嵌字请看「字体核对」。':'仅写字名，不能嵌入可编辑的 Word。')]);
 host.postMessage({names,catalog,fonts});
 $('bodyFontMenu').onclick=()=>host.postMessage({inspector:'format'});
 document.documentElement.classList.add('macOffice');
 publish();requestAnimationFrame(zoom);
 return (command,key)=>{
  if((dispatchHub.active||letterGuide.active||document.querySelector('.tplBox[open]'))&&command!=='theme')return;
  // AppKit commands arrive separately from keydown and have no isComposing.
  // Never queue a draft change to run after a later commit or cancellation.
  const leave=command==='pinned'||command==='template'||command==='file'&&!['save','export','saveWord','printPdf'].includes(key);
  if(composing()&&(leave||command==='mark'||command==='selection'||command==='view'&&['toggle','options'].includes(key))){
   previous='';update();notify('请先确认或取消正在输入的文字，再执行此操作。');return;
  }
  const reading=document.body.classList.contains('reading');
  if(leave)viewOnly(false);
  if(command==='inspector'){
   inspecting=!!key;
   if(inspecting)personalFonts.catalog();
   if(key==='format')viewOnly(false,true);
  }else if(command==='view'){
   if(key==='toggle')viewOnly(!only(),true);
   else if(key==='fit')$('fit').click();
   else if(key==='actual'){scale=1;zoom()}
   else if(key==='whole'&&!reading){
    const p=document.querySelector('.paper'),area=$('desk');
    if(p){scale=Math.max(.1,Math.min((area.clientHeight-28)/p.offsetHeight,(area.clientWidth-36)/p.offsetWidth));zoom()}
   }else if(key==='follow')$('follow').click();
   else if(!reading&&key==='embed')embed().click();
   else if(!reading&&key==='review')$('review').click();
   else if(!reading&&key==='options'){
    viewOnly(false);
    const section=projectUI.active?$('projectOptions'):$('more');
    if(!section.hidden){section.open=true;section.scrollIntoView({block:'start'});section.querySelector('summary').focus({preventScroll:true})}
    else notify('此表单沿用原稿的版式与页码。');
   }
  }else if(command==='page'&&!reading&&!footer().closest('[hidden]')&&[...footer().options].some(o=>o.value===key)){
   footer().value=key;
   footer().dispatchEvent(new Event('input',{bubbles:true}));
  }else if(['title','body','selection'].includes(command)&&(key===''||officeFaces.valid(key))){
   const t=formatUI.typography(projectUI.active);
   if(command==='selection')formatUI.command('font',key);
   else if(!reading)formatUI.setTypography(command==='title'?key:t.title,command==='body'?key:t.body);
  }else if(command==='mark'){
   if(['bold','underline','clear'].includes(key))formatUI.command(key);
   else if(/^[A-F0-9]{6}$/.test(key))formatUI.command('color',key);
  }else if(command==='importFonts')$('fontFiles').click();
  else if(command==='theme'&&['light','system','dark'].includes(key))$('themeMenu').querySelector('[data-theme="'+key+'"]').click();
  else if(command==='pinned'&&!reading)[...rail.querySelectorAll('button')].find(n=>n.textContent===key)?.click();
  else if(command==='template'&&!reading&&projectDocs.catalog.items.has(key))projectUI.choose(key);
  else if(command==='file'&&controls.includes(key)&&!$(key).disabled){
   if((reading?['backDraft','importWord','saveWord','filingButton','wordLibrary']:['fresh','open','importWord','save','export','printPdf','filingButton','shelfButton','wordLibrary','peerButton']).includes(key))$(key).click();
  }
  previous='';update();
 };
})();
