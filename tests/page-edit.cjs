// Browser-side probe, run against both builds by tests/perf.cjs.
// Measure render work independently of input dispatch and the frame wait.
// Never put user content into the result, trace, screenshot or action logs.
module.exports=async function pageEdit(){
 const frame=()=>new Promise(requestAnimationFrame);
 const ensure=(ok,why)=>{if(!ok)throw Error('page 80: '+why)};
 const root=$('sheets'),input=$('body'),desk=$('desk');
 const rows=Array.from({length:2770},(_,i)=>String(i+1).padStart(4,'0')+'项请核实现场情况。');
 restore({subject:'关于核对现场情况的函',body:rows.join('\n')});
 await document.fonts.ready;await frame();
 const papers=[...root.querySelectorAll('.paper')];
 ensure(papers.length===100,'fixture is no longer 100 pages');
 const paragraphs=[...papers[79].querySelectorAll('[data-offset]')];
 const selected=paragraphs[Math.floor(paragraphs.length/2)],start=Number(selected.dataset.offset)+7;
 const text=selected.firstChild,body=input.value;
 ensure(body.startsWith(selected.textContent,start-7),'selection does not match the source');
 desk.scrollTop+=selected.getBoundingClientRect().top-desk.getBoundingClientRect().top-desk.clientHeight/2;
 input.setSelectionRange(start,start+1);await frame();await frame();
 const stats=values=>{
  const a=values.slice().sort((x,y)=>x-y),at=n=>+a[Math.ceil(a.length*n)-1].toFixed(2);
  return {p50:at(.5),p95:at(.95),max:at(1)};
 };
 const supported=PerformanceObserver.supportedEntryTypes.includes('longtask');
 const long=[],observer=supported?new PerformanceObserver(list=>long.push(...list.getEntries())):null;
 if(observer)observer.observe({type:'longtask'});
 const dispatch=[],renderMs=[],frameMs=[];
 const original=render;
 render=(...args)=>{
  const t=performance.now();original(...args);renderMs.push(performance.now()-t);
 };
 const begin=performance.now();
 try{
  // Distinct characters defeat a two-value replay cache. Exercise the
  // combined input listeners and the real animation-frame scheduling path.
  for(let i=0;i<24;i++){
   const now=performance.now(),c=String.fromCharCode(0x5400+i);
   input.setRangeText(c,start,start+1,'end');
   input.dispatchEvent(new Event('input',{bubbles:true}));
   dispatch.push(performance.now()-now);
   await frame();
   frameMs.push(performance.now()-now);
   ensure(renderMs.length===i+1&&selected.textContent[7]===c,'preview delayed or stale');
  }
 }finally{render=original}
 const end=performance.now();
 await frame();
 if(observer){long.push(...observer.takeRecords());observer.disconnect()}
 const slow=long.filter(v=>v.startTime>=begin&&v.startTime<end);
 // Probe a separate edit so instrumentation cannot distort the P95 samples.
 const visible=new MutationObserver(()=>{}),hidden=new MutationObserver(()=>{});
 visible.observe(root,{subtree:true,attributes:true,childList:true,characterData:true});
 hidden.observe($('measure'),{childList:true});
 let formatted=0;
 const html=textMarks.html;
 textMarks.html=function(...args){if(String(args[0]).includes('项请核'))formatted++;return html(...args)};
 try{input.setRangeText('查',start,start+1,'end');render('body')}finally{textMarks.html=html}
 const mutations=visible.takeRecords(),measures=hidden.takeRecords().flatMap(r=>[...r.addedNodes]).filter(n=>n.nodeType===1&&n.hasAttribute('data-offset')).length;
 visible.disconnect();hidden.disconnect();
 const retained=papers.filter((p,i)=>root.children[i].firstElementChild===p).length;
 ensure(retained===100&&text===selected.firstChild,'replaced unaffected pages or the edited text node');
 ensure(mutations.length===1&&mutations[0].target===text,'unrelated page or offset changed');
 ensure(measures<=1,'remeasured unchanged paragraphs');
 const compare=label=>{
  const before=root.innerHTML,count=$('count').textContent;
  const draft=getDraft();restore(draft);
  ensure(before===root.innerHTML&&count===$('count').textContent,label+' differs from a fresh layout');
 };
 compare('replacement');
 input.setRangeText('计划复核、现场反馈。'.repeat(80)+'🌿',start,start+1,'end');render('body');
 compare('line wrapping, extra page and shifted cursors');
 input.setRangeText(body.slice(start,start+1),start,input.value.length-(body.length-start-1),'end');render('body');
 ensure(input.value===body,'deletion did not restore the source');compare('deletion');
 return {page:80,pages:papers.length,dispatched:stats(dispatch),render:stats(renderMs),eventToPreview:stats(frameMs),
   retained,formatted,measures,mutations:mutations.length,fullComparisons:3,
   longTasks:supported?slow.length:null,maxLongMs:supported?Math.max(0,...slow.map(v=>Math.round(v.duration))):null};
};
