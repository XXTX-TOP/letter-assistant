// The dialog owns the paste buffer. There is no link to autosave or draft
// fields until the reviewed totals have been explicitly accepted.
function openDailyLedger(getDocument,accept){
 const api=dailyLedger,project=getDocument().daily.project.trim();
 if(!project)return notify('请先填写项目名称，再汇总台账。');
 if($('ledgerDialog'))return;
 const frame=document.createElement('dialog');
 frame.id='ledgerDialog';frame.setAttribute('aria-labelledby','ledgerTitle');
 frame.innerHTML=`
  <div class="labelrow"><h2 id="ledgerTitle">从问题台账汇总</h2><button type="button" id="ledgerCancel" class="link">取消</button></div>
  <p id="ledgerProject"></p>
  <div id="ledgerStart">
   <p>从 Excel 复制表头和全部问题，包含已销项与未销项。每个问题编号一行，房号需能区分楼栋和单元。</p>
   <div class="labelrow"><strong>需要这七列，顺序可调</strong><button type="button" class="link" id="ledgerCopy">复制表头</button></div>
   <div id="ledgerHead"></div>
   <label class="field"><span>粘贴台账</span>
    <textarea id="ledgerRaw" rows="5" spellcheck="false" autocomplete="off" autocorrect="off" placeholder="在这里粘贴，可另带项目、楼栋、单元列。"></textarea>
   </label>
   <p class="hint">销售状态填已售或未售，是否加急填是或否。只有明确的正式销项才计入已销项。已返单、待复查和退回返修仍计未销项。</p>
   <p class="hint">本机离线汇总。原始台账不随草稿保存。最多 20,000 条、100 组单位工种。</p>
  </div>
  <div id="ledgerReview" hidden>
   <p id="ledgerScope"></p>
   <div id="ledgerSummary"></div>
   <p class="hint" id="ledgerMode"></p>
   <details id="ledgerHomes"><summary></summary><div id="ledgerRooms"></div>
    <div class="ledgerPage"><button id="ledgerPrev">上一页</button><output id="ledgerPageInfo"></output><button id="ledgerMore">下一页</button></div></details>
   <details id="ledgerGroups"><summary>施工单位和工种</summary><div id="ledgerRates"></div></details>
   <p id="ledgerEffect"></p>
   <p id="ledgerNotes" class="hint"></p>
   <label class="check"><input type="checkbox" id="ledgerReady">已核对项目，包含本期全部累计问题和正式销项</label>
  </div>
  <p role="status" id="ledgerStatus"></p>
  <div class="ledgerFoot">
   <button type="button" id="ledgerAgain" hidden>重新粘贴</button>
   <button type="button" id="ledgerCheck" class="primary">预览汇总</button>
   <button type="button" id="ledgerUse" class="primary" disabled hidden>写入日报</button>
  </div>`;
 document.body.appendChild(frame);
 const raw=$('ledgerRaw'),status=$('ledgerStatus'),review=$('ledgerReview'),check=$('ledgerCheck'),ready=$('ledgerReady'),use=$('ledgerUse');
 const message=text=>{status.textContent=text;status.hidden=!text};
 $('ledgerHead').textContent=api.headings.join('　');
 $('ledgerProject').textContent=project;
 const start=()=>{
  review.hidden=use.hidden=$('ledgerAgain').hidden=true;
  $('ledgerStart').hidden=check.hidden=false;
  check.disabled=ready.checked=false;use.disabled=true;
  $('ledgerHomes').open=$('ledgerGroups').open=false;
  raw.readOnly=false;raw.value='';raw.focus();message('');
 };
 let worker=null,plan=null,snapshot='',homes=[],page=0,scan=null;
 function stop(){if(worker)worker.terminate();worker=null}
 function clear(){
  scan?.cancel();scan=null;stop();homes=[];plan=null;snapshot='';raw.value='';
  for(const id of ['ledgerRates','ledgerSummary','ledgerRooms'])$(id).replaceChildren();
 }
 function close(){
  clear();if(frame.close)frame.close();frame.remove();
  $('dailyReadLedger')?.focus({preventScroll:true});
 }
 function table(id,header,rows){
  const el=document.createElement('table');
  for(const [i,values]of [header,...rows].entries()){
   const row=el.insertRow();
   for(const [j,s]of values.entries()){
    const cell=document.createElement(i&&j?'td':'th');
    if(!i||!j)cell.scope=i?'row':'col';
    cell.textContent=s;row.appendChild(cell);
   }
  }
  $(id).replaceChildren(el);
 }
 function showRooms(){
  const size=40,start=page*size;
  table('ledgerRooms',['房号','加急','已销项','加急销项率','全户余项','整户状态'],
   homes.slice(start,start+size).map(r=>[r.room,r.total,r.closed,dailyReport.rate(r),r.open,r.open?'未销户':'已销户']));
  $('ledgerPageInfo').textContent=page+1+' / '+Math.ceil(homes.length/size);
  $('ledgerPrev').disabled=!page;$('ledgerMore').disabled=start+size>=homes.length;
  $('ledgerPageInfo').parentElement.hidden=homes.length<=size;
 }
 function show(result){
  const d=projectDocs.normalize(getDocument());
  if(d.daily.project!==project)throw Error('项目已变更，请关闭后重新汇总。');
  snapshot=JSON.stringify(d);
  plan=api.propose(d,result);
  const {scope,summary,mode,effect,notes,next}=plan;
  $('ledgerScope').textContent=scope;
  table('ledgerSummary',['范围','累计','已销','剩余','完成率'],summary);
  $('ledgerMode').textContent='前四行按条，最后一行按户。'+mode;
  $('ledgerEffect').textContent=effect;
  $('ledgerNotes').textContent=notes.join('\n');
  const grid=dailyReport.workGrid(next.daily.workRates);
  table('ledgerRates',grid.rows[0],grid.rows.slice(1));
  homes=result.urgent;page=0;
  const detail=$('ledgerHomes');
  detail.hidden=!homes.length;
  if(homes.length)showRooms();
  detail.querySelector('summary').textContent='逐户核对加急问题和销户状态（'+homes.length+' 户，仅本次查看）';
  $('ledgerStart').hidden=check.hidden=true;
  review.hidden=use.hidden=$('ledgerAgain').hidden=false;
  message('');frame.scrollTop=0;ready.focus({preventScroll:true});
 }
 function fail(e){
  scan?.fail();scan=null;stop();message(e.message||'无法汇总。请检查台账和当前草稿。');
  check.disabled=raw.readOnly=false;
 }
 function run(){
  const source=raw.value;
  scan?.cancel('changed');
  const log=scan=globalThis.letterLog?.operation?.('DAILY_SCAN','web','verify');
  if(!source.trim()){log?.fail('empty');return message('请先粘贴表头和完整台账。')}
  if(source.length>api.limit){log?.fail('limit');return message('台账超过 400 万字，请仅复制需要的列。')}
  log?.at('parse');
  raw.readOnly=check.disabled=true;message('正在核对问题编号、房号和统计口径…');
  const finish=result=>{
   if(!frame.isConnected){log?.cancel('changed');return}
   stop();log?.at('paint');
   try{show(result);raw.value='';log?.ok();scan=null}catch(e){fail(e)}
  };
  const local=()=>{
   stop();try{finish(api.parse(source,project))}catch(e){fail(e)}
  };
  if(source.length<32000||typeof Worker==='undefined')return local();
  try{
   const code='const scan='+api.scan.toString()+';\nconst key='+letterTools.roomKey.toString()+
    ';\nconst projectKey='+letterTools.projectKey.toString()+
    ';\nconst uncertainRoom='+letterTools.uncertainRoom.toString()+
    ';\nconst records='+letterTools.pastedRows.toString()+
    ';\nonmessage=({data:[s,p,h,n,r]})=>{try{postMessage({result:scan(s,p,key,h,n,r,records)})}catch(e){postMessage({error:e.message})}}';
   const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
   try{worker=new Worker(url,{name:'Daily register'})}finally{URL.revokeObjectURL(url)}
   const current=worker;
   worker.onmessage=({data})=>{
    if(worker!==current)return;
    if(data.error)fail(Error(data.error));else finish(data.result);
   };
   worker.onerror=worker.onmessageerror=e=>{e.preventDefault();if(worker===current)local()};
   worker.postMessage([source,project,api.headings,api.limit,dailyReport.maxRows]);
  }catch(_){local()}
 }
 $('ledgerCopy').onclick=async()=>{
  const header=api.headings.join('\t');
  try{await navigator.clipboard.writeText(header);message('已复制表头，可在 Excel 第一行粘贴。')}
  catch(_){
   const field=document.createElement('textarea');field.value=header;field.readOnly=true;
   $('ledgerHead').replaceChildren(field);field.select();
   try{if(!document.execCommand('copy'))throw Error();$('ledgerHead').textContent=api.headings.join('　');message('已复制表头。')}
   catch(_){message('表头已选中，请用复制快捷键。')}
  }
 };
 $('ledgerPrev').onclick=()=>{page--;showRooms()};
 $('ledgerMore').onclick=()=>{page++;showRooms()};
 $('ledgerCancel').onclick=close;
 $('ledgerAgain').onclick=()=>{clear();start()};
 ready.onchange=()=>{use.disabled=!ready.checked};
 check.onclick=run;
 use.onclick=()=>{
  if(!plan||!ready.checked)return;
  const log=globalThis.letterLog?.operation?.('DAILY_APPLY','web','verify');
  try{
   if(JSON.stringify(projectDocs.normalize(getDocument()))!==snapshot)throw Error('原稿已变化。请关闭后重新汇总。');
   const draft=projectDocs.normalize(plan.next);
   log?.at('commit');
   if(accept(draft)){log?.ok();close();notify('已更新日报统计。原始台账没有写入草稿。')}
   else log?.cancel('declined');
  }catch(e){log?.fail();message(e.message)}
 };
 frame.oncancel=e=>{e.preventDefault();close()};
 frame.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'&&!e.isComposing){e.preventDefault();close()}};
 if(frame.showModal)frame.showModal();else frame.setAttribute('open','');
 start();
}
