// Loaded once after the editor. The panel is created only on demand.
;(()=>{
 const journal=globalThis.letterLog;
 if(!journal)return;
 const byId=id=>document.getElementById(id);
 const ui=()=>window.letterAppLocale?.get?.().ui||'zh-Hans-CN';
 const t=(label,values)=>window.letterAppLocale?.journalLabel?.(label,values)??
  (values?label.replace(/\{([A-Za-z]+)\}/gu,(_,k)=>String(values[k])):label);
 let showPanel;
 function open(){
  if(!showPanel)showPanel=makeViewer();
  showPanel();
 }
 byId('logButton').onclick=open;
 window.showLetterLog=open;
 journal.add('READY');
 // Only serious, new current-session codes affect a non-modal badge.
 // No model call is made by this background observer.
 const knownCodes=new Set();let badgeTimer,unseen=false;
 const logButton=byId('logButton'),normalButtonTitle=logButton.title;
 function reviewBadge(){
  badgeTimer=null;
  const wasUnseen=unseen;
  const rows=journal.diagnosticSnapshot(),codes=new Set(rows.map(r=>r.code));
  if(!codes.size){knownCodes.clear();unseen=false}
  for(const code of codes)if(!knownCodes.has(code)){knownCodes.add(code);unseen=true}
  if(unseen===wasUnseen)return;
  logButton.title=t(unseen?'有新的严重本机故障；打开诊断中心查看排查建议':normalButtonTitle);
  logButton.setAttribute('aria-label',t(unseen?'诊断日志：有新的严重故障':'诊断日志'));
  logButton.style.outline=unseen?'2px solid #b45309':'';
 }
 journal.subscribe(()=>{
  // Successful edits need neither a badge scan nor DOM mutations. Continue
  // watching a previously seen fault until it leaves the snapshot.
  if(!badgeTimer&&(knownCodes.size||journal.hasDiagnostic!==false))badgeTimer=setTimeout(reviewBadge,500);
 });
 function makeViewer(){
 const fixed=x=>x===0?'＜1':x.toFixed(2);
 const stamp=time=>new Date(time).toLocaleTimeString(ui(),{hour12:false});
 const choice=(el,label,value)=>el.add(new Option(label,value));
 const node=(tag,text,cls='')=>{const el=document.createElement(tag);el.textContent=t(text);el.className=cls;return el};
 // Translate the operation and its outcome only for the viewer. The stored
 // label, technical code and exported evidence stay in the original dictionary.
 function eventLabel(code){
  const [,name,,raw]=journal.rules[code];
  if(ui()!=='zh-Hans-CN'&&code.startsWith(name+'_')){
   const locale=window.letterAppLocale;
   const action=locale?.text?.('journal.op_'+name);
   if(action)return locale.text('journal.state_'+code.slice(name.length+1),raw,{action});
  }
  return t(raw);
 }
 const feedback=label=>{byId('logFeedback').textContent=t(label)};
 // Capture the panel's own literal labels once, before the first row or
 // saved session is rendered. Never traverse an editor, file or log value.
 let applyLabels=()=>{};
 function bindLabels(){
  if(!window.letterAppLocale?.journalLabel||!document.createTreeWalker)return;
  const labels=[],walker=document.createTreeWalker(panel,4);
  while(walker.nextNode()){
   const item=walker.currentNode,raw=item.data,source=raw.trim();
   if(!source)continue;
   const days=/^(7|30|60|90) 天$/.exec(source);
   labels.push(()=>{item.data=raw.replace(source,()=>days?t('{days} 天',{days:days[1]}):t(source))});
  }
  for(const el of panel.querySelectorAll('[title],[aria-label],[placeholder]')){
   for(const attr of ['title','aria-label','placeholder']){
    const source=el.getAttribute(attr);
    if(source)labels.push(()=>el.setAttribute(attr,t(source)));
   }
  }
  applyLabels=()=>{
   if(panel.lang===ui())return;
   panel.lang=ui();for(const apply of labels)apply();
  };
 }
 let panel,previous,unsubscribe,refreshTimer,tab='events',prior,stored=[],shown=[];
 let diagnosticEpoch=0,diagnosticPending=false,diagnosticResult='',diagnosticKey='',diagnosticLast=0,diagnosticOptIn=false,diagnosticRetryTimer=null;
 const bridge=()=>window.webkit?.messageHandlers?.letterDiagnosticAI;
 const guidance=Object.freeze({
  PROCESS:'网页进程异常退出；可能涉及进程生命周期或资源状态，尚不可定位。先另存草稿，再在合成短文中复现一次；记录是否再次出现，不主动制造崩溃。',
  JS:'脚本异常；可能是输入边界或处理逻辑异常，尚不可定位。只用合成文字重复一次相同操作，检查是否重现。',
  PROMISE:'异步任务失败；可能涉及任务完成、取消或异常处理。检查合成任务是否结束，不重复提交真实业务。',
  STALE:'预览请求与版本不一致；可能涉及输入更新和预览同步。用合成短文结束输入后重新预览，比对显示与编辑内容。',
  FAILED:'预览更新失败；原因待核实。用另建的合成短文复测预览，不修改原稿。',
  DIFF:'完整重排比对发现差异；可能涉及增量排版状态。仅用合成文稿比对增量与完整重排，勿覆盖原稿。',
  WRITE:'草稿保存失败；存储位置、写入状态待核实。先保留原稿，另存合成副本，人工确认保存是否成功。',
  WORD_FAIL:'Word 生成失败；生成阶段原因待核实。保留原稿，用合成短文导出至独立测试文件并打开复核。',
  FILE_FAIL:'原生保存失败；目标位置可写性或文件占用情况待核实。保留原稿，用合成副本尝试既有可写位置，不改系统权限。'
 });
 function diagnosticOrder(reply,rows){
  if(!reply||reply.ok!==true||Object.keys(reply).sort().join(',')!=='ok,order'||!Array.isArray(reply.order))return null;
  const expected=new Set(rows.map(r=>r.code)),order=reply.order;
  if(order.length!==expected.size||new Set(order).size!==expected.size||
     !order.every(code=>typeof code==='string'&&expected.has(code)&&Object.hasOwn(guidance,code)))return null;
  return order;
 }
 function cancelDiagnostic(){clearTimeout(diagnosticRetryTimer);diagnosticRetryTimer=null;diagnosticEpoch++;diagnosticPending=false;diagnosticResult='';try{bridge()?.postMessage({op:'cancel'}).catch(()=>{})}catch(_){}}
 function analysisRows(){return journal.diagnosticSnapshot()}
 function maybeReview(rows){
  if(!diagnosticOptIn||!bridge()||rows.length<2||diagnosticPending)return;
  const key=JSON.stringify(rows);
  if(key===diagnosticKey)return;
  const wait=60000-(Date.now()-diagnosticLast);
  if(wait>0){if(!diagnosticRetryTimer)diagnosticRetryTimer=setTimeout(()=>{diagnosticRetryTimer=null;draw()},wait+50);return;}
  clearTimeout(diagnosticRetryTimer);diagnosticRetryTimer=null;
  diagnosticKey=key;diagnosticLast=Date.now();diagnosticPending=true;diagnosticResult='';
  const ticket=++diagnosticEpoch;
  Promise.resolve().then(()=>{
   if(ticket!==diagnosticEpoch||!diagnosticOptIn||!panel.open||prior||tab!=='diagnosis')return;
   return bridge().postMessage({op:'review',events:rows});
  }).then(reply=>{
   if(ticket!==diagnosticEpoch)return;
   diagnosticPending=false;
   const order=diagnosticOrder(reply,rows);
   diagnosticResult=order?
      {order:order.join(' → ')}:'本地模型未就绪、忙碌或无法完成；固定排查建议仍可使用。';
   draw();
  },()=>{if(ticket!==diagnosticEpoch)return;diagnosticPending=false;diagnosticResult='本地模型不可用；固定排查建议仍可使用。';draw()});
 }
 const title={surface:'入口',source:'来源或阶段',reason:'原因',page:'页',paragraph:'段落',available:'剩余高度 px',need:'需要高度 px',reserve:'预留 px',
  pages:'页数',prior:'原页数',reused:'复用页',hit:'命中',miss:'未命中',bytes:'字节',count:'数量',
  revision:'模型版本',rendered:'预览版本',delay:'等待 ms',input:'输入至回调 ms',ime:'组词结束至回调 ms',
  generation:'代次',coalesced:'合并次数',mode:'模式',recovered:'恢复',heap:'JS 堆字节',cpu:'宿主 CPU ms',rss:'宿主峰值字节'};
 const details=e=>Object.entries(e.values).map(([k,v])=>t(title[k])+' '+t(journal.axes[k]?.[v]??(k==='mode'?journal.modes[v]:Number(v.toFixed(2))))).join('　');
 const levelName={TRACE:'追踪',DEBUG:'调试',INFO:'信息',NOTICE:'提示',WARN:'警告',ERROR:'错误',FATAL:'严重'};
 const table=(box,headers)=>{
  const t=node('table',''),head=t.createTHead().insertRow(),rows=t.createTBody();
  for(const h of headers)head.append(node('th',h));
  box.append(t);return rows;
 };
 const cell=(r,text,cls='')=>r.append(node('td',text,cls));
 let history=null,loading=false,historyToken=0;
 function resetHistory(){
  historyToken++;history=null;loading=false;
  byId('logDay').length=1;
 }
 async function loadHistory(){
  if(loading)return;
  loading=true;const ticket=++historyToken;
  const rows=await journal.history().catch(()=>null);
  if(ticket!==historyToken||!panel?.open)return;
  loading=false;
  if(!rows){feedback('统计尚未就绪，请重新读取。');return}
  history=rows;
  byId('logDays').value=String(rows.retention);
  const filter=byId('logDay');
  filter.length=1;
  for(const day of rows.days)choice(filter,new Date(day.date*86400000).toISOString().slice(0,10),day.date);
  draw();
 }
 function renderHistory(box){
  if(!history){box.append(node('p','正在读取本机匿名统计…'));loadHistory();return}
  const row=history.days.find(d=>String(d.date)===byId('logDay').value)||history.total;
  const add=label=>box.append(node('p',label));
  add(t(history.local?'仅本机保存':'本机存储不可用，以下仅为内存中的增量')+t('。按本机日期汇总，最多 90 天，每日 32 KiB。')+
   (row.lost?t('达到分组上限，未保留 {n} 项。',{n:row.lost}):''));
  if(!row.counts.length){add('所选日期暂无记录。');return}
  const groups=new Map();
  for(const c of row.counts){
   if(!['CP_SHOWN','CP_ACCEPT','CP_UNDO','CP_REJECT','CP_CANCEL','CP_STALE','CP_CACHE','CP_OFFER'].includes(c.code))continue;
   const key=c.surface+'/'+c.source;
   const g=groups.get(key)||Object.create(null);
   g[c.code]=(g[c.code]||0)+c.n;groups.set(key,g);
  }
  if(groups.size){
   box.append(node('h3','候选来源与操作'));
   const rows=table(box,['入口与来源','发往原生','确认显示','采纳','采纳率','撤销','拒绝','取消','过期']);
   for(const [key,g] of groups){
    const r=rows.insertRow(),[surface,source]=key.split('/');
    cell(r,t(journal.axes.surface[surface])+' · '+t(journal.axes.source[source]));
    for(const c of ['CP_OFFER','CP_SHOWN','CP_ACCEPT'])cell(r,g[c]||0);
    const taken=g.CP_ACCEPT||0,shown=g.CP_SHOWN;
    cell(r,shown&&taken<=shown?(taken*100/shown).toFixed(1)+'%':'—');
    for(const c of ['CP_UNDO','CP_REJECT','CP_CANCEL','CP_STALE'])cell(r,g[c]||0);
   }
   add('采纳率按同入口、同来源的明确采纳次数除以确认显示次数计算。撤销单列。网页按候选挂载计，原生仅在诊断开启时统计绘制回执。规则和逐字模型同时可见时各计一次，采纳按选中的来源统计。模型首批耗时与整次耗时从进程内开始计算，均不含界面绘制。跨日、关闭诊断或缺少回执时可能不完整。');
  }
  if(row.metrics.length){
   box.append(node('h3','阶段耗时'));
   const rows=table(box,['阶段','样本','P50 ≤','P95 ≤','P99 ≤']);
   for(const m of row.metrics){
    const r=rows.insertRow();cell(r,eventLabel(m.name));cell(r,m.count);
    for(const p of ['p50','p95','p99'])cell(r,m[p]+' ms');
   }
   add('长期统计按耗时区间合并，显示分位数区间上界。当前会话的精确样本见“耗时排名”。');
  }
  box.append(node('h3','事件及原因'));
  const rows=table(box,['模块','事件','入口','来源或阶段','原因','次数']);
  for(const c of row.counts){
   const r=rows.insertRow();
   cell(r,journal.rules[c.code][0]);cell(r,eventLabel(c.code));
   for(const axis of ['surface','source','reason'])cell(r,c.code.startsWith('CP_')||c[axis]?journal.axes[axis][c[axis]]:'—');
   cell(r,c.n);
  }
 }
 function selection(){
  try{return journal.report(prior)}
  catch{
   if(!prior)return null;
   prior=undefined;byId('logSession').value='0';
   feedback('所选会话已过期或不可读取。请重新选择。');
   return null;
  }
 }
 function draw(){
  if(!panel?.open)return;
  if(history&&Date.now()>=history.expires)resetHistory();
  clearTimeout(refreshTimer);refreshTimer=null;
  const current=selection()||journal.report(),box=byId('logList');
  if(!prior){
   const options=byId('logSession');
   const sessions=journal.archives();
   if(options.options.length!==sessions.length+1){
    options.length=1;stored=sessions;
    stored.forEach((s,n)=>choice(options,new Date(s.date).toLocaleString(ui())+' · v'+s.version,n+1));
   }
  }
  byId('logBuild').textContent='v'+current.version+' · '+current.platform+' · '+current.commit.slice(0,8)+' · '+t(journal.storage);
  byId('logMode').value=journal.mode;byId('logScope').value=journal.scope;
  byId('logScope').disabled=!journal.mode;
  byId('logExtend').hidden=journal.mode!==1;
  byId('logExtend').disabled=!journal.canExtend;
  const daily=tab==='daily';
  byId('logRetention').hidden=!daily;
  byId('logSession').disabled=daily;
  byId('logDays').disabled=byId('logHistoryExport').disabled=!history;
  byId('logSummary').hidden=byId('logExport').hidden=daily;
  byId('logState').textContent=journal.until?t('本次增强采集于 {time} 自动关闭',{time:stamp(journal.until)}):t('仅记录关键事件和故障，未开启详细追踪');
  byId('logMark').disabled=!!prior||daily;
  byId('logDiff').hidden=!!prior||journal.mode!==3;
  for(const b of panel.querySelectorAll('[data-logtab]'))b.setAttribute('aria-pressed',String(tab===b.dataset.logtab));
  const pos=box.scrollTop;box.replaceChildren();
  byId('logFilters').hidden=daily||tab==='profile'||tab==='issues'||tab==='diagnosis';
  byId('logAIOptions').hidden=tab!=='diagnosis'||!!prior;
  const issueCount=current.summary.reduce((s,e)=>s+e.count,0);
  byId('logTotal').textContent=t('{events} 条事件 · {alerts} 次提醒或标记',{events:current.events.length,alerts:issueCount});
  if(daily){
   byId('logTotal').textContent=t('所有会话 · 匿名合计');renderHistory(box);
  }else if(tab==='diagnosis'){
   unseen=false;logButton.title=t(normalButtonTitle);logButton.style.outline='';logButton.setAttribute('aria-label',t('诊断日志'));
   const rows=prior?[]:analysisRows();
   box.append(node('h3','智能故障诊断 · 当前会话'));
   box.append(node('p','仅使用严重事件代码与粗分档次数、耗时。不会读取文稿、路径、账号、历史日志或传给云端。固定指导不代表根因，不会自动执行。实验 AI 仅反馈已出现事件的排列，绝不显示生成文本或建议命令。'));
   if(prior)box.append(node('p','历史会话不参与智能分析，请选择当前会话。'));
   else if(!rows.length)box.append(node('p','当前没有需要分析的严重异常。'));
   else for(const row of rows)box.append(node('p',row.code+' · '+t({one:'1次',few:'2–4次',many:'≥5次'}[row.count])+' · '+t(guidance[row.code])));
   byId('logAIOptions').hidden=!!prior;byId('logAIEnable').disabled=!bridge();
   byId('logAIEnable').checked=diagnosticOptIn;byId('logAICancel').disabled=!diagnosticPending;
   if(!prior&&rows.length>=2){maybeReview(rows);byId('logAICancel').disabled=!diagnosticPending;}
   if(!bridge())box.append(node('p','此平台尚无本地 AI 接口；固定排查建议不依赖模型。'));
   else if(diagnosticPending)box.append(node('p','正在本机分析…可取消或关闭。'));
   else if(diagnosticResult&&!prior&&diagnosticKey===JSON.stringify(rows)){
    const result=typeof diagnosticResult==='string'?diagnosticResult:
     t('本地 AI 实验排查顺序（并非根因或操作建议）：')+'\n'+diagnosticResult.order;
    box.append(node('pre',result));
   }
   else if(!prior&&diagnosticOptIn&&rows.length>=2&&diagnosticKey!==JSON.stringify(rows))box.append(node('p','有新异常，等待本机分析间隔；固定建议已更新。'));
  }else if(tab==='issues'){
   box.append(node('pre',current.markdown));
  }else if(tab==='profile'){
   const values=current.metrics||[];
   if(!values.length)box.append(node('p',prior?'历史会话仅保留事件和问题现场。':'在诊断模式下可查看补全各阶段耗时。其他性能数据可在性能模式下采集。'));
   else{
    const rows=table(box,['操作','采样','合计','P50','P95','P99','最大']);
    for(const entry of values){
     const r=rows.insertRow();
     cell(r,eventLabel(entry.name));cell(r,entry.count);
     for(const k of ['total','p50','p95','p99','max'])cell(r,fixed(entry[k]));
    }
    box.append(node('p','单位为毫秒。分位数取最近 256 个样本。只有诊断模式在 10 分钟内记录逐次补全。模型选词返回序号时没有首汉字计时。含子调用的时间不能相加，帧回调时间不等于实际屏幕呈现时间。'));
   }
  }else{
   const mod=byId('logModule').value,level=byId('logLevel').value,needle=byId('logFind').value.trim().toLowerCase();
   shown=(tab==='incident'?current.incident:tab==='chains'?current.proof:current.events).filter(e=>{
    const [m,fn,l,label]=journal.rules[e.code];
    return (!mod||mod===m)&&(!level||level===l)&&(!needle||[e.code,m,t(m),fn,l,t(levelName[l]),label,eventLabel(e.code),e.id,e.trace,details(e)].join(' ').toLowerCase().includes(needle));
   }).reverse();
   if(tab==='chains')box.append(node('p','只在诊断模式下采集，保留最近、超时、故障和较慢的补全。搜索链号可查看同一次请求的阶段。'));
   if(!shown.length)box.append(node('p',tab==='incident'?'尚无匹配的故障现场。点击“记录问题”可保留前后事件。':'没有符合条件的日志。'));
   else{
    const rows=table(box,['时间','级别','模块','事件与证据','耗时']);
    for(const e of shown){
     const [m,fn,l]=journal.rules[e.code],r=rows.insertRow();
     cell(r,stamp(e.time));cell(r,levelName[l],'log'+l);cell(r,m);
     const c=r.insertCell();c.append(node('strong',eventLabel(e.code)+(e.repeat>1?' × '+e.repeat:'')));
     const key=fn&&fn!==e.code?e.code+' · '+fn:e.code;
     c.append(node('small',key+' · #'+e.id+(e.trace?' · '+t('链')+' '+e.trace:'')+(e.parent?' · '+t('上级')+' #'+e.parent:'')));
     if(Object.keys(e.values).length)c.append(node('small',details(e)));
     cell(r,e.ms?fixed(e.ms)+' ms':'—');
    }
   }
  }
  box.scrollTop=pos;
 }
 function init(){
  panel=document.createElement('dialog');panel.id='logCenter';panel.setAttribute('aria-labelledby','logHeading');
  panel.innerHTML=`<section class="logShell">
   <div class="logRow logTop"><div><h2 id="logHeading">开发者诊断中心</h2><small id="logBuild"></small></div>
    <button type="button" id="logClose" aria-label="关闭诊断中心">关闭</button></div>
   <div class="logRow logConfig"><label>采集模式 <select id="logMode"></select></label>
    <select id="logScope" aria-label="增强采集模块"><option value="">全部模块</option></select>
    <span id="logState"></span><button id="logExtend" title="本次最多一小时" hidden>延长 10 分钟</button><button id="logDiff" hidden>核对完整排版</button><button id="logMark">记录问题</button></div>
   <div class="logRow logTabs"><button data-logtab="events">运行日志</button><button data-logtab="incident">问题现场</button>
    <button data-logtab="chains">补全追踪</button><button data-logtab="daily">统计与留存</button><button data-logtab="profile">耗时排名</button><button data-logtab="issues">排查摘要</button><button data-logtab="diagnosis">智能诊断</button><span id="logTotal"></span></div>
   <div class="logRow"><select id="logSession" aria-label="会话"><option value="0">当前会话</option></select>
    <div id="logFilters" class="logRow"><select id="logModule" aria-label="筛选模块"><option value="">所有模块</option></select>
    <select id="logLevel" aria-label="筛选级别"><option value="">所有级别</option></select>
    <input type="search" id="logFind" aria-label="搜索日志" placeholder="搜索事件、来源、原因或链号" autocomplete="off"></div></div>
   <div id="logRetention" class="logRow" hidden>
    <label>统计日期 <select id="logDay"><option value="">全部日期</option></select></label>
    <label>匿名统计保留 <select id="logDays"><option value="7">7 天</option><option value="30" selected>30 天</option><option value="60">60 天</option><option value="90">90 天</option></select></label>
    <button id="logRefresh">刷新统计</button><button id="logHistoryExport">导出匿名统计</button>
   </div>
   <div id="logAIOptions" class="logRow" hidden><label><input type="checkbox" id="logAIEnable">本次会话试验本地 AI 排查顺序（沿用已选模型）</label><button id="logAICancel" type="button">取消分析</button></div>
   <div id="logList" tabindex="0"></div>
   <small id="logFeedback" role="status"></small>
   <div class="logRow logBottom"><button type="button" class="link" id="logClear">清空日志</button>
    <span>明细限本机 8 次会话、7 天。匿名统计默认 30 天。导出不含文稿。</span>
    <button id="logSummary">导出摘要</button><button id="logExport">导出诊断包</button></div>
  </section>`;
  document.body.append(panel);
  journal.modes.forEach((name,i)=>choice(byId('logMode'),name,i));
  for(const m of journal.modules)for(const id of ['logScope','logModule'])choice(byId(id),m,m);
  for(const [key,label] of Object.entries(levelName))choice(byId('logLevel'),label,key);
  bindLabels();
  byId('logExtend').onclick=()=>{
   feedback(journal.extend()?'本次诊断已延长 10 分钟。':'无法再延长本次诊断。');draw();
  };
  byId('logDay').onchange=draw;
  byId('logRefresh').onclick=()=>{resetHistory();draw()};
  byId('logDays').onchange=async e=>{
   if(!history)return;
   const next=Number(e.target.value);
   if(next<history.retention&&!confirm(t('缩短期限会清除早于新期限的匿名统计，是否继续？'))){
    e.target.value=String(history.retention);return;
   }
   const ticket=historyToken;
   const ok=await journal.retainDays(next);
   if(ticket!==historyToken||!panel.open)return;
   feedback(ok?'匿名统计期限已更新。':'无法确认保存，已保留原设置。');
   resetHistory();draw();
  };
  byId('logHistoryExport').onclick=()=>{
   if(!history)return;
   const chosen=byId('logDay').value;
   const day=history.days.find(d=>String(d.date)===chosen);
   if((chosen&&!day)||Date.now()>=history.expires){
    feedback('日期范围已变化，请刷新统计后重新选择。');
    resetHistory();draw();return;
   }
   download(new Blob([JSON.stringify({version:1,days:day?[day]:history.days,axes:journal.axes,dictionary:journal.rules},null,2)],
    {type:'application/json'}),'本机匿名统计.json');
  };
  const set=()=>{
   const m=Number(byId('logMode').value);
   journal.configure(m,byId('logScope').value);
   feedback(m?'关闭面板后复现问题，10 分钟后自动关闭。诊断模式可手动延长至一小时。':'已恢复正常采集。');
   draw();
  };
  byId('logMode').onchange=byId('logScope').onchange=set;
  byId('logSession').onchange=e=>{cancelDiagnostic();prior=stored[+e.target.value-1];draw()};
  for(const id of ['logModule','logLevel','logFind'])byId(id).oninput=draw;
  byId('logAIEnable').onchange=e=>{diagnosticOptIn=e.target.checked;if(!diagnosticOptIn)cancelDiagnostic();else{diagnosticKey='';diagnosticLast=0;}draw()};
  byId('logAICancel').onclick=()=>{cancelDiagnostic();diagnosticResult='已取消本次分析；固定排查建议仍可使用。';draw()};
  for(const b of panel.querySelectorAll('[data-logtab]'))b.onclick=()=>{if(b.dataset.logtab!=='diagnosis')cancelDiagnostic();if(tab==='daily')resetHistory();tab=b.dataset.logtab;draw()};
  byId('logMark').onclick=()=>{if(tab==='diagnosis')cancelDiagnostic();journal.add('MARK');tab='incident';feedback('已保留最近现场，继续记录接下来的 16 条事件。');draw()};
  byId('logDiff').onclick=()=>{
   if(projectUI?.active||document.body.classList.contains('reading')||document.fonts.status==='loading'||usingOriginals){
    feedback('请在字体加载完成后的工作联系函填写页核对。');return;
   }
   previewSync.flush();const original=$('sheets').innerHTML;
   resetMetrics();render();
   const equal=$('sheets').innerHTML===original;
   journal.add(equal?'CHECK':'DIFF',{pages:$('sheets').childElementCount});
   feedback(equal?'当前预览与完整重排的页面结构一致。':'发现排版差异，已显示完整重排结果。');draw();
  };
  byId('logClear').onclick=async()=>{
   if(!confirm(t('清空本机诊断日志、问题现场和匿名统计？文稿与台账将保留。')))return;
   cancelDiagnostic();diagnosticKey='';diagnosticLast=0;knownCodes.clear();unseen=false;prior=undefined;stored=[];byId('logSession').value='0';
   resetHistory();const ok=await journal.clear();reviewBadge();
   feedback(ok?'日志已清空。':'已清空本次内存，未能确认本机存储已清空。');draw();
  };
  byId('logSummary').onclick=()=>{
   const current=selection();if(!current){draw();return}
   download(new Blob([current.markdown],{type:'text/plain;charset=utf-8'}),'诊断摘要.txt');
  };
  byId('logExport').onclick=()=>{
   const current=selection();if(!current){draw();return}
   download(new Blob([JSON.stringify(current,null,2)],{type:'application/json'}),'诊断报告.json');
  };
  // A native dialog queues its close event. Another field or a reopened
  // viewer may already own focus by the time the event is delivered.
  panel.addEventListener('close',()=>{if(!panel.open&&unsubscribe)releaseView(true)});
  byId('logClose').onclick=()=>panel.close();
 }
 function releaseView(restoreFocus){
  const target=previous;previous=null;
  cancelDiagnostic();unsubscribe();unsubscribe=null;clearTimeout(refreshTimer);refreshTimer=null;
  resetHistory();journal.releaseArchives();stored=[];prior=undefined;
  byId('logSession').length=1;byId('logSession').value='0';byId('logFind').value='';byId('logFeedback').textContent='';byId('logList').replaceChildren();shown=[];
  const active=document.activeElement;
  if(restoreFocus&&target?.isConnected&&(!active||active===document.body||panel.contains(active)))target.focus({preventScroll:true});
 }
 function show(){
  if(!panel)init();
  if(panel.open)return;
  if(unsubscribe)releaseView(false);
  applyLabels();
  previous=document.activeElement;
  if(panel.showModal)panel.showModal();
  else{
   panel.setAttribute('open','');
   panel.close=()=>{panel.removeAttribute('open');panel.dispatchEvent(new Event('close'))};
  }
  unsubscribe=journal.subscribe(()=>{if(!refreshTimer)refreshTimer=setTimeout(draw,250)});
  draw();
 }
 window.addEventListener('keydown',e=>{
  if(!panel?.open||e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();panel.close()}
  if((e.ctrlKey||e.metaKey)&&'psuebfk'.includes(e.key.toLowerCase()))e.preventDefault();
  e.stopImmediatePropagation();
 },true);
 return show;
 }
})();
