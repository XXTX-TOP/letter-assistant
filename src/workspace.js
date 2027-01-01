// Workspace preferences are independent of templates, drafts and page geometry.
const workspace=(()=>{
 const root=document.documentElement,editor=document.querySelector('.editor');
 const system=matchMedia('(prefers-color-scheme:dark)'),small=matchMedia('(max-width:1120px)');
 const read=k=>{try{return localStorage.getItem('bfwy.ui.'+k)}catch(_){return null}};
 const save=(k,v)=>{try{localStorage.setItem('bfwy.ui.'+k,v)}catch(_){notify('偏好仅在本次窗口有效。')}};
 const listen=(query,fn)=>query.addEventListener?query.addEventListener('change',fn):query.addListener(fn);
 const theme=$('themeMenu'),styleButton=$('appearance'),items=[...theme.children];
 let mode=read('theme');
 if(!['light','dark'].includes(mode))mode='system';
 function applyTheme(){
  const effective=mode==='system'?(system.matches?'dark':'light'):mode;
  if(root.dataset.theme!==effective)root.dataset.theme=effective;
  $('themeIcon').setAttribute('href',effective==='dark'?'#moonIcon':'#sunIcon');
  for(const item of items){
   const selected=item.dataset.theme===mode;
   item.setAttribute('aria-checked',String(selected));item.tabIndex=selected?0:-1;
   if(selected)styleButton.title='外观 · '+item.textContent+'（当前'+(effective==='dark'?'深色':'浅色')+'）';
  }
 }
 function themeOpen(open,focus=true){
  theme.hidden=!open;styleButton.setAttribute('aria-expanded',String(open));
  if(focus)(open?theme.querySelector('[aria-checked="true"]'):styleButton).focus();
 }
 listen(system,applyTheme);applyTheme();
 styleButton.onclick=()=>themeOpen(theme.hidden);
 for(const item of items)item.onclick=()=>{mode=item.dataset.theme;applyTheme();save('theme',mode);themeOpen(false)};
 theme.onkeydown=e=>{
  const i=items.indexOf(e.target),n=items.length;
  if(e.key==='Tab')return themeOpen(false,false);
  const next=({ArrowUp:(i+n-1)%n,ArrowDown:(i+1)%n,Home:0,End:n-1})[e.key];
  if(next!==undefined){e.preventDefault();items[next].focus()}
 };
 const rail=$('catalog'),show=$('railShow'),hide=$('railHide'),shade=$('railShade'),filter=$('typeFilter');
 let compact=read('rail')==='closed',drawer=false;
 function syncRail(){
  const visible=small.matches?drawer:!compact;
  root.classList.toggle('narrowRail',compact);root.classList.toggle('openRail',drawer&&small.matches);
  show.setAttribute('aria-expanded',String(visible));
  if(small.matches)for(const el of [editor,document.querySelector('.view'),document.querySelector('.top')])el.toggleAttribute('inert',drawer);
  else for(const el of document.querySelectorAll('main>[inert],.top[inert]'))el.removeAttribute('inert');
  // Share the outstanding fit with window resize and the native inspector.
  // A synchronous render (for example, initial restore) already fits the page.
  schedulePreviewView(true);
 }
 function railOpen(open){
  if(small.matches)drawer=open;
  else if(compact===open){compact=!open;save('rail',open?'open':'closed')}
  syncRail();
  if(open)filter.focus({preventScroll:true});else show.focus({preventScroll:true});
 }
 show.onclick=()=>railOpen(true);hide.onclick=shade.onclick=()=>railOpen(false);
 listen(small,()=>{drawer=false;syncRail()});syncRail();
 rail.addEventListener('keydown',e=>{
  if(!drawer||e.key!=='Tab')return;
  const nodes=[...rail.querySelectorAll('button,input')].filter(n=>n.getClientRects().length&&!n.disabled);
  if(e.shiftKey&&e.target===nodes[0]){e.preventDefault();nodes[nodes.length-1].focus()}
  else if(!e.shiftKey&&e.target===nodes[nodes.length-1]){e.preventDefault();nodes[0].focus()}
 });
 // Chromium can cache a platform fallback for a control created before
 // embedded fonts are ready, particularly on machines with no CJK font.
 // Keep the normal path for offline HTML and older hosts. If the CSS font
 // set wasn't available in the head, retry at the original readiness barrier.
 const faces=earlyEditorFaces?earlyEditorFaces.then(ok=>ok||loadEditorFaces()):loadEditorFaces();
 faces.then(()=>document.fonts.ready).then(()=>document.body.classList.add('uiReady')).catch(()=>{});
 const grouping=[
  ['常用文书',[['工作联系函','mailIcon'],['会议纪要','pasteIcon'],['会议通知','dateIcon'],['约谈记录表','peopleIcon'],['项目请示','pen'],['项目合同','doc']]],
  ['员工考核',[['考核单','pasteIcon'],['警告通知书','doc']]],
  ['通知与提示',[['印发通知','doc'],['对外通知','newsIcon'],['公告','soundIcon'],['温馨提示','infoIcon'],['业主通知与提示','peopleIcon'],['整改通知书','doc']]],
  ['工程与报事',[['人员分工','peopleIcon'],['工作日报','pasteIcon'],['户内整改日报','dateIcon'],['承接查验汇报','pasteIcon'],['集团整改汇报','grid'],['工程维改工作报告','repairIcon'],['工程管理表单','grid'],['工作报事单','pasteIcon'],['突发事件','boltIcon']]],
  ['电梯安全管理',[['每周电梯安全排查报告','pasteIcon'],['每月安全调度会议纪要','dateIcon'],['电梯月度维保安排表','dateIcon']]]
 ];
 function arrange(){
  const box=$('quickTypes'),all=new Map([...box.children].map(b=>[b.textContent,b]));
  for(const [heading,values] of grouping){
   const title=document.createElement('h3');title.textContent=heading;box.append(title);
   for(const [name,icon] of values){
    const b=all.get(name);if(!b)continue;
    b.insertAdjacentHTML('afterbegin','<svg aria-hidden="true"><use href="#'+icon+'"/></svg>');
    box.append(b);
   }
  }
 }
 function leave(){
  if(drawer){drawer=false;syncRail();show.focus({preventScroll:true})}
  jump(false);personalFonts.close();paster(false);
 }
 function jump(open){
  const menu=$('jumpMenu');menu.hidden=!open;$('jumpToggle').setAttribute('aria-expanded',String(open));
  if(!open)return;
  personalFonts.close();menu.replaceChildren();
  const add=(name,el)=>{
   const b=document.createElement('button');b.type='button';b.textContent=name;
   b.onclick=()=>{
    jump(false);
    if(!el){editor.scrollTop=0;if(matchMedia('(max-width:760px)').matches)editor.scrollIntoView();$('jumpToggle').focus({preventScroll:true});return}
    if(el.tagName==='SUMMARY')el.parentNode.open=true;
    el.scrollIntoView({block:'start'});
    const target=el.matches('summary,input,select,textarea')?el:el.parentNode.querySelector('input:not([type=hidden]),textarea,select')||el;
    if(!target.matches('summary,input,select,textarea'))target.tabIndex=-1;
    target.focus({preventScroll:true});
   };
   menu.append(b);
  };
  add('回到开头');
  for(const el of $('docEditor').querySelectorAll('h3,summary,#docTitle,#docBody,#docIssuer,#centerChoice')){
   if(!el.getClientRects().length)continue;
   const name=el.id==='centerChoice'?$('centerPicker').querySelector('span').textContent.trim():
    ({docTitle:'标题',docBody:'正文',docIssuer:'发文与落款'})[el.id]||el.textContent.trim();
   if(name)add(name,el);
  }
  menu.firstElementChild.focus();
 }
 $('jumpToggle').onclick=()=>jump($('jumpMenu').hidden);
 $('jumpMenu').addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();const menu=$('jumpMenu'),el=e.target;
  (e.key==='ArrowDown'?el.nextElementSibling||menu.firstElementChild:el.previousElementSibling||menu.lastElementChild).focus();
 });
 $('bodyFontMenu').onclick=()=>{
  editor.scrollTop=0;
  if(small.matches&&matchMedia('(max-width:760px)').matches)editor.scrollIntoView();
  if($('fontPanel').hidden)$('fontToggle').click();
  $('fontBody').focus({preventScroll:true});
 };
 document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('.appearance'))themeOpen(false,false);
  if(!e.target.closest('#jumpToggle,#jumpMenu')&&!$('jumpMenu').hidden)jump(false);
 },true);
 document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='k'&&!document.body.classList.contains('reading')){
   e.preventDefault();railOpen(true);filter.select();return;
  }
  if(e.key!=='Escape'||e.defaultPrevented)return;
  if(!theme.hidden)themeOpen(false);
  else if(!$('jumpMenu').hidden){jump(false);$('jumpToggle').focus()}
  else if(!$('browseTypes').hidden){$('chooseType').click();filter.focus()}
  else if(drawer)railOpen(false);
  else if(!$('letterPaster').hidden){paster(false);$('letterPaste').focus()}
 });
 // No clipboard permission or upload. The user explicitly pastes and confirms.
 const raw=$('rawLetter'),feedback=$('parsedLetter'),fill=$('fillLetter');
 function resetPaste(){raw.value='';feedback.textContent='';fill.disabled=true;paster(false)}
 function paster(open){
  $('letterPaster').hidden=!open;$('letterPaste').setAttribute('aria-expanded',String(open));
  if(open){inspect();raw.focus()}
 }
 function inspect(){
  fill.disabled=true;
  if(!raw.value.trim()){feedback.textContent='支持标题、称谓、正文、结语、署名和日期。只更新识别出的文字，编号和图片保留。';return}
  try{
   const fields=wordLetter.parsePastedLetter(raw.value);
   const labels={subject:'主题',to:'收文单位',body:'正文',closing:'结语',org:'署名',branch:'部门',signDate:'落款日期'};
   feedback.textContent=Object.entries(fields).map(([k,v])=>labels[k]+'　'+(k==='body'?v.length+' 字 · '+v.split('\n').length+' 段':v||'留空')).join('\n');
   fill.disabled=false;return fields;
  }catch(e){feedback.textContent=e.message}
 }
 raw.oninput=inspect;
 $('letterPaste').onclick=()=>paster($('letterPaster').hidden);
 $('cancelLetter').onclick=()=>{paster(false);$('letterPaste').focus()};
 fill.onclick=()=>{
  const fields=inspect();if(!fields)return;
  const d=getDraft(),before=d.marks||{},marks={...before};
  if((d.body||d.subject||d.closing||d.to&&d.to!==defaults().to)&&!confirm('用已核对的内容更新对应文字栏吗？替换文字的局部格式将重置，编号、图片和附件仍保留。'))return;
  if((d.body||d.subject||d.closing)&&!draftShelf.before(d))return;
  for(const k of Object.keys(fields))if(fields[k]!==d[k])delete marks[k];
  delete d.marks;if(Object.keys(marks).length)d.marks=marks;
  if(fields.signDate)d.sync=fields.signDate===d.date;
  restore({...d,...fields});changed('body');paster(false);
  $('body').focus({preventScroll:true});notify('已填入函件，请核对正文、署名与两个日期。');
 };
 return {arrange,leave,resetPaste};
})();
