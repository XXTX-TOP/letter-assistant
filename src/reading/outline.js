// Read the mounted fields and rendered sheets. Never run a second paginator.
;(()=>{
'use strict';
if(globalThis.letterOutline)return;
const id=name=>document.getElementById(name);
const numbered=/^(?:第[一二三四五六七八九十百零〇\d０-９]+[章节篇]|[一二三四五六七八九十百]+[、.．]|[（(][一二三四五六七八九十百\d０-９]+[）)]|[\d０-９]{1,3}(?:[.．][\d０-９]{1,3})+[.．]?|[\d０-９]{1,3}[.、．]|[①-⑳])/u;
function headings(source){
 const rows=[],blocks=[];
 let pos=0;
 for(const raw of source.split('\n')){
  const text=raw.trim(),start=pos+raw.length-raw.trimStart().length;
  pos+=raw.length+1;
  const markdown=/^(#{1,5})[ \t　]+(?=\S)/u.exec(text);
  if(markdown){
   rows.push({start,text,level:markdown[1].length,marker:markdown[1],title:start+markdown[0].length});
  }else if(text.length<=55){
   const marker=numbered.exec(text)?.[0];
   if(!marker)continue;
   blocks.push({id:rows.length,kind:'paragraph',text});
   rows.push({start,text,marker});
  }
 }
 // Reuse the editor's five-level rules, including exclusions for dates,
 // quantities, closing punctuation and numbered statements.
 if(blocks.length)for(const b of letterFormatDetect(blocks,'unknown').rows){
  if(b.role==='heading'&&!b.uncertain)rows[b.id].level=b.level;
 }
 return rows.filter(r=>r.level);
}

const digits='一二三四五六七八九';
function han(n){
 return (n>=20?digits[Math.floor(n/10)-1]:'')+(n>=10?'十':'')+(digits[n%10-1]||'');
}
function changeLevel(row,level){
 if(row.level===level)return row.marker;
 if(row.marker.startsWith('#'))return '#'.repeat(level);
 const mark=row.marker.normalize('NFKC').replace(/[第章节篇、().]/gu,'');
 // Hierarchical numbers carry parent information. Do not silently discard it.
 if(/\d[.．]\d/u.test(row.marker.normalize('NFKC')))return null;
 let n=Number(mark);
 if(!n)for(let i=1;i<=99;i++)if(han(i)===mark){n=i;break}
 if(!Number.isInteger(n)||n<1||n>99||level===5&&n>20)return null;
 return [han(n)+'、','（'+han(n)+'）',n+'.','（'+n+'）',String.fromCharCode(0x245f+n)][level-1];
}

// UTF-16 offsets are shared by setSelectionRange and both preview engines.
// Match the full visible heading, not a potentially repeated substring.
function indexSheets(sheets,field,source,rows){
 const anchors=[],pages=[],lookup=new Map();
 const template=field.id==='docBody';
 for(const row of rows){
  row.anchor=null;
  lookup.set(row.start,row);
  if(template&&row.title!=null)lookup.set(row.title,row);
 }
 const selector=template?'.docP[data-field="body"][data-offset]':'.para[data-offset]:not(.dim)';
 let end=0;
 for(const frame of sheets.children){
  if(!frame.classList.contains('frame'))continue;
  const page={frame,number:pages.length+1,items:[]};
  pages.push(page);
  for(const node of frame.querySelectorAll(selector)){
   const offset=Number(node.dataset.offset),text=node.textContent;
   // A stale or ambiguous sheet must not drive navigation. A later DOM
   // mutation will re-index it, including in-place paragraph patches.
   if(!/^\d+$/.test(node.dataset.offset)||offset<end||!text||!source.startsWith(text,offset))return null;
   const row=lookup.get(offset);
   // A duplicated heading can still match an old offset while intervening
   // paragraphs are pending. Only whitespace and a hidden Markdown prefix
   // may fall between consecutive rendered text runs.
   const from=row?.title===offset?row.start:offset;
   if(from<end||/\S/.test(source.slice(end,from)))return null;
   const anchor={node,offset,page};
   page.items.push(anchor);anchors.push(anchor);
   end=offset+text.length;
   if(row&&end===row.start+row.text.length&&Number(node.dataset.shift||0)===0)row.anchor=anchor;
  }
 }
 return /\S/.test(source.slice(end))?null:{anchors,pages};
}

function lastAt(items,position,project){
 let lo=0,hi=items.length;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(project(items[mid])<=position)lo=mid+1;else hi=mid;
 }
 return lo-1;
}

// Measure wrapped lines at the field's actual client width. A read-only
// ruler is discarded immediately; no textarea clone or stored draft.
function measure(field,source,offsets,fn){
 let box,text,range,origin,line;
 function y(offset){
  if(offsets.has(offset))return offsets.get(offset);
  if(!box){
   const style=getComputedStyle(field);
   box=document.createElement('div');
   box.className='laOutlineRuler';box.setAttribute('aria-hidden','true');
   for(const prop of ['fontFamily','fontSize','fontStyle','fontWeight','fontStretch','fontKerning','fontVariant',
    'fontFeatureSettings','letterSpacing','wordSpacing','lineHeight','whiteSpace','tabSize','wordBreak',
    'overflowWrap','textIndent','textTransform','direction','padding'])
    box.style[prop]=style[prop];
   box.style.width=field.clientWidth+'px';
   text=document.createTextNode(source);range=document.createRange();
   box.append(text);document.body.append(box);
   origin=box.getBoundingClientRect().top;
   line=parseFloat(style.lineHeight)||parseFloat(style.fontSize);
  }
  range.setStart(text,offset);
  range.setEnd(text,offset+(source.codePointAt(offset)>0xffff?2:1));
  const rect=range.getBoundingClientRect();
  if(!rect.height)return NaN;
  const top=Math.max(0,rect.top-origin-(line-rect.height)/2);
  offsets.set(offset,top);
  return top;
 }
 try{return fn(y)}finally{box?.remove()}
}

const labels={
 title:['文稿大纲','文稿大綱','Outline','Estrutura'],
 sync:['双栏联动','雙欄聯動','Sync scrolling','Sincronizar'],
 close:['关闭大纲','關閉大綱','Close outline','Fechar estrutura'],
 edit:['编辑','編輯','Edit','Editar'],
 name:['标题与编号','標題與編號','Heading with number','Título com número'],
 level:['级','級','Level','Nível'],
 page:['第 $ 页','第 $ 頁','Page $','Página $'],
 unknown:['页码待定位','頁碼待定位','Page not located','Página por localizar'],
 noBody:['当前文稿没有可编辑的正文。','目前文稿沒有可編輯的正文。','No editable document body.','Sem corpo editável.'],
 empty:['在正文中用一、（一）1.（1）① 或 # 加空格标记标题。','在正文中用一、（一）1.（1）① 或 # 加空格標記標題。','Start headings with # and a space, or use outline numbering.','Inicie os títulos com # e espaço ou use numeração.'],
 cancel:['取消','取消','Cancel','Cancelar'],
 save:['应用','套用','Apply','Aplicar'],
 undo:['只修改本行，可在正文撤销。','只修改本行，可在正文復原。','Edit one line. Undo in the body.','Altera uma linha. Pode anular no texto.'],
 invalid:['请核对标题编号和文字。','請核對標題編號和文字。','Check the heading and number.','Verifique o título e o número.'],
 manual:['请手动修改本行编号。','請手動修改本行編號。','Edit this number manually.','Edite o número manualmente.'],
 changed:['原稿已变化，请重新选择。','原稿已變更，請重新選擇。','Draft changed. Select again.','O rascunho mudou. Selecione de novo.'],
 unavailable:['无法安全应用，请在正文中编辑。','無法安全套用，請在正文中編輯。','Edit directly in the document.','Edite no próprio documento.']
};
let mounted=null,ime=null;
function mount(){
 if(mounted)return true;
 const body=id('body'),docBody=id('docBody'),editor=body?.closest('.editor'),desk=id('desk'),sheets=id('sheets');
 if(!editor||!docBody||!desk||!sheets||typeof letterFormatDetect!=='function')return false;
 const dock=document.createElement('section');
 dock.id='laReadingOutline';dock.hidden=true;dock.setAttribute('aria-labelledby','laOutlineName');
 dock.innerHTML='<div class="loHead"><strong id="laOutlineName"></strong><output></output>'+
  '<label><input type="checkbox" checked><span></span></label><button type="button" class="loClose">×</button></div>'+
  '<ol role="list"></ol><p class="loEmpty"></p>'+
  '<div class="loEdit" hidden><select></select><input type="text" autocomplete="off" spellcheck="false">'+
  '<small role="status"></small><button type="button" class="loCancel"></button><button type="button" class="loApply"></button></div>'+
  '<p class="loNote" role="status" hidden></p>';
 editor.before(dock);
 const find=s=>dock.querySelector(s);
 const count=find('output'),sync=find('input'),closeButton=find('.loClose'),list=find('ol'),empty=find('.loEmpty');
 const form=find('.loEdit'),level=find('select'),name=find('.loEdit input'),hint=find('small'),note=find('.loNote');
 let lang=0,field=null,identity=null,kind=null,source=null,rows=[],mapping=null,active=-1,edit=null;
 let opener=null,paint=0,scrollFrame=0,revealFrame=0,ignoreFollowUntil=0,width=-1;
 // Only numeric coordinates are cached. At most one temporary ruler and
 // a logarithmic number of ranges are needed to locate a scroll position.
 const offsets=new Map();
 function position(fn){
  const widthNow=field.clientWidth;
  if(width!==widthNow){offsets.clear();width=widthNow}
  return measure(field,source,offsets,fn);
 }
 const label=k=>labels[k][lang];
 const levelName=n=>lang<2?n+label('level'):label('level')+' '+n;
 const docKind=()=>typeof projectUI!=='undefined'?projectUI?.kind:null;
 const key=()=>typeof letterIdentity!=='undefined'?letterIdentity:null;
 const stamp=()=>field===docBody&&typeof projectUI!=='undefined'?projectUI?.stamp:
  typeof revision!=='undefined'?revision:null;
 const blocked=()=>!!ime||typeof previewSync!=='undefined'&&
  (previewSync.imePending||previewSync.composing?.(body)||previewSync.composing?.(docBody));
 const inactive=()=>document.body.matches('.reading,.pdfCapture,.preparingPrint,.laHome')||
  document.documentElement.matches('.macPaperOnly,.nativeBodySide');
 function current(){
  if(inactive())return null;
  const el=document.body.classList.contains('composing')?docBody:body;
  if(!el.isConnected||el.richSource||el.readOnly||el.matches(':disabled')||el.closest('[hidden],[inert]')||
    !el.getClientRects().length)return null;
  return el;
 }
 function localize(){
  const locale=globalThis.letterAppLocale?.get?.().ui||document.documentElement.lang;
  lang=/^zh-(Hant|HK|MO|TW)/i.test(locale)?1:/^en/i.test(locale)?2:/^pt/i.test(locale)?3:0;
  dock.lang=locale||'zh-CN';
  find('strong').textContent=label('title');find('label span').textContent=label('sync');
  closeButton.setAttribute('aria-label',label('close'));closeButton.title=label('close');
  level.setAttribute('aria-label',label('level'));name.setAttribute('aria-label',label('name'));
  const selected=level.value;
  level.replaceChildren(...[1,2,3,4,5].map(n=>new Option(levelName(n),String(n))));
  if(selected)level.value=selected;
  find('.loApply').textContent=label('save');find('.loCancel').textContent=label('cancel');
  hint.textContent=label('undo');
  message();
 }
 function message(k){
  note.hidden=!k;
  note.textContent=k?label(k):'';
 }
 function highlight(index,reveal=false){
  if(index!==active){
   list.children[active]?.firstElementChild.removeAttribute('aria-current');
   active=index;
   list.children[active]?.firstElementChild.setAttribute('aria-current','location');
  }
  const row=list.children[index];
  if(reveal&&row&&!list.contains(document.activeElement)){
   if(row.offsetTop<list.scrollTop)list.scrollTop=row.offsetTop;
   else if(row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)
    list.scrollTop=row.offsetTop+row.offsetHeight-list.clientHeight;
  }
 }
 function display(){
  if(edit)return;
  if(count.textContent!==String(rows.length))count.textContent=String(rows.length);
  empty.hidden=!!rows.length;
  if(!rows.length)empty.textContent=label(field?'empty':'noBody');
  list.hidden=!rows.length;
  while(list.children.length>rows.length)list.lastElementChild.remove();
  const fresh=document.createDocumentFragment();
  rows.forEach((row,i)=>{
   let li=list.children[i];
   if(!li){
    li=document.createElement('li');
    li.innerHTML='<button type="button" class="loJump"><span></span><small></small></button><button type="button" class="loRename"></button>';
    fresh.append(li);
   }
   const button=li.firstElementChild,rename=li.lastElementChild;
   const page=row.anchor?.page.number,caption=page?label('page').replace('$',page):label('unknown');
   if(button.firstElementChild.textContent!==row.text)button.firstElementChild.textContent=row.text;
   const tag=page?String(page):'—';
   if(tag!==button.lastElementChild.textContent)button.lastElementChild.textContent=tag;
   const title=row.text+' · '+caption;
   if(button.title!==title||li.dataset.level!==String(row.level)||rename.textContent!==label('edit')){
    li.dataset.level=row.level;li.style.setProperty('--lo-depth',row.level-1);
    button.title=title;
    button.setAttribute('aria-label',levelName(row.level)+' · '+title);
    rename.textContent=label('edit');
    rename.setAttribute('aria-label',label('edit')+' '+row.text);
   }
  });
  list.append(fresh);
  // A reopened textarea can retain a selection at the end while the
  // preview is on the first spread. Never move the caret to match a page.
  const passive=field&&document.activeElement!==field&&sync.checked&&innerWidth>760&&desk.clientHeight;
  const offset=passive?(mapping&&atPreview()?.offset):field?.selectionStart;
  highlight(offset==null?-1:lastAt(rows,offset,r=>r.start));
 }
 function resetEdit(){
  edit=null;form.hidden=true;name.value='';hint.textContent='';
 }
 function refresh(){
  if(dock.hidden||blocked())return;
  if(inactive()){close(false);return}
  const next=current(),value=next?.value||'',moved=next!==field||key()!==identity||docKind()!==kind;
  if(edit&&(moved||source!==value||edit.stamp!==stamp())){
   resetEdit();message('changed');
  }
  if(moved||source!==value){
   field=next;source=value;identity=key();kind=docKind();
   rows=headings(value);offsets.clear();
   if(moved)list.scrollTop=0;
  }
  mapping=field?indexSheets(sheets,field,source,rows):null;
  if(!mapping)for(const row of rows)row.anchor=null;
  dock.removeAttribute('aria-busy');display();
 }
 function schedule(){
  if(dock.hidden||paint)return;
  dock.setAttribute('aria-busy','true');
  paint=requestAnimationFrame(()=>{paint=0;refresh()});
 }
 function valid(){
  return !dock.hidden&&!blocked()&&field&&field===current()&&kind===docKind()&&identity===key()&&source===field.value;
 }

 // Only a user's new scroll position can take over. Ignore the echo of
 // our own writes, including a target clamped by the end of a scroll box.
 const expected=new WeakMap();
 function move(el,top){
  el.scrollTop=top;expected.set(el,el.scrollTop);
 }
 function atField(){
  const a=mapping.anchors,top=field.scrollTop+12;
  return position(y=>{
   let missing=false;
   const index=lastAt(a,top,x=>{
    const value=y(x.offset);
    if(!Number.isFinite(value))missing=true;
    return value;
   });
   return missing?undefined:a[Math.max(0,index)];
  });
 }
 function showPage(anchor){
  if(!anchor?.node.isConnected||!desk.clientHeight)return;
  const box=desk.getBoundingClientRect(),target=anchor.node.getBoundingClientRect();
  if(!target.height)return;
  move(desk,desk.scrollTop+target.top-box.top-18);
  if(target.left<box.left||target.right>box.left+desk.clientWidth)
   desk.scrollLeft+=target.left-box.left-8;
 }
 function showText(offset){
  const y=position(read=>read(offset));
  if(Number.isFinite(y))move(field,y-10);
 }
 function atPreview(){
  const pages=mapping.pages,box=desk.getBoundingClientRect(),y=box.top+20;
  // Two facing pages can share one Y coordinate. Select the first
  // visible sheet in that row, never binary-search a flattened spread.
  const index=lastAt(pages,y,p=>p.frame.getBoundingClientRect().top);
  if(index<0)return;
  let i=index;
  while(i>0&&pages[i-1].frame.getBoundingClientRect().bottom>y)i--;
  while(i<index&&pages[i].frame.getBoundingClientRect().right<=box.left)i++;
  const items=pages[i].items;
  return items[Math.max(0,lastAt(items,y,a=>a.node.getBoundingClientRect().top))];
 }
 function onScroll(e){
  const el=e.currentTarget;
  if(dock.hidden||edit||!sync.checked||innerWidth<=760||el!==field&&el!==desk)return;
  if(Math.abs(expected.get(el)-el.scrollTop)<1)return;
  expected.delete(el);
  if(performance.now()<ignoreFollowUntil)return;
  cancelAnimationFrame(scrollFrame);
  scrollFrame=requestAnimationFrame(()=>{
   scrollFrame=0;
   if(edit||!sync.checked||paint||!mapping?.anchors.length||!valid()||!field.clientWidth)return;
   const box=field.getBoundingClientRect(),bounds=editor.getBoundingClientRect();
   const visible=box.bottom>bounds.top&&box.top<bounds.bottom;
   if(el===field&&!visible)return;
   let item;
   if(el===field){
    item=atField();
    if(!item)return;
    showPage(item);
   }else if(el===desk){
    item=atPreview();
    if(!item)return;
    if(visible)showText(item.offset);
   }else return;
   highlight(lastAt(rows,item.offset,r=>r.start),true);
  });
 }
 function cancelReveal(){
  if(revealFrame)cancelAnimationFrame(revealFrame);
  revealFrame=0;
 }
 function revealField(){
  const bar=id('formatBar')?.offsetHeight||0;
  const box=field.getBoundingClientRect(),area=editor.getBoundingClientRect();
  if(box.top>=area.top+bar&&box.bottom<=area.bottom)return false;
  editor.scrollTop+=box.top-area.top-bar-16;
  return true;
 }
 function jump(i){
  const row=rows[i];
  if(!row||!valid())return;
  const pos=row.start+row.text.length;
  cancelAnimationFrame(scrollFrame);scrollFrame=0;cancelReveal();
  // Reveal the outer pane before focus can capture its old scroll position.
  const clipped=innerWidth>760&&revealField();
  field.focus({preventScroll:true});
  if(!valid()||document.activeElement!==field)return;
  field.setSelectionRange(pos,pos);
  if(innerWidth<=760)field.scrollIntoView({block:'center'});
  // Focus can settle on the next frame. Only recheck the outer geometry,
  // never refocus, reset the selection or measure the whole draft again.
  else if(clipped)revealFrame=requestAnimationFrame(()=>{
   revealFrame=0;
   if(innerWidth<=760||edit||rows[i]!==row||document.activeElement!==field||
      field.selectionStart!==pos||field.selectionEnd!==pos||!valid())return;
   revealField();
  });
  showText(row.start);
  if(row.anchor){showPage(row.anchor);message()}
  else message('unknown');
  highlight(i,true);
 }
 function startEdit(i){
  const row=rows[i];
  if(!row||!valid())return;
  edit={row,index:i,stamp:stamp()};
  list.hidden=true;form.hidden=false;message();
  level.value=String(row.level);name.value=row.text;hint.textContent=label('undo');
  name.focus({preventScroll:true});
  name.setSelectionRange(row.text.length-row.text.slice(row.marker.length).trimStart().length,row.text.length);
 }
 function cancel(){
  const i=edit.index;
  resetEdit();display();list.children[i]?.lastElementChild.focus({preventScroll:true});
 }
 function apply(){
  if(!edit||blocked())return;
  if(!valid()||edit.stamp!==stamp()){refresh();return}
  const {row,index}=edit,next=name.value.trim();
  const parsed=headings(next);
  if(parsed.length!==1||parsed[0].level!==Number(level.value)){
   hint.textContent=label('invalid');return;
  }
  if(next===row.text){cancel();return}
  const value=source.slice(0,row.start)+next+source.slice(row.start+row.text.length);
  if(field.maxLength>=0&&value.length>field.maxLength||typeof document.execCommand!=='function'||
     globalThis.letterFormFields?.owns?.(field)){
   hint.textContent=label('unavailable');return;
  }
  // One native editing transaction, through the author's input, mark and
  // undo pipeline. Retain the unchanged prefix/suffix and surrounding spaces.
  const old=Array.from(row.text),replacement=Array.from(next);
  let left=0,right=0;
  while(old[left]===replacement[left])left++;
  while(right<Math.min(old.length,replacement.length)-left&&old[old.length-1-right]===replacement[replacement.length-1-right])right++;
  const from=row.start+old.slice(0,left).join('').length;
  const to=row.start+old.slice(0,old.length-right).join('').length;
  const insert=replacement.slice(left,replacement.length-right).join('');
  field.focus({preventScroll:true});
  if(!valid()||edit.stamp!==stamp()||document.activeElement!==field){hint.textContent=label('unavailable');return}
  field.setSelectionRange(from,to);
  let ok=false;
  try{ok=document.execCommand(insert?'insertText':'delete',false,insert)}catch(_){}
  if(!ok||field.value!==value){hint.textContent=label('unavailable');return}
  resetEdit();refresh();
  highlight(index,true);
 }
 function close(restore=true){
  if(dock.hidden||restore&&blocked())return false;
  dock.hidden=true;
  observer.disconnect();sizeObserver?.disconnect();
  cancelAnimationFrame(paint);cancelAnimationFrame(scrollFrame);paint=scrollFrame=0;cancelReveal();
  resetEdit();list.replaceChildren();message();active=-1;
  rows=[];source=field=mapping=identity=kind=null;offsets.clear();
  for(const el of [body,docBody,desk])expected.delete(el);
  if(restore&&opener?.isConnected)opener.focus({preventScroll:true});
  opener=null;
  return true;
 }
 function open(){
  if(blocked()||inactive())return false;
  if(dock.hidden){
   opener=document.activeElement;
   dock.hidden=false;
   localize();
   observer.observe(sheets,{subtree:true,childList:true,characterData:true,attributes:true,
    attributeFilter:['data-offset','data-field','data-shift']});
   for(const node of [body,docBody]){
    for(let el=node;el&&el!==editor;el=el.parentElement)
     observer.observe(el,{attributes:true,attributeFilter:['hidden','readonly','disabled']});
   }
   for(const el of [document.body,document.documentElement])observer.observe(el,{attributes:true,attributeFilter:['class']});
   sizeObserver?.observe(body);sizeObserver?.observe(docBody);
  }
  refresh();
  const selected=list.children[Math.max(0,active)];
  if(document.activeElement!==field)(edit?name:selected?.firstElementChild||closeButton).focus({preventScroll:true});
  if(selected&&!edit)list.scrollTop=selected.offsetTop;
  if(innerWidth<=760)dock.scrollIntoView({block:'start'});
  return true;
 }

 const observer=new MutationObserver(schedule);
 const sizeObserver=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>{width=-1});
 document.addEventListener('compositionstart',e=>{ime=e.target},true);
 function endComposition(e){
  if(ime===e.target){ime=null;schedule()}
 }
 document.addEventListener('compositionend',endComposition,true);
 // WebKit can abandon marked text on blur without compositionend.
 document.addEventListener('focusout',endComposition,true);
 document.fonts?.addEventListener('loadingdone',()=>{width=-1});
 document.addEventListener('la-locale-change',()=>{
  if(!dock.hidden){localize();schedule()}
 });
 editor.addEventListener('input',e=>{
  if(dock.hidden||e.target!==body&&e.target!==docBody)return;
  ignoreFollowUntil=performance.now()+160;
  schedule();
 });
 for(const el of [body,docBody]){
  for(const type of ['keyup','click','select'])el.addEventListener(type,()=>{
   if(el===field&&document.activeElement===el&&!blocked()&&!edit&&!paint){
    ignoreFollowUntil=performance.now()+160;
    highlight(lastAt(rows,field.selectionStart,r=>r.start),true);
   }
  });
 }
 for(const el of [body,docBody,desk])el.addEventListener('scroll',onScroll,{passive:true});
 for(const el of [editor,desk]){
  for(const type of ['wheel','pointerdown','touchstart'])
   el.addEventListener(type,e=>{
    cancelReveal();
    if(el===desk||e.target===body||e.target===docBody)ignoreFollowUntil=0;
   },{capture:true,passive:true});
 }
 sync.addEventListener('change',()=>{cancelReveal();cancelAnimationFrame(scrollFrame);scrollFrame=0});
 level.addEventListener('change',()=>{
  if(!edit||blocked())return;
  const row=headings(name.value)[0]||edit.row;
  const marker=changeLevel(edit.row,Number(level.value));
  if(!marker||!name.value.startsWith(row.marker)){hint.textContent=label('manual');return}
  name.value=marker+name.value.slice(row.marker.length);hint.textContent=label('undo');
 });
 name.addEventListener('input',e=>{
  if(e.isComposing||ime)return;
  const row=headings(name.value.trim())[0];
  if(row)level.value=String(row.level);
 });
 dock.addEventListener('pointerdown',e=>{
  if(blocked()&&ime!==e.target)e.preventDefault();
 });
 dock.addEventListener('click',e=>{
  if(blocked()||dock.hidden)return;
  const button=e.target.closest('button');
  if(!button)return;
  if(button===closeButton){close();return}
  if(edit){
   if(button.matches('.loCancel'))cancel();
   if(button.matches('.loApply'))apply();
   return;
  }
  const i=Array.prototype.indexOf.call(list.children,button.parentElement);
  if(i<0)return;
  if(!valid()){refresh();message('changed');return}
  if(paint)refresh();
  if(button.matches('.loRename'))startEdit(i);else jump(i);
 });
 dock.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229||blocked()||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Escape'){
   e.preventDefault();e.stopPropagation();
   if(edit)cancel();else close();
   return;
  }
  if(edit&&e.target===name&&e.key==='Enter'){e.preventDefault();apply();return}
  const item=e.target.closest('li');
  if(!item)return;
  const i=Array.prototype.indexOf.call(list.children,item);
  if(e.key==='F2'){e.preventDefault();startEdit(i);return}
  const to={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:rows.length-1}[e.key];
  if(!Number.isInteger(to))return;
  e.preventDefault();
  const next=list.children[Math.max(0,Math.min(to,rows.length-1))];
  (e.target===item.firstElementChild?next.firstElementChild:next.lastElementChild).focus();
 });
 mounted={open,close};
 return true;
}
Object.defineProperty(globalThis,'letterOutline',{value:Object.freeze({
 mount,open:()=>mount()&&mounted.open(),close:()=>mounted?.close()||false
})});
})();
