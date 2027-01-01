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
  FORM_RELEASE:['原生编辑','release','WARN','原生表单请求被宿主退回'],
  PEER:['协作','receive','WARN','协作版本冲突'],RESOLVE:['协作','receive','NOTICE','协作冲突已解除']
 };
 // Every new activity has a fixed code, surface, route and reason. No
 // user-controlled string can become a label, metric name or grouping key.
 const activity={
  CP_PREDICT_TRY:'准备逐字请求',CP_PREDICT_SENT:'写入模型进程',CP_FIRST_READY:'模型算出首批候选',CP_PREDICT_END:'逐字模型整次处理',
  CP_INPUT:'已提交输入',CP_REQUEST:'上屏至请求',CP_CONTEXT:'上下文准备',CP_ROUTE:'规则与路由',
  CP_WAIT:'等待提供方',CP_BRIDGE:'本机通信往返',CP_NATIVE:'原生队列等待',CP_SCHEDULE:'工作进程排队',
  CP_PREP:'模型输入准备',CP_INFER:'模型推理',CP_TOKEN:'推理至首个词元',CP_HAN:'推理至首个汉字',
  CP_GENERATE:'候选生成',CP_RANK:'候选排序',CP_FILTER:'候选过滤',CP_CACHE:'缓存与复用',
  CP_CANCEL:'请求已取消',CP_STALE:'过期结果已丢弃',CP_OFFER:'提交原生候选',CP_SHOWN:'上屏至候选就绪',
  CP_ACCEPT:'明确采纳',CP_UNDO:'撤销采纳',CP_REJECT:'明确拒绝',
  CP_START:'模型进程启动',CP_LOAD:'模型校验与加载',CP_TIMEOUT:'模型超时',CP_FAULT:'补全失败',CP_FALLBACK:'资源回退'
 };
 const faults=new Set(['CP_TIMEOUT','CP_FAULT','CP_FALLBACK']);
 for(const [code,label] of Object.entries(activity))rules[code]=['补全',code,faults.has(code)?'WARN':'DEBUG',label];
 // Counters and stored records use the fixed IDs below. Only readers need labels.
 let labels;
 function displayAxes(){
  return labels??=Object.freeze({
   surface:Object.freeze(['网页正文','原生表单','独立正文','分栏正文','本机服务','工作台','Mac 工具']),
   source:Object.freeze(['未确定','规则','常用表达','专业词库','开放术语','上下文规则','原生规则','外部或模拟','本机接口','模型选词','模型续写','模型上下文选词','模型进程','准备','读取','解析','核对','写入','显示结果','等待原生响应','内容还原','组合文件','比较','检索','保存请求','授权','识别','识别后处理','排队','索引更新','文件选择','生成副本','提交更改','服务检测','解码','本机复排','逐字模型']),
   reason:Object.freeze(['无','输入法提交','继续输入','无候选','前文保护','未授权或不可用','长度限制','上下文已变','与后文重复','输出不合规','主动取消','等待超时','调用失败','启动失败','工作进程退出','协议异常','加载超时','推理超时','队列繁忙','模型复用','首次推理','明确操作','输入写入失败','资源不可用','已完成','会话撤销','筛选后为空','缓存命中','缓存未命中','上屏后撤销','推理失败','宿主未确认','阈值限制','空间不足','用户未确认','仅交付下载','沿用本机查询','部分完成','无变更','冲突','未授权','结果待核对','仅完成请求'])
  });
 }
 const metricStages=new Set(['CP_FIRST_READY','CP_PREDICT_END','CP_REQUEST','CP_CONTEXT','CP_ROUTE','CP_WAIT','CP_NATIVE','CP_SCHEDULE','CP_BRIDGE','CP_PREP','CP_INFER','CP_TOKEN','CP_HAN','CP_GENERATE','CP_RANK','CP_SHOWN','CP_START','CP_LOAD','CP_TIMEOUT','CP_FAULT','CP_FALLBACK']);
 const bounded=(x,max)=>Number.isInteger(x)&&x>=0&&x<=max;
 function measuredValues(data){
  const clean={};
  for(const k of ['surface','source','reason'])if(bounded(data?.[k],identifiers[k].length-1))clean[k]=data[k];
  if(bounded(data?.count,65535))clean.count=data.count;
  return clean;
 }
 const identifiers={
  surface:['body','form','window','split','service','web','mac'],
  source:['unknown','rule','dictionary','word','general','context','native','external','bridge','choose','compose','contextual','worker','prepare','read','parse','verify','write','paint','host','restore','pack','compare','query','save','permission','recognize','postprocess','queue','index','chooseFile','copy','commit','check','decode','paginate','prediction'],
  reason:['none','ime','typing','empty','guard','unavailable','length','changed','overlap','invalid','cancel','timeout','error','start','exit','protocol','load','inference','busy','reuse','cold','explicit','write','resource','complete','revoked','filtered','hit','miss','undo','model','unconfirmed','limit','quota','declined','download','local','partial','unchanged','conflict','denied','review','requested']
 };
 // Successful completion stages normally omit a reason. Do not walk the
 // entire reason list for that sentinel. Never use arbitrary input as a key.
 const enumIndex=(axis,name)=>name===undefined?0:Math.max(0,identifiers[axis].indexOf(name));

 // A workflow has a single terminal outcome. Reusing a scope after clear,
 // cross-document navigation or diagnostics expiry cannot reconnect old IDs.
 // Sources above "worker" describe workflow stages, never arbitrary input.
 // Give the existing completion/failure codes a start and a duration.
 // Do not introduce a second success counter for Word, files or drafts.
 const measured={
  SAVE:['草稿','暂存草稿',['SAVE','WRITE','CONFLICT','SAVE_CANCEL']],
  FONT:['字体','检测字体',['FONT','FALLBACK','FONT_FAIL','FONT_CANCEL']],
  WORD:['导出','生成 Word',['WORD','WORD_FAIL','WORD_CANCEL']],
  FILE:['导出','原生保存',['FILE','FILE_FAIL','FILE_CANCEL']],
  PDF:['导出','PDF 成品保存',['PDF','PDF_FAIL','PDF_CANCEL']]
 };
 for(const [key,[module,label]] of Object.entries(measured)){
  rules[key+'_BEGIN']=[module,key,'DEBUG',label+'开始'];
  rules[key+'_CANCEL']=[module,key,'DEBUG',label+'取消'];
 }
 rules.FONT_FAIL=['字体','check','WARN','未完成字体可用性检查'];
 const operations=Object.freeze({
  CENTER_HOME:['草稿','文档中心读取'],CENTER_NEW:['草稿','从文档中心新建'],
  CENTER_OPEN:['草稿','从文档中心打开'],CENTER_STAR:['草稿','文档收藏切换'],
  CENTER_CLEAR:['草稿','清除文档访问记录'],
  UI_LANGUAGE:['设置','语言和地区设置写入'],PREVIEW_PREF:['设置','体验版网页偏好写入'],
  REGION_OPEN:['草稿','地区草稿读取'],REGION_SAVE:['草稿','地区草稿保存流程'],
  REGION_WORD:['导出','地区 Word 导出流程'],REGION_BUILD:['导出','地区 Word 内容生成'],
  DOCX_DIFF:['审阅','原稿文字与附图比较'],VERSION_DIFF:['台账','归档版本比较'],
  RELATED_READ:['台账','核对本机检索结果'],RELATED_SOURCE:['台账','导出本机检索材料'],
  LEDGER_EXPORT:['台账','导出筛选结果'],ORIGINAL_COPY:['台账','取回成品'],
  SOURCE_FONTS:['字体','原稿字体核查'],SLOTS_READ:['模板','识别填写项'],
  SLOTS_SET:['模板','设置填写项'],DAILY_SCAN:['台账','日报明细汇总'],DAILY_APPLY:['台账','采用核对结果'],
  PEER_HOST:['协作','发起共享'],PEER_FIND:['协作','启动同网查找'],
  SHELF_OPEN:['草稿','从最近草稿恢复'],PRINT_PREP:['导出','准备打印副本'],
  WORD_OPEN:['原稿','Word 导入'],TEXT_OPEN:['原稿','纯文本与 Markdown 导入'],
  WORD_REVIEW:['审阅','原稿格式检查'],WORD_BATCH:['审阅','批量检查'],
  DOCX_AUDIT:['审阅','DOCX 结构检查'],WORD_COPY:['原稿','修订与填报副本'],
  DOC_RULES:['审阅','发文规范检查'],GOV_RULES:['审阅','公文推敲'],
  PROOF_WORD:['排版','Word 复核'],PROOF_WPS:['排版','WPS 复核'],PROOF_PDF:['排版','逐页证据比对'],
  PRESET_SAVE:['模板','个人模板制作'],PRESET_OPEN:['模板','个人模板启用'],
  LIBRARY_READ:['模板','模板库读取'],LIBRARY_WRITE:['模板','模板库变更'],
  LEDGER_READ:['台账','发文登记查询'],LEDGER_ADD:['台账','跟进登记'],
  LEDGER_SQL:['台账','SQLite 检索'],ARCHIVE_ADD:['台账','归档成品'],
  RECOVER_DRAFT:['台账','归档再起草'],BACKUP_MAKE:['备份','生成备份'],
  BACKUP_CHECK:['备份','备份核对'],BACKUP_LOAD:['备份','恢复记录'],
  VAULT_SYNC:['备份','归档目录同步'],
  MAC_BODY:['原生编辑','原生正文打开'],MAC_FORM:['原生编辑','原生表单请求'],
  MAC_WRITE:['原生编辑','原生写回'],
  LOCAL_OCR:['本机工具','图像识别'],LOCAL_VOICE:['本机工具','离线语音'],
  LOCAL_PDF:['本机工具','PDF 审阅'],LOCAL_OFD:['本机工具','OFD 阅读'],
  LOCAL_TEXT:['本机工具','文字复核'],VOICE_ASSETS:['本机工具','语音资源准备'],
  REGION_INIT:['设置','地区编辑器初始化']
 });
 // Track known operations by their stable codes during normal editing. A
 // single index serves validation, grouping and module selection. Construct
 // the larger human-readable dictionary only for the viewer or an export.
 for(const a of Object.values(rules))Object.freeze(a);
 Object.freeze(rules);
 const suffixes={BEGIN:'开始',OK:'完成',CANCEL:'取消',FAIL:'失败'};
 const ruleIDs=new Map(Object.keys(rules).map((key,i)=>[key,i]));
 // Assign the exact ordinal formerly used by the eager cartesian product.
 // Only used operations need counters. A persisted event can arrive before
 // the first live one, and must map to the same number in either order.
 const staticCount=ruleIDs.size,names=Object.keys(operations),outcomes=Object.keys(suffixes);
 const codeLimit=Math.max(...names.map(n=>n.length))+1+Math.max(...outcomes.map(k=>k.length));
 function outcomeNumber(code){
  if(typeof code!=='string'||code.length>codeLimit)return;
  const split=code.lastIndexOf('_');
  if(split<1)return;
  const kind=outcomes.indexOf(code.slice(split+1));
  if(kind<0)return;
  const index=names.indexOf(code.slice(0,split));
  if(index>=0)return staticCount+index*outcomes.length+kind;
 }
 for(const code of ruleIDs.keys())if(outcomeNumber(code)!==undefined)throw Error('duplicate diagnostic code');
 function ruleNumber(code){
  const known=ruleIDs.get(code);
  if(known!==undefined)return known;
  const id=outcomeNumber(code);
  if(id!==undefined)ruleIDs.set(code,id);
  return id;
 }
 let published;
 function dictionary(){
  if(published)return published;
  const table={...rules};
  for(const [name,[module,label]] of Object.entries(operations)){
   for(const [kind,suffix] of Object.entries(suffixes)){
    table[name+'_'+kind]=Object.freeze([module,name,kind==='FAIL'?'WARN':'DEBUG',label+suffix]);
   }
  }
  return published=Object.freeze(table);
 }
 const isOperation=code=>ruleNumber(code)>=staticCount;
 const isStage=code=>isOperation(code)||own(activity,code);
 const measures=(code,operation=isOperation(code))=>operation?!code.endsWith('_BEGIN'):metricStages.has(code);
 const isFault=(code,operation=isOperation(code))=>operation?code.endsWith('_FAIL'):faults.has(code);
 // The seven common input-to-hint steps share immutable definitions.
 // Pay for the string-set lookups once. File and other operation IDs
 // remain lazy and continue to use the original suffix rules.
 const tracked=1,hasDuration=2,hasFault=4;
 const stageFlags=new Uint8Array(staticCount);
 for(const code of Object.keys(activity)){
  stageFlags[ruleIDs.get(code)]=tracked|(measures(code,false)?hasDuration:0)|(isFault(code,false)?hasFault:0);
 }
 // All four dimensions come from bounded, immutable lists. Use a mixed
 // radix integer only inside the maps. Stored records still use the public
 // codes so an update may add or reorder rules without renumbering history.
 function countKey(code,surface,source,reason,id=ruleNumber(code)){
  return ((id*identifiers.surface.length+surface)*identifiers.source.length+source)*identifiers.reason.length+reason;
 }
 const own=(obj,k)=>typeof k==='string'&&Object.prototype.hasOwnProperty.call(obj,k);
 const fields=['page','paragraph','available','need','reserve','pages','prior','reused','hit','miss','bytes',
               'count','revision','rendered','delay','input','ime','generation','coalesced','mode','recovered','heap','cpu','rss'];
 const number=x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<1e15;
 // The in-memory ring often contains many saves with exactly the same
 // fixed source and no counters. Share only a frozen enum or the empty
 // record. No dates, timings, document numbers or user strings are keys.
 // Public reads and older stored sessions must still get separate copies.
 const emptyFields=Object.freeze({}),sourceFields=[];
 const safe=(data,share=false)=>{
  if(!data)return share?emptyFields:{};
  const raw=data.source,source=bounded(raw,identifiers.source.length-1)&&raw>=13?raw:0;
  let clean;
  for(const k of fields){
   const value=data[k];if(!number(value))continue;
   if(!clean)clean=source?{source}:{};
   clean[k]=value;
  }
  if(clean)return clean;
  if(!share)return source?{source}:{};
  return source?(sourceFields[source]??=Object.freeze({source})):emptyFields;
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
 const modes=['正常','诊断','性能','实验'],modules=Array.from(new Set([...Object.values(rules).map(r=>r[0]),...names.map(n=>operations[n][0])]));
 let mode=0,scope='',until=0,extendLimit=0,modeTimer,modeEpoch=0,doc=1,sequence=0,trace=0;
 let ring=new Array(capacity),used=0,slot=0,archive=[],incident=null,tail=0;
 let lastDiagnostic=0;
 let db=null,dirty=false,timer,storage='连接中',epoch=0;
 // Diagnostic preference belongs to the private preview only. A transition
 // off invalidates in-flight metering even if the user turns logging on again.
 const recording=()=>globalThis.letterPersonal?.enabled('log')!==false;
 let delivery=0;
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
  const t=now();
  return archive.filter(a=>a.date>=t-lifetime&&a.date<=t+60000);
 }
 // setTimeout may be suspended during sleep. Apply the wall-clock
 // deadline at the read/record boundary as well as in the timer.
 const enabledAt=(module,stamp)=>mode>0&&(!scope||scope===module)&&(stamp??now())<until;
 const enabled=module=>enabledAt(module);
 // Never expose mutable ring/incident entries to diagnostic readers.
 const copyEvent=e=>({...e,values:{...e.values}});
 function recent(list){
  const t=now();
  return list.filter(e=>e.time>=t-lifetime&&e.time<=t+60000);
 }
 const currentEvents=()=>recent(events()).map(copyEvent);
 const currentIncident=()=>recent(incident||[]).map(copyEvent);
 function validEvent(r){
  if(!r)return null;
  const {code,time,mono,id,doc,trace,parent,ms,repeat}=r;
  if(ruleNumber(code)===undefined||![time,mono,id,doc,trace,parent,ms,repeat].every(number))return null;
  if(isStage(code)&&(!bounded(trace,0xffffffffffff)||parent!==0||ms<0||ms>600000||repeat!==1))return null;
  return {code,time,mono,id,doc,trace,parent,ms,repeat,values:isStage(code)?measuredValues(r.values):safe(r.values)};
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
     !number(date)||date<now()-lifetime||date>now()+60000||!Array.isArray(events))return null;
  const read=(a,n)=>Array.isArray(a)?a.slice(-n).map(validEvent).filter(e=>e&&e.time>=now()-lifetime&&e.time<=now()+60000):[];
  return {schema,session,version,commit,platform,arch,date,events:read(events,capacity),incident:read(s.incident,48),activity:decodeTotals(s.activity),
          proof:read(s.proof,perTrail*(liveTrail+faultTrail+slowTrail)).filter(e=>e.trace&&e.code.startsWith('CP_')&&own(activity,e.code))};
 }
 // Anonymous calendar buckets are separate from the v1 session store.
 // This keeps old readers usable, with no startup scan of previous journals.
 // On disk the daily records consist solely of fixed codes and integers.
 const validTime=ms=>Number.isFinite(ms)&&ms>=0&&ms<=600000;
 const rollups=(()=>{
  const dayMS=86400000,limits=[7,30,60,90],maxDays=90,maxKeys=256,maxBins=80;
  // Upper bin edges in milliseconds. Do not present these as exact samples.
  const edges=[0,.1,.25,.5,1,2,4,8,12,16,20,25,32,40,50,75,100,125,150,200,250,300,400,500,
               600,750,1000,1250,1500,1700,2000,3000,5000,10000,20000,30000,60000,120000,600000];
  const plus=(a,b)=>Math.min(1e9,a+b);
  let day=-1,boundary=0,begin=0,retention=30,revision=0,unavailable=false,prunedOn=-1;
  let historyDB=null,opening=null,saveTimer=null,pruneTimer=null,writing=null;
  // Reuse one day already in pending, only until a write swaps the batch
  // or a clear erases it. Check consent and the date for every event.
  let pending=new Map(),lastBucket=null;
  // One cursor per fixed completion stage in the current calendar bucket.
  // It only points into the existing numeric counters, never an edit, a
  // request, or a saved day. Session counts are independent of this cache.
  const currentStages=[];
  function selectBucket(bucket){
   lastBucket=bucket;currentStages.length=0;
  }
  function today(ms=now()){
   if(ms<begin||ms>=boundary){
    const d=new Date(ms);
    day=Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/dayMS);
    begin=d.setHours(0,0,0,0);boundary=d.setDate(d.getDate()+1);
   }
   return day;
  }
  const blank=date=>({date,counts:new Map(),bins:new Map(),lost:0});
  function count(b,code,surface,source,reason,n,k=countKey(code,surface,source,reason)){
   const old=b.counts.get(k);
   if(old){old[4]=plus(old[4],n);return old}
   if(b.counts.size>=maxKeys){b.lost=plus(b.lost,n);return null}
   const entry=[code,surface,source,reason,n];
   b.counts.set(k,entry);return entry;
  }
  function bins(b,code){
   const old=b.bins.get(code);
   if(old)return old;
   if(b.bins.size>=maxBins){b.lost=plus(b.lost,1);return null}
   const list=new Array(edges.length).fill(0);
   b.bins.set(code,list);return list;
  }
  function collect(code,surface,source,reason,ms,key,stamp){
   accountPending();
   collectChecked(code,surface,source,reason,validTime(ms)?ms:undefined,key,stamp);
  }
  function collectChecked(code,surface,source,reason,ms,key,stamp,slot){
   if(!recording())return;
   const d=today(stamp);
   let b=lastBucket;
   if(b?.date!==d){
    b=pending.get(d);
    if(!b){
     if(pending.size>=maxDays)pending.delete(pending.keys().next().value);
     b=blank(d);pending.set(d,b);
    }
    selectBucket(b);
   }
   // A field, origin or reason change must use its own row. Histograms
   // share only a fixed code. Keep updates synchronous even during IME.
   const cursor=slot===undefined?null:(currentStages[slot]??={key:-1,entry:null,list:null});
   if(cursor&&cursor.key===key)cursor.entry[4]=plus(cursor.entry[4],1);
   else{
    const entry=count(b,code,surface,source,reason,1,key);
    if(cursor&&entry){cursor.entry=entry;cursor.key=key}
   }
   if(ms!==undefined){
    const list=cursor?(cursor.list??=bins(b,code)):bins(b,code);
    if(list){
     // Split the eight shortest bins from the other 31. Keep the same
     // inclusive bounds with at most four comparisons through 8 ms, six overall.
     const split=7;
     let lo=0,hi=edges.length-1;
     if(ms<=edges[split])hi=split;else lo=split+1;
     while(lo<hi){const mid=(lo+hi)>>1;if(edges[mid]<ms)lo=mid+1;else hi=mid}
     list[lo]=plus(list[lo],1);
    }
   }
   if(!unavailable&&saveTimer===null&&'indexedDB' in globalThis)
    saveTimer=setTimeout(()=>{saveTimer=null;save()},15000);
  }
  function merge(b,other){
   for(const args of other.counts.values())count(b,...args);
   for(const [code,values] of other.bins){
    const dest=bins(b,code);if(!dest)continue;
    for(let i=0;i<edges.length;i++)dest[i]=plus(dest[i],values[i]);
   }
   b.lost=plus(b.lost,other.lost);
   return b;
  }
  function decodeDay(value){
   if(!value||value.v!==1||!bounded(value.date,999999)||!Array.isArray(value.counts)||!Array.isArray(value.bins))return null;
   const b=blank(value.date);
   for(const a of value.counts.slice(0,maxKeys)){
    if(!Array.isArray(a)||a.length!==5||ruleNumber(a[0])===undefined||!bounded(a[1],identifiers.surface.length-1)||
       !bounded(a[2],identifiers.source.length-1)||!bounded(a[3],identifiers.reason.length-1)||!bounded(a[4],1e9))continue;
    count(b,...a);
   }
   for(const a of value.bins.slice(0,maxBins)){
    if(!Array.isArray(a)||a.length!==2||ruleNumber(a[0])===undefined||!Array.isArray(a[1])||
       a[1].length!==edges.length||!a[1].every(n=>bounded(n,1e9)))continue;
    b.bins.set(a[0],a[1].slice());
   }
   b.lost=bounded(value.lost,1e9)?value.lost:0;
   return b;
  }
  function encode(b){
   const row={v:1,date:b.date,counts:[...b.counts.values()],bins:[...b.bins],lost:b.lost};
   // At most 32 KiB of canonical ASCII JSON per day. Retain counts first.
   while(JSON.stringify(row).length>32768){
    if(row.bins.length)row.bins.pop();
    else if(row.counts.length)row.counts.pop();
    else break;
    row.lost=plus(row.lost,1);
   }
   return row;
  }
  function described(b){
   const metrics=[];
   for(const [name,list] of b.bins){
    const samples=list.reduce((sum,x)=>sum+x,0);
    if(!samples)continue;
    function p(q){
     let remaining=Math.ceil(samples*q);
     for(let i=0;i<list.length;i++){remaining-=list[i];if(remaining<=0)return edges[i]}
    }
    metrics.push({name,count:samples,p50:p(.50),p95:p(.95),p99:p(.99)});
   }
   const counts=[...b.counts.values()].map(([code,surface,source,reason,n])=>({code,surface,source,reason,n}));
   return {date:b.date,counts,metrics,lost:b.lost};
  }

  function disable(){
   unavailable=true;historyDB?.close();historyDB=null;
   clearTimeout(pruneTimer);pruneTimer=null;
   clearTimeout(saveTimer);saveTimer=null;
  }
  function open(){
   if(historyDB||unavailable)return Promise.resolve(historyDB);
   if(opening)return opening;
   opening=new Promise(resolve=>{
    try{
     const req=indexedDB.open('letter.diagnostics.daily',1);
     req.onupgradeneeded=()=>req.result.createObjectStore('days',{keyPath:'date'});
     req.onblocked=req.onerror=()=>{disable();resolve(null)};
     req.onsuccess=()=>{
      if(unavailable){req.result.close();resolve(null);return}
      historyDB=req.result;historyDB.onversionchange=disable;
      try{
       const tx=historyDB.transaction('days','readonly'),pref=tx.objectStore('days').get(-1);
       pref.onsuccess=()=>{if(limits.includes(pref.result?.days))retention=pref.result.days};
       tx.oncomplete=()=>resolve(historyDB);
       tx.onabort=()=>{disable();resolve(null)};
      }catch{disable();resolve(null)}
     };
    }catch{disable();resolve(null)}
   }).finally(()=>{opening=null});
   return opening;
  }
  // The next boundary can be hours away. Its callback must not close over
  // the cursor's scope and keep a completed transaction alive until then.
  function pruneAtBoundary(){
   pruneTimer=null;expireSessions();save(true);
  }
  function rotate(store){
   const current=today(),low=current-retention+1;
   const req=store.openKeyCursor(null,'prev');
   req.onsuccess=()=>{
    const c=req.result;if(!c)return;
    if(c.key!==-1&&(!bounded(c.key,current)||c.key<low))store.delete(c.primaryKey);
    c.continue();
   };
   if(pruneTimer===null)pruneTimer=setTimeout(pruneAtBoundary,Math.max(1000,boundary-now()+100));
  }
  async function write(force){
   const token=revision,db=await open();
   if(token!==revision||!db)return false;
   const batch=pending;pending=new Map();selectBucket(null);
   try{
    await new Promise((resolve,reject)=>{
     const tx=db.transaction('days','readwrite'),store=tx.objectStore('days');
     tx.onabort=reject;tx.oncomplete=resolve;
     for(const [key,b] of batch){
      if(key<today()-retention+1||key>today())continue;
      const old=store.get(key);
      old.onsuccess=()=>{
       const prior=decodeDay(old.result);
       store.put(encode(prior&&prior.date===key?merge(prior,b):b));
      };
     }
     if(force||prunedOn!==today()){rotate(store);prunedOn=today()}
    });
    return true;
   }catch{
    if(token===revision)for(const [date,b] of batch)pending.set(date,merge(pending.get(date)||blank(date),b));
    disable();return false;
   }
  }
  function save(force=false){
   if(!recording()&&!force)return Promise.resolve(false);
   accountPending();
   if(writing)return writing.then(()=>pending.size||force?save(force):!unavailable);
   if(unavailable||(!pending.size&&!force))return Promise.resolve(!unavailable);
   clearTimeout(saveTimer);saveTimer=null;
   const work=write(force).finally(()=>{if(writing===work)writing=null});
   writing=work;return work;
  }
  async function read(){
   const token=revision,days=new Map();
   await save();
   const conn=await open();
   if(conn&&token===revision)try{
    await new Promise((resolve,reject)=>{
     const tx=conn.transaction('days','readonly'),req=tx.objectStore('days').getAll(null,maxDays+1);
     req.onsuccess=()=>{
      for(const raw of req.result){
       const b=decodeDay(raw);
       if(b&&b.date<=today()&&b.date>today()-retention)days.set(b.date,b);
      }
     };
     tx.oncomplete=resolve;tx.onabort=reject;
    });
   }catch{disable()}
   if(token!==revision)return null;
   // More detailed events may have arrived while IndexedDB was reading.
   accountPending();
   for(const [date,b] of pending)if(date>today()-retention&&date<=today())
    days.set(date,merge(days.get(date)||blank(date),b));
   const total=blank(today()),rows=[];
   for(const d of [...days.keys()].sort((a,b)=>b-a)){
    const b=days.get(d);merge(total,b);rows.push(described(b));
   }
   return {days:rows,total:described(total),retention,local:!unavailable,expires:boundary,axes:displayAxes()};
  }
  async function setDays(value){
   if(!limits.includes(value))return false;
   accountPending();
   const token=revision,conn=await open();
   if(!conn||revision!==token)return false;
   const old=retention;retention=value;
   try{
    await new Promise((resolve,reject)=>{
     const tx=conn.transaction('days','readwrite'),store=tx.objectStore('days');
     store.put({date:-1,days:value});rotate(store);tx.oncomplete=resolve;tx.onabort=reject;
    });
    return token===revision;
   }catch{retention=old;disable();return false}
  }
  async function erase(){
   revision++;pending.clear();selectBucket(null);prunedOn=-1;
   clearTimeout(saveTimer);saveTimer=null;clearTimeout(pruneTimer);pruneTimer=null;
   if(!('indexedDB' in globalThis))return false;
   unavailable=false;
   const conn=await open();if(!conn)return false;
   try{
    return await new Promise(resolve=>{
     const tx=conn.transaction('days','readwrite'),store=tx.objectStore('days');
     store.clear();store.put({date:-1,days:retention});
     tx.oncomplete=()=>resolve(true);tx.onabort=()=>resolve(false);
    });
   }catch{return false}
  }
  return Object.freeze({read,collect,collectChecked,save,erase,setDays});
 })();

 // Keep sampled chains separately. A burst of fast success rows must
 // not evict the immediately preceding failure or a slow, useful example.
 const trails=new Map(),liveTrail=40,faultTrail=16,slowTrail=8,perTrail=24;
 function retain(e){
  if(!e.trace||!e.code.startsWith('CP_')||!own(activity,e.code))return;
  let t=trails.get(e.trace);
  if(!t){t={events:[],fault:false,slow:false};trails.set(e.trace,t)}
  if(t.events.length===perTrail)t.events.splice(1,1);
  t.events.push(e);
  if(faults.has(e.code))t.fault=true;
  if(e.code==='CP_SHOWN'&&e.ms>=100)t.slow=true;
  if(trails.size<=liveTrail+faultTrail+slowTrail)return;
  const all=[...trails.values()];
  const protect=new Set(all.filter(t=>t.fault).slice(-faultTrail).concat(all.filter(t=>t.slow).slice(-slowTrail)));
  for(const [id,item] of trails)if(!protect.has(item)){trails.delete(id);break}
 }
 function proof(){
  const cut=now()-lifetime,out=[];
  for(const [id,t] of trails){
   if(t.events.at(-1).time<cut){trails.delete(id);continue}
   for(const e of t.events)if(e.time>=cut&&e.time<=cut+lifetime+60000)out.push(copyEvent(e));
  }
  return out;
 }
 function snapshot(){
  const snap={...metadata,date:now(),events:recent(events()),
   incident:recent(incident||[]),activity:summarize(),proof:proof()};
  // v1 metadata, field names and on-disk values are ASCII and bounded.
  // Never persist a snapshot over the 512 KiB canonical payload budget.
  while(JSON.stringify(snap).length>524288){
   if(snap.proof.length)snap.proof.splice(0,perTrail);
   else if(snap.events.length)snap.events.splice(0,16);
   else return null;
  }
  return snap;
 }


 // Share the existing local-midnight timer. No background service or
 // scans of old session values, including when the editor is left idle.
 function expireSessions(){
  const keep=recent(events()),saved=incident&&recent(incident);
  const changedTime=keep.length<used||saved?.length!==incident?.length;
  if(keep.length<used){
   ring=new Array(capacity);used=slot=0;
   for(const row of keep){ring[slot++]=row;used++}
  }
  if(saved)incident=saved;
  proof();
  archive=archive.filter(a=>a.date>=now()-lifetime);
  if(db){
   try{
    const tx=db.transaction('sessions','readwrite'),table=tx.objectStore('sessions');
    if(changedTime&&keep.length){
     const trimmed=snapshot();if(trimmed)table.put(trimmed);
    }
    const req=table.index('date').openKeyCursor();
    req.onsuccess=()=>{
     const c=req.result;if(!c)return;
     if(c.key<now()-lifetime||c.key>now()+60000)table.delete(c.primaryKey);
     c.continue();
    };
    tx.onabort=offline;
   }catch{offline()}
  }
  changed();
 }
 function offline(){storage='仅内存';db?.close();db=null;changed()}
 function flush(withDaily=true){
  consumeBatch();if(withDaily)rollups.save();
  clearTimeout(timer);timer=null;
  if(globalThis.letterPersonal?.enabled('log')===false){dirty=false;return}
  if(!dirty||!db)return;
  try{
   const tx=db.transaction('sessions','readwrite'),table=tx.objectStore('sessions');
   const snap=snapshot();
   if(snap)table.put(snap);
   let left=archiveLimit-1;
   // Rotate only keys. Decoding event arrays while writing would copy the
   // other sessions on every flush, even if the viewer was never opened.
   table.index('date').openKeyCursor(null,'prev').onsuccess=e=>{
    const c=e.target.result;if(!c)return;
    if(c.primaryKey!==session&&(c.key<now()-lifetime||c.key>now()+60000||left--<=0))table.delete(c.primaryKey);
    c.continue();
   };
   tx.onabort=offline;dirty=false;
  }catch(_){offline()}
 }
 function schedule(){
  dirty=true;
  if(!timer&&db)timer=setTimeout(()=>flush(false),2500);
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
    if(dirty)flush(false);
    changed();
   };
  }catch(_){offline()}
 }
 const samples=new Map();
 function sample(name,ms){
  if(globalThis.letterPersonal?.enabled('log')===false)return;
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
 // The hot path never writes storage, sorts samples, builds a report or
 // refreshes UI. Only explicit, unexpired diagnostic sessions get edit IDs.
 const backlog=[],counts=new Map(),lastFault=new Map();
 let drainTimer=null,draining=false,discarded=0,burst=0,windowStart=0,accounted=0;
 const detail=(module,stamp)=>mode===1&&enabledAt(module,stamp);
 // Keep the timestamp taken at the actual event. While the user is
 // typing, let input, rendering and the next prediction outrank building
 // the history rows. Explicit reads, document changes and exit still flush.
 function unscheduleBatch(){
  const ticket=drainTimer;
  if(ticket===null)return;
  drainTimer=null;
  if(ticket.idle)globalThis.cancelIdleCallback(ticket.id);
  else clearTimeout(ticket.id);
 }
 function scheduleBatch(){
  const ticket=drainTimer={idle:false,id:null};
  const drain=()=>{
   if(drainTimer!==ticket)return;
   drainTimer=null;consumeBatch();
  };
  if(typeof globalThis.requestIdleCallback==='function'&&typeof globalThis.cancelIdleCallback==='function'){
   try{
    ticket.id=globalThis.requestIdleCallback(drain,{timeout:120});
    ticket.idle=true;
    return;
   }catch{}
  }
  ticket.id=setTimeout(drain,24);
 }
 function consumeBatch(){
  unscheduleBatch();
  if(draining||!backlog.length)return;
  draining=true;
  try{
   accountPending();
   const cutoff=now()-lifetime;
   // Assemble detail only for live rows. Adjacent steps in one request
   // may share immutable fields, never the event or its two timestamps.
   let prior,values;
   for(const item of backlog){
    if(item.doc!==doc||item.epoch!==modeEpoch||item.time<cutoff)continue;
    const {surface,source,reason,count}=item;
    if(!prior||!item.trace||prior.trace!==item.trace||prior.surface!==surface||
       prior.source!==source||prior.reason!==reason||!Object.is(prior.count,count)){
     values=Object.freeze(count===undefined?{surface,source,reason}:{surface,source,reason,count});
    }
    prior=item;
    storeRow(item.code,values,item.ms,item.trace,0,item.time,item.mono);
    if(item.timed)sample(item.code,item.ms);
   }
  }finally{backlog.length=accounted=0;draining=false}
  changed();
 }
 function clearActivity(){
  unscheduleBatch();
  wordsLeft=0;ticketWords.fill(0);
  drainTimer=null;backlog.length=accounted=0;counts.clear();lastFault.clear();discarded=burst=0;
 }
 function summarize(){
  return {counts:Array.from(counts.values(),v=>({...v})),discarded};
 }
 function decodeTotals(s){
  const totals=[];
  if(Array.isArray(s?.counts))for(const row of s.counts.slice(0,256)){
   if(!row||!isStage(row.code)||!bounded(row.n,1e9))continue;
   const {surface,source,reason}=measuredValues(row);
   if([surface,source,reason].every(Number.isInteger))totals.push({code:row.code,surface,source,reason,n:row.n});
  }
  return {counts:totals,discarded:bounded(s?.discarded,1e9)?s.discarded:0};
 }
 // Detailed successes already carry all the validated scalars we need.
 // Fold them on the existing idle drain, or before a synchronous counter,
 // fault, history read or save. Keep the original event day and key order.
 // Reading totals never publishes detail or consumes the same counter twice.
 function accountPending(){
  if(accounted===backlog.length||!recording())return;
  while(accounted<backlog.length){
   const row=backlog[accounted++];
   account(row.code,row.surface,row.source,row.reason,row.timed?row.ms:undefined,row.key,row.time);
  }
 }
 function account(code,surface,source,reason,ms,key,stamp,slot){
  const old=counts.get(key);
  if(old)old.n=Math.min(1e9,old.n+1);
  else if(counts.size<256)counts.set(key,{code,surface,source,reason,n:1});
  else discarded=Math.min(1e9,discarded+1);
  rollups.collectChecked(code,surface,source,reason,ms,key,stamp,slot);
 }
 function observe(code,surface,source,reason,count,ms,trace=0,record=true,stamp=now(),at){
  const id=ruleNumber(code),operation=id>=staticCount;
  if(id===undefined)return;
  const flags=operation?tracked:stageFlags[id];
  if(!flags)return;
  const key=countKey(code,surface,source,reason,id);
  const timed=!!(operation?measures(code,true):flags&hasDuration)&&validTime(ms);
  const fault=operation?isFault(code,true):flags&hasFault;
  if(fault||!record||!trace){
   if(accounted!==backlog.length)accountPending();
   account(code,surface,source,reason,timed?ms:undefined,key,stamp,operation?undefined:id);
   if(!record||!fault)return;
  }
  // The usual unticketed success above never needs a detail frame.
  enqueueDetail(code,surface,source,reason,count,timed,ms,trace,stamp,key,fault,at??clock());
 }
 function enqueueDetail(code,surface,source,reason,count,timed,ms,trace,stamp,key,fault,mono){
  if(fault){
   // Never coalesce terminal failures from two separate detailed requests.
   // Without an active ticket, repeated faults still share a one-second limit.
   const signature=trace?key+'/'+trace:key;
   const last=lastFault.get(signature);
   if(last!==undefined&&mono-last<1000){discarded=Math.min(1e9,discarded+1);return}
   if(last===undefined&&lastFault.size>=64)lastFault.delete(lastFault.keys().next().value);
   lastFault.set(signature,mono);
  }
  if(mono-windowStart>=1000){windowStart=mono;burst=0}
  // Reserve room for failures in the same burst.
  if(backlog.length>=(fault?128:120)||burst>=(fault?320:300)){
   if(!fault){
    accountPending();
    account(code,surface,source,reason,timed?ms:undefined,key,stamp);
   }
   discarded=Math.min(1e9,discarded+1);return;
  }
  burst++;
  // Keep only validated scalars in the queue, not the caller's raw count.
  backlog.push({code,surface,source,reason,key,count:bounded(count,65535)?count:undefined,
                ms:timed?ms:0,trace,time:stamp,mono,doc,epoch:modeEpoch,timed});
  if(fault)accounted=backlog.length;
  // Skip the callback's captured scope while a drain is already pending.
  if(drainTimer===null)scheduleBatch();
 }
 // Draw small batches of independent 48-bit IDs. No global generation
 // counter and no WebCrypto round trip on each committed keystroke.
 const ticketWords=new Uint32Array(64);
 let wordsLeft=0;
 function nextTicket(){
  if(!wordsLeft){
   if(!globalThis.crypto?.getRandomValues)return parseInt(uid().slice(0,12),16)||1;
   crypto.getRandomValues(ticketWords);wordsLeft=ticketWords.length;
  }
  return ticketWords[--wordsLeft]*65536+(ticketWords[--wordsLeft]&65535)||1;
 }
 // Allocate only the request data on each keystroke, with no closure
 // capturing the caller's surface or route name. Recheck consent and the
 // document for each step and again at the existing storage boundary.
 class Activity{
  #started=recording();#surface;#start;#ticket;#document;#id=0;#sourceID=0;
  constructor(surfaceName){
   this.#surface=enumIndex('surface',surfaceName);
   this.#start=clock();this.#ticket=modeEpoch;this.#document=doc;
   if(detail('补全')){
    try{this.#id=nextTicket()}catch{} // failure to allocate never blocks input
   }
  }
  #current(){return this.#started&&this.#ticket===modeEpoch&&this.#document===doc&&recording()}
  elapsed(){return clock()-this.#start}
  active(){return !!this.#id&&this.#current()&&detail('补全')}
  source(name){
   if(name!==identifiers.source[this.#sourceID])this.#sourceID=enumIndex('source',name);
   return identifiers.source[this.#sourceID];
  }
  step(code,source,reason,count,ms){
   this.#record(code,source,reason,count,ms);
  }
  // Elapsed request and display times are taken at the very same instant
  // as the detail timestamp. Never accept a timestamp from the caller.
  mark(code,source,count){
   const at=clock();
   this.#record(code,source,undefined,count,at-this.#start,at);
  }
  #record(code,source,reason,count,ms,at){
   if(!this.#current()||typeof code!=='string'||!code.startsWith('CP_'))return;
   try{
    const stamp=now();
    this.source(source);
    observe(code,this.#surface,this.#sourceID,enumIndex('reason',reason),count,ms,
            this.#id&&detail('补全',stamp)?this.#id:0,true,stamp,at);
   }
   catch{} // an unavailable observer must not change a candidate or edit
  }
 }
 Object.freeze(Activity.prototype);
 function beginActivity(surfaceName){return new Activity(surfaceName)}
 function measure(name,where='prepare'){
  if(!recording())return null;
  const generation=delivery;
  if(!own(measured,name))return null;
  const [module,,allowed]=measured[name];
  const cleared=epoch,version=modeEpoch,owner=doc;
  let start=clock(),done=false,id=0,stage=enumIndex('source',where);
  try{
   if(detail(module)){
    id=nextTicket();
    add(name+'_BEGIN',{source:stage},0,id);
   }
  }catch{}
  const end=(code,data)=>{
   if(done||generation!==delivery||!recording()||cleared!==epoch||!allowed.includes(code))return;
   done=true;
   try{
    const ms=clock()-start,link=version===modeEpoch&&owner===doc&&detail(module)?id:0;
    const taken=number(ms)&&ms>=0&&ms<=600000&&stage!==enumIndex('source','chooseFile');
    if(taken)sample(code,ms);
    if(owner===doc){
     if(!link&&code.endsWith('_CANCEL'))rollups.collect(code,0,stage,0,taken?ms:undefined);
     else add(code,{...safe(data),source:stage},taken?ms:0,link);
    }else rollups.collect(code,0,stage,0,taken?ms:undefined);
   }catch{}
  };
  end.at=(position,restart=false)=>{stage=enumIndex('source',position);if(restart)start=clock()};
  return end;
 }
 function operation(name,where='web',stage='prepare'){
  if(!recording())return null;
  const generation=delivery;
  if(!own(operations,name))return null;
  const module=operations[name][0],start=clock(),ticket=modeEpoch,document=doc,cleared=epoch;
  const surface=enumIndex('surface',where);
  let id=0,done=false;
  if(detail(module))try{id=nextTicket()}catch{}
  let position=enumIndex('source',stage);
  function emit(kind,reason,duration){
   if(done||generation!==delivery||!recording()||cleared!==epoch)return;
   done=kind!=='BEGIN';
   try{
    const same=document===doc;
    const link=same&&ticket===modeEpoch&&detail(module)?id:0;
    const ms=done?(duration===undefined?Math.max(0,clock()-start):duration):undefined;
    observe(name+'_'+kind,surface,position,enumIndex('reason',reason),undefined,ms,link,same);
   }catch{} // Diagnostics are optional, even on a full disk.
  }
  emit('BEGIN','none');
  return Object.freeze({
   elapsed:()=>Math.max(0,clock()-start),
   at(next){position=enumIndex('source',next)},
   ok(reason='complete',ms){emit('OK',reason,ms)},
   fail(reason='error',ms){emit('FAIL',reason,ms)},
   cancel(reason='cancel',ms){emit('CANCEL',reason,ms)}
  });
 }
 function service(code,reason,ms){
  if(!['CP_START','CP_LOAD','CP_TIMEOUT','CP_FAULT','CP_FALLBACK'].includes(code))return;
  beginActivity('service').step(code,'worker',reason,undefined,ms);
 }

 function add(code,values,ms=0,chain=0,parent=0){
  if(!own(rules,code)||isStage(code))return 0;
  return storeRow(code,values,ms,chain,parent);
 }
 function storeRow(code,values,ms,chain,parent,stamp=now(),mono=clock()){
  if(!recording())return 0;
  const key=ruleNumber(code),named=key>=staticCount,stageEvent=named||own(activity,code);
  const module=named?operations[names[Math.floor((key-staticCount)/outcomes.length)]][0]:rules[code][0];
  const failure=isFault(code,named);
  const level=named?(failure?'WARN':'DEBUG'):rules[code][2];
  if((level==='TRACE'||level==='DEBUG')&&!enabled(module))return 0;
  const payload=stageEvent?values:safe(values,true);
  if(!stageEvent)rollups.collect(code,0,payload.source??0,0,ms>0?ms:undefined);
  const prev=ring[(slot+capacity-1)%capacity];
  const trouble=level==='ERROR'||level==='FATAL'||code==='MARK'||failure;
  if(!chain&&prev?.code===code&&prev.doc===doc&&stamp-prev.time<1000&&code!=='MARK'&&!values){
   prev.repeat++;prev.time=stamp;
   const elapsed=number(ms)?ms:0;
   prev.ms=trouble?Math.max(prev.ms,elapsed):elapsed;
   if(trouble||mode||tail)schedule();changed();return prev.id;
  }
  const row={time:stamp,mono,id:++sequence,doc,trace:number(chain)?chain:0,
             parent:number(parent)?parent:0,code,ms:number(ms)?ms:0,repeat:1,values:payload};
  retain(row);
  ring[slot]=row;slot=(slot+1)%capacity;used=Math.min(used+1,capacity);
  if(diagnosticCodes.includes(code))lastDiagnostic=row.id;
  if(trouble&&(!tail||code==='MARK')){
   incident=events().slice(-32);tail=16;
  }else if(tail){incident.push(row);tail--}
  if(trouble||mode||tail||code==='END'||code==='MODE'||code==='READY'||code==='START'||level==='WARN')schedule();
  if(!draining)changed();return row.id;
 }
 function configure(m,group=''){
  if(!recording()){
   m=0;delivery++;unscheduleBatch();backlog.length=accounted=0;
  }else consumeBatch();
  mode=Number.isInteger(m)&&m>=0&&m<modes.length?m:0;
  scope=mode&&modules.includes(group)?group:'';
  clearTimeout(modeTimer);modeEpoch++;
  until=mode?now()+10*60000:0;
  extendLimit=mode===1?until+50*60000:0;
  if(mode)modeTimer=setTimeout(()=>configure(0),10*60000);
  // Disabling personal logging suppresses MODE as well. Observers still
  // need the state transition to remove their listeners immediately.
  if(!add('MODE',{mode}))changed();
 }
 function extend(){
  if(mode!==1||now()>=until||until>=extendLimit)return false;
  until=Math.min(extendLimit,until+10*60000);
  clearTimeout(modeTimer);modeTimer=setTimeout(()=>configure(0),Math.max(0,until-now()));
  add('MODE',{mode});return true;
 }
 async function clear(){
  const daily=rollups.erase();
  epoch++;clearActivity();trails.clear();releaseArchives();dirty=false;clearTimeout(timer);timer=null;
  ring=new Array(capacity);slot=used=tail=lastDiagnostic=0;incident=null;samples.clear();modeEpoch++;changed();
  if(!db){await daily;return false}
  try{const sessions=await new Promise(resolve=>{
   const tx=db.transaction('sessions','readwrite');
   tx.objectStore('sessions').clear();tx.oncomplete=()=>resolve(true);tx.onabort=tx.onerror=()=>resolve(false);
  });return (await daily)&&sessions}catch(_){return false}
 }
 // AI review never receives the journal/report object, archive, event IDs,
 // timestamps, arbitrary counters or strings. Only current-session severe
 // codes and fixed coarse buckets derived from an already bounded ring.
 const diagnosticCodes=Object.freeze(['PROCESS','JS','PROMISE','STALE','FAILED','DIFF','WRITE','WORD_FAIL','FILE_FAIL']);
 const hasDiagnostic=()=>lastDiagnostic>0&&sequence-lastDiagnostic<64;
 function diagnosticSnapshot(){
  if(!hasDiagnostic())return [];
  const grouped=new Map();
  const tail=[];
  for(let i=Math.min(used,64);i>0;i--)tail.push(ring[(slot+capacity-i)%capacity]);
  for(const e of recent(tail)){
   if(!e||!diagnosticCodes.includes(e.code))continue;
   const previous=grouped.get(e.code)||{count:0,ms:0};
   previous.count=Math.min(20,previous.count+(Number.isFinite(e.repeat)&&e.repeat>0?Math.min(20,Math.floor(e.repeat)):1));
   previous.ms=Math.max(previous.ms,Number.isFinite(e.ms)&&e.ms>0?e.ms:0);
   grouped.delete(e.code);grouped.set(e.code,previous);
  }
  return Array.from(grouped,([code,v])=>({code,count:v.count>=5?'many':v.count>=2?'few':'one',
                 latency:v.ms>=1000?'slow':v.ms>=100?'medium':'short'})).slice(-6);
 }
 const tests={'补全':'tests/completion-log.cjs','预览':'tests/live-preview-ui.cjs','输入':'tests/live-preview.cjs','排版':'tests/editor.cjs',
              '草稿':'tests/filing-ui.cjs','系统':'tests/diagnostics-ui.cjs'};
 function report(saved){
  if(!saved&&backlog.length)consumeBatch();
  const data=saved?decode(saved):{...metadata,date:now(),events:currentEvents(),incident:currentIncident(),activity:summarize(),proof:proof()};
  if(!data)throw Error('unsupported log schema');
  const issues=new Map(),table=dictionary(),axes=displayAxes();
  for(const e of [...new Map([...data.incident,...data.events].map(r=>[r.id,r])).values()]){
   const [module,fn,level,label]=table[e.code];
   if(!['WARN','ERROR','FATAL'].includes(level)&&e.code!=='MARK')continue;
   if(!issues.has(e.code))issues.set(e.code,{code:e.code,module,fn,label,count:0,first:e.time,
    test:tests[module]||null,span:e.id});
   const entry=issues.get(e.code);entry.count+=e.repeat;entry.last=e.time;
  }
  const summary=Array.from(issues.values());
  const totals=data.activity.counts.map(c=>'- '+table[c.code][3]+' · '+axes.surface[c.surface]+' · '+axes.source[c.source]+(c.reason?' · '+axes.reason[c.reason]:'')+' × '+c.n);
  const markdown=['# 工作联系函助手诊断摘要','',data.version+' · '+data.commit+' · '+data.platform+' '+data.arch,
   '','本机事件 '+data.events.length+' 条，异常与标记 '+summary.length+' 类。',
   ...summary.map(r=>'- '+r.code+' · '+r.module+' / '+r.fn+' · '+r.label+' × '+r.count+' · 事件 #'+r.span+
      (r.test?' · '+r.test:'')),'',...(totals.length?['操作统计（事件次数，限流或合并 '+data.activity.discarded+' 条明细）',...totals,'']:[]),'以上为排查线索，未自动认定根因。'].join('\n');
  return {...data,summary,markdown,metrics:saved?null:stats(),dictionary:table,axes,
          capabilities:{physicalDisplay:false,webContentMemory:false,nativeIME:false}};
 }
 globalThis.letterLog=Object.freeze({add,enabled,stats,beginActivity,operation,measure,service,get axes(){return displayAxes()},sample:(key,n)=>{if(own(rules,key)&&!own(activity,key))sample(key,n)},
  report,diagnosticSnapshot,configure,extend,get canExtend(){return mode===1&&now()<until&&until<extendLimit},
  history:rollups.read,retainDays:rollups.setDays,clear,events:currentEvents,archives,releaseArchives,modules:Object.freeze(modules),get rules(){return dictionary()},modes:Object.freeze(modes),flush,
  newDocument(){consumeBatch();doc++},trace(){return ++trace},get mode(){return mode},get scope(){return scope},
  get until(){return until},get storage(){return storage},get epoch(){return modeEpoch},
  get hasDiagnostic(){return hasDiagnostic()},
  incident:currentIncident,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)}});
 window.addEventListener('error',e=>add(e.target===window?'JS':'RESOURCE'),true);
 window.addEventListener('unhandledrejection',()=>add('PROMISE'));
 window.addEventListener('pagehide',()=>{consumeBatch();add('END');flush()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();else if(until&&now()>=until)configure(0)});
 add('START');connect();
})();
