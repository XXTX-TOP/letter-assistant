// Mount the daily inputs only while this kind is active. All interpolated markup
// comes from the template. User values, including imported firm names, use .value.
function makeDailyFields({input,changedDoc,choose,getDocument}){
 const api=dailyReport,root=$('dailyFields');
 const composing=new WeakSet();
 let q=null;
 const button=(id,s,cls='link')=>`<button id="${id}" class="${cls}" type="button">${s}</button>`;
 const outputs=[...api.balances,...api.ratios];
 function showResults(data){
  for(const [k,a,b] of outputs){
   const out=root.querySelector('[data-result="'+k+'"]');
   const value=data[k]||(+data[b]>+data[a]&&data[a]!==''?'请核对':'待计算');
   if(out.textContent!==value)out.textContent=value;
  }
  const sum=api.salesSum(data),msg=$('dailySalesHint');
  const hint=data.salesAuto?'总体随已售和未售自动汇总。修改总体任一数值可切回手填。':'两组按条统计。总体未填写时，填全四项可自动汇总。已有总体数据会保留。';
  if(msg.textContent!==hint)msg.textContent=hint;
  $('dailyUseSales').hidden=data.salesAuto||!sum;
  if(data.salesAuto){
   for(const k of ['total','closed']){
    const el=root.querySelector('.overview [data-daily="'+k+'"]');
    if(!composing.has(el)&&el.value!==data[k])el.value=data[k];
   }
  }
 }
 const field=(k,label,unit='',hint='')=>{
  const calc=outputs.find(r=>r[0]===k);
  if(calc){
   const id='daily'+k[0].toUpperCase()+k.slice(1);
   const desc=({open:'累计问题 − 累计正式销项',partial:'累计涉及户数 − 整户销项',urgentOpen:'加急问题 − 加急累计正式销项',urgentPartial:'累计加急户数 − 加急已整户销项',urgentRate:'加急正式销项条数 ÷ 累计加急问题条数',urgentHomeRate:'加急整户销项户数 ÷ 累计加急户数',soldRate:'已售正式销项 ÷ 已售累计问题',unsoldRate:'未售正式销项 ÷ 未售累计问题',soldOpen:'已售累计问题 − 已售正式销项',unsoldOpen:'未售累计问题 − 未售正式销项',rate:'累计正式销项 ÷ 累计问题 × 100%'})[k];
   return `<div class="field"><span id="${id}Label">${label}（自动）</span><span class="dailyValue"><output class="dailyResult" data-result="${k}" id="${id}" aria-labelledby="${id}Label" title="${desc}"></output>${!unit||k==='rate'||k.endsWith('Rate')?'':'<small>'+unit+'</small>'}</span></div>`;
  }
  const numeric=!!unit;
  return `<label class="field"><span>${label}</span><span class="dailyValue">
   <input ${k==='project'?'list="siteNames" ':''}data-daily="${k}" maxlength="${api.limits[k]||8}" ${numeric?'inputmode="numeric"':''} placeholder="${hint||(numeric?'—':'')}">${unit?'<small>'+unit+'</small>':''}
  </span></label>`;
 };
 const units={homes:'户',full:'户',partial:'户',returnedFirms:'家',urgentHomes:'户',urgentFull:'户',urgentPartial:'户',affected:'户'};
 function bind(box,obj,target,path='daily'){
  for(const el of box.querySelectorAll('[data-daily]')){
   const k=el.dataset.daily;
   el.dataset.richPath=path+'.'+k;
   const field=typeof target==='function'?target(k):target;
   el.value=obj[k];
   const commit=()=>{
    if(!root.contains(el))return;
    const v=el.inputMode?api.digits(el.value.trim()):el.tagName==='TEXTAREA'?el.value.replace(/\n/g,'；'):el.value;
    if(el.inputMode&&!api.valid(k,v)){
     el.value=obj[k];return notify('请只填整数，未核实的数字可以留空。');
    }
    if(el.value!==v)el.value=v;
    // A cancelled composition or a trailing input/change must not detach
    // automatic sales totals or mark the same edit as a new revision.
    if(obj[k]===v)return;
    $('dailyText').hidden=true;
    if(obj===q&&(k==='total'||k==='closed'))q.salesAuto=false;
    obj[k]=v;
    if(obj===q&&['project','month','day'].includes(k))difference(q);
    if(path.startsWith('daily.workRates.'))workResults(q);
    if(obj===q&&outputs.some(([,a,b])=>k===a||k===b))showResults(api.calculate(q));
    changedDoc(field);
   };
   el.oncompositionstart=()=>composing.add(el);
   el.oninput=el.onchange=e=>{if(!e.isComposing&&!composing.has(el))commit()};
   el.oncompositionend=()=>{composing.delete(el);commit()};
   el.onfocus=()=>followInput(field);
  }
 }
 function rateFields(){
  return `<div class="dailyDetails" id="dailySales" role="group" aria-label="按销售状态统计">
   <div class="labelrow"><b>按销售状态统计</b><span class="hint">按问题条数</span></div>
   <div class="dailyGrid two dailySalesGrid">${api.sales.map((prefix,i)=>`<div class="group dailySalesCol">
    <b>${api.salesNames[i]}</b>${field(prefix+'Total','累计问题','条')}${field(prefix+'Closed','正式销项','条')}
    ${field(prefix+'Open','未销项','条')}${field(prefix+'Rate',i?'未售销项率':'已售销项率')}
   </div>`).join('')}</div>
   <p id="dailySalesHint" class="hint"></p>
   <div class="dailyActions">${button('dailyUseSales','按已售和未售合计更新总体')}</div>
  </div>
  <div id="dailyWorkRates" class="dailyDetails" role="group" aria-labelledby="dailyWorkTitle">
   <div class="labelrow"><b id="dailyWorkTitle">单位与工种销项</b><output id="dailyWorkCount"></output></div>
   <div class="hint">同一单位每个工种填一行。工种数据单独展示，不会加到总体。需地产协调的事项请在下方另填。</div>
   <div id="dailyWorkList"></div><div id="dailyWorkTotals" class="hint"></div>
   <div class="dailyActions">${button('dailyWorkAdd','＋ 添加单位工种')}${button('dailyWorkPaste','从 Excel 粘贴')}</div>
   <div class="dailyPaste group" id="dailyWorkBox" hidden>
    <label class="field"><span>依次复制四列，保留空白单元格</span>
     <textarea id="dailyWorkText" rows="4" maxlength="50000" placeholder="单位　工种　累计问题　正式销项"></textarea></label>
    <div class="hint" id="dailyWorkStatus" role="status"></div>
    <div class="dailyActions">${button('dailyWorkAppend','追加明细','primary')}${button('dailyWorkClose','取消')}</div>
   </div>
  </div>`;
 }
 function workResults(data){
  const list=$('dailyWorkList'),rows=data.workRates||[];
  if(!list)return;
  const summary=entry=>{
   const stats=api.tally(entry.total,entry.closed);
   return (stats.open===''?'未销项待核':'未销项 '+stats.open+' 条')+'　销项率 '+(stats.rate||'待计算');
  };
  rows.forEach((r,i)=>{
   const box=list.children[i]?.querySelector('output');
   if(box&&box.textContent!==summary(r))box.textContent=summary(r);
  });
  const stats=api.workStats(rows),out=$('dailyWorkTotals');
  const lines=stats.sums.map(r=>r.name+'小计　'+r.closed+' / '+r.total+' 条，销项率 '+r.rate).join('\n');
  if(out.textContent!==lines)out.textContent=lines;
  const n=rows.length?rows.length+' 行':'选填';
  if($('dailyWorkCount').textContent!==n)$('dailyWorkCount').textContent=n;
  $('dailyWorkAdd').disabled=rows.length>=api.maxRows;
 }
 function mountRates(){
  const list=$('dailyWorkList'),box=$('dailyWorkBox'),paste=$('dailyWorkText'),info=$('dailyWorkStatus');
  $('dailyUseSales').onclick=()=>{
   const sum=api.salesSum(q);
   if(!sum)return;
   if((q.total||q.closed)&&!confirm('按已售与未售合计，更新总体为 '+sum.total+' 条、正式销项 '+sum.closed+' 条。原有的总体数将被替换，确认两类数据已覆盖全部问题？'))return;
   q.salesAuto=true;showResults(api.calculate(q));changedDoc('daily0');
  };
  function append(items){
   const old=q.workRates||[];
   if(old.length+items.length>api.maxRows)throw Error('每份日报最多 '+api.maxRows+' 行单位工种。');
   q.workRates=old.concat(items);
   items.forEach((item,i)=>card(item,old.length+i));
   workResults(q);changedDoc('dailyWorkRates');
   return list.children[old.length];
  }
  function card(item,i){
   const el=document.createElement('div'),id='dailyWork'+i;
   el.className='dailyCard group';
   el.innerHTML=`<div class="labelrow"><b>单位工种 ${i+1}</b>${button(id+'Remove','移除')}</div>
    ${field('company','施工单位','','填写单位名称')}
    ${field('trade','工种','','可选择或填写')}
    <div class="dailyGrid two">${field('total','累计问题','条')}${field('closed','正式销项','条')}</div>
    <output aria-label="本工种未销项和销项率"></output>
    <div class="dailyActions">${button(id+'Same','＋ 同单位添加工种')}</div>`;
   list.append(el);el.querySelector('[data-daily=trade]').setAttribute('list','dailyTradeNames');
   bind(el,item,id,'daily.workRates.'+i);
   $(id+'Remove').setAttribute('aria-label','移除第 '+(i+1)+' 行单位工种');
   $(id+'Remove').onclick=()=>{
    if(Object.values(item).some(Boolean)&&!confirm('仅移除此工种统计，保留总体数字。继续吗？'))return;
    formatUI.reindex('daily.workRates',i);
    q.workRates.splice(i,1);
    if(!q.workRates.length)delete q.workRates;
    draw();changedDoc('dailyWorkRates');
    (list.children[i]?.querySelector('input')||$('dailyWorkAdd')).focus();
   };
   $(id+'Same').onclick=()=>{
    try{append([api.workRate({company:item.company})]).querySelector('[data-daily=trade]').focus()}catch(e){notify(e.message)}
   };
  }
  function draw(){list.replaceChildren();(q.workRates||[]).forEach(card);workResults(q)}
  $('dailyWorkAdd').onclick=()=>append([api.workRate()]).querySelector('input').focus();
  $('dailyWorkPaste').onclick=()=>{box.hidden=false;info.textContent='';paste.focus()};
  $('dailyWorkClose').onclick=()=>{box.hidden=true;paste.value=''};
  $('dailyWorkAppend').onclick=()=>{
   try{
    const items=api.parseWork(paste.value);
    append(items);box.hidden=true;paste.value='';notify('已追加 '+items.length+' 行。请核对各工种合计。');
   }catch(e){info.textContent=e.message;paste.focus()}
  };
  draw();
 }
 function detailsBox(pro){
  const base=pro?'dailyTrades':'dailyUnits';
  const starter=pro?'地坪漆（2条）｜车库：主要未整改内容':'1. 2-601（3条）：主要未整改内容';
  return `<div id="${base}" class="dailyDetails" role="group" aria-labelledby="${base}Title">
   <div class="labelrow"><b id="${base}Title">${pro?'分专业整改进度':'加急户主要未整改内容'}</b>
    <output id="${base}Stats" aria-live="polite"></output></div>
   <div class="hint">${pro?'分专业列明点位和进展，仅选用的专业进入汇报，不重复计入总体。':'一户一行，几项问题可用分号隔开。按房号去重，仅汇总本次明细。'}</div>
   ${pro?`<div class="dailyPresets">${api.trades.slice(0,5).map((s,i)=>button(base+'Preset'+i,'＋ '+s)).join('')}${button(base+'Common','加入五个常用专业')}</div>
    <datalist id="dailyTradeNames">${api.trades.map(s=>'<option value="'+s+'"></option>').join('')}</datalist>`:''}
   <div id="${base}List"></div>
   <div class="dailyActions">${button(base+'Add',pro?'＋ 添加专业':'＋ 添加加急户')}${button(base+'Paste','粘贴明细')}</div>
   <div class="dailyPaste group" id="${base}Box" hidden>
    <label class="field"><span>每行一项，支持常用编号和中英文括号</span>
    <textarea id="${base}Text" rows="4" maxlength="50000" placeholder="${starter}"></textarea></label>
    <div class="hint" id="${base}Status" role="status"></div>
    <div class="dailyActions">${button(base+'Append','追加到明细','primary')}${button(base+'Replace','替换现有明细')}${button(base+'Close','取消')}</div>
   </div>
   ${pro?'':'<label class="check"><input type="checkbox" id="dailyNoUnits">已核实当前无加急户待整改</label>'}
  </div>`;
 }
 function updateDetails(data){
  for(const pro of [false,true]){
   const base=pro?'dailyTrades':'dailyUnits',rows=pro?data.trades:data.urgentUnits;
   const stats=$(base+'Stats');
   if(!stats)continue;
   const count=pro||!rows?null:api.unitStats(rows);
   const summary=pro?(rows?.length?rows.length+' 项':'选填'):!rows?'待填写':
    (count.homes?count.homes+' 户':'待补房号')+' · '+(count.total?count.total+' 条':'条数待核');
   if(stats.textContent!==summary)stats.textContent=summary;
   $(base+'Add').disabled=(rows?.length||0)>=api.maxRows;
   $(base+'Replace').hidden=!rows?.length;
  }
  $('dailyNoUnits').checked=data.urgentUnits?.length===0;
  for(const i of [4,5]){
   const heading=$('dailyHeading'+i),name=api.label(i,data);
   if(heading.textContent!==name)heading.textContent=name;
  }
  const title=data.trades?.length?api.tradeTitle:'分专业整改进度';
  if($('dailyTradesTitle').textContent!==title)$('dailyTradesTitle').textContent=title;
  $('dailyCarryDetailsLabel').hidden=!(data.trades?.length||data.urgentUnits?.length);
 }
 function mountDetails(pro){
  const base=pro?'dailyTrades':'dailyUnits',key=pro?'trades':'urgentUnits';
  const path='daily.'+key,list=$(base+'List'),box=$(base+'Box'),paste=$(base+'Text');
  const item=pro?'专业':'加急户';
  const area=(k,caption,placeholder)=>`<label class="field"><span>${caption}</span>
   <textarea rows="2" maxlength="${api.limits[k]}" data-daily="${k}" placeholder="${placeholder}"></textarea></label>`;
  function card(r,i){
   const panel=document.createElement('div'),id=(pro?'dailyTrade':'dailyUnit')+i;
   panel.className='dailyCard group';
   panel.innerHTML=`<div class="labelrow"><b>${item} ${i+1}</b>${button(id+'Remove','移除')}</div>
    <div class="dailyDetailPair">${pro?field('trade','专业','','选择或填写专业'):field('room','楼栋 / 单元 / 房号','','例 2-601')}${field('count','未整改条数','条')}</div>
    ${pro?field('area','涉及范围或点位','','楼栋、楼层或区域'):''}
    ${area('pending','主要未整改内容','简述现场问题，优先事项写在前面')}
    ${pro?area('progress','进展及下一步（选填）','当前进展、负责单位或下次复查时间'):''}`;
   list.append(panel);
   if(pro)panel.querySelector('[data-daily="trade"]').setAttribute('list','dailyTradeNames');
   bind(panel,r,k=>id+(k==='progress'?'Next':''),path+'.'+i);
   const remove=$(id+'Remove');
   remove.setAttribute('aria-label','移除'+item+' '+(i+1));
   remove.onclick=()=>{
    if(Object.values(r).some(Boolean)&&!confirm('移除第 '+(i+1)+' 条'+item+'明细？不会更改累计数据。'))return;
    formatUI.reindex(path,i);q[key].splice(i,1);
    if(!q[key].length)delete q[key];
    redraw();notifyChange();
    (list.children[i]?.querySelector('input')||$(base+'Add')).focus();
   };
  }
  function redraw(){
   list.replaceChildren();
   (q[key]||[]).forEach(card);
  }
  function notifyChange(){
   $('dailyText').hidden=true;
   updateDetails(q);changedDoc(base);
  }
  function apply(rows,replace=false,focus=true){
   const old=q[key]||[],start=replace?0:old.length;
   if(start+rows.length>api.maxRows)throw Error('每组最多 '+api.maxRows+' 行，请分批整理。');
   if(replace&&old.length&&!confirm('将替换这 '+old.length+' 行'+item+'明细，累计数量保持原值。继续吗？'))return false;
   if(replace&&old.length)formatUI.reindex(path,0,old.length,rows.length);
   q[key]=replace?rows:old.concat(rows);
   if(replace)redraw();else rows.forEach((r,i)=>card(r,start+i));
   notifyChange();
   if(focus){
    const el=list.children[start];
    el?.querySelector(pro&&rows[0]?.trade?'[data-daily="area"]':'input')?.focus();
   }
   return true;
  }
  function add(rows){
   try{apply(rows)}catch(e){notify(e.message)}
  }
  if(pro){
   const common=api.trades.slice(0,5);
   common.forEach((s,i)=>$(base+'Preset'+i).onclick=()=>add([api.trade(s)]));
   $(base+'Common').onclick=()=>{
    const missing=api.missingTrades(q.trades);
    if(!missing.length)return notify('五个常用专业都已添加。');
    add(missing);
   };
  }else $('dailyNoUnits').onchange=e=>{
   if(!e.target.checked)delete q.urgentUnits;
   else if(q.urgentUnits?.length&&!confirm('清空本稿加急户明细并注明当前无加急户待整改？')){
    e.target.checked=false;return;
   }else{
    formatUI.reindex(path,0,q.urgentUnits?.length||0);
    q.urgentUnits=[];
   }
   redraw();notifyChange();
  };
  $(base+'Add').onclick=()=>add([pro?api.trade():api.urgentUnit()]);
  const status=$(base+'Status'),toggle=$(base+'Paste');
  function visible(on){
   toggle.setAttribute('aria-expanded',String(on));box.hidden=!on;
   if(on)paste.focus();else toggle.focus();
  }
  toggle.setAttribute('aria-controls',box.id);toggle.setAttribute('aria-expanded','false');
  toggle.onclick=()=>visible(box.hidden);
  $(base+'Close').onclick=()=>{paste.value=status.textContent='';visible(false)};
  function importRows(replace){
   try{
    const rows=api.parseDetails(paste.value,pro);
    if(!rows.length&&!replace&&q[key]?.length)throw Error('请先核对现有加急户，不能把“无待整改”追加到现有明细。');
    if(!apply(rows,replace,false))return;
    paste.value=status.textContent='';visible(false);
    notify('已录入 '+rows.length+' 行'+item+'明细，请核对后再导出。');
   }catch(e){status.textContent=e.message;paste.focus()}
  }
  paste.oninput=()=>{
   status.textContent='';
   if(!paste.value.trim())return;
   try{
    const rows=api.parseDetails(paste.value,pro);
    if(pro){status.textContent='已识别 '+rows.length+' 项。';return}
    const info=api.unitStats(rows);
    status.textContent='已识别 '+rows.length+' 行'+(info.homes?'、'+info.homes+' 户':'')+(info.total?'、'+info.total+' 条':'')+'。'+(info.notes[0]||'');
   }catch(e){status.textContent=e.message}
  };
  $(base+'Append').onclick=()=>importRows(false);$(base+'Replace').onclick=()=>importRows(true);
  redraw();
 }
 function firms(){
  const list=$('dailyFirms');
  list.replaceChildren();
  $('dailyOmit').checked=q.omitCoordination;
  $('dailyNone').checked=!q.firms.length&&!q.omitCoordination;
  $('dailyAddFirm').hidden=!q.firms.length;
  q.firms.forEach((f,i)=>{
   const id='dailyFirm'+i,el=document.createElement('div');
   el.className='dailyCard group';
   el.innerHTML=`<div class="labelrow"><b>施工单位 ${i+1}</b>${button(id+'Remove','移除单位')}</div>
    <div class="group">${field('name','施工单位名称')}${field('range','涉及范围','','楼栋、单元或房号')}</div>
    <div class="dailyIssues"></div>
    <div class="dailyActions">${button(id+'Add','＋ 添加问题')}</div>
    <div class="dailyGrid two">${field('homes','涉及户数','户')}${field('total','问题合计','条')}</div>
    ${field('reason','需协调原因')}${field('request','请地产协调事项')}
    <div class="dailyGrid">${field('dueMonth','反馈月','月')}${field('dueDay','反馈日','日')}${field('dueHour','几点前','时')}</div>`;
   list.append(el);
   bind(el,f,k=>{
    if(k==='name'||k==='range')return id;
    if(k==='homes'||k==='total')return id+'Issues';
    return id+(k==='reason'?'Reason':'Request');
   },'daily.firms.'+i);
   const remove=$(id+'Remove');remove.hidden=q.firms.length===1;
   remove.onclick=()=>{
    if(JSON.stringify(f)!==JSON.stringify(api.firm())&&!confirm('移除第 '+(i+1)+' 家单位及其明细？'))return;
    formatUI.reindex('daily.firms',i);q.firms.splice(i,1);firms();changedDoc('daily4');
   };
   const issues=el.querySelector('.dailyIssues');
   function rebuild(){
    issues.replaceChildren();
    f.issues.forEach((item,j)=>{
     const row=document.createElement('div');row.className='dailyIssue';
     row.innerHTML=field('label','具体问题 '+(j+1))+field('count','数量','条')+button(id+'Delete'+j,'×');
     bind(row,item,id+'Issues','daily.firms.'+i+'.issues.'+j);
     const del=row.querySelector('button');
     del.setAttribute('aria-label','移除问题 '+(j+1));del.disabled=f.issues.length===1;
     del.onclick=()=>{
      if((item.label||item.count)&&!confirm('移除问题 '+(j+1)+' 及其数量？'))return;
      formatUI.reindex('daily.firms.'+i+'.issues',j);f.issues.splice(j,1);rebuild();changedDoc(id+'Issues');
     };
     issues.append(row);
    });
   }
   rebuild();
   $(id+'Add').onclick=()=>{
    if(f.issues.length>=30)return notify('每家单位最多 30 项问题。');
    f.issues.push(api.issue());rebuild();changedDoc(id+'Issues');
    issues.lastElementChild.querySelector('input').focus();
   };
  });
 }
 const rollSource=()=>[api.digits($('dailyRollYear').value.trim()),q.month.padStart(2,'0'),q.day.padStart(2,'0')].join('-');
 function rolling(settings){
  const from=$('dailyRollYear');
  if(settings){
   $('dailyCarryOptions').open=settings.open;
   $('dailyRetain').checked=settings.firms;
   $('dailyCarryDetails').checked=settings.details;
   if(settings.year!=null){from.value=settings.year;from.dataset.manual='1'}
  }
  from.oninput=()=>{from.dataset.manual='1';difference(q)};
  $('dailyContinue').onclick=()=>{
   if(!q.month||!q.day){
    notify('请先打开上日草稿，核对项目、月份和日期。');
    root.querySelector('[data-daily="month"]').focus();return;
   }
   $('dailyRoll').click();
  };
  $('dailyRoll').onclick=()=>{
   try{
    const src=projectDocs.normalize(getDocument());
    const iso=rollSource();
    const firms=$('dailyRetain').checked&&q.firms.length>0,details=$('dailyCarryDetails').checked&&!$('dailyCarryDetailsLabel').hidden;
    const fresh=projectDocs.blank(api.kind);
    fresh.daily=api.nextDay(src.daily,iso,firms,details);
    fresh.title=api.title(fresh.daily);fresh.embed=src.embed;fresh.pageStyle=src.pageStyle;
    if(src.typography)fresh.typography=src.typography;
    const issues=api.reconcile(src.daily).notes;
    if(!confirm(iso+' → '+api.plusDay(iso)+'，项目为“'+fresh.daily.project+'”。\n仅带入累计数据'+(q.workRates?.length?'、单位与工种累计':'')+(firms?'、单位名称、范围与问题类别':'')+(details?'、待复核的房号与专业问题描述（条数和进展留空）':'')+'。当日实绩、时限、状态分布均待填。'+(issues.length?'\n上日仍有提示：'+issues.slice(0,2).join(''):'')+'\n请核对年份，确认另起一份？'))return;
    if(choose(api.kind,fresh,true))root.querySelector('[data-daily="added"]').focus();
   }catch(e){
    $('dailyCarryOptions').open=true;from.focus();notify(e.message);
   }
  };
  $('dailyDiff').hidden=!q.previous;
  $('dailyUnlink').onclick=()=>{
   const prior=q.previous;
   const warning=letterTools.projectKey(prior.project)!==letterTools.projectKey(q.project)?'项目已改变。解除后，原项目的数字和明细仍在本稿中。若需从空白开始，请取消并点“新建空白日报”。\n':'';
   if(!confirm(warning+'解除与“'+prior.project+'” '+prior.date+' 的关联，保留本稿已填内容。继续吗？'))return;
   q.previous=null;refresh('dailyTitle');
  };
  $('dailyApply').onclick=()=>{
   const {changes}=api.comparison(q);
   if(!changes.length)return notify('暂无可复算的变更。');
   const list=changes.map(r=>r.label+'　'+(q[r.key]||'空白')+' → '+r.expected).join('\n');
   const manual=q.salesAuto&&changes.some(r=>r.key==='total'||r.key==='closed');
   const warning=manual?'总体将切换为手填，已售和未售明细不会随之更新，请另行核对。\n':'';
   if(!confirm(warning+'仅按上日累计加今日已填增量计算，若存在历史补录或重新开单，请取消并手填。\n'+list+'\n应用以上结果？'))return;
   for(const {key,expected} of changes){
    if(key==='total'||key==='closed')q.salesAuto=false;
    q[key]=expected;
   }
   api.calculate(q);refresh('daily0');
  };
  difference(q);
 }
 function difference(data){
  const from=$('dailyRollYear');
  if(!from.dataset.manual)from.value=api.carryYear(data,letterTools.today());
  const iso=rollSource(),caption=$('dailyCarryCaption');
  let preview='沿用范围与上日年份',blocked='';
  if(data.month&&data.day&&data.project.trim()){
   try{preview+='　'+iso+' → '+api.carryDate(data,iso)}
   catch(e){preview+='　请核对项目和日期';blocked=e.message}
  }
  if(caption.textContent!==preview)caption.textContent=preview;
  if(!data.previous)return;
  const field=$('dailyDelta'),prior=data.previous;
  const comparison=api.comparison(data);
  const reminder=!blocked&&comparison.reminder?'\n'+comparison.reminder.label:'';
  const s='关联项目　'+prior.project+'\n'+(blocked?prior.date+'。'+blocked:api.difference(data))+reminder;
  if(field.textContent!==s)field.textContent=s;
  $('dailyApply').disabled=!!blocked||!comparison.changes.length;
  $('dailyRoll').disabled=$('dailyContinue').disabled=!!blocked||comparison.blocked===true;
 }
 function write(d,settings){
  q=d.daily||null;
  root.replaceChildren();
  if(!q)return;
  const notes=['填总数和已销项数，自动计算未销项、销项率和未整户销项。','','每条未销项问题只计入一种当前状态。','加急销项按条算，销户按整户算。只填已复查通过并正式销项的数据，加急不与总体相加。','',''];
  root.innerHTML=`<div class="dailyIdentity">${field('project','项目名称')}${field('month','汇报月','月')}${field('day','汇报日','日')}</div>
   <div class="dailyActions">${button('dailyReadLedger','从问题台账汇总')}${button('dailyToday','填入今天')}${button('dailyNext','新建空白日报')}${button('dailyContinue','沿用上日报表，只更新日期和数字')}${button('dailyFill','补齐合计')}${button('dailyCopy','复制日报','')}</div>
   <nav class="dailyActions dailyJump" aria-label="快速定位">${button('dailyGoSales','已售 / 未售')}${button('dailyGoWork','单位工种')}${button('dailyGoUnits','加急户明细')}${button('dailyGoTrades','分专业整改')}${button('dailyGoFirms','地产协调')}${button('dailyGoNext','下一步安排')}</nav>
   <details class="dailyCarry" id="dailyCarryOptions"><summary id="dailyCarryCaption">沿用范围与上日年份</summary>
    <div class="group"><label class="field"><span>这份日报的年份（用于校验跨年和闰日）</span>
    <input id="dailyRollYear" inputmode="numeric" maxlength="4"></label>
    <label class="check"><input type="checkbox" id="dailyRetain">沿用施工单位、范围及问题类别，数量与期限留空</label>
    <label id="dailyCarryDetailsLabel" class="check"><input type="checkbox" id="dailyCarryDetails">沿用加急户与专业问题，条数和进展重新核对</label>
    <div class="hint">保留总体、加急、已售、未售和单位工种的累计数据。今日进度、状态分布和计划需要重新填写。年份只用于核对，不印在标题上。</div>
    ${button('dailyRoll','按本日累计另起次日','primary')}</div></details>
   <div id="dailyDiff" class="dailyCarry" hidden><p id="dailyDelta" class="hint" role="status"></p><div class="dailyActions">
   ${button('dailyApply','按上日和今日增量复算') }${button('dailyUnlink','解除关联')}</div></div>
   <textarea aria-label="日报纯文字" id="dailyText" readonly hidden></textarea>
   <div class="hint" id="dailyHint">留空显示下划线，已核实为零请填 0。“补齐合计”只补空白的复查合计和单位问题合计。</div>
   <div id="dailyReview" role="status" hidden></div>
   ${api.sections.map(([title,fields],i)=>`<section aria-labelledby="dailyHeading${i}"><h3 id="dailyHeading${i}">${title}</h3>
    ${notes[i]?'<div class="hint">'+notes[i]+'</div>':''}
    ${i===4?`<label class="check"><input type="checkbox" id="dailyOmit">本稿不列空白协调栏</label>
      <label class="check"><input type="checkbox" id="dailyNone">已核实今日无须地产协调</label><div id="dailyFirms"></div>${button('dailyAddFirm','＋ 添加施工单位')}`:
     `<div class="dailyGrid ${i===0?'overview':[2,5].includes(i)?'two':''}">${Object.entries(fields).map(([k,label])=>field(k,label,units[k]||'条')).join('')}</div>`}
    ${i===0?rateFields():i===3?detailsBox(false)+detailsBox(true):''}
   </section>`).join('')}
   <div id="dailyEnd" class="group"><output id="dailySummary" class="hint"></output>
    <div class="dailyActions">${button('dailyFillEnd','补齐合计')}${button('dailyCopyEnd','复制日报','')}</div>
    <details><summary>Word 字体与页码</summary><div class="group">
     <label class="check"><input type="checkbox" id="dailyEmbed">嵌入允许的仿宋和宋体</label>
     <label class="field"><span>页码</span><select id="dailyPage"><option value="none">不显示</option><option value="total">第 1 页 共 2 页</option><option value="dash">— 1 —</option></select></label>
    </div></details></div>`;
  showResults(api.calculate(q));
  bind(root.firstElementChild,q,'dailyTitle');
  root.querySelectorAll('section').forEach((el,i)=>bind(el,q,'daily'+i));
  mountRates();mountDetails(false);mountDetails(true);updateDetails(q);
  for(const [from,to] of [['Sales','dailySales'],['Work','dailyWorkRates'],['Units','dailyUnits'],['Trades','dailyTrades'],['Firms','dailyHeading4'],['Next','dailyHeading5']]){
   const jump=$('dailyGo'+from),target=$(to);
   jump.setAttribute('aria-controls',to);target.tabIndex=-1;
   jump.onclick=()=>{target.scrollIntoView({block:'start'});target.focus({preventScroll:true})};
  }
  firms();
  rolling(settings);
  root.oninput=()=>{$('dailyText').hidden=true};
  $('dailyEmbed').checked=d.embed;$('dailyPage').value=d.pageStyle;
  $('dailyEmbed').onchange=()=>{input('embed').checked=$('dailyEmbed').checked;changedDoc('embed')};
  $('dailyPage').onchange=()=>{input('pageStyle').value=$('dailyPage').value;changedDoc('pageStyle')};
  $('dailyReadLedger').onclick=()=>openDailyLedger(getDocument,draft=>choose(api.kind,draft,true));
  $('dailyToday').onclick=()=>{
   const [,m,day]=letterTools.today().split('-');
   const changed=q.month&&q.day&&(+q.month!==+m||+q.day!==+day);
   const recorded=[1,2,5].some(i=>Object.keys(api.sections[i][1]).some(k=>q[k]))||q.urgentToday||q.affected||
    q.urgentUnits||q.trades||!q.firms.length||q.firms.some(f=>Object.entries(f).some(([key,v])=>
     key==='issues'?v.some(r=>r.label||r.count):!!v));
   if(changed&&recorded&&!confirm('“填入今天”只改日期，会保留本稿已有的实绩、明细、协调内容和计划。若要另起次日报表，请取消并选择“沿用上日报表”。确认只改日期？'))return;
   q.month=String(+m);q.day=String(+day);refresh('dailyTitle');
  };
  $('dailyNext').onclick=()=>{
   if(!confirm('只保留项目名称、字体与页码设置，清空日期、数量、加急户、专业明细、施工单位和协调内容。请先保存需要留存的日报。继续吗？'))return;
   const fresh=projectDocs.blank(api.kind);
   fresh.daily.project=q.project;fresh.embed=input('embed').checked;fresh.pageStyle=input('pageStyle').value;
   if(choose(api.kind,fresh,true))$('dailyFields').querySelector('[data-daily="month"]').focus();
  };
  $('dailyOmit').onchange=()=>{
   const omit=$('dailyOmit').checked;
   if(omit&&q.firms.length&&JSON.stringify(q.firms)!==JSON.stringify([api.firm()])){
    $('dailyOmit').checked=false;
    return notify('本栏含已填内容或自定义行，请先核对。已保留原文。');
   }
   q.omitCoordination=omit;q.firms=omit?[]:[api.firm()];firms();changedDoc('daily4');
  };
  $('dailyNone').onchange=()=>{
   if($('dailyNone').checked&&q.firms.length&&JSON.stringify(q.firms)!==JSON.stringify([api.firm()])&&!confirm('清空本稿的施工单位及所有协调明细，标记为今日无须协调？')){
    $('dailyNone').checked=false;return;
   }
   if(q.firms.length)formatUI.reindex('daily.firms',0,q.firms.length);
   q.omitCoordination=false;q.firms=$('dailyNone').checked?[]:[api.firm()];firms();changedDoc('daily4');
  };
  $('dailyAddFirm').onclick=()=>{
   if(q.firms.length>=30)return notify('最多可登记 30 家施工单位。');
   q.firms.push(api.firm());firms();changedDoc('daily4');
   $('dailyFirms').lastElementChild.querySelector('input').focus();
  };
  $('dailyFill').onclick=$('dailyFillEnd').onclick=()=>{
   const {filled,notes}=api.reconcile(q,true);
   if(filled)refresh();
   notify((filled?'已补入 '+filled+' 个空格。':'没有可以复算的空格。')+(notes.length?'请核对提示的差异。':''));
  };
  $('dailyCopy').onclick=$('dailyCopyEnd').onclick=copy;
 }
 function refresh(target){
  const top=document.querySelector('.editor').scrollTop;
  // Rebuilding fields after filling a sum or applying today's increments
  // must not discard an explicitly chosen year or carry-over options.
  const from=$('dailyRollYear');
  const settings={year:from.dataset.manual?from.value:null,open:$('dailyCarryOptions').open,
   firms:$('dailyRetain').checked,details:$('dailyCarryDetails').checked};
  write(getDocument(),settings);document.querySelector('.editor').scrollTop=top;changedDoc(target);
 }
 function update(d){
  showResults(d.daily);difference(d.daily);updateDetails(d.daily);workResults(d.daily);
  const {notes}=api.reconcile(d.daily);
  const out=$('dailyReview'),summary=$('dailySummary');
  const message=notes.slice(0,4).join('\n')+(notes.length>4?'\n另有 '+(notes.length-4)+' 项待核对，请点击“检查排版”逐项查看。':'');
  if(out.textContent!==message)out.textContent=message;
  out.hidden=!message;
  const fields=root.querySelectorAll('[data-daily]'),n=Array.from(fields).filter(el=>!el.value.trim()&&!['area','progress',...api.salesInput,'urgentFull'].includes(el.dataset.daily)&&!el.closest('#dailyFirms')).length;
  summary.textContent=(n?'还有 '+n+' 个空格，导出后可继续填写。':'各栏已填。')+(notes.length?'\n'+message:'');
 }
 function copy(){
  try{
   const {d}=projectDocs.prepare(getDocument());$('report').textContent='';
   if(!documentCheck.inspect(d,null,true))return;
   return filing.copyMessage(api.plain(d.daily),d,$('dailyText'),'已复制日报正文，未发送。');
  }catch(e){notify(e.message)}
 }
 return {get:()=>q,write,update};
}
