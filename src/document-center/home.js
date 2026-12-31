// A single window owns its editor. Before the first explicit open the center
// may enumerate draft metadata, but never calls restore(), remember() or AI.
window.letterDocumentCenter.bind(context=>{
 'use strict';
 const {root,post,native,prefs,initEditor,showEditor,freeze}=context;
 const d=document,langKey='letter.assistant.languages.v1',themeKey='bfwy.ui.theme';
 // Photo payloads require the editor's verified reader. The store calls this
 // only on an explicit open, after checking the selected row and its version.
 const store=globalThis.createLetterCenterStore({readPhoto:(id,version)=>load().readPhoto(id,version)});
 const images=globalThis.createLetterThumbnails({store});
 const dark=matchMedia('(prefers-color-scheme: dark)');
 const files=new Map(),lost=new Set(),pendingWrites=new Set();
 const uiDefault='zh-Hans-CN',themes=['system','light','dark'];
 let ui=uiDefault,language=ui,theme='system',words,templates=[],visible=false,busy=false;
 let rows=[],ticket=0,notice='',draftNotice='',uiHost,active=false,editor,storeError=false,dialog,activeSave;
 let title=d.title,htmlLanguage=d.documentElement.lang,chosenTheme,catalogLanguage;
 const record=(event,stage)=>globalThis.letterLog?.operation?.(event,'web',stage);
 const read=k=>{try{return localStorage.getItem(k)}catch{return null}};
 function config(){
  try{const v=JSON.parse(read(langKey));if(v&&typeof v==='object'&&!Array.isArray(v))return v}catch{}
  return {};
 }
 function settings(){
  const cfg=config(),tag=root.dataset?.laPendingUi??cfg.ui;
  language=tag==='auto'||Object.hasOwn(prefs.languages,tag)?tag:prefs.aliases[tag]||uiDefault;
  const mode=chosenTheme??read(themeKey);
  theme=themes.includes(mode)?mode:'system';
  if(language==='auto'){
   ui=uiDefault;
   for(const item of [...(navigator.languages||[]),navigator.language]){
    if(typeof item!=='string'||!item)continue;
    const exact=Object.hasOwn(prefs.languages,item)?item:prefs.aliases[item];
    const fallback=prefs.aliases[item.split('-')[0]];
    if(exact||fallback){ui=exact||fallback;break}
   }
  }else ui=language;
  if(!Object.hasOwn(prefs.languages,ui))ui=uiDefault;
  words=globalThis.letterCenterStrings(ui);
  d.documentElement.lang=ui;
  applyTheme();
  d.title=words.center+' · '+words.app;
  // Only translated, immutable template names are cached. Never keep a
  // draft or a handle to the editor template in this catalogue.
  if(catalogLanguage!==ui){templates=catalog();catalogLanguage=ui}
 }
 function catalog(){
  // Labels come from the same language tables as the editor. IDs stay stable.
  const source=d.getElementById('laEditorView')?.content||d;
  const table=(name,otherwise=[])=>{
   const node=source.getElementById('laI18n-'+name);
   return node?JSON.parse(node.textContent):otherwise;
  };
  const keys=table('catalog-keys'),names=table('catalog-'+prefs.languages[ui][1]);
  const overrides=table('variants-'+ui,{}).catalog;
  const name=i=>overrides?.[keys[i]]||names[i]||keys[i];
  const result=[];let n=prefs.counts.length;
  for(const [group,size] of prefs.counts.entries()){
   for(let j=0;j<size;j++,n++){
    if(!keys[n])throw new Error('catalog');
    result.push({id:keys[n],label:name(n),group:name(group)});
   }
  }
  return result;
 }
 function applyTheme(){
  if(visible)d.documentElement.dataset.theme=theme==='system'?(dark.matches?'dark':'light'):theme;
 }
 dark.addEventListener('change',applyTheme);
 function preference(key,value){
  if(key==='language'&&value!=='auto'&&!Object.hasOwn(prefs.languages,value))return;
  if(key==='theme'&&!themes.includes(value))return;
  notice='';
  try{
   if(key==='language'){
    if(editor)window.letterAppLocale.setUI(value);
    else{
     const {document:lang,region,paper}=config();
     localStorage.setItem(langKey,JSON.stringify({ui:value,document:lang,region,paper}));
    }
   }else{
    chosenTheme=value;
    if(editor)editor.setAppearance(value);
    else localStorage.setItem(themeKey,value);
   }
   if((key==='theme'?read(themeKey):config().ui)!==value)throw new Error('preferences');
   if(key==='language')delete root.dataset.laPendingUi;else chosenTheme=undefined;
  }catch{
   if(key==='language')root.dataset.laPendingUi=value;
   notice='preferenceFailed';
  }
  settings();
  render();
 }
 function preferences(){
  if(dialog?.open)return;
  const box=d.createElement('dialog'),heading=d.createElement('h2');
  box.id='laHomePrefs';dialog=box;heading.id='laHomePrefsTitle';box.setAttribute('aria-labelledby',heading.id);
  box.append(heading);root.append(box);
  function select(key,options,value){
   const label=d.createElement('label'),name=d.createElement('span'),input=d.createElement('select');
   for(const item of options)input.add(new Option('',item));
   input.value=value;input.dataset.preference=key;
   input.onchange=()=>{preference(key,input.value);paint()};
   label.append(name,input);box.append(label);
   return ()=>{name.textContent=words[key];for(const o of input.options)o.textContent=prefs.languages[o.value]?.[0]||words[o.value]};
  }
  const locale=select('language',['auto',...Object.keys(prefs.languages)],language);
  const appearance=select('theme',themes,theme);
  const done=d.createElement('button');done.type='button';done.onclick=()=>box.close();box.append(done);
  function paint(){box.lang=ui;heading.textContent=words.settings;locale();appearance();done.textContent=words.close}
  box.addEventListener('close',()=>{box.remove();dialog=null});
  paint();box.showModal();
 }
 function render(){
  if(!visible)return;
  const info=store.status();
  // Changing preferences cannot acknowledge an unsaved document.
  const warning=notice||(root.dataset?.laPendingUi?'preferenceFailed':'');
  const storage=storeError||!info.persistent||info.issues.length?'storeWarning':'';
  const message=[words[draftNotice],words[warning||storage]].filter(Boolean).join(' ');
  const snapshot={strings:words,ui,language,theme,active,busy,templates,rows,notice:message};
  if(native)post({event:'home',snapshot});
  else uiHost.update(snapshot);
 }
 function pending(work){
  const task=Promise.resolve(work).catch(()=>{storeError=true;return null});
  pendingWrites.add(task);
  void task.then(()=>pendingWrites.delete(task));
  return task;
 }
 function externalRefs(){return rows.filter(r=>r.source==='external').map(r=>r.id.slice(2))}
 async function refresh(cover){
  const stamp=++ticket;
  await Promise.allSettled([...pendingWrites]);
  if(stamp!==ticket||!visible)return;
  const all=await store.list();
  if(stamp!==ticket||!visible)return;
  rows=all.map(row=>row.source==='external'&&(lost.has(row.id)||(!native&&!files.has(row.id)))?{...row,missing:true}:row);
  if(cover)cover(rows,activeSave);
  render();
 }
 async function image(id,version){
  const row=rows.find(r=>r.id===id&&r.version===version&&!r.missing);
  return visible&&row?images.thumbnail(row):'';
 }
 function prepareCover(current){
  try{return current?.cover?.(activeSave,images,rows)}catch{return null}
 }
 async function show(hasActive,warning,current,cover){
  if(visible)return;
  active=hasActive;editor=current;visible=true;
  title=d.title;htmlLanguage=d.documentElement.lang;
  settings();draftNotice=warning;notice='';busy=true;
  const log=record('CENTER_HOME','read');
  try{
   if(!native&&!uiHost)uiHost=globalThis.mountLetterCenter(root,{
    action,surface:images.surface,thumbnail:(row,signal)=>images.thumbnail(row,signal)
   });
   render();
   if(!native)root.querySelector('.lc-title')?.focus({preventScroll:true});
   // Publish before creating cells. A native cell can request its image
   // immediately and will not request an unchanged revision a second time.
   await refresh(cover);
   log?.ok();
  }catch{notice='storeWarning';log?.fail()}
  finally{cover?.(null);settled()}
 }
 function hide(){
  visible=false;ticket++;
  if(dialog?.open)dialog.close();
  d.title=title;d.documentElement.lang=htmlLanguage;
  window.letterAppLocale?.refreshTitle?.();
  uiHost?.destroy();uiHost=null;
 }
 function load(){
  if(!editor){
   try{editor=initEditor()}
   catch(err){notice='editorFailed';throw err}
   finally{freeze()}
  }
  return editor;
 }
 function saved(key,raw,prior){
  const marker={key,version:'',id:''};
  activeSave=marker;
  // Share one lazy proof, never a chain of intermediate draft snapshots.
  // Only the opaque marker is visible to the preview/thumbnail session.
  const predecessor=prior?.version||prior?.predecessor||(prior?.raw?()=>store.versionOf(prior.raw):'');
  const receipt={version:'',predecessor};
  pending(store.recordSave(key,raw,Date.now(),predecessor,row=>{
   receipt.version=marker.version=row.version;marker.id=row.id;
  }).finally(()=>{receipt.predecessor=''}));
  return receipt;
 }
 // File objects are session-scoped and bounded. No path, permission token
 // or copy of the file is stored by the browser. A restart requires reselect.
 async function remember(file){
  if(!file?.name||!editor)return;
  const digest=await editor.digest(file);
  const bytes=new TextEncoder().encode([file.name,file.lastModified,file.size,digest].join('\n'));
  const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  const uuid=[key.slice(0,8),key.slice(8,12),key.slice(12,16),key.slice(16,20),key.slice(20,32)].join('-');
  const row=await store.rememberFile({uuid,title:file.name,format:file.name.split('.').pop().toLowerCase(),modified:file.lastModified});
  lost.delete(row.id);files.delete(row.id);files.set(row.id,file);
  while(files.size>16||files.size>1&&Array.from(files.values()).reduce((total,f)=>total+f.size,0)>128*1024*1024)
   files.delete(files.keys().next().value);
 }
 function selected(file){
  if(busy||!file?.name||!editor)return;
  if(native)post({event:'selected',name:file.name,size:file.size,modified:file.lastModified});
  else pending(remember(file));
 }
 function pick(id=''){
  if(native){post({event:'pick',id});return}
  const input=d.createElement('input');input.type='file';
  input.accept='.json,.docx,.dotx,.txt,.md';
  input.addEventListener('change',()=>{if(input.files.length)void drop(Array.from(input.files))});
  input.click();
 }
 async function run(operation,fn){
  if(busy||!visible)return false;
  busy=true;notice='';render();
  const log=record(operation,'verify');
  try{
   const ok=await fn();
   if(ok===false)log?.cancel();else log?.ok();
   return ok!==false;
  }catch(e){
   log?.fail();
   if(!notice)notice=e?.code==='STALE'?'restoreFailed':e?.code==='MISSING'?'missingFile':'openFailed';
   if(visible)try{await refresh()}catch{}
   return false;
  }finally{settled()}
 }
 async function openFile(file,external=false){
  if(!/\.(docx|dotx|json|txt|md)$/i.test(file.name)){
   notice='unsupported';return false;
  }
  const session=load();
  // Preserve the boolean open contract. The reason belongs to this request
  // only; keep the original File for digest, identity and history.
  let failure='openFailed';
  const regional=/\.region\.json$/i.test(file.name);
  if(regional&&!window.letterRegional?.openDraft){notice='openFailed';return false}
  const request=regional?{
   name:file.name,size:file.size,
   onRegionCancel(reason){
    if(reason==='declined')failure='';
    if(reason==='changed')failure='restoreFailed';
   },
   async arrayBuffer(){
    try{return await file.arrayBuffer()}
    catch(error){
     if(['NotReadableError','NotFoundError','NotAllowedError','SecurityError'].includes(error?.name))failure='missingFile';
     throw error;
    }
   }
  }:file;
  if(await session.file(request)!==true){notice=failure;return false}
  if(!external)pending(remember(file));
  showEditor(false);
  return true;
 }
 async function drop(list){
  if(!visible||busy||!list.length)return false;
  if(list.length!==1&&!list.every(f=>/\.(docx|dotx)$/i.test(f.name))){
   notice='unsupported';render();return false;
  }
  return run('CENTER_OPEN',async()=>{
   if(list.length===1)return openFile(list[0]);
   const chosen=await load().wordBatch(list);
   if(!chosen){notice='openFailed';return false}
   pending(remember(chosen));showEditor(false);return true;
  });
 }
 async function file(data){
  // Native callers supply an opaque file identifier after successful reading.
  if(!native||!data)return false;
  if(data.problem){
   if(data.id)lost.add(data.id);
   notice=data.problem==='missing'?'missingFile':'openFailed';
   if(visible)await refresh();
   return false;
  }
  if(data.record){
   const row=await store.rememberFile(data.record);
   lost.delete(row.id);
   if(visible)await refresh();
   return true;
  }
  if(data.transfer)return run('CENTER_OPEN',async()=>{
   const item=await load().readOffer(data);
   return openFile(item,true);
  });
  return false;
 }
 // While a native tool owns the WebView, keep the editor suspended and
 // don't let an unrelated home action take over its draft or save target.
 let nativeTool;
 async function presentTool(name){
  const selectors={batch:'#batchDialog',smart:'#formatDialog',tabs:'dialog.lt-work'};
  if(!native||!Object.hasOwn(selectors,name)||nativeTool||d.querySelector('dialog[open]'))return false;
  busy=true;
  try{
   load();
   if(name==='batch')globalThis.letterBatchUI.open();
   if(name==='smart')globalThis.letterFormatHome();
   if(name==='tabs')globalThis.letterTabs.open();
   const box=root.querySelector(selectors[name]);
   if(!box?.open||box.inert)return false;
   nativeTool=box;
   await new Promise(resolve=>box.addEventListener('close',()=>resolve(),{once:true}));
   return true;
  }finally{
   nativeTool=null;
   settled();
  }
 }
 function action(name,id=''){
  if(name==='closeTool'&&nativeTool?.open){
   if(d.querySelectorAll('dialog[open]').length!==1)return false;
   nativeTool.requestClose();
   return true;
  }
  if(!visible||busy||typeof id!=='string'||dialog?.open)return;
  if(name==='tool')return presentTool(id);
  if(name==='language'||name==='theme')return preference(name,id);
  if(name==='settings')return preferences();
  if(name==='pick')return pick(id);
  if(name==='batch'&&!native){load();return globalThis.letterBatchUI.open()}
  if(name==='tabs'&&!native){load();return globalThis.letterTabs.open()}
  if(name==='smart'&&!native){load();return globalThis.letterFormatHome()}
  if(name==='shortcut'&&native)return run('CENTER_OPEN',()=>{
   if(!load().shortcut(id))return false;
   activeSave=null;showEditor(false);return true;
  });
  if(name==='resume'&&active){showEditor(true);return}
  const row=rows.find(r=>r.id===id);
  if(name==='clear')return run('CENTER_CLEAR',async()=>{
   const persisted=store.clearHistory();
   images.clear();await refresh();
   const kept=new Set(externalRefs());
   for(const id of files.keys())if(!kept.has(id.slice(2)))files.delete(id);
   if(persisted&&native)post({event:'retain',ids:Array.from(kept)});
   if(!persisted)notice='storeWarning';
  });
  if(name==='create'&&(!id||templates.some(t=>t.id===id))){
   return run('CENTER_NEW',()=>{
    if(!load().create(id))return false;
    activeSave=null;showEditor(false);return true;
   });
  }
  if(!row)return;
  if(name==='favorite')return run('CENTER_STAR',async()=>{
   const favorite=await store.toggle(id,row.version);
   if(!rows.includes(row))return refresh();
   rows=rows.map(item=>item===row?{...item,favorite}:item);
  });
  if(name!=='open')return;
  if(row.missing)return pick(id);
  return run('CENTER_OPEN',async()=>{
   const draft=await store.resolve(row.id,row.version);
   if(draft.external){
    if(native&&!files.has(row.id)){post({event:'resolve',id:draft.uuid});return}
    const file=files.get(row.id);
    if(!file)throw Object.assign(new Error(),{code:'MISSING'});
    const result=await openFile(file,true);
    if(!result){
     // Declining replacement of an edited regional draft leaves the selected
     // file intact and available to reopen. Keep its existing session handle.
     if(notice==='missingFile'||!/\.region\.json$/i.test(file.name))lost.add(row.id);
     await refresh();return false;
    }
   }else{
    const opened=await load().open(draft,row,active?{last:activeSave}:null);
    if(!opened)return false;
    activeSave=row.source==='recovery'?{id:row.id,version:row.version}:null;
    showEditor(opened==='resume');
   }
   pending(store.touch(id,row.version));
   return true;
  });
 }
 let timer;
 function queueRefresh(){
  if(!visible)return;
  clearTimeout(timer);
  timer=setTimeout(()=>{
   if(!visible)return;
   if(busy){refreshNeeded=true;return}
   void refresh().catch(()=>{notice='storeWarning';render()});
  },100);
 }
 let refreshNeeded=false;
 function settled(){
  busy=false;
  if(refreshNeeded){refreshNeeded=false;queueRefresh()}
  render();
 }
 window.addEventListener('storage',queueRefresh);
 window.addEventListener('pagehide',()=>{clearTimeout(timer);images.clear()});
 return {action,show,hide,drop,file,image,saved,selected,prepareCover};
});
