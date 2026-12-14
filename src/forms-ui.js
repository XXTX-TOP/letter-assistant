function makeSheetFields({input,changedDoc,choose}){
 const api=workForms,root=$('sheetFields');
 let def=null,q=null;
 const cols=(...cells)=>'<div class="wfCols">'+cells.join('')+'</div>';
 const hint=s=>'<div class="hint">'+s+'</div>';
 const button=(id,label)=>'<button type="button" class="link" id="'+id+'">'+label+'</button>';
 const rule=s=>'<h3>'+s+'</h3>';
 const dateFields=api.dates;
 const focusKey=k=>'wf'+(def.id===0?({current:'area',issue:'area',impact:'area',purpose:'area',target:'area',action:'area',verify:'inspect'}[k]||k):k==='time'?'day':k);
 function field(k,hint='',row=false){
  const label=(row?def.columns:def.labels)[k];
  const multi=row?def.entryMulti?.includes(k):(def.multi?.includes(k)||def.resident&&/^(?:intro|cleanup|cooperate|thanks|access|blessing)$/.test(k));
  const type=!row&&dateFields.has(k)?'date':k==='time'||def.resident&&api.resident.times.has(k)?'time':'text';
  const cash=k==='due'||k==='paid';
  const dataList=(!row&&k==='project')?' list="siteNames"':(!row&&(k==='center'||def.schedule&&k==='issuer'))?' list="centerNames"':'';
  const attrs=dataList+' data-sheet="'+k+'" maxlength="'+api.limit(def,k,row)+'" placeholder="'+(hint||(/签字|签名|综述人\/日期|审批人/.test(label)?'可留空手签':''))+'"';
  return '<label class="field"><span>'+label+(cash?'（元）':'')+'</span>'+
   (multi?'<textarea '+attrs+' rows="'+(row?2:def.interview||def.assessment?3:4)+'"></textarea>':'<input '+attrs+' type="'+type+'"'+(cash?' inputmode="decimal"':'')+(k==='match'?' list="wfMatch"':'')+'>')+'</label>';
 }
 function bind(box,obj,index=null){
  for(const el of box.querySelectorAll('[data-sheet]')){
   const k=el.dataset.sheet,field=index===null?k:'entries.'+index+'.'+k;
   el.dataset.richPath='sheet.'+field;
   el.value=obj[k];
   const commit=()=>{
    if(el.inputMode==='decimal'){
     const v=projectContract.digits(el.value.trim());
     if(!/^(?:\d{1,12}(?:\.\d{0,2})?)?$/.test(v)){el.value=obj[k];return notify('金额请填非负数，最多两位小数。')}
     if(el.value!==v)el.value=v;
    }
    if(def.resident&&el.value.includes('\n'))el.value=el.value.replace(/\n+/g,' ');
    if(obj[k]===el.value)return;
    if(def.resident&&k==='reserve'&&el.value!=='custom'&&q.access){
     if(!confirm('切换通行安排将清空自填说明，继续吗？')){el.value=q.reserve;return}
     q.access=root.querySelector('[data-sheet=access]').value='';
    }
    if(def.resident&&k==='phase'&&el.value!=='done')q.bait=root.querySelector('[data-sheet=bait]').value='pending';
    obj[k]=el.value;
    if(def.resident&&el.tagName==='SELECT')noticeState();
    changedDoc(focusKey(field));
   };
   el.onfocus=()=>followInput(focusKey(field));
   el.oninput=e=>{if(!e.isComposing)commit()};
   el.oncompositionend=el.onchange=commit;
  }
 }
 function picturePanel(){
  return '<div class="group" id="wfImages"><div class="labelrow"><b>现场照片 <small id="wfPicCount"></small></b>'+button('wfAddPic','＋ 添加照片')+'</div>'+
   '<input id="wfPicker" type="file" multiple hidden accept="image/jpeg,image/png"><div class="wfPhotos" id="wfPhotos"></div>'+
   hint('只选取本次记录所需的 JPG / PNG。照片随 Word 和草稿保存，请核对个人信息和发送范围。大图较多时请手动保存草稿。')+'</div>';
 }
 function showPhotos(){
  releasePhotos(q.photos);
  $('wfPhotos').replaceChildren();
  $('wfPicCount').textContent=q.photos.length+' / '+api.photoCount;
  $('wfAddPic').disabled=q.photos.length>=api.photoCount;
  q.photos.forEach((pic,i)=>{
   const box=document.createElement('div'),img=document.createElement('img');
   box.className='wfPhoto';img.alt='现场照片 '+(i+1);img.src=photoURL(pic);img.decoding='async';box.append(img);
   function action(label,op){
    const el=document.createElement('button');el.type='button';el.className='link';el.textContent=label;
    el.setAttribute('aria-label',label+'第 '+(i+1)+' 张照片');
    el.onclick=()=>{op();showPhotos();changedDoc('wfphotos')};box.append(el);
   }
   if(i)action('前移',()=>q.photos.splice(i-1,0,q.photos.splice(i,1)[0]));
   action('移除',()=>q.photos.splice(i,1));$('wfPhotos').append(box);
  });
 }
 function pictures(){
  const picker=$('wfPicker'),add=$('wfAddPic');
  showPhotos();
  add.onclick=()=>{if(!window.letterPeers?.guard('协作时暂不添加现场照片。请先保留本机草稿并结束协作。'))picker.click()};
  picker.onchange=async()=>{
   const files=Array.from(picker.files);picker.value='';
   if(!files.length||pending||window.letterPeers?.guard('请结束协作后再更换图片。'))return;
   if(files.length+q.photos.length>api.photoCount)return notify('最多添加 '+api.photoCount+' 张图片。');
   if(files.some(f=>f.size>20*1024*1024)||files.reduce((n,f)=>n+f.size,0)+q.photos.reduce((n,f)=>n+f.url.length*.75,0)>api.photoBytes-400)
    return notify('单张照片请控制在 20 MB 内，合计不超过 70 MB。');
   pending++;add.disabled=true;
   try{
    const all=[];
    for(const f of files){
     const url=await new Promise((ok,fail)=>{const r=new FileReader();r.onerror=fail;r.onload=()=>ok(r.result);r.readAsDataURL(f)});
     if(!/^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)/.test(url))throw Error();
     const im=new Image();im.src=url;await im.decode();
     all.push(api.picture({url,w:im.naturalWidth,h:im.naturalHeight}));
    }
    q.photos.push(...all);showPhotos();changedDoc('wfphotos');
   }catch(_){notify('请选择完整的 JPG 或 PNG 图片，单张不超过 4500 万像素。')}
   finally{pending--;add.disabled=q.photos.length>=api.photoCount}
  };
 }
 function tableRows(){
  const el=$('wfList'),fields=Object.keys(def.columns);
  el.replaceChildren();
  if(!q.entries.length)q.entries.push(api.entry(def));
  q.entries.forEach((r,i)=>{
   const card=document.createElement('div');card.className='wfRow group';
   const pair=(a,b)=>cols(field(a,'',true),field(b,'',true));
   card.innerHTML='<div class="labelrow"><b>'+(def.interview?'约谈事项 '+(i+1):'第 '+(i+1)+' 行')+'</b>'+button('wfDelete'+i,'移除')+'</div>'+
    (def.interview?field('issue','记录事实、时间、点位和证据来源',true)+field('reply','按现场陈述记录，可留空',true)+
     field('action','写明要求和核对标准',true)+pair('owner','deadline'):def.schedule?field('area','多处用顿号分隔',true)+cols(field('days','如 1、15、29',true),field('workers','按实际排班',true)):def.id===45?pair('day','company')+field('content','',true)+pair('worker','engineer')+pair('leader','remark'):pair('name','model')+pair('quantity','match'));
   el.appendChild(card);bind(card,r,i);
   const del=$('wfDelete'+i);
   del.onclick=()=>{
    if(Object.values(r).some(s=>s.trim())&&!confirm('要移除第 '+(i+1)+' 行内容吗？'))return;
    formatUI.reindex('sheet.entries',i);q.entries.splice(i,1);tableRows();changedDoc('wfpage');
   };
  });
  $('wfAddRow').disabled=q.entries.length>=200;
  $('wfAddRow').onclick=()=>{
   if(q.entries.length>=200)return;
   q.entries.push(api.entry(def));tableRows();changedDoc('wfpage');
   el.lastElementChild.querySelector('[data-sheet]').focus();
  };
  $('wfApplyRows').onclick=()=>{
   try{
    const base=q.entries.slice(),rows=[];
    while(base.length&&!Object.values(base[base.length-1]).some(s=>s.trim()))base.pop();
    let first=true;
    for(const {row,at} of letterTools.pastedRows($('wfPaste').value)){
     if(row.length!==fields.length)throw Error('请核对第 '+at+' 行，应有 '+fields.length+' 列。');
     if(first){
      first=false;
      if(fields.every((key,j)=>row[j]===def.columns[key]))continue;
     }
     if(base.length+rows.length>=200)throw Error('请核对明细数量，整表最多 200 行。');
     const entry=api.entry(def);
     fields.forEach((key,j)=>{
      const s=def.entryMulti?.includes(key)?letterTools.clean(row[j]).replace(/\t/g,' '):letterTools.one(row[j]);
      if(s.length>api.limit(def,key,true))throw Error('第 '+at+' 行的“'+def.columns[key]+'”超过长度限制。');
      entry[key]=s;
     });
     rows.push(entry);
    }
    if(!rows.length)return notify('请粘贴制表符分隔的明细。');
    // Validate the combined form (including the interview text budget) before
    // replacing any card or discarding the user's clipboard text.
    const entries=base.concat(rows);
    api.normalize({...projectDocs.blank(def.kind),sheet:{entries}});
    q.entries=entries;
    $('wfPaste').value='';$('wfBulk').open=false;tableRows();changedDoc('wfpage');notify('已追加 '+rows.length+' 行，原有内容保留。');
   }catch(e){notify(e.message)}
  };
 }
 function rowsPanel(){
  return rule(def.interview?'二、问题与整改要求':def.schedule?'维保排班':def.id===45?'每日施工记录':'材料明细')+
   hint(def.interview?'每个问题单独记录，序号随内容自动调整。没有核实的说明、要求和时限可留空。':def.schedule?'同一组电梯可填多个日期。换人时新增一行，区域填相同文字。按日期自动排序、合并区域、计算次数。':'原表预留 '+def.capacity+' 行，超出后自动续页。')+
   '<datalist id="wfMatch"><option value="相符"><option value="不相符"><option value="待核"></datalist>'+
   '<details id="wfBulk"><summary>粘贴 Excel 明细</summary><div class="group">'+hint('按以下顺序复制，不含序号，空列请保留。')+
   hint(Object.values(def.columns).join(' / '))+'<textarea id="wfPaste" aria-label="Excel 明细"></textarea>'+button('wfApplyRows','追加明细')+'</div></details>'+
   '<div id="wfList" class="group"></div>'+button('wfAddRow',def.interview?'＋ 新增约谈事项':'＋ 添加一行');
 }
 function noticeItems(){
  const n=api.resident,host=$('noticeItems');
  if(!host)return;
  const title=def.kind===n.lift?'保养内容':def.kind===n.decor?'提醒事项':'注意事项';
  const ids=n.order(def.kind,q),shown=n.visibleItems(def.kind,q);
  host.innerHTML=ids.map(k=>{
   const index=shown.indexOf(k),base=def.kind===n.decor&&def.labels['show'+k.slice(4)];
   const action=(op,label,off)=>'<button type="button" class="link" data-move="'+op+'" aria-label="'+label+title+' '+(index+1)+'"'+(off?' disabled':'')+'>'+label+'</button>';
   return '<div data-item="'+k+'"'+(index<0?' hidden':'')+'><div class="labelrow"><label for="notice-'+k+'">'+title+' '+(index+1)+'</label><span class="actions2">'+
    action('up','上移',index<=0)+action('down','下移',index===shown.length-1)+action('remove',base?'收起':'删除',shown.length===1&&def.kind!==n.pause)+'</span></div>'+
    '<textarea id="notice-'+k+'" data-sheet="'+k+'" rows="3" maxlength="'+api.limit(def,k)+'" placeholder="填写内容，序号自动生成"></textarea></div>';
  }).join('')+'<button type="button" id="wfAddItem" class="link">＋ 新增'+title+'</button>';
  bind(host,q);
  const render=k=>{
   q.itemOrder=ids.join(',');
   noticeItems();changedDoc('wf'+(k||'intro'));
   const el=k&&$('notice-'+k)||$('wfAddItem');el.focus({preventScroll:true});el.scrollIntoView({block:'nearest'});
  };
  $('wfAddItem').onclick=()=>{
   if(ids.length>=200)return notify('一份通知最多 200 条，请分开编写。');
   const used=new Set([...ids,...Object.keys(def.labels)]);
   let num=1;while(used.has('item'+num))num++;
   const key='item'+num;
   q[key]='';ids.push(key);render(key);
  };
  for(const btn of host.querySelectorAll('[data-move]'))btn.onclick=()=>{
   const k=btn.closest('[data-item]').dataset.item,at=ids.indexOf(k),index=shown.indexOf(k);
   if(at<0||index<0)return;
   if(btn.dataset.move==='remove'){
    const toggle=def.kind===n.decor&&root.querySelector('[data-remind="'+k.slice(4)+'"]');
    if(toggle){toggle.click();return}
    if(def.kind===n.pest&&k==='item2'&&q.bait==='yes')return notify('请先核对药剂投放选项，再删除已投放的提醒。');
    if(q[k].trim()&&!confirm('删除第 '+(index+1)+' 条'+title+'？其余内容会自动重新编号。'))return;
    ids.splice(at,1);delete q[k];render(shown[index+1]||shown[index-1]);return;
   }
   const pos=ids.indexOf(shown[index+(btn.dataset.move==='up'?-1:1)]);
   if(pos<0)return;
   [ids[at],ids[pos]]=[ids[pos],ids[at]];render(k);
  };
 }
 function noticeFields(){
  const n=api.resident,kind=def.kind;
  const status=k=>'<label class="field"><span>'+def.labels[k]+'</span><select data-sheet="'+k+'">'+
   Object.entries(n.choices[k]).map(([value,label])=>'<option value="'+value+'">'+label+'</option>').join('')+'</select></label>';
  const any=k=>n.choices[k]?status(k):field(k);
  const fields=ks=>ks.map(k=>k==='items'?'<div id="noticeItems" class="group"></div>':any(k)).join('');
  const group=(name,items)=>'<details class="noticeBody"><summary>'+name+'</summary><div class="group">'+fields(items)+'</div></details>';
  let main='',content='';
  if(kind===n.lift){
   main=field('place')+field('workDate')+cols(field('start'),field('end'))+field('company')+status('reserve')+field('access');
   content=group('称呼、保养内容及结束语',['salutation','items','thanks']);
  }else if(kind===n.pest){
   main=status('phase')+field('workDate')+field('site')+status('bait');
   content=group('称呼、注意事项及结束语',['salutation','items','thanks']);
  }else if(kind===n.pause){
   main=field('holiday','如国庆、春节')+cols(field('firstDay'),field('lastDay'))+field('range')+field('phone','请核对本项目公开热线')+status('staffed');
   content=group('称呼、节前安排及祝福语',['salutation','cleanup','cooperate','items','blessing']);
  }else if(kind===n.water){
   main=fields(['salutation','intro','items','thanks']);
  }else if(kind===n.decor){
   main=field('room')+field('salutation')+field('intro')+rule('本户提醒事项')+
    '<div class="noticeTopics">'+[1,2,3,4,5].map(i=>'<label><input type="checkbox" data-remind="'+i+'">'+def.labels['show'+i]+'</label>').join('')+'</div>'+
    fields(['items','thanks'])+picturePanel();
   content=hint('群消息仅复制文字。涉及单户房号和现场图时请私发，图片需另行附上。');
  }else if(def.standardNotice){
   main=fields(['headline',...(def.when?['schedule','site']:[]),'salutation','intro','items','phone','thanks']);
  }
  return '<div class="labelrow">'+button('wfCopy',kind===n.decor?'复制业主私信':'复制业主群消息')+
   button('wfFresh','另起一份')+'</div>'+main+content+rule('落款及发布日期')+field('issuer')+
   '<div class="noticeDate">'+field('issued')+button('wfToday','用今天')+'</div>'+
   '<details id="wfChat"><summary>'+(kind===n.decor?'查看业主私信':'查看业主群消息')+'</summary>'+
   '<textarea id="wfCopied" readonly aria-label="通知消息文字"></textarea></details>';
 }
 function noticeState(){
  if(!def.resident)return;
  const setVisible=(name,show)=>{root.querySelector('[data-sheet="'+name+'"]').closest('label').hidden=!show};
  const n=api.resident;
  if(def.kind===n.lift)setVisible('access',q.reserve==='custom');
  if(def.kind===n.pest)setVisible('bait',q.phase==='done');
  if(def.kind===n.decor)for(const box of root.querySelectorAll('[data-remind]')){
   const i=box.dataset.remind;
   box.checked=q['show'+i]==='yes';
  }
 }
 function noticeActions(){
  const list=$('residentKind');
  const groups=new Map(),n=api.resident;
  for(const name of n.kinds){
   const category=n.defs.get(name).category||'常用通知';
   if(!groups.has(category)){
    const group=document.createElement('optgroup');group.label=category;groups.set(category,group);list.append(group);
   }
   groups.get(category).append(new Option(name,name));
  }
  noticeItems();
  list.value=def.kind;
  list.onchange=()=>{if(!choose(list.value))list.value=def.kind};
  for(const box of root.querySelectorAll('[data-remind]'))box.onchange=()=>{
   const i=box.dataset.remind;
   if(!box.checked&&n.visibleItems(def.kind,q).length===1){
    box.checked=true;notify('请至少选择一项提示。');return;
   }
   q['show'+i]=box.checked?'yes':'no';noticeItems();noticeState();changedDoc('wfitem'+i);
  };
  $('wfToday').onclick=()=>{
   q.issued=root.querySelector('[data-sheet="issued"]').value=today();changedDoc('wfissued');
  };
  $('wfFresh').onclick=()=>{
   if(!confirm('保留落款单位，恢复模板文字和今天的日期。清空上一份的时段、现场资料和确认状态。请先保存需要留存的草稿，继续吗？'))return;
   const d=projectDocs.blank(def.kind);
   d.embed=input('embed').checked;d.sheet.issuer=q.issuer;
   if(def.kind===api.resident.lift)d.sheet.start=d.sheet.end=d.sheet.place='';
   if(def.kind===api.resident.water)d.sheet.salutation=q.salutation;
   choose(d.kind,d,true);
  };
  noticeState();
 }
 function assessmentFields(pair){
  const level='<label class="field"><span>警告等级</span><select data-sheet="level">'+
   Object.entries(api.assessment.levels).map(([v,s])=>'<option value="'+v+'">'+s+'</option>').join('')+'</select></label>';
  return '<div class="labelrow"><b>员工信息</b>'+button('wfToday','日期填今天')+'</div>'+
   pair('day','department')+pair('employee','employeeId')+pair('position','maker')+
   rule(def.warning?'事项与处理':'考核记录')+
   field('detail','填写时间、地点、事项和可核实的记录')+field('basis','填写已确认的制度名称、条款或考核标准')+
   (def.warning?cols(level,field('times','未确认可留空'))+
    hint('原表含员工同意处罚结果的印刷声明。请核对适用范围，留给员工本人签署。'):
    field('result','按实际考核结果填写，可留空手写')+field('comment','由员工本人填写或按其原意记录，可留空')+
    '<details><summary>表单编号与生效时间（选填）</summary>'+pair('formNumber','effectiveOn')+'</details>')+
   hint('存根和回执同步打印，员工签名、考核、审批均留空。请按内部人事资料保管。');
 }
 function interviewFields(pair){
  return '<div class="wfOutline"><label class="field"><span>常用约谈提纲</span><select id="wfOutline">'+
   '<option value="">通用记录</option>'+Object.keys(api.interview.outlines).map(s=>'<option>'+s+'</option>').join('')+
   '</select></label>'+button('wfAppend','加入提纲')+'</div>'+
   hint('提纲只提供可编辑的议题，保留已填内容。签字和签署日期由双方现场填写。')+
   field('project','填写后自动生成页眉标题')+field('subject','本次具体约谈事由')+pair('day','time')+pair('venue','mode')+pair('host','recorder')+
   '<details class="wfSection"><summary>自定义页眉与表单生效日期</summary><div class="group">'+field('headline','留空按项目名称生成')+field('effectiveOn')+
   hint('按已启用的表单版本填写，可留空。会议时间单独记录。')+'</div></details>'+
   rule('一、参与方与约谈背景')+field('organizer')+field('target')+field('attendees','可注明单位、姓名和职务')+field('background','简述起因、时间范围及可核对的资料')+
   rowsPanel()+rule('三、处理意见与跟进')+field('disposition','记录现场提出的处理意见，待核事项单列')+field('feedback','明确反馈方式、材料及复查安排')+
   pair('feedbackBy','reviewer')+field('notes','可记录双方对事实或期限的不同意见')+field('attachment','可填写照片、工单、签到表或附件编号');
 }
 function interviewActions(){
  const select=$('wfOutline'),add=$('wfAppend');
  add.disabled=true;
  select.onchange=()=>{add.disabled=!select.value};
  add.onclick=()=>{
   let count;
   try{count=api.interview.append(q,select.value)}catch(e){return notify(e.message)}
   if(!count)return notify('这些议题已经在表中。');
   root.querySelector('[data-sheet=subject]').value=q.subject;
   tableRows();changedDoc('wfpage');
   notify('已加入 '+count+' 个议题，请补充本次约谈的事实和要求。');
  };
 }
 function blocks(){
  if(def.resident)return noticeFields();
  const pair=(a,b)=>cols(field(a),field(b)),id=def.id;
  if(!id){
   const labels=api.ticketHeadings;
   return button('wfCopy','复制完整报事单')+field('subject')+field('place')+pair('urgency','funds')+pair('contact','phone')+
    rule(labels[0])+pair('area','current')+field('issue')+field('impact')+field('purpose')+field('target')+field('action','留空用“维修、改造或增设”')+
    rule(labels[1])+field('scope')+field('content')+field('requirements')+rule(labels[2])+hint(api.ticketQuote)+rule(labels[3])+field('inspect')+field('verify')+
    '<textarea id="wfCopied" readonly hidden aria-label="完整报事单文字"></textarea>';
  }
  if(def.assessment)return assessmentFields(pair);
  if(def.interview)return interviewFields(pair);
  if(id===23)return field('headline','电梯维保进行中')+field('salutation','尊敬的各位业主：')+field('company')+pair('year','month')+
   field('scope','小区内所有电梯')+rowsPanel()+field('remark','每行填写一项')+field('access','请根据确认后的实际情况填写')+field('issuer')+field('day');
  if(id===21)return pair('day','week')+field('project')+field('previous')+field('risks')+
   '<label class="field"><span>本周安全管理情况评价</span><select data-sheet="evaluation"><option value="">未评价，保留两个空框</option>'+
   api.riskOptions.map((s,i)=>'<option value="'+(i+1)+'">'+s+'</option>').join('')+'</select></label>'+
   field('next')+rule('意见与签名')+hint('意见及日期按实际情况填写，签名位置留给本人签署。')+
   field('officer')+field('officerDate')+field('director')+field('directorDate');
  if(id===22)return pair('year','month')+pair('meetingTime','venue')+pair('host','recorder')+field('attendees')+
   rule('会议内容')+Object.keys(api.monthlyTopics).map(k=>field(k)).join('')+field('remark')+field('attachment','按实际随附材料逐项填写');
  if(id===12)return pair('day','time')+field('place')+hint('按实际发生时间填写。综述人及签名日期留空时，打印后手签。')+
   Object.keys(api.sections).map(k=>'<div class="wfSection group">'+field(k)+(k==='summary'?picturePanel():'')+field(k+'Sign','姓名 / 日期，留空手签')+'</div>').join('')+
   pair('recorder','leader')+field('remark')+hint(api.notice);
  const ident=pair('project','category');
  switch(id){
   case 45:return field('project')+field('job')+rowsPanel();
   case 46:return ident+pair('amount','company')+pair('contact','phone')+pair('vendor','vendorPhone')+
    rule('验收内容和意见')+field('content')+field('reviewers')+field('opinion')+field('quality')+pair('leader','leaderDate')+pair('contractor','contractorDate');
   case 48:return field('project')+field('job')+pair('inspector','when')+field('content')+pair('deadline','leader')+field('recheck')+field('opinion');
   case 50:return pair('project','applicationDate')+pair('job','company')+pair('term','acceptanceDate')+
    rule('质保金')+hint('输入小写金额，人民币大写随之更新。实退金额请据实填写。')+
    ['due','paid'].map(k=>field(k,'0.00')+'<output id="wfUpper'+k+'" class="wfAmount"></output>').join('')+
    '<div id="wfDiff" class="hint"></div>'+field('reason')+field('withheld')+pair('manager','accountant')+pair('leader','contractor')+hint(def.note);
   case 57:case 58:return ident+rowsPanel()+rule('确认栏')+pair('contractor','center')+pair('engineer','quality');
   case 59:return ident+pair('contact','phone')+pair('amount','urgency')+field('address')+field('description')+picturePanel()+field('materials')+field('quantity')+pair('applicant','approver');
  }
 }
 function update(d){
  const data=d.sheet,{problems,notes}=api.issues(def,data);
  $('wfNotes').textContent=problems.concat(notes).join('\n');$('wfNotes').hidden=!problems.length&&!notes.length;
  if(def.id===50){
   const a=api.refund(data.due),b=api.refund(data.paid);
   $('wfUpperdue').textContent=a?.upper||'人民币大写待填';
   $('wfUpperpaid').textContent=b?.upper||'人民币大写待填';
   $('wfDiff').textContent=a?.digits&&b?.digits&&a.n>=b.n?'应退与实退差额 '+projectContract.cash(a.n-b.n)+' 元':'';
  }
  if(def.resident)$('wfCopied').value=api.resident.message(def.kind,data);
  else if(!def.id)$('wfCopied').value=api.ticketText(data).map(r=>r[1]).join('\n');
 }
 function write(d){
  root.replaceChildren();q=d.sheet||null;def=api.records.get(d.kind)||null;
  releasePhotos(q?.photos||[]);
  if(!q)return;
  root.classList.toggle('noticeForm',!!def.resident);
  root.innerHTML=(def.assessment?'<label class="field"><span>员工考核</span><select id="wfAssessment"></select></label>':def.resident?'<label class="field"><span>业主通知与提示</span><select id="residentKind"></select></label>':def.id>=45?'<label class="field"><span>工程管理表单</span><select id="sheetChoose"></select></label>':'')+
   (def.id?'<div class="wfCode"><b>'+(def.assessment?def.code||'日常考核':def.interview?'约谈记录':def.elevator?'电梯安全管理':def.code)+'</b><span>'+(def.landscape?'横向 A4':'纵向 A4')+(def.assessment?' · 存根和回执':def.id===46?' · 2024 修改版':'')+'</span></div>':'')+
   '<div id="wfNotes" hidden role="alert"></div>'+blocks()+
   '<div class="wfChecks">'+(def.id&&!def.elevator?'<label class="check"><input type="checkbox" id="wfLogo">页眉使用北方物业标识</label>':'')+
   '<label class="check"><input type="checkbox" id="wfEmbed">Word 内嵌字体</label></div>';
  if(def.id>=45){
   const chooseBox=$('sheetChoose');
   for(const item of api.engineering)chooseBox.add(new Option(item.code+'　'+item.kind,item.kind));
   chooseBox.value=d.kind;chooseBox.onchange=()=>{if(!choose(chooseBox.value))chooseBox.value=d.kind};
  }
  bind(root,q);
  if(def.resident)noticeActions();
  if(def.assessment){
   const list=$('wfAssessment');
   for(const name of api.assessment.kinds)list.add(new Option(name,name));
   list.value=d.kind;list.onchange=()=>{if(!choose(list.value))list.value=def.kind};
   $('wfToday').onclick=()=>{
    q.day=root.querySelector('[data-sheet=day]').value=letterTools.today();changedDoc('wfday');
   };
  }
  if(def.interview)interviewActions();
  if(def.columns)tableRows();
  if(def.photo)pictures();
  if(!def.id)$('wfCopy').onclick=async()=>{
   const current=def,area=$('wfCopied'),panel=$('wfChat');
   if(def.resident){
    const {problems}=api.issues(def,q);
    if(problems.length)return notify(problems[0]);
    const msg=api.resident.message(def.kind,q);
    $('report').textContent='';
    if(!documentCheck.inspect({kind:def.kind,sheet:q},null,true))return;
    area.value=msg;
   }else area.value=api.ticketText(q).map(x=>x[1]).join('\n');
   const wasOpen=panel?.open;
   if(panel)panel.open=true;area.hidden=false;area.select();
   try{
    const copied=filing.message(area.value,projectUI.get());
    if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(area.value);
    else if(!document.execCommand('copy'))throw Error();
    copied();if(!area.isConnected)return;
    if(panel)panel.open=wasOpen;else area.hidden=true;
    notify(current.resident?q.photos?.length?'已复制文字，请另附现场照片。':'通知文字已复制，未发送。':'已复制工作报事单。');
   }catch(_){notify('文字已选中，可按复制快捷键。')}
  };
  for(const [id,key]of [['wfLogo','branding'],['wfEmbed','embed']])if($(id)){
   $(id).checked=d[key];$(id).onchange=()=>{input(key).checked=$(id).checked;changedDoc('')};
  }
  update(d);
 }
 return {write,update,get:()=>q};
}
