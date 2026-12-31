// Copy the first *laid-out* preview into a small, private bitmap. Never hydrate
// a draft to make a cover, serialize DOM, load another URL or persist pixels.
(() => {
 'use strict';
 const MAX={side:360,entries:12,bytes:4*1024*1024,encoded:196608,
  nodes:1250,characters:12000,ranges:2800,images:12,pixels:12000000};
 const acceptable=/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
 const raster=/^data:image\/(?:png|jpeg|webp);base64,/i;
 const visibleBox=r=>r&&Number.isFinite(r.left)&&Number.isFinite(r.top)&&r.width>0&&r.height>0&&r.width<50000&&r.height<50000;
 const logical=n=>Number.parseFloat(n)||0;
 const refuse=()=>{throw Error('Unavailable page')};
 function valid(row){
  return row&&!row.missing&&['recovery','shelf','photo'].includes(row.source)&&
   typeof row.id==='string'&&/^[rsp]-[a-f0-9]{64}$/.test(row.id)&&
   typeof row.version==='string'&&/^[a-f0-9]{64}$/.test(row.version);
 }
 function discard(canvas){
  if(canvas)canvas.width=canvas.height=0;
 }
 function localImage(img,view){
  // This is a reference to an already rendered IMG. Never set src, decode
  // on demand, request a file or follow a srcset/cross-origin substitution.
  const src=img.getAttribute('src')||'';
  if(!img.complete||!img.naturalWidth||!img.naturalHeight||img.hasAttribute('srcset')||
    (img.currentSrc&&img.currentSrc!==src))return false;
  if(raster.test(src))return src.length<=4*1024*1024;
  const location=view.location;
  return src.length<=512&&(src.startsWith('blob:null/')||
   location?.protocol==='file:'&&src.startsWith('blob:file:///')||
   location?.origin&&src.startsWith('blob:'+location.origin+'/'));
 }
 function snapshot(page,canvas){
  const doc=page.ownerDocument,view=doc.defaultView;
  const box=page.getBoundingClientRect(),w=page.offsetWidth,h=page.offsetHeight;
  if(!visibleBox(box)||!(w>=120&&h>=120&&w<=4096&&h<=4096)||page.isConnected===false)refuse();
  const scale=Math.min(1,MAX.side/Math.max(w,h));
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  // The preview is rescaled on displays with different subpixel layouts.
  // Keep an alpha-capable drawing surface so text uses portable grayscale
  // antialiasing. Fill the entire page white before any marks are drawn.
  const ctx=canvas.getContext('2d',{alpha:true,willReadFrequently:true});
  if(!ctx)refuse();
  ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
  const sx=w/box.width,sy=h/box.height;
  if(Math.abs(sx/sy-1)>.03)refuse();
  const place=r=>({x:(r.left-box.left)*sx,y:(r.top-box.top)*sy,w:r.width*sx,h:r.height*sy});
  const onPage=r=>r.x+r.w>0&&r.y+r.h>0&&r.x<w&&r.y<h;
  const rootStyle=view.getComputedStyle(page);
  // Switching to the center hides the editor above the sheet; its geometric
  // boxes remain valid. Explicitly hidden content inside that sheet is skipped.
  const inherited=rootStyle.visibility==='hidden';
  let nodes=0,characters=0,ranges=0,images=0,pixels=0,drawn=0,segmenter;
  const range=doc.createRange();
  function boxPaint(css,r,background=css.backgroundColor){
   const {x,y,w,h}=r;
   if(css.backgroundImage&&css.backgroundImage!=='none')refuse();
   if(background&&background!=='transparent'&&background!=='rgba(0, 0, 0, 0)'){
    ctx.fillStyle=background;
    ctx.fillRect(x,y,w,h);
   }
   for(const side of ['Top','Bottom','Left','Right']){
    const k='border'+side,n=logical(css[k+'Width']);
    if(!n||['none','hidden'].includes(css[k+'Style']))continue;
    ctx.fillStyle=css[k+'Color'];
    if(side==='Top'||side==='Bottom')ctx.fillRect(x,side==='Top'?y:y+h-n,w,n);
    else ctx.fillRect(side==='Left'?x:x+w-n,y,n,h);
   }
  }
  function picture(node,css,r){
   if(++images>MAX.images||!localImage(node,view))refuse();
   const a=node.naturalWidth,b=node.naturalHeight;
   if(!Number.isFinite(a*b)||a*b>4200000||(pixels+=a*b)>MAX.pixels)refuse();
   let width=r.w,height=r.h;
   if(css.objectFit==='contain'){
    const factor=Math.min(r.w/a,r.h/b);width=factor*a;height=factor*b;
   }else if(css.objectFit&&css.objectFit!=='fill')refuse();
   ctx.drawImage(node,r.x+(r.w-width)/2,r.y+(r.h-height)/2,width,height);
   drawn++;
  }
  // WebKit's check() can reject the entire list even when local Songti
  // already rendered the text and the bundled fallback was never requested.
  // Omit only the unused secondary face in our known stack. A missing
  // primary font, an in-flight face or any remaining failed check is fatal.
  let unused;
  function fontFor(prefix,family,text){
   const faces=doc.fonts,font=prefix+family;
   if(!faces?.check||faces.check(font,text))return font;
   if(faces.status!=='loaded'||!family.includes('Letter Song'))refuse();
   if(unused===undefined){
    const match=Array.from(faces).filter(f=>/^["']?Letter Song["']?$/.test(f.family));
    unused=match.length===1&&match[0].status==='unloaded';
   }
   if(!unused)refuse();
   const local=family.replace(/(,\s*SimSun),\s*(?:"Letter Song"|'Letter Song'|Letter Song)(?=,)/,'$1');
   if(local===family||!faces.check(prefix+local,text))refuse();
   return prefix+local;
  }
  function words(text,css,r,fit=true){
   if(!text.trim()||!onPage(r))return;
   const size=logical(css.fontSize),family=css.fontFamily||'serif';
   if(!(size>0&&size<=320)||family.length>1024||/url\s*\(/i.test(family))refuse();
   const font=fontFor((css.fontStyle||'normal')+' '+(css.fontWeight||'400')+' '+size+'px ',family,text);
   ctx.font=font;ctx.fillStyle=css.color||'#111';
   ctx.textBaseline='middle';ctx.textAlign='left';ctx.direction=css.direction==='rtl'?'rtl':'ltr';
   const width=ctx.measureText(text).width;
   if(!Number.isFinite(width)||width<=0)refuse();
   ctx.save();
   ctx.translate(r.x,r.y+r.h/2);
   // The live range includes letter spacing, justification and zoom.
   ctx.scale(fit?r.w/width:1,1);
   ctx.fillText(text,0,0);
   if(css.textDecorationLine?.includes('underline'))ctx.fillRect(0,r.h*.43,width,size/22);
   ctx.restore();drawn++;
  }
  function textNode(node,css){
   const s=node.data;
   if((characters+=s.length)>MAX.characters)refuse();
   if(!s.trim())return;
   if(css.writingMode&&!['horizontal-tb','lr-tb'].includes(css.writingMode))refuse();
   // Split only wrapped fragments. A grapheme, including a surrogate pair,
   // is never cut in half to determine the next line's left edge.
   let breaks;
   function split(a,b){
    if(++ranges>MAX.ranges)refuse();
    range.setStart(node,a);range.setEnd(node,b);
    const rects=range.getClientRects();
    if(rects.length>1){
     if(!breaks){
      if(typeof Intl.Segmenter!=='function')refuse();
      segmenter??=new Intl.Segmenter(undefined,{granularity:'grapheme'});
      breaks=Array.from(segmenter.segment(s),part=>part.index);
     }
     const mid=(a+b)>>>1;
     let lo=0,hi=breaks.length;
     while(lo<hi){
      const i=(lo+hi)>>>1;
      if(breaks[i]<mid)lo=i+1;else hi=i;
     }
     const at=breaks[lo]<b?breaks[lo]:breaks[lo-1];
     if(at>a&&at<b){split(a,at);split(at,b);return}
    }
    const r=rects[0];
    if(!visibleBox(r))return;
    const raw=s.slice(a,b),value=/^(?:pre|break-spaces)/.test(css.whiteSpace)?
     raw.replace(/[\r\n]/g,''):raw.replace(/[ \t\n\r]+/g,' ');
    words(value,css,place(r));
   }
   split(0,s.length);
  }
  function visit(node,parent,depth){
   if(++nodes>MAX.nodes||depth>28)refuse();
   if(node.nodeType===3){textNode(node,parent);return}
   if(node.nodeType!==1||node.hidden||node.getAttribute('aria-hidden')==='true'||
    node.classList.contains('dim')||/^(?:SCRIPT|STYLE|TEMPLATE|INPUT|TEXTAREA|BUTTON|SELECT|BR|NOSCRIPT)$/.test(node.tagName))return;
   if(/^(?:IFRAME|VIDEO|OBJECT|EMBED|CANVAS|SVG)$/i.test(node.tagName))refuse();
   const css=node===page?rootStyle:view.getComputedStyle(node);
   if(css.display==='none'||css.visibility==='collapse'||css.visibility==='hidden'&&(!inherited||node.style.visibility==='hidden'&&node!==page))return;
   const alpha=Number(css.opacity||'1');
   if(!alpha)return;
   const bounds=node.getBoundingClientRect(),r=visibleBox(bounds)?place(bounds):null;
   ctx.save();ctx.globalAlpha*=alpha;
   if(r&&onPage(r)){
    // Apply the screen-only reader override to the paper, never to content.
    const paper=node===page&&rootStyle.getPropertyValue?.('--la-cover-paper');
    boxPaint(css,r,paper||css.backgroundColor);
    if(node.tagName==='IMG')picture(node,css,r);
    const n=node.getAttribute('data-seq');
    if(n&&/^\d{1,4}\.$/.test(n)){
     const size=logical(css.fontSize);
     words(n,css,{x:r.x-1.5*size,y:r.y+logical(css.paddingTop),w:1.5*size,h:logical(css.lineHeight)||size},false);
    }
    if(node!==page&&css.overflow==='hidden'){
     ctx.beginPath();ctx.rect(r.x,r.y,r.w,r.h);ctx.clip();
    }
   }
   for(let child=node.firstChild;child;child=child.nextSibling)visit(child,css,depth+1);
   ctx.restore();
  }
  visit(page,rootStyle,0);
  if(!drawn)refuse();
  // Keep only rasterized pixels. A canvas display list may otherwise keep
  // references to source photographs or the editor's detached DOM alive.
  return ctx.getImageData(0,0,canvas.width,canvas.height);
 }
 async function encode(pixels,needed){
  // Delay encoding until a visible cell actually asks. Prefer crisp PNG text,
  // but bound photo-heavy output before sending it across the native bridge.
  const canvas=globalThis.document.createElement('canvas');
  try{
   canvas.width=pixels.width;canvas.height=pixels.height;
   // Snapshot pixels already live on the CPU. Avoid a GPU upload/readback
   // pair on this encode-only surface.
   canvas.getContext('2d',{alpha:false,willReadFrequently:true}).putImageData(pixels,0,0);
   if(typeof canvas.toBlob==='function'&&typeof globalThis.FileReader==='function'){
    // Don't allocate a large base64 string just to throw it away. Check the
    // exact encoded length before reading, including the data-URL header.
    for(const type of ['image/png','image/jpeg']){
     const blob=await new Promise(resolve=>canvas.toBlob(resolve,type,type==='image/jpeg' ? .86 : undefined));
     if(!needed())return null;
     if(!blob||!blob.size||blob.type!==type)return '';
     const prefix='data:'+type+';base64,';
     if(prefix.length+4*Math.ceil(blob.size/3)>MAX.encoded)continue;
     const data=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onabort=reader.onerror=()=>reject(Error('Unavailable cover'));
      reader.readAsDataURL(blob);
     });
     return data?.startsWith(prefix)&&data.length<=MAX.encoded&&acceptable.test(data)?data:'';
    }
    return '';
   }
   // Older offline views without a Blob reader retain their bounded path.
   let data=canvas.toDataURL('image/png');
   if(data.length>MAX.encoded)data=canvas.toDataURL('image/jpeg',.86);
   return data.length<=MAX.encoded&&acceptable.test(data)?data:'';
  }finally{discard(canvas)}
 }
 // The store is deliberately not queried here. A visible row grants no right
 // to load its attachments, reopen an external file or restore a draft.
 globalThis.createLetterThumbnails=function createLetterThumbnails(_options={}){
  const cache=new Map(),encodings=new Set();
  let bytes=0,epoch=0,closed=false;
  function remove(id){
   const item=cache.get(id);
   if(!item)return;
   bytes-=item.cost;
   item.pixels?.data.fill(0);item.pixels=null;item.data='';
   cache.delete(id);
  }
  function remember(id,item){
   if(cache.has(id))cache.delete(id);
   cache.set(id,item);
   while(cache.size&&(bytes+(staged?.data.byteLength||0)>MAX.bytes||cache.size>MAX.entries))remove(cache.keys().next().value);
  }
  let staged;
  function drop(){
   staged?.data.fill(0);
   staged=null;
  }
  function invalidate(){
   epoch++;
   drop();
   for(const id of cache.keys())remove(id);
  }
  function cached(row){
   return !!row?.version&&cache.get(row.id)?.version===row.version;
  }
  // Keep at most one unpublished page. Never hand its bytes or DOM to the
  // center. WebKit can evict document faces as soon as the view is hidden.
  function prepare(surface){
   drop();
   if(closed)return null;
   const at=epoch;
   let canvas;
   try{
    const page=surface?.matches?.('.paper')?surface:surface?.querySelector?.('.paper');
    if(!page?.ownerDocument||page.ownerDocument!==globalThis.document||page.isConnected===false)return null;
    canvas=page.ownerDocument.createElement('canvas');
    const pixels=snapshot(page,canvas);
    if(closed||at!==epoch){pixels.data.fill(0);return null}
    while(bytes+pixels.data.byteLength>MAX.bytes&&cache.size)remove(cache.keys().next().value);
    staged=pixels;
    return publish.bind(null,pixels);
   }catch{return null}
   finally{discard(canvas)}
  }
  function publish(pixels,row){
   if(staged!==pixels)return false;
   if(closed||!valid(row)){drop();return false}
   staged=null;
   const {id,version}=row,cost=pixels.data.byteLength;
   remove(id);bytes+=cost;
   remember(id,{version,pixels,cost,data:''});
   return true;
  }
  async function capture(row,surface){
   if(closed||!valid(row))return false;
   const {id,version}=row;
   remove(id);
   const ready=prepare(surface);
   return ready?ready(id===row.id&&version===row.version?row:null):false;
  }
  // The web grid has four image slots. A new grid can overlap completions
  // from the previous grid. Bound the working canvases across both.
  async function ensureEncoded(id,item,current){
   const readers=item.readers||(item.readers=new Set());
   readers.add(current);
   try{
    while(current()&&!item.data){
     if(!item.encoding){
      if(encodings.size>=4){await Promise.race(encodings);continue}
      const needed=()=>{for(const live of readers)if(live())return true;return false};
      const job=encode(item.pixels,needed).catch(()=>'').then(data=>{
       if(data===null||!needed())return;
       if(!data){remove(id);return}
       // Publish before releasing the in-flight slot. A second cell must
       // never start a second encoding between completion and delivery.
       bytes-=item.cost;item.pixels.data.fill(0);item.pixels=null;
       item.data=data;item.cost=data.length*2;bytes+=item.cost;
       remember(id,item);
      }).finally(()=>{
       encodings.delete(job);item.encoding=null;
      });
      encodings.add(job);item.encoding=job;
     }
     await item.encoding;
    }
   }finally{readers.delete(current)}
  }
  // In a web tile the captured raster and its destination are in the same
  // document. Copy it once to a disposable canvas. No URI, new image request,
  // compression, reader or decoder is needed. The Swift host still needs a
  // bounded encoded result to cross its process boundary.
  function surface(row,signal){
   if(closed||signal?.aborted||!valid(row))return null;
   const {id,version}=row,item=cache.get(id);
   if(!item?.pixels||item.version!==version)return null;
   let canvas;
   try{
    canvas=globalThis.document.createElement('canvas');
    canvas.width=item.pixels.width;canvas.height=item.pixels.height;
    canvas.getContext('2d',{alpha:false}).putImageData(item.pixels,0,0);
    if(signal?.aborted||cache.get(id)!==item||row.id!==id||row.version!==version||row.missing){
     discard(canvas);return null;
    }
    remember(id,item);
    return canvas;
   }catch{discard(canvas);return null}
  }
  async function thumbnail(row,signal){
   if(closed||signal?.aborted||!valid(row))return '';
   const {id,version}=row,at=epoch,item=cache.get(id);
   const current=()=>!closed&&!signal?.aborted&&at===epoch&&cache.get(id)===item&&
    valid(row)&&row.id===id&&row.version===version;
   if(!item||item.version!==version)return '';
   await Promise.resolve();
   if(!current())return '';
   try{
    if(!item.data)await ensureEncoded(id,item,current);
    else remember(id,item);
    return current()?item.data:'';
   }catch{if(current())remove(id);return ''}
  }
  function close(){closed=true;invalidate()}
  return {surface,thumbnail,capture,prepare,cached,invalidate,clear:invalidate,close};
 };
})();
