// Only the macOS build includes this adapter. No draft fields cross the
// navigation channel. AppKit owns the window, the web editor owns each draft.
const macWorkspace=(()=>{
 const host=window.webkit?.messageHandlers?.letterDesktop;
 if(!host)return;
 const controls=['fresh','open','importWord','save','export','printPdf','backDraft','saveWord','filingButton','shelfButton','wordLibrary','peerButton'];
 const original=node=>node?.dataset?.laOriginal||node?.textContent||'';
 const rail=$('quickTypes'),selected=()=>original(rail.querySelector('[aria-pressed=true]'));
 const languageOpen=()=>$('laLocaleDialog')?.open===true;
 const regional=()=>window.letterRegional?.isOpen?.()===true;
 const regionFiles=new Map([['open','open'],['save','save'],['export','export'],['printPdf','print']]);
 const names=Array.from(rail.children,b=>[b.tagName==='H3'?'group':'pinned',original(b)]);
 const catalog=[...projectDocs.catalog.items].map(([name,item])=>[item.group,name,item.guide]);
 let previous='',frame=0,inspecting=false;
 const embed=()=>projectUI.active?document.querySelector('[data-doc="embed"]'):$('embed');
 const footer=()=>projectUI.active?document.querySelector('[data-doc="pageStyle"]'):$('footerMode');
 const edit=$('edit');edit.textContent='返回填写';
 edit.onclick=()=>{viewOnly(false);update()};
 const only=()=>document.documentElement.classList.contains('macPaperOnly');
 function viewOnly(value){
  if(only()===value)return;
  document.documentElement.classList.toggle('macPaperOnly',value);schedulePreviewView(true);
 }
 function inspectorState(reading){
  const fonts=formatUI.typography(projectUI.active);
  const allowPages=!reading&&!footer().closest('[hidden]')&&!footer().disabled;
  return {body:fonts.body||'',title:fonts.title||'',selection:formatUI.selectionFace()||'',
   fontCount:$('fontCount').textContent,range:$('formatHint').textContent,
   bold:$('formatBold').getAttribute('aria-pressed')==='true',line:$('formatUnderline').getAttribute('aria-pressed')==='true',
   pages:reading?'原稿 · 连续预览':$('pages').textContent,zoom:$('zoom').textContent,follow:$('follow').checked,
   embed:embed().checked,pageOptions:allowPages?[...footer().options].map(o=>[o.value,o.text]):[],
   page:footer().value,paper:only()};
 }
 function publish(){
  frame=0;
  const region=regional(),reading=!region&&document.body.classList.contains('reading');
  const status=region?'':reading?$('wordLabel').textContent:(window.letterPeers?.summary()||$('state').textContent);
  const state={reading,region,ui:window.letterAppLocale?.get?.().ui||'zh-Hans-CN',kind:projectUI.kind,pinned:selected(),status,
   appearance:$('themeMenu').querySelector('[aria-checked=true]').dataset.theme,
   disabled:languageOpen()?controls:region?controls.filter(id=>!regionFiles.has(id)):letterGuide.active?controls:controls.filter(id=>$(id).disabled)};
  if(inspecting&&!region)state.options=inspectorState(reading);
  const value=JSON.stringify(state);
  if(previous!==value){host.postMessage(state);if(globalThis.letterTrace&&globalThis.letterLog.enabled("性能"))globalThis.letterLog.add("BRIDGE",{bytes:new TextEncoder().encode(value).length});previous=value}
 }
 function update(){if(!frame)frame=requestAnimationFrame(publish)}
 for(const event of ['la-locale-change','la-region-visibility'])document.addEventListener(event,update);
 const watcher=new MutationObserver(update);
 if($('laLocaleDialog'))watcher.observe($('laLocaleDialog'),{attributes:true,attributeFilter:['open']});
 for(const id of ['state','wordLabel','quickTypes','peerButton'])watcher.observe($(id),{childList:true,subtree:true,characterData:true});
 watcher.observe(document.body,{attributes:true,attributeFilter:['class']});
 for(const id of controls)watcher.observe($(id),{attributes:true,attributeFilter:['disabled']});
 // WebKit may suspend frame callbacks while covered. A theme change must
 // acknowledge the native menu immediately, including any pending state.
 const themeWatcher=new MutationObserver(()=>{
  if(frame)cancelAnimationFrame(frame);
  publish();
 });
 themeWatcher.observe($('themeMenu'),{attributes:true,subtree:true,attributeFilter:['aria-checked']});
 document.addEventListener('keydown',e=>{
  if(!languageOpen()&&!regional()&&!e.isComposing&&(e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='k'){
   e.preventDefault();e.stopImmediatePropagation();host.postMessage({search:true});
  }
 },true);
 // Hidden inspectors are rebuilt from live controls when opened.
 const inspectorWatcher=new MutationObserver(()=>{if(inspecting)update()});
 for(const id of ['pages','zoom','fontCount','formatHint'])inspectorWatcher.observe($(id),{childList:true,subtree:true,characterData:true});
 for(const id of ['formatBold','formatUnderline'])inspectorWatcher.observe($(id),{attributes:true,attributeFilter:['aria-pressed']});
 for(const event of ['change','focusin','select','pointerup'])document.addEventListener(event,()=>{if(inspecting)update()},true);
 const fonts=officeFaces.list.map(r=>[r.id,r.title,officeFaces.label(r.id)]);
 host.postMessage({names,catalog,fonts});
 $('bodyFontMenu').onclick=()=>host.postMessage({inspector:'format'});
 if(!document.documentElement.classList.contains('macOffice'))document.documentElement.classList.add('macOffice');
 publish();schedulePreviewView(true);
 return (command,key)=>{
  if(globalThis.letterDocumentCenter?.state().home)return false;
  // A regional editor owns its own draft. Never fall through to the covered
  // editor on a cancelled file chooser, unsupported operation or late event.
  if(languageOpen()&&command!=='theme')return false;
  if(regional()&&command!=='theme'){
   if(command==='file'&&regionFiles.has(key))return window.letterRegional.action(regionFiles.get(key));
   return false;
  }
  if(command==='language'||command==='regional'){
   if(previewSync.imePending||previewSync.composing(document.activeElement)||filing.printing||
      dispatchHub.active||letterGuide.active||document.querySelector('dialog[open]')||
      document.body.classList.contains('reading'))return false;
   if(command==='language')return window.letterAppLocale?.open?.();
   const entry=$('laRegionalButton');
   if(entry&&!entry.disabled){entry.click();return true}
   return false;
  }
  if((dispatchHub.active||letterGuide.active||document.querySelector('.tplBox[open]'))&&command!=='theme')return;
  const reading=document.body.classList.contains('reading');
  if(command==='pinned'||command==='template'){
   // Check in the same turn as the switch. WebKit's native first responder
   // alone cannot tell us about uncommitted DOM text or a pending final input.
   const available=()=>!(document.body.classList.contains('reading')||dispatchHub.active||letterGuide.active||
    previewSync.imePending||previewSync.composing(document.activeElement)||filing.printing||
    document.querySelector('.tplBox[open]')||document.querySelector('dialog[open]')||
    Array.from(document.querySelectorAll('[aria-modal=true]')).some(el=>el.getClientRects().length));
   if(!available())return false;
   const finish=accepted=>{
    if(accepted!==true)return false;
    viewOnly(false);previous='';update();
    return true;
   };
   let name=key;
   if(command==='pinned'){
    const button=[...rail.querySelectorAll('button')].find(n=>original(n)===key);
    if(!button||button.disabled)return false;
    name=button.dataset?.templateKind;
    if(!name){
     // Group pins own their recent-subtype lookup and focus handling.
     button.click();
     return finish(selected()===key);
    }
   }
   if(!projectDocs.catalog.items.has(name))return false;
   // A selected pin can remain selected even when choose refuses the click.
   const result=projectUI.choose(name,null,false,'',null,available);
   return result?.then?result.then(finish):finish(result);
  }
  if(command==='file'&&!['save','export','saveWord','printPdf'].includes(key))viewOnly(false);
  if(command==='inspector'){
   inspecting=!!key;
   if(inspecting)personalFonts.catalog();
   if(key==='format')viewOnly(false);
  }else if(command==='view'){
   if(key==='toggle')viewOnly(!only());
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
  else if(command==='file'&&controls.includes(key)&&!$(key).disabled){
   if((reading?['backDraft','importWord','saveWord','filingButton','wordLibrary']:['fresh','open','importWord','save','export','printPdf','filingButton','shelfButton','wordLibrary','peerButton']).includes(key))$(key).click();
  }
  previous='';update();
 };
})();
