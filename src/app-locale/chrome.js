// Only the shell owns these labels. No text lookup ever traverses a draft,
// a pasted document, a preview page, a list of files or the live editor value.
function bindLocaleChrome(doc, resources, api) {
 const base='zh-Hans-CN';
 // Source capture only needs membership, not label→translation IDs. The
 // first non-default language requests those IDs, never user-entered text.
 let sourceKeys=resources.chromeKeys(api.get().ui===base);
 function direct(el){
  for(let n=el.firstChild;n;n=n.nextSibling)if(n.nodeType===3&&n.data.trim())return n;
 }
 const byID=id=>doc.getElementById(id);
 // Keep each trusted source and its current rendering in a compact row.
 // No per-label functions, captured NodeLists, or later scan of user content.
 const slots=[];
 const attrs=['aria-label','title','placeholder'];
 const restoredButtons=new Map([['export','menu.export'],['blankForm','file.blank']]);
 const dynamicNames=['docName','titleLabel','toLabel','bodyLabel','gridLabel','optionsTitle','typeCount','chooseType','state','titleMode','meetEdit',...restoredButtons.keys()];
 const compact=new Map([['open','open'],['backDraft','back'],['save','save'],['saveWord','saveWord'],['importWord','importWord']]);
 const dynamicSet=new Set(dynamicNames);
 const originals=new WeakMap();
 // Store at most five short counters, never the text counted. A repeated
 // scroll callback or same-length edit need not translate or write again.
 const metrics=new Map(['pages','count','docCount','rowCount','itemcount'].map(id=>[id,null]));
 function translatedMetric(raw){
  if(raw==='选填')return api.text('field.optional',raw);
  const page=/^(A4|原稿) · (?:(\d+) \/ )?(\d+) 页$/u.exec(raw);
  if(page){
   const paper=page[1]==='A4'?'A4':api.text('surface.sourcePaper',page[1]);
   if(page[2])return api.text('surface.pageIndex',raw,{paper,page:page[2],total:page[3]});
   if(page[3]==='1')return api.text('surface.pageOne',raw,{paper});
   return raw;
  }
  const units=/^(\d+) ([字行组项])$/u.exec(raw);
  if(!units)return raw;
  const count=units[1],one=count==='1';
  const key=units[2]==='字'?(one?'charOne':'chars'):units[2]==='行'?(one?'rowOne':'rows'):
   units[2]==='组'?(one?'groupOne':'groups'):(one?'itemOne':'items');
  return api.text('surface.'+key,raw,{count});
 }
 function meter(id,raw){
  const ui=api.get().ui;
  if(ui===base||!metrics.has(id)||typeof raw!=='string'||raw.length>64)return raw;
  let last=metrics.get(id);
  if(last&&last.ui===ui&&last.raw===raw)return last.shown;
  if(!last)metrics.set(id,last={});
  last.ui=ui;last.raw=raw;last.shown=translatedMetric(raw);
  return last.shown;
 }
 // The flash also carries file warnings. Bind only explicit open receipts to
 // the current text node. A later notification replaces that node entirely.
 const receipts=new WeakMap();
 function draftNotice(node,{kind,daily}){
  if(!node||node.nodeType!==3)return;
  receipts.set(node,{kind,daily,raw:node.data});
  refreshReceipt(node);
 }
 function refreshReceipt(node){
  const receipt=receipts.get(node);
  if(!receipt)return;
  const {kind,daily,raw}=receipt;
  const key=daily?'surface.openedDaily':kind?'surface.openedKind':'status.loaded';
  const value=api.get().ui===base?raw:api.text(key,raw,kind?{kind:api.templateName(kind)}:{});
  if(node.data!==value)node.data=value;
 }
 function hasStatus(el,raw){
  return el.childNodes.length===1&&originals.get(el.firstChild)===raw;
 }
 function draftStatus(raw){
  const {ui}=api.get();
  if(ui===base)return raw;
  if(raw==='本机离线处理')return api.text(ui==='pt-MO'?'compact.offline':'status.offline',raw);
  if(!sourceKeys?.get)sourceKeys=resources.chromeKeys();
  const key=sourceKeys.get(raw);
  if(key?.startsWith('surface.draft'))return api.text(key,raw);
  // Only these four messages are composed with an internal template ID.
  const match=/^(已恢复带图草稿|本机已暂存|已恢复|带图草稿已存本机) · (.+)$/u.exec(raw);
  if(match&&resources.lookup(ui,'catalog',match[2]))return label(match[1])+' · '+api.templateName(match[2]);
  return raw;
 }
 let menuObserver=null;

 function label(source){
  if(api.get().ui===base)return source;
  if(!sourceKeys?.get)sourceKeys=resources.chromeKeys();
  const key=sourceKeys.get(source);
  return key?api.text(key,source):source;
 }
 // Capture immutable source text before any startup code can load a draft.
 // Skip implicit option values and buttons whose text is inserted into a letter.
 function capture(el){
  if(el.closest('#laLocaleActions,#chooseType,#quickTypes,#typeList,#typeGroups,#quickClose,#close1,#close2'))return;
  for(const attr of attrs){
   const source=el.getAttribute(attr);
   if(sourceKeys.has(source))slots.push(el,attr,source,source);
  }
  if(dynamicSet.has(el.id)||metrics.has(el.id)||!el.matches('label,button,span,h1,h2,h3,strong,b,small,summary,p,.label,.hint,.status,option[value]'))return;
  for(let n=el.firstChild;n;n=n.nextSibling){
   if(n.nodeType!==3)continue;
   const raw=n.data,source=raw.trim();
   if(!sourceKeys.has(source)&&el.parentElement?.id!=='draftHeading')continue;
   slots.push(el,n,raw,raw);
  }
 }
 for(const root of doc.querySelectorAll('.top,#catalog,.editor,.view>.tool,#draftFooter .footerTools,#sourceNotice,.byline,#draftShelf,#wordBuilding,#formatDialog')){
  capture(root);
  for(const el of root.querySelectorAll('label,button,span,h1,h2,h3,strong,b,small,summary,p,.label,.hint,.status,option[value],[aria-label],[title],[placeholder]'))capture(el);
 }
 // This inert template is only ever cloned. Leave its native-language
 // labels untouched until translation is actually needed. Never traverse
 // an open workbook dialog or defer capture for any live editor control.
 let blank=byID('batchPanel')?.content;
 // Do not change the original application title's organisation suffix.
 // Lazy editor startup can run while the centre owns document.title.
 let title,previousTitle;
 function applyTitle(){
  if(!title&&doc.title.startsWith('工作联系函助手'))title=previousTitle=doc.title;
  if(!title||doc.title!==previousTitle)return;
  const next=title.replace('工作联系函助手',()=>api.text('app.title','工作联系函助手'));
  if(next!==previousTitle)doc.title=previousTitle=next;
 }
 function applyStatic(){
  if(blank&&api.get().ui!==base){
   if(!sourceKeys?.get)sourceKeys=resources.chromeKeys();
   for(const el of blank.querySelectorAll('*'))capture(el);
   blank=null;
  }
  for(let i=0;i<slots.length;i+=4){
   const el=slots[i],target=slots[i+1],raw=slots[i+2],shown=slots[i+3];
   if(typeof target==='string'){
    if(el.getAttribute(target)!==shown)continue;
    const next=label(raw);
    if(next!==shown){
     el.setAttribute(target,next);
     slots[i+3]=next;
    }
    continue;
   }
   if(target.parentNode!==el||target.data!==shown)continue;
   const source=raw.trim(),short=compact.get(el.id);
   let value=el.parentElement?.id==='draftHeading'?api.templateName(source):label(source);
   if(short){
    const full=api.text('menu.'+short,source);
    el.setAttribute('aria-label',full);
    if(api.get().ui==='pt-MO')value=api.text('compact.'+short,full);
   }
   const next=value===source?raw:raw.replace(source,()=>value);
   if(next!==shown)target.data=slots[i+3]=next;
  }
  applyTitle();
 }
 function pin(el){
  const node=direct(el);
  if(!node)return;
  const id=el.dataset.laOriginal??node.data;
  // Retain a shortcut's original name for native routing. Some shortcuts have
  // a separate canonical templateKind, and a group can act as a shortcut.
  if(el.dataset.laOriginal===undefined)el.dataset.laOriginal=id;
  const value=api.templateName(id);
  if(node.data!==value)node.data=value;
  for(const attr of ['title','aria-label']){
   const current=el.getAttribute(attr);
   if(!current)continue;
   if(!originals.has(el))originals.set(el,new Map());
   const original=originals.get(el);
   if(!original.has(attr))original.set(attr,current);
   const raw=original.get(attr);
   if(raw!==id&&raw!==el.dataset.templateKind)continue;
   const full=api.templateName(raw);
   if(current!==full)el.setAttribute(attr,full);
  }
 }
 function refresh(id){
  const root=byID(id);
  if(!root)return;
  if(!dynamicSet.has(id)){
   for(const el of root.children)if(el.matches('h3,button'))pin(el);
   return;
  }
  const target=id==='chooseType'?root.querySelector('span'):root;
  const node=target&&direct(target);
  if(!node)return;
  if(restoredButtons.has(id)){
   // Export may restore its icon and the label from a different UI language.
   const key=restoredButtons.get(id);
   if(!resources.restored[key].includes(node.data))return;
   const next=api.text(key,node.data);
   if(node.data!==next)node.data=next;
   return;
  }
  if(!originals.has(node))originals.set(node,node.data);
  const raw=originals.get(node);
  let value=raw;
  if(id==='state')value=draftStatus(raw);
  else if(id==='docName')value=api.templateName(raw);
  // Both notice toggles replace their text nodes. Keep their original Chinese action labels.
  else if(id==='titleMode'&&raw==='只填事项'&&api.get().ui!==base)value=api.text('panel.enterTopic',raw);
  else if(id==='meetEdit'&&raw==='分项填写'&&api.get().ui!==base)value=api.text('surface.return',raw);
  else if(id==='typeCount'){
   const count=/^显示 (\d+) 种，共 (\d+) 种。切换文种会保留各自草稿。$/u.exec(raw);
   value=count?api.text('msg.templateCount',raw,{shown:count[1],total:count[2]}):label(raw);
  }else value=label(raw);
  if(node.data!==value)node.data=value;
 }
 const names=['quickTypes','typeGroups','typeList',...dynamicNames];
 function start(){
  for(const el of doc.querySelectorAll('#nativeBodyOpen,#nativeDocBodyOpen,#nativeBodySide,#nativeDocBodySide,#printPdf span,#edit'))capture(el);
  // Only watch nodes whose children the original picker can replace after a
  // template switch. Updating Text.data never generates a childList change.
  const Observer=doc.defaultView.MutationObserver;
  menuObserver=new Observer(changes=>{
   const dirty=new Set();
   for(const {target} of changes)dirty.add(target.id||target.parentElement?.id);
   for(const id of dirty)if(names.includes(id))refresh(id);
  });
  for(const id of names){
   const el=byID(id);
   if(el)menuObserver.observe(el,{childList:true,subtree:id==='chooseType'});
  }
  apply();
 }
 function apply(){
  if(!menuObserver)return;
  const ui=api.get().ui;
  doc.documentElement.dataset.laUi=ui;
  // Language metadata here affects the interface only. Leave the document root,
  // inputs, print surface and language-dependent document typography alone.
  for(const el of doc.querySelectorAll('.top,#catalog,#officeNews,#draftHeading,#projectHeading,.view>.tool,.byline,#laLocaleActions'))el.lang=ui;
  applyStatic();
  for(const id of names)refresh(id);
  refreshReceipt(byID('flash')?.firstChild);
  for(const [id,last] of metrics){
   const el=byID(id);
   if(!el)continue;
   const before=el.textContent;
   const shown=meter(id,last&&last.shown===before?last.raw:before);
   if(before!==shown)el.textContent=shown;
   if(ui===base)metrics.set(id,null);
  }
  // All static slots have captured their original text at this point.
  // The default language uses them directly, including after a switch back.
  if(ui===base)sourceKeys=null;
 }
 return {apply,applyTitle,start,hasStatus,draftNotice,meter};
}
