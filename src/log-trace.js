// Only explicit, time-limited sessions trace keystrokes. Never inspect text.
;(()=>{
 const journal=globalThis.letterLog;
 if(!journal)return;
 // Defer observers, bridge callbacks and the trace graph until the
 // user enables collection. Ordinary input keeps the original scheduler.
 const detach=journal.subscribe(()=>{
  if(journal.mode){detach();install()}
 });
 function install(){
 const now=()=>performance.now(),version=()=>projectUI?.active?projectUI.stamp:revision;
 const original=previewSync.request;
 let current=null,pending=null,input=null,ime=null,observer=null,scroll=0,frame=0,installed=false;
 function emit(code,values,ms,t=current){
  return journal.add(code,values,ms,t?.id,t?.parent);
 }
 const tracing={
  failed(){if(current)current.failed=true},
  height(hit){
   if(current){if(hit)current.hit++;else current.miss++}
  },
  page(code,page,paragraph,available,need,reserve){
   if(!journal.enabled('排版'))return;
   emit(code,{page,paragraph,available,need,reserve});
  },
  cancel(){
   if(pending)emit('CANCEL',null,0,pending);
   pending=input=ime=null;
  }
 };
 function request(paint,target,prompt){
  if(!installed)return original(paint,target,prompt);
  const time=now(),id=journal.trace(),revision=version();
  const t={id,revision,epoch:journal.epoch,start:input?.at??time,wait:time,ime,
   hit:0,miss:0,coalesced:pending?pending.coalesced+1:0,parent:0};
  if(input&&journal.enabled('输入')){
   const duration=time-input.at;
   t.parent=emit('EDIT',{revision},duration,t);journal.sample('EDIT',duration);
  }
  if(ime!=null&&time-ime<100)emit('IME',{revision},time-ime,t);
  ime=null;
  if(pending)emit('CANCEL',{coalesced:t.coalesced},0,pending);
  t.parent=emit('REQUEST',{revision,coalesced:t.coalesced},0,t)||t.parent;
  pending=t;
  original(arg=>{
   if(pending===t)pending=null;
   if(!installed||t.epoch!==journal.epoch)return paint(arg);
   const start=now(),before=$('sheets').childElementCount;
   current=t;
   emit('WAIT',null,start-time);
   try{return paint(arg)}
   catch(error){t.failed=true;throw error}
   finally{
    current=null;
    const end=now(),ms=end-start,v=version();
    const data={revision,rendered:t.failed?undefined:v,delay:start-time,input:end-t.start,
     ime:t.ime!=null&&time-t.ime<100?end-t.ime:undefined,prior:before,pages:$('sheets').childElementCount,
     hit:t.hit,miss:t.miss,coalesced:t.coalesced};
    const code=t.failed?'FAILED':v!==revision?'STALE':data.input>100?'DELAY':'RENDER';
    if(code!=='RENDER'||journal.enabled('预览')||journal.enabled('性能')||journal.enabled('排版'))emit(code,data,ms,t);
    if(journal.enabled('性能')||journal.enabled('预览')){
     journal.sample('RENDER',ms);journal.sample('WAIT',start-time);
     if(!t.failed&&v===revision){
      journal.sample('SYNC',data.input);
      if(data.ime!=null)journal.sample('IME',data.ime);
     }
    }
    if(journal.enabled('性能')&&!t.failed){
     requestAnimationFrame(()=>{
      if(t.epoch===journal.epoch&&v===version()&&!pending)emit('FRAME',{revision:v},now()-t.start,t);
     });
    }
   }
  },target,prompt);
 }
 function start(e){
  if(e.target.closest?.('#entry,#docEditor'))input={at:now()};
 }
 function stop(){input=null}
 function commit(e){if(e.target.closest?.('#entry,#docEditor'))ime=now()}
 function onScroll(){
  if(!journal.enabled('性能')||frame)return;
  frame=requestAnimationFrame(t=>{
   frame=0;
   if(scroll&&t>scroll&&t-scroll<250){journal.sample('SCROLL',t-scroll);if(t-scroll>34)journal.add('SCROLL',null,t-scroll)}
   scroll=t;
  });
 }
 function setup(){
  if(installed===!!journal.mode)return;
  installed=!!journal.mode;
  previewSync.request=installed?request:original;
  globalThis.letterTrace=installed?tracing:null;
  const method=installed?'addEventListener':'removeEventListener';
  document[method]('input',start,true);document[method]('input',stop,false);
  document[method]('compositionend',commit,true);
  $('desk')[method]('scroll',onScroll,{passive:true});
  if(!installed){
   observer?.disconnect();observer=null;tracing.cancel();
   cancelAnimationFrame(frame);frame=scroll=0;
  }else if(window.PerformanceObserver?.supportedEntryTypes?.includes('longtask')){
   observer=new PerformanceObserver(list=>{
    if(journal.enabled('性能'))for(const e of list.getEntries()){
     journal.sample('LONG',e.duration);journal.add('LONG',null,e.duration);
    }
   });
   observer.observe({type:'longtask'});
  }
 }
 journal.subscribe(setup);setup();
 }
})();
