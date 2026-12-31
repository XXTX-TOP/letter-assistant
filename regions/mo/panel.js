(()=>{
'use strict';
const el=id=>document.getElementById(id);
const {kinds,labels,sample,layout,faces,parts,missing}=window.LetterMacau;
const drafts=new Map(),kind=el('kind'),lang=el('lang'),profile=el('profile');
const status=el('status'),word=el('word'),print=el('print'),sheets=el('sheets');
const canvas=document.createElement('canvas').getContext('2d');
function available(font,text){
  return ['monospace','sans-serif'].some(base=>{
    canvas.font='42px '+base;
    const probe=text+' Wi8.';
    const a=canvas.measureText(probe);
    canvas.font='42px "'+font+'", '+base;
    const b=canvas.measureText(probe);
    return ['width','actualBoundingBoxAscent','actualBoundingBoxDescent'].some(k=>Math.abs(a[k]-b[k])>.05);
  });
}
for(const [k,pair] of Object.entries(kinds))kind.add(new Option(pair.join(' · '),k));
for(const [k,pair] of Object.entries(faces))profile.add(new Option(k+' · '+pair.join(' + '),k));
profile.value=/Win/.test(navigator.platform)?'windows':/Mac/.test(navigator.platform)?'mac':'linux';
let model;
function draw({rows,marks},fonts){
  const sheet=document.createElement('section');
  sheet.className='sheet';
  sheet.style.fontFamily='"'+fonts[1]+'", "'+fonts[0]+'", serif';
  for(const [x,y] of marks){
    const mark=document.createElement('i');
    mark.style.cssText='position:absolute;background:black;left:'+x+'mm;top:'+y+'mm;width:'+(y?2:.2)+'mm;height:'+(y?.2:2)+'mm';
    sheet.append(mark);
  }
  for(const r of rows)for(const c of r.cells){
    const box=document.createElement('div');
    box.className='cell';
    box.lang=c.lang===1?'pt-MO':'zh-MO';
    box.textContent=c.lines.join('\n');
    Object.assign(box.style,{left:c.x+'mm',top:r.y+'mm',width:c.w+'mm',height:r.h+'mm',
      fontSize:c.pt+'pt',lineHeight:c.step+'mm',fontWeight:c.bold?'bold':'normal',
      justifyContent:c.top?'start':'center',textAlign:c.center?'center':c.right?'right':'left'});
    if(c.box)box.style.border='.5pt solid';
    if(c.sides||c.side==='left')box.style.borderLeft='.5pt solid';
    if(c.sides||c.side==='right')box.style.borderRight='.5pt solid';
    sheet.append(box);
  }
  return sheet;
}
function render(){
  word.disabled=print.disabled=true;
  status.className='';
  sheets.replaceChildren();
  try{
    model=layout(drafts.get(kind.value),profile.value,lang.value);
    for(const p of model.pages)sheets.append(draw(p,model.fonts));
    const absent=missing(profile.value,available);
    if(absent.length)throw Error('字型未確認 / Fontes não confirmadas · '+absent.join(', '));
    for(const box of sheets.querySelectorAll('.cell')){
      if(box.scrollWidth>box.clientWidth+1||box.scrollHeight>box.clientHeight+1)throw Error('請縮短欄位 / Reduza o texto');
    }
    print.disabled=false;
    if(typeof makeDocx!=='function')throw Error('缺少 / Em falta · src/docx.js');
    word.disabled=false;
    status.textContent=model.pages.length+' 頁 · A4 · '+model.fonts.join(' + ');
    status.className='ok';
  }catch(e){status.textContent=e.message;}
}
function open(){
  if(!drafts.has(kind.value))drafts.set(kind.value,sample(kind.value));
  const data=drafts.get(kind.value),form=el('fields');
  form.replaceChildren();
  for(const [k,pair] of Object.entries(labels)){
    if(!(k in data))continue;
    const group=document.createElement('fieldset'),head=document.createElement('legend');
    head.textContent=pair.join(' · ');
    group.append(head);
    const bilingual=Array.isArray(data[k]);
    const order=!bilingual?[null]:lang.value==='zh-MO'?[0,1]:[1,0];
    for(const i of order){
      const input=document.createElement(bilingual?'textarea':'input');
      if(bilingual){input.rows=k==='body'?6:2;input.lang=i?'pt-MO':'zh-MO';}
      else input.type=k==='printed'?'month':['date','received'].includes(k)?'date':'text';
      input.value=bilingual?data[k][i]:data[k];
      input.setAttribute('aria-label',bilingual?pair[i]:head.textContent);
      input.oninput=()=>{if(bilingual)data[k][i]=input.value;else data[k]=input.value;render();};
      group.append(input);
    }
    form.append(group);
  }
  render();
}
word.onclick=async()=>{
  try{
    const filename=kind.value+'-MO.docx';
    const blob=await makeDocx({},{}).packParts(parts(model));
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download=filename;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }catch(e){status.className='';status.textContent=e.message;}
};
print.onclick=()=>window.print();
el('fields').onsubmit=e=>e.preventDefault();
kind.onchange=lang.onchange=open;
profile.onchange=render;
open();
})();
