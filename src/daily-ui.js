// Mount the daily inputs only while this kind is active. All interpolated markup
// comes from the template. User values, including imported firm names, use .value.
function makeDailyFields({input,changedDoc,choose,getDocument}){
 const api=dailyReport,root=$('dailyFields');
 let q=null;
 const button=(id,s,cls='link')=>`<button id="${id}" class="${cls}" type="button">${s}</button>`;
 const outputs=[...api.balances,['rate','total','closed']];
 function showResults(data){
  for(const [k,a,b] of outputs){
   const out=root.querySelector('[data-result="'+k+'"]');
   const value=data[k]||(+data[b]>+data[a]&&data[a]!==''?'请核对':'待计算');
   if(out.textContent!==value)out.textContent=value;
  }
 }
 const field=(k,label,unit='',hint='')=>{
  const calc=outputs.find(r=>r[0]===k);
  if(calc){
   const id='daily'+k[0].toUpperCase()+k.slice(1);
   const desc=({open:'累计问题 − 累计正式销项',partial:'累计涉及户数 − 整户销项',urgentOpen:'加急问题 − 加急累计正式销项',rate:'累计正式销项 ÷ 累计问题 × 100%'})[k];
   return `<div class="field"><span id="${id}Label">${label}（自动）</span><span class="dailyValue"><output class="dailyResult" data-result="${k}" id="${id}" aria-labelledby="${id}Label" title="${desc}"></output>${k==='rate'?'':'<small>'+unit+'</small>'}</span></div>`;
  }
  const numeric=!!unit;
  return `<label class="field"><span>${label}</span><span class="dailyValue">
   <input ${k==='project'?'list="siteNames" ':''}data-daily="${k}" maxlength="${api.limits[k]||8}" ${numeric?'inputmode="numeric"':''} placeholder="${hint||(numeric?'—':'')}">${unit?'<small>'+unit+'</small>':''}
  </span></label>`;
 };
 const units={homes:'户',full:'户',partial:'户',returnedFirms:'家',urgentHomes:'户',affected:'户'};
 function bind(box,obj,target,path='daily'){
  for(const el of box.querySelectorAll('[data-daily]')){
   const k=el.dataset.daily;
   el.dataset.richPath=path+'.'+k;
   const field=typeof target==='function'?target(k):target;
   el.value=obj[k];
   const commit=()=>{
    const v=el.inputMode?api.digits(el.value.trim()):el.value;
    if(el.inputMode&&!api.valid(k,v)){
     el.value=obj[k];return notify('请只填整数，未核实的数字可以留空。');
    }
    if(el.value!==v)el.value=v;
    obj[k]=v;
    if(obj===q&&outputs.some(([,a,b])=>k===a||k===b))showResults(api.calculate(q));
    changedDoc(field);
   };
   el.oninput=e=>{if(!e.isComposing)commit()};
   el.oncompositionend=commit;
   el.onfocus=()=>followInput(field);
  }
 }
 function firms(){
  const list=$('dailyFirms');
  list.replaceChildren();
  $('dailyNone').checked=!q.firms.length;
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
 function write(d){
  q=d.daily||null;
  root.replaceChildren();
  if(!q)return;
  const notes=['填总数和已销项数，自动计算未销项、销项率和未整户销项。','','每条未销项问题只计入一种当前状态。','加急未销项自动计算。加急已计入总体，不重复累加。','',''];
  root.innerHTML=`<div class="dailyIdentity">${field('project','项目名称')}${field('month','汇报月','月')}${field('day','汇报日','日')}</div>
   <div class="dailyActions">${button('dailyToday','填入今天')}${button('dailyNext','另起一天')}${button('dailyFill','补齐合计')}${button('dailyCopy','复制日报','')}</div>
   <textarea aria-label="日报纯文字" id="dailyText" readonly hidden></textarea>
   <div class="hint" id="dailyHint">留空显示下划线，已核实为零请填 0。“补齐合计”只补空白的复查合计和单位问题合计。</div>
   <div id="dailyReview" role="status" hidden></div>
   ${api.sections.map(([title,fields],i)=>`<section aria-labelledby="dailyHeading${i}"><h3 id="dailyHeading${i}">${title}</h3>
    ${notes[i]?'<div class="hint">'+notes[i]+'</div>':''}
    ${i===4?`<label class="check"><input type="checkbox" id="dailyNone">今日无须地产协调</label><div id="dailyFirms"></div>${button('dailyAddFirm','＋ 添加施工单位')}`:
     `<div class="dailyGrid ${i===0?'overview':[2,5].includes(i)?'two':''}">${Object.entries(fields).map(([k,label])=>field(k,label,units[k]||'条')).join('')}</div>`}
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
  firms();
  root.oninput=()=>{$('dailyText').hidden=true};
  $('dailyEmbed').checked=d.embed;$('dailyPage').value=d.pageStyle;
  $('dailyEmbed').onchange=()=>{input('embed').checked=$('dailyEmbed').checked;changedDoc('embed')};
  $('dailyPage').onchange=()=>{input('pageStyle').value=$('dailyPage').value;changedDoc('pageStyle')};
  $('dailyToday').onclick=()=>{
   const [,m,day]=letterTools.today().split('-');
   q.month=String(+m);q.day=String(+day);refresh('dailyTitle');
  };
  $('dailyNext').onclick=()=>{
   if(!confirm('只保留项目名称、字体与页码设置，清空日期、数量、施工单位和协调内容。请先保存需要留存的日报。继续吗？'))return;
   const fresh=projectDocs.blank(api.kind);
   fresh.daily.project=q.project;fresh.embed=input('embed').checked;fresh.pageStyle=input('pageStyle').value;
   if(choose(api.kind,fresh,true))$('dailyFields').querySelector('[data-daily="month"]').focus();
  };
  $('dailyNone').onchange=()=>{
   if($('dailyNone').checked&&JSON.stringify(q.firms)!==JSON.stringify([api.firm()])&&!confirm('清空本稿的施工单位及所有协调明细，标记为今日无须协调？')){
    $('dailyNone').checked=false;return;
   }
   q.firms=$('dailyNone').checked?[]:[api.firm()];firms();changedDoc('daily4');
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
  write(getDocument());document.querySelector('.editor').scrollTop=top;changedDoc(target);
 }
 function update(d){
  showResults(d.daily);
  const {notes}=api.reconcile(d.daily);
  const out=$('dailyReview'),summary=$('dailySummary');
  const message=notes.join('\n');
  if(out.textContent!==message)out.textContent=message;
  out.hidden=!message;
  const fields=root.querySelectorAll('[data-daily]'),n=Array.from(fields).filter(el=>!el.value.trim()).length;
  summary.textContent=(n?'还有 '+n+' 个空格，导出后可继续填写。':'各栏已填。')+(notes.length?'\n'+message:'');
 }
 async function copy(){
  let value;
  try{
   const {d}=projectDocs.prepare(getDocument());$('report').textContent='';
   if(!documentCheck.inspect(d,null,true))return;
   value=api.plain(d.daily);
  }catch(e){return notify(e.message)}
  const box=$('dailyText');
  try{
   await navigator.clipboard.writeText(value);
  }catch(_){
   if(!box.isConnected)return;
   box.value=value;box.hidden=false;box.focus();box.select();
   try{if(!document.execCommand('copy'))throw Error();box.hidden=true}
   catch(_){return notify('日报文字已选中，请按系统的复制快捷键。')}
  }
  notify('已复制日报正文，可粘贴到微信或其他文档。');
 }
 return {get:()=>q,write,update};
}
