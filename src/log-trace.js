// Only explicit, time-limited sessions trace keystrokes. Never inspect text.
;(()=>{
 const journal=globalThis.letterLog;
 if(!journal)return;
 // Correlate by the in-memory signal only. No field values, message IDs,
 // selections, provider objects or Error objects enter the journal.
 const signals=new WeakMap();
 // Methods are shared by all inputs. Private outcome and timing state is
 // per request, including while an older native callback is still in flight.
 class CompletionTrace{
  #entry;#origin='unknown';#closed=false;#offered=false;#accepted=false;
  #modelVisible=false;#decision=0;#modelUndone=false;#modelRejected=false;
  #initial=-1;#finished=false;#returned=false;#sent=false;#cache;
  constructor(surface,ime){
   this.#entry=journal.beginActivity(surface);
   this.step('CP_INPUT',ime?'ime':undefined);
  }
  elapsed(){return this.#entry.elapsed()}
  active(){return this.#entry.active()}
  step(code,reason,count,ms){
   this.#entry.step(code,this.#origin,reason,count,ms);
  }
  end(code,reason){
   if(this.#closed)return;
   this.#closed=true;this.#accepted=code==='CP_ACCEPT';
   const timed=code==='CP_TIMEOUT'||code==='CP_FAULT'||code==='CP_FALLBACK';
   this.step(code,reason,undefined,timed?this.elapsed():undefined);
  }
  #model(code,reason,ms){this.#entry.step(code,'prediction',reason,undefined,ms)}
  modelAction(action,data){
   if(!this.active())return;
   if(action>=12&&action<=16){
    if(this.#finished||!Array.isArray(data)||data.length)return;
    if(action===12){if(!this.#sent)this.#model('CP_PREDICT_SENT');this.#sent=true;return}
    this.#finished=true;
    if(action===13)this.#model('CP_CANCEL','cancel');
    else if(action===14)this.#model('CP_TIMEOUT','inference',this.elapsed());
    else if(action===15)this.#model('CP_FILTER','unconfirmed');
    else this.#model('CP_FAULT','write',this.elapsed());
    return;
   }
   if(action===10||action===11){
    if(!this.#sent||this.#finished||!Array.isArray(data)||data.length!==2)return;
    const [hit,us]=data;
    if((hit!==0&&hit!==1)||!Number.isInteger(us)||us<0||us>10000000||
       this.#initial>us||this.#cache!==undefined&&this.#cache!==hit||action===10&&this.#initial>=0)return;
    if(this.#cache===undefined){this.#cache=hit;this.#model('CP_CACHE',hit?'hit':'miss')}
    if(action===10){this.#initial=us;this.#model('CP_FIRST_READY',undefined,us/1000)}
    else{this.#finished=true;this.#returned=true;this.#model('CP_PREDICT_END',undefined,us/1000)}
    return;
   }
   if(data!==undefined&&(!Array.isArray(data)||data.length))return;
   if(action===6&&this.#sent&&(this.#initial>=0||this.#returned)&&!this.#modelVisible&&!this.#decision&&!this.#closed){
    this.#modelVisible=true;this.#model('CP_SHOWN',undefined,this.elapsed());
   }else if(action===7&&this.#modelVisible&&!this.#decision&&!this.#closed&&!this.#modelRejected){
    this.#decision=7;this.#closed=true;this.#model('CP_ACCEPT','explicit');
   }else if(action===8&&this.#modelVisible&&!this.#decision&&!this.#modelRejected){
    this.#modelRejected=true;this.#decision=8;this.#model('CP_REJECT','explicit');
   }else if(action===9&&this.#decision===7&&!this.#modelUndone){
    this.#modelUndone=true;this.#model('CP_UNDO','undo');
   }
  }
  prepared(){this.#model('CP_PREDICT_TRY')}
  localAction(action){
   if(action===1&&!this.#decision)this.shown();
   else if(action===2&&!this.#decision&&this.#offered&&!this.#closed){this.#decision=2;this.end('CP_ACCEPT','explicit')}
   else if(action===3&&this.#decision!==7&&this.#offered)this.end('CP_REJECT','explicit');
   else if(action===4)this.undo();
   else if(action===5&&!this.#modelVisible&&!this.#offered)this.end('CP_FILTER','unconfirmed');
  }
  route(name,ms,count){
   this.#origin=this.#entry.source(name==='general-shared'||name==='general-choices'?'general':name);
   this.step('CP_ROUTE',undefined,count,ms);
  }
  request(){this.step('CP_REQUEST',undefined,undefined,this.elapsed())}
  wait(signal){signals.set(signal,this);return this.elapsed()}
  queued(start){this.step('CP_WAIT',undefined,undefined,this.elapsed()-start)}
  shown(count){
   if(this.#offered||this.#closed)return;
   this.#offered=true;this.step('CP_SHOWN',undefined,count,this.elapsed());
  }
  undo(){if(this.#accepted){this.#accepted=false;this.step('CP_UNDO','undo')}}
  late(){if(!this.#closed)this.end('CP_STALE','changed');else this.step('CP_STALE','changed')}
  // Fixed native protocol. -1 is unavailable, never a 0 ms measurement.
  native(v){
   if(!Array.isArray(v)||v.length!==9||!v.every(n=>Number.isInteger(n)&&n>=-1&&n<=600000000))return false;
   const [host,route,queue,prep,token,han,infer,warm,result]=v;
   if(route<0||route>4||result<0||result>8||warm>1||
      (route===0||route===4?[token,han,infer,warm].some(t=>t!==-1):
       infer<0||warm<0||token>infer||han>infer||han>=0&&(token<0||han<token)))return false;
   this.#origin=['bridge','choose','compose','contextual','native'][route];
   const measured=(code,time)=>{if(time>=0)this.step(code,undefined,undefined,time/1000)};
   this.step('CP_ROUTE',result===8?'busy':undefined);
   measured('CP_NATIVE',host);measured('CP_SCHEDULE',queue);measured('CP_PREP',prep);
   if(warm>=0)this.step('CP_CACHE',warm?'reuse':'cold');
   measured('CP_TOKEN',token);measured('CP_HAN',han);measured('CP_INFER',infer);
   if(result===1)this.end('CP_TIMEOUT','inference');
   if(result===2)this.end('CP_CANCEL','cancel');
   if(result===3)this.end('CP_FAULT','model');
   if(result===4)this.end('CP_FILTER','filtered');
   if(result===5)this.end('CP_FALLBACK','resource');
   if(result===6)this.end('CP_FAULT','exit');
   if(result===7)this.end('CP_FAULT','protocol');
   if(result===8)this.end('CP_FILTER','busy');
   return true;
  }
 }
 Object.freeze(CompletionTrace.prototype);
 function completion(surface,ime=false){return new CompletionTrace(surface,ime)}
 // Sessions are weak keys, never journal values. Retain at most the last
 // four tickets per mounted editor to allow a late paint or a quick undo.
 const hosts=new WeakMap();
 function offered(owner,seq,trace,message,count){
  if(count)trace?.step('CP_OFFER',undefined,count);
  if(!trace?.active())return;
  if(message.prediction)trace.prepared();
  const recent=hosts.get(owner)||new Map();
  while(recent.size>=4)recent.delete(recent.keys().next().value);
  recent.set(seq,{trace,prediction:!!message.prediction,local:!!count});hosts.set(owner,recent);message.measure=true;
 }
 function received(owner,seq,action,data){
  const item=hosts.get(owner)?.get(seq);
  if(!item?.trace.active()||!Number.isInteger(action))return;
  if(action>=6){
   if(item.prediction)item.trace.modelAction(action,data);
  // A model-only dispatch has no unpainted local offer. Its single
  // disposition was already reported by the worker or by cancellation.
  }else if(item.local)item.trace.localAction(action);
 }
 globalThis.letterCompletionLog=Object.freeze({begin:completion,read:signal=>signals.get(signal),offered,received});

 // A static event number and a bounded monotonic duration are all the
 // main editor receives. Never query a native panel or the OFD document.
 const tools=[['LOCAL_OCR','recognize'],['LOCAL_VOICE','recognize'],['LOCAL_PDF','read'],
  ['LOCAL_OFD','read'],['LOCAL_TEXT','verify'],['VOICE_ASSETS','check']];
 const outcomes=[null,['ok'],['cancel'],['fail','read','error'],['fail','verify','invalid'],
  ['fail','decode','invalid'],['fail','recognize','error'],['fail','check','unavailable'],
  ['fail','verify','limit'],['ok','postprocess','empty'],['ok','paint','review'],
  ['fail','host','timeout'],['cancel','chooseFile','declined'],['fail','check','resource'],
  ['cancel','prepare','busy'],['fail','paint','error']];
 const inFlight=new Map();
 globalThis.letterToolReceipt=(tool,signal,us)=>{
  if(!Number.isInteger(tool)||tool<0||tool>=tools.length||
     !Number.isInteger(signal)||signal<0||signal>=outcomes.length||
     !Number.isInteger(us)||us< -1||us>600000000)return;
  const [name,stage]=tools[tool];
  if(!signal){
   inFlight.get(tool)?.cancel('changed');
   inFlight.set(tool,journal.operation(name,'mac',stage));
   return;
  }
  // Dismissing the file picker is an isolated cancellation, not a sample
  // of decode latency. No start/end pair spans the user's decision time.
  const pick=signal===12;
  const item=pick?journal.operation(name,'mac','chooseFile'):inFlight.get(tool);
  if(!item)return;
  if(!pick)inFlight.delete(tool);
  const [finish,position,reason]=outcomes[signal];
  if(position)item.at(position);
  item[finish](reason,pick||us<0?null:us/1000);
 };

 // Defer observers, bridge callbacks and the trace graph until the
 // user enables collection. Ordinary input keeps the original scheduler.
 // Detailed completion receipts live above this block. Only attach the
 // layout/preview observers for a scope that actually needs them.
 const observesPreview=()=>!!journal.mode&&(!journal.scope||['输入','预览','排版','性能'].includes(journal.scope));
 const detach=journal.subscribe(()=>{
  if(observesPreview()){detach();install()}
 });
 function install(){
 const now=()=>performance.now(),version=()=>projectUI?.active?projectUI.stamp:revision;
 const original=previewSync.request;
 // Only our post-paint probes. The editor owns its own frame and fallback.
 const probes=new Set();
 let probeEpoch=journal.epoch,probeRevision;
 function clearProbes(){
  for(const id of probes)cancelAnimationFrame(id);
  probes.clear();
 }
 // A paused WebView can run the paint fallback many times before its next
 // frame. Do not keep a paint closure, document or control in those callbacks.
 function sampleFrame({id,parent,start,epoch},v){
  if(probeRevision!==v){clearProbes();probeRevision=v}
  // The journal holds at most 256 events. A frame outside that window
  // could no longer be associated with its paint.
  if(probes.size>=256){
   const first=probes.values().next().value;
   cancelAnimationFrame(first);probes.delete(first);
  }
  let probe,done=false;
  probe=requestAnimationFrame(()=>{
   done=true;probes.delete(probe);
   if(epoch===journal.epoch&&v===version()&&!pending)emit('FRAME',{revision:v},now()-start,{id,parent});
  });
  if(!done)probes.add(probe);
 }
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
 function request(paint,target,prompt,event){
  if(!installed)return original(paint,target,prompt,event);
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
    if(t.epoch===journal.epoch&&journal.enabled('性能')&&!t.failed){
     sampleFrame(t,v);
    }
   }
  },target,prompt,event);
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
  // A scope change can invalidate probes without detaching the listeners.
  if(probeEpoch!==journal.epoch){
   probeEpoch=journal.epoch;
   clearProbes();
  }
  const enabled=observesPreview();
  if(installed===enabled)return;
  installed=enabled;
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
