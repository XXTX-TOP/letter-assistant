// Standalone hosted WKWebView only, with a fresh synthetic document.
// A timed geometry read charges outstanding layout to the preceding mutation.
// The scenarios below are independent controls, not keyboard-to-display measurements.
if(!hosted)throw Error('requires hosted Mac');
await songReady;await document.fonts.ready;
const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const now=()=>performance.now(),box=e=>e.getBoundingClientRect().height;
const input=$('body'),desk=$('desk'),sheets=$('sheets'),measure=$('measure');
const cases={},results={cases};
const summary=samples=>{
 const a=samples.slice().sort((a,b)=>a-b),n=a.length;
 const p=x=>+a[Math.ceil(n*x)-1].toFixed(2);
 return {n,p50:p(.5),p95:p(.95),p99:p(.99),mean:+(a.reduce((s,x)=>s+x,0)/n).toFixed(2)};
};
async function timed(key,fn,count=24){
 for(let i=0;i<4;i++)fn(i);
 await tick();
 const values=[];
 const t=now();
 for(let i=0;i<count;i++)fn(i,values);
 cases[key]={total:Math.round(now()-t),samples:summary(values)};
 clearTimeout(storeTimer);
}
const record=(arr,f)=>{const t=now();f();if(arr)arr.push(now()-t)};
function requireValue(ok,why){if(!ok)throw Error(why)}
const sample=n=>Array.from({length:n},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
function reset(n){
 previewSync.cancel();
 restore({subject:'合成用例',to:'虚构单位',body:sample(n),closing:'特此函告。'});
 clearTimeout(storeTimer);
 return input.value.length-1;
}
const char=i=>String.fromCharCode(0x5400+i);
const repr=(i,start)=>input.setRangeText(char(i),start,start+1,'end');
const after=()=>box(desk);
const n=2770;
const end=reset(n);
await tick();
results.pages=sheets.childElementCount;
requireValue(results.pages>80,'long document missing');
const last=sheets.querySelectorAll('[data-offset]');
const node=last[last.length-1].firstChild,content=node.data;
await timed('paperOnly',(i,a)=>record(a,()=>{node.data=content.slice(0,-1)+char(i);after()}));
node.data=content;
await timed('measureOnly',(i,a)=>record(a,()=>{
 measure.innerHTML='<div class="para">测量'+char(i)+'</div>';box(measure);measure.replaceChildren();
}));
await timed('rangeWithoutRead',(i,a)=>record(a,()=>repr(i,end)));
await timed('rangeThenRead',(i,a)=>{repr(i,end);record(a,after)});
// A viewport shortcut is only safe if it can detect an intervening scroll
// synchronously. Charge the pending textarea layout to each prospective read.
for(const [name,read] of [
 ['scrollOffset',()=>desk.scrollLeft+desk.scrollTop],
 ['deskSize',()=>desk.clientHeight+desk.clientWidth],
 ['windowSize',()=>innerWidth+innerHeight],
 ['cachedResult',()=>bodyPlan?.characters]
]){
 after();
 await timed(name,(i,a)=>{repr(i,end);record(a,read)});
}
after();
await timed('handlerOnly',(i,a)=>{
 repr(i,end);after();
 record(a,()=>{input.dispatchEvent(new Event('input',{bubbles:true}));after()});
 previewSync.cancel();
});
reset(n);
await timed('renderWithPendingInput',(i,a)=>{repr(i,end);record(a,()=>render('body'))});
await timed('renderAfterRead',(i,a)=>{repr(i,end);after();record(a,()=>render('body'))});
const countWrites=()=>{
 const m=new MutationObserver(()=>{});
 m.observe(document.body,{childList:true,subtree:true,attributes:true,characterData:true});
 return ()=>{const r=m.takeRecords();m.disconnect();return {total:r.length,
   attributes:r.filter(x=>x.type==='attributes').length,
   buttonState:r.filter(x=>x.attributeName==='aria-pressed').length,
   status:r.filter(x=>x.target===$('state')).length,
   paper:r.filter(x=>sheets.contains(x.target)).length}};
};
input.focus({preventScroll:true});
input.setSelectionRange(end,end+1);
await tick();
const edits=(i,a)=>record(a,()=>{
 repr(i,end);
 input.dispatchEvent(new Event('input',{bubbles:true}));
 previewSync.flush();
 requireValue(sheets.lastElementChild.querySelectorAll('[data-offset]').length>0||
  sheets.querySelectorAll('[data-offset]').length===n,'missing paragraphs');
});
const done=countWrites();
for(let i=0;i<12;i++)edits(i);
results.writes=done();
await timed('editAndFlush',edits);
const compare=()=>{
 const original=sheets.innerHTML;
 resetMetrics();render();
 requireValue(original===sheets.innerHTML,'reflow mismatch');
};
compare();
const lastSaved=input.value;
const editNative=i=>{
 input.setSelectionRange(end,end+1);
 return document.execCommand('insertText',false,char(i));
};
if(editNative(0)){
 previewSync.flush();
 await timed('focusedInsert',(i,a)=>{
  input.setSelectionRange(end,end+1);
  record(a,()=>{
   requireValue(document.execCommand('insertText',false,char(i)),'insertText unsupported');
   previewSync.flush();after();
  });
  requireValue(input.value.endsWith(char(i))&&input.value.length===lastSaved.length,'input differs');
 });
 compare();
}
input.blur();
for(const size of [6,250,2770]){
 const at=reset(size);
 await timed('rangeAndLayout'+size,(i,a)=>record(a,()=>{repr(i,at);after()}));
}
reset(n);
const variants=[
 ['entryContain',$('entry'),'contain','layout'],
 ['paperContain',sheets,'contain','layout'],
 ['editorContain',input,'contain','layout paint'],
 ['hiddenField',input,'display','none'],
 ['noWrap',input,'white-space','pre']
];
for(const [label,el,k,value] of variants){
 const prior=el.style.getPropertyValue(k);
 el.style.setProperty(k,value);after();await tick();
 await timed(label,(i,a)=>record(a,()=>{repr(i,end);after()}));
 if(prior)el.style.setProperty(k,prior);else el.style.removeProperty(k);
}
render('body');compare();
// Inserting near the start shifts thousands of UTF-16 offsets. Separate
// WebKit's pending editor layout from the work in the pager. Instrument only
// this independent sample. Inclusive times must not be summed.
results.interior={};
for(const page of [2,80]){
 reset(n);
 await tick();
 const parts=sheets.children[page-1].querySelectorAll('[data-offset]');
 const at=Number(parts[Math.floor(parts.length/2)].dataset.offset)+5;
 const rows=[],original={shiftedParts,updateSheets,followInput};
 let one;
 function watch(key,fn){
  return function(...args){
   const t=now();
   try{return fn.apply(this,args)}
   finally{one[key]+=now()-t}
  }
 }
 try{
  shiftedParts=watch('moveMarkup',shiftedParts);
  updateSheets=watch('sheets',updateSheets);
  followInput=watch('caret',followInput);
  for(let i=0;i<28;i++){
   one={moveMarkup:0,sheets:0,caret:0};
   const t=now();
   input.setRangeText(i%2?'':'甲',at,at+i%2,'end');
   after();
   const layout=now();
   one.field=layout-t;
   render('body');after();
   one.pager=now()-layout;
   requireValue(bodyPlan?.reusedFrom>0,'suffix did not converge');
   if(i>=4)rows.push(one);
  }
 }finally{
  ({shiftedParts,updateSheets,followInput}=original);
 }
 requireValue(input.value===sample(n),'insert-delete drift');
 compare();
 results.interior[page]=Object.fromEntries(Object.keys(rows[0]).map(k=>[k,summary(rows.map(r=>r[k]))]));
}
// Count offset traffic separately, without touching the latency measurements.
// This exposes a full read-back pass even when host timing is noisy.
{
 const get=Element.prototype.getAttribute,observer=new MutationObserver(()=>{});
 const row=results.offsetTraffic={getAttributeCalls:0};
 const anchor=sheets.children[1].querySelector('[data-offset]'),at=Number(anchor.dataset.offset)+1;
 const following=Array.from(sheets.querySelectorAll('[data-offset]')).filter(el=>+el.dataset.offset>at);
 row.expected=following.length;
 observer.observe(sheets,{attributes:true,subtree:true,attributeFilter:['data-offset']});
 try{
  Element.prototype.getAttribute=function(name){
   if(name==='data-offset')row.getAttributeCalls++;
   return get.call(this,name);
  };
  input.setRangeText('甲',at,at,'end');render('body');
  row.writes=observer.takeRecords().length;
  row.retained=following.filter(el=>el.isConnected).length;
 }finally{
  Element.prototype.getAttribute=get;observer.disconnect();
 }
 requireValue(input.value===sample(n).slice(0,at)+'甲'+sample(n).slice(at),'lost offset sample edit');
 compare();
}
// Warm WebView, cold document. Exclude disk IO, trace observers and the cost
// of constructing fixtures. Alternate two drafts so stale content is visible.
results.restore={};
for(const size of [0,6,23,24]){
 const drafts=['甲','乙'].map(id=>({subject:'切换测试'+id,to:'合成收文单位',
  body:sample(size).replaceAll('现场',id+'组'),closing:'请确认'+id+'组结果。'}));
 const sync=[],first=[],next=[];
 for(let i=0;i<28;i++){
  const draft=drafts[i%2],t=now();
  restore(draft);
  const t1=now();
  await tick();
  const t2=now();
  await tick();
  if(i>=4){sync.push(t1-t);first.push(t2-t);next.push(now()-t)}
  requireValue(input.value===draft.body&&sheets.querySelector('.subject').textContent.includes(draft.subject)&&
   sheets.querySelector('[data-source="closing"]').textContent===draft.closing,'stale switched draft');
 }
 const observer=new MutationObserver(()=>{});
 observer.observe(measure,{childList:true});
 restore(drafts[0]);
 const writes=observer.takeRecords().filter(r=>r.addedNodes.length).length;
 observer.disconnect();
 const expected=sheets.innerHTML,sizes=new Map(heights),prior=measureParagraphs;
 try{measureParagraphs=()=>{};restore(drafts[0])}finally{measureParagraphs=prior}
 requireValue(expected===sheets.innerHTML&&heights.size===sizes.size&&
  [...sizes].every(([key,h])=>h>0&&h===heights.get(key)),'independent geometry '+size);
 results.restore[size]={sync:summary(sync),first:summary(first),next:summary(next),writes,fullMatch:true};
}
// A notice uses a separate renderer. Check one edit outside the timed sample
// so instrumentation never affects the AppKit or script measurements.
function generatedLogo(seed) {
 const c=document.createElement('canvas');
 const w=c.width=256,h=c.height=128;
 const ctx=c.getContext('2d'),pixels=ctx.createImageData(w,h);
 const bytes=pixels.data;
 for(let i=0;i<bytes.length;i+=4){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0;
  bytes[i]=seed>>>24;bytes[i+1]=(seed>>>16)&255;bytes[i+2]=(seed>>>8)&255;bytes[i+3]=255;
 }
 ctx.putImageData(pixels,0,0);
 return {w,h,url:c.toDataURL('image/png')};
}
results.notices={};
for(const [count,custom] of [[6],[250],[2500],[250,true]]){
 const field=$('docBody'),body=sample(count),last=body.length-1;
 const draft={...projectDocs.blank('公告'),title:'合成复核公告',body};
 if(custom)draft.noticeLogos={left:generatedLogo(17),right:generatedLogo(29)};
 requireValue(projectUI.choose('公告',draft,true),'notice switch');
 await document.fonts.ready;await tick();
 const text=()=>Array.from(sheets.querySelectorAll('[data-offset]'),el=>el.textContent).join('\n');
 const rows=Array.from(sheets.querySelectorAll('.docP[data-offset]'));
 const logos=Array.from(sheets.querySelectorAll('.noticeMark'));
 requireValue(text()===body&&rows.length===count&&logos.length===2*sheets.childElementCount,'notice setup');
 const writes={formats:0,recounts:0};
 const html=textMarks.html,pages=countPages;
 const edit=(i,times)=>{
  field.setRangeText(i%2?'甲':'乙',last,last+1,'end');
  after(); // complete the input control's own pending layout first
  record(times,()=>{
   field.dispatchEvent(new Event('input',{bubbles:true}));
   previewSync.flush();
   after();
  });
  requireValue(sheets.querySelector('[data-offset="'+(body.lastIndexOf('\n')+1)+'"]').textContent.endsWith(i%2?'甲':'乙'),'stale notice');
 };
 try{
  textMarks.html=(...args)=>{writes.formats++;return html(...args)};
  countPages=(...args)=>{writes.recounts++;return pages(...args)};
  edit(0);
 }finally{textMarks.html=html;countPages=pages}
 writes.lostRows=rows.filter(n=>!n.isConnected).length;
 writes.lostLogos=logos.filter(n=>!n.isConnected).length;
 const samples=[];
 for(let i=1;i<=28;i++)edit(i,i>4?samples:null);
 requireValue(text()===field.value&&projectUI.get().body===body.slice(0,last)+'乙','notice model');
 const old=sheets.innerHTML;
 const result={writes,pages:sheets.childElementCount,editor:summary(samples),fullMatch:true};
 if(custom){
  const {left,right}=draft.noticeLogos;
  const frames=Array.from(sheets.children),prefixes=new Set();
  let bodyChars=0,embedded=0;
  for(const f of frames){
   const pair=f.querySelectorAll('.noticeMark');
   requireValue(pair.length===2&&pair[0].src===left.url&&pair[1].src===right.url,'wrong stationery');
   const s=frameMarkup.get(f);
   bodyChars+=s.length;
   if(s.includes(left.url)||s.includes(right.url))embedded++;
   if(typeof noticeHeaders!=='undefined'&&noticeHeaders.has(f))prefixes.add(noticeHeaders.get(f));
  }
  // Logical characters in comparison strings, not allocated bytes or DOM size.
  const headerChars=Array.from(prefixes).reduce((n,h)=>n+h.start.length,0);
  result.cache={bodyChars,headerChars,embedded,prefixes:prefixes.size,logoChars:left.url.length+right.url.length};
 }
 resetMetrics();sheets.replaceChildren();projectUI.render();
 requireValue(old===sheets.innerHTML,'notice reflow mismatch');
 if(custom){
  // The last-letter case cannot see a wholesale replacement of *later*
  // pages. Insert and remove one code unit in the first paragraph instead.
  const initial=field.value,expanded=initial.slice(0,4)+'甲'+initial.slice(4);
  const letters=Array.from(sheets.querySelectorAll('.docP[data-offset]'));
  const plates=Array.from(sheets.querySelectorAll('.noticeMark'));
  const counts={formats:0};
  function shift(insert,times){
   field.setRangeText(insert?'甲':'',4,insert?4:5,'end');
   after();
   record(times,()=>{
    field.dispatchEvent(new Event('input',{bubbles:true}));
    previewSync.flush();after();
   });
   const expected=insert?expanded:initial;
   requireValue(field.value===expected&&field.selectionEnd===(insert?5:4)&&text()===expected,'shifted notice text');
   let at=0;
   for(const node of sheets.querySelectorAll('.docP[data-offset]')){
    requireValue(node.dataset.offset===String(at),'stale notice cursor');
    at+=node.textContent.length+1;
   }
   requireValue(at===expected.length+1,'notice length');
  }
  try{
   textMarks.html=(...args)=>{counts.formats++;return html(...args)};
   shift(true);
  }finally{textMarks.html=html}
  counts.lostRows=letters.filter(el=>!el.isConnected).length;
  counts.lostLogos=plates.filter(el=>!el.isConnected).length;
  const inserted=sheets.innerHTML,add=[],remove=[];
  for(let i=0;i<28;i++){
   shift(false,i<4?null:remove);
   shift(true,i<4?null:add);
  }
  requireValue(inserted===sheets.innerHTML&&projectUI.get().body===expanded,'repeated insertion drift');
  resetMetrics();sheets.replaceChildren();projectUI.render();
  requireValue(inserted===sheets.innerHTML,'first paragraph reflow mismatch');
  shift(false);
  requireValue(old===sheets.innerHTML&&projectUI.get().body===initial,'first paragraph restore');
  result.firstEdit={counts,insert:summary(add),remove:summary(remove),fullMatch:true};
 }
 results.notices[custom?'custom':count]=result;
}
results.fullMatch=true;
return JSON.stringify(results);

