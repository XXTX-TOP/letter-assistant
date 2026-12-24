// Loaded once after the editor. The panel is created only on demand.
;(()=>{
 const journal=globalThis.letterLog;
 if(!journal)return;
 const byId=id=>document.getElementById(id);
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
  const rows=journal.diagnosticSnapshot(),codes=new Set(rows.map(r=>r.code));
  if(!codes.size){knownCodes.clear();unseen=false}
  for(const code of codes)if(!knownCodes.has(code)){knownCodes.add(code);unseen=true}
  logButton.title=unseen?'有新的严重本机故障；打开诊断中心查看排查建议':normalButtonTitle;
  logButton.setAttribute('aria-label',unseen?'诊断日志：有新的严重故障':'诊断日志');
  logButton.style.outline=unseen?'2px solid #b45309':'';
 }
 journal.subscribe(()=>{if(!badgeTimer)badgeTimer=setTimeout(reviewBadge,500)});
 function makeViewer(){
 const fixed=x=>x===0?'＜1':x.toFixed(2);
 const stamp=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false});
 const choice=(el,label,value)=>el.add(new Option(label,value));
 const node=(tag,text,cls='')=>{const el=document.createElement(tag);el.textContent=text;el.className=cls;return el};
 let panel,previous,unsubscribe,refreshTimer,tab='events',prior,stored=[],shown=[];
 let diagnosticEpoch=0,diagnosticPending=false,diagnosticResult='',diagnosticKey='',diagnosticLast=0,diagnosticOptIn=false,diagnosticRetryTimer=null;
 const bridge=()=>window.webkit?.messageHandlers?.letterDiagnosticAI;
 const guidance=Object.freeze({PROCESS:'网页进程异常退出；先另存草稿，再尝试正常重启并复现。',JS:'脚本异常；记录当时操作并尝试相同步骤，勿直接认定根因。',PROMISE:'异步任务失败；核对刚触发操作是否完成。',STALE:'预览请求与版本不一致；确认输入结束后重新预览。',FAILED:'预览失败；另存草稿，再测试简短合成文字。',DIFF:'增量排版和完整重排有差异；保留完整重排结果并复核。',WRITE:'草稿保存失败；请先另存副本，核对本机存储状态。',WORD_FAIL:'Word 生成失败；先另存草稿，用合成短文复测。',FILE_FAIL:'原生保存失败；选择可写位置另存副本。'});
 function cancelDiagnostic(){clearTimeout(diagnosticRetryTimer);diagnosticRetryTimer=null;diagnosticEpoch++;diagnosticPending=false;diagnosticResult='';try{bridge()?.postMessage({op:'cancel'}).catch(()=>{})}catch(_){}}
 function analysisRows(){return journal.diagnosticSnapshot()}
 function maybeReview(rows){
  if(!diagnosticOptIn||!bridge()||!rows.length||diagnosticPending)return;
  const key=JSON.stringify(rows);
  if(key===diagnosticKey)return;
  const wait=60000-(Date.now()-diagnosticLast);
  if(wait>0){if(!diagnosticRetryTimer)diagnosticRetryTimer=setTimeout(()=>{diagnosticRetryTimer=null;draw()},wait+50);return;}
  clearTimeout(diagnosticRetryTimer);diagnosticRetryTimer=null;
  diagnosticKey=key;diagnosticLast=Date.now();diagnosticPending=true;diagnosticResult='';
  const ticket=++diagnosticEpoch;
  Promise.resolve().then(()=>bridge().postMessage({op:'review',events:rows})).then(reply=>{
   if(ticket!==diagnosticEpoch)return;
   diagnosticPending=false;
   diagnosticResult=reply?.ok===true&&typeof reply.text==='string'&&reply.text.length<=1600?
      '本地 AI 推断（待人工验证）：\\n'+reply.text:'本地模型未就绪、忙碌或无法完成；以下固定排查建议仍可使用。';
   draw();
  },()=>{if(ticket!==diagnosticEpoch)return;diagnosticPending=false;diagnosticResult='本地模型不可用；固定排查建议仍可使用。';draw()});
 }
 const title={page:'页',paragraph:'段落',available:'剩余高度 px',need:'需要高度 px',reserve:'预留 px',
  pages:'页数',prior:'原页数',reused:'复用页',hit:'命中',miss:'未命中',bytes:'字节',count:'数量',
  revision:'模型版本',rendered:'预览版本',delay:'等待 ms',input:'输入至回调 ms',ime:'组词结束至回调 ms',
  generation:'代次',coalesced:'合并次数',mode:'模式',recovered:'恢复',heap:'JS 堆字节',cpu:'宿主 CPU ms',rss:'宿主峰值字节'};
 const details=e=>Object.entries(e.values).map(([k,v])=>title[k]+' '+(k==='mode'?journal.modes[v]:Number(v.toFixed(2)))).join('　');
 const levelName={TRACE:'追踪',DEBUG:'调试',INFO:'信息',NOTICE:'提示',WARN:'警告',ERROR:'错误',FATAL:'严重'};
 const table=(box,headers)=>{
  const t=node('table',''),head=t.createTHead().insertRow(),rows=t.createTBody();
  for(const h of headers)head.append(node('th',h));
  box.append(t);return rows;
 };
 const cell=(r,text,cls='')=>r.append(node('td',text,cls));
 function draw(){
  if(!panel?.open)return;
  clearTimeout(refreshTimer);refreshTimer=null;
  const current=journal.report(prior),box=byId('logList');
  if(!prior){
   const options=byId('logSession');
   const sessions=journal.archives();
   if(options.options.length!==sessions.length+1){
    options.length=1;stored=sessions;
    stored.forEach((s,n)=>choice(options,new Date(s.date).toLocaleString('zh-CN')+' · v'+s.version,n+1));
   }
  }
  byId('logBuild').textContent='v'+current.version+' · '+current.platform+' · '+current.commit.slice(0,8)+' · '+journal.storage;
  byId('logMode').value=journal.mode;byId('logScope').value=journal.scope;
  byId('logScope').disabled=!journal.mode;
  byId('logState').textContent=journal.until?'本次增强采集于 '+stamp(journal.until)+' 自动关闭':'仅记录关键事件和故障，未开启详细追踪';
  byId('logMark').disabled=!!prior;
  byId('logDiff').hidden=!!prior||journal.mode!==3;
  for(const b of panel.querySelectorAll('[data-logtab]'))b.setAttribute('aria-pressed',String(tab===b.dataset.logtab));
  const pos=box.scrollTop;box.replaceChildren();
  byId('logFilters').hidden=tab==='profile'||tab==='issues'||tab==='diagnosis';
  byId('logAIOptions').hidden=tab!=='diagnosis'||!!prior;
  const issueCount=current.summary.reduce((s,e)=>s+e.count,0);
  byId('logTotal').textContent=current.events.length+' 条事件 · '+issueCount+' 次提醒或标记';
  if(tab==='diagnosis'){
   unseen=false;logButton.title=normalButtonTitle;logButton.style.outline='';logButton.setAttribute('aria-label','诊断日志');
   const rows=prior?[]:analysisRows();
   box.append(node('h3','智能故障诊断 · 当前会话'));
   box.append(node('p','仅使用严重事件代码与粗分档次数、耗时。不会读取文稿、路径、账号、历史日志或传给云端。建议不代表根因，不会自动执行。'));
   if(prior)box.append(node('p','历史会话不参与智能分析，请选择当前会话。'));
   else if(!rows.length)box.append(node('p','当前没有需要分析的严重异常。'));
   else for(const row of rows)box.append(node('p',row.code+' · '+({one:'1次',few:'2–4次',many:'≥5次'}[row.count])+' · '+guidance[row.code]));
   byId('logAIOptions').hidden=!!prior;byId('logAIEnable').disabled=!bridge();
   byId('logAIEnable').checked=diagnosticOptIn;byId('logAICancel').disabled=!diagnosticPending;
   if(!prior&&rows.length){maybeReview(rows);byId('logAICancel').disabled=!diagnosticPending;}
   if(!bridge())box.append(node('p','此平台尚无本地 AI 接口；固定排查建议不依赖模型。'));
   else if(diagnosticPending)box.append(node('p','正在本机分析…可取消或关闭。'));
   else if(diagnosticResult&&!prior&&diagnosticKey===JSON.stringify(rows))box.append(node('pre',diagnosticResult));
   else if(!prior&&diagnosticOptIn&&rows.length&&diagnosticKey!==JSON.stringify(rows))box.append(node('p','有新异常，等待本机分析间隔；固定建议已更新。'));
  }else if(tab==='issues'){
   box.append(node('pre',current.markdown));
  }else if(tab==='profile'){
   const values=current.metrics||[];
   if(!values.length)box.append(node('p',prior?'历史会话仅保留事件和问题现场。':'选择性能模式，关闭面板后在正文中编辑，再回到这里查看耗时。'));
   else{
    const rows=table(box,['操作','采样','合计','P50','P95','P99','最大']);
    for(const entry of values){
     const r=rows.insertRow();
     cell(r,journal.rules[entry.name][1]);cell(r,entry.count);
     for(const k of ['total','p50','p95','p99','max'])cell(r,fixed(entry[k]));
    }
    box.append(node('p','单位为毫秒。分位数取最近 256 个样本。含子调用的时间不能相加，帧回调时间不等于实际屏幕呈现时间。'));
   }
  }else{
   const mod=byId('logModule').value,level=byId('logLevel').value,needle=byId('logFind').value.trim().toLowerCase();
   shown=(tab==='incident'?current.incident:current.events).filter(e=>{
    const [m,fn,l,label]=journal.rules[e.code];
    return (!mod||mod===m)&&(!level||level===l)&&(!needle||[e.code,m,fn,l,label].join(' ').toLowerCase().includes(needle));
   }).reverse();
   if(!shown.length)box.append(node('p',tab==='incident'?'尚无匹配的故障现场。点击“记录问题”可保留前后事件。':'没有符合条件的日志。'));
   else{
    const rows=table(box,['时间','级别','模块','事件与证据','耗时']);
    for(const e of shown){
     const [m,fn,l,label]=journal.rules[e.code],r=rows.insertRow();
     cell(r,stamp(e.time));cell(r,levelName[l],'log'+l);cell(r,m);
     const c=r.insertCell();c.append(node('strong',label+(e.repeat>1?' × '+e.repeat:'')));
     c.append(node('small',e.code+' · '+fn+' · #'+e.id+(e.trace?' · 链 '+e.trace:'')+(e.parent?' · 上级 #'+e.parent:'')));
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
    <span id="logState"></span><button id="logDiff" hidden>核对完整排版</button><button id="logMark">记录问题</button></div>
   <div class="logRow logTabs"><button data-logtab="events">运行日志</button><button data-logtab="incident">问题现场</button>
    <button data-logtab="profile">耗时排名</button><button data-logtab="issues">排查摘要</button><button data-logtab="diagnosis">智能诊断</button><span id="logTotal"></span></div>
   <div class="logRow"><select id="logSession" aria-label="会话"><option value="0">当前会话</option></select>
    <div id="logFilters" class="logRow"><select id="logModule" aria-label="筛选模块"><option value="">所有模块</option></select>
    <select id="logLevel" aria-label="筛选级别"><option value="">所有级别</option></select>
    <input type="search" id="logFind" aria-label="搜索日志" placeholder="搜索事件、函数或编号" autocomplete="off"></div></div>
   <div id="logAIOptions" class="logRow" hidden><label><input type="checkbox" id="logAIEnable">本次会话启用本地 AI 分析（沿用已选模型）</label><button id="logAICancel" type="button">取消分析</button></div>
   <div id="logList" tabindex="0"></div>
   <small id="logFeedback" role="status"></small>
   <div class="logRow logBottom"><button type="button" class="link" id="logClear">清空日志</button>
    <span>只存本机，最多 8 个会话，保留 7 天。导出当前所选会话，不含文稿。</span>
    <button id="logSummary">导出摘要</button><button id="logExport">导出诊断包</button></div>
  </section>`;
  document.body.append(panel);
  journal.modes.forEach((name,i)=>choice(byId('logMode'),name,i));
  for(const m of journal.modules)for(const id of ['logScope','logModule'])choice(byId(id),m,m);
  for(const [key,label] of Object.entries(levelName))choice(byId('logLevel'),label,key);
  const set=()=>{
   const m=Number(byId('logMode').value);
   journal.configure(m,byId('logScope').value);
   byId('logFeedback').textContent=m?'关闭面板后复现问题，增强采集最长 10 分钟。':'已恢复正常采集。';
   draw();
  };
  byId('logMode').onchange=byId('logScope').onchange=set;
  byId('logSession').onchange=e=>{cancelDiagnostic();prior=stored[+e.target.value-1];draw()};
  for(const id of ['logModule','logLevel','logFind'])byId(id).oninput=draw;
  byId('logAIEnable').onchange=e=>{diagnosticOptIn=e.target.checked;if(!diagnosticOptIn)cancelDiagnostic();else{diagnosticKey='';diagnosticLast=0;}draw()};
  byId('logAICancel').onclick=()=>{cancelDiagnostic();diagnosticResult='已取消本次分析；固定排查建议仍可使用。';draw()};
  for(const b of panel.querySelectorAll('[data-logtab]'))b.onclick=()=>{if(b.dataset.logtab!=='diagnosis')cancelDiagnostic();tab=b.dataset.logtab;draw()};
  byId('logMark').onclick=()=>{journal.add('MARK');tab='incident';byId('logFeedback').textContent='已保留最近现场，继续记录接下来的 16 条事件。';draw()};
  byId('logDiff').onclick=()=>{
   if(projectUI?.active||document.body.classList.contains('reading')||document.fonts.status==='loading'||usingOriginals){
    byId('logFeedback').textContent='请在字体加载完成后的工作联系函填写页核对。';return;
   }
   previewSync.flush();const original=$('sheets').innerHTML;
   resetMetrics();render();
   const equal=$('sheets').innerHTML===original;
   journal.add(equal?'CHECK':'DIFF',{pages:$('sheets').childElementCount});
   byId('logFeedback').textContent=equal?'当前预览与完整重排的页面结构一致。':'发现排版差异，已显示完整重排结果。';draw();
  };
  byId('logClear').onclick=async()=>{
   if(!confirm('清空本机诊断日志和问题现场？文稿与台账将保留。'))return;
   cancelDiagnostic();diagnosticKey='';diagnosticLast=0;knownCodes.clear();unseen=false;prior=undefined;stored=[];byId('logSession').value='0';
   const ok=await journal.clear();reviewBadge();
   byId('logFeedback').textContent=ok?'日志已清空。':'已清空本次内存，未能确认本机存储已清空。';draw();
  };
  byId('logSummary').onclick=()=>download(new Blob([journal.report(prior).markdown],{type:'text/plain;charset=utf-8'}),'诊断摘要.txt');
  byId('logExport').onclick=()=>download(new Blob([JSON.stringify(journal.report(prior),null,2)],{type:'application/json'}),'诊断报告.json');
  panel.addEventListener('close',()=>{
   cancelDiagnostic();unsubscribe?.();clearTimeout(refreshTimer);refreshTimer=null;
   journal.releaseArchives();stored=[];prior=undefined;
   byId('logSession').length=1;byId('logSession').value='0';byId('logFind').value='';byId('logFeedback').textContent='';byId('logList').replaceChildren();shown=[];
   if(previous?.isConnected)previous.focus({preventScroll:true});previous=null;
  });
  byId('logClose').onclick=()=>panel.close();
 }
 function show(){
  if(!panel)init();
  if(panel.open)return;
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
