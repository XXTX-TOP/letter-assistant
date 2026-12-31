// Mount inside a dedicated region panel with editor.css. The host owns persistence.
function mountEnSG(root, {packParts, save, print}={}) {
  const api=letterEnSG;
  const drafts=new Map();
  root.lang=api.locale;
  root.classList.add('sg-workspace');
  root.innerHTML=`<section class="sg-controls">
    <small>Singapore · English</small><h1>Public correspondence</h1>
    <p>Independent templates. No connection to LetterSG. Check all details. Save your work before closing this page.</p>
    <label>Template<select name="kind"></select></label>
    <button type="button" data-example>Load example in blank form</button>
    <form></form>
    <label>Document font<select name="font"></select></label>
    <p data-font></p>
    <div class="sg-actions"><button data-word>Save Word</button><button data-print>Print / Save PDF</button></div>
    <p role="status"></p></section>
    <section class="sg-canvas" aria-label="Live preview"><article></article></section>`;
  const q=s=>root.querySelector(s);
  const kind=q('[name=kind]'), font=q('[name=font]'), form=q('form'), status=q('[role=status]');
  const example=q('[data-example]'), word=q('[data-word]'), pdf=q('[data-print]');
  for(const [id,label] of Object.entries(api.templates)) kind.add(new Option(label,id));
  // Canvas measurement is advisory only. It cannot detect every glyph substitution.
  const ctx=document.createElement('canvas').getContext('2d');
  const width=face=>{ctx.font='24px '+face;return ctx.measureText('MWii ABC 012345').width;};
  for(const face of api.fonts) font.add(new Option(face,face));
  if(ctx) font.value=api.fonts.find(f=>width('"'+f+'", monospace')!==width('monospace')) || api.fonts[0];
  const snapshot=()=>Object.fromEntries(new FormData(form));
  const unavailable=[];
  if(typeof packParts!=='function'||typeof save!=='function') { word.disabled=true; unavailable.push('Word export is unavailable.'); }
  if(typeof print!=='function') { pdf.disabled=true; unavailable.push('Printing and PDF export are unavailable.'); }
  function refresh() {
    const values=snapshot();
    drafts.set(kind.value,values);
    example.disabled=Object.values(values).some(s=>s.length);
    status.textContent=unavailable.join(' ');
    const {blocks,errors}=api.compose(kind.value,values);
    for (const el of form.querySelectorAll('input,textarea')) {
      el.setCustomValidity(errors[el.name]||'');
      if(el.type==='date') el.nextElementSibling.textContent=api.date(el.value);
    }
    const paper=q('article');
    paper.style.fontFamily='"'+font.value+'", sans-serif';
    q('[data-font]').textContent=(!ctx||width('"'+font.value+'", monospace')===width('monospace')
      ?'This font may be missing. Choose another font. ':'')+'Fonts are not embedded. Check page breaks in the final file.';
    paper.replaceChildren(...blocks.map(b=>{
      const p=document.createElement('p');
      p.textContent=b.text;
      p.style.cssText='font-size:'+b.size+'pt;margin:0 0 '+b.gap+'pt;text-align:'+(b.centre?'center':'left')+
        (b.bold?';font-weight:bold;color:#174d51':'')+(b.keep?';break-after:avoid':'');
      return p;
    }));
  }
  function select(values=drafts.get(kind.value)||{}) {
    form.replaceChildren();
    for(const field of api.schema(kind.value)) {
      const label=document.createElement('label');
      label.textContent=field.label+(field.required?'':' (optional)');
      const el=document.createElement(field.type==='textarea'?'textarea':'input');
      if(field.type!=='textarea') el.type=field.type;
      else el.rows=field.key==='body'?6:3;
      el.name=field.key;
      el.required=field.required;
      if (el.name==='postcode') el.inputMode='numeric';
      el.value=values[field.key]||'';
      label.append(el);
      if (field.type==='date') label.append(document.createElement('small'));
      form.append(label);
    }
    refresh();
  }
  kind.onchange=()=>select();
  form.oninput=font.onchange=refresh;
  form.onsubmit=e=>e.preventDefault();
  example.onclick=()=>{if(!example.disabled) select(api.sample(kind.value));};
  word.onclick=async()=>{
    if(!form.reportValidity())return;
    const id=kind.value;
    const log=globalThis.letterLog?.operation?.('REGION_BUILD','web','pack');
    try {
      const blob=await api.docx(id,snapshot(),packParts,font.value);
      log?.ok();
      await save(blob,'en-SG-'+id+'.docx');
    } catch(e) {log?.fail();status.textContent='Word export failed. '+e.message;}
  };
  pdf.onclick=()=>{if(form.reportValidity())print(q('article'));};
  select();
  return {snapshot:()=>({locale:api.locale,kind:kind.value,values:snapshot(),font:font.value})};
}
