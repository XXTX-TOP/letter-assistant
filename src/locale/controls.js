// Opt-in surface for native/web hosts. Mount in an empty element; draft text never crosses this API.
const letterLocaleUI=(()=>{
 'use strict';
 const l=typeof module!=='undefined'&&module.exports?require('./index.js'):letterLocale;
 const preference='letter.office.ui.v1';
 // The editor has its own label bindings. Only opt-in hosts need these
 // selector tables, shared across subsequent language changes.
 let hostTables;
 function buildHostTables(){
  const hooks={'.top .brand h1':'app.title','#fresh':'menu.new','#open':'menu.open','#backDraft':'menu.back','#save':'menu.save',
   '#importWord':'menu.importWord','#saveWord':'menu.saveWord','#export':'menu.export',
   '#formatRed':'menu.red','#formatClear span':'menu.clear','#fontToggle':'menu.font','#formatBold span':'menu.bold','#formatUnderline span':'menu.underline',
   '#themeMenu [data-theme="light"]':'menu.light','#themeMenu [data-theme="dark"]':'menu.dark',
   '#themeMenu [data-theme="system"]':'menu.auto','.catalogHead strong':'menu.catalogTitle',
   '#fit':'menu.fit','.navs .follow':'menu.follow','#wordSize span:first-child':'menu.wordSize','#review':'menu.review',
   '#layoutProofButton':'menu.proof','#printPdf span':'menu.print','#wordLibrary':'menu.templatesLocal',
   '#filingButton':'menu.ledger','#shelfButton':'menu.recent','#guideButton':'menu.manual','#logButton':'menu.log'};
  const alt={'#railShow':'menu.catalog','#railHide':'menu.hideCatalog','#appearance':'menu.appearance',
   '#formatBold':'menu.bold','#formatUnderline':'menu.underline','#typeFilter':'field.search',
   '#quickTypes':'menu.pins','#catalog':'menu.catalogTitle','#themeMenu':'menu.appearance','#railShade':'menu.hideCatalog',
   '#formatRed':'menu.red','button[data-color="000000"]':'menu.black','button[data-color="0000FF"]':'menu.blue',
   '#formatColor':'menu.custom','#formatClear':'menu.clear','#jumpToggle':'menu.jump','#less':'menu.zoomLess',
   '#plus':'menu.zoomMore','#fit':'menu.fit','#bodyFontMenu':'menu.font','#wordSize':'menu.wordSize','#guideButton':'menu.manual'};
  const titles={'#importWord':'hint.import','#fontToggle':'hint.setFont','#formatClear':'hint.clear',
   'label.picker':'menu.custom','#logButton':'hint.log'};
  const shortcuts={'#railShow':'⌘ / Ctrl + K','#typeFilter':'⌘ / Ctrl + K','#guideButton':'F1',
   '#formatBold':'Ctrl / ⌘ B','#formatUnderline':'Ctrl / ⌘ U'};
  return {hooks,alt,titles,shortcuts};
 }
 // Unknown host keys keep the visible label. A missing translation must not replace DOM content with its key.
 function label(ui,key,previous){
  const value=l.text(ui,key);
  return value===key?previous:value;
 }
 function updateLabels(root,ui){
  for(const el of root.querySelectorAll('[data-la-text]')){
   const value=label(ui,el.dataset.laText);
   if(value!==undefined)el.textContent=value;
  }
  for(const el of root.querySelectorAll('[data-la-placeholder]')){
   const value=label(ui,el.dataset.laPlaceholder);
   if(value!==undefined)el.placeholder=value;
  }
  for(const el of root.querySelectorAll('[data-la-label]')){
   const value=label(ui,el.dataset.laLabel);
   if(value!==undefined)el.setAttribute('aria-label',value);
  }
  for(const el of root.querySelectorAll('[data-la-template]')){
   const id=el.dataset.laTemplate;
   el.textContent=l.templateName(id,ui,el.textContent||id);
  }
 }
 // Stable chrome only. Some old native routes still use button.textContent as a key.
 // The host must bind entries by ID before it localises pins; never walk body text.
 function hostChrome(root,ui){
  const {hooks,alt,titles,shortcuts}=hostTables??=buildHostTables();
  for(const [selector,key] of Object.entries(hooks)){
   const el=root.querySelector(selector);
   const node=el&&Array.from(el.childNodes).find(n=>n.nodeType===3&&n.data.trim());
   if(node)node.data=label(ui,key,node.data);
  }
  const toggle=root.querySelector('#chooseType'),name=toggle?.querySelector('span');
  if(name)name.textContent=label(ui,toggle.getAttribute('aria-expanded')==='true'?'menu.pins':'menu.allTemplates',name.textContent);
  for(const [selector,key] of Object.entries(alt)){
   const el=root.querySelector(selector);
   if(!el)continue;
   const value=label(ui,key);
   if(value===undefined)continue;
   el.setAttribute('aria-label',value);
   if(el.hasAttribute('title'))el.title=value+(shortcuts[selector]?' ('+shortcuts[selector]+')':'');
   if(el.hasAttribute('placeholder'))el.placeholder=value;
  }
  for(const [selector,key] of Object.entries(titles)){
   const el=root.querySelector(selector);
   if(el)el.title=label(ui,key,el.title);
  }
 }
 function entries(ids,ui,query=''){
  const search=query.trim().normalize('NFC').toLowerCase();
  return Array.from(ids,id=>({id,label:l.templateName(id,ui)}))
   .filter(({id,label})=>!search||[id,label].some(a=>a.normalize('NFC').toLowerCase().includes(search)));
 }
 function mount(root,{initial={},languages,storage,onChange=()=>{}}={}){
  if(!root||root.childNodes.length)throw new TypeError('locale.mount');
  const doc=root.ownerDocument,view=doc.defaultView;
  const selects={},names={},callbacks=[];
  const connect=(target,event,handler)=>{
   target.addEventListener(event,handler);
   callbacks.push(()=>target.removeEventListener(event,handler));
  };
  let stored='',unavailable=false;
  if(storage)try{stored=storage.getItem(preference)||''}catch{unavailable=true}
  const current=l.resolve(initial,languages);
  if(current.issues.some(s=>!['uiFallback','documentFallback'].includes(s)))throw new RangeError('error.unsupported');
  const choice={ui:initial.ui??l.normalize(stored)??'auto',document:current.document,region:current.region,paper:initial.paper??'auto'};
  let invalidUI=!!(initial.ui&&initial.ui!=='auto'&&!l.normalize(initial.ui)||initial.ui==null&&stored&&!l.normalize(stored));
  const state=()=>{
   const resolved=l.resolve(choice,languages);
   const issues=invalidUI?['uiFallback']:resolved.issues;
   return {...resolved,issues,uiSetting:choice.ui,paperSetting:choice.paper,unavailable};
  };
  function render(){
   const s=state();
   root.lang=s.ui;
   root.dir=s.dir;
   for(const k of Object.keys(selects)){
    names[k].textContent=l.text(s.ui,'settings.'+k);
    const opt=selects[k].options;
    if(k==='region')for(const item of opt)item.textContent=l.text(s.ui,'region.'+item.value);
    if(k==='paper')opt[0].textContent=l.text(s.ui,'settings.default')+' ('+l.profile(s.document,s.region).paper+')';
    if(k==='ui'){
     opt[0].textContent=l.text(s.ui,'menu.auto');
     if(choice.ui==='auto'){
      const locale=doc.createElement('small');
      locale.textContent=l.languageName(s.ui);locale.lang=s.ui;
      names.ui.append(' ',locale);
     }
    }
    selects[k].value=choice[k];
    selects[k].title=selects[k].selectedOptions[0].textContent;
   }
   return s;
  }
  // Programmatic language changes use the same persistence and notification path
  // as the picker, without synthesising a document edit or a change event.
  function setUI(tag){
   const value=tag==='auto'?'auto':l.normalize(tag);
   if(!value)return false;
   choice.ui=value;
   invalidUI=false;
   if(storage){
    try{
     if(value==='auto')storage.removeItem(preference);
     else storage.setItem(preference,value);
     unavailable=false;
    }catch{unavailable=true}
   }
   onChange(render(),'ui');
   return true;
  }
  function select(k,ids){
   const el=selects[k]=doc.createElement('select');
   el.dataset.laChoice=k;
   for(const id of ids){
    const option=doc.createElement('option');
    option.value=id;
    option.textContent=l.languageName(id);
    if(l.supported.includes(id))option.lang=id;
    el.append(option);
   }
   const label=doc.createElement('label');
   names[k]=doc.createElement('span');
   label.append(names[k],el);root.append(label);
   connect(el,'change',()=>{
    if(k==='ui'){setUI(el.value);return}
    choice[k]=el.value;
    onChange(render(),k);
   });
  }
  if(choice.ui!=='auto')choice.ui=l.normalize(choice.ui)||current.ui;
  select('ui',['auto',...l.supported]);
  select('document',l.supported);
  select('region',l.regionIds);
  select('paper',['auto','A4','Letter']);
  if(view)connect(view,'languagechange',()=>{if(choice.ui==='auto')onChange(render(),'ui')});
  render();
  return {
   state,setUI,
   // Loading another document never reuses the author's UI language.
   load({document,region,paper}){
    const next=l.profile(document,region,paper);
    Object.assign(choice,{document:next.document,region:next.region,paper:paper||'auto'});
    return render();
   },
   destroy(){callbacks.forEach(stop=>stop());root.replaceChildren()}
  };
 }
 return Object.freeze({mount,entries,hostChrome,updateLabels});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterLocaleUI;
