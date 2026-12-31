// Build this secondary workspace only when opened. Never interpolate
// imported text, filenames or journal fields into HTML.
const dispatchHub=(()=>{
 const R=dispatchRules,archive=filing;
 let pane,body,list,detail,summary,note,rows=[],filtered=[],selected='',section='all',requestToken=0,editing=false,focusBefore;
 let index=R.catalog([]),pager,currentPage=0,viewing=null;
 const sqlMeta=filingSQLite.create({send:filingSQLite.native(),normalize:R.projectKey,numberKey:R.numberKey});
 const keyFor=mode=>mode==='number'?R.numberKey:R.projectKey;
 let advancedToken=0,advancedPending=false,advancedResult=null,metadataDirty=false,metadataEnabled=false,exporting=false;
 function syncActions(){
  $('archiveBackup').disabled=advancedPending||metadataDirty;
  $('archiveExport').disabled=advancedPending||metadataDirty||exporting;
 }
 function cancelAdvanced(clearIndex=false){
  advancedToken++;advancedPending=false;
  // A refresh or period change cancels work, not the user's exact-number filter.
  if(clearIndex||advancedResult?.search!==$('archiveSearch').value)advancedResult=null;
  if(clearIndex&&metadataEnabled){metadataEnabled=false;sqlMeta.clear()}
  syncActions();
 }
 function installRows(found,result=null){
  rows=found;index=R.catalog(found);
  if(!result&&advancedResult){
   const {search,mode}=advancedResult;
   result={search,mode,ids:new Set(filingSQLite.fallback(found,search,keyFor(mode),mode)),source:'js'};
  }
  advancedResult=result;
  const kind=$('archiveKind'),prior=kind.value;
  options(kind,[['','全部文种'],...new Set(rows.map(r=>r.kind))]);
  if(prior&&rows.some(r=>r.kind===prior))kind.value=prior;
  options($('archiveSenders'),[...new Set(rows.map(r=>r.sender).filter(Boolean))]);
  options($('archiveProjects'),[...new Set(rows.map(r=>r.project).filter(Boolean))]);
  metadataDirty=false;syncActions();
 }
 async function advancedSearch(mode){
  if(!sqlMeta.available()||pane.hidden||!discard())return;
  if(!metadataEnabled){
   if(!confirm('在本机内存 SQLite 中使用标题、完整文号、项目、收发单位和日期搜索？元数据可能含敏感信息。不读取正文或附件，不落盘、新建索引仅在本窗口有效。关闭台账时清除。'))return;
   archive.watchMetadata();metadataEnabled=true;
  }
  requestToken++;cancelAdvanced(false);advancedPending=true;syncActions();
  const token=advancedToken,epoch=archive.metadataEpoch,search=$('archiveSearch').value;
  const snapshot=fields.map(k=>$('archive'+k).value),scope=section;
  const live=()=>token===advancedToken&&!pane.hidden&&!editing&&epoch===archive.metadataEpoch&&scope===section&&fields.every((k,i)=>snapshot[i]===$('archive'+k).value);
  message('正在核对最新台账并执行本机高级搜索…');
  try{
   await archive.flush();const found=await archive.summary();if(!live())return;
   const result=await sqlMeta.run(found,search,live,mode);if(!live()||!result)return;
   const latest=await archive.summary();if(!live())return;
   const same=filingSQLite.recheck(found,latest,result.projection,keyFor(mode));
   if(!same){await sqlMeta.clear();if(!live())return}
   const ids=same?result.ids:filingSQLite.fallback(latest,search,keyFor(mode),mode);
   installRows(latest,{ids:new Set(ids),source:same?result.source:'js',mode,search});
   selected='';render(true,true);
  }catch(_){if(live()){
   metadataDirty=true;cancelAdvanced(false);sqlMeta.clear();
   message('未能核对最新台账，请刷新并重新查询后再导出。',true);
  }}
  finally{if(token===advancedToken){advancedPending=false;syncActions()}}
 }
 let period='',viewDay='',rollover;
 const pageSize=60,lastFilter={};
 const fields=['Search','Kind','Project','Room','Sender','State','By','From','To'];
 function el(tag,cls='',text){
  const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;
 }
 function message(s,error=false){note.textContent=s;note.classList.toggle('error',error)}
 const fail=error=>message(error?.message&&/[\u3400-\u9fff]/.test(error.message)?error.message:'本机档案不可用，请检查窗口权限和存储空间。文件仍可单独保存。',true);
 const control=(label,fn,css='link',id)=>{
  const b=el('button',css,label);b.type='button';b.onclick=async()=>{
   if(b.disabled)return;
   b.disabled=true;try{await fn()}catch(e){fail(e)}finally{b.disabled=false}
  };
  if(id)b.id=id;return b;
 };
 const warning=text=>el('div','archiveWarn',text);
 function options(select,items){
  select.replaceChildren(...items.map(row=>typeof row==='string'?new Option(row,row):new Option(row[1],row[0])));
 }
 const stamp=s=>(s||'').replace('T',' ');
 function build(){
  pane=el('div');pane.id='dispatchDialog';pane.hidden=true;
  pane.innerHTML=`<section class="archivePane" role="dialog" aria-modal="true" aria-labelledby="archiveHeading">
   <div class="archiveTitle"><h2 id="archiveHeading">发文台账</h2>
   <button type="button" id="archiveReload" class="link">刷新</button>
   <button type="button" id="archiveManual">补录历史文书</button>
   <button type="button" id="archiveExport">导出筛选结果</button>
   <button type="button" id="archiveBackup">备份与同步</button>
   <button type="button" id="archiveSemantic">导入语义检索结果（实验）</button><button type="button" id="archiveClose" class="link">关闭</button></div>
   <nav class="archiveActions" aria-label="台账视图">
   <button data-scope="all">全部成品</button><button data-scope="letters">工作联系函</button>
   <button data-scope="notice">通知与公告</button><button data-scope="rect">装修整改</button>
   <button data-scope="today">今日跟进</button><button data-scope="pending">待跟进</button><button data-scope="late">逾期</button></nav>
   <div class="archiveFilters">
    <input id="archiveSearch" type="search" aria-label="搜索项目、标题、编号、单位" placeholder="搜索项目、标题、编号、单位">
    <select id="archiveKind" aria-label="文种"></select>
    <input id="archiveProject" aria-label="项目" placeholder="项目全名" list="archiveProjects" title="按项目全名筛选。查找项目名称中的部分文字，请使用左侧搜索框。"><datalist id="archiveProjects"></datalist>
    <input id="archiveRoom" aria-label="房号" placeholder="房号或楼栋" title="输入完整房号如 5-704，输入 5栋 查整栋，模糊匹配请用关键词搜索">
    <input id="archiveSender" placeholder="发出经办人" aria-label="发出经办人（全名）" title="按登记发出时的经办人全名筛选" list="archiveSenders"><datalist id="archiveSenders"></datalist>
    <select id="archiveState" aria-label="状态"></select>
    <select id="archiveBy" aria-label="时间口径"><option value="created">归档时间</option><option value="dispatch">发出时间</option><option value="due">跟进期限</option></select>
    <input id="archiveFrom" type="date" aria-label="开始日期"><input id="archiveTo" type="date" aria-label="结束日期">
    <button type="button" class="link" id="archiveClear">清除</button>
   </div>
   <div class="archiveAdvanced" id="archiveAdvanced" hidden><button type="button" id="archiveMetaSearch">本机元数据查询（实验）</button><button type="button" id="archiveExactNumber">精确完整文号查询（实验）</button></div>
   <div id="archiveFailures" hidden></div><div class="archiveSummary" aria-live="polite"></div>
   <div class="archiveBody">
    <div class="archiveColumn">
     <nav id="archivePages" aria-label="清单翻页" hidden></nav>
     <section class="archiveList" aria-label="成品清单"></section>
    </div>
    <section class="archiveDetail" aria-label="版本与操作记录"></section>
   </div>
   <p class="archiveNote" role="status"></p>
  </section>`;
  document.body.appendChild(pane);
  pager=$('archivePages');body=pane.querySelector('.archiveBody');list=pane.querySelector('.archiveList');detail=pane.querySelector('.archiveDetail');
  note=pane.querySelector('.archiveNote');summary=pane.querySelector('.archiveSummary');
  options($('archiveState'),[['','全部状态'],'未发出','有发出记录','有签收记录','未登记签收','有回复记录','未登记回复','已发出','已送达','已签收','已回复','待跟进','逾期',
   '待复查','待返修','返修中','复查通过','已销项','已复发','已撤回','已复制','已保存','已生成','已补录']);
  for(const field of fields)$('archive'+field).oninput=e=>{
   if(e.isComposing)return;
   if(!discard()){e.target.value=lastFilter[field]??'';return}
   selected='';render(true);
  };
  $('archiveAdvanced').hidden=!sqlMeta.available();
  $('archiveMetaSearch').onclick=()=>advancedSearch('metadata');
  $('archiveExactNumber').onclick=()=>advancedSearch('number');
  $('archiveClear').onclick=()=>{if(discard()){clear();render(true)}};
  $('archiveClose').onclick=close;
  // Some input methods commit on blur without a final non-composing
  // input event. Reconcile the visible selection before either export.
  const syncScope=()=>{
   const changed=advancedResult&&advancedResult.search!==$('archiveSearch').value;
   if(fields.some(k=>lastFilter[k]!==$('archive'+k).value))render();
   if(changed)message('搜索内容已改变，请重新核对查询范围。',true);
   return !changed;
  };
  $('archiveBackup').onclick=()=>{
   if(advancedPending||metadataDirty)return message('请先完成台账刷新和查询。',true);
   if(!discard()||!syncScope())return;
   backupUI.open(pane,filtered.map(r=>r.id),$('archiveProject').value.trim(),advancedResult?archive.metadataEpoch:null,new Map(filtered.map(r=>[r.id,r])));
  };
  $('archiveSemantic').onclick=()=>{
   if(!discard())return;
   const input=el('input');input.type='file';input.accept='.json,application/json';
   input.onchange=async()=>{
    const log=globalThis.letterLog?.operation?.('RELATED_READ','web','read');
    try{
     const file=input.files?.[0];if(!file){log?.cancel('declined',null);return}
     if(file.size>100000)throw Error('检索结果文件过大。');
     const content=await file.text();log?.at('verify');
     const hits=semanticHistory.matches(JSON.parse(content),rows);
     if(pane.hidden){log?.cancel('changed');return}
     log?.at('paint');
     viewing=null;detail.replaceChildren(el('h3','','本机语义检索结果（实验）'),el('p','','只显示当前台账中摘要一致的函件；相似度不是准确率。'));
     for(const {row,score} of hits){
      const button=control(row.title+' · '+score.toFixed(3),()=>{if(discard())show(row,true)});
      const line=el('div','archiveTime');line.append(button);detail.append(line);
     }
     if(!hits.length)detail.append(el('p','','未匹配当前台账中的函件。请重新生成索引。'));
     log?.ok(hits.length?'complete':'empty');
    }catch(e){log?.fail();fail(e)}
   };input.click();
  };
  $('archiveReload').onclick=()=>{if(discard())refresh()};
  $('archiveManual').onclick=()=>{if(discard())form(null)};
  $('archiveExport').onclick=async()=>{
   if(advancedPending||metadataDirty)return message('请先完成台账刷新和查询。',true);
   if(!syncScope())return;
   if(!filtered.length)return message('当前筛选没有可导出的记录。',true);
   const snapshot=filtered,advanced=advancedResult;
   const follow=section==='today',count=filtered.length;
   const button=$('archiveExport');
   if(button.disabled)return;
   const log=globalThis.letterLog?.operation?.('LEDGER_EXPORT','web','pack');
   let file;
   try{file=new Blob([follow?R.followCsv(filtered,viewDay):R.csv(filtered,viewDay)],{type:'text/csv;charset=utf-8'})}
   catch(e){log?.fail();throw e}
   exporting=true;syncActions();
   try{
    // Older windows do not broadcast commits. Verify the chosen rows against IndexedDB.
    if(advanced){
     log?.at('verify');
     const latest=await archive.summary();
     if(pane.hidden||advanced!==advancedResult||advancedPending||metadataDirty||!syncScope()||snapshot!==filtered)return;
     const current=new Map(latest.map(r=>[r.id,r]));
     if(snapshot.some(r=>!archivePack.sameRow(r,current.get(r.id)))){
      log?.cancel('changed');
      metadataDirty=true;syncActions();sqlMeta.clear();
      return message('台账已变动，请刷新并重新核对筛选范围后再导出。',true);
     }
    }
    log?.at('save');const beforeSave=log?.elapsed?.();
    if(await download(file,(follow?'跟进清单-':'发文登记-')+viewDay+'.csv')===false){
     log?.cancel('unconfirmed',beforeSave);
     return message('未完成保存，请核对保存位置或重新导出。');
    }
    log?.ok('requested',beforeSave);
    message('已生成 '+count+' 条'+(follow?'跟进明细，未附标题、':'登记，未附')+'原稿、经办人、接收方及跟进依据。');
   }catch(e){log?.fail();fail(e)}finally{log?.cancel('changed');exporting=false;syncActions()}
  };
  for(const btn of pane.querySelectorAll('[data-scope]'))btn.onclick=()=>{
   if(!discard())return;
   const project=$('archiveProject').value;
   section=btn.dataset.scope;clear();$('archiveProject').value=project;render(true);
  };
  document.addEventListener('filingchange',()=>{
   if(pane.hidden)return;
   if(!editing)refresh();
   else{metadataDirty=true;syncActions()}
  });
  document.addEventListener('filingmetadatachange',e=>{
   if(!metadataEnabled||pane.hidden)return;
   requestToken++;metadataDirty=true;cancelAdvanced(false);sqlMeta.clear();
   // Do not discard the open form or mark stale data as refreshed on 'settled'.
   if(e.detail==='settled'&&!editing)refresh();
   else message(editing?'台账已有变动，保留本次填写，返回后刷新。':'正在更新台账，暂不能导出。');
  });
  document.dispatchEvent(new CustomEvent('registerready'));
 }
 function discard(closing=false){
  if(editing&&!confirm('放弃尚未登记的内容？'))return false;
  if(editing&&metadataDirty&&!closing){editing=false;refresh();return false}
  editing=false;return true;
 }
 function clear(){
  period='';viewing=null;advancedResult=null;
  for(const key of fields)$('archive'+key).value=key==='By'?(section==='today'?'due':'created'):'';
  selected='';currentPage=0;
 }
 function close(){
  if(!pane||pane.hidden||!discard(true))return;
  if(backupUI.visible){backupUI.close();return}
  metadataDirty=false;cancelAdvanced(true);
  clearTimeout(rollover);pane.hidden=true;requestToken++;rows=[];filtered=[];viewing=null;index=R.catalog([]);
  detail.replaceChildren();list.replaceChildren();pager.replaceChildren();pager.hidden=true;
  $('filingButton').setAttribute('aria-expanded','false');
  (focusBefore?.isConnected?focusBefore:$('filingButton')).focus();
 }
 async function open(scope='all'){
  if(!pane)build();
  if(!pane.hidden)return;
  if(document.body.classList.contains('pdfCapture'))return;
  focusBefore=document.activeElement;section=scope;clear();pane.hidden=false;
  $('filingButton').setAttribute('aria-expanded','true');$('archiveSearch').focus();
  message('正在读取本机台账…');
  await refresh();
 }
 function recovery(){
  const box=$('archiveFailures');box.replaceChildren();box.hidden=!archive.failures.size;
  for(const [id,bundle] of archive.failures){
   const line=el('div');
   line.append(el('span','',bundle.name||bundle.meta.title),control('重试存档',async()=>{await archive.retry(id);await refresh()}));
   if(bundle.file)line.append(control('另存文件',()=>download(bundle.file,bundle.name)));
   box.append(line);
  }
 }
 async function refresh(){
  if(!pane||pane.hidden)return;
  if(metadataEnabled)metadataDirty=true;
  cancelAdvanced(false);
  const token=++requestToken;recovery();
  const log=globalThis.letterLog?.operation?.('LEDGER_READ','web','read');
  try{
   await archive.flush();const found=await archive.summary();
   if(token!==requestToken||pane.hidden||editing)return;
   log?.at('paint');
   installRows(found);
   render();log?.ok();return true;
  }catch(e){log?.fail();if(token===requestToken&&!pane.hidden)fail(e)}
  finally{log?.cancel('changed')}
 }
 // Refresh the date at local midnight without discarding a registration in progress.
 function render(top=false,keepAdvanced=false){
  if(!keepAdvanced)cancelAdvanced(false);
  const today=R.local().slice(0,10),follow=section==='today';
  viewDay=today;
  clearTimeout(rollover);
  const midnight=new Date();midnight.setHours(24,0,0,0);
  function nextDay(){
   if(pane.hidden)return;
   if(editing)rollover=setTimeout(nextDay,60000);
   else render();
  }
  rollover=setTimeout(nextDay,Math.max(100,midnight.getTime()-Date.now()+50));
  $('archiveExport').textContent=follow?'导出跟进清单':'导出筛选结果';
  const val=k=>$('archive'+k).value;
  const from=val('From'),to=val('To');
  for(const t of pane.querySelectorAll('[data-scope]'))t.setAttribute('aria-pressed',String(t.dataset.scope===section));
  for(const field of fields)lastFilter[field]=val(field);
  filtered=index.list({scope:follow?'pending':section,q:advancedResult?'':val('Search'),project:val('Project'),room:val('Room'),kind:val('Kind'),
   sender:val('Sender'),state:val('State'),by:val('By'),from,to},today);
  if(advancedResult)filtered=filtered.filter(r=>advancedResult.ids.has(r.id));
  summary.replaceChildren();summary.classList.toggle('archivePeriods',follow);
  if(follow){
   const {items,counts}=R.followList(filtered,today,period);
   for(const [key,name] of Object.entries({'':'全部待跟进',...R.periods})){
    const button=control(name,()=>{
     if(!discard())return;
     period=key;selected='';render(true);
     summary.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    },key==='late'?'late':'');
    button.dataset.period=key;button.setAttribute('aria-pressed',String(period===key));
    button.append(el('b','',key?counts[key]:filtered.length));summary.append(button);
   }
   filtered=items;
  }else{
   const s=index.stats(filtered,today);
   for(const [k,v] of [['成品',s.output],['有效发出',s.sent],['整改户数',s.households],['待跟进',s.waiting],['逾期',s.past],['已销项',s.closed]]){
    const line=el('span',k==='逾期'&&v?'late':'',k);line.append(el('b','',v));summary.append(line);
   }
   if(s.unknown)summary.append(el('span','late',s.unknown+' 份缺项目或房号，未计户数'));
  }
  message(from&&to&&from>to?'起始日期不得晚于结束日期。':follow?
   today+' · 按有效发出版本计。整改件跟进至销项，其他文书跟进至回复。未来7天从明天算起。清单含项目、房号及编号，请妥善保管。':
   (window.letterVault?.active?'已连接同步目录。':'保存在本机。')+'生成、复制和保存均不自动登记发出。整改户数按项目与房号去重，撤回另列。',!!(from&&to&&from>to));
  if(advancedResult&&!(from&&to&&from>to))message((advancedResult.source==='sqlite'?'本机 SQLite 内存索引':'本机兼容查询')+' · '+(advancedResult.mode==='number'?'完整文号精确匹配':'仅标题、编号、项目、收发单位、日期字面匹配')+'；原有筛选和版本口径不变。');
  const position=selected?filtered.findIndex(r=>r.id===selected):-1;
  drawPage(Math.max(0,position),top);
 }
 function drawPage(position,top=true){
  const today=viewDay,by=$('archiveBy').value,follow=section==='today';
  const target=filtered[position];
  currentPage=Math.floor(position/pageSize);
  const first=currentPage*pageSize,last=Math.min(first+pageSize,filtered.length);
  const turn=by=>{
   if(!discard())return;
   drawPage(first+by*pageSize);
   list.querySelector('button[aria-current=true]')?.focus({preventScroll:true});
  };
  pager.hidden=filtered.length<=pageSize;pager.replaceChildren();
  if(!pager.hidden){
   const prev=control('上一页',()=>turn(-1),'link','archivePrev');
   const next=control('下一页',()=>turn(1),'link','archiveNext');
   prev.disabled=first===0;next.disabled=last===filtered.length;
   pager.append(prev,el('span','',[first+1,last].join('–')+' / '+filtered.length+' 条'),next);
  }
  const fragment=document.createDocumentFragment();
  for(let pos=first;pos<last;pos++){
   const r=filtered[pos];
   const b=el('button','archiveRow');b.type='button';b.dataset.id=r.id;
   const late=R.overdue(r,today);
   const prefix=follow?R.periods[R.period(r,today)]+' · ':late?'逾期 · ':'';
   const date=follow||by==='due'?r.due||'':stamp(by==='dispatch'?r.sent:r.created);
   b.append(el('strong','',r.title),el('em',late?'late':'',prefix+R.state(r)),
    el('span','',[r.kind,r.project,r.room,r.number,r.output+' '+r.version].filter(Boolean).join(' · ')),
    el('time','',date));
   if(follow)b.append(el('span','wide',[r.received?'已登记签收':'未登记签收',r.replied?'已登记回复':'未登记回复',
    r.sender&&'发出经办人 '+r.sender,r.reminders&&'已催办 '+r.reminders+' 次'].filter(Boolean).join(' · ')));
   b.title=[r.title,r.number,r.room].filter(Boolean).join(' ');
   b.onclick=()=>{if(discard())show(r,true)};fragment.append(b);
  }
  list.replaceChildren(fragment);
  if(top)list.scrollTop=body.scrollTop=0;
  if(!target){
   selected='';viewing=null;
   const empty=el('div','archiveBlank');
   empty.append(el('strong','',rows.length?'没有符合条件的文书':'还没有本机留档'),
    el('span','',rows.length?'清除筛选条件，或切换到全部成品。':'首次导出 Word、保存 Mac PDF 或复制业主群消息后，会在这里留下对应版本。'));
   list.append(empty);detail.replaceChildren(el('p','archiveBlank','选择左侧成品，查看原件和跟进历史。'));
   return;
  }
  show(target);
  if(position===first)list.scrollTop=0;
  else if(list.clientHeight<list.scrollHeight){
   const b=list.children[position-first],offset=b.offsetTop-list.children[0].offsetTop;
   if(offset<list.scrollTop||offset+b.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=offset;
  }
 }
 function focusDetail(){
  detail.scrollTop=0;
  if(matchMedia('(max-width:840px)').matches)body.scrollTop=detail.offsetTop-list.offsetTop;
 }
 async function restoreDraft(r){
  if(document.body.classList.contains('reading'))return message('请先退出原 Word 编辑，保留需要的修订副本。',true);
  const log=globalThis.letterLog?.operation?.('RECOVER_DRAFT','web','read');
  try{await recover(r,log)}
  catch(e){log?.fail();throw e}
  finally{log?.cancel('changed')}
 }
 async function recover(r,log){
  const button=$('archiveEdit'),visible=()=>viewing===r&&!pane.hidden&&button===$('archiveEdit');
  const report=text=>message(text,true),current=beginDraftRead(visible,report);
  try{
   const original=await archive.original(r.id);
   if(!current())return;
   const d=await archive.draft(original);
   if(!current())return;
   if(d.kind==='印发通知'&&d.blocks?.length){
    log?.at('verify');
    await projectDocs.dispatch.verifyImages(d);
    if(!current())return;
   }
   await withSavedDraft(current,()=>{
    log?.at('restore');
    if(d.format===projectDocs.format){if(!projectUI.openDraft(d))return}
    else if(!projectUI.openLetter(d))return;
    archive.resume(original);close();log?.ok();
    reportOpenedDraft('已从归档打开可编辑副本。原成品保持不变。');
   },report);
  }catch(e){if(current())throw e}
 }
 function comparePanel(r,versions){
  const box=el('details','archiveCompare'),title=el('summary','','比较归档版本');
  box.id='archiveCompare';box.append(title);
  box.ontoggle=()=>{
   if(!box.open)return;
   box.ontoggle=null;
   const diff=archiveVersionDiff;
   const related=versions.filter(t=>diff.relation(r,t)==='family');
   const others=[];
   for(const t of filtered){
    if(t.family!==r.family&&diff.relation(r,t)==='possible')others.push(t);
    if(others.length>60)break;
   }
   const choices=[...related,...others.slice(0,60)];
   if(!choices.length){
    box.append(el('p','',!r.sha?'历史补录没有归档成品，无法比较。':'未找到另一份同稿版本或匹配的另存稿。可放宽筛选后再查看。'));
    return;
   }
   const pick=el('select'),hint=el('p'),result=el('div');
   pick.id='archiveCompareWith';pick.setAttribute('aria-label','选择另一份归档成品');
   const describe=t=>'第 '+t.version+' 版 · '+t.output+' · 归档 '+stamp(t.created);
   options(pick,choices.map(t=>[t.id,[t.family===r.family?'同稿':'可能的另存稿',describe(t),diff.excerpt(t.number||t.title)].join(' · ')]));
   pick.value=(related.find(t=>t.version<r.version)||choices[0]).id;
   const other=()=>choices.find(t=>t.id===pick.value);
   const pair=()=>{
    const t=other();
    return t.stamp<r.stamp||t.stamp===r.stamp&&t.version<r.version?[t,r]:[r,t];
   };
   function update(){
    const [a,b]=pair(),separate=r.family!==other().family;
    const identify=t=>[t.title,t.project,t.room,t.recipient,t.number].filter(Boolean).map(v=>diff.excerpt(v)).join(' · ');
    hint.textContent=(separate?'可能的另存稿，请先确认属于同一事项。前稿“'+identify(a)+'”，后稿“'+identify(b)+'”。':'同稿版本。')+
     (!a.draft||!b.draft?'缺少可编辑快照，仅能核对原始登记和成品是否相同。':'')+
     '比较归档时的内容，不包括后续登记。';
    result.replaceChildren();
   }
   pick.onchange=update;update();
   result.id='archiveCompareResult';result.setAttribute('aria-live','polite');
   const run=control('查看差异',async()=>{
    const [a,b]=pair(),separate=a.family!==b.family;
    if(separate&&!confirm('这两份成品分属不同稿件。请核对项目、房号、标题和收文方，确认属于同一事项后再比较。继续吗？')){
     globalThis.letterLog?.operation?.('VERSION_DIFF','web','verify')?.cancel('declined',null);return;
    }
    const log=globalThis.letterLog?.operation?.('VERSION_DIFF','web','compare');
    pick.disabled=true;result.textContent='正在本机核对成品、快照和图片…';
    try{
     const report=await archive.compareVersions(a.id,b.id,separate);
     if(!result.isConnected||viewing!==r){log?.cancel('changed');return}
     log?.at('paint');
     const {missing,onlyDate,changes,count,groups,sameFile}=report;
     const summary=missing?'缺少快照，无法判断正文、图片或排版变化。':onlyDate?'快照中仅日期字段变化。':
      !count?'归档快照的字段一致。':groups['日期']&&count>groups['日期']?'除日期外，还有 '+(count-groups['日期'])+' 处差异。':'发现 '+count+' 处差异。';
     result.replaceChildren(el('b','',summary),el('p','',describe(a)+' → '+describe(b)),
      el('p','',(sameFile?'两份成品文件完全相同。':'成品文件不同。')+'归档时间单独列示。正文仅摘录首处变化附近的文字，未逐页核对版面。'));
     if(count)result.append(el('p','',Object.entries(groups).map(([name,n])=>name+' '+n).join('　')));
     for(const item of changes){
      const row=el('div','archiveTime');
      row.append(el('b','',item.group+' · '+item.name+(item.line?'（原文第 '+item.line+' 行）':'')+' · '+item.action));
      if(item.before!=null)row.append(el('p','','前　'+item.before),el('p','','后　'+item.after));
      result.append(row);
     }
     if(count>changes.length)result.append(el('p','','仅展示前 '+changes.length+' 处差异，请取回两份成品进一步核对。'));
     log?.ok(missing?'partial':count?'review':'unchanged');
    }catch(_){
     log?.fail();
     result.replaceChildren(warning('无法比较。请核对两份原始登记是否为同一事项，或检查归档成品、快照及图片是否完整。'));
    }finally{pick.disabled=false}
   },'','archiveCompareRun');
   box.append(el('p','','当前选中　'+describe(r)),pick,hint,run,result);
   if(others.length>60)box.append(el('p','','另存稿仅列当前筛选中的最近 60 份，请缩小筛选范围。'));
  };
  return box;
 }
 async function show(r,move=false){
  editing=false;selected=r.id;
  for(const b of list.querySelectorAll('button[data-id]'))b.setAttribute('aria-current',String(b.dataset.id===r.id));
  if(viewing===r){if(move)focusDetail();return}
  viewing=r;detail.replaceChildren(el('h3','',r.title));
  const tags=el('div','archiveTags');
  const versions=index.versions(r);
  for(const value of [r.kind,r.project||'项目待核',r.room,r.number,r.output+' · 第 '+r.version+' 版',R.state(r),
   r.due?'跟进至 '+r.due:r.limit?'原文时限 '+r.limit:''])if(value)tags.append(el('i','',value));
  detail.append(tags);
  const tools=el('div','archiveHead');
  if(r.sha)tools.append(control('取回成品',async()=>{
   const log=globalThis.letterLog?.operation?.('ORIGINAL_COPY','web','verify');
   try{
    const blob=await archive.checked(r.sha);
    log?.at('save');const beforeSave=log?.elapsed?.();
    download(blob,archivePack.fileName(r));log?.ok('requested',beforeSave);
    message('已核对 SHA-256。取回副本不会增加发出记录。');
   }catch(e){log?.fail();throw e}
  },'','archiveOriginal'));
  if(r.draft&&r.kind==='工作联系函')tools.append(control('导出语义检索材料（实验）',async()=>{
   if(!confirm('仅导出当前函件的标题、正文和本地记录标识，供可选的离线语义检索工具使用。正文可能包含敏感信息，请仅保存在受保护的本机目录；不上传。继续吗？')){
    globalThis.letterLog?.operation?.('RELATED_SOURCE','web','permission')?.cancel('declined',null);return;
   }
   const log=globalThis.letterLog?.operation?.('RELATED_SOURCE','web','read');
   try{
    const original=await archive.original(r.id),raw=await (await archive.checked(original.draft)).text();
    if(pane.hidden||viewing!==r){log?.cancel('changed');return}
    log?.at('verify');
    const value=semanticHistory.source(original,JSON.parse(raw));
    log?.at('save');const beforeSave=log?.elapsed?.();
    if(await download(new Blob([JSON.stringify(value)],{type:'application/json'}),'语义检索材料.json')!==false){
     log?.ok('requested',beforeSave);message('已请求保存材料。请确认本机位置；无需该材料时请删除文件。');
    }else log?.cancel('unconfirmed',beforeSave);
   }catch(e){log?.fail();throw e}
  },'','archiveSemanticSource'));
  if(r.draft)tools.append(control('恢复编辑',()=>restoreDraft(r),'','archiveEdit'));
  else if(r.sha&&R.isWordCopy(r))tools.append(control(r.output==='Word 填报件'?'打开填报件':'打开修订稿',async()=>{
   const file=new File([await archive.checked(r.sha)],archivePack.fileName(r));close();await importFiles([file]);
  }));
  tools.append(control(!r.sent&&!r.withdrawn?'登记发出':'登记跟进',()=>form(r),'primary','archiveAction'));
  if(section==='today'&&R.pending(r)){
   if(!r.received)tools.append(control('登记签收回执',()=>form(r,'received'),'link','archiveReceipt'));
   if(!r.due)tools.append(control('补录期限',()=>form(r,'correct'),'link','archiveDeadline'));
  }
  detail.append(tools);
  if(versions.length>1){
   const version=el('select');version.id='archiveVersion';version.setAttribute('aria-label','查看同稿版本');
   options(version,versions.map(u=>[u.id,'第 '+u.version+' 版 · '+u.output+' · '+stamp(u.created)+' · '+R.state(u)]));
   version.value=r.id;version.onchange=()=>{
    const t=versions.find(u=>u.id===version.value);if(!t)return;
    const at=filtered.indexOf(t);
    if(at>=0&&Math.floor(at/pageSize)!==currentPage)drawPage(at);else show(t,true);
    if(at<0)message('此版本在当前筛选范围之外，汇总和导出仍只包含筛选结果。');
   };
   detail.append(version);
  }
  detail.append(comparePanel(r,versions));
  if(index.duplicate(r))
   detail.append(warning('同文种有其他稿件使用此编号，请核对版本、项目和房号。'));
  if(r.imported)detail.append(warning('来源为'+r.imported+'。发出、签收和复查等依据请结合原始凭据核实。'));
  if(r.mode==='copied')detail.append(warning('这里只记录已复制到剪贴板的文字。请另行核对发送情况和附件。'));
  const meta=el('div','archiveTime');
  for(const [k,v] of [['接收方',r.recipient],['渠道',r.channel],['发出经办人',r.sender],
   ['签收时间',stamp(r.received)],['回复时间',stamp(r.replied)],['署名',r.issuer],['跟进要求',r.requirement],['文件',r.name]]){
   if(v)meta.append(el('p','',k+'  '+v));
  }
  if(r.sha)meta.append(el('code','',r.sha));detail.append(meta);
  if(move)focusDetail();
  const timeline=el('section');detail.append(timeline);
  try{
   const events=await archive.history(r.id);if(!timeline.isConnected)return;
   for(const record of events.reverse()){
    const e=record.event,x=record.original;
    const line=el('div','archiveTime');
    line.append(el('time','',stamp(e?.when||x.created)),el('b','',e?R.actionLabels[e.action]:R.modes[x.mode]));
    const entries=e?[e.actor,e.channel,e.recipient,e.proof&&'依据  '+e.proof,e.note,e.due&&'期限  '+e.due,e.requirement,
     e.action==='correct'&&[e.project,e.room,e.number,e.title].filter(Boolean).join(' · ')]:
     [[x.title,x.project,x.room,x.number].filter(Boolean).join(' · ')];
    for(const v of entries.filter(Boolean))line.append(el('p','',v));
    timeline.append(line);
   }
  }catch(e){fail(e)}
 }
 function form(r,initial){
  viewing=null;editing=true;
  const manual=!r;
  const title=el('h3','',manual?'补录历史文书':r.title);
  const info=el('p','archiveTags',manual?'补录后可另行登记实际发出时间和凭据。':
   [r.output+' · 第 '+r.version+' 版',r.number,r.project,r.room].filter(Boolean).join(' · '));
  detail.replaceChildren(title,info);
  const f=el('form','archiveForm');f.id='archiveForm';detail.append(f);
  const names={action:'操作',when:'实际时间',actor:'经办人',recipient:'接收方',channel:'发出渠道',due:'跟进期限',
   proof:'依据或凭据位置',note:'说明',kind:'文种',title:'标题',project:'项目',room:'房号',number:'文号',date:'落款日期',requirement:'跟进要求'};
  const limits={kind:100,title:300,project:100,room:80,number:140,actor:80,recipient:250,channel:100,proof:800,note:1200,requirement:600};
  function field(k,value='',type='text',required=false,wide=false){
   const label=el('label',wide?'wide':'',names[k]+(required?' *':''));
   const c=el(type==='multi'?'textarea':type==='list'?'select':'input');c.name=k;c.id='archive-'+k;
   if(c.tagName==='INPUT')c.type=type;
   if(k==='action')options(c,R.actions(r).map(key=>[key,R.actionLabels[key]]));
   if(limits[k])c.maxLength=limits[k];
   c.required=required;c.value=value||'';label.append(c);f.append(label);return c;
  }
  function draw(key){
   f.replaceChildren();
   if(manual){
    field('kind',section==='rect'?'整改通知书':section==='letters'?'工作联系函':'','text',true).setAttribute('list','archiveKinds');
    const kinds=el('datalist');kinds.id='archiveKinds';options(kinds,[...projectDocs.catalog.items.keys()]);f.append(kinds);
    field('date','','date');field('title','','text',true,true);field('number');field('project').setAttribute('list','archiveProjects');
    field('room');field('recipient');field('due','','date');field('requirement','','multi',false,true);
   }else{
    const select=field('action',key,'list',true);
    select.onchange=()=>{draw(select.value);$('archive-action').focus()};
    field('when',R.local(),'datetime-local',true);field('actor','','text',true);
    const dispatch=key==='dispatch',correct=key==='correct',deadlineOnly=correct&&initial==='correct';
    if(correct&&!deadlineOnly){
     field('title',r.title,'text',true,true);field('number',r.number);field('project',r.project).setAttribute('list','archiveProjects');
     field('room',r.room);
    }
    if(dispatch||correct&&!deadlineOnly){
     field('recipient',r.recipient,'text',dispatch);
     field('channel',r.channel,'text',dispatch).placeholder='如当面、邮件、企业微信';
    }
    if(['correct','dispatch','follow','failed','reopen','rework'].includes(key)){
     field('due',r.due,'date',deadlineOnly);
     if(!deadlineOnly)field('requirement',r.requirement,'multi',false,true);
    }
    const proof=['dispatch','withdraw','delivered','received','reply','failed','passed','close','reopen'].includes(key);
    if(proof)field('proof','','multi',true,true).placeholder='例如回执编号、签收单或复查记录的存放位置';
    const note=field('note','','multi',key==='memo'||correct,true);
    if(deadlineOnly)note.placeholder='请说明补录期限的依据';
   }
   const tools=el('div','archiveTags wide');
   tools.append(control('返回',()=>{
    editing=false;
    if(metadataDirty)return refresh();
    if(r&&viewDay===R.local().slice(0,10))show(r,true);else render();
   }));
   const b=el('button','primary',manual?'保存补录':'确认登记');b.id='archiveConfirm';b.type='submit';
   tools.append(b);f.append(tools);
  }
  draw(manual?'':initial||R.actions(r)[0]);
  f.onsubmit=async event=>{
   event.preventDefault();const b=$('archiveConfirm');if(b.disabled)return;
   b.disabled=true;
   try{
    const values=Object.fromEntries(new FormData(f));
    const saved=manual?await archive.manual(values):await archive.append(r.id,values,r.events);
    editing=false;
    if(manual){section='all';clear()}
    selected=saved.id;
    if(await refresh())message(manual?'已补录，尚未登记发出。':selected===saved.id?
     '已保存该版本的登记。原始文稿和既往记录保持不变。':'已保存登记。该版本已移出当前筛选，可在全部成品中查看。');
   }catch(e){fail(e)}finally{b.disabled=false}
  };
  focusDetail();f.querySelector('input,select').focus();
  message('本操作只记录已经发生的情况，不会替你给他人发消息。');
 }
 $('filingButton').onclick=()=>open();
 window.addEventListener('keydown',e=>{
  if(!pane||pane.hidden||letterGuide.active)return;
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();return}
  if((e.ctrlKey||e.metaKey)&&/^[spk]$/i.test(e.key)){e.preventDefault();e.stopImmediatePropagation();return}
  if(e.key!=='Tab')return;
  const focus=[...pane.querySelectorAll('button,input,select,textarea')].filter(n=>!n.disabled&&n.getClientRects().length);
  const start=e.shiftKey?focus.at(-1):focus[0],end=e.shiftKey?focus[0]:focus.at(-1);
  if(document.activeElement===end||!pane.contains(document.activeElement)){e.preventDefault();start?.focus()}
 },true);
 return {open,close,refresh,get active(){return !!pane&&!pane.hidden}};
})();
