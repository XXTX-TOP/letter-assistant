// Same AppKit client, text and viewport. Isolate the field's own work, event
// listeners, layout and composition one factor at a time. No editor behavior
// is disabled in either the correctness suite or the normal timed benchmark.
const native=window.webkit?.messageHandlers?.fixtureInput;
if(!hosted||!native)throw Error('requires isolated hosted WebKit responder');
const tick=()=>new Promise(ok=>requestAnimationFrame(ok));
const now=()=>performance.now(),field=$('body'),editor=document.querySelector('.editor'),entry=$('entry');
const base=Array.from({length:2770},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
const stats=a=>{
 a.sort((a,b)=>a-b);
 return {p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],mean:+(a.reduce((a,b)=>a+b)/a.length).toFixed(1)};
};
const out={isolate:{}};
await songReady;await document.fonts.ready;
const standard=previewSync.request;
async function scenario(name,{mute=false,still=false,css='',container='',clone=false,after=false,wrap=false,spell=true,form=true,fixed=false,
                              detach=false,swap=false,bare=false,noLabel=false,inline=false,afterMount=false,skipFocus=false,limit=true}={}){
 restore({subject:'合成输入',to:'虚构单位',body:base});
 clearTimeout(storeTimer);
 const el=clone?field.cloneNode(false):field,label=document.querySelector('label[for=body]');
 const width=field.offsetWidth,height=field.offsetHeight,dim='width:'+width+'px;height:'+height+'px;font-size:15px;line-height:1.9';
 const oldCSS=el.style.cssText,oldEditor=editor.style.cssText,oldCheck=el.getAttribute('spellcheck');
 if(noLabel)label.removeAttribute('for');
 if(clone){
  if(!swap)el.removeAttribute('id');
  if(!afterMount)el.value=base;
  if(inline||!swap)el.style.cssText=dim;
  if(swap)field.replaceWith(el);
  else if(after)field.after(el);else document.body.append(el);
  if(afterMount)el.value=base;
 }else if(detach){
  const parent=field.parentNode,next=field.nextSibling;
  field.remove();field.value='';field.value=base;parent.insertBefore(field,next);
 }
 if(bare)el.removeAttribute('id');
 if(inline||bare)el.style.cssText=dim;
 if(!limit)el.removeAttribute('maxlength');
 if(fixed)el.style.cssText+=';position:fixed;top:40px;left:20px;z-index:900;width:'+field.offsetWidth+'px;height:'+field.offsetHeight+'px;';
 if(css)el.style.cssText+=';'+css;
 if(container)editor.style.cssText+=';'+container;
 if(!spell)el.spellcheck=false;
 if(wrap)el.wrap='off';
 if(!form)el.setAttribute('form','_no_');
 if(still)previewSync.request=()=>{};
 const before=e=>{if(mute&&e.target===el)e.stopImmediatePropagation()};
 window.addEventListener('beforeinput',before,true);
 const focus=e=>{if(e.target===el)e.stopImmediatePropagation()};
 if(skipFocus)for(const key of ['focus','focusin','select','selectionchange','keyup'])window.addEventListener(key,focus,true);
 el.focus({preventScroll:true});el.setSelectionRange(base.length,base.length);
 await tick();await tick();
 const a=[],b=[],c=[],d=[];
 let began,arrival,completed,scheduled;
 for(let i=0;i<12;i++){
  const original=el.value;
  const event=new Promise((ok,bad)=>{
   const timeout=setTimeout(()=>bad(Error('no input '+name)),1500);
   const handle=e=>{
    if(e.target!==el)return;
    arrival=now();
    window.removeEventListener('input',handle,true);
    if(mute)e.stopImmediatePropagation();
    clearTimeout(timeout);
    setTimeout(()=>{completed=now();ok()},0);
   };
   window.addEventListener('input',handle,true);
  });
  began=now();native.postMessage('plain');
  await event;await tick();scheduled=now();await tick();
  const end=now();
  clearTimeout(storeTimer);
  if(original+'甲'!==el.value)throw Error('text drift '+name);
  if(!mute&&!still&&!clone){
   const last=$('sheets').querySelectorAll('[data-offset]').item(2769);
   if(!last||!el.value.endsWith(last.textContent))throw Error('preview drift '+name);
  }
  if(i>=2){a.push(arrival-began);b.push(completed-arrival);c.push(scheduled-began);d.push(end-began)}
 }
 out.isolate[name]={send:stats(a),turn:stats(b),first:stats(c),second:stats(d)};
 window.removeEventListener('beforeinput',before,true);
 previewSync.request=standard;el.blur();previewSync.cancel();
 el.style.cssText=oldCSS;editor.style.cssText=oldEditor;
 if(!spell){if(oldCheck===null)el.removeAttribute('spellcheck');else el.setAttribute('spellcheck',oldCheck)}
 if(!form)el.removeAttribute('form');
 if(wrap)el.removeAttribute('wrap');
 if(skipFocus)for(const key of ['focus','focusin','select','selectionchange','keyup'])window.removeEventListener(key,focus,true);
 if(bare)el.id='body';
 if(!limit)el.maxLength=50000;
 if(noLabel)label.htmlFor='body';
 if(swap)el.replaceWith(field);else if(clone)el.remove();
}
await scenario('start',{mute:true});
await scenario('newInside',{clone:true,after:true,mute:true});
await scenario('newMounted',{clone:true,after:true,mute:true,afterMount:true});
await scenario('newID',{clone:true,swap:true,mute:true});
await scenario('newIDMounted',{clone:true,swap:true,mute:true,afterMount:true});
await scenario('newIDLive',{clone:true,swap:true});
await scenario('newIDInline',{clone:true,swap:true,mute:true,inline:true});
await scenario('bare',{mute:true,bare:true});
await scenario('explicitSize',{mute:true,inline:true});
await scenario('noLabel',{mute:true,noLabel:true});
await scenario('skipFocus',{mute:true,skipFocus:true});
await scenario('noLimit',{mute:true,limit:false});
await scenario('unmounted',{mute:true,detach:true});
await scenario('finish',{mute:true});
return JSON.stringify(out);
