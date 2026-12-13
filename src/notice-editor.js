// Full titles and meeting text remain the canonical, portable fields. Old
// drafts that don't conform stay in full-text mode, without any conversion.
function makeNoticeEditor({changedDoc,kind}){
 const p=projectDocs,m=p.meetingNotice,full=$('docTitle'),topic=$('topicName'),body=$('docBody');
 const titleButton=$('titleMode'),switcher=$('meetEdit');
 let ending='',detail=false,parts=null;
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
 topic.oninput=topic.oncompositionend=topic.onchange=titleInput;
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
  if(!detail)return;
  const content=m.compose(parts);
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
   area.oninput=area.oncompositionend=e=>{
    if(e.isComposing)return;
    area.value=area.value.replace(/\n+/g,' ');list[i]=area.value;update();
   };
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
  el.oninput=el.oncompositionend=e=>{
   if(!detail||e.isComposing)return;
   if(k==='early')el.value=projectContract.digits(el.value).replace(/\D/g,'');
   if(k==='when')$('meetCalendar').value='';
   parts[k]=el.value;update();
  };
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
  parts=item;detail=!!item;
  $('meetingNotice').hidden=kind()!==m.kind;$('meetParts').hidden=!detail;$('plainBody').hidden=detail;
  switcher.textContent=detail?'编辑全文':'分项填写';
  if(!detail)return;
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
