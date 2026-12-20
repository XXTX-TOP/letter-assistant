// Run only in the standalone probe with a new ephemeral WKWebView.
// Return numbers, flags and fixed scenario names. Never return the editor model.
const ensure=(value,reason)=>{if(!value)throw Error(reason)};
const now=()=>performance.now();
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const stats=values=>{
 const a=values.slice().sort((x,y)=>x-y);
 return a.length?{n:a.length,mean:a.reduce((t,n)=>t+n,0)/a.length,p95:a[Math.ceil(a.length*.95)-1],max:a[a.length-1]}:null;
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
const test=async(key,n,pics)=>{
 const body=Array.from({length:n},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n');
 const t=now();
 restore({subject:'现场复检',to:'示例单位',org:'合成项目',branch:'',body,
          closing:'特此函告。',attachment:pics?'现场复核记录':'',blocks:pics?photos:[]});
 const load=now()-t;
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
 const output=paper.innerHTML;
 const fullStart=now();resetMetrics();render();const full=now()-fullStart;
 ensure(output===paper.innerHTML,'fresh pagination differs');
 ensure(paper.querySelectorAll('.caption').length===(pics?4:0),'caption count');
 ensure(Array.from(paper.querySelectorAll('[data-offset]'),n=>n.textContent).join('\n')===input.value,'body mismatch');
 report.scenes[key]={pages:paper.childElementCount,templateMs:load,fullMs:full,elapsedMs:elapsed,
  render:stats(timings),batchPerEdit:stats(batches),handler:stats(handlers),inputToFrame:stats(delays),
  compositionToFrame:stats(compositions),formats,blockFormats,measured,fullMatch:true};
};
await test('photoLetter',28,true);
if(hosted){
 await test('shortLetter',8,false);
 await test('longLetter',2770,true);
}
return JSON.stringify(report);
