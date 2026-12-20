// Run only in the standalone probe with a new ephemeral WKWebView.
// Return numbers, flags and fixed scenario names. Never return the editor model.
const ensure=(value,reason)=>{if(!value)throw Error(reason)};
const now=()=>performance.now();
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const stats=values=>{
 const a=values.slice().sort((x,y)=>x-y);
 return a.length?{n:a.length,mean:a.reduce((t,n)=>t+n,0)/a.length,p50:a[Math.ceil(a.length*.50)-1],p95:a[Math.ceil(a.length*.95)-1],p99:a[Math.ceil(a.length*.99)-1],max:a[a.length-1]}:null;
};
const report={scenes:{},domReadyMs:now(),actualDisplayMs:null,nativeIMEMs:null};
await songReady;
await document.fonts.ready;
report.fontsReadyMs=now();
ensure(typeof render==='function'&&$('sheets').children.length>0,'editor not loaded');
const input=$('body'),paper=$('sheets'),measure=$('measure');
const canvas=document.createElement('canvas');
canvas.width=360;canvas.height=240;
const ctx=canvas.getContext('2d');
const photos=Array.from({length:4},(_,i)=>{
 ctx.fillStyle='rgb(50,90,'+(60+i*30)+')';ctx.fillRect(0,0,360,240);
 return {kind:'photo',caption:'合成附图'+i,pics:[{url:canvas.toDataURL('image/jpeg'),w:360,h:240}]};
});
const test=async(key,n,pics,desiredPages=0)=>{
 let body,load;
 for(let pass=0;pass<3;pass++){
  body=Array.from({length:n},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
  ensure(body.length<=input.maxLength,'fixture exceeds editor limit');
  const t=now();
  restore({subject:'现场复检',to:'示例单位',org:'合成项目',branch:'',body,
           closing:'特此函告。',attachment:pics?'现场复核记录':'',blocks:pics?photos:[]});
  load=now()-t;
  if(!desiredPages||paper.childElementCount===desiredPages)break;
  n+=(desiredPages-paper.childElementCount)*paper.children[2].querySelectorAll('[data-offset]').length;
 }
 ensure(!desiredPages||paper.childElementCount===desiredPages,'incorrect page count');
 await document.fonts.ready;
 if(hosted)await frame();
 ensure(paper.offsetWidth>0&&paper.querySelector('.paper').offsetHeight>0,'no layout');
 const last=body.length-1;
 const set=i=>input.setRangeText(i%2?'甲':'乙',last,last+1,'end');
 // Exclude setup and font loading. Alternate equal-width characters, then measure
 // the work for an ordinary correction without any timing wrappers installed.
 for(let i=0;i<6;i++){set(i);render('body')}
 const timings=[],batches=[],handlers=[],delays=[],compositions=[];
 const rounds=hosted?18:4;
 const outer=now();
 for(let batch=0;batch<rounds;batch++){
  const begin=now();
  for(let i=0;i<10;i++){
   set(i);
   const start=now();
   render('body');
   timings.push(now()-start);
  }
  batches.push((now()-begin)/10);
 }
 const elapsed=now()-outer;
 const original=textMarks.html,draw=previewBlock;
 let formats=0,blockFormats=0;
 const record=new MutationObserver(()=>{});
 record.observe(measure,{childList:true});
 try{
  textMarks.html=(...args)=>{formats++;return original(...args)};
  previewBlock=(...args)=>{blockFormats++;return draw(...args)};
  set(0);render('body');
 }finally{textMarks.html=original;previewBlock=draw}
 const measured=record.takeRecords().reduce((v,r)=>v+r.addedNodes.length,0);record.disconnect();
 const current=()=>paper.querySelector('[data-offset="'+(body.lastIndexOf('\n')+1)+'"]').textContent;
 for(let i=0;i<(hosted?24:8);i++){
  set(i+1);
  const stamp=now();
  input.dispatchEvent(new Event('input',{bubbles:true}));
  handlers.push(now()-stamp);
  if(hosted){await frame();delays.push(now()-stamp)}
  else previewSync.flush();
  ensure(current().endsWith(input.value.slice(-1)),'stale input');
 }
 if(hosted){
  for(let i=0;i<20;i++){
   input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
   input.setRangeText('jia',last,last+1,'end');
   input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
   input.setRangeText(i%2?'家':'甲',last,last+3,'end');
   const stamp=now();
   input.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:input.value.slice(-1)}));
   await new Promise(resolve=>setTimeout(resolve,0));
   await frame();
   ensure(current().endsWith(input.value.slice(-1)),'stale composition');
   compositions.push(now()-stamp);
  }
 }
 clearTimeout(storeTimer);
 // Attribute work in a separate sample, outside the timing loop. Wrappers
 // measure inclusive callback time, not process CPU time or engine GC.
 const hotspots={};
 if(hosted&&n>1000&&!pics){
  function timed(key,f){
   return function(...args){
    const t=now();
    try{return f.apply(this,args)}
    finally{const row=hotspots[key]??={calls:0,ms:0};row.calls++;row.ms+=now()-t}
   };
  }
  const originals={getDraft,resumePoint,letterHeight,countPages,followInput,editPlainLine,
                   rect:Element.prototype.getBoundingClientRect,
                   rangeRect:Range.prototype.getBoundingClientRect};
  const selection=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'selectionEnd');
  try{
   getDraft=timed('draft',getDraft);resumePoint=timed('prefix',resumePoint);
   letterHeight=timed('height',letterHeight);
   countPages=timed('pageNumber',countPages);followInput=timed('follow',followInput);
   editPlainLine=timed('line',editPlainLine);
   for(const name of ['needsCaretFollow','plainParagraphNode','patchPlainParagraph']){
    if(typeof window[name]==='function'){
     originals[name]=window[name];
     window[name]=timed(name,window[name]);
    }
   }
   Element.prototype.getBoundingClientRect=timed('rect',originals.rect);
   Range.prototype.getBoundingClientRect=timed('range',originals.rangeRect);
   Object.defineProperty(input,'selectionEnd',{...selection,get:timed('caret',selection.get)});
   const update=timed('render',render);
   for(let i=0;i<30;i++){
    input.setRangeText(String.fromCharCode(0x5500+i),last,last+1,'end');
    update('body');
   }
  }finally{
   delete input.selectionEnd;
   ({getDraft,resumePoint,letterHeight,countPages,followInput,editPlainLine}=originals);
   for(const name of ['needsCaretFollow','plainParagraphNode','patchPlainParagraph']){
    if(originals[name])window[name]=originals[name];
   }
   Element.prototype.getBoundingClientRect=originals.rect;
   Range.prototype.getBoundingClientRect=originals.rangeRect;
  }
 }
 const output=paper.innerHTML;
 const fullStart=now();resetMetrics();render();const full=now()-fullStart;
 ensure(output===paper.innerHTML,'fresh pagination differs');
 ensure(paper.querySelectorAll('.caption').length===(pics?4:0),'caption count');
 ensure(Array.from(paper.querySelectorAll('[data-offset]'),n=>n.textContent).join('\n')===input.value,'body mismatch');
 report.scenes[key]={hotspots,pages:paper.childElementCount,templateMs:load,fullMs:full,elapsedMs:elapsed,
  render:stats(timings),batchPerEdit:stats(batches),handler:stats(handlers),inputToFrame:stats(delays),
  compositionToFrame:stats(compositions),formats,blockFormats,measured,fullMatch:true};
};
await test('photoLetter',28,true);
if(hosted&&window.letterDiagnostics){
 const info=window.letterDiagnostics.snapshot();
 ensure(info.completedSequence===info.requests&&!info.pending&&!info.counts.mismatches,'uncommitted diagnostic entry');
 ensure(info.measurements.input.n>=24&&info.measurements.compositionToDOM?.n===20,'missing samples');
 const panel=$('letterDiagnostics');
 ensure(panel,'no diagnostic controls');
 let captured=null;
 const original=download;
 try{
  download=(blob,name)=>{ensure(name==='performance.json','bad filename');captured=blob};
  panel.querySelector('button:last-child').click();
 }finally{download=original}
 const json=await captured.text(),saved=JSON.parse(json);
 ensure(!/[\u4e00-\u9fff]|https?:|data:image|file:\/\//.test(json)&&saved.schema===1,'non-numeric diagnostic data');
 ensure(saved.counts.heightHits+saved.counts.heightMisses>0,'missing cache observations');
 report.debug=saved;
 window.letterDiagnostics.reset();
 ensure(window.letterDiagnostics.snapshot().requests===0,'stale diagnostic session');
}else if(hosted){
 await test('shortLetter',6,false,1);
 await test('tenPages',250,false,10);
 await test('longLetter',2770,false,100);
 await test('longPhotos',2770,true);
}
return JSON.stringify(report);
