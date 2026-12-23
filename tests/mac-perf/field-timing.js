// Isolated investigation on the hosted Mac only. Keep the production
// benchmark uninstrumented. Measure the whole frame after the write as well
// as the first observed change so that moving work past a callback is visible.
if(!hosted)throw Error('requires a hosted Mac');
await songReady;
await document.fonts.ready;
const field=$('body'),root=$('sheets'),now=()=>performance.now();
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const ensure=(ok,label)=>{if(!ok)throw Error(label)};
const results={phases:{},physicalDisplay:null,systemIME:null};
function summary(xs){
 const a=xs.slice().sort((a,b)=>a-b),at=p=>+a[Math.ceil(a.length*p)-1].toFixed(2);
 return {n:a.length,mean:+(a.reduce((s,v)=>s+v,0)/a.length).toFixed(2),p50:at(.50),p95:at(.95),p99:at(.99)};
}
async function measure(label,n,policy,focus){
 const source=Array.from({length:n},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
 // A mounted-value control keeps the field connected during restore.
 // This changes no production behavior and never starts an input method.
 field.blur();
 if(policy==='mounted')field.focus({preventScroll:true});
 restore({subject:'时序复核',to:'合成单位',body:source,closing:'特此函告。'});
 if(policy==='mounted')field.blur();
 const last=source.length-1,at=source.lastIndexOf('\n')+1;
 if(focus)field.focus({preventScroll:true});
 ensure((document.activeElement===field)===focus,'focus mismatch '+label);
 field.setSelectionRange(last+1,last+1);
 await frame();await frame();
 const paint=render,request=previewSync.request,geometry=Element.prototype.getBoundingClientRect;
 const rows=[],channel=new MessageChannel();
 let row=null;
 channel.port1.onmessage=e=>{if(e.data===row.id)previewSync.flush()};
 try {
  // Change only the scheduling of the existing paint. Keep the RAF
  // and the fallback in every arm. Never let a late task flush a later edit.
  if(!['actual','mounted'].includes(policy))previewSync.request=(fn,target)=>{
   request(fn,target,policy==='early');
   const current=row;
   if(policy==='message')channel.port2.postMessage(row.id);
   if(policy==='microtask')queueMicrotask(()=>{if(row===current)previewSync.flush()});
  };
  render=function(...args){
   row.start=now();
   const v=paint.apply(this,args);
   row.finish=now();row.writes++;
   return v;
  };
  Element.prototype.getBoundingClientRect=function(){
   const before=now(),value=geometry.call(this);
   if(row&&row.start&&!row.finish){
    row.reads++;row.rect+=now()-before;
   }
   return value;
  };
  for(let i=0;i<28;i++){
   row={id:i,start:0,finish:0,writes:0,reads:0,rect:0};
   const ch=i%2?'甲':'乙',begin=now();
   field.setRangeText(ch,last,last+1,'end');
   const stamp=now();
   field.dispatchEvent(new Event('input',{bubbles:true}));
   const handled=now();
   await frame();
   const first=now();
   ensure(row.writes===1&&root.querySelector('[data-offset="'+at+'"]').textContent===source.slice(at,last)+ch,'stale '+label);
   // Include deferred field layout, even if it runs after the first rAF.
   await frame();
   const second=now();
   ensure(row.writes===1&&field.selectionEnd===last+1,'duplicate paint or caret drift '+label);
   clearTimeout(storeTimer);
   if(i>=4)rows.push({setter:stamp-begin,handler:handled-stamp,queued:row.start-handled,
    geometry:row.rect,reads:row.reads,render:row.finish-row.start,dom:row.finish-begin,
    first:first-begin,next:second-begin});
  }
 }finally{
  channel.port1.close();channel.port2.close();
  render=paint;previewSync.request=request;Element.prototype.getBoundingClientRect=geometry;
  clearTimeout(storeTimer);
 }
 const old=root.innerHTML,count=$('count').textContent;
 resetMetrics();render();
 ensure(old===root.innerHTML&&count===$('count').textContent&&field.value===source.slice(0,last)+'甲','full reflow drift '+label);
 results.phases[label]={pages:root.childElementCount,fullMatch:true,focus,
  ...Object.fromEntries(Object.keys(rows[0]).map(k=>[k,summary(rows.map(r=>r[k]))]))};
}
// Compare the code as shipped on each side. An extra isolated arm in the
// candidate measures the cost of pre-empting a frame, including the work
// after that frame. Do not change the longer six-policy experiment below.
if(typeof fieldTrial!=='undefined'){
 const modes=fieldTrial.candidate?['actual','early']:['actual'];
 if(fieldTrial.round===2)modes.reverse();
 for(const focused of [false,true]){
  const group=focused?'focused':'2770';
  for(const policy of modes)await measure(group+'-'+policy,2770,policy,focused);
 }
 return JSON.stringify(results);
}
for(const n of [250,2770]){
 for(const policy of ['actual','early','frame','message','microtask','mounted'])await measure(n+'-'+policy,n,policy,false);
}
for(const policy of ['frame','microtask','message','mounted','early','actual'])await measure('focused-'+policy,2770,policy,true);
return JSON.stringify(results);
