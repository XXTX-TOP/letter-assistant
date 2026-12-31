// Standalone integration example. The production app can mount controls.js by itself.
((l,ui,docs,coverage)=>{
 'use strict';
 const el=id=>document.getElementById(id);
 const key=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
 const shown=el('sample');
 const sampleMO=()=>docs.create({document:'zh-MO',secondary:'pt-MO',region:'MO',pageBreak:true},true);
 let draft=document.body.dataset.example==='mo'?sampleMO():docs.create({document:'auto'});
 let revision=0,opening=0,checking=0,fontMap=null,probeName='',focused='first',renderJob=0,example=false;
 let action=null,fontFile=null,fontFailure='';
 const fields={};
 // One cursor bookmark for this tab. No draft text, filenames or identifiers in Web Storage.
 const cursorKey='letter.office.cursor.v1';
 let editing='body',cursorSave=0;
 const editorFor=name=>name==='number'?el(name):Object.prototype.hasOwnProperty.call(fields,name)?fields[name]:null;
 async function identity(text){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
 }
 async function rememberCursor(text){
  const serial=++cursorSave;
  try{
   const field=editorFor(editing);
   const pos={part:focused,field:editing,start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection};
   pos.id=await identity(text);
   if(serial===cursorSave)sessionStorage.setItem(cursorKey,JSON.stringify(pos));
  }catch{} // Storage and Web Crypto are optional. Saving and opening stay available.
 }
 async function savedCursor(text,d){
  try{
   const pos=JSON.parse(sessionStorage.getItem(cursorKey));
   if(!pos||typeof pos.field!=='string'||!editorFor(pos.field)||
      !(pos.part==='first'||(pos.part==='second'&&d.secondary))||
      !['none','forward','backward'].includes(pos.direction))return;
   const value=pos.field==='number'?d.number:d[pos.part][pos.field];
   if(!Number.isInteger(pos.start)||!Number.isInteger(pos.end)||pos.start<0||
      pos.end<pos.start||pos.end>value.length)return;
   if(pos.id===await identity(text))return pos;
  }catch{}
 }
 let storage,storageError=false;
 try{storage=window.localStorage}catch{storageError=true}
 const settings=ui.mount(el('choices'),{
  initial:{document:draft.document,region:draft.region,paper:draft.paper},storage,
  onChange(state,changed){
   if(changed!=='ui'){
    draft.document=state.document;draft.region=state.region;draft.paper=state.paperSetting;
    touch();
   }
   translate(state);
  }
 });
 let lang=settings.state().ui;
 const t=(name,tokens)=>l.text(lang,name,tokens);
 function status(code,tokens,warning=false){
  action={code,tokens,warning};
  const out=el('action');
  out.textContent=code?t(code,tokens):'';
  out.dataset.warning=String(warning);
 }
 function touch(){
  revision++;
  example=false;shown.hidden=true;
  status('status.changed');
  // Keep the edit control (and its IME composition) alive while the preview is redrawn.
  if(!renderJob)renderJob=requestAnimationFrame(refresh);
 }
 function message(issue){
  const name=issue.section?l.languageName(issue.section==='second'?draft.secondary:draft.document)+' · ':'';
  const field=issue.field==='secondary'?'settings.secondary':'field.'+issue.field;
  return name+t(issue.code,{field:issue.field?t(field):'',name:issue.field||''});
 }
 function blocking(){
  const issue=docs.validate(draft)[0];
  if(!issue)return false;
  if(issue.section){showPart(issue.section);reveal()}
  const control=fields[issue.field]||el(issue.field);
  if(control){control.setAttribute('aria-invalid','true');control.focus()}
  status('status.invalid',null,true);
  refresh();
  return true;
 }
 function showPart(which){
  focused=which==='second'&&draft.secondary?'second':'first';
  const tag=focused==='second'?draft.secondary:draft.document;
  for(const part of ['first','second'])el(part).setAttribute('aria-pressed',String(part===focused));
  for(const [name,control] of Object.entries(fields)){
   control.lang=tag;
   control.value=draft[focused][name];
   control.removeAttribute('aria-invalid');
  }
  for(const control of [el('number'),el('date'),el('secondary')])control.removeAttribute('aria-invalid');
  updateCount();
 }
 function updateCount(){
  el('count').textContent=t('status.text')+' '+l.formatNumber(Array.from(draft[focused].body).length,lang);
 }
 function lookup(){
  if(!el('catalogPanel').open)return;
  const names=el('names'),ids=Object.keys(letterLocaleResources.catalog);
  const matches=ui.entries(ids,lang,el('search').value);
  const order=new Map(l.sort(matches.map(m=>m.label),lang).map((x,i)=>[x,i]));
  names.replaceChildren();
  for(const {id,label} of matches.sort((a,b)=>order.get(a.label)-order.get(b.label))){
   const row=key('li',label);
   if(id!==label){
    const original=key('small',id);original.lang='zh-Hans-CN';row.append(original);
   }
   names.append(row);
  }
  if(!matches.length)names.append(key('li',t('status.noResults')));
 }
 function translate(s){
  lang=s.ui;
  document.documentElement.lang=lang;
  document.documentElement.dir=s.dir;
  ui.updateLabels(document,lang);
  el('kind').value=draft.kind;
  el('secondary').value=draft.secondary;
  el('pageBreak').checked=draft.pageBreak;
  el('tabs').hidden=el('split').hidden=!draft.secondary;
  for(const part of ['first','second']){
   const tag=part==='first'?draft.document:draft.secondary;
   el(part).textContent=l.languageName(tag);
   el(part).lang=tag;
  }
  const tag=focused==='second'?draft.secondary:draft.document;
  for(const field of Object.values(fields))field.lang=tag;
  fields.to.required=draft.kind==='函';
  const warnings=[];
  if(s.unavailable||storageError)warnings.push(t('error.storage'));
  if(s.issues.includes('uiFallback'))warnings.push(t('status.uiFallback',{lang:l.languageName(lang)}));
  if([lang,draft.document,draft.secondary].filter(Boolean).some(tag=>Object.values(l.capabilities(tag)).includes(false)))
   warnings.push(t('status.intl'));
  el('localeWarning').textContent=warnings.join(' ');
  if(action)status(action.code,action.tokens,action.warning);
  lookup();refresh();
 }
 function fontStatus(sections){
  const result=el('fontCheck');
  el('forget').hidden=!fontFile&&!fontFailure;
  result.dataset.warning=String(!!fontFailure);
  if(fontFailure){result.textContent=t(fontFailure);return}
  if(!fontMap){result.textContent=t(fontFile?'prompt.face':'status.glyphUnknown');return}
  try{
   const f=coverage.inspect(sections.flatMap(s=>s.items.map(p=>p.text)).join('\n'),fontMap);
   result.dataset.warning=String(f.state!=='mapped');
   const face=el('face').value;
   const title=face!==''?fontFile.names[Number(face)]:fontFile.names[0];
   const parts=[probeName];
   if(title)parts.push(title);
   parts.push(t('status.checkCount',{count:l.formatNumber(f.count,lang)}));
   if(f.state==='mapped')parts.push(t('status.glyphOK'));
   if(f.state==='unknown')parts.push(t('status.glyphUnknown'));
   if(f.missing.length){
    const codes=f.missing.map(code=>String.fromCodePoint(parseInt(code.slice(2),16))+' ('+code+')').join(' · ');
    parts.push(t('status.glyphMissing',{codes}));
   }
   if(f.unverified.length)parts.push(t('status.glyphPartial',{codes:f.unverified.join(' ')}));
   result.textContent=parts.join(' · ');
  }catch{
   fontMap=null;fontFailure='error.font';
   result.textContent=t('error.font');result.dataset.warning='true';
  }
 }
 function refresh(){
  if(renderJob)cancelAnimationFrame(renderJob);
  renderJob=0;updateCount();
  const issue=docs.validate(draft)[0];
  el('valid').textContent=issue?message(issue):t('status.ready');
  el('valid').dataset.warning=String(!!issue);
  const {sections}=docs.plan(draft);
  const plate=el('paper'),{width,height,margin,paper}=sections[0].profile;
  plate.lang=draft.document;
  plate.style.setProperty('--paper',width+'mm');
  plate.style.setProperty('--height',height+'mm');
  plate.style.setProperty('--inset',margin+'mm');
  plate.style.setProperty('--points',String(width*72/25.4));
  plate.style.setProperty('--ratio',height*100/width+'cqw');
  plate.style.setProperty('--relative',String(margin/width));
  el('stock').textContent=paper+' · '+l.formatNumber(width,lang)+' × '+l.formatNumber(height,lang)+' mm';
  const current=sections.find(s=>s.key===focused)||sections[0];
  el('stamp').textContent=current.items[current.items.length-1].text;
  el('stamp').lang=current.profile.document;
  const rule='@page {size:'+width+'mm '+height+'mm; margin:'+margin+
   'mm; @bottom-center {content:counter(page);font:10pt serif;color:black}}';
  if(el('pageSize').textContent!==rule)el('pageSize').textContent=rule;
  const stack=[],fragment=document.createDocumentFragment();
  let sheet;
  for(const {profile,items,key:part} of sections){
   if(!sheet||items[0].pageBefore){
    sheet=document.createElement('div');sheet.className='sheet';fragment.append(sheet);
   }
   const sec=document.createElement('section');
   sec.lang=profile.document;
   sec.dataset.part=part;
   const {latin,east}=docs.typefaces(profile);
   stack.push(latin,east);
   const names=[latin,east,...profile.fonts.latin,...profile.fonts.eastAsia];
   sec.style.fontFamily=Array.from(new Set(names),n=>'"'+n+'"').join(',')+',serif';
   for(const item of items){
    const p=key('p',item.text);
    p.dataset.field=item.field;
    for(const [name,value] of Object.entries({size:item.size,line:item.line/20,before:item.before/20,after:item.after/20}))
     p.style.setProperty('--'+name,String(value));
    p.style.textAlign=item.align==='both'?'justify':item.align;
    p.style.textIndent=item.indent+'em';
    if(item.bold)p.style.fontWeight='bold';
    if(item.keep)p.dataset.keep='';
    if(item.together)p.dataset.together='';
    sec.append(p);
   }
   sheet.append(sec);
  }
  plate.replaceChildren(fragment);
  el('fonts').textContent=Array.from(new Set(stack)).join(' · ');
  fontStatus(sections);
  el('formats').textContent=sections.map(({profile:p})=>{
   const stamp=draft.date&&/^\d{4}-\d{2}-\d{2}$/u.test(draft.date)?draft.date:'2000-01-01';
   return l.languageName(p.document)+' · '+l.formatDate(stamp,p.document)+' · '+
    l.formatNumber(12345.67,p.document)+' · '+p.punctuation.quotes.join('…');
  }).join('\n');
 }
 function load(next,isExample=false,cursor){
  draft=docs.restore(next);
  revision++;opening++;clearFont();
  example=isExample;shown.hidden=!example;
  document.querySelector('.viewport').scrollTop=0;
  el('date').value=draft.date;
  el('number').value=draft.number;
  showPart(cursor?.part||'first');
  editing=cursor?.field||'body';
  action=null;translate(settings.load(draft));
  if(cursor){
   const field=editorFor(editing);
   field.focus();
   field.setSelectionRange(cursor.start,cursor.end,cursor.direction);
   reveal();
  }
  status('');
 }
 const hasText=()=>draft.number||[draft.first,draft.second].some(part=>Object.values(part).some(Boolean));
 function discard(){return !hasText()||example||window.confirm(t('prompt.replace'))}
 function save(blob,name){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;
  document.body.append(a);
  try{a.click();status('status.download')}
  finally{a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
 }
 async function readDraft(file){
  const token=++opening,before=revision;
  if(file.size>1024*1024)return status('error.tooLarge',null,true);
  try{
   const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
   if(token!==opening)return;
   if(revision!==before)return status('error.changed',null,true);
   const next=docs.restore(text),cursor=await savedCursor(text,next);
   if(token!==opening)return;
   if(revision!==before)return status('error.changed',null,true);
   if(discard()){load(next,false,cursor);status('status.loaded')}
  }catch(err){
   if(token===opening)status(err.code==='error.unsupported'?'status.unsupported':'error.draft',null,true);
  }
 }
 function clearFont(){
  checking++;fontMap=null;fontFile=null;fontFailure='';probeName='';
  el('faceLabel').hidden=true;
  el('face').options.length=1;
  el('face').value='';
 }
 function selectFace(){
  const choice=el('face').value;
  try{
   fontFailure='';
   if(choice)fontMap=fontFile.select(Number(choice));
   else fontMap=fontFile.names.length===1?fontFile.select():null;
  }catch{fontMap=null;fontFailure='error.font'}
  refresh();
 }
 async function readFont(file){
  clearFont();
  const token=checking;
  if(file.size>coverage.limit){fontFailure='error.tooLarge';refresh();return}
  el('fontCheck').textContent=t('status.checking');
  try{
   const data=await file.arrayBuffer();
   if(token!==checking)return;
   fontFile=coverage.open(data);probeName=file.name;
   if(fontFile.names.length>1){
    fontFile.names.forEach((name,i)=>{
     const opt=key('option','#'+(i+1)+(name?' · '+name:''));
     opt.value=String(i);el('face').append(opt);
    });
    el('faceLabel').hidden=false;
   }
   selectFace();
  }catch{
   if(token===checking){fontFailure='error.font';refresh()}
  }
 }
 for(const [id,handler] of [['fontFile',readFont],['draftFile',readDraft]]){
  el(id).onchange=e=>{
   const file=e.target.files[0];e.target.value='';
   if(file)handler(file);
  };
 }
 for(const tag of l.supported){
  const option=key('option',l.languageName(tag));option.lang=option.value=tag;
  el('secondary').append(option);
 }
 for(const [name,limit] of Object.entries(docs.fields)){
  const label=document.createElement('label'),title=key('span','');
  title.dataset.laText='field.'+name;
  const field=fields[name]=document.createElement(name==='body'?'textarea':'input');
  field.id='draft-'+name;
  field.autocomplete='off';field.maxLength=limit;
  field.required=['title','body','sender'].includes(name);
  if(name==='body'){field.rows=6;field.dataset.laPlaceholder='prompt.body'}
  field.onfocus=()=>{editing=name};
  field.oninput=()=>{
   draft[focused][name]=field.value;field.removeAttribute('aria-invalid');touch();
  };
  label.append(title,field);el('fields').append(label);
 }
 el('number').onfocus=()=>{editing='number'};
 for(const name of ['kind','date','number','pageBreak']){
  el(name).addEventListener(name==='kind'?'change':'input',e=>{
   draft[name]=name==='pageBreak'?e.target.checked:e.target.value;
   e.target.removeAttribute('aria-invalid');
   fields.to.required=draft.kind==='函';
   touch();
  });
 }
 el('secondary').onchange=e=>{
  const tag=e.target.value;
  if(!tag&&Object.values(draft.second).some(Boolean)){
   if(!window.confirm(t('prompt.remove'))){e.target.value=draft.secondary;return}
   draft.second=docs.create().second;
  }
  draft.secondary=tag;
  if(!tag)draft.pageBreak=false;
  e.target.removeAttribute('aria-invalid');
  showPart(tag?'second':'first');touch();translate(settings.state());reveal();
 };
 function reveal(){
  const vp=document.querySelector('.viewport'),section=el('paper').querySelector('[data-part="'+focused+'"]');
  if(!section||vp.scrollHeight<=vp.clientHeight)return;
  const target=draft.pageBreak?section.parentElement:section;
  vp.scrollTop=focused==='first'?0:vp.scrollTop+target.getBoundingClientRect().top-vp.getBoundingClientRect().top-16;
 }
 for(const part of ['first','second'])el(part).onclick=()=>{showPart(part);refresh();reveal()};
 el('new').onclick=()=>{if(discard())load(docs.create({...draft,date:undefined,number:''}))};
 el('example').onclick=()=>{if(discard())load(docs.create({...draft,date:undefined,number:''},true),true)};
 el('mo').onclick=()=>{if(discard())load(sampleMO(),true)};
 el('open').onclick=()=>el('draftFile').click();
 el('probe').onclick=()=>el('fontFile').click();
 el('face').onchange=selectFace;
 el('forget').onclick=()=>{clearFont();refresh()};
 el('search').oninput=lookup;
 el('catalogPanel').ontoggle=lookup;
 el('save').onclick=()=>{
  try{
   const text=JSON.stringify(docs.restore(draft),null,2);
   save(new Blob([text],{type:'application/json'}),'letter-'+draft.date+'.json');
   rememberCursor(text);
  }catch{status('error.download',null,true)}
 };
 el('docx').onclick=async()=>{
  if(blocking())return;
  const before=revision;
  el('docx').disabled=true;
  const log=globalThis.letterLog?.operation?.('REGION_BUILD','web','pack');
  try{
   const blob=await docs.docx(docs.restore(draft));
   log?.ok();
   if(before!==revision)return status('error.exportChanged',null,true);
   save(blob,'letter-'+draft.date+'.docx');
  }catch(err){
   log?.fail();
   if(err.code==='error.dependency')status(err.code,{name:err.field},true);
   else status('error.docx',null,true);
  }finally{el('docx').disabled=false}
 };
 el('pdf').onclick=()=>{
  if(blocking())return;
  refresh();status('prompt.print');
  try{window.print()}catch{status('error.pdf',null,true)}
 };
 load(draft,document.body.dataset.example==='mo');
})(letterLocale,letterLocaleUI,letterLocaleDocument,letterLocaleCoverage);
