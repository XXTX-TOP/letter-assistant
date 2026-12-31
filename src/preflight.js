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
  const q=d.sheet,unit=q?.issuer||d.request?.project||d.issuer||d.org||'';
  const subject=[d.title,d.subject,d.to,d.body,d.scope,d.period,q?.salutation,q?.headline,q?.place,q?.site,q?.intro,
   ...Object.keys(q||{}).filter(workForms.resident.itemKey).map(k=>q[k])].filter(Boolean).join(' ');
  if(unit.includes('融泽府')&&/紫境雅苑|紫樾府/.test(subject)||/紫境雅苑|紫樾府/.test(unit)&&subject.includes('融泽府')){
   add('署名和正文涉及不同项目，请核对项目、楼栋和联系电话。',q?'[data-sheet=issuer]':d.kind?'#docIssuer':'#org');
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
  }else if(d.handover){
   const h=d.handover,api=dailyReport.handover;
   const field=k=>'[data-handover="'+k+'"]';
   if(!h.project.trim())add('汇报项目未填写。',field('project'));
   if(!h.year||!h.month||!h.day)add('请核对统计年月日。未注明年份时，归档日期留空。',field(!h.year?'year':!h.month?'month':'day'));
   const grouped=api.group.is(h);
   const missing=(grouped?api.group.numbers:api.numeric).find(k=>!h[k]);
   if(missing)add('汇报中有未填写的数字，导出将保留空白线。',field(missing));
   for(const note of api.calculate(h).notes)add(note,field(note.includes('日期')?'year':note.includes('公区')?'detail':note.includes('加急')?'urgentTotal':note.includes('五方通话')?'location':note.includes('复查')?grouped?'passed':'checked':'total'));
   if(!h.systems.some(grouped?api.group.populated:api.active))add('公区专业尚未填写，请核对本次跟进范围。',h.systems.length?field('detail'):field('intro'));
   if(grouped){
    if(!h.systems[12].detail.trim())add('请补充资料移交情况，或注明仍待核实。','[data-rich-path="handover.systems.12.detail"]');
    if(h.systems.some((r,i)=>i!==3&&!r.detail.trim()||!r.next.trim()))add('请核对专项的问题和整改要求，未填项将保留空白线。',field('detail'));
   }else if(!h.transfer.trim())add('请补充资料移交情况，或注明仍待核实。',field('transfer'));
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
  // Only the editable plain body is reviewed, never imported Word,
  // specialized multi-field forms, image blocks, or history.
  const simple=!d.sheet&&!d.handover&&!d.daily&&!d.rect&&!d.request&&!d.job&&!d.contract&&
      !(d.rows?.length)&&!(d.blocks?.length);
  const control=d.kind?'#docBody':'#body',body=document.querySelector(control);
  if(simple&&typeof d.body==='string'&&body?.value===d.body&&typeof body.setSelectionRange==='function'){
   const names=typeof d.attachments==='string'?d.attachments:typeof d.attachment==='string'?d.attachment:null;
   const attachments=names===null?null:names.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
   const trace=globalThis.letterLog?.operation?.('GOV_RULES','web','verify');
   try{
    const results=professionalReview.review({kind:d.kind||'工作联系函',body:d.body,attachments});
    for(const row of results)issues.push({label:row.label,control,advisory:true,evidence:row.evidence});
    trace?.ok(results.length?'review':'complete');
   }catch(e){trace?.fail();throw e}
  }
  return issues;
 }
 function locate(selector,evidence=null,source=null){
  const el=document.querySelector(selector);if(!el)return;
  for(let parent=el.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
  el.scrollIntoView({block:'center'});el.focus({preventScroll:true});
  if(evidence){
   if(el.value!==source||el.value.slice(evidence.start,evidence.end)!==evidence.quote){
    $('report').textContent='正文已变动，请重新检查文稿后定位原文。';return;
   }
   el.setSelectionRange(evidence.start,evidence.end);
  }
 }
 function inspect(d,m,output=false){
  const log=globalThis.letterLog?.operation?.('DOC_RULES','web','verify');
  let rows;
  try{rows=review(d,m);log?.ok(rows.length?'review':'complete')}
  catch(e){log?.fail();throw e}
  const box=$('report');
  // Copy can be repeated without rerunning the page check first.
  if(!m){box.replaceChildren();box.hidden=true}
  if(!rows.length)return true;
  const pages=m?box.textContent.replace(/^(预览)?检查通过[ ·]*/,''):'';
  const required=rows.filter(r=>!r.advisory),advice=rows.filter(r=>r.advisory);
  box.textContent=(m?'排版通过，':'')+
   (required.length?'有 '+required.length+' 项内容待核对。':'')+
   (advice.length?'有 '+advice.length+' 项公文推敲建议（仅供人工核对，不影响导出）。':'')+pages;
  box.hidden=false;
  for(const {label,control,advisory,evidence} of rows){
   const b=document.createElement('button');b.type='button';b.className='reviewLink';
   b.textContent=advisory?'推敲建议：'+label+(evidence.length>1?'（依次定位原文）':'（定位原文）'):label;
   if(advisory){
    const source=d.body;let at=0;
    b.onclick=()=>{locate(control,evidence[at],source);at=(at+1)%evidence.length};
   }else b.onclick=()=>locate(control);
   box.append(b);
  }
  // Suggestions are not new export gates. Only the original checks keep
  // their existing confirmation/locator behavior.
  if(!output||!required.length)return true;
  const text=required.slice(0,4).map(({label})=>'· '+label).join('\n');
  if(confirm('发文前请核对（'+required.length+' 处）\n'+text+'\n\n确认按当前内容继续吗？'))return true;
  locate(required[0].control);return false;
 }
 return {inspect,review,record,recentNumbers:()=>read().map(([number])=>number)};
})();

// Native local command routing. Nothing provided by the model becomes code,
// a selector, a query string, or an arbitrary argument to an editor function.
// These are actual existing operations; model results never receive their data.
const localFunctionDispatch=(()=>{
 const reject=()=>({message:'未执行：不支持该功能或参数。'});
 const kinds=new Set(['请示','报告','通知','函']);
 const metrics={waiting:'待跟进',past:'逾期',sent:'有效发出'};
 function exact(route,keys){
  return route&&typeof route==='object'&&!Array.isArray(route)&&
   Object.keys(route).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(route,k)&&typeof route[k]==='string');
 }
 async function execute(route){
  if(!route||typeof route.action!=='string'||document.body.classList.contains('pdfCapture'))return reject();
  if(route.action==='check_current'&&exact(route,['action'])){
   if(dispatchHub.active||filing.printing)return {message:'请先关闭台账或结束当前导出，再检查公文。'};
   const check=$('review');
   if(!check||check.disabled||typeof check.onclick!=='function')return reject();
   // The same existing layout/content check as the user's button. Its
   // report and locators remain in the editor; do not rewrite or export.
   await check.onclick();
   return {message:'已调用现有排版与内容检查。关闭此窗口后查看编辑器的检查结果；不等同于审批或签发。'};
  }
  if(route.action==='recommend_template'&&exact(route,['action','kind'])&&kinds.has(route.kind)){
   const entry=documentCatalog.items.get(route.kind);
   if(!entry)return reject();
   return {message:'建议文种：'+entry.name+'。现有模板结构：'+entry.guide+'。请在模板中心人工确认选择；当前文稿未改变。'};
  }
  if(route.action==='archive_stat'&&exact(route,['action','metric'])&&Object.prototype.hasOwnProperty.call(metrics,route.metric)){
   // Never flush the pending write queue or invoke the archive UI (which
   // waits for pending writes). Use the existing readonly summary and stats.
   if(filing.pending||filing.printing)return {message:'台账存在尚未完成的本机操作，请稍后再查询。'};
   const rows=await filing.summary();
   if(!Array.isArray(rows)||rows.length>10000)return {message:'台账记录过多或不可用，请打开台账进行筛选。'};
   const result=dispatchRules.stats(rows,dispatchRules.local().slice(0,10))[route.metric];
   if(!Number.isSafeInteger(result)||result<0)return reject();
   return {message:'本机台账 · '+metrics[route.metric]+'：'+result+' 份（按台账现有登记口径）。未读取文件正文、未登记或发送。'};
  }
  return reject();
 }
 return {execute};
})();
