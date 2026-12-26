// Continuous, local preview. A Word renderer remains authoritative for pagination and fields.
const wordView=(()=>{
 const make=(tag,cls='',value='')=>{
  const el=document.createElement(tag);if(cls)el.className=cls;if(value)el.textContent=value;return el;
 };
 const clamp=(n,lo,hi)=>Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):lo;
 const pt=n=>n+'pt';
 function font(el,s){
  const css=el.style,name=s.font||'';
  const face=officeFaces.fromName(name);
  if(face&&face.id!=='sun'&&face.id!=='fang'){
   personalFonts.source(face.id);css.fontFamily=officeFaces.css(face.id);
  }else if(/仿宋|fangsong|Letter Fang/i.test(name))css.fontFamily='var(--face-fang,"Letter Fang"),"仿宋","Letter Song",serif';
  else if(/宋体|simsun/i.test(name))css.fontFamily='"OriginalSong","宋体",SimSun,"Letter Song",serif';
  else if(/楷体|kaiti/i.test(name))css.fontFamily='"楷体",KaiTi,"STKaiti",serif';
  else if(/黑体|hei/i.test(name))css.fontFamily='"黑体","PingFang SC",sans-serif';
  else if(/^[a-zA-Z\u3400-\u9fff\d _-]{1,64}$/.test(name))css.fontFamily='"'+name+'","OriginalSong","Letter Song",serif';
  if(s.size)css.fontSize=pt(clamp(s.size,5,65));
  if(s.color)css.color='#'+s.color;
  if(s.bold)css.fontWeight='bold';
  if(s.underline)css.textDecoration='underline';
  if(s.italic)css.fontStyle='italic';
 }
 function styleParagraph(p){
  const css=p.el.style,s={...p.style,...p.override};
  const size=clamp(s.size||(p.cell?10.5:14),5,65);
  css.fontSize=pt(size);
  css.lineHeight=s.line?s.rule==='auto'?String(clamp(s.line/240*1.23,1.02,3.6)):pt(clamp(s.line/20,size*1.06,110)):'1.5';
  css.textAlign=({left:'left',right:'right',center:'center',both:'justify',distribute:'justify'})[s.align]||'left';
  css.marginLeft=pt(clamp(s.left/20,0,420));
  css.textIndent=s.chars!==''?clamp(+s.chars/100,0,8)+'em':pt(clamp(s.indent/20,0,150));
  css.paddingTop=pt(clamp(s.before/20,0,80));css.paddingBottom=pt(clamp(s.after/20,0,80));
  if(s.border)css.borderBottom='0.75pt solid #222';
  if(p.role==='meta'){css.fontSize='10pt';css.textIndent='0';css.whiteSpace='pre-wrap'}
 }
 function drawText(t,textOnly=false){
  const pieces=wordSource.distribute(t);
  const marked=!!t.marks?.length;
  if(textOnly&&!marked&&!t.hadMarks&&t.el.childElementCount===pieces.length){
   for(let i=0;i<pieces.length;i++){
    const span=t.el.children[i];
    if(span.textContent!==pieces[i])span.textContent=pieces[i];
   }
   return;
  }
  t.el.replaceChildren();t.hadMarks=marked;
  let offset=0;
  for(let i=0;i<pieces.length;i++){
   const add=(s,flags=0,color='',id)=>{
    if(id)personalFonts.source(id);
    const el=make('span',flags||color||id?'textMark':'',s);
    font(el,{...t.units[i]?.style,...t.p.override});
    if(flags||color||id)el.style.cssText+=textMarks.css(flags,color,id);
    t.el.appendChild(el);return '';
   };
   textMarks.format(pieces[i],t.marks,add,add,offset);
   offset+=pieces[i].length;
  }
 }
 // The inspector reads XML only. Request the bytes of a photo at most
 // once while it approaches the desk, and cancel queued work on close.
 function mediaQueue(m,onFailure){
  const wait=new Map(),targets=new WeakMap();
  let active=0,frame=0,stopped=false;
  const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(changes=>{
   for(const {target,isIntersecting} of changes){
    if(isIntersecting)wait.set(target,targets.get(target));
    else wait.delete(target);
   }
   pump();
  },{root:$('desk'),rootMargin:'560px 0px'});
  function failed(img){
   if(stopped||!img.parentNode)return;
   img.replaceWith(make('span','noImage','〔原图保留〕'));m.hiddenImages++;
   if(!frame&&onFailure)frame=requestAnimationFrame(()=>{frame=0;if(!stopped)onFailure()});
  }
  async function load(img,pic){
   try{
    const item=await wordLetter.image(m,pic);
    if(stopped||!img.parentNode)return;
    if(!item)return failed(img);
    if(!item.url)item.url=URL.createObjectURL(item.blob);
    img.style.width=pt(clamp(pic.width||item.w*.75,5,720));
    img.style.aspectRatio=item.w+' / '+item.h;
    img.onerror=()=>failed(img);img.src=item.url;
   }catch(_){failed(img)}
   finally{active--;pump()}
  }
  function pump(){
   while(!stopped&&active<2&&wait.size){
    const [img,pic]=wait.entries().next().value;
    wait.delete(img);observer?.unobserve(img);active++;
    load(img,pic);
   }
  }
  m.stopImages=()=>{
   stopped=true;observer?.disconnect();wait.clear();cancelAnimationFrame(frame);
   m.queueImage=m.stopImages=null;
  };
  m.queueImage=(img,pic)=>{
   if(observer){targets.set(img,pic);observer.observe(img)}
   else{wait.set(img,pic);pump()}
  };
 }
 function photo(m,pic){
  if(!pic.path){m.hiddenImages++;return make('span','noImage','〔原图保留〕')}
  const img=pic.el=make('img');
  img.alt='原文图片';img.loading='lazy';img.decoding='async';
  const width=clamp(pic.width||140,5,720),height=clamp(pic.height||Math.min(width*.7,160),5,1400);
  img.style.width=pt(width);img.style.aspectRatio=width+' / '+height;
  m.queueImage(img,pic);
  return img;
 }
 function paragraph(m,p){
  const el=p.el=make('div','wp');el.dataset.pid=p.index;
  styleParagraph(p);
  if(p.role==='meta')el.classList.add('letterMeta');
  if(p.style.prefix)el.appendChild(make('span','',p.style.prefix));
  for(const part of p.parts){
   if(part.kind==='text'){
    part.el=make('span');
    if(part.index!=null){part.el.dataset.ref=part.index;el.classList.add('editable')}
    drawText(part);el.appendChild(part.el);
   }else if(part.kind==='control'){
    el.appendChild(document.createTextNode(part.value));
   }else el.appendChild(photo(m,part));
  }
  if(!p.parts.length&&p.style.size>0)el.style.minHeight=pt(clamp(p.style.size,1,28));
  return el;
 }
 function table(m,t){
  const el=make('table',m.header===t?'wordHeader':''),cols=make('colgroup');
  const width=t.widths.reduce((a,b)=>a+b,0);
  if(width>0)for(const n of t.widths){
   const c=make('col');c.style.width=clamp(100*n/width,0,100)+'%';cols.appendChild(c);
  }
  el.appendChild(cols);
  const merged=new Map();
  for(const row of t.rows){
   const tr=make('tr');let column=0;
   for(const cell of row){
    const span=clamp(cell.span,1,100);
    if(cell.merge==='continue'&&merged.has(column)&&!cell.text()&&!cell.ps.some(p=>p.pictures().length)){
     merged.get(column).rowSpan++;column+=span;continue;
    }
    const td=make('td');td.colSpan=span;
    if(cell.merge==='restart')merged.set(column,td);else merged.delete(column);
    for(const p of cell.ps)td.appendChild(paragraph(m,p));
    tr.appendChild(td);column+=span;
   }
   el.appendChild(tr);
  }
  return el;
 }
 function preview(m,onFailure){
  const root=$('wordPaper'),frag=document.createDocumentFragment(),b=m.box;
  const width=clamp(b.w/20,200,1240);
  root.style.width=pt(width);
  root.style.minHeight=pt(clamp(b.h/20,200,1450));
  root.style.padding=[b.t,b.r,b.b,b.l].map(n=>pt(clamp(n/20,0,width*.31))).join(' ');
  m.stopImages?.();m.hiddenImages=0;
  if(m.media.length)mediaQueue(m,onFailure);
  for(const x of m.content){
   const el=x.kind==='p'?paragraph(m,x):table(m,x);
   // Word merges identical adjacent paragraph borders.
   if(x.kind==='p'&&x.style.border&&frag.lastElementChild?.style.borderBottom)frag.lastElementChild.style.borderBottom='none';
   frag.appendChild(el);
  }
  root.replaceChildren(frag);zoom();$('desk').scrollTop=0;$('desk').scrollLeft=0;
 }
 function zoom(width=previewDeskWidth($('desk'))){
  const avail=width-2;
  if(avail<=0)return;
  // Use the same content box as the draft. Padding can be asymmetric
  // and a scrollbar can appear without a window resize.
  const root=$('wordPaper'),frame=$('wordFrame'),w=root.offsetWidth,h=root.offsetHeight;
  if(!w)return;
  const f=scale||Math.max(.2,Math.min(1.14,avail/w));
  root.style.transform='scale('+f+')';
  frame.style.width=w*f+'px';
  frame.style.height=Math.ceil(h*f)+'px';
  const label=Math.round(f*100)+'%';
  if($('zoom').textContent!==label)$('zoom').textContent=label;
 }
 function focus(p){
  $('wordPaper').querySelector('.active')?.classList.remove('active');
  p.el.classList.add('active');
  if(!$('follow').checked||innerWidth<=760)return;
  const desk=$('desk'),a=p.el.getBoundingClientRect(),b=desk.getBoundingClientRect();
  if(a.top<b.top+12||a.bottom>b.bottom-12)desk.scrollTop+=a.top-b.top-Math.max(14,(b.height-a.height)*.38);
  if(a.left<b.left||a.right>b.right)desk.scrollLeft+=a.left-b.left-Math.max(8,(b.width-a.width)/2);
 }
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>zoom()).observe($('wordPaper'));
 return {make,preview,styleParagraph,drawText,zoom,focus};
})();
