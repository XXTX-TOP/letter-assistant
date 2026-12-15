// Check actual output fields. Warnings let users keep intentional exceptions
// (including blank forms) and never claim that a file has been sent or signed.
const documentCheck=(()=>{
 const numbering='bfwy.document.numbers.1';
 // Compare the same way as the archive, including earlier local records.
 // The original document number is never edited by this check.
 const numberKey=no=>dispatchRules.numberKey(no);
 function read(){
  try{
   const rows=JSON.parse(localStorage.getItem(numbering));
   if(Array.isArray(rows))return rows.filter(r=>Array.isArray(r)&&r.length===2&&r.every(x=>typeof x==='string'));
  }catch(_){}
  return [];
 }
 function identity(m){
  if(!m?.no||!m.subject)return;
  const no=numberKey(m.no);
  if(!no||no.includes('_'))return;
  return {no,subject:m.subject.trim()};
 }
 function record(m){
  const key=identity(m);if(!key)return;
  try{localStorage.setItem(numbering,JSON.stringify([[m.no,key.subject],...read().filter(([n])=>numberKey(n)!==key.no)].slice(0,150)))}catch(_){}
 }
 function review(d,m){
  const issues=[],add=(label,control)=>issues.push({label,control});
  const id=identity(m);
  if(id&&read().some(([no,s])=>numberKey(no)===id.no&&s!==id.subject))add('该编号曾用于其他标题，请核对本机导出记录。',d.rect?'[data-rect=serial]':d.request?'#requestSerial':d.kind?'[data-doc=number]':'#seq');
  const q=d.sheet,projects=templatePreset.reviewFields(d);
  if(projects.sites.size>1){
   let control='#docIssuer';
   if(q)control=q.issuer!=null?'[data-sheet=issuer]':q.project!=null?'[data-sheet=project]':'#sheetFields [data-sheet]';
   else if(d.request)control='#requestProject';
   else if(d.version===1||!d.kind&&d.org!=null){
    const [first]=projects.sites.values();
    control=first.labels.has('发文单位')?'#org':first.labels.has('分公司或部门')?'#branch':first.labels.has('收文单位')?'#to':'#body';
   }else if(projectDocs.isMeeting(d))control='[data-doc=venue]';
   add('涉及不同项目，请核对'+projects.summary+'，并复核楼栋和联系电话。',control);
  }
  if(projectDocs.team.is(d.kind)){
   const q=projectDocs.team.read(d.kind,d.body);
   if(/____/.test(d.title))add('标题的日期或项目仍有空白。','#docTitle');
   if(q){
    const at=q.rows.findIndex(r=>!r.name||!r.plan);
    if(at>=0)add('请核对姓名和任务。',$('teamParts').hidden?'#docBody':'#teamName'+at);
    if(d.kind===projectDocs.team.report){
     const n=q.rows.findIndex(r=>!r.done&&!r.pending&&!r.impact);
     if(n>=0)add('日报还有人员未反馈，请勿把分工当作已完成。',$('teamParts').hidden?'#docBody':'#team-done'+n);
    }
    if(!q.when||!q.summary)add('汇总时间或汇总内容尚未填写。',$('teamParts').hidden?'#docBody':'#teamSummary');
   }
  }else if(d.kind===projectDocs.meetingNotice.kind){
   const full=$('meetParts').hidden,field=key=>full?'#docBody':'#meet'+key;
   const parsed=projectDocs.meetingNotice.read(d.body);
   const when=parsed?.when||d.body.match(/会议时间[：:]([^\n]*)/)?.[1]||'';
   if(when&&d.period.trim())add('“时间安排”和“会议时间”同时有内容，请合并为一处。','[data-doc=period]');
   if(!when||/____/.test(when)||!/(?:^|\D)(?:(?:[01]?\d|2[0-3])[:：][0-5]\d|[一二三四五六七八九十\d]{1,3}[时点])/.test(when))add('会议时间需要具体日期和时刻。',field('When'));
   else if(!/\d{1,2}月\d{1,2}日|\d{1,4}[-./]\d{1,2}[-./]\d{1,2}/.test(when))add('请核对会议日期。',field('When'));
   const parts=/(\d{4})[年./-](\d{1,2})[月./-](\d{1,2})日?/.exec(when);
   if(parts){
    const day=parts[1]+'-'+parts[2].padStart(2,'0')+'-'+parts[3].padStart(2,'0');
    const week=/(?:周|星期|礼拜)([一二三四五六日天])/.exec(when);
    if(!letterTools.dateOK(day))add('会议日期不存在，请核对。',field('When'));
    else{
     if(week&&week[1].replace('天','日')!==projectDocs.cnDate(day,true).slice(-1))add('会议日期与星期不一致。',field('When'));
     if(d.showDate&&d.date>day)add('发文日期晚于会议日期。','#docDate');
    }
   }
   if(parsed){
    if(!parsed.venue)add('请补充会议地点。',field('Venue'));
    if(!parsed.attendees)add('请补充参会人员或参会范围。',field('Attendees'));
   }
   if(d.body.includes('____')||d.title.includes('____'))add('会议信息仍有待填的空白线。',full?'#docBody':'#meetWhen');
  }else if(q&&workForms.records.get(d.kind)?.assessment){
   const def=workForms.records.get(d.kind);
   for(const k of ['day','employee','detail','basis'])if(!q[k].trim())add(def.labels[k]+'未填写，打印手填可保留空白。','[data-sheet="'+k+'"]');
   if(def.warning&&!!q.level!==!!q.times)add('警告等级和次数只填了一项，请核对。',q.level?'[data-sheet=times]':'[data-sheet=level]');
  }else if(q&&d.kind===workForms.interview.kind){
   const field=k=>'[data-sheet="'+k+'"]';
   for(const k of ['day','subject','venue','target'])if(!q[k].trim())add('请核对'+workForms.interview.labels[k]+'。',field(k));
   for(const note of workForms.interview.issues(q).notes)add(note,field(note.includes('日期')?'day':'issue'));
   if(!q.entries.some(r=>r.issue.trim())&&!q.background.trim())add('约谈内容仍为空白。',field('background'));
  }else if(q&&workForms.records.get(d.kind)?.resident){
   const content=workForms.resident.lines(d.kind,q);
   const blank=content.find(r=>/_{2,}/.test(r.text));
   if(blank){
    const k=(blank.pattern.match(/\{(\w+)\}/)||[])[1];
    add('这份业主通知还有待填的时间、地点或内容。',k?'[data-sheet="'+k+'"]':'#residentKind');
   }
   if(q.issued&&q.issued!==letterTools.today())add('发布日期不是今天，请核对是否沿用了旧稿。','[data-sheet=issued]');
   const day=q.workDate||q.firstDay;
   if(day&&q.issued&&day<q.issued&&q.phase!=='done')add('通知日期晚于计划开始日，可能沿用了旧安排。',q.workDate?'[data-sheet=workDate]':'[data-sheet=firstDay]');
  }else if(d.daily){
   const {notes,reminder}=dailyReport.reconcile(d.daily);
   if(reminder){
    const {label,field,trade,firm}=reminder;
    add(label,field?'[data-daily="'+field+'"]':trade>=0?'#dailyTradesList > :nth-child('+(trade+1)+') [data-daily=count]':
     '#dailyFirms > :nth-child('+(firm+1)+') [data-daily=total]');
   }
   for(const v of notes){
    if(v.includes('累计问题为 0'))continue;
    const match=/^(加急|专业)明细第 (\d+) 行/.exec(v);
    if(match){
     const pro=match[1]==='专业',row=(pro?d.daily.trades:d.daily.urgentUnits)[Number(match[2])-1];
     const key=pro?row.trade?'pending':'trade':v.includes('未填条数')?'count':v.includes('未填主要')?'pending':'room';
     add(v,(pro?'#dailyTradesList':'#dailyUnitsList')+' > :nth-child('+match[2]+') [data-daily="'+key+'"]');
    }else if(v.startsWith('单位工种第 ')){
     const row=/^单位工种第 (\d+) 行/.exec(v);
     add(v,'#dailyWorkList > :nth-child('+row[1]+') [data-daily='+(v.includes('超过')?'closed':'company')+']');
    }else if(v.includes('已售')||v.includes('未售'))add(v,'#dailySales input');
    else if(v.includes('加急整户销项'))add(v,'[data-daily=urgentFull]');
    else add(v,v.startsWith('加急明细')?'#dailyUnitsAdd':'[data-daily=total]');
   }
  }else if(d.rect){
   if(/_{3,}|待填/.test(d.body+'\n'+d.rect.due))add('现场情况或整改期限仍有待填项。',d.rect.due.includes('_')?'[data-rect=due]':'#docBody');
  }
  return issues;
 }
 function locate(selector){
  const el=document.querySelector(selector);if(!el)return;
  for(let parent=el.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
  el.scrollIntoView({block:'center'});el.focus({preventScroll:true});
 }
 function inspect(d,m,output=false){
  const rows=review(d,m),box=$('report');
  // Copy can be repeated without rerunning the page check first.
  if(!m){box.replaceChildren();box.hidden=true}
  if(!rows.length)return true;
  const pages=m?box.textContent.replace(/^(预览)?检查通过[ ·]*/,''):'';
  box.textContent=(m?'排版通过，':'')+'有 '+rows.length+' 项内容待核对。'+pages;
  box.hidden=false;
  for(const {label,control} of rows){
   const b=document.createElement('button');b.type='button';b.className='reviewLink';b.textContent=label;
   b.onclick=()=>locate(control);box.append(b);
  }
  if(!output)return true;
  const text=rows.slice(0,4).map(({label})=>'· '+label).join('\n');
  if(confirm('发文前请核对（'+rows.length+' 处）\n'+text+'\n\n确认按当前内容继续吗？'))return true;
  locate(rows[0].control);return false;
 }
 return {inspect,review,record};
})();
