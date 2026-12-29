// Only the active route is initialized. Direct editor links continue the
// existing recovery flow. The default route does not read or write a form.
(()=>{
 'use strict';
 const doc=document,root=doc.getElementById('documentRoot');
 let view,editor,editing=false,active=false,focus,composing=false,opening=false;
 const prefs=/*CENTER_LANGUAGES*/null;
 const native=window.webkit?.messageHandlers?.letterCenter;
 const post=data=>native?.postMessage(data);
 function append(id){
  const source=doc.getElementById(id);
  if(!source)return;
  const content=doc.importNode(source.content,true);
  source.remove();
  doc.body.append(content);
 }
 function initEditor(){
  if(editor)return editor;
  // Adopt the exact stylesheet at its original position, without reading,
  // cloning or decoding either data URL in JavaScript.
  const faces=doc.getElementById('laEditorFonts');
  if(faces)faces.replaceWith(faces.content);
  if(window.webkit?.messageHandlers?.letterDesktop&&document.fonts?.load&&!earlyEditorFaces)
   earlyEditorFaces=loadEditorFaces().then(rows=>rows.every(row=>row.length),()=>false);
  append('laEditorView');
  if(!editor)throw new Error('editor load');
  return editor;
 }
 function freeze(){
  for(const el of doc.body.children){
   if(el===root||/^(?:SCRIPT|TEMPLATE|STYLE)$/u.test(el.tagName)||el.inert)continue;
   el.inert=true;el.setAttribute('data-la-suspended','');
  }
 }
 function unfreeze(){
  for(const el of doc.querySelectorAll('body>[data-la-suspended]')){
   el.inert=false;el.removeAttribute('data-la-suspended');
  }
 }
 function showEditor(resuming){
  if(!editor)return;
  view?.hide();
  root.hidden=true;
  doc.body.classList.remove('laHome');
  unfreeze();editing=true;active=true;
  post({event:'edit'});
  editor.shown(resuming?focus:null);
  focus=null;
 }
 function center(notice=''){
  if(!view)append('laCenterView');
  if(!view)return;
  // WebKit may release editor fonts / ranges immediately on hiding the sheet.
  const cover=active&&!notice?view.prepareCover?.(editor):null;
  editing=false;
  root.hidden=false;
  doc.body.classList.add('laHome');
  freeze();
  return view.show(active,notice,editor,cover);
 }
 async function leave(){
  if(!editing||opening||composing||!editor.canHide())return false;
  opening=true;
  const previous=doc.activeElement;
  try{
   const warning=await editor.finish();
   if(!editing||composing||!editor.canHide())return false;
   focus=previous?.isConnected&&previous!==doc.body?previous:null;
   focus=editor.pause()||focus;
   await center(warning?'notSaved':'');
   return true;
  }finally{opening=false}
 }
 function state(){
  return {home:!editing,loaded:!!editor,active};
 }
 const api=Object.freeze({
  state,home:leave,
  initialize(v){if(!editor)editor=v},
  bind(build){if(!view)view=build({root,post,native:!!native,prefs,initEditor,showEditor,freeze,state})},
  action:(name,id='')=>view?.action(name,id),
  file:data=>view?.file(data),
  image:(id,version)=>view?.image(id,version),
  saved:(key,raw,prior)=>raw&&editor?view?.saved(key,raw,prior):null,
  selected:file=>view?.selected(file)
 });
 Object.defineProperty(window,'letterDocumentCenter',{value:api});
 // Global editor shortcuts must not act on a document underneath the browser.
 function capture(e){
  if(editing||!view)return;
  if(e.type==='keydown'&&!root.contains(e.target)){
   e.stopImmediatePropagation();
   if((e.metaKey||e.ctrlKey)&&!e.altKey&&!e.isComposing){
    const key=e.key.toLowerCase();
    if(['s','o','p','n','f'].includes(key))e.preventDefault();
    const query={n:'[data-lc-action="new"]',o:'[data-lc-action="pick"]',f:'[data-lc-input="search"]'}[key];
    if(!native&&query&&!doc.querySelector('dialog[open]')){
     const el=root.querySelector(query);
     if(key==='f')el?.focus();else el?.click();
    }
   }
  }
  if(e.type==='dragover'||e.type==='drop'){
   if(!e.dataTransfer?.types?.includes('Files'))return;
   e.stopImmediatePropagation();e.preventDefault();
   if(e.type==='drop'&&!doc.querySelector('dialog[open]'))view.drop(Array.from(e.dataTransfer.files));
  }
 }
 // A search box can disappear while its marked text is still active.
 // Its late compositionend must never commit another field's input.
 doc.addEventListener('compositionstart',e=>{
  if(editing&&!root.contains(e.target))composing=e.target;
 },true);
 doc.addEventListener('compositionend',e=>{
  if(composing===e.target)composing=false;
 },true);
 root.addEventListener('keydown',e=>{if(!editing)e.stopPropagation()});
 root.addEventListener('input',e=>{if(!editing)e.stopPropagation()});
 root.addEventListener('change',e=>{if(!editing)e.stopPropagation()});
 for(const name of ['dragover','drop','keydown'])window.addEventListener(name,capture,true);
 if(doc.body.dataset.start||location.hash==='#editor'||window.letterInitialEditor===true){
  editing=active=true;
  initEditor();
  post({event:'edit'});
 }else center();
})();
