// Full titles and meeting text remain the canonical, portable fields. Old
// drafts that don't conform stay in full-text mode, without any conversion.
function makeNoticeEditor({changedDoc,kind}){
 const p=projectDocs,m=p.meetingNotice,full=$('docTitle'),topic=$('topicName'),body=$('docBody');
 const titleButton=$('titleMode'),switcher=$('meetEdit');
 let ending='',detail=false,parts=null,rowEdit=null;
 function titleMode(useTopic){
  const show=!!ending&&useTopic;
  $('topicWrap').hidden=!show;full.hidden=show;full.required=!show;topic.required=show;
  $('titleLabel').closest('label').htmlFor=show?topic.id:full.id;
  titleButton.hidden=!ending;titleButton.textContent=show?'编辑完整标题':'只填事项';
  if(!show)return;
  $('topicEnd').textContent=ending;
  topic.setAttribute('aria-label',ending.slice(1)+'事项');
  topic.value=full.value?full.value.slice(2,-ending.length):'';
 }
 function titleInput(e){
  if(e?.isComposing||!ending||!full.hidden)return;
  const title=p.completeTitle(kind(),topic.value);
  if(title.length>p.schema.title){
   topic.value=full.value.slice(2,-ending.length);notify('事项太长，请精简标题。');return;
  }
  // Normalize a pasted complete title without disrupting live Chinese input.
  if(e?.inputType==='insertFromPaste'||e?.type==='change'||topic.value.trim().startsWith('关于')&&topic.value.trim().replace(/[：:。]$/,'').endsWith(ending)){
   topic.value=title.slice(2,-ending.length);
  }
  if(full.value!==title){full.value=title;changedDoc('title')}
 }
 previewSync.field(topic,titleInput);
 titleButton.onclick=()=>{
  if(!ending)return;
  if(!full.hidden){
   const title=p.completeTitle(kind(),full.value);
   if(title.length>p.schema.title)return notify('完整标题过长，请精简后再切换。');
   if(title!==full.value&&full.value&&!confirm('切换后将使用“'+title+'”，继续吗？'))return;
   if(full.value!==title){full.value=title;changedDoc('title')}
  }
  titleMode(!full.hidden);(full.hidden?topic:full).focus();
 };
 const inputs={intro:'meetIntro',when:'meetWhen',early:'meetEarly',venue:'meetVenue',attendees:'meetAttendees'};
 function update(heading,order){
  rowEdit=null;
  if(!detail)return;
  apply(m.compose(parts),heading,order);
 }
 function apply(content,heading,order){
  if(content.length>p.schema.body){
   const previous=m.read(body.value);
   if(previous)mode(previous);
   notify('会议通知已达正文长度上限，已保留上次可保存的内容。请拆分长文或改用附件。');return;
  }
  if(heading)formatUI.arrangeLines(body.value,content,heading,order);
  if(body.value===content&&!heading)return;
  body.value=content;changedDoc('docBody');
 }
 function rows(key){
  const agenda=key==='agenda',label=agenda?'会议议程':'会议要求',host=$(agenda?'meetAgenda':'meetRules'),list=parts[key];
  const button=(s,action,off=false)=>{
   const el=document.createElement('button');el.type='button';el.className='link';el.textContent=s;el.onclick=action;el.disabled=off;return el;
  };
  host.replaceChildren();
  const indices=list.map((_,i)=>i);
  const redraw=(i,move=false)=>{rows(key);if(move)update(agenda?'二、会议议程':'三、会议要求',indices);else update();host.querySelectorAll('textarea')[i]?.focus()};
  list.forEach((text,i)=>{
   const row=document.createElement('div'),bar=document.createElement('div'),title=document.createElement('label'),area=document.createElement('textarea');
   bar.className='labelrow';title.textContent=label+' '+(i+1);title.htmlFor=area.id=key+'-'+i;
   area.value=text;area.rows=2;area.placeholder='填写内容，自动编号';area.setAttribute('data-meet',key);
   previewSync.field(area,()=>{
    if(!detail||parts[key]!==list||!host.contains(area))return;
    if(area.value.includes('\n'))area.value=area.value.replace(/\n+/g,' ');
    if(list[i]===area.value)return;
    list[i]=area.value;
    if(rowEdit?.area===area&&rowEdit.content===body.value)rowEdit.content=rowEdit.replace(area.value);
    else rowEdit={area,...m.rowWriter(parts,key,i)};
    apply(rowEdit.content);
   });
   const actions=document.createElement('span');actions.className='actions2';
   const move=step=>{
    [indices[i],indices[i+step]]=[indices[i+step],indices[i]];
    [list[i],list[i+step]]=[list[i+step],list[i]];redraw(i+step,true);
   };
   actions.append(button('上移',()=>move(-1),!i),button('下移',()=>move(1),i===list.length-1),button('删除',()=>{
    if(list[i].trim()&&!confirm('删除第 '+(i+1)+' 条'+label+'？'))return;
    indices.splice(i,1);list.splice(i,1);redraw(Math.min(list.length-1,i),true);
   },list.length===1));
   bar.append(title,actions);row.append(bar,area);host.append(row);
  });
  host.append(button('＋ 新增'+label,()=>{list.push('');redraw(list.length-1)},list.length>=999));
 }
 for(const [k,id] of Object.entries(inputs)){
  const el=$(id);
  previewSync.field(el,()=>{
   if(!detail)return;
   if(k==='early')el.value=projectContract.digits(el.value).replace(/\D/g,'');
   if(k==='when')$('meetCalendar').value='';
   parts[k]=el.value;update();
  });
 }
 $('meetCalendar').onchange=e=>{
  const day=e.target.value;if(!detail||!letterTools.dateOK(day))return;
  const stamp=p.cnDate(day,true).replace(/(星期.)$/,'（$1）');
  const previous=parts.when.trim(),time=previous.replace(/^(?:(?:\d{4}年)?\d{1,2}月\d{1,2}日?|\d{4}[./-]\d{1,2}[./-]\d{1,2})\s*(?:[（(]?(?:星期|周|礼拜)[一二三四五六日天][）)]?)?\s*/,'');
  if(time===previous&&previous&&!/^(上午|下午|晚上|早上|中午|傍晚|\d{1,2}\s*[:：时点])/.test(time)){
   e.target.value='';notify('原时间包含其他说明，请先在会议时间栏修改日期。');return;
  }
  parts.when=$('meetWhen').value=stamp+time;update();$('meetWhen').focus();
 };
 function mode(item){
  const wasDetail=detail;
  rowEdit=null;parts=item;detail=!!item;
  $('meetingNotice').hidden=kind()!==m.kind;$('meetParts').hidden=!detail;$('plainBody').hidden=detail;
  switcher.textContent=detail?'编辑全文':'分项填写';
  if(!detail){
   if(!wasDetail)return;
   $('meetAgenda').replaceChildren();$('meetRules').replaceChildren();
   for(const id of Object.values(inputs))$(id).value='';
   $('meetCalendar').value='';
   return;
  }
  for(const [k,id] of Object.entries(inputs))$(id).value=k==='early'&&parts[k]==='____'?'':parts[k];
  $('meetCalendar').value='';rows('agenda');rows('rules');
 }
 switcher.onclick=()=>{
  if(detail){mode(null);body.focus();return}
  const item=body.value.trim()?m.read(body.value):m.defaults();
  if(!item)return notify('无法完整拆分这一稿。已保留全文，请核对基本信息、会议议程和会议要求三节。');
  const next=m.compose(item);
  if(next.length>p.schema.body)return notify('分项后正文超过长度限制，已保留原文。');
  if(next!==body.value&&body.value.trim()&&!confirm('将统一标题、项目编号和签到格式。保留原文请点取消。'))return;
  mode(item);update();
 };
 function write(d){
  ending=p.noticeEnding(d.kind);
  titleMode(!d.title||d.title.startsWith('关于')&&d.title.endsWith(ending)&&d.title===p.completeTitle(d.kind,d.title));
  const item=d.kind===m.kind&&m.read(d.body);
  mode(item&&m.compose(item)===d.body?item:null);
 }
 return {write};
}
// Use the regular document inputs for title, salutation, date and signatures.
// Reparent, don't clone, so undo, selection and formatting stay attached.
function makeDispatchEditor({api,visible,input,changedDoc,sync,kind}){
 const rule=api.dispatch,layout=$('dispatchLayout'),prefix=$('dispatchPrefix'),year=$('dispatchYear');
 const serial=$('dispatchSerial'),note=$('dispatchNote'),result=$('dispatchResult');
 const issuer=input('issuer'),dept=input('dept'),stamp=input('showDate').closest('label');
 const authorRows=[issuer,dept].map(el=>el.closest('label'));
 const picker=$('dispatchPicker'),add=$('dispatchAdd'),gallery=$('dispatchPhotos');
 let photos=[];
 const locked=()=>kind()!==rule.kind||window.letterPeers?.guard('协作时可修改图注，增删或移动附图请先结束共享。');
 function drawPhotos(){
  gallery.replaceChildren();
  $('dispatchPhotoCount').textContent=photos.length?' · '+photos.length+' 张':'';
  add.disabled=photos.length>=rule.photoLimit;
  photos.forEach((b,i)=>{
   const row=document.createElement('div'),image=new Image(),field=document.createElement('label');
   const caption=document.createElement('input'),title='附图 '+(i+1);
   row.className='wfPhoto';image.alt=title;image.src=photoURL(b.pics[0]);image.decoding='async';
   field.className='field';field.textContent=title+' 图注';
   caption.id='dispatchPhoto'+i;caption.dataset.richPath='blocks.'+i+'.caption';
   caption.maxLength=rule.captionLimit;caption.value=b.caption;
   caption.placeholder='例如：东侧出入口施工范围';
   caption.oninput=e=>{
    if(!rule.captionOK(caption.value)){caption.value=b.caption;notify('图注含不完整字符或超过长度，请保留完整文字。');return}
    b.caption=caption.value;changedDoc(caption.id,e);
   };
   field.append(caption);row.append(image,field);
   function action(text,remove){
    const button=document.createElement('button');
    button.type='button';button.className='link';button.textContent=text;
    button.setAttribute('aria-label',text+title);
    button.onclick=()=>{
     if(photos[i]!==b||!ready()||locked())return;
     if(remove&&!confirm('移除'+title+'及其图注？'))return;
     formatUI.reindex('blocks',i,1,0,!remove,true);
     photos.splice(i,1);
     if(!remove)photos.splice(i-1,0,b);
     releasePhotos(photos.map(x=>x.pics[0]));drawPhotos();changedDoc('');
    };
    row.append(button);
   }
   if(i)action('前移',false);
   action('移除',true);gallery.append(row);
  });
 }
 add.onclick=()=>{if(ready()&&!locked())picker.click()};
 picker.onchange=async()=>{
  const files=Array.from(picker.files),before=photos;picker.value='';
  if(!files.length||!ready()||locked())return;
  if(files.length+before.length>rule.photoLimit)return notify('最多添加 12 张附图。');
  if(files.some(f=>f.size>8*1024*1024)||files.reduce((n,f)=>n+f.size,0)>rule.photoBytes)
   return notify('请使用单张不超过 8 MB、合计不超过 10 MB 的图片。');
  pending++;add.disabled=true;
  try{
   const added=[];
   for(const file of files){
    const url=await new Promise((resolve,reject)=>{
     const r=new FileReader();r.onerror=r.onabort=()=>reject(Error('附图读取失败。'));
     r.onload=()=>resolve(r.result);r.readAsDataURL(file);
    });
    if(!/^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)/.test(url))throw Error('请选择完整的 JPG 或 PNG 图片。');
    const info=wordLetter.pictureInfo(from64(url));
    if(!info||info.w*info.h>24000000||Math.max(info.w,info.h)>12000)throw Error('图片尺寸超出限制。');
    const im=new Image();im.src=url;await im.decode();
    added.push({url,w:im.naturalWidth,h:im.naturalHeight});
   }
   if(before!==photos||locked())return;
   photos=rule.appendPhotos(before,added);drawPhotos();changedDoc('dispatchPhoto'+before.length);
  }catch(e){notify(e.message||'附图读取失败，原稿保留。')}
  finally{pending--;add.disabled=photos.length>=rule.photoLimit}
 };
 function captions(d){
  if(!d.dispatch)return;
  if(photos.length!==(d.blocks?.length||0)||photos.some((b,i)=>b.id!==d.blocks[i].id||b.pics[0].url!==d.blocks[i].pics[0].url))
   throw Error('附图位置已变化，保留本机原稿，请重新共享。');
  photos.forEach((b,i)=>{
   if(b.caption!==d.blocks[i].caption)$('dispatchPhoto'+i).value=b.caption=d.blocks[i].caption;
  });
 }
 function get(d){
  if(d.kind!==rule.kind)return;
  if(photos.length)d.blocks=photos.map(b=>({...b,pics:b.pics.slice()}));
  d.dispatch={prefix:prefix.value,year:year.value,serial:serial.value,note:note.checked};
  d.number='';
 }
 function set(q){
  prefix.value=q.prefix;year.value=q.year;serial.value=q.serial;
 }
 function write(d){
  const active=d.kind===rule.kind;
  visible('dispatchFields',active);visible('dispatchImages',active);
  photos=active&&d.blocks?rule.photos(d.blocks):[];
  $('dispatchImages').open=!!photos.length;drawPhotos();
  if(!active&&!$('dispatchAuthors').children.length)return;
  if(active){
   $('dispatchAuthors').append(...authorRows);
   layout.value=d.layout;set(d.dispatch);note.checked=d.dispatch.note;input('number').value='';
  }else{
   $('signFields').prepend(...authorRows);
   set(rule.blank().dispatch);note.checked=false;result.textContent='';
  }
  $('issuerLabel').textContent=active?'主办机关':'署名单位 / 签署人';
  $('deptLabel').textContent=active?'联合发文机关':'分公司 / 部门';
  dept.placeholder=active?'单独发文留空':'';
  $('stampLabel').textContent=active?'成文日期':'落款日期';
  stamp.hidden=active;
  if(!active&&issuer.placeholder==='请输入发文机关全称')issuer.placeholder='如 项目客户服务中心';
 }
 function update(d){
  if(!d.dispatch)return;
  const q=d.dispatch,number=rule.number(q,d.date);
  const value=number||(q.prefix||q.year||q.serial?'请核对代字、四位年份和正整数序号。':'示例　国办发〔2025〕41号');
  if(result.textContent!==value)result.textContent=value;
  year.placeholder=d.date.slice(0,4)||'随日期';
 }
 function syncFields(d){
  if(d.kind==='通知'&&d.layout==='plain'){
   $('docTitle').closest('.field').after($('docNumber'));
   input('number').placeholder='例如 国办发〔2025〕41号，可留空';
  }
  if(!d.dispatch)return;
  visible('layoutFields',false);visible('docNumber',false);
  visible('styleHelp',true);
  $('styleHelp').textContent=d.layout==='red'?'按下行文排版。版头默认用主办机关名称，可在版头选项中修改。':'公开展示样式。标题下方独立显示发文字号，无红头和分隔线。';
  layout.value=d.layout;
  issuer.placeholder='请输入发文机关全称';
  $('titleLabel').textContent='印发文件名或完整通知标题';
  $('docTitle').placeholder='如 办公场所管理办法';
  $('toLabel').textContent='主送机关 *';$('docTo').placeholder='如 各有关单位';
  $('docBody').placeholder='现将《……》印发给你们，请认真贯彻执行。';
  update(d);
 }
 layout.onchange=()=>{
  if(kind()!==rule.kind)return;
  input('layout').value=layout.value;sync();changedDoc('layout');
 };
 prefix.onpaste=e=>{
  if(kind()!==rule.kind||!e.clipboardData)return;
  const raw=e.clipboardData.getData('text/plain').trim();
  if(!/[〔〕【】\[\]（）()\r\n]/.test(raw))return;
  e.preventDefault();
  const parsed=rule.parseNumber(raw);
  if(!parsed){notify('未识别到一条完整发文字号，已保留原值。');return}
  set(parsed);changedDoc('number');
 };
 return {get,write,update,captions,sync:syncFields};
}
