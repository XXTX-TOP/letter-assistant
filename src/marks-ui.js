// Keep plain-text native inputs (IME, clipboard and accessibility) and a map of
// character ranges. Only mounted text fields can update their own document.
const formatUI=(()=>{
 const bar=$('formatBar'),hint=$('formatHint'),picker=$('formatColor');
 const make=()=>({ranges:{},text:new Map()});
 let letter=make(),project=make(),current=null,typing=null,undo=[],redo=[],before=null;
 const state=other=>other?project:letter;
 const valid=el=>el&&el.isConnected&&el.getClientRects().length&&!el.disabled&&!el.readOnly;
 function field(el){
  if(!el||!el.matches?.('textarea,input[type="text"],input:not([type])')||el.inputMode==='numeric'||el.inputMode==='decimal'||el.readOnly)return;
  if(el.richSource)return {el,source:el.richSource};
  const ds=el.dataset,other=!!el.closest('#docEditor');
  const path=ds.richPath||(other?(ds.doc|| (ds.rect?'rect.'+ds.rect:ds.request?'request.'+ds.request:'')):
   el.closest('#entry')&&['body','subject','closing','attachment','to','agent','receiver','org','branch'].includes(el.id)?el.id:'');
  if(!path)return;
  return {el,path,other,state:state(other)};
 }
 const preview=makePreviewSelection({accept,reset:forget,command});
 function accept({el,path,value,a,b}){
  let f;
  if(path){
   el=document.createElement('textarea');el.value=value;
   f={el,path,other:true,state:project,virtual:true};
   if(project.text.has(path)&&project.text.get(path)!==value)put(f,[]);
  }else f=field(el);
  if(!f||el.disabled||el.readOnly||b>el.value.length||a<0||/[\udc00-\udfff]/.test(el.value.charAt(a)+el.value.charAt(b)))return false;
  if(current?.el!==el)forget();
  typing=before=null;current={...f,preview:true,original:el.value};
  el.setSelectionRange(a,b);paint();return true;
 }
 function usable(f){
  if(!f)return false;
  if(!f.preview)return valid(f.el);
  return (f.virtual||f.el.isConnected)&&f.el.value===f.original&&(!f.other||state(true)===f.state);
 }
 const list=f=>f.source?f.source.marks:f.state.ranges[f.path];
 function put(f,v,text){
  if(f.source){f.source.marks=v?.length?v:undefined;return}
  if(v?.length){f.state.ranges[f.path]=v;f.state.text.set(f.path,text??f.el.value)}
  else{delete f.state.ranges[f.path];f.state.text.delete(f.path)}
 }
 function forget(){
  current=typing=before=null;undo=[];redo=[];preview.dismiss();paint();
 }
 function load(d,other){
  const v=make();v.typography={...d.typography};personalFonts.close();
  for(const [k,ranges] of Object.entries(d.marks||{})){
   v.ranges[k]=ranges;v.text.set(k,textMarks.lookup(d,k));
  }
  if(other)project=v;else letter=v;
  forget();
 }
 // Includes edits from the heading/outline buttons and directory autofill.
 function collect(d,other){
  const v=state(other);
  if(v.typography&&Object.keys(v.typography).length)d.typography={...v.typography};
  if(!v.text.size)return d;
  const marks={};
  for(const [k,old] of v.text){
   if(other&&k.startsWith('generated.')){
    if(!d.generated)d.generated={};d.generated[k.slice(10)]=old;
   }
   const next=textMarks.lookup(d,k);
   const r=next===undefined?[]:old===next?v.ranges[k]:textMarks.edit(v.ranges[k],old,next);
   if(r?.length){marks[k]=v.ranges[k]=r;v.text.set(k,next)}
   else{v.text.delete(k);delete v.ranges[k]}
  }
  if(Object.keys(marks).length)d.marks=marks;
  return d;
 }
 // Reorder numbered lines as units. A character diff between the old and
 // new body cannot tell which of two identical suffixes was moved.
 function arrangeLines(previous,next,heading,order){
  const v=project,path='body',old=v.text.get(path);
  if(!old)return;
  const ranges=textMarks.edit(v.ranges.body,old,previous);
  const parts=s=>{
   let at=0;
   return s.split('\n').map(text=>{
    const line={text,at,prefix:/^\d+\. /.exec(text)?.[0].length||0};
    at+=text.length+1;return line;
   });
  };
  const before=parts(previous),after=parts(next),start=before.findIndex(line=>line.text===heading)+1;
  if(!start&&heading!==null)return;
  const result=[];
  after.forEach((line,i)=>{
   const index=i<start?i:i<start+order.length?start+order[i-start]:i+before.length-after.length;
   const src=before[index];
   if(!src||src.text.slice(src.prefix)!==line.text.slice(line.prefix))return;
   if(src.prefix&&line.prefix)result.push(...textMarks.clip(ranges,src.at,src.at+Math.min(src.prefix,line.prefix),line.at-src.at));
   result.push(...textMarks.clip(ranges,src.at+src.prefix,src.at+src.text.length,line.at+line.prefix-src.at-src.prefix));
  });
  if(result.length){v.text.set(path,next);v.ranges.body=result}
  else{v.text.delete(path);delete v.ranges.body}
  forget();
 }
 // A removed or reordered row must take its formatting with it.
 function reindex(root,at,removed=1,added=0,swap=false,other=!root.startsWith('blocks')){
  const v=state(other),out=make(),prefix=root+'.';
  for(const [k,value] of v.text){
   const path=textMarks.rowPath(k,prefix,at,removed,added,swap);
   if(path===null)continue;
   out.text.set(path,value);out.ranges[path]=v.ranges[k];
  }
  Object.assign(v,out);forget();
 }
 function active(f,a,b,bit){
  const r=list(f);
  if(f.source){
   let start=0;
   for(const [i,s] of wordSource.distribute(f.source).entries()){
    const end=start+s.length,lo=Math.max(start,a),hi=Math.min(end,b);
    if(lo<hi&&!textMarks.on(r,lo,hi,bit,!!f.source.units[i]?.style[bit===1?'bold':'underline']))return false;
    start=end;
   }
   return b>a;
  }
  return textMarks.on(r,a,b,bit,f.path==='subject');
 }
 // The toolbar and inspector are observed by native hosts. A repeat
 // setAttribute still dispatches a mutation even when the value is identical.
 const colors=bar.querySelectorAll('[data-color]');
 function pressed(el,on){
  const value=on?'true':'false';
  if(el.getAttribute('aria-pressed')!==value)el.setAttribute('aria-pressed',value);
 }
 function paint(){
  const f=current,el=f?.el;
  const a=el?.selectionStart||0,b=el?.selectionEnd||0;
  if(typing&&a!==typing.at)typing=null;
  const style=a===b?typing?.range||f&&list(f)?.find(r=>r[0]<a&&a<=r[1]):null;
  const on=bit=>!f?false:a===b?!!(style?.[2]&bit):active(f,a,b,bit);
  pressed($('formatBold'),on(1));
  pressed($('formatUnderline'),on(2));
  const color=style?.[3]||f&&list(f)?.find(r=>r[0]<=a&&b<=r[1])?.[3]||'';
  for(const el of colors)pressed(el,!!color&&color===el.dataset.color);
  if(color&&picker.value.toUpperCase()!=='#'+color)picker.value='#'+color;
  if(f?.preview){
   for(const el of preview.panel.children){
    const cmd=el.dataset.action;if(cmd==='replace'||cmd==='slot')continue;
    pressed(el,cmd==='color'?color==='FF0000':cmd==='bold'?on(1):cmd==='underline'&&on(2));
   }
  }
  const next=!f?'在表单或预览中选中文字':a===b?(typing?'将用于接下来输入的文字':'选中文字，或先设置再输入'):'已选择 '+(b-a)+' 个字符';
  if(hint.textContent!==next)hint.textContent=next;
 }
 function refresh(f){
  if(f.source)f.el.oninput();
  else if(f.other)projectUI.changeStyle(f.preview?'':f.path==='body'?'docBody':f.el.dataset.doc||'');
  else changed(f.preview?'':f.el.id);
  paint();
 }
 function command(cmd,value){
  if(!usable(current)){
   forget();notify('请在左侧输入框或右侧预览中选中文字。');return;
  }
  const f=current,el=f.el,a=el.selectionStart,b=el.selectionEnd;
  if(cmd==='replace'&&f.source)return wordSession.replace(el);
  if(cmd==='slot'&&f.source)return wordSession.slot(el);
  if(cmd==='color'&&!/^[0-9A-F]{6}$/.test(value))return;
  if(cmd==='undo'||cmd==='redo'){
   const isUndo=cmd==='undo',step=(isUndo?undo:redo).pop();
   if(!step)return;
   (isUndo?redo:undo).push(step);
   put(f,isUndo?step.from:step.to);el.setSelectionRange(step.a,step.b);typing=null;
   refresh(f);return;
  }
  if(a===b){
   const prev=typing?.range||list(f)?.find(r=>r[0]<a&&a<=r[1]);
   const sample=prev?[[0,1,...prev.slice(2)]]:[];
   typing={at:a,range:textMarks.set(sample,0,1,cmd,value)[0]||[0,1,0,'']};
   paint();el.focus({preventScroll:true});return;
  }
  const from=list(f),bit=cmd==='bold'?1:cmd==='underline'?2:0;
  const base=bit&&(f.path==='subject'||f.source&&active(f,a,b,bit)&&f.source.units.some(u=>u.style[cmd]));
  const to=textMarks.set(from,a,b,cmd,value,base);
  if(JSON.stringify(from||[])===JSON.stringify(to))return;
  if(to.length>10000)return notify('格式片段过多，请分段整理。');
  put(f,to);undo.push({from,to,a,b});if(undo.length>80)undo.shift();redo=[];typing=null;
  if(!f.preview)el.focus({preventScroll:true});
  el.setSelectionRange(a,b);
  refresh(f);
 }
 const editor=document.querySelector('.editor');
 editor.addEventListener('focusin',e=>{
  if(bar.contains(e.target)||!current?.preview&&current?.el===e.target)return;
  if(!e.target.matches('textarea,input,select'))return;
  forget();current=field(e.target);paint();
 });
 const update=e=>{if(current&&e.target===current.el)paint()};
 for(const ev of ['select','keyup','pointerup'])editor.addEventListener(ev,update,true);
 editor.addEventListener('beforeinput',e=>{
  if(previewSync.held(e))return;
  const el=e.target;
  // No range adjustment is needed when there are no runs and no pending
  // typing style. In particular avoid asking WebKit to map the selection
  // to two character offsets in a long focused multiline field.
  if(current?.el!==el){before=null;return}
  const ranges=list(current);
  if(!typing&&!ranges?.length){before=null;return}
  const start=el.selectionStart;
  // Well beyond the last mark the precise end cannot affect inheritance.
  // If the prefix changes unexpectedly the selected-range test would
  // fail too, so let edit() compare the actual strings. Preserve both
  // offsets for typing styles, selections near a mark and repeated text.
  const trailing=!typing&&start>=ranges[ranges.length-1][1]+2;
  before={el,old:el.value,selection:trailing?null:[start,el.selectionEnd]};
 },true);
 editor.addEventListener('input',e=>{
  if(previewSync.held(e))return;
  const el=e.target,f=current?.el===el?current:field(el);
  if(!f)return;
  const v=before?.el===el?before:null,old=v?.old??f.source?.value??f.state?.text.get(f.path);
  const pending=f===current&&typing;
  if((list(f)?.length||pending)&&old!=null){
   const text=el.value;
   const ranges=textMarks.edit(list(f),old,text,pending?.range,v?.selection);
   put(f,ranges,text);
   if(pending)typing.at=el.selectionEnd;
  }
  before=null;if(f===current){undo=[];redo=[];paint()}
 },true);
 document.addEventListener('keydown',e=>{
  if(current?.preview&&e.key==='Escape'){forget();return}
  if(!current||!current.preview&&current.el!==e.target||e.isComposing||e.altKey||!(e.ctrlKey||e.metaKey))return;
  const key=e.key.toLowerCase();
  const cmd=key==='b'?'bold':key==='u'?'underline':(key==='z'&&e.shiftKey||key==='y')&&redo.length?'redo':key==='z'&&!e.shiftKey&&undo.length?'undo':'';
  if(cmd){e.preventDefault();command(cmd)}
 });
 for(const el of bar.querySelectorAll('button[data-cmd],button[data-color]')){
  el.onmousedown=e=>e.preventDefault();
  el.onclick=()=>command(el.dataset.cmd||'color',el.dataset.color);
 }
 picker.onchange=()=>command('color',picker.value.slice(1).toUpperCase());
 function setTypography(title,body){
  const other=!!projectUI?.active,v=state(other),next={};
  if(officeFaces.valid(title))next.title=title;
  if(officeFaces.valid(body))next.body=body;
  v.typography=next;
  if(other)projectUI.changeStyle('');else changed('');
 }
 function selectionFace(){
  if(!usable(current))return '';
  const {selectionStart:a,selectionEnd:b}=current.el;
  return (a===b&&typing?typing.range:list(current)?.find(r=>r[0]<=a&&r[1]>=b))?.[4]||'';
 }
 // A plain TextKit session may never flatten ranges or a pending style.
 const bodyStyled=other=>!!(state(other).ranges.body?.length||
  typing&&current?.path==='body'&&!!current.other===other);
 // Inspect one mounted field without reconciling any other mark ranges.
 function fieldStyled(el){
  const f=field(el);
  return !!(f&&(list(f)?.length||typing&&current?.el===el));
 }
 return {collect,load,arrangeLines,reindex,forget,command,selectionFace,bodyStyled,fieldStyled,setTypography,typography:other=>state(other).typography||{}};
})();
