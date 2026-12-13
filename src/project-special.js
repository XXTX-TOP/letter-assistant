// The two project templates share the general editor's draft lifecycle and output actions.
function makeProjectSections({form,visible,input,changedDoc,choose,kind}){
 const rectControls=[...form.querySelectorAll('[data-rect]')];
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
  if(v){input('title').value=v;changedDoc('title')}
  $('rectPreset').value='';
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
  visible('rectSections',!whole);visible('outline',whole);
  $('bodyLabel').textContent=whole?'完整正文 *':'现场情况 *';
  $('docBody').placeholder=whole?'正文包含整改要求、期限和复查等内容。':'按巡查记录填写时间、位置、发现的情况及证据。不要把待核事项写成结论。';
 }
 function get(d){
  if(isRect()){
   const r={mode:$('rectWhole').checked?'whole':'fields'};
   for(const el of rectControls)r[el.dataset.rect]=el.type==='checkbox'?el.checked:el.value;
   d.rect=r;
  }
  if(isJob())d.job=job;
 }
 function write(d){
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
  const rect=!!d.rect,work=!!d.job;
  for(const id of ['rectFields','rectPreset','rectMain','rectSign'])visible(id,rect);
  for(const id of ['jobFields','jobMain'])visible(id,work);
  form.classList.toggle('rectForm',rect);
  form.classList.toggle('jobForm',work);
  input('layout').disabled=rect||work;
  visible('dateField',!work);visible('outline',!work);visible('docHeading',!work);
  $('dateText').textContent=rect?'打印落款日期':work?'落款显示统计日':'显示日期';
  $('contactLabel').textContent=rect?'发文单位联系电话':'联系方式';
  $('bodyTip').textContent=work?'每行一项，按顺序自动编号。':'每行一段，行首加 ## 和空格可加粗小标题';
  if(rect){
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
  if(work){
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
    field.value=g[k];
    field.oninput=()=>{
     if((k==='total'||k==='closed')&&!/^(?:0|[1-9]\d{0,7})?$/.test(field.value)){
      field.value=g[k];return notify('请使用 0 至 99999999 之间的整数。');
     }
     g[k]=field.value;changedDoc((k==='progress'?'progress':'area')+i);
    };
   }
   const remove=el.querySelector('button');
   remove.disabled=job.areas.length===1;
   remove.onclick=()=>{
    if((g.total||g.closed||g.progress)&&!confirm('删除这个板块及其进度和数据？'))return;
    job.areas.splice(i,1);rebuild();changedDoc('date');
   };
   $('jobAreas').append(el);
  }
 }
 return {get,write,sync,update};
}
