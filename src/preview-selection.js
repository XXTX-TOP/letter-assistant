// Resolve a DOM selection once, when the user finishes selecting. Offsets in
// the DOM, textarea and saved rich runs all count UTF-16 code units.
function makePreviewSelection({accept,reset,command}){
 const paper=$('sheets'),imported=$('wordPaper'),bar=$('formatBar');
 const panel=document.createElement('div');
 panel.id='previewTools';panel.setAttribute('role','toolbar');panel.setAttribute('aria-label','预览文字格式');panel.hidden=true;
 for(const [cmd,text] of [['replace','只改选中内容'],['slot','设为填写项'],['bold','加粗'],['color','标红'],['underline','下划线'],['clear','清除']]){
  const b=document.createElement('button');b.type='button';b.dataset.action=cmd;b.textContent=text;
  b.onmousedown=e=>e.preventDefault();
  b.onclick=()=>command(cmd,cmd==='color'?'FF0000':undefined);panel.append(b);
 }
 document.body.append(panel);
 const inside=node=>paper.contains(node)||imported.contains(node);
 const source=el=>el&&(el.nodeType===1?el:el.parentElement)?.closest('[data-ref],.para[data-offset],.docP,.subject,.greeting,.sigline,[data-source],[data-origin],td[data-field],.offices td');
 const index=(el,node,pos)=>{
  const range=document.createRange();range.selectNodeContents(el);range.setEnd(node,pos);
  return range.toString().length;
 };
 // Prefix labels, split pages and repeated words cannot be located safely by
 // searching for the selected phrase alone. Verify the entire mapped segment.
 function direct(el,raw,first,last,offset=0){
  if(!el||!raw||first>=last||offset+first<0||offset+last>el.value.length)return;
  if(raw.slice(first,last)!==el.value.slice(first+offset,last+offset))return;
  return {el,a:first+offset,b:last+offset};
 }
 function unique(el,raw,a,b){
  if(!el?.value.trim())return;
  const v=el.value.trim(),i=raw.indexOf(v),j=el.value.indexOf(raw);
  if(i>=0&&raw.lastIndexOf(v)===i)return direct(el,raw,a,b,el.value.indexOf(v)-i);
  if(j>=0&&el.value.lastIndexOf(raw)===j)return direct(el,raw,a,b,j);
 }
 function formField(path){
  if(!/^[A-Za-z0-9.]+$/.test(path))return;
  const key=path.split('.');
  return $('docEditor').querySelector('[data-rich-path="'+path+'"]')||
   (key.length===1?$('docEditor').querySelector('[data-doc="'+path+'"]'):
    key.length===2&&['rect','request'].includes(key[0])?$('docEditor').querySelector('[data-'+key[0]+'="'+key[1]+'"]'):null);
 }
 function resolve(r){
  const x=source(r.startContainer),y=source(r.endContainer);
  if(!x||!y)return;
  const a=index(x,r.startContainer,r.startOffset),b=index(y,r.endContainer,r.endOffset);
  const raw=x.textContent;
  if(x.hasAttribute('data-offset')&&y.hasAttribute('data-offset')&&x.matches('.para,.docP')&&y.matches('.para,.docP')){
   const el=$(x.matches('.docP')?'docBody':'body');
   const lo=Number(x.dataset.offset),hi=Number(y.dataset.offset);
   if(el.value.slice(lo,lo+raw.length)!==raw||el.value.slice(hi,hi+y.textContent.length)!==y.textContent)return;
   return {el,a:lo+a,b:hi+b};
  }
  if(x!==y&&(!x.matches('.docP')||x.dataset.block!==y.dataset.block))return;
  if(imported.contains(x))return direct(wordSession.inputForIndex(Number(x.dataset.ref)),raw,a,b);
  if(x.matches('.docP')){
   const pos=Number(x.dataset.block),start=a+Number(x.dataset.shift),end=b+Number(y.dataset.shift);
   const d=projectDocs.normalize(projectUI.get()),block=projectDocs.model(d,true).items[pos];
   if(!block||block.type!=='p'||block.field!==x.dataset.field||!block.text.startsWith(raw,Number(x.dataset.shift))||
      !block.text.startsWith(y.textContent,Number(y.dataset.shift))||end>block.text.length)return;
   const anchor='generated.p'+pos;
   if(d.marks?.[anchor]?.some(([a,b])=>a<end&&start<b))return {path:anchor,value:block.text,a:start,b:end};
   for(const [key,from,len,at] of block.links||[]){
    if(start<from||end>from+len)continue;
    const el=formField(key);
    if(!el||el.inputMode==='numeric'||el.inputMode==='decimal'||!el.matches('textarea,input:not([type]),input[type=text]'))continue;
    const extra=el.value.length-el.value.trimStart().length;
    const shifted=el.value===textMarks.lookup(d,key)?0:extra;
    const result=direct(el,block.text,start,end,at-from+shifted);
    if(result)return result;
   }
   // Generated titles, labels and calculated values have no editable field.
   // Preserve a mark only while the complete rendered paragraph matches.
   return {path:anchor,value:block.text,a:start,b:end};
  }
  if(x.dataset.origin){
   const el=formField(x.dataset.origin);
   if(x.dataset.start!=='')return direct(el,raw,a,b,Number(x.dataset.start)-Number(x.dataset.prefix)+(el?el.value.length-el.value.trimStart().length:0));
   return unique(el,raw,a,b);
  }
  if(x.matches('td[data-field]'))return unique(formField(x.dataset.field),raw,a,b);
  if(x.matches('.subject'))return unique($('subject'),raw,a,b);
  if(x.matches('.greeting'))return unique($('to'),raw,a,b);
  if(x.matches('.sigline'))return unique($('org'),raw,a,b)||unique($('branch'),raw,a,b);
  if(x.dataset.source)return unique($(x.dataset.source),raw,a,b);
  if(x.matches('.offices td')){
   const second=x.parentElement.rowIndex===1;
   if(x.cellIndex===1)return second?unique($('to'),raw,a,b):unique($('org'),raw,a,b)||unique($('branch'),raw,a,b);
   if(x.cellIndex===3)return unique($(second?'receiver':'agent'),raw,a,b);
  }
 }
 function show(rect){
  panel.hidden=false;
  const w=panel.offsetWidth,h=panel.offsetHeight;
  panel.style.left=Math.max(6,Math.min(innerWidth-w-6,rect.left+(rect.width-w)/2))+'px';
  panel.style.top=Math.max(6,Math.min(innerHeight-h-6,rect.top>h+10?rect.top-h-7:rect.bottom+7))+'px';
 }
 function capture(){
  if(document.body.classList.contains('tplFilling'))return;
  const s=window.getSelection();
  if(!s?.rangeCount||s.isCollapsed||!inside(s.anchorNode))return;
  const r=s.getRangeAt(0);
  if(!inside(s.focusNode))return reset();
  const rect=r.getBoundingClientRect();
  let hit;
  try{hit=resolve(r)}catch(_){/* a stale preview cannot modify the draft */}
  if(!hit||hit.a>=hit.b||!accept(hit)){
   reset();notify('请在同一个可编辑段落或单元格内选择文字。');return;
  }
  for(const name of ['replace','slot'])panel.querySelector('[data-action="'+name+'"]').hidden=!hit.el?.richSource;
  show(rect);
 }
 function dismiss(){panel.hidden=true}
 document.addEventListener('pointerdown',e=>{
  if(bar.contains(e.target)||panel.contains(e.target))return;
  if(inside(e.target)||!panel.hidden)reset();
 },true);
 document.addEventListener('pointerup',e=>{if(inside(e.target))capture()},true);
 document.addEventListener('keyup',e=>{if(e.shiftKey&&e.key.startsWith('Arrow'))capture()});
 // Keyboard selections and browser accessibility tools may not fire pointerup.
 bar.addEventListener('mousedown',()=>{if(panel.hidden)capture()},true);
 window.addEventListener('resize',dismiss);
 for(const box of [paper,imported])box.addEventListener('wheel',dismiss,{passive:true});
 return {dismiss,panel,capture};
}
