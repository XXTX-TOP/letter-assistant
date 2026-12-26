// Local diagnostic journal. Callers choose a known code and numeric counters.
// Never accept messages, event objects, stack traces, paths, model values or identifiers.
;(()=>{
 const schema=1, capacity=256, archiveLimit=8, lifetime=7*86400000;
 const rules={
  START:['系统','init','INFO','编辑器启动'],READY:['系统','ready','INFO','界面已就绪'],
  END:['系统','pagehide','INFO','编辑页关闭'],MARK:['系统','mark','NOTICE','已记录问题现场'],
  MODE:['系统','configure','NOTICE','采集模式变更'],JS:['系统','error','ERROR','脚本执行异常'],
  PROMISE:['系统','rejection','ERROR','异步任务失败'],RESOURCE:['系统','load','WARN','资源加载失败'],
  PROCESS:['系统','webContent','FATAL','上次网页进程意外退出'],LONG:['性能','longtask','WARN','主线程长任务'],
  SCROLL:['性能','scroll','DEBUG','滚动帧间隔'],BRIDGE:['性能','postMessage','DEBUG','桌面消息'],
  IME:['输入','compositionend','DEBUG','中文组词结束'],EDIT:['输入','changed','TRACE','输入事件'],
  REQUEST:['预览','request','DEBUG','排队更新'],CANCEL:['预览','cancel','TRACE','取消待更新请求'],
  SYNC:['预览','inputToDOM','DEBUG','输入至回调结束'],RENDER:['预览','render','INFO','预览回调完成'],WAIT:['预览','flush','DEBUG','调度等待'],
  STALE:['预览','flush','ERROR','请求与模型版本不同'],FAILED:['预览','render','ERROR','预览更新失败'],
  DELAY:['预览','flush','WARN','预览更新超时'],FRAME:['预览','requestAnimationFrame','TRACE','后续帧回调'],
  PAGE:['排版','next','DEBUG','剩余空间不足'],SIGN:['排版','para','DEBUG','为结语或落款留位'],
  SPLIT:['排版','para','DEBUG','长段跨页'],ATTACH:['排版','put','DEBUG','附图或附件换页'],
  PATCH:['排版','editPlainLine','DEBUG','单段复用'],SHEETS:['排版','updateSheets','DEBUG','页面更新'],
  CHECK:['排版','compare','NOTICE','增量与完整排版一致'],DIFF:['排版','compare','ERROR','完整重排发现差异'],
  HEIGHT:['排版','letterHeight','TRACE','段高测量'],FONT:['字体','check','INFO','字体可用性检查'],
  FALLBACK:['字体','check','NOTICE','有字体尚未确认'],SAVE:['草稿','remember','INFO','已保存草稿'],
  RESTORE:['草稿','restore','INFO','已恢复草稿'],CONFLICT:['草稿','remember','WARN','检测到草稿冲突'],
  WRITE:['草稿','remember','ERROR','草稿保存失败'],WORD:['导出','docx','INFO','已生成 Word'],
  WORD_FAIL:['导出','docx','ERROR','Word 生成失败'],PDF:['导出','finishPDF','INFO','已保存 PDF'],
  PDF_FAIL:['导出','finishPDF','WARN','PDF 未保存'],FILE:['导出','saveInChunks','INFO','原生保存完成'],
  FILE_FAIL:['导出','saveInChunks','ERROR','原生保存失败'],WORKER:['导出','worker','WARN','切换到备用生成方式'],
  PEER:['协作','receive','WARN','协作版本冲突'],RESOLVE:['协作','receive','NOTICE','协作冲突已解除']
 };
 for(const a of Object.values(rules))Object.freeze(a);
 Object.freeze(rules);
 const own=(obj,k)=>typeof k==='string'&&Object.prototype.hasOwnProperty.call(obj,k);
 const fields=['page','paragraph','available','need','reserve','pages','prior','reused','hit','miss','bytes',
               'count','revision','rendered','delay','input','ime','generation','coalesced','mode','recovered','heap','cpu','rss'];
 const number=x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<1e15;
 const safe=data=>{
  const clean={};
  if(data)for(const k of fields){const value=data[k];if(number(value))clean[k]=value}
  return clean;
 };
 const clock=()=>performance.now(), now=()=>Date.now();
 function uid(){
  const words=new Uint32Array(2);
  if(globalThis.crypto?.getRandomValues)crypto.getRandomValues(words);
  else for(let i=0;i<words.length;i++)words[i]=Math.random()*4294967296;
  return Array.from(words,n=>n.toString(16).padStart(8,'0')).join('');
 }
 const session=uid(),version='%%VERSION%%',commit='%%DIAGNOSTIC_COMMIT%%';
 const platform=/Mac/.test(navigator.platform)?'macOS':/Win/.test(navigator.platform)?'Windows':/Linux/.test(navigator.platform)?'Linux':'other';
 const arch=['arm64','x86_64'].includes(window.letterCPU)?window.letterCPU:'unknown';
 const metadata={schema,version,commit,session,platform,arch};
 const modes=['正常','诊断','性能','实验'],modules=Array.from(new Set(Object.values(rules).map(r=>r[0])));
 let mode=0,scope='',until=0,modeTimer,modeEpoch=0,doc=1,sequence=0,trace=0;
 let ring=new Array(capacity),used=0,slot=0,archive=[],incident=null,tail=0;
 let db=null,dirty=false,timer,storage='连接中',epoch=0;
 const listeners=new Set();
 const changed=()=>{for(const fn of listeners)fn()};
 const events=()=>used<capacity?ring.slice(0,used):ring.slice(slot).concat(ring.slice(0,slot));
 // Opening an editor should not deserialize up to seven previous journals.
 // A close or clear invalidates every outstanding history read.
 let historyState='idle',historyEpoch=0;
 function releaseArchives(){
  historyEpoch++;archive=[];historyState='idle';
 }
 function archives(){
  if(db&&historyState==='idle'){
   const token=historyEpoch,rows=[];
   historyState='loading';
   try{
    const tx=db.transaction('sessions','readonly');
    const request=tx.objectStore('sessions').index('date').openCursor(null,'prev');
    request.onsuccess=()=>{
     const c=request.result;
     if(token!==historyEpoch||!c||c.key<now()-lifetime||rows.length>=archiveLimit-1)return;
     if(c.primaryKey!==session){
      const value=decode(c.value);
      if(value)rows.push(value);
     }
     c.continue();
    };
    tx.oncomplete=()=>{
     if(token!==historyEpoch)return;
     historyState='loaded';archive=rows;changed();
    };
    tx.onabort=()=>{if(token===historyEpoch)offline()};
   }catch(_){offline()}
  }
  return archive.slice();
 }
 const enabled=module=>mode>0&&(!scope||scope===module);
 // Never expose mutable ring/incident entries to diagnostic readers.
 const copyEvent=e=>({...e,values:{...e.values}});
 const currentEvents=()=>events().map(copyEvent);
 const currentIncident=()=>(incident||[]).map(copyEvent);
 function validEvent(r){
  if(!r)return null;
  const {code,time,mono,id,doc,trace,parent,ms,repeat}=r;
  if(!own(rules,code)||![time,mono,id,doc,trace,parent,ms,repeat].every(number))return null;
  return {code,time,mono,id,doc,trace,parent,ms,repeat,values:safe(r.values)};
 }
 // Decode by allow-list even when reopening local data. Unknown schema versions
 // are not reinterpreted as current records or copied to an export.
 function decode(s){
  if(!s||s.schema!==schema)return null;
  const {session,version,commit,platform,arch,date,events}=s;
  if(typeof session!=='string'||!/^[a-f0-9]{16}$/.test(session)||
     typeof version!=='string'||!/^\d+\.\d+\.\d+$/.test(version)||
     typeof commit!=='string'||!/^([a-f0-9]{40}|unknown)$/.test(commit)||
     !['macOS','Windows','Linux','other'].includes(platform)||!['arm64','x86_64','unknown'].includes(arch)||
     !number(date)||date<now()-lifetime||!Array.isArray(events))return null;
  const read=(a,n)=>Array.isArray(a)?a.slice(-n).map(validEvent).filter(Boolean):[];
  return {schema,session,version,commit,platform,arch,date,events:read(events,capacity),incident:read(s.incident,48)};
 }
 function offline(){storage='仅内存';db?.close();db=null;changed()}
 function flush(){
  clearTimeout(timer);timer=null;
  if(!dirty||!db)return;
  try{
   const tx=db.transaction('sessions','readwrite'),table=tx.objectStore('sessions');
   const snap={...metadata,date:now(),events:events(),incident:incident||[]};
   table.put(snap);
   let left=archiveLimit-1;
   // Rotate only keys. Decoding event arrays while writing would copy the
   // other sessions on every flush, even if the viewer was never opened.
   table.index('date').openKeyCursor(null,'prev').onsuccess=e=>{
    const c=e.target.result;if(!c)return;
    if(c.primaryKey!==session&&(c.key<now()-lifetime||left--<=0))table.delete(c.primaryKey);
    c.continue();
   };
   tx.onabort=offline;dirty=false;
  }catch(_){offline()}
 }
 function schedule(){
  dirty=true;
  if(!timer&&db)timer=setTimeout(flush,2500);
 }
 function connect(){
  try{
   const start=epoch,req=indexedDB.open('letter.diagnostics',schema);
   req.onupgradeneeded=()=>req.result.createObjectStore('sessions',{keyPath:'session'}).createIndex('date','date');
   req.onerror=req.onblocked=offline;
   req.onsuccess=()=>{
    db=req.result;db.onversionchange=offline;storage='本机';
    if(start!==epoch){
     const clear=db.transaction('sessions','readwrite');
     clear.objectStore('sessions').clear();clear.onabort=offline;
    }
    if(dirty)flush();
    changed();
   };
  }catch(_){offline()}
 }
 const samples=new Map();
 function sample(name,ms){
  if(!number(ms)||ms<0)return;
  let b=samples.get(name);
  if(!b){b={list:new Float64Array(256),n:0,total:0};samples.set(name,b)}
  b.list[b.n++%256]=ms;b.total+=ms;
 }
 function stats(){
  return Array.from(samples,([name,b])=>{
   const a=b.list.slice(0,Math.min(256,b.n)).sort();
   const p=q=>a[Math.ceil(q*a.length)-1];
   return {name,count:b.n,total:b.total,p50:p(.50),p95:p(.95),p99:p(.99),max:p(1)};
  }).sort((a,b)=>b.total-a.total);
 }
 function add(code,values,ms=0,chain=0,parent=0){
  if(!own(rules,code))return 0;
  const [module,,level]=rules[code];
  if((level==='TRACE'||level==='DEBUG')&&!enabled(module))return 0;
  const stamp=now(),prev=ring[(slot+capacity-1)%capacity];
  const trouble=level==='ERROR'||level==='FATAL'||code==='MARK';
  if(!chain&&prev?.code===code&&prev.doc===doc&&stamp-prev.time<1000&&code!=='MARK'&&!values){
   prev.repeat++;prev.time=stamp;
   const elapsed=number(ms)?ms:0;
   prev.ms=trouble?Math.max(prev.ms,elapsed):elapsed;
   if(trouble||mode||tail)schedule();changed();return prev.id;
  }
  const row={time:stamp,mono:clock(),id:++sequence,doc,trace:number(chain)?chain:0,
             parent:number(parent)?parent:0,code,ms:number(ms)?ms:0,repeat:1,values:safe(values)};
  ring[slot]=row;slot=(slot+1)%capacity;used=Math.min(used+1,capacity);
  if(trouble&&(!tail||code==='MARK')){
   incident=events().slice(-32);tail=16;
  }else if(tail){incident.push(row);tail--}
  if(trouble||mode||tail||code==='END'||code==='MODE'||code==='READY'||code==='START'||level==='WARN')schedule();
  changed();return row.id;
 }
 function configure(m,group=''){
  mode=Number.isInteger(m)&&m>=0&&m<modes.length?m:0;
  scope=mode&&modules.includes(group)?group:'';
  clearTimeout(modeTimer);modeEpoch++;
  until=mode?now()+10*60000:0;
  if(mode)modeTimer=setTimeout(()=>configure(0),10*60000);
  add('MODE',{mode});
 }
 async function clear(){
  epoch++;releaseArchives();dirty=false;clearTimeout(timer);timer=null;
  ring=new Array(capacity);slot=used=tail=0;incident=null;samples.clear();modeEpoch++;changed();
  if(!db)return false;
  try{return await new Promise(resolve=>{
   const tx=db.transaction('sessions','readwrite');
   tx.objectStore('sessions').clear();tx.oncomplete=()=>resolve(true);tx.onabort=tx.onerror=()=>resolve(false);
  })}catch(_){return false}
 }
 // AI review never receives the journal/report object, archive, event IDs,
 // timestamps, arbitrary counters or strings. Only current-session severe
 // codes and fixed coarse buckets derived from an already bounded ring.
 const diagnosticCodes=Object.freeze(['PROCESS','JS','PROMISE','STALE','FAILED','DIFF','WRITE','WORD_FAIL','FILE_FAIL']);
 function diagnosticSnapshot(){
  const grouped=new Map();
  for(const e of events().slice(-64)){
   if(!e||!diagnosticCodes.includes(e.code))continue;
   const previous=grouped.get(e.code)||{count:0,ms:0};
   previous.count=Math.min(20,previous.count+(Number.isFinite(e.repeat)&&e.repeat>0?Math.min(20,Math.floor(e.repeat)):1));
   previous.ms=Math.max(previous.ms,Number.isFinite(e.ms)&&e.ms>0?e.ms:0);
   grouped.delete(e.code);grouped.set(e.code,previous);
  }
  return Array.from(grouped,([code,v])=>({code,count:v.count>=5?'many':v.count>=2?'few':'one',
                 latency:v.ms>=1000?'slow':v.ms>=100?'medium':'short'})).slice(-6);
 }
 const tests={'预览':'tests/live-preview-ui.cjs','输入':'tests/live-preview.cjs','排版':'tests/editor.cjs',
              '草稿':'tests/filing-ui.cjs','系统':'tests/diagnostics-ui.cjs'};
 function report(saved){
  const data=saved?decode(saved):{...metadata,date:now(),events:currentEvents(),incident:currentIncident()};
  if(!data)throw Error('unsupported log schema');
  const issues=new Map();
  for(const e of [...new Map([...data.incident,...data.events].map(r=>[r.id,r])).values()]){
   const [module,fn,level,label]=rules[e.code];
   if(!['WARN','ERROR','FATAL'].includes(level)&&e.code!=='MARK')continue;
   if(!issues.has(e.code))issues.set(e.code,{code:e.code,module,fn,label,count:0,first:e.time,
    test:tests[module]||null,span:e.id});
   const entry=issues.get(e.code);entry.count+=e.repeat;entry.last=e.time;
  }
  const summary=Array.from(issues.values());
  const markdown=['# 工作联系函助手诊断摘要','',data.version+' · '+data.commit+' · '+data.platform+' '+data.arch,
   '','本机事件 '+data.events.length+' 条，异常与标记 '+summary.length+' 类。',
   ...summary.map(r=>'- '+r.code+' · '+r.module+' / '+r.fn+' · '+r.label+' × '+r.count+' · 事件 #'+r.span+
      (r.test?' · '+r.test:'')),'','以上为排查线索，未自动认定根因。'].join('\n');
  return {...data,summary,markdown,metrics:saved?null:stats(),dictionary:rules,
          capabilities:{physicalDisplay:false,webContentMemory:false,nativeIME:false}};
 }
 globalThis.letterLog=Object.freeze({add,enabled,stats,sample:(key,n)=>{if(own(rules,key))sample(key,n)},
  report,diagnosticSnapshot,configure,clear,events:currentEvents,archives,releaseArchives,modules:Object.freeze(modules),rules,modes:Object.freeze(modes),flush,
  newDocument(){doc++},trace(){return ++trace},get mode(){return mode},get scope(){return scope},
  get until(){return until},get storage(){return storage},get epoch(){return modeEpoch},
  incident:currentIncident,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)}});
 window.addEventListener('error',e=>add(e.target===window?'JS':'RESOURCE'),true);
 window.addEventListener('unhandledrejection',()=>add('PROMISE'));
 window.addEventListener('pagehide',()=>{add('END');flush()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();else if(until&&now()>=until)configure(0)});
 add('START');connect();
})();
