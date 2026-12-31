// The existing contact-letter form keeps its v1 draft key and its own image lifetime.
projectUI=(()=>{
 const api=projectDocs,{items,groups,pins,layouts,standards}=api.catalog,{projectKey}=letterTools;
 const original='工作联系函',form=$('docEditor'),editor=document.querySelector('.editor');
 const prefix='bfwy.project.document.1.',lastKey=prefix+'last',directory=prefix+'profiles';
 let kind=original,group='标准公文',saveTimer,unwritten=false,stamp=0,rows=[],warned=false;
 const input=k=>form.querySelector('[data-doc="'+k+'"]');
 const visible=(id,on)=>{$(id).hidden=!on};
 const active=()=>kind!==original;
 const contractKey=prefix+projectContract.kind+'.last';
 const savedType=()=>{const t=read(contractKey);return projectContract.variants.includes(t)?t:'service'};
 const draftKey=(name,type)=>prefix+name+(name===projectContract.kind?'.'+(type||savedType()):'');
 const say=e=>notify(e?.message||'请检查填写内容。');
 function read(key){
  try{return localStorage.getItem(key)}catch(_){return null}
 }
 function persist(key,s){
  try{localStorage.setItem(key,s);return true}catch(_){return false}
 }
 for(const [k,label] of Object.entries({top:'上',right:'右',bottom:'下',left:'左'})){
  $('marginControls').insertAdjacentHTML('beforeend','<label class="field"><span>'+label+'（mm）</span><input data-doc="'+k+'" type="number" min="16" max="'+api.ranges[k][1]+'" step="0.5"></label>');
 }
 for(const [key,options] of [['standard',standards],['layout',layouts]]){
  for(const [value,label] of Object.entries(options))input(key).add(new Option(label,value));
 }
 const controls=Array.from(form.querySelectorAll('[data-doc]'));
 const govOption=new Option(governmentFormat.label,'government');
 input('standard').add(govOption);
 const {book}=governmentFormat;
 for(const [id,lo,hi,initial] of [['govLines',16,28,book.spec.usual.rows],['govColumns',20,32,book.spec.usual.columns]]){
  for(let n=lo;n<=hi;n++)$(id).add(new Option(String(n),String(n),n===initial,n===initial));
 }
 const brandEditor=makeNoticeBrand({input,changedDoc,kind:()=>kind});
 const noticeEditor=makeNoticeEditor({changedDoc,kind:()=>kind});
 const dispatchEditor=makeDispatchEditor({api,visible,input,changedDoc,sync,kind:()=>kind});
 const teamEditor=makeTeamEditor({changedDoc,get,choose,openDraft});
 let special;
 for(const el of controls)if(api.schema[el.dataset.doc]&&el.type!=='date')el.maxLength=api.schema[el.dataset.doc];
 const names=[];
 for(let i=0;i<3;i++){
  const el=document.createElement('input');
  el.dataset.richPath='headers.'+i;el.maxLength=28;el.setAttribute('aria-label','列名 '+(i+1));names.push(el);$('columnNames').appendChild(el);
  el.oninput=()=>{redrawRows();changedDoc('rows')};
 }
 function button(name,on,parent,action){
  const el=document.createElement('button');el.type='button';el.textContent=name;if(el.dataset)el.dataset.laOriginal=name;
  el.setAttribute('aria-pressed',String(on));el.onclick=action;parent.appendChild(el);return el;
 }
 function list(){
  const q=$('typeFilter').value.trim().toLowerCase(),results=$('typeList');
  results.replaceChildren();$('typeGroups').replaceChildren();
  for(const [name] of groups)button(name,!q&&group===name,$('typeGroups'),()=>{group=name;$('typeFilter').value='';list()});
  const names=q?[...items.keys()].filter(k=>(k+items.get(k).group+items.get(k).guide+' '+(window.letterAppLocale?.keywords?.(k,items.get(k).group)||'')+(k===rectification.kind?rectification.titles.join(' '):k===projectRequest.kind?Object.keys(projectRequest.presets).join(' '):'')).toLowerCase().includes(q)):groups.get(group);
  for(const name of names)button(name,name===kind,results,()=>choose(name)).title=items.get(name).guide;
  $('typeCount').textContent=names.length?'显示 '+names.length+' 种，共 '+items.size+' 种。切换文种会保留各自草稿。':'没有匹配的文种。试试“通知”或“报告”。';
 }
 function browse(show,search=false){
  $('chooseType').setAttribute('aria-expanded',String(show));visible('browseTypes',show);visible('quickTypes',!show);
  $('chooseType').querySelector('span').textContent=show?'常用模板':'全部模板';
  if(!search)$('typeFilter').value='';
  if(show){
   group=items.get(kind).group;list();$('browseTypes').scrollTop=0;
   if(!search)$('typeFilter').focus();
  }
 }
 $('chooseType').onclick=()=>browse($('browseTypes').hidden);
 $('typeFilter').oninput=()=>browse(!!$('typeFilter').value.trim(),true);
 $('typeFilter').onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'&&!$('browseTypes').hidden){e.preventDefault();browse(false)}
  else if(!$('browseTypes').hidden){
   if(e.key==='Enter')$('typeList').querySelector('button')?.click();
   else if(e.key==='ArrowDown'){e.preventDefault();$('typeList').querySelector('button')?.focus()}
  }
 };
 $('projectLook').onclick=()=>$('look').click();
 // Built-in sites are not part of the user's writable profile list. Only a
 // deliberate selection edits the current draft. Existing files open unchanged.
 const notices=workForms.resident,centers=notices.centers,siteSelect=$('centerChoice');
 for(const {project,center} of centers){
  siteSelect.add(new Option(center,center));
  $('centerNames').append(new Option(center,center));
  $('siteNames').append(new Option(project,project));
 }
 function reflectCenter(d){
  const resident=notices.kinds.includes(d.kind);
  const available=resident||(!d.dispatch&&!d.sheet&&!d.contract&&!d.daily&&!d.handover&&!api.isMeeting(d));
  visible('centerPicker',available);
  if(!available)return;
  const unit=resident?d.sheet.issuer:d.request?projectRequest.center(d.request):d.issuer;
  const next=centers.some(v=>v.center===unit)?unit:'';
  if(next!==siteSelect.value)siteSelect.value=next;
 }
 siteSelect.onchange=()=>{
  const selected=centers.find(row=>row.center===siteSelect.value),d=get();
  const resident=notices.kinds.includes(d.kind);
  if(!selected){
   (resident?form.querySelector('[data-sheet="issuer"]'):d.request?$('requestCenter'):$('docIssuer')).focus();
   return;
  }
  const {project,center}=selected;
  const previous=resident?d.sheet.issuer:d.request?projectRequest.center(d.request):d.issuer;
  const change=previous&&!projectKey(previous).includes(projectKey(project));
  const custom=previous&&!centers.some(v=>[v.center,v.project+'物业服务中心'].some(name=>projectKey(name)===projectKey(previous)))&&previous!=='深圳市北方物业管理有限公司';
  if(resident){
   const changes=notices.applyCenter(d.kind,d.sheet,selected);
   if((custom||changes.warnings.length)&&!confirm('将落款改为“'+center+'”。'+changes.warnings.join('')+'继续吗？'))return reflectCenter(d);
   for(const [key,value] of Object.entries(changes.values)){
    const el=form.querySelector('[data-sheet="'+key+'"]');
    if(el&&el.value!==value){el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))}
   }
   if(change&&d.sheet.photos?.length)notify('已切换落款，请逐张核对现场照片。');
  }else if(d.request){
   if((custom||projectKey(d.request.project)!==projectKey(project))&&(d.number||d.request.serial||custom)){
    if(!confirm('将更改项目及项目署名，并清除旧的自定文号和流水号。原有公司、分公司、正文及金额均保留，请核对。继续吗？'))return reflectCenter(d);
    input('number').value='';$('requestSerial').value='';
   }
   $('requestCenter').value=center;$('requestProject').value=project;
   $('requestProject').dispatchEvent(new Event('input'));
  }else{
   const standard=input('dept').value==='湖南分公司'&&d.issuer==='深圳市北方物业管理有限公司';
   if((custom||change&&[d.contact,d.number,d.rect?.room,d.rect?.phone].some(Boolean))&&
    !confirm('将替换署名单位，原有正文、房号、电话和文号均保留，请逐项核对。继续吗？'))return reflectCenter(d);
   input('issuer').value=center;
   if(standard)input('dept').value='';
   if(!d.rect)input('to').value=notices.greeting(d.to,project);
   changedDoc('issuer');
  }
  if(change)notify('已切换为'+center+'，请核对楼栋、日期、电话和正文。');
 };
 function refreshPicker(){
  $('quickTypes').replaceChildren();
  const eng=workForms.engineering.some(f=>f.kind===kind);
  for(const name of pins){
   if(items.get(name).group==='工程管理表单'||items.get(name).group===workForms.resident.group)continue;
   const b=button(name===workForms.incident?'突发事件':name===dailyReport.handover.kind?'承接查验汇报':name===dailyReport.handover.group.kind?dailyReport.handover.group.shortcut:name,kind===name,$('quickTypes'),()=>choose(name));
   b.dataset.templateKind=name; // The displayed pin can be an abbreviation.
   if(name===workForms.incident||dailyReport.handover.matches(name)){b.title=name;b.setAttribute('aria-label',name)}
  }
  const notices=workForms.resident,resident=notices.kinds.includes(kind);
  const residentButton=button(notices.group,resident,$('quickTypes'),()=>{
   if(resident){workspace.leave();return $('residentKind').focus()}
   const recent=read(prefix+'lastResident');
   choose(notices.kinds.includes(recent)?recent:notices.lift);
  });
  residentButton.id='residentButton';residentButton.setAttribute('aria-label',notices.group);
  const engineeringButton=button('工程管理表单',eng,$('quickTypes'),()=>{
   if(eng){workspace.leave();return $('sheetChoose').focus()}
   const recent=read(prefix+'lastEngineering');
   choose(workForms.engineering.find(f=>f.kind===recent)?.kind||workForms.engineering[0].kind);
  });
  engineeringButton.id='engineeringButton';engineeringButton.setAttribute('aria-label','工程管理表单');
  workspace.arrange();
  $('categoryName').textContent=items.get(kind).group+'　/　'+kind;
  $('docName').textContent=kind;
  visible('blankForm',pins.includes(kind)&&active());
  $('blankForm').title=kind===api.dispatch.kind?'导出空白印发通知，保留版式，清空文号、机关、日期及附注。':workForms.records.has(kind)?'生成原版空白表，不带入旧数据、图片或签名。':kind===projectContract.kind?'生成该类合同的标准空白模板，不带入本稿的签约方、条款改动、价格或账户。':'沿用当前项目、板块名称、发文单位或会议表头。正文与数据留空。';
  document.body.classList.toggle('composing',active());form.hidden=!active();
  browse(false);
 }
 function get(){
  const d={format:api.format,kind,rows,headers:names.map(el=>el.value)};
  for(const el of controls)d[el.dataset.doc]=el.type==='checkbox'?el.checked:el.type==='number'?el.valueAsNumber:previewSync.read(el);
  if(d.standard==='government'){
   d.gov={classification:$('govClass').value,urgency:$('govUrgency').value,
    signer:$('govSigner').value,reserve:$('govSeal').checked};
   if($('govAdjust').checked)d.gov.grid={rows:Number($('govLines').value),columns:Number($('govColumns').value),reason:$('govReason').value};
  }
  special?.get(d);brandEditor.get(d);dispatchEditor.get(d);
  return formatUI.collect(d,true);
 }
 function write(d){
  formatUI.load(d,true);
  const gov=d.gov||governmentFormat.defaults();
  $('govClass').value=gov.classification;$('govUrgency').value=gov.urgency;
  $('govSigner').value=gov.signer;$('govSeal').checked=gov.reserve;
  $('govAdjust').checked=!!gov.grid;
  $('govLines').value=gov.grid?.rows||book.spec.usual.rows;
  $('govColumns').value=gov.grid?.columns||book.spec.usual.columns;
  $('govReason').value=gov.grid?.reason||'';
  $('govFindings').textContent='';
  clearPicker();
  $('govTextNote').textContent='保留已有正文，追加到末尾。另存纯文本不含格式和图片。';
  for(const el of controls){
   const value=d[el.dataset.doc];
   if(el.type==='checkbox')el.checked=value;
   else if(el.id==='docBody')restoreBodyValue(el,value);
   else el.value=value;
  }
  $('meetDate').value=d.date;
  d.headers.forEach((v,i)=>names[i].value=v);
  rows=d.rows.map(r=>r.slice());
  for(const details of form.querySelectorAll('details'))details.open=false;
  $('pasteText').value='';$('paster').hidden=true;
  $('gridDetails').open=!!(rows.length||d.afterTable||d.layout==='table');
  $('attendance').open=!!(d.attendees||d.theme||d.excused);
  $('meetingEnd').open=!!d.confirmation;
  $('projectOptions').open=!!(!d.rect&&(d.number||d.contact)||d.attachments||d.masthead);
  if(!special)special=makeProjectSections({form,visible,input,changedDoc,choose,getDocument:get,kind:()=>kind});
  special.write(d);brandEditor.write(d);noticeEditor.write(d);teamEditor.write(d);dispatchEditor.write(d);
  redrawRows();sync();
 }
 let largeJob=null;
 function flush(){
  clearTimeout(saveTimer);
  if(!active()||!unwritten)return true;
  if(globalThis.letterPersonal?.enabled('save')===false)return false;
  const log=globalThis.letterLog?.measure?.('SAVE','prepare');
  try{
   const d=api.normalize(get());
   if(photoDrafts.large(d)){
    if(largeJob?.stamp===stamp){log?.('SAVE_CANCEL');return false}
    log?.at('write');
    const job=largeJob={stamp};
    $('state').textContent='正在保存带图草稿…';
    photoDrafts.save(d,draftShelf.title(d)).then(saved=>{
     if(largeJob!==job||stamp!==job.stamp||!saved){log?.('SAVE_CANCEL');return}
     log?.('SAVE');unwritten=false;$('state').textContent='带图草稿已存本机 · '+kind;
    }).catch(e=>{
     if(largeJob!==job||stamp!==job.stamp){log?.('SAVE_CANCEL');return}
     log?.('WRITE');
     $('state').textContent='未暂存，请保存草稿';say(e);
    }).finally(()=>{if(largeJob===job)largeJob=null});
    return false;
   }
   log?.at('write');
   photoDrafts.saveText(kind,draftKey(kind,d.contract?.type),JSON.stringify(d));
   log?.('SAVE');unwritten=false;$('state').textContent='本机已暂存 · '+kind;return true;
  }catch(e){
   log?.(e.name==='DraftConflict'?'CONFLICT':'WRITE');
   if(e.name==='DraftConflict'){$('state').textContent='草稿冲突，请另存';say(e)}
   else $('state').textContent='未暂存，请保存草稿';
   return false;
  }
 }
 function canSwitch(){
  if(!ready(true))return false;
  if(active()){
   if(flush())return true;
  }else if(revision){
   remember();
   if(savedRevision===revision)return true;
  }else return true;
  if(ready(true))notify('最新修改未能暂存，已保留当前稿。请另存草稿或重试。');
  return false;
 }
 let opening=0;
 function choose(name,supplied=null,discard=false,variant='',verified=null,canResume=null,fromCenter=''){
  return switchDocument(name,{supplied,discard,variant,verified,canResume,fromCenter});
 }
 function openLetter(d,confirmed=false){
  if(!canReplace(d,confirmed)||!switchDocument(original,{replacingLetter:true}))return false;
  photoDrafts.willReplace(original);restore(d);revision++;remember();return true;
 }
 function switchDocument(name,{supplied,discard,variant,replacingLetter,verified,canResume,fromCenter}){
  const ticket=++opening;
  if(window.letterPeers?.guard())return false;
  if(!items.has(name))return false;
  if(name===kind&&!supplied&&!variant){browse(false);workspace.leave();return true}
  // Small auto-saves can live in text storage. Decode before touching the
  // current editor. Superseded restoration must not switch or save a draft.
  if(!supplied&&name===api.dispatch.kind&&!photoDrafts.active(name)){
   const raw=read(draftKey(name,''));
   if(verified&&verified.raw!==raw)return false;
   if(raw&&!verified){
    try{
     const d=api.normalize(JSON.parse(raw));
     if(d.kind!==name)throw Error('草稿文种不符。');
     if(d.blocks?.length){
      const at=stamp,rev=revision;
      const valid=()=>ticket===opening&&stamp===at&&revision===rev&&!photoDrafts.active(name);
      const verifiedSwitch=api.dispatch.verifyImages(d,undefined,valid).then(()=>
       valid()&&(!canResume||canResume())&&choose(name,null,discard,variant,{raw,d})
      ).catch(e=>{if(ticket===opening)say(e);return false});
      // Only an awaiting native caller opts in. Other callers still get a
      // synchronous false while the draft is being verified.
      return canResume?verifiedSwitch:false;
     }
     verified={raw,d};
    }catch(e){say(e);return false}
   }
  }
  if(!discard&&!canSwitch())return false;
  let d=supplied,recovered=false,baseline;
  if(name!==original&&!d){
   const type=name===projectContract.kind?variant||savedType():'';
   if(type&&!projectContract.variants.includes(type))return false;
   baseline=read(draftKey(name,type));
   const s=photoDrafts.active(name)?null:baseline;
   if(verified&&verified.raw!==s)return false;
   if(s){
    try{d=verified?verified.d:api.normalize(JSON.parse(s));if(d.kind!==name||type&&d.contract.type!==type)throw Error();recovered=true}
    catch(_){notify('该文种的本机草稿读取失败，请打开已保存的文件。');return false}
   }else{
    d=api.blank(name);
    if(type)d.contract=projectContract.blank(type);
    // A project-specific offline entry can suggest a name only on a fresh form.
    const start=document.body.dataset;
    if(d.handover&&name===start.start&&start.startProject){
     d.handover.project=start.startProject.trim().slice(0,48);
     d.title=dailyReport.handover.title(d.handover);
    }
   }
  }
  if(supplied&&fromCenter==='recovery'){
   baseline=read(draftKey(name,d.contract?.type));recovered=true;
  }else if(supplied){
   const dest=draftKey(name,d.contract?.type),saved=read(dest);
   const current=kind===name&&(name!==projectContract.kind||get().contract?.type===d.contract?.type);
   baseline=saved;
   if(current)try{photoDrafts.checkWriter(name)}catch(e){say(e);return false}
   let older;
   try{
    if(current&&(saved||unwritten||photoDrafts.active(name)))older=api.normalize(get());
    else if(saved&&!photoDrafts.active(name))older=api.normalize(JSON.parse(saved));
   }catch(_){
    if(!confirm('原草稿暂时无法读取，替换后无法找回。仍然继续吗？'))return false;
   }
   if(older&&!draftShelf.before(older,d))return false;
   if(!current&&photoDrafts.active(name)&&!confirm('此文种有一份本机带图草稿。换稿后可从“最近草稿”找回上次暂存。同类文书只留最近一次替换记录。继续吗？'))return false;
  }
  // Invalidate callbacks only once all unsaved-draft checks allow departure.
  globalThis.letterCompletion?.clear?.();
  globalThis.letterPersonal?.cancelReview();
  if(supplied&&!fromCenter)photoDrafts.willReplace(name);
  previewSync.reset();clearTimeout(saveTimer);
  workspace.leave();filing.reset();stamp++;kind=name;unwritten=!!supplied&&!fromCenter;resetMetrics();refreshPicker();
  $('report').hidden=true;$('state').textContent=recovered?'已恢复 · '+kind:'本机离线处理';
  if(workForms.resident.kinds.includes(kind))persist(prefix+'lastResident',kind);
  if(items.get(kind).group==='工程管理表单')persist(prefix+'lastEngineering',kind);
  if(d?.contract)persist(contractKey,d.contract.type);
  if(active()){
   photoDrafts.watchText(kind,draftKey(kind,d.contract?.type),baseline,recovered&&!photoDrafts.active(kind));
   write(d);
  }
  else{formatUI.forget();special?.write({})}
  persist(lastKey,kind);
  // openLetter installs the checked replacement immediately. Do not render
  // the empty form or race it against an asynchronous recovery of the old draft.
  if(replacingLetter)return true;
  render();editor.scrollTop=0;$('desk').scrollTop=0;
  if(fromCenter)return true;
  if(supplied)flush();
  else if(active()){
   const at=stamp;
   photoDrafts.resume(kind,()=>stamp===at&&name===kind,saved=>{
    write(saved);resetMetrics();render();unwritten=false;
   });
  }else resumeLetter();
  return true;
 }
 function mayReplace(name,type){
  if(!photoDrafts.active(name)&&!read(draftKey(name,type))&&!(name===kind&&unwritten&&(!type||type===get().contract?.type)))return true;
  if(type)name=projectContract.types[type].name+'合同';
  return confirm('将替换本机暂存的“'+name+'”草稿。需要保留时请先取消并保存草稿。');
 }
 function openDraft(raw,cleared=false,name='',recovering=false){
  try{
   const d=api.normalize(raw);
   if(!cleared&&!mayReplace(d.kind,d.contract?.type))return false;
   if(d.request&&d.showDate&&!d.date&&!d.body&&!d.number&&!d.request.serial&&!d.request.terms&&!d.request.decision)d.date=letterTools.today();
   if(!choose(d.kind,d,false,'',null,null,recovering?'recovery':''))return false;
   const warning=api.isMeeting(d)?api.filenameWarning(name,d.date):d.job?maintenance.dateWarning(name,d.date):d.request?projectRequest.filenameWarning(name,projectRequest.number(d)):'';
   if(warning){$('report').hidden=false;$('report').textContent=warning}
   if(warning)notify(warning);
   else notify(d.daily?'已打开日报，销项率随累计条数自动计算。':'已打开'+d.kind+'草稿，请核对日期和填写内容。',
    {opened:true,kind:d.kind,daily:!!d.daily});
   return true;
  }catch(e){say(e);return false}
 }
 function fresh(){
  if(window.letterPeers?.guard()||!ready(true))return;
  const type=get().contract?.type;
  if(!mayReplace(kind,type))return;
  const d=api.blank(kind);
  if(type)d.contract=projectContract.blank(type);
  if(!choose(kind,d,true))return;
  if(unwritten)return;
  try{photoDrafts.saveText(kind,draftKey(kind,type),null)}catch(e){say(e);return}
  $('state').textContent='本机离线处理';
  (d.sheet?$('sheetFields').querySelector('[data-sheet]'):type?$('contractFields').querySelector('[data-ct="project"]'):d.handover?$('dailyFields').querySelector('[data-handover="project"]'):d.daily?$('dailyFields').querySelector('[data-daily="month"]'):$('docTitle').hidden?$('topicName'):$('docTitle')).focus();
 }
 function sync(){
  const d=get(),meeting=api.isMeeting(d),record=d.layout==='minutes',c=items.get(kind);
  visible('customStyle',d.standard==='custom');
  visible('meetingFields',meeting);visible('meetingEnd',meeting);visible('signFields',!meeting);
  visible('publicFields',!meeting);visible('attachmentOptions',!meeting);visible('closingField',!meeting);
  visible('recordOptions',record);visible('docNumber',!record);
  visible('mastheadField',['red','letter','order','brief'].includes(d.layout));
  visible('columnNames',d.grid==='custom');
  visible('publicInfo',!meeting&&(c.publicNotice&&kind!==api.meetingNotice.kind||!!d.scope||!!d.period));
  const warnings=[];
  const government=d.standard==='government';
  govOption.disabled=!governmentFormat.available(d);
  visible('govPanel',government);
  visible('governmentExport',government||d.kind===api.dispatch.kind);
  visible('sealNotice',government);
  for(const o of input('layout').options)o.disabled=government&&!governmentFormat.supported.includes(o.value);
  input('pageStyle').closest('label').hidden=government;
  visible('govGrid',!!d.gov?.grid);
  if(government){
   const {rows,columns}=book.gridOf(d);
   warnings.push('A4，版心 156 × 225 mm，正文三号仿宋，按 '+rows+' 行 × '+columns+' 字编排。奇页码靠右、偶页码靠左。请核对多行标题断句和实际用字。');
  }
  if(d.standard==='official')warnings.push('参照 GB/T 9704—2012 的 A4 版心和三号仿宋。标题使用宋体，发文前请核对单位规范。');
  if(c.group==='法律及合同')warnings.push('此处提供排版和写作提纲。签署前请另行审查条款、授权和签署信息。');
  if(['命令（令）','议案'].includes(kind))warnings.push('请核对发文主体、权限与适用范围。');
  if(kind==='请示')warnings.push('一文一事，请明确主送单位和拟请示事项。');
  if(kind==='报告')warnings.push('报告用于汇报情况，需要批示的事项请另行请示。');
  if(d.layout==='table'&&!d.rows.length)warnings.push('未填明细时表格预留四行手写位置。');
  if(d.rect)warnings.push('楼栋和房号自动带入标题与收件人。留空的流水号供手写，请以发文台账为准。');
  if(d.request)warnings.push('一文一事。文号年份留空时跟随落款日期，金额、预算及合同条件请根据实际填写。');
  if(d.job)warnings.push('沿用原报告的三段结构。已闭环数按台账填写，统计日可独立修改。');
  $('styleHelp').textContent=warnings.join(' ');visible('styleHelp',warnings.length>0);
  $('optionsTitle').textContent=record?'原表页眉、页码与字体':meeting?'版头、期号与字体':'版头、附件、页码与字体';
  $('titleLabel').textContent=meeting?'会议名称':'文书标题';
  $('docTitle').placeholder=meeting?'如 项目工程部会议纪要':kind===api.meetingNotice.kind?'如 事业部5月份月度会议通知':'关于……的'+(kind==='对外通知'?'通知':kind);
  $('toLabel').textContent=c.recipient?'主送对象 *':'称谓 / 主送（选填）';
  $('docTo').placeholder=c.publicNotice?'如 尊敬的各位业主':c.recipient?'请填写主送单位':'没有主送可留空';
  $('bodyLabel').textContent=meeting?'会议内容':'正文';
  $('docBody').placeholder=c.guide+'。按回车分段。';
  $('gridLabel').textContent=meeting?'工作事项、责任与时限':'明细表与补充说明';
  $('quickClose').textContent=c.ends;visible('quickClose',!!c.ends);
  $('docDate').disabled=!d.showDate;
  $('dayText').textContent=d.weekday&&d.date?api.cnDate(d.date,true).slice(-3):'';
  special.sync(d);brandEditor.sync();reflectCenter(d);dispatchEditor.sync(d);
  if(government)visible('noticeBrand',false);
 }
 function updateFindings(d,m){
  if(!m.gov||d.dispatch||!$('govReview').open)return;
  const list=$('govFindings'),lines=book.inspect(d,m).map(book.format);
  if(lines.join('')===list.textContent)return;
  list.replaceChildren(...lines.map(s=>{const el=document.createElement('li');el.textContent=s;return el}));
 }
 $('govReview').ontoggle=()=>{
  if(active()&&$('govReview').open){
   try{const d=api.normalize(get());updateFindings(d,api.model(d))}
   catch(e){$('govFindings').textContent=e.message}
  }
 };
 function renderDoc(target){
  if(!active()||document.body.classList.contains('reading'))return;
  try{
   const d=api.normalize(get()),m=api.model(d);
   updateFindings(d,m);
   reflectCenter(d);special.update(d);dispatchEditor.update(d);
   const rawCount=layout.characters(m.resident?m.items.map(i=>i.text).join(''):d.body)+' 字';
   const rawRows=d.rows.length?d.rows.length+' 行':'选填';
   const count=globalThis.letterAppLocale?.meter?.('docCount',rawCount)??rawCount;
   const rows=globalThis.letterAppLocale?.meter?.('rowCount',rawRows)??rawRows;
   if($('docCount').textContent!==count)$('docCount').textContent=count;
   if($('rowCount').textContent!==rows)$('rowCount').textContent=rows;
   if(warned){$('report').hidden=true;warned=false}
   return projectPreview.render(m,target);
  }catch(e){
   if(globalThis.letterTrace)globalThis.letterTrace.failed();else globalThis.letterLog?.add('FAILED');
   warned=true;$('report').hidden=false;$('report').textContent=e.message+' 正在显示上次有效预览。';
  }
 }
 function changedDoc(target,event){
  window.letterPeers?.changed();
  stamp++;unwritten=true;showPendingDraft();
  previewSync.request(renderDoc,target,target==='docBody'&&previewSync.promptInput(event));
  clearTimeout(saveTimer);
  if(globalThis.letterPersonal?.enabled('save')!==false)saveTimer=setTimeout(flush,350);
 }
 previewSync.bind(form,[
  'textarea[data-doc]','input[data-doc][type="text"]','input[data-doc]:not([type])',
  '#columnNames input','input[data-dispatch]:not([type])','textarea[data-request]','input[data-request]','textarea[data-rect]','input[data-rect]',
  '#jobProject','#govSigner','#govClass','#govReason'
 ].join(','));
 form.onsubmit=e=>e.preventDefault();
 form.oninput=e=>{
  if(previewSync.held(e))return;
  const el=e.target,name=el.dataset.doc;
  if(['govAdjust','govLines','govColumns'].includes(el.id)){sync();changedDoc('gov');return}
  if(['govSigner','govClass','govUrgency','govSeal','govReason'].includes(el.id)){changedDoc('gov');return}
  if(el===$('meetDate')){$('docDate').value=el.value;sync();changedDoc('date');return}
  if(el.dataset.dispatch){changedDoc('number',e);return}
  if(!name)return;
  if(name==='date')$('meetDate').value=el.value;
  if(name==='grid')redrawRows();
  if(['grid','standard','layout','date','weekday','showDate'].includes(name))sync();
  changedDoc(name==='body'?'docBody':name,e);
 };
 form.onchange=e=>{if(e.target.tagName==='SELECT'&&e.target.dataset.doc){sync();changedDoc(e.target.dataset.doc)}};
 window.addEventListener('pagehide',flush);
 for(const ev of ['click','keyup'])$('docBody').addEventListener(ev,()=>followInput('docBody'));
 $('follow').onchange=()=>followInput(active()?'docBody':'body');
 $('quickClose').onclick=()=>{input('closing').value=$('quickClose').textContent;changedDoc('closing')};
 $('docSong').onclick=()=>$('songPick').click();
 function clearPicker(){
  const picker=$('ofdFiles');
  picker.onchange=picker.oncancel=null;picker.value='';$('ofdRights').checked=false;
 }
 const ofdButton=$('govOFD'),ofdMode=$('ofdMode'),ofdStatus=$('ofdStatus'),ofdRights=$('ofdRights');
 function ofdOptions(){
  const proof=ofdMode.value==='open';
  $('ofdConsent').hidden=proof;ofdRights.checked=false;
  ofdButton.textContent=proof?'导出 OFD 校样（未签章）':'选择字库并导出 OFD';
  ofdStatus.textContent=proof?'将使用开放备用字库，可能与原预览分页不同。不能作为原字库一致性证明。':
   '按正文、标题、层次和页码选择常规 TTF，包含数字或英文时还需 Times New Roman。所选文件仅用于本次导出。';
 }
 ofdMode.onchange=ofdOptions;ofdOptions();
 ofdButton.onclick=()=>{
  const version=stamp,source=kind,proof=ofdMode.value==='open',rights=ofdRights.checked;
  const current=()=>active()&&source===kind&&version===stamp&&(ofdMode.value==='open')===proof&&(proof||ofdRights.checked);
  const m=check();if(!m)return;
  const name=nameFor(get())+(proof?'-开放字库校样':'')+'-未签章.ofd';
  async function saveFixed(files){
   ofdButton.disabled=true;ofdStatus.textContent='正在核对字库、分页和字形子集…';
   try{
    const {file,count}=await fixedLayout.exportFile(m,{proof,files,rights,current});
    if(!current())throw Error('稿件或导出选项已变动，请重新导出。');
    await download(file,name);
    ofdStatus.textContent='已生成 '+count+' 页未签章 OFD'+(proof?' 校样':'')+'。请核对下载结果、分页和落款。';
   }catch(e){ofdStatus.textContent=e.message;say(e)}
   finally{ofdButton.disabled=false;ofdRights.checked=false}
  }
  try{
   const needs=fixedLayout.preflight(m,proof);
   if(proof)return saveFixed([]);
   ofdStatus.textContent='本稿需要 '+Array.from(needs).join('、')+'。';
   if(!rights){ofdStatus.append(' 请先确认嵌入权限。');return}
   const picker=$('ofdFiles');
   picker.value='';
   picker.oncancel=()=>{ofdStatus.textContent='已取消，原文不变。';clearPicker()};
   picker.onchange=()=>{
    const files=Array.from(picker.files);picker.value='';
    if(!files.length){picker.oncancel();return}
    picker.onchange=picker.oncancel=null;
    if(!current()){clearPicker();ofdStatus.textContent='文稿或导出选项已变动，请重新选择。';return}
    saveFixed(files);
   };
   picker.click();
  }catch(e){ofdStatus.textContent=e.message}
 };
 $('govNumber').onclick=()=>{
  const field=input('number'),value=governmentFormat.formatNumber(field.value);
  $('projectOptions').open=true;
  if(value!==field.value){field.value=value;changedDoc('number')}
  field.placeholder='如 示办〔2026〕1号';field.focus();
 };
 $('govLoadText').onclick=()=>{
  const file=$('govFile'),version=stamp,source=kind,charset=$('govCharset').value;
  file.value='';
  file.onchange=async()=>{
   const f=file.files[0];if(!f)return;
   try{
    if(f.size>1048576||!/\.txt$/i.test(f.name))throw Error('请选择不超过 1 MB 的 .txt 文件。');
    const {text,encoding}=governmentFormat.decode(new Uint8Array(await f.arrayBuffer()),charset);
    if(stamp!==version||kind!==source||input('standard').value!=='government')throw Error('稿件已切换或修改，请重新选择文本。');
    const area=$('docBody'),content=(area.value&&!area.value.endsWith('\n')?'\n':'')+text;
    if(area.value.length+content.length>50000)throw Error('追加后超过 5 万字，原文未动。');
    area.setRangeText(content,area.value.length,area.value.length,'end');
    area.dispatchEvent(new Event('input',{bubbles:true}));
    $('govTextNote').textContent='已按 '+encoding.toUpperCase()+' 追加 '+text.length+' 个字符，请核对。';
   }catch(e){say(e)}
  };
  file.click();
 };
 $('govSaveText').onclick=()=>{
  const body=$('docBody').value;
  if(!body.trim())return notify('请先填写正文。');
  download(new Blob([new TextEncoder().encode(body)],{type:'text/plain;charset=utf-8'}),'公文正文.txt');
 };
 function insert(value){
  const area=$('docBody'),at=area.selectionStart,lead=at&&area.value[at-1]!=='\n'?'\n':'';
  if(area.value.length+value.length+lead.length>area.maxLength)return notify('正文超过 5 万字，请拆分后再添加。');
  area.setRangeText(lead+value,at,at,'end');area.focus();changedDoc('docBody');
 }
 $('docHeading').onclick=()=>insert('## ');
 $('outline').onclick=()=>insert(items.get(kind).guide.split('、').map((s,i)=>'一二三四五六七八九十'[i]+'、'+s+'\n').join('\n'));
 function redrawRows(){
  const table=$('gridRows');table.replaceChildren();
  if(!rows.length)return;
  const grid=input('grid').value;
  const titles=grid==='custom'?names.map(n=>n.value):api.grids[grid].slice(1);
  const heading=document.createElement('div');heading.className='gridLine';
  for(const t of ['#',...titles,'']){const e=document.createElement('span');e.textContent=t;heading.appendChild(e)}
  table.appendChild(heading);
  rows.forEach((r,i)=>{
   const row=document.createElement('div');row.className='gridLine';
   const no=document.createElement('span');no.textContent=i+1;row.appendChild(no);
   r.forEach((value,j)=>{
    const el=document.createElement('input');
    el.dataset.richPath='rows.'+i+'.'+j;el.value=value;el.maxLength=200;el.setAttribute('aria-label','第 '+(i+1)+' 行 '+titles[j]);
    previewSync.field(el,()=>{
     if(r[j]===el.value)return;
     r[j]=el.value;changedDoc('rows');
    });
    el.onpaste=e=>{
     const data=e.clipboardData?.getData('text/plain')||'';
     if(j||!data.includes('\t'))return;
     e.preventDefault();
     const added=[],replace=r.some(s=>s.trim())?0:1;
     try{
      for(const {row,at} of letterTools.pastedRows(data.replace(/[\r\n]+$/,''),{trim:false,keepBlank:true})){
       // The three-column editor stores single-line cells, including empty ones.
       const cells=row.map(v=>letterTools.clean(v).replace(/[\t\n]+/g,' '));
       if(cells.length!==3||cells.some(x=>x.length>200))return notify('请核对第 '+at+' 行，需三列，每格最多 200 字。');
       if(rows.length+added.length-replace>=200)return notify('明细表最多 200 行。');
       added.push(cells);
      }
     }catch(err){return say(err)}
     if(!added.length)return;
     formatUI.reindex('rows',i,replace,added.length);rows.splice(i,replace,...added);redrawRows();changedDoc('rows');
    };
    row.appendChild(el);
   });
   const del=button('×',false,row,()=>{
    if(r.some(v=>v.trim())&&!confirm('移除第 '+(i+1)+' 行？'))return;
    formatUI.reindex('rows',i);rows.splice(i,1);redrawRows();changedDoc('rows');
   });
   del.className='link';del.setAttribute('aria-label','移除第 '+(i+1)+' 行');del.removeAttribute('aria-pressed');
   table.appendChild(row);
  });
 }
 $('newRow').onclick=()=>{
  if(rows.length>=200)return notify('明细表最多 200 行。');
  rows.push(['','','']);redrawRows();changedDoc('rows');$('gridRows').lastElementChild.querySelector('input').focus();
 };
 function parseExternal(raw,d,marker){
  if(d.kind===api.dispatch.kind)return api.normalize(api.dispatch.parse(raw,api.blank(d.kind),marker));
  if(d.sheet)throw Error('请使用专用表单或打开已保存的草稿。');
  if(d.contract)throw Error('请使用合同专用表单或打开合同草稿。');
  if(d.handover)return api.normalize({...api.blank(d.kind),handover:dailyReport.handover.parse(raw)});
  if(d.daily)return api.normalize(dailyReport.parse(raw,api.blank(dailyReport.kind)));
  if(d.rect)return api.normalize(rectification.parse(raw,api.blank(rectification.kind)));
  if(d.request)return api.normalize(projectRequest.parse(raw,api.blank(projectRequest.kind)));
  if(d.job)return api.normalize(maintenance.parse(raw,api.blank(maintenance.kind)));
  const a=lines(raw);
  if(a.length<2)throw Error('请至少粘贴标题和正文两行。');
  const out={...d,title:a.shift().replace(/^#\s+/,''),body:''};
  if(d.kind==='通知'&&d.layout==='plain'){
   // Earlier exports put the number before the title. Only consume a
   // complete, unambiguous issue next to the title, never a body reference.
   const before=api.dispatch.parseNumber(out.title),after=api.dispatch.parseNumber(a[0]);
   if(before&&after)throw Error('发现多条发文字号，请先核对。');
   if(before||after){
    out.number=api.dispatch.number(before||after,'');
    if(before)out.title=a.shift();else a.shift();
    if(!a.length)throw Error('请补充正文。');
   }
  }
  if(api.team.is(d.kind)){
   const next=api.blank(d.kind);
   return api.normalize({...next,embed:d.embed,title:out.title,body:a.join('\n')});
  }
  if(!api.isMeeting(d)){
   out.to='';out.closing='';out.issuer='';out.dept='';out.showDate=false;
   if(/^(尊敬的|各位|亲爱的|致[:：])/.test(a[0])||a[0].length<=38&&/[：:]$/.test(a[0]))out.to=a.shift();
   const day=/^(\d{4})[年./-]\s*(\d{1,2})[月./-]\s*(\d{1,2})日?$/.exec(a[a.length-1]);
   if(day){out.date=day[1]+'-'+day[2].padStart(2,'0')+'-'+day[3].padStart(2,'0');out.showDate=true;a.pop()}
   if(a.length>1&&a[a.length-1].length<=90&&/(?:中心|公司|项目部|事业部|办公室|管理处|服务处|委员会|物业|工作组)$/.test(a[a.length-1])){
    out.issuer=a.pop();
    if(a.length>1&&/公司$/.test(a[a.length-1])&&/分公司$/.test(out.issuer)){out.dept=out.issuer;out.issuer=a.pop()}
   }
   if(a.length>1&&/^(感谢|谢谢|特此|妥否|敬请|此致|敬礼)/.test(a[a.length-1])&&a[a.length-1].length<68)out.closing=a.pop();
  }
  if(!a.length)throw Error('请补充正文。');
  // A standalone short line followed by several labelled material lines is a subheading.
  out.body=a.map((s,i)=>d.kind!==api.meetingNotice.kind&&items.get(d.kind).publicNotice&&i&&s.length<=28&&!/[。！？：:；]$/.test(s)&&
   /^[\u3400-\u9fff]{2,8}：/.test(a[i+1]||'')&&/^[\u3400-\u9fff]{2,8}：/.test(a[i+2]||'')&&!/^#/.test(s)?'## '+s:s).join('\n');
  if(d.kind===api.meetingNotice.kind){
   // A pasted meeting replaces the old date and scope as well as the body.
   out.period='';out.scope='';
   const parsed=api.meetingNotice.read(out.body);
   if(parsed)out.body=api.meetingNotice.compose(parsed);
  }
  if(d.marks){
   const marks=Object.fromEntries(Object.entries(d.marks).filter(([key])=>textMarks.lookup(out,key)===textMarks.lookup(d,key)));
   if(Object.keys(marks).length)out.marks=marks;else delete out.marks;
  }
  return api.normalize(out);
 }
 $('parseDraft').onclick=()=>{visible('paster',true);$('pasteText').focus()};
 $('cancelPaste').onclick=()=>visible('paster',false);
 $('fillText').onclick=()=>{
  try{
   const d=get(),raw=$('pasteText').value,out=parseExternal(raw,d);
   if((d.title||d.body||d.to||d.closing||d.period||d.scope)&&!confirm(d.kind===api.meetingNotice.kind?'用粘贴的会议内容替换现稿？原来的时间安排与涉及范围将一并替换。':d.daily||d.handover||d.job||d.rect||d.request?'用粘贴内容替换本稿并按对应专用版式重排？请先保存需要保留的草稿。':'用粘贴内容替换标题和正文等文字栏？已有明细表将保留。'))return;
   if((unwritten||read(draftKey(kind,d.contract?.type)))&&!draftShelf.before(d))return;
   write(out);$('pasteText').value=raw;changedDoc('title');
   notify(d.handover?'已提取七个栏目。原稿未写年份，请核对统计日期和未销项分布。':d.daily?'已提取日报，请核对日期、加急户、专业问题和协调事项。':'已提取，请核对标题、正文、署名和日期。再次点击“粘贴全文”可查看原始文字。');
  }catch(e){say(e)}
 };
 let profiles=[];
 const profileFields=['Alias','Org','Dept','Venue'];
 try{
  const saved=JSON.parse(read(directory));
  if(Array.isArray(saved)&&saved.length<=50&&saved.every(row=>Array.isArray(row)&&row.length===4&&row.every((s,i)=>typeof s==='string'&&s.length<=$('project'+profileFields[i]).maxLength)))profiles=saved;
 }catch(_){}
 function listProfiles(selected=''){
  const list=$('profilesList');
  list.replaceChildren(new Option('选择本机资料',''),...profiles.map(r=>new Option(r[0],r[0])));
  list.value=selected;
 }
 function showProfile(row){profileFields.forEach((s,i)=>$('project'+s).value=row[i])}
 function findProfile(){return profiles.find(r=>r[0]===$('profilesList').value)}
 $('profilesList').onchange=()=>showProfile(findProfile()||['','','','']);
 $('profiles').ontoggle=()=>{if($('profiles').open&&!$('projectAlias').value)showProfile(['',input('issuer').value,input('dept').value,input('venue').value])};
 $('saveProfile').onclick=()=>{
  const row=profileFields.map(s=>one($('project'+s).value));
  if(!row[0]||!row[1])return notify('请填写项目简称和署名单位。');
  const retained=profiles.filter(r=>r[0]!==row[0]);
  if(retained.length>=50)return notify('最多保存 50 组单位资料。');
  if(profiles.length>retained.length&&!confirm('更新同名项目的本机资料？'))return;
  retained.push(row);
  if(!persist(directory,JSON.stringify(retained)))return notify('本机存储受限，资料未保存。');
  profiles=retained;listProfiles(row[0]);notify('常用资料已保存在本机。');
 };
 $('removeProfile').onclick=()=>{
  const row=findProfile();
  if(!row||!confirm('删除所选单位资料？已填写的草稿不变。'))return;
  const kept=profiles.filter(r=>r!==row);
  if(!persist(directory,JSON.stringify(kept)))return notify('本机存储受限，未删除。');
  profiles=kept;listProfiles();showProfile(['','','','']);
 };
 $('useProfile').onclick=()=>{
  const r=findProfile();
  if(!r)return notify('请先选一组已保存的资料。');
  // Only a click on “填入本稿” can prompt. Inspect the unsaved input
  // before assigning anything so that Cancel leaves even partial rows intact.
  const current=get(),target=projectKey(r[0]);
  const issuerChanged=projectKey(r[1])!==projectKey(current.issuer)||r[2]!==current.dept;
  if(kind===projectRequest.kind){
   const changed=target!==projectKey(current.request.project)||issuerChanged;
   if(changed&&(current.number||current.request.center||current.request.serial)){
    if(!confirm('切换项目将清除本稿的自定文号、流水号和项目署名。正文和金额会保留，请核对后再导出。继续吗？'))return;
    $('requestCenter').value='';input('number').value='';$('requestSerial').value='';
   }else if(changed&&(current.body||current.request.terms||current.request.decision)&&
    !confirm('切换到“'+r[0]+'”会保留原有收文方、正文、金额和请示事项。请核对是否适用。继续吗？'))return;
   input('issuer').value=r[1];input('dept').value=r[2];
   $('requestProject').value=r[0];
   $('requestProject').dispatchEvent(new Event('input'));
  }else if(current.daily||current.handover||current.job){
   const q=current.daily||current.handover||current.job,base=current.handover?(dailyReport.handover.group.is(q)?dailyReport.handover.group.initial():dailyReport.handover.fresh()):current.daily?dailyReport.blank():maintenance.blank();
   const filled=Object.keys(q).some(k=>!['project','month','day','year','precision'].includes(k)&&
    JSON.stringify(q[k])!==JSON.stringify(base[k]))||current.job&&current.body;
   if(target!==projectKey(q.project)&&filled){
    const retained=current.handover?'户内数据、公区问题和移交情况':current.daily?'数字、房号、单位工种、协调内容和计划':'各批次数据和督办事项';
    const link=q.previous&&target!==projectKey(q.previous.project)?'上日记录仍关联原项目，跨日复算将停用。':'';
    if(!confirm('将项目从“'+(q.project.trim()||'未填写')+'”改为“'+r[0]+'”，保留原有'+retained+'。'+link+
     '请核对是否适用。'+(current.daily?'如需清空数据，请取消并选择“新建空白日报”。':'')+'继续吗？'))return;
   }
   const field=current.handover?$('dailyFields').querySelector('[data-handover="project"]'):current.daily?$('dailyFields').querySelector('[data-daily="project"]'):$('jobProject');
   field.value=r[0];field.dispatchEvent(new Event('input'));
  }else if(api.isMeeting(current)){
   if(r[3]&&r[3]!==current.venue&&(current.title||current.body||current.attendees||current.rows.length)&&
    !confirm('将会议地点改为“'+r[3]+'”，保留已填标题、参会人员和会议内容。继续吗？'))return;
   if(r[3])input('venue').value=r[3];
   if(!input('title').value)input('title').value=r[0]+kind;
   changedDoc('title');
  }else{
   const base=api.blank(kind);
   if(issuerChanged&&(['title','to','contact','body','number','attachments'].some(k=>current[k]&&current[k]!==base[k])||
    current.rect?.room||current.rect?.phone||current.rect?.serial||current.rows.length)&&
    !confirm('将署名单位改为“'+r[1]+'”并套用所选部门。原有收文方、正文、房号、电话和文号均保留，请核对。继续吗？'))return;
   input('issuer').value=r[1];input('dept').value=r[2];changedDoc('issuer');
  }
  notify('已填入本稿，请核对。');
 };
 function nameFor(d){
  const date=d.showDate||api.isMeeting(d)||d.job?d.date.replace(/-/g,''):'';
  const title=d.sheet?workForms.fileName(d):d.contract?projectContract.fileName(d.contract):d.rect?rectification.label(d):d.title.trim();
  const serial=d.request?.serial?d.request.serial.padStart(3,'0'):'';
  return [date,serial,Array.from((title||d.kind).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_')).slice(0,65).join('')].filter(Boolean).join('-');
 }
 function readyLogos(){
  if(active()&&kind===api.dispatch.kind&&!ready())return false;
  if(!active()||!brandEditor.busy)return true;
  notify('正在处理页眉图片，请稍后再试。');return false;
 }
 function save(){
  if(!readyLogos())return;
  try{
   const d=api.normalize(get());
   download(new Blob([JSON.stringify(d)],{type:'application/json'}),nameFor(d)+'.草稿.json');flush();
   draftShelf.keep(d,'另存时');
   notify('已生成草稿文件，可在“打开草稿”中继续填写。');
  }catch(e){say(e)}
 }
 function check(output=false){
  if(!readyLogos())return null;
  try{
   const {d,m}=api.prepare(get());
   const problems=projectPreview.review(m,projectPreview.render(m));
   if(problems.length)throw Error(problems[0]);
   if(!documentCheck.inspect(d,m,output))return null;
   if(m.contract)$('report').append(' 仅检查排版和可计算项，签约信息及条款须另行核对。');
   return m;
  }catch(e){$('report').hidden=false;$('report').textContent=e.message;say(e);return null}
 }
 $('blankForm').onclick=()=>exportWord(true);
 async function exportWord(empty=false){
  if(!readyLogos())return;
  const btn=$(empty?'blankForm':'export'),label=btn.innerHTML,version=stamp,method=fontProof.mode();
  btn.disabled=true;btn.textContent='正在生成…';
  try{
   await songReady;if(!await fontProof.prepare(get(),method))return;
   if(version!==stamp)return notify('内容已变动，请重新导出。');
   const m=empty?api.emptyForm(get()).m:check(true);if(!m)return;
   const name=(empty?(m.formCode?m.formCode+'-'+kind:m.contract?projectContract.types[m.contract].title:kind)+'-空白模板':nameFor(get()))+fontProof.suffix(method);
   const blob=await docx(m,method,empty);
   if(version!==stamp)return notify('内容已变动，请重新导出。');
   download(blob,name,'',empty?null:filing.prepare(get(),m,name,'Word'));if(!empty&&!filing.nativeSave)documentCheck.record(m);flush();notify(empty?'已生成空白模板，本稿内容已保留。':m.assessment?'已生成存根和回执，请核对内容并留存签字件。':m.formCode?'已生成 '+m.formCode+'，请核对填报内容与签字栏。':m.contract?'已生成合同。请核对空白项、金额、验收条件与签署权限。':kind===dailyReport.kind?'已生成日报，未填项目保留下划线，请核对数据。':'已生成 Word，请核对日期、署名与实际分页。');
  }catch(e){say(e)}finally{btn.disabled=false;btn.innerHTML=label}
 }
 // Remote revisions are edits of the current draft, not file imports.
 // Keep the archive association, open sections and unfinished paste buffer.
 function receiveEdit(d){
  if(!active()||d.kind!==kind)throw Error('当前文种已变更。');
  const prior=get();
  dispatchEditor.captions(d);
  const complex=['contract','request','job','rect','daily','handover','sheet','rows','headers','noticeLogos','dispatch'];
  // Picture slots are immutable for the room. Keep megabytes of data URLs
  // out of the text comparison and preserve existing preview object URLs.
  const comparable=(value,k)=>k==='sheet'&&value?.photos?{...value,photos:undefined}:value;
  const layoutChanged=complex.some(k=>JSON.stringify(comparable(d[k],k))!==JSON.stringify(comparable(prior[k],k)));
  if(layoutChanged){
   const folded=[...form.querySelectorAll('details')].map(el=>el.open);
   const paste=$('pasteText').value,hidden=$('paster').hidden;
   write(d);
   [...form.querySelectorAll('details')].forEach((el,i)=>{if(i<folded.length)el.open=folded[i]});
   $('pasteText').value=paste;$('paster').hidden=hidden;
  }else{
   if(JSON.stringify(d.marks)!==JSON.stringify(prior.marks)||JSON.stringify(d.typography)!==JSON.stringify(prior.typography)||
     Object.keys(prior.marks||{}).some(k=>textMarks.lookup(d,k)!==textMarks.lookup(prior,k)))formatUI.load(d,true);
   for(const el of controls){
    const k=el.dataset.doc;
    if(d[k]===prior[k])continue;
    if(el.type==='checkbox')el.checked=d[k];else el.value=d[k];
   }
   if(d.date!==prior.date)$('meetDate').value=d.date;
   if(d.body!==prior.body||d.title!==prior.title){
    if(api.team.is(kind))teamEditor.write(d);
    if(kind===api.meetingNotice.kind||items.get(kind).publicNotice)noticeEditor.write(d);
   }
   sync();
  }
  changedDoc('');
 }
 function start(){
  listProfiles();refreshPicker();
  const name=document.body.dataset.start||(globalThis.letterDocumentCenter?.state().home||globalThis.letterPersonal?.enabled('restore')===false?null:read(lastKey));
  if(name&&items.has(name)&&name!==original)choose(name);else resumeLetter();
 }
 return {readyLogos,get active(){return active()},get kind(){return kind},get stamp(){return stamp},get unwritten(){return unwritten},markUnwritten(){unwritten=true},flush,choose,mayReplace,get,openLetter,openDraft,receiveEdit,check,fresh,save,exportWord,render:renderDoc,changeStyle:changedDoc,start,parseExternal,
  ...(globalThis.letterPersonal?{cancelPendingSave:()=>clearTimeout(saveTimer),pinned:()=>{unwritten=false}}:{})};
})();
projectUI.start();
// A PDF renders the measured sheets, never the editor controls.
$('printPdf').onclick=async(_event,fromBody=false,onPrepared)=>{
 if(!ready()||document.body.classList.contains('reading'))return;
 if(filing.printing||pdfPosition)return;
 const btn=$('printPdf');btn.disabled=true;
 let log=globalThis.letterLog?.operation?.('PRINT_PREP','web','check');
 try{
  // The native PDF bridge can take a snapshot without a beforeprint event.
  previewSync.preparePrint();
  await songReady;if(!await personalFonts.ready(true,projectUI.active?projectUI.get():getDraft()))return;
  log?.at('verify');
  const version=revision,stamp=projectUI.stamp;
  let m;
  if(projectUI.active){m=projectUI.check(true);if(!m)return}
  else{
   m=model();render('',m);
   const problems=reviewLayout(m);
   if(problems.length)return notify(problems[0]);
   if(!documentCheck.inspect(getDraft(),m,true))return;
  }
  globalThis.letterFormFields?.beginPDF?.();
  log?.at('decode');
  document.body.classList.add('preparingPrint');printPhotos(true);
  const pictures=Array.from($('sheets').querySelectorAll('img'));
  for(const img of pictures)img.loading='eager';
  await Promise.all(pictures.map(img=>img.decode()));
  if(version!==revision||stamp!==projectUI.stamp)return notify('准备打印期间文稿有改动，请核对后重新导出。');
  log?.at('host');
  const bridge=window.webkit?.messageHandlers?.printDoc;
  // A detached native editor cannot switch to the browser print path.
  if(fromBody===true&&!bridge){log?.cancel('changed');return}
  if(bridge){
   filing.beginPDF(projectUI.active?projectUI.get():getDraft(),m);
   // A native editor sheet awaits its own reply and presents on that sheet.
   if(fromBody===true){
    const title=String(m.subject||'文稿');
    // The sheet checks its session again after this handler releases print mode.
    if(onPrepared){onPrepared(log);log=null}
    else log?.ok('requested');
    return title;
   }
   bridge.postMessage(m.subject);
   log?.ok('requested');
  }
  else {window.print();log?.ok('unconfirmed')}
 }catch(_){log?.fail();filing.finishPDF(false);notify('无法准备打印，请检查预览中的图片，或在导出 Word 后再打印。')}
 finally{
  log?.cancel();
  if(!pdfPosition)printPhotos(false);
  document.body.classList.remove('preparingPrint');btn.disabled=false;
  if(!filing.printing)globalThis.letterFormFields?.endPDF?.();
 }
};
window.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='p'){
  e.preventDefault();
  if(document.body.classList.contains('reading'))return notify('请在 Word 或 WPS 中打印原稿，保留原页眉和分节。');
  $('printPdf').click();
 }
});
let pdfPosition,pdfLog;
async function beginPDF(withDimensions=false){
 if(document.body.classList.contains('reading')||pdfPosition||filing.printChanged)return 0;
 pdfLog=globalThis.letterLog?.measure?.('PDF','decode');
 const desk=$('desk'),editor=document.querySelector('.editor');
 pdfPosition=[desk.scrollLeft,desk.scrollTop,editor.scrollTop,scrollY,scrollX];
 document.body.classList.add('pdfCapture');document.documentElement.classList.add('pdfCapture');
 window.scrollTo(0,0);
 printPhotos(true);
 await Promise.all([document.fonts.ready,...Array.from($('sheets').querySelectorAll('img'),img=>img.decode())]);
 if(filing.printChanged)return 0;
 if(scrollX||scrollY)window.scrollTo(0,0);
 pdfLog?.at('verify');
 const pages=$('sheets').children;
 const [width,height]=document.body.classList.contains('requestPaper')?[516,647]:document.body.classList.contains('landscapePaper')?[842,595]:[595,842];
 for(let i=0;i<pages.length;i++){
  const r=pages[i].getBoundingClientRect();
  if(Math.abs(r.top+scrollY-i*height)>1||Math.abs(r.left+scrollX)>1||r.width!==width||r.height!==height)return 0;
 }
 pdfLog?.at('host');
 return withDimensions?[pages.length,width,height]:pages.length;
}
// Retrying a failed WKWebView reply must not repeat a file write, an
// archive, a success event or a notification.
function restorePDFView(){
 printPhotos(false);
 if(pdfPosition){
  document.body.classList.remove('pdfCapture');document.documentElement.classList.remove('pdfCapture');
  zoom();
  const [x,y,top,scroll,left]=pdfPosition;
  $('desk').scrollLeft=x;$('desk').scrollTop=y;document.querySelector('.editor').scrollTop=top;window.scrollTo(left,scroll);
  pdfPosition=null;
 }
 globalThis.letterFormFields?.endPDF?.();
}
function finishPDF(ok){
 if(pdfLog){pdfLog(ok?'PDF':'PDF_FAIL');pdfLog=null}
 else globalThis.letterLog?.add(ok?'PDF':'PDF_FAIL');
 restorePDFView();
 notify(ok?'PDF 已保存。':'PDF 生成失败，请检查排版后再试。');
}
