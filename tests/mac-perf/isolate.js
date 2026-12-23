// Same AppKit client, text and viewport. Isolate the field's own work, event
// listeners, layout and composition one factor at a time. No editor behavior
// is disabled in either the correctness suite or the normal timed benchmark.
const native=window.webkit?.messageHandlers?.fixtureInput;
if(!hosted||!native)throw Error('requires isolated hosted WebKit responder');
const tick=()=>new Promise(ok=>requestAnimationFrame(ok));
const now=()=>performance.now(),field=$('body');
const base=Array.from({length:2770},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
const stats=a=>{
 a.sort((a,b)=>a-b);
 return {p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],mean:+(a.reduce((a,b)=>a+b)/a.length).toFixed(1)};
};
const out={isolate:{}};
await songReady;await document.fonts.ready;
async function scenario(name,method){
 restore({subject:'合成输入',to:'虚构单位',body:base});
 clearTimeout(storeTimer);
 const el=field;
 if(method){
  const start=now();
  method(el);
  if(!el.isConnected||el.value!==base||$('body')!==field)throw Error('field changed '+name);
  el.offsetWidth;
  out[name+'Setup']=now()-start;
 }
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
  {
   const last=$('sheets').querySelectorAll('[data-offset]').item(2769);
   if(!last||!el.value.endsWith(last.textContent))throw Error('preview drift '+name);
  }
  if(i>=2){a.push(arrival-began);b.push(completed-arrival);c.push(scheduled-began);d.push(end-began)}
 }
 out.isolate[name]={send:stats(a),turn:stats(b),first:stats(c),second:stats(d)};
 el.blur();previewSync.cancel();
}
function remount(el,whileOut){
 const parent=el.parentNode,next=el.nextSibling;
 el.remove();
 if(whileOut)whileOut(el);
 parent.insertBefore(el,next);
}
function rewrite(el){el.value='';el.value=base}
function hide(el,whileOut,flush){
 const old=el.style.display;
 el.style.display='none';
 if(flush)el.getClientRects();
 if(whileOut)whileOut(el);
 if(old)el.style.display=old;else el.style.removeProperty('display');
}
await scenario('start');
await scenario('rewrite',rewrite);
await scenario('detachOnly',el=>remount(el));
await scenario('detachWrite',el=>remount(el,rewrite));
await scenario('hideWrite',el=>hide(el,rewrite,false));
await scenario('hideReadWrite',el=>hide(el,rewrite,true));
await scenario('hideRead',el=>hide(el,null,true));
await scenario('reinsert',el=>{el.parentNode.insertBefore(el,el.nextSibling)});
await scenario('newValue',el=>{el.value=base+'甲';el.value=base});
await scenario('beforeRender',el=>{el.value='';el.getClientRects();el.value=base});
await scenario('beforeFocus',el=>{el.focus({preventScroll:true});rewrite(el)});
await scenario('afterFocus',el=>{el.focus({preventScroll:true});el.blur();rewrite(el)});
await scenario('secondDetach',el=>remount(el,rewrite));
await scenario('finish');
return JSON.stringify(out);
