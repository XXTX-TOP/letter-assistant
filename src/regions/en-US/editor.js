// Optional, scoped entry for the host's region picker. State stays in this mount.
function mountUS(root,{packParts,renderPDF,printDraft,save,modelAPI=letterUS}={}){
 const doc=root.ownerDocument,stash=new Map();
 function el(tag,parent,text){
  const node=doc.createElement(tag);
  if(text!==undefined)node.textContent=text;
  parent.append(node);
  return node;
 }
 const wrap=el('section',root);
 wrap.lang='en-US';wrap.className='us-desk';
 const left=el('div',wrap),right=el('div',wrap);
 el('small',left,'UNITED STATES     /     ENGLISH');
 el('h1',left,'Correspondence');
 const label=el('label',left,'Draft type');
 const picker=el('select',label);
 for(const p of modelAPI.profiles)el('option',picker,p.name).value=p.id;
 picker.value=modelAPI.profiles[0].id;
 const note=el('p',left),form=el('div',left);
 const actions=el('div',right);actions.className='us-actions';
 const word=el('button',actions,'Save Word'),pdf=el('button',actions,renderPDF?'Save PDF':'Print / Save PDF');
 word.type=pdf.type='button';
 const status=el('div',right);status.setAttribute('role','status');
 const hint=el('p',right),sheet=el('article',right);
 sheet.className='us-sheet';sheet.setAttribute('aria-label','Draft preview');
 let inputs={},busy=false,revision=0;
 function fields(){return Object.fromEntries(Object.entries(inputs).map(([k,input])=>[k,input.value]))}
 function preview(){
  revision++;
  const id=picker.value,data=fields();stash.set(id,data);
  sheet.replaceChildren();status.textContent='';
  try{
   const m=modelAPI.model(id,data,false);
   const g=m.page;
   hint.textContent='Letter · 8.5 × 11 in · '+m.face+' '+m.size+' pt · Preview only. Font availability and pagination require verification.';
   Object.assign(sheet.style,{fontFamily:'"'+m.face+'", serif',fontSize:m.size+'pt',padding:g.t/20+'pt 72pt 72pt'});
   for(const row of m.rows){
    const line=el('div',sheet);
    Object.assign(line.style,{minHeight:'1.15em',lineHeight:row.double?'2.3':'1.15',
     marginBottom:(row.after??1)*1.2+'em',fontWeight:row.bold?'bold':'normal',
     marginLeft:row.sign?'50%':'0',textAlign:row.center?'center':'left'});
    if(row.right)el('span',line,row.right).style.float='right';
    if(row.label){
     line.style.display='grid';line.style.gridTemplateColumns=(id==='fhwa-memo'?108:90)+'pt 1fr';
     el('span',line,row.label+':');
    }
    if(row.purpose){
     el('span',line,'Subject: ');
     el('strong',line,row.purpose+': ').style.textDecoration='underline';
    }
    el('span',line,row.text);
   }
  }catch(e){status.textContent=e.message}
  if(!packParts)status.textContent='DOCX packer unavailable.';
  else if(!renderPDF)status.textContent=printDraft?'Print preview only. Select Letter, 100% scale and no browser headers. Pagination may differ from Word.':'No PDF renderer. Use the local Word file to create a PDF.';
  word.disabled=busy||!packParts;pdf.disabled=busy||!packParts||(!renderPDF&&!printDraft);
 }
 function change(){
  const p=modelAPI.profiles.find(t=>t.id===picker.value);
  note.textContent=p.note+' Draft only. No official stationery, seals or signatures.';
  form.replaceChildren();inputs={};
  for(const spec of p.fields){
   const node=el('label',form,spec.label+(spec.required?'':' (optional)'));
   const input=el(spec.choices?'select':spec.multiline?'textarea':'input',node);
   if(spec.choices)for(const item of spec.choices)el('option',input,item);
   if(spec.key==='date')input.type='date';
   if(spec.multiline)input.rows=spec.key==='body'?8:3;
   input.required=spec.required;
   input.value=stash.get(p.id)?.[spec.key]??spec.choices?.[0]??'';
   input.addEventListener('input',preview);
   inputs[spec.key]=input;
  }
  preview();
 }
 async function exportFile(asPDF){
  if(busy)return;
  const id=picker.value,seq=revision;
  let log;
  busy=true;pdf.disabled=word.disabled=true;
  try{
   for(const input of Object.values(inputs))if(!input.reportValidity())return;
   if(asPDF&&!renderPDF&&printDraft){printDraft(modelAPI.model(id,fields()));return}
   log=globalThis.letterLog?.operation?.('REGION_BUILD','web','pack');
   const blob=await modelAPI.docx(id,fields(),packParts);
   log?.ok();
   const output=asPDF?await renderPDF(blob):blob;
   if(!output||!output.size)throw Error('Empty output');
   if(seq!==revision)return;
   const name=id+(asPDF?'.pdf':'.docx');
   if(save)await save(output,name);
   else{
    const url=URL.createObjectURL(output),a=doc.createElement('a');
    a.download=name;a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
   }
  }catch(e){log?.fail();if(seq===revision)status.textContent=e.message}
  finally{
   busy=false;word.disabled=!packParts;pdf.disabled=!packParts||(!renderPDF&&!printDraft);
  }
 }
 picker.onchange=change;
 word.onclick=()=>exportFile(false);pdf.onclick=()=>exportFile(true);
 change();
 return ()=>{revision++;stash.clear();wrap.remove()};
}
if(typeof module!=='undefined')module.exports=mountUS;
