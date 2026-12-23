// Special templates share the general editor's draft lifecycle and output actions.
function makeProjectSections({form,visible,input,changedDoc,choose,getDocument,kind}){
 const sheetFields=makeSheetFields({input,changedDoc,choose});
 const contractFields=makeContractFields({input,changedDoc,choose});
 const dailyFields=makeDailyFields({input,changedDoc,choose,getDocument});
 const rectControls=[...form.querySelectorAll('[data-rect]')];
 const requestFields=Array.from(form.querySelectorAll('[data-request]'));
 const getRequest=()=>Object.fromEntries(requestFields.map(el=>[el.dataset.request,el.value]));
 for(const name of Object.keys(projectRequest.presets))$('requestCategory').add(new Option(name,name));
 let suggestedTitle='';
 function requestGuide(q){
  const [,body,terms]=projectRequest.presets[q.category];
  $('docBody').placeholder=body;
  $('requestTerms').placeholder=terms;
  $('termsLabel').textContent=({消杀服务合同:'服务周期、频次、价款与结算',物业责任险:'保险期限、责任范围、限额与保费',保安服务外包:'服务期限、人员配置、费用与结算'})[q.category]||'费用及主要条件';
 }
 for(const el of requestFields)el.oninput=()=>{
  const field=el.dataset.request;
  if(field==='serial'||field==='year')el.value=el.value.replace(/\D/g,'');
  if(field==='project'||field==='category'){
   const q=getRequest(),title=input('title');
   const next=projectRequest.title(q);
   if(!title.value||title.value===suggestedTitle)title.value=next;
   suggestedTitle=next;
   requestGuide(q);
  }
  changedDoc(({center:'issuer',year:'number',serial:'number',project:'title',category:'title'})[field]||field);
 };
 $('anotherRequest').onclick=()=>{
  if(!confirm('另起一份会保留项目、单位、类别和纸型，清空文号、正文、金额和附件。请先保存需要留存的草稿。继续吗？'))return;
  const d=projectDocs.nextRequest(getDocument());
  choose(d.kind,d,true);$('requestSerial').focus();notify('已另起请示，请核对新文号、主送和日期。');
 };
 const rinput=name=>rectControls.find(el=>el.dataset.rect===name);
 const isRect=()=>kind()===rectification.kind,isJob=()=>kind()===maintenance.kind;
 const tip=(id,message)=>{if($(id).textContent!==message)$(id).textContent=message;visible(id,!!message)};
 let job;
 for(const el of rectControls){
  const k=el.dataset.rect;
  if(rectification.schema[k])el.maxLength=rectification.schema[k];
  el.oninput=()=>{
   if(k==='serial')el.value=el.value.replace(/\D/g,'');
   changedDoc(({room:'title',serial:'number',handDate:'issuer',seal:'issuer',log:'receipt',reply:'due'})[k]||k);
  };
 }
 $('rectPreset').add(new Option('常用标题',''));
 for(const s of rectification.titles)$('rectPreset').add(new Option(s,s));
 $('rectPreset').onchange=()=>{
  const v=$('rectPreset').value;
  if(v){
   const d=getDocument();
   rectification.chooseTitle(d,v);
   for(const field of ['title','to','closing'])input(field).value=d[field];
   rinput('receipt').value=d.rect.receipt;
   $('quickClose').textContent=rectification.defaults(v).closing;
   changedDoc('title');
  }
  $('rectPreset').value='';
 };
 const library=$('rectCase'),place=$('rectPlace'),message=$('rectScript');
 let group;
 rectification.cases.forEach(({category,label},i)=>{
  if(group?.label!==category){group=document.createElement('optgroup');group.label=category;library.append(group)}
  group.append(new Option(label,String(i)));
 });
 const tone=$('rectTone');
 let selected='',custom={message:'',revisit:''};
 const keepScripts=()=>!custom.message&&!custom.revisit||confirm('切换或取消事项会清除本项手改的沟通话术，已追加的正文不变。继续吗？');
 function previewCase(){
  const item=rectification.draftCase(library.value,place.value);
  visible('rectLibrary',!!item);
  message.value=custom[tone.value]||item?.[tone.value]||'';
  visible('rectEdited',!!custom[tone.value]);
  if(item)$('rectSample').textContent='现场情况　'+item.body+'\n整改要求　'+item.actions+'\n复查资料　'+item.review;
 }
 function loadCase(r){
  const index=r?.caseName?rectification.cases.findIndex(c=>c.label===r.caseName):-1;
  selected=library.value=index<0?'':String(index);
  place.value=r?.position||'';tone.value=r?.tone||'message';
  custom={message:r?.message||'',revisit:r?.revisit||''};previewCase();
 }
 library.onchange=()=>{
  if(!keepScripts()){library.value=selected;return}
  loadCase({caseName:rectification.cases[library.value]?.label});changedDoc('');
 };
 message.oninput=()=>{
  custom[tone.value]=message.value;visible('rectEdited',true);changedDoc('');
 };
 tone.onchange=place.oninput=()=>{previewCase();changedDoc('')};
 $('rectResetScript').onclick=()=>{
  if(custom[tone.value]&&!confirm('恢复当前话术的建议文字？'))return;
  custom[tone.value]='';previewCase();changedDoc('');
 };
 $('rectClearCase').onclick=()=>{if(keepScripts()){loadCase();changedDoc('')}};
 $('rectAddCase').onclick=()=>{
  if(!isRect()||library.value==='')return;
  if($('rectWhole').checked)return notify('当前为整篇排版。切换为分项填写后可追加，完整原文会保留。');
  const item=rectification.draftCase(library.value,place.value),updates=[];
  for(const key of ['body','actions','review']){
   const el=key==='body'?$('docBody'):rinput(key);
   if(el.value.split('\n').some(s=>s.trim()===item[key]))continue;
   const next=[el.value.trimEnd(),item[key]].filter(Boolean).join('\n');
   if(next.length>(key==='body'?projectDocs.schema.body:rectification.schema[key]))return notify('文字过长，请先精简已有内容。');
   updates.push([el,next]);
  }
  if(!updates.length)return notify('本项已有相同内容，未重复添加。');
  for(const [el,next] of updates)el.value=next;
  changedDoc('docBody');notify('已追加，请核对现场情况，并按实际填写时限。');
 };
 $('rectCopy').onclick=()=>{
  if(!isRect()||!message.value.trim())return notify('请先填写沟通内容。');
  return filing.copyMessage(message.value,getDocument(),message,'已复制沟通话术，未发送。');
 };
 $('rectWhole').onchange=()=>{
  if($('rectWhole').checked&&rectification.extra.some(k=>rinput(k).value.trim())){
   $('rectWhole').checked=false;
   return notify('分项中已有内容。请先将分项文字整理到正文并清空分项，避免遗漏。');
  }
  syncMode();changedDoc('docBody');
 };
 function syncMode(){
  const whole=$('rectWhole').checked;
  $('rectAddCase').disabled=whole;
  visible('rectSections',!whole);visible('outline',whole);
  $('bodyLabel').textContent=whole?'完整正文 *':'现场情况 *';
  $('docBody').placeholder=whole?'正文包含整改要求、期限和复查等内容。':'按巡查记录填写时间、位置、发现的情况及证据。不要把待核事项写成结论。';
 }
 function get(d){
  if(isRect()){
   const r={mode:$('rectWhole').checked?'whole':'fields'};
   for(const el of rectControls)r[el.dataset.rect]=el.type==='checkbox'?el.checked:el.value;
   d.rect={...r,...custom,caseName:rectification.cases[selected]?.label||'',position:place.value,tone:tone.value};
  }
  if(isJob())d.job=job;
  if(workForms.records.has(kind())){d.sheet=sheetFields.get();d.title=kind()}
  if(kind()===projectContract.kind){d.contract=contractFields.get();d.title=projectContract.title(d.contract)}
  if(dailyReport.handover.matches(kind())){d.handover=dailyFields.get();d.title=dailyReport.handover.title(d.handover)}
  if(kind()===dailyReport.kind){d.daily=dailyFields.get();d.title=dailyReport.title(d.daily)}
  if(kind()===projectRequest.kind)d.request=getRequest();
 }
 function write(d){
  loadCase(d.rect);sheetFields.write(d);
  contractFields.write(d);
  dailyFields.write(d);
  if(d.request){
   for(const el of requestFields)el.value=d.request[el.dataset.request];
   suggestedTitle=projectRequest.title(d.request);
  }
  if(d.rect){
   for(const el of rectControls){
    if(el.type==='checkbox')el.checked=d.rect[el.dataset.rect];
    else el.value=d.rect[el.dataset.rect];
   }
   $('rectWhole').checked=d.rect.mode==='whole';
   $('rectDetails').open=!!(d.number||d.rect.phone);
   $('extraTerms').open=!!(d.rect.late||d.rect.service);
  }
  if(d.job){
   job=d.job;
   $('jobDate').value=d.date;$('jobProject').value=job.project;
   $('jobPrecision').value=job.precision;$('jobKeep').checked=job.keepSource;
   rebuild();
  }else{job=null;$('jobAreas').replaceChildren()}
 }
 function sync(d){
  visible('sheetFields',!!d.sheet);
  visible('contractFields',!!d.contract);visible('parseDraft',!d.contract&&!d.sheet&&!dailyReport.handover.group.is(d.handover));visible('profiles',!d.contract&&!d.sheet);
  visible('dailyFields',!!(d.daily||d.handover));visible('generalFields',!d.daily&&!d.handover&&!d.contract&&!d.sheet);
  const rect=!!d.rect,work=!!d.job,request=!!d.request;
  for(const id of ['requestFields','requestMain','requestCenterField'])visible(id,request);
  visible('layoutFields',!request);
  form.classList.toggle('requestForm',request);
  if(request)$('recordOptions').before($('brandField'));
  else $('recordOptions').append($('brandField'));
  $('brandLabel').textContent=request?'页眉使用北方物业标识':'使用原表的北方物业和金钥匙标识';
  for(const id of ['rectFields','rectPreset','rectMain','rectSign'])visible(id,rect);
  for(const id of ['jobFields','jobMain'])visible(id,work);
  form.classList.toggle('rectForm',rect);
  form.classList.toggle('jobForm',work);
  input('layout').disabled=rect||work||request;
  visible('dateField',!work);visible('outline',!work&&!request);visible('docHeading',!work&&!request);
  $('dateText').textContent=rect?'打印落款日期':work?'落款显示统计日':'显示日期';
  $('contactLabel').textContent=rect?'发文单位联系电话':'联系方式';
  $('bodyTip').textContent=work?'每行一项，按顺序自动编号。':'每行一段，行首加 ## 和空格可加粗小标题';
  if(rect){
   $('quickClose').textContent=rectification.defaults(d.title).closing;
   $('rectNumber').prepend($('docNumber'));$('rectSign').prepend($('contactField'));
   input('number').placeholder='默认按单位、日期和流水号生成，填此栏可覆盖';
   $('docTo').placeholder='业主、房屋使用人或施工负责人';
   $('toLabel').textContent='收件人 *';
   $('docTitle').placeholder='如 装修整改通知书，房号另填';
   syncMode();syncNumber(d);
   visible('handField',!d.showDate);
  }else{
   $('recordOptions').before($('docNumber'));$('attachmentOptions').append($('contactField'));
   input('number').placeholder='填写完整编号，留空不显示';
  }
  if(request){
   visible('gridDetails',false);
   $('bodyLabel').textContent='请示缘由与拟办方案 *';
   $('bodyTip').textContent='按回车分段。下面两栏会接在正文后。';
   $('docIssuer').placeholder='公司全称';
   $('docTitle').placeholder='关于……的请示';
   input('number').placeholder='留空自动组合，填写后覆盖页眉文号';
   $('optionsTitle').textContent='自定文号、标识、附件与字体';
   requestGuide(d.request);
  }else if(work){
   visible('publicFields',false);visible('docNumber',false);visible('closingField',false);visible('gridDetails',false);
   $('bodyLabel').textContent='三、需重点协调及督办事项 *';
   $('docBody').placeholder='事项名称：需要谁协调、尚存困难、下一步安排和目标时间。';
   $('docTitle').placeholder='填写项目名称后自动生成，可修改';
   $('docIssuer').placeholder='原稿无落款，需要署名时填写';
  }else{
   visible('gridDetails',!rect);
   $('docIssuer').placeholder=rect?'填写项目物业服务中心全称':'如 项目客户服务中心';
  }
 }
 function syncNumber(d){
  rinput('serial').disabled=!!d.number.trim();
  rinput('serial').placeholder=d.number.trim()?'使用自定编号':'留空可手写';
 }
 function update(d){
  if(d.sheet)return sheetFields.update(d);
  if(d.contract)return contractFields.update(d);
  if(d.daily||d.handover)return dailyFields.update(d);
  if(d.request){
   const q=d.request,custom=!!d.number.trim();
   $('requestNumber').textContent=projectRequest.number(d);
   $('requestCenter').placeholder=q.project.trim()?q.project.trim()+'客户服务中心':'留空按项目简称生成';
   $('requestYear').disabled=$('requestSerial').disabled=custom;
   $('requestYear').placeholder=custom?'自定文号':d.date.slice(0,4)||'随日期';
   $('requestSerial').placeholder=custom?'自定文号':'可手写';
   const notes=projectRequest.notes(d);
   if(custom)notes.unshift('当前页眉使用自定文号。如需自动组合，请先清空下方自定文号。');
   tip('requestChecks',notes.join(' '));
  }
  if(d.rect){
   syncNumber(d);
   const notes=rectification.notes('编号：'+rectification.number(d)+'\n'+[d.body,...rectification.extra.map(k=>d.rect[k])].join('\n'));
   tip('rectChecks',notes.join(' '));
  }
  if(!d.job)return;
  const s=maintenance.stats(d.job,d.date);
  $('jobStats').textContent=s.valid?'累计 '+s.total+' 项　已闭环 '+s.closed+' 项　未闭环 '+(s.total-s.closed)+' 项　复算 '+s.rate:'填写各板块的累计数和已闭环数后自动汇总，未核实的进度请勿计入闭环。';
  visible('jobKeepArea',s.matching);
  if(!s.matching){job.keepSource=false;$('jobKeep').checked=false}
  $('jobPrecision').disabled=s.matching&&job.keepSource;
  const warning=job.source?(job.keepSource?'正在保留原稿的数量和比例。取消勾选或修改统计数据后按分项重新计算。':'已按分项重新计算。'):'';
  tip('jobSource',[...s.notes,warning].filter(Boolean).join(' '));
  [...$('jobAreas').children].forEach((el,i)=>{
   const a=d.job.areas[i];
   el.querySelector('output').textContent=a.total===''||a.closed===''?'数量待填':+a.closed>+a.total?'已闭环数超出累计数':
    '未闭环 '+(+a.total-+a.closed)+' 项　'+s.rates[i];
  });
 }
 $('jobProject').oninput=()=>{
  const old=job.project;
  job.project=$('jobProject').value;
  if(!input('title').value||input('title').value===old+maintenance.kind)input('title').value=job.project+maintenance.kind;
  changedDoc('title');
 };
 $('jobDate').oninput=()=>{
  input('date').value=$('jobDate').value;$('meetDate').value=input('date').value;changedDoc('date');
 };
 $('jobKeep').onchange=()=>{job.keepSource=$('jobKeep').checked;changedDoc('date')};
 $('jobPrecision').onchange=()=>{job.precision=$('jobPrecision').value;changedDoc('date')};
 $('addArea').onclick=()=>{
  if(job.areas.length>=12)return notify('最多设置 12 个板块。');
  job.areas.push(maintenance.area());rebuild();changedDoc('area'+(job.areas.length-1));
  $('jobAreas').lastElementChild.querySelector('input').focus();
 };
 $('nextIssue').onclick=()=>{
  if(!confirm('另起一期仅保留项目、板块名称、楼栋范围和格式。本期数字、进度及督办内容将清空，请先保存需要留存的草稿。继续吗？'))return;
  const d=projectDocs.blank(maintenance.kind);
  for(const k of ['title','issuer','dept','standard','showDate','pageStyle','embed','family','size','leading','indent','top','bottom','left','right'])d[k]=input(k).type==='checkbox'?input(k).checked:input(k).type==='number'?input(k).valueAsNumber:input(k).value;
  d.job.project=job.project;d.job.precision=job.precision;
  d.job.areas=job.areas.map(({name,range})=>({...maintenance.area(name),range}));
  try{choose(d.kind,projectDocs.normalize(d),true);notify('已另起一期，请核对统计日期并填写本期数据。')}catch(e){notify(e.message)}
 };
 function rebuild(){
  $('jobAreas').replaceChildren();
  for(const [i,g] of job.areas.entries()){
   const el=document.createElement('section');
   el.className='jobArea group';
   el.innerHTML=`<div class="labelrow"><b>板块 ${i+1}</b><output></output><button type="button" class="link">移除</button></div>
    <div class="row">
     <label class="field"><span>板块名称 *</span><input data-area="name" maxlength="32"></label>
     <label class="field"><span>楼栋 / 范围</span><input data-area="range" maxlength="60" placeholder="如 1—5 栋"></label>
    </div>
    <div class="row">
     <label class="field"><span>累计（项）*</span><input data-area="total" inputmode="numeric" maxlength="8"></label>
     <label class="field"><span>已闭环（项）*</span><input data-area="closed" inputmode="numeric" maxlength="8"></label>
    </div>
    <label class="field"><span>本期进度 *</span><textarea data-area="progress" rows="4" maxlength="20000" placeholder="事项名称：现场情况、本周进展、剩余工作和计划。"></textarea></label>`;
   for(const field of el.querySelectorAll('[data-area]')){
    const k=field.dataset.area;
    field.dataset.richPath='job.areas.'+i+'.'+k;field.value=g[k];
    previewSync.field(field,()=>{
     if(g[k]===field.value)return;
     if((k==='total'||k==='closed')&&!/^(?:0|[1-9]\d{0,7})?$/.test(field.value)){
      field.value=g[k];return notify('请使用 0 至 99999999 之间的整数。');
     }
     g[k]=field.value;changedDoc((k==='progress'?'progress':'area')+i);
    });
   }
   const remove=el.querySelector('button');
   remove.disabled=job.areas.length===1;
   remove.onclick=()=>{
    if((g.total||g.closed||g.progress)&&!confirm('删除这个板块及其进度和数据？'))return;
    formatUI.reindex('job.areas',i);job.areas.splice(i,1);rebuild();changedDoc('date');
   };
   $('jobAreas').append(el);
  }
 }
 return {get,write,sync,update};
}
