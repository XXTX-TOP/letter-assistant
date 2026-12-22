// This file is executed through callAsyncJavaScript in the hosted probe.
// AppKit receives only hard-coded fixture characters. It exercises WebKit's
// editing and marked-text paths, not an installed IME or physical display.
const send=window.webkit?.messageHandlers?.fixtureInput;
if(!hosted||!send)throw Error('requires hosted responder');
const ensure=(v,why)=>{if(!v)throw Error(why)};
const now=()=>performance.now();
const tick=()=>new Promise(ok=>requestAnimationFrame(ok));
const stats=values=>{
 const a=values.slice().sort((a,b)=>a-b),n=a.length,p=x=>a[Math.ceil(n*x)-1];
 return {n,p50:p(.5),p95:p(.95),p99:p(.99),mean:+(a.reduce((a,b)=>a+b,0)/n).toFixed(2)};
};
const input=$('body'),paper=$('sheets'),report={appkit:{},physicalDisplay:null,systemIME:null};
await songReady;await document.fonts.ready;
async function observe(el,action,expected,edited,middle){
 const stamp=now();
 let arrived,painted,confirmed,expectedLength;
 const confirm=()=>{confirmed=now()};
 if(action==='commit')el.addEventListener('compositionend',confirm,{once:true});
 const match=()=>{
  const value=el.value;
  expectedLength=value.length;
  return middle?value===expected:value.endsWith(expected);
 };
 await new Promise((ok,fail)=>{
  const onInput=()=>{
   if(match()){
    arrived=now();
    if(!edited)finish();
   }
  };
  const changed=new MutationObserver(()=>{
   if(arrived===undefined)return;
   if(middle){
    const node=paper.children[middle.page].querySelector('[data-offset="'+middle.offset+'"]');
    if(node?.textContent===middle.text){painted=now();finish()}
    return;
   }
   const frame=paper.lastElementChild;
   const rows=frame.querySelectorAll('[data-offset]');
   const node=rows[rows.length-1]||paper.querySelectorAll('[data-offset]').item(edited-1);
   // Several consecutive keystrokes may end in the same character.
   // Reject unrelated paper mutations until this exact length arrives.
   if(node&&Number(node.dataset.offset)+node.textContent.length===expectedLength&&node.textContent.endsWith(expected)){
    painted=now();finish();
   }
  });
  const timer=setTimeout(()=>finish('missing '+action+' '+(arrived===undefined?'input':'preview')),3000);
  function finish(reason){
   clearTimeout(timer);changed.disconnect();el.removeEventListener('input',onInput,true);
   if(reason)fail(Error(reason));else ok();
  }
  if(edited)changed.observe(paper,{subtree:true,childList:true,characterData:true});
  el.addEventListener('input',onInput,true);
  send.postMessage(action);
 });
 await tick();
 const frame=now();
 if(action==='commit')ensure(confirmed!==undefined&&confirmed<=painted,'composition not confirmed before render');
 return {confirmToDOM:confirmed===undefined?null:painted-confirmed,
  confirmToFrame:confirmed===undefined?null:frame-confirmed,dispatchToInput:arrived-stamp,inputToDOM:painted===undefined?null:painted-arrived,
  // Keep the post-mutation interval per sample. Differences of two P95s
  // do not identify when an individual keystroke was delayed.
  domToFrame:painted===undefined?null:frame-painted,
  dispatchToFrame:frame-stamp,inputToFrame:frame-arrived};
}
// Attribute a separate burst; never wrap the getters in the latency samples.
async function attribute(el,n){
 const metrics={};
 function watch(key,get){
  const m=metrics[key]={calls:0,ms:0};
  return function(){
   const start=now();
   try{return get.apply(this,arguments)}
   finally{m.calls++;m.ms+=now()-start}
  };
 }
 const names=['selectionStart','selectionEnd','value'];
 const box=Element.prototype.getBoundingClientRect,rich=textMarks.letter;
 metrics.markRows=0;
 try{
  for(const key of names){
   const descriptor=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,key);
   Object.defineProperty(el,key,{...descriptor,get:watch(key,descriptor.get)});
  }
  Element.prototype.getBoundingClientRect=watch('rect',box);
  const traced=watch('markTime',rich);
  textMarks.letter=(...args)=>{
   const result=traced(...args);
   const value=Object.getOwnPropertyDescriptor(result,'body')?.value;
   metrics.markRows+=value?.length||0;
   return result;
  };
  for(let i=0;i<8;i++){
   await observe(el,'plain','甲',n);
   clearTimeout(storeTimer);
  }
 }finally{
  Element.prototype.getBoundingClientRect=box;textMarks.letter=rich;
  for(const key of names)delete el[key];
 }
 return metrics;
}
function summarize(samples){
 const result={};
 for(const key of Object.keys(samples[0])){
  const values=samples.map(r=>r[key]).filter(v=>v!==null);
  result[key]=values.length?stats(values):null;
 }
 return result;
}
// Equal-width replacements at the end can miss the cost of shifting every
// following offset. Check real insertions near the start and on page 80.
async function insertOnPage(page,n){
 const nodes=paper.children[page].querySelectorAll('[data-offset]');
 const node=nodes[Math.floor(nodes.length/2)];
 const offset=Number(node.dataset.offset),line=node.textContent,at=offset+5;
 const initial=input.value,anchor=paper.lastElementChild;
 ensure(initial.startsWith(line,offset),'wrong middle anchor');
 input.setSelectionRange(at,at);
 await tick();await tick();
 const samples=[];
 for(let i=1;i<=22;i++){
  const add='甲'.repeat(i);
  const expected=initial.slice(0,at)+add+initial.slice(at);
  const text=line.slice(0,5)+add+line.slice(5);
  const row=await observe(input,'plain',expected,n,{offset,text,page});
  ensure(input.selectionEnd===at+i,'caret drift');
  if(i>2)samples.push(row);
  clearTimeout(storeTimer);
 }
 const old=paper.innerHTML,count=$('count').textContent,retained=paper.lastElementChild===anchor;
 resetMetrics();render();
 ensure(old===paper.innerHTML&&count===$('count').textContent,'mid-document reflow mismatch');
 return {...summarize(samples),retained,fullMatch:true};
}
async function typeSeries(el,n,cases,control=false){
 const composition={start:0,end:0},started=()=>composition.start++,ended=()=>composition.end++;
 el.addEventListener('compositionstart',started);
 el.addEventListener('compositionend',ended);
 for(const action of control?['plain']:['plain','commit']){
  const samples=[];
  const count=20,character=action==='plain'?'甲':'家';
  for(let i=0;i<count+2;i++){
   const original=el.value;
   if(action==='commit')await observe(el,'mark','jia',0);
   const row=await observe(el,action,character,control?0:n);
   ensure(el.value===original+character,'insert drift '+action);
   if(i>=2)samples.push(row);
   clearTimeout(storeTimer);
  }
  cases[action]=summarize(samples);
 }
 el.removeEventListener('compositionstart',started);
 el.removeEventListener('compositionend',ended);
 cases.composition=composition;
 ensure(control||composition.start===22&&composition.end===22,'composition count drift');
}
async function sample(pages,n,control,photos,marked=false){
 const marks=marked?{subject:[[0,2,1,'']],body:[[0,4,1,'FF0000']]}:undefined;
 const originalParent=input.parentNode,originalNext=input.nextSibling;
 let text;
 for(let i=0;i<3;i++){
  text=Array.from({length:n},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
  ensure(text.length<=input.maxLength,'fixture exceeds editor limit');
  restore({subject:'合成核对',to:'虚构单位',body:text,marks,closing:'特此函告。',blocks:photos||[],attachment:photos?'现场复核记录':''});
  clearTimeout(storeTimer);
  if(paper.childElementCount===pages)break;
  n+=(pages-paper.childElementCount)*paper.children[2].querySelectorAll('[data-offset]').length;
 }
 ensure(paper.childElementCount===pages,'page count mismatch');
 ensure(input===$('body')&&input.parentNode===originalParent&&input.nextSibling===originalNext&&input.value===text,'restore identity');
 await tick();
 if(photos)await thumbnails;
 const el=control?input.cloneNode(false):input;
 if(control){
  el.removeAttribute('id');el.value=text;
  el.style.cssText='position:fixed;top:40px;left:20px;z-index:900;width:'+input.offsetWidth+'px;height:'+input.offsetHeight+'px;font-size:15px;line-height:1.9';
  document.body.append(el);
 }
 el.focus({preventScroll:true});el.setSelectionRange(text.length,text.length);
 await tick();await tick();
 ensure(document.activeElement===el,'no keyboard focus');
 const cases={pages:paper.childElementCount,paragraphs:n,letters:text.length};
 await typeSeries(el,n,cases,control);
 if(pages===100&&!control){
  cases.getters=await attribute(el,n);
  cases.page80=await insertOnPage(79,n);
  cases.page2=await insertOnPage(1,n);
 }
 el.blur();
 if(control)el.remove();
 else{
  if(photos){
   const captions=[...paper.querySelectorAll('.caption')].map(e=>e.textContent);
   ensure(captions.length===4&&captions.every((t,i)=>t===photos[i].caption),'photo caption drift');
   cases.captions=captions.length;
  }
  previewSync.flush();
  if(marked){
   const first=paper.querySelector('[data-offset="0"] .markedBold'),actual=getDraft().marks;
   ensure(first?.textContent===text.slice(0,4)&&first.style.color==='rgb(255, 0, 0)','styled text drift');
   ensure(JSON.stringify(actual?.body)===JSON.stringify(marks.body)&&
    JSON.stringify(actual?.subject)===JSON.stringify(marks.subject),'mark ranges drift');
   cases.styled=true;
  }
  ensure(Array.from(paper.querySelectorAll('[data-offset]'),node=>node.textContent).join('\n')===el.value,'body mismatch');
  const old=paper.innerHTML;
  resetMetrics();render();
  ensure(old===paper.innerHTML,'fresh layout mismatch');cases.fullMatch=true;
 }
 const key=marked?'styled':control?'control':photos&&pages===100?'editingPhoto':'editing';
 report.appkit[key+pages+'p']=cases;
}
// The separate queue experiment reuses observe() without changing the
// ordinary paired run or the desktop application.
if(typeof compareQueues==='function')return compareQueues();
for(const [pages,n] of [[1,6],[10,250],[100,2770]]){
 await sample(pages,n,true);
 await sample(pages,n,false);
}
// Match the four-picture script sample through the real AppKit text path.
const canvas=document.createElement('canvas');
canvas.width=360;canvas.height=240;
const context=canvas.getContext('2d');
const pictures=Array.from({length:4},(_,i)=>{
 context.fillStyle='rgb(50,90,'+(60+i*30)+')';context.fillRect(0,0,360,240);
 return {kind:'photo',caption:'合成附图'+i,pics:[{url:canvas.toDataURL('image/jpeg'),w:360,h:240}]};
});
await sample(4,28,false,pictures);
await sample(100,2770,false,pictures);
// A prior highlight in the same letter must survive every later edit.
await sample(10,250,false,null,true);
await sample(100,2770,false,null,true);
// Notices share the Mac input control path, but have a different form,
// model and renderer. Check the actual project model as well as the paper.
for(const n of [6,250]){
 const field=$('docBody'),body=Array.from({length:n},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
 const draft={...projectDocs.blank('公告'),title:'关于合成复核的公告',body};
 ensure(projectUI.choose('公告',draft,true),'opening notice');
 await document.fonts.ready;
 field.focus({preventScroll:true});field.setSelectionRange(body.length,body.length);
 await tick();await tick();
 ensure(field===$('docBody')&&field.value===body&&document.activeElement===field,'notice focus');
 const data={pages:paper.childElementCount,paragraphs:n,letters:body.length};
 let statusWrites=0;
 const count=changes=>{statusWrites+=changes.length};
 const observer=new MutationObserver(count);
 observer.observe($('state'),{childList:true});
 await typeSeries(field,n,data);
 count(observer.takeRecords());observer.disconnect();
 data.statusWrites=statusWrites;
 ensure(projectUI.get().body===field.value,'notice model stale');
 ensure(Array.from(paper.querySelectorAll('[data-offset]'),node=>node.textContent).join('\n')===field.value,'notice preview stale');
 const markup=paper.innerHTML;
 resetMetrics();projectUI.render();
 ensure(paper.innerHTML===markup,'notice full layout mismatch');
 data.fullMatch=true;
 report.appkit['notice'+n]=data;
 field.blur();
}
return JSON.stringify(report);
