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
// An edit on the next available frame can queue behind the preceding one.
// Trace trusted events without changing editor listeners, layout or scheduling.
// Time points are taken in the WebKit content process, including both ends
// of the test-to-AppKit round trip. They do not measure keydown or scanout.
const paper=$('sheets');
const verify=(ok,why)=>{if(!ok)throw Error(why)};
function describe(rows){
 return Object.fromEntries(Object.keys(rows[0]).map(key=>{
  const sample=rows.map(row=>row[key]);
  const s=stats(sample);
  return [key,{n:sample.length,...s,p99:sample[Math.ceil(sample.length*.99)-1]}];
 }));
}
async function traceInsert(expected,page,offset,text){
 const times={},listeners=[];
 const stamp=key=>{verify(times[key]===undefined,'duplicate '+key);times[key]=now()};
 function listen(target,type,capture,fn){
  const handle=event=>{if(event.target===field)fn(event)};
  target.addEventListener(type,handle,capture);
  listeners.push(()=>target.removeEventListener(type,handle,capture));
 }
 let timer,observer;
 try{
  await new Promise((resolve,reject)=>{
   const trace=(key,event)=>{
    if(!event.isTrusted||event.isComposing||times[key]!==undefined){reject(Error('unexpected input event '+key));return}
    stamp(key);
   };
   listen(window,'beforeinput',true,e=>trace('before',e));
   listen(window,'beforeinput',false,e=>trace('processed',e));
   listen(window,'input',true,e=>trace('input',e));
   listen(field,'input',true,e=>{
    trace('target',e);
    if(times.matched!==undefined)return;
    if(field.value!==expected){reject(Error('unexpected body value'));return}
    stamp('matched');
   });
   listen(window,'input',false,e=>trace('handled',e));
   observer=new MutationObserver(()=>{
    if(times.matched===undefined)return;
    const p=paper.children[page].querySelector('[data-offset="'+offset+'"]');
    if(p?.textContent===text){stamp('dom');observer.disconnect();resolve()}
   });
   observer.observe(paper,{subtree:true,childList:true,characterData:true});
   timer=setTimeout(()=>reject(Error('input timeout on page '+(page+1))),3000);
   stamp('start');native.postMessage('plain');
  });
  await tick();stamp('frame');
 }finally{
  clearTimeout(timer);observer?.disconnect();
  for(const remove of listeners)remove();
 }
 const {start,before,processed,input,target,matched,handled,dom,frame}=times;
 const points=[start,before,processed,input,target,matched,handled,dom,frame];
 verify(points.every((v,i)=>Number.isFinite(v)&&(!i||v>=points[i-1])),'missing or reordered milestone');
 return {sendToBefore:before-start,beforeHandlers:processed-before,beforeToInput:input-processed,
  inputToTarget:target-input,match:matched-target,handlers:handled-matched,waitAndRender:dom-handled,
  domToFrame:frame-dom,dispatchToInput:matched-start,inputToDOM:dom-matched,
  inputToFrame:frame-matched,dispatchToFrame:frame-start};
}
async function arrival(page,extraFrame){
 field.blur();
 let n=2770,initial;
 for(let attempt=0;attempt<3;attempt++){
  initial=Array.from({length:n},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
  restore({subject:'合成核对',to:'虚构单位',body:initial,closing:'特此函告。'});
  clearTimeout(storeTimer);
  if(paper.childElementCount===100)break;
  n+=(100-paper.childElementCount)*paper.children[2].querySelectorAll('[data-offset]').length;
 }
 verify(paper.childElementCount===100&&field.value===initial,'wrong length or page count');
 const nodes=paper.children[page].querySelectorAll('[data-offset]');
 const p=nodes[Math.floor(nodes.length/2)],line=p.textContent,offset=Number(p.dataset.offset),at=offset+5;
 verify(initial.startsWith(line,offset)&&line.length>5,'wrong insertion anchor');
 field.focus({preventScroll:true});field.setSelectionRange(at,at);
 await tick();await tick();
 const rows=[];
 try{
  for(let i=1;i<=22;i++){
   if(extraFrame)await tick();
   const add='甲'.repeat(i),expected=initial.slice(0,at)+add+initial.slice(at);
   const row=await traceInsert(expected,page,offset,line.slice(0,5)+add+line.slice(5));
   verify(field.selectionStart===at+i&&field.selectionEnd===at+i&&field.value===expected,'selection or content drift');
   clearTimeout(storeTimer);
   if(i>2)rows.push(row);
  }
  const old=paper.innerHTML,total=$('count').textContent;
  verify([...paper.querySelectorAll('[data-offset]')].map(el=>el.textContent).join('\n')===field.value,'paper text drift');
  resetMetrics();render();
  verify(old===paper.innerHTML&&total===$('count').textContent&&paper.childElementCount===100,'full reflow drift');
  return {page:page+1,extraFrame,paragraphs:n,fullMatch:true,summary:describe(rows),rows};
 }finally{clearTimeout(storeTimer);field.blur();previewSync.cancel()}
}
// Counterbalance the two page positions and inter-key delays. Never pool the
// two pacing policies into one latency or compare disjoint P95 values by sum.
out.arrivals=[];
const pairs=[[1,false],[79,true],[1,true],[79,false]];
for(const pair of [...pairs,...pairs.slice().reverse()])out.arrivals.push(await arrival(...pair));
return JSON.stringify(out);
