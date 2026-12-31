// Screen-only. The document owns every frame; never clone, wrap or reorder a page.
;(()=>{
 'use strict';
 const layouts={single:'单页',double:'双页',auto:'自动'};
 const tones={white:'白色',warm:'暖米',green:'浅绿',dark:'深色'};
 const gap=16;
 let root,desk,trigger,panel,hint,mode='single',tone='white',pages=0,focusPage=0,described='';
 const inactive=()=>document.body.matches('.reading,.pdfCapture,.preparingPrint');
 function range(row,total){
  if(mode==='single'||!root?.hasAttribute('data-la-pair')||inactive())return;
  const first=Math.max(0,Math.min(row,Math.ceil(total/2)-1))*2+1;
  return first<total?first+'–'+(first+1):first;
 }
 function describe(pair){
  const text=mode==='double'&&!pair?(pages<2?'只有一页，增加页面后并排显示':'预览区较窄，已临时切为单页'):
   mode==='auto'?'自动 · 当前'+(pair?'双页':'单页'):'只改变屏幕显示，不影响打印';
  const name='阅读视图 · '+layouts[mode]+' · '+tones[tone];
  if(described===name+text)return;
  described=name+text;
  hint.textContent=text;
  trigger.title=name;
  trigger.setAttribute('aria-label',name);
  globalThis.letterWorkbenchRefresh?.(panel);
 }
 // Width is the *usable* desk width, after the host's paddings and scrollbar.
 // Keep the user's manual scale. Auto pairs only when both pages would fit.
 function layout(sheets,avail,w,scale){
  if(!root||sheets!==root)return;
  if(mode==='single'&&!root.hasAttribute('data-la-pair'))return;
  if(inactive())return;
  pages=root.childElementCount;
  if(!pages){root.removeAttribute('data-la-pair');describe(false);return}
  const width=(avail-gap)/2;
  const pair=pages>1&&width>=320&&(mode==='double'||mode==='auto'&&width>=w*(scale||.55));
  const old=root.hasAttribute('data-la-pair');
  describe(pair);
  if(pair===old)return pair?{width}:undefined;
  // Retain the top page and intra-page position across column changes.
  const frame=root.firstElementChild,position=desk.scrollTop/(frame.offsetHeight+22);
  const row=Math.floor(position);
  if(!old)focusPage=row;
  else if(Math.floor(focusPage/2)!==row)focusPage=row*2;
  focusPage=Math.min(pages-1,Math.max(0,focusPage));
  root.toggleAttribute('data-la-pair',pair);
  return {width:pair?width:avail,restore(){
   const top=Math.floor(focusPage/(pair?2:1))+position-row;
   desk.scrollTop=top*(frame.offsetHeight+22);
  }};
 }
 function close(restore){
  if(panel.hidden)return;
  panel.hidden=true;
  trigger.setAttribute('aria-expanded','false');
  if(restore)trigger.focus({preventScroll:true});
 }
 function options(name,values,selected,choose){
  const group=document.createElement('div');
  group.setAttribute('role','group');
  group.setAttribute('aria-label',name);
  for(const [key,label] of Object.entries(values)){
   const button=document.createElement('button');
   button.type='button';
   button.textContent=label;
   button.dataset.choice=key;
   button.setAttribute('aria-pressed',String(key===selected));
   button.addEventListener('click',()=>{
    if(inactive()||button.getAttribute('aria-pressed')==='true')return;
    for(const item of group.children)item.setAttribute('aria-pressed',String(item===button));
    choose(key);
   });
   group.append(button);
  }
  panel.append(group);
 }
 function mount(){
  if(trigger)return trigger;
  const tool=document.querySelector('.view .tool');
  const fit=tool?.querySelector('#fit');
  desk=document.querySelector('.view #desk');
  root=desk?.querySelector('#sheets');
  if(!fit||!root||typeof zoom!=='function'){root=null;return null}
  tool.classList.add('laReadTool');
  root.style.setProperty('--la-page-gap',gap+'px');
  trigger=document.createElement('button');
  trigger.id='laReadView';
  trigger.type='button';
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.setAttribute('aria-expanded','false');
  fit.after(trigger);
  panel=document.createElement('section');
  panel.id='laReadOptions';
  panel.hidden=true;
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label','阅读视图');
  trigger.setAttribute('aria-controls',panel.id);
  // In normal single-page editing the original editor already fits every
  // render. A page-list observer is needed only while pairing is requested.
  const pageList=new MutationObserver(()=>{
   if(mode!=='single'&&root.childElementCount!==pages&&!inactive())zoom();
  });
  options('页面排列',layouts,mode,key=>{
   mode=key;
   if(mode==='single'){pageList.disconnect();describe(false)}
   else pageList.observe(root,{childList:true});
   zoom();
  });
  options('纸张颜色',tones,tone,key=>{
   tone=key;
   root.dataset.laTone=tone;
   describe(root.hasAttribute('data-la-pair'));
  });
  hint=document.createElement('div');
  hint.setAttribute('role','status');
  panel.append(hint);
  tool.append(panel);
  describe(false);
  trigger.addEventListener('click',()=>{
   if(!panel.hidden)return close(true);
   if(inactive())return;
   panel.hidden=false;
   trigger.setAttribute('aria-expanded','true');
   panel.querySelector('[aria-pressed=true]').focus({preventScroll:true});
  });
  tool.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&!panel.hidden){e.preventDefault();e.stopPropagation();close(true)}
  });
  const outside=e=>{
   if(!panel.hidden&&!panel.contains(e.target)&&!trigger.contains(e.target))close(false);
  };
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('focusin',outside,true);
  describe(false);
  if(!inactive())zoom();
  return trigger;
 }
 globalThis.letterSpread=Object.freeze({mount,layout,range});
})();
