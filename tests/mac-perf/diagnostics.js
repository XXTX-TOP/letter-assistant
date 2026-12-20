// Included only by --macos --diagnostics. A fresh bounded session has no disk
// storage. No input strings, names, clipboard, user agent, files or raw events.
;(()=>{
 const limit=512, clock=()=>performance.now();
 const pool=()=>({values:new Float64Array(limit),count:0});
 const add=(p,n)=>{if(Number.isFinite(n)&&n>=0)p.values[p.count++%limit]=n};
 function stats(p){
  const n=Math.min(p.count,limit);
  if(!n)return null;
  const a=p.values.slice(0,n).sort();
  const pick=q=>+a[Math.ceil(n*q)-1].toFixed(3);
  return {n,p50:pick(.5),p95:pick(.95),p99:pick(.99),max:pick(1)};
 }
 const modelRevision=()=>projectUI?.active?projectUI.stamp:revision;
 const supported=window.PerformanceObserver?.supportedEntryTypes?.includes('longtask')||false;
 let times,counts,started,stamp,inputStart,composition,sequence,pending,displayed,lastFrame,scheduled;
 const observer=supported?new PerformanceObserver(list=>{
  for(const row of list.getEntries())if(row.startTime>=started)add(times.longTask,row.duration);
 }):null;
 observer?.observe({entryTypes:['longtask']});
 function reset(){
  started=clock();stamp=modelRevision();sequence=0;displayed=0;
  counts={coalesced:0,cancelled:0,mismatches:0,heightHits:0,heightMisses:0,mutations:0,
          slowRender:0,scrollGaps:0,renderFailures:0};
  times={input:pool(),render:pool(),inputToDOM:pool(),compositionToDOM:pool(),scrollFrame:pool(),longTask:pool()};
  pending=null;inputStart=null;composition=null;lastFrame=0;
 }
 reset();
 const editor=e=>e.target.closest?.('#entry,#docEditor');
 document.addEventListener('input',e=>{if(editor(e))inputStart=clock()},true);
 document.addEventListener('compositionend',e=>{if(editor(e))composition=clock()},true);
 document.addEventListener('input',e=>{
  if(editor(e)&&inputStart!=null){add(times.input,clock()-inputStart);inputStart=null}
 });
 new MutationObserver(rows=>{counts.mutations+=rows.length}).observe($('sheets'),
     {attributes:true,childList:true,characterData:true,subtree:true});
 const height=letterHeight;
 letterHeight=function(measure,known,prior,s){
  const key=s.startsWith('<div data-offset=')?s.slice(s.indexOf('class=')):s;
  if(known.has(key)||heights.has(key)||bodyPlan?.base.has(key)||prior?.recent?.has(key))counts.heightHits++;
  else counts.heightMisses++;
  return height(measure,known,prior,s);
 };
 const request=previewSync.request;
 previewSync.request=function(paint,target){
  if(pending)counts.coalesced++;
  const ticket=pending={sequence:++sequence,revision:modelRevision(),start:inputStart??clock(),composition};
  composition=null;
  request(arg=>{
   if(ticket!==pending){paint(arg);return}
   pending=null;
   const t=clock();
   try{paint(arg)}catch(error){counts.renderFailures++;throw error}
   const end=clock(),duration=end-t;
   add(times.render,duration);
   if(duration>4)counts.slowRender++;
   if(ticket.revision!==modelRevision()||ticket.sequence!==sequence)counts.mismatches++;
   // This is a callback return, never call it a display timestamp.
   displayed=ticket.sequence;stamp=ticket.revision;
   add(times.inputToDOM,end-ticket.start);
   if(ticket.composition!=null&&ticket.start-ticket.composition<100)add(times.compositionToDOM,end-ticket.composition);
  },target);
 };
 for(const name of ['reset','cancel']){
  const original=previewSync[name];
  previewSync[name]=(...args)=>{
   if(pending)counts.cancelled++;
   pending=null;composition=null;
   if(name==='reset'){stamp=modelRevision();displayed=sequence}
   return original(...args);
  };
 }
 $('desk').addEventListener('scroll',()=>{
  if(scheduled)return;
  scheduled=requestAnimationFrame(t=>{
   scheduled=0;
   if(lastFrame&&t>lastFrame&&t-lastFrame<250){
    add(times.scrollFrame,t-lastFrame);
    if(t-lastFrame>33.33)counts.scrollGaps++;
   }
   lastFrame=t;
  });
 },{passive:true});
 function snapshot(){
  const n=counts.heightHits+counts.heightMisses;
  return {schema:1,window:limit,elapsedMs:Math.round(clock()-started),
   counts:{...counts},modelRevision:modelRevision(),renderedRevision:stamp,
   requests:sequence,completedSequence:displayed,pending:!!pending,
   measurements:Object.fromEntries(Object.entries(times).map(([k,p])=>[k,stats(p)])),
   heightHitRate:n?counts.heightHits/n:null,longTasksSupported:supported,
   jsHeapBytes:performance.memory?.usedJSHeapSize??null,
   hostRssBytes:null,webProcessRssBytes:null,physicalDisplayMs:null};
 }
 const pane=document.createElement('details');
 pane.id='letterDiagnostics';
 pane.style.cssText='position:fixed;right:14px;bottom:45px;z-index:5000;background:Canvas;color:CanvasText;border:1px solid GrayText;border-radius:8px;padding:10px;max-width:340px;font:13px system-ui;line-height:1.7';
 const title=document.createElement('summary');title.textContent='性能诊断 · 调试版';
 const body=document.createElement('div');body.style.whiteSpace='pre-line';
 pane.append(title,body);
 const refresh=()=>{
  const s=snapshot(),t=s.measurements,ms=x=>x?x.p95+' ms':'待采集';
  body.textContent='输入 P95  '+ms(t.input)+'\n排版 P95  '+ms(t.render)+'\n输入至预览更新 P95  '+ms(t.inputToDOM)+
    '\n中文确认至更新 P95  '+ms(t.compositionToDOM)+'\n滚动帧间隔 P95  '+ms(t.scrollFrame)+
    '\n排版超过 4 ms  '+s.counts.slowRender+' 次\n段高命中  '+(s.heightHitRate==null?'待采集':Math.round(s.heightHitRate*100)+'%')+
    '\n已合并  '+s.counts.coalesced+' 次　取消  '+s.counts.cancelled+' 次\n预览请求  '+s.completedSequence+' / '+s.requests+
    '\n最近 512 次，预览计至回调结束。';
 };
 pane.ontoggle=()=>{if(pane.open)refresh()};
 function action(label,fn){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;pane.append(b);
 }
 action('刷新',refresh);action('清空',()=>{reset();refresh()});
 action('导出匿名报告',()=>download(new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}),'performance.json'));
 document.body.append(pane);
 window.letterDiagnostics=Object.freeze({snapshot,reset});
})();
