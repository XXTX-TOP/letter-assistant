// This session stays in memory and is independent of the existing JSON draft.
const wordSession=(()=>{
 const {make}=wordView,{ensure}=wordArchive;
 let active=null,queue=[],section='all',position=0,offset=0,onlyChanges=false,busy=false;
 let oldScale=0,oldTop=0,oldScroll=0,sample=null,timer,saveNumber=0,waiting=null;
 const group=40,editor=document.querySelector('.editor');
 const fontReview=makeWordFontUI(()=>active);
 const auditDialog=$('wordAuditWindow'),mount=$('wordAuditMount');
 prepareTemplateDialog(auditDialog);
 let audit;
 const forgetAudit=()=>{audit?.reset();audit=null;mount.replaceChildren()};
 auditDialog.onclose=()=>{if(!auditDialog.open)forgetAudit()};
 auditDialog.addEventListener('keydown',e=>e.stopPropagation());
 $('wordAuditClose').onclick=()=>{forgetAudit();auditDialog.close()};
 function checkCopy(source){
  if(!guard())return;
  if($('templateLibrary').open)$('templateLibrary').close();
  forgetAudit();
  const current=source?async()=>{
   const blob=await wordSource.save(source,{photo:photos.edit});
   return new File([blob],'copy.docx');
  }:null;
  audit=wordAuditView(mount,{current,caption:'复查编辑副本',save:download});
  auditDialog.showModal();
  if(source)audit.run(current,'编辑副本，含本次修改');
 }
 $('sourceAudit').onclick=()=>{if(active)checkCopy(active)};
 $('fileAudit').onclick=()=>checkCopy(null);
 window.addEventListener('pagehide',forgetAudit);
 const STYLE_KEY='bfwy.letter.bodyStyle.1';
 let favorite=null;
 try{
  const data=JSON.parse(localStorage.getItem(STYLE_KEY));
  if(wordReview.compatible(data)){favorite=data;$('savedStyle').hidden=false}
 }catch(_){}
 const changedParagraph=p=>!!p.override||p.parts.some(t=>t.kind==='text'&&(t.base!==t.value||t.marks?.length));
 // Original vs. last saved are distinct: undoing an already saved change needs another save.
 const edits=new Set(),unsaved=new Set();
 const dirty=()=>templates.filling?templates.dirty:unsaved.size!==0||photos.edit?.url!==active?.savedPhoto;
 const target=()=>({letter:wordReview.standard,other:sample?.style,saved:favorite,own:active.sample?.style})[$('reference').value];
 const fail=e=>notify(e?.message&&/[\u3400-\u9fff]/.test(e.message)?e.message:'无法读取或生成此文档，请用 Word 或 WPS 另存为普通 .docx 后重试。');
 function guard(){
  if(document.querySelector('#laLocaleDialog[open],#laRegionalDialog[open]'))return false;
  if(window.letterPeers?.guard())return false;
  if(busy||waiting||photos.busy||comparison.open){notify('正在处理文档，请稍候。');return false}
  return ready();
 }
 const mayLeave=()=>!dirty()||confirm(templates.filling?'模板或本次填写有未保存的更改。继续将丢弃这些更改，确定离开吗？':'原稿有尚未另存的修改。继续会丢弃这些修改，需要保留时请取消并点“另存 Word”。');
 function updateDirty(edited){
  for(const p of edited instanceof Set?edited:edited?[edited]:active.paras){
   if(changedParagraph(p))edits.add(p);else edits.delete(p);
   if(p.parts.some(t=>t.index!=null&&(t.value!==(t.saved??t.base)||p.override!==t.savedStyle||
     t.allocation!==t.savedAllocation&&JSON.stringify(t.allocation)!==JSON.stringify(t.savedAllocation)||
     t.marks!==t.savedMarks&&JSON.stringify(t.marks)!==JSON.stringify(t.savedMarks))))unsaved.add(p);
   else unsaved.delete(p);
  }
  const count='已改 '+(edits.size+(photos.edit?1:0));
  if($('changedOnly').textContent!==count)$('changedOnly').textContent=count;
  $('revertDoc').disabled=!edits.size&&!photos.edit;
  $('wordCompare').hidden=$('revertDoc').disabled;
  const pending=dirty();
  if(active.wasDirty===pending)return;
  active.wasDirty=pending;
  $('wordLabel').textContent=active.wasDirty?'原稿 · 未另存':'原稿 · 连续';
  const message=window.webkit?.messageHandlers?.wordDirty;
  if(message)message.postMessage(active.wasDirty);
 }
 function facts(m){
  const b=m.box,mm=v=>Number(layout.units.mm(v).toFixed(1));
  const profile=({spring:'单行表头 · 经典页脚',august:'双行表头 · 高位页脚',november:'双行表头 · 标准页脚'})[b.template];
  const label=m.contractType?projectContract.types[m.contractType].name+'合同':m.sheetKind?m.sheetKind:m.meeting?'会议记录表':m.recognized?profile||'工作联系函':m.purpose||m.publicKind||'Word 原稿';
  $('sourceFacts').textContent=label+' · '+m.tables.length+' 张表 · '+m.media.length+' 幅图';
  $('wordFacts').textContent=mm(b.w)+' × '+mm(b.h)+' mm，页边距（上、右、下、左）'+[b.t,b.r,b.b,b.l].map(mm).join(' / ')+' mm。';
 }
 function refreshReview(){
  clearTimeout(timer);
  if(!active)return;
  const check=globalThis.letterLog?.operation?.('WORD_REVIEW','web','verify');
  const style=target();
  let info;
  try{
   info=wordReview.inspect(active,style);
   check?.ok(info.notes.length||info.format.length||info.punct.length?'review':'complete');
  }catch(e){check?.fail();throw e}
  const summary=[];
  if(info.notes.length)summary.push(info.notes.length+' 项提醒');
  if(info.format.length)summary.push(info.format.length+' 段样式不同');
  if(info.punct.length)summary.push(info.punct.length+' 段标点');
  $('issueCount').textContent=summary.join(' · ')||'查看样式';
  $('diagnostics').replaceChildren(...info.notes.map(s=>{
   const row=make('p','',s),issue=info.consistency.find(item=>item.note===s);
   if(issue){row.dataset.wordIssueCode=issue.code;row.dataset.wordIssueField=issue.field}
   return row;
  }));
  $('styleSummary').textContent=style?wordStyle.description(style):'没有找到可识别的正文样式，请选择其他来源。';
  $('styleAction').hidden=!wordReview.compatible(style);
  $('rememberStyle').textContent=$('reference').value==='saved'?'删除常用':'存为常用';
  $('styleCount').textContent=info.body+' 段正文，'+info.format.length+' 段样式不同';
  $('applyBody').disabled=!info.format.length||!wordReview.compatible(style);
  $('punctCount').textContent=info.punct.length+' 段含半角标点';
  $('applyMarks').disabled=!info.punct.length;
  const list=$('markExamples');list.replaceChildren();
  for(const {t,value} of info.punct.slice(0,3)){
   let i=0;while(i<value.length&&value[i]===t.value[i])i++;
   const row=make('p','',t.label+'　');
   row.append(make('del','',t.value.slice(Math.max(0,i-6),i+7)),' → ',make('ins','',value.slice(Math.max(0,i-6),i+7)));
   list.append(row);
  }
  return info;
 }
 function upcoming(p){
  updateDirty(p);
  clearTimeout(timer);timer=setTimeout(refreshReview,300);
 }
 function redraw(p){
  wordView.styleParagraph(p);
  for(const t of p.parts)if(t.kind==='text')wordView.drawText(t);
  p.el.classList.toggle('changed',changedParagraph(p));
 }
 function resetText(t){
  t.value=t.base;delete t.marks;delete t.allocation;delete t.selections;
 }
 function reset(p){
  delete p.override;
  for(const t of p.parts)if(t.kind==='text')resetText(t);
  redraw(p);
 }
 const replacement=makeWordReplacement({guard,inputFor});
 const photos=makeWordPhoto({guard,current:()=>active,allowed:()=>!templates.filling&&!templates.designing,changed:()=>{updateDirty();fields()},fail});
 function templateGuard(){
  if(!guard())return false;
  if(!photos.edit)return true;
  notify('请先另存并重新导入修订稿，或还原附图后再使用模板。');
  return false;
 }
 const templates=makeTemplateUI({current:()=>active,guard:templateGuard,open,save:saveDocument,dirty,fail,
  refresh(items){
   replacement.clear();formatUI.forget();
   for(const p of new Set(items.map(t=>t.p)))redraw(p);
   fields();updateDirty();refreshReview();
  },
  update(items){updateDirty(new Set(items.map(t=>t.p)))}
 });
 const comparison=makeWordChanges({guard,current:()=>active,photo:()=>photos.edit,
  locate({p,t,a,b,image}){
   const input=inputFor(t);
   if(input){
    input.focus({preventScroll:true});
    if(a!=null)input.setSelectionRange(a,b);
    input.scrollIntoView({block:'center'});
   }
   wordView.focus(p);
   const target=image?.img||t?.el||p.el;
   target.scrollIntoView({block:'center',inline:'nearest'});
   if(image)image.img.focus({preventScroll:true});
  },
  revert({p,t,item,image,style}){
   if(item&&!wordSelections.restore(t,item)){
    notify('无法单独还原该处，已保留当前内容。请返回原稿核对。');return false;
   }
   if(image)photos.restore();
   else if(style)delete p.override;
   else if(!item)resetText(t);
   replacement.clear();formatUI.forget();redraw(p);
   fields();updateDirty(p);refreshReview();
   return true;
  }
 });
 const selected=()=>{
  const needle=$('wordSearch').value.trim();
  // Lowercasing cannot introduce Han characters or ASCII digits. Search
  // the live fields directly for these queries, including mixed-case text.
  const literal=/^[0-9\u3400-\u4dbf\u4e00-\u9fff]+$/.test(needle);
  const q=literal?needle:needle.toLowerCase();
  const matches=literal?s=>s.includes(q):s=>s.toLowerCase().includes(q);
  return active.fields.filter(t=>(q||onlyChanges||section==='all'||t.p.group===section)&&
    (!onlyChanges||changedParagraph(t.p))&&(!q||matches(t.label)||matches(t.value)));
 };
 function fields(){
  if(templates.filling)return;
  templates.changed();
  const list=$('sourceList'),found=selected();list.replaceChildren();
  for(const el of $('wordTabs').children){
   el.hidden=el.dataset.group==='table'&&active.tables.length<2;
   el.setAttribute('aria-pressed',String(!onlyChanges&&!$('wordSearch').value.trim()&&el.dataset.group===section));
  }
  if(offset>=found.length)offset=0;
  if(!found.length)list.appendChild(make('p','hint',onlyChanges?photos.edit?'已替换的附图见上方说明。':'还没有符合条件的修改。':'未找到匹配文字。'));
  for(const t of found.slice(offset,offset+group)){
   const p=t.p,el=make('div','sourceField'),title=make('div'),input=make('textarea'),id='original-'+t.index;
   const label=make('label','',t.label);label.htmlFor=id;
   const tag=make('span','tag');tag.setAttribute('aria-hidden','true');
   const revert=make('button','link','还原这段');revert.type='button';
   revert.onclick=()=>{
    if(!guard())return;
    const multiple=wordSelections.entries(t)?.length>1||p.override&&(t.base!==t.value||t.marks?.length)||
     p.parts.some(x=>x!==t&&x.kind==='text'&&(x.value!==x.base||x.marks?.length));
    if(multiple&&!confirm('这段还有其他修改。还原整段文字和样式？如需只还原一处，请取消并打开“修改清单”。'))return;
    reset(p);fields();updateDirty(p);refreshReview();wordView.focus(p);
   };
   const replace=make('button','link replaceSelected','只改选中内容');
   replace.type='button';replace.onmousedown=e=>e.preventDefault();
   replace.onclick=()=>replacement.open(input);
   const slot=make('button','link slotSelect','设为填写项');
   slot.type='button';slot.onmousedown=e=>e.preventDefault();slot.onclick=()=>templates.propose(input);
   el.classList.toggle('withSlot',wordTemplate.has(t.value));
   title.append(label,tag,replace,slot,revert);
   input.richSource=t;input.id=id;input.rows=Math.max(1,Math.min(7,Math.ceil(t.value.length/26)));
   input.spellcheck=false;input.value=t.value;input.placeholder=t.p.cell&&!t.base?'空白单元格':'输入文字';
   input.maxLength=Math.max(t.base.length+1000,50000);
   const mark=()=>{
    const modified=changedParagraph(p);
    tag.hidden=revert.hidden=!modified;
    el.classList.toggle('modified',modified);p.el.classList.toggle('changed',modified);
   };
   input.onfocus=()=>wordView.focus(p);
   let priorRange;
   input.onbeforeinput=()=>{priorRange=[input.selectionStart,input.selectionEnd]};
   input.oninput=()=>{
    const next=clean(input.value);
    if(t.value!==next)delete t.selections;
    wordSource.editText(t,next,priorRange);priorRange=null;
    wordView.drawText(t,true);mark();upcoming(p);templates.changed(t);
    if(input.scrollHeight>input.clientHeight+4&&input.rows<10)input.rows++;
    if($('follow').checked)wordView.focus(p);
   };
   el.append(title,input);list.appendChild(el);mark();
  }
  const nav=$('wordNav');nav.hidden=found.length<=group;
  $('wordRange').textContent=(offset+1)+'–'+Math.min(found.length,offset+group)+' / '+found.length;
  $('previousFields').disabled=!offset;$('nextFields').disabled=offset+group>=found.length;
  $('changedOnly').setAttribute('aria-pressed',String(onlyChanges));
 }
 function resetFilter(){offset=0;onlyChanges=false;$('wordSearch').value=''}
 $('wordTabs').onclick=e=>{
  const item=e.target.closest('[data-group]');if(!item)return;
  resetFilter();section=item.dataset.group;fields();editor.scrollTop=0;
  const first=selected()[0];if(first)wordView.focus(first.p);
 };
 $('wordSearch').oninput=()=>{offset=0;fields()};
 $('changedOnly').onclick=()=>{onlyChanges=!onlyChanges;offset=0;fields();editor.scrollTop=0};
 for(const [id,delta] of [['previousFields',-1],['nextFields',1]])$(id).onclick=()=>{
  offset=Math.max(0,offset+delta*group);fields();editor.scrollTop=0;
 };
 function inputFor(t){
  if(!t||templates.filling)return;
  const id='original-'+t.index;
  if(!$(id)){resetFilter();section=t.p.group;offset=Math.floor(selected().indexOf(t)/group)*group;fields()}
  return $(id);
 }
 $('wordPaper').onclick=e=>{
  const selection=window.getSelection();
  if(selection&&!selection.isCollapsed&&$('wordPaper').contains(selection.anchorNode))return;
  const entry=e.target.closest('[data-ref]'),para=e.target.closest('[data-pid]');
  const t=entry?active.fields[Number(entry.dataset.ref)]:para?active.paras[Number(para.dataset.pid)].parts.find(x=>x.index!=null):null;
  if(templates.filling)return templates.locate(t);
  const el=inputFor(t);if(!el)return;
  el.focus({preventScroll:true});el.scrollIntoView({block:'center'});
 };
 $('revertDoc').onclick=()=>{
  if(!guard()||!confirm('还原本次导入时的文字、样式和附图？已另存的副本不受影响。'))return;
  photos.restore();
  for(const p of active.paras)if(changedParagraph(p))reset(p);
  resetFilter();fields();updateDirty();refreshReview();
 };
 $('reference').onchange=refreshReview;
 $('rememberStyle').onclick=()=>{
  const style=target();if(!wordReview.compatible(style))return;
  try{
   if($('reference').value==='saved'){
    if(!confirm('从本机移除常用样式？已修改的段落不受影响。'))return;
    localStorage.removeItem(STYLE_KEY);favorite=null;
    $('savedStyle').hidden=true;$('reference').value=$('ownStyle').disabled?'letter':'own';
   }else{
    if(favorite&&!confirm('使用当前参数替换已保存的常用样式吗？'))return;
    const value=wordReview.styleSample(style).style;
    localStorage.setItem(STYLE_KEY,JSON.stringify(value));favorite=value;
    $('savedStyle').hidden=false;$('reference').value='saved';notify('已存为常用样式。下次打开文档，可在“正文样式”里选择。');
   }
   refreshReview();
  }catch(_){notify('本机存储受限，无法更新常用样式。仍可在本次编辑中使用。')}
 };
 $('inspection').ontoggle=()=>{if($('inspection').open)refreshReview()};
 $('applyBody').onclick=()=>{
  const style=target(),{format}=refreshReview();
  if(!format.length||!wordReview.compatible(style)||!confirm('将 '+format.length+' 段正文调整为 '+wordStyle.description(style)+'。不修改标题、表格及落款，继续吗？'))return;
  for(const p of format){p.override={...p.override,...wordReview.applicable(style,p.style)};redraw(p)}
  fields();updateDirty();refreshReview();wordView.focus(format[0]);notify('正文样式已更新，另存前可逐段还原。');
 };
 $('applyMarks').onclick=()=>{
  const {punct}=refreshReview();
  if(!punct.length||!confirm('仅调整 '+punct.length+' 段中的中文逗号、冒号、分号、问号或叹号，保留数字、网址和编号。继续吗？'))return;
  for(const {t,value} of punct){delete t.selections;if(t.marks)t.marks=textMarks.edit(t.marks,t.value,value);wordSource.editText(t,value);redraw(t.p)}
  fields();updateDirty();refreshReview();wordView.focus(punct[0].t.p);notify('标点已更新。点“已改”逐段查看。');
 };
 $('readSample').onclick=()=>{if(guard())$('sampleFile').click()};
 $('sampleFile').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f||!guard())return;
  busy=true;
  try{
   let ref;
   if(/\.json$/i.test(f.name)){
    ensure(f.size<=4096,'样式文件过大，请选用 Word「选区参数」导出的样式。');
    let data;
    try{data=JSON.parse(await f.text())}catch(_){ensure(false,'样式参数不是有效的 JSON 文件。')}
    const sample=data?.format==='letter-body-style/1'&&wordReview.styleSample(data.style);
    ensure(sample,'请选用 Word「选区参数」导出的正文样式。');
    ref={sample:{style:sample.style,count:1}};
   }else ref=await wordSource.open(f);
   ensure(wordReview.compatible(ref.sample?.style),'没有提取到可用的正文样式。请选用含普通正文、字号和明确字体的样稿。');
   sample=ref.sample;
   $('sampleStyle').textContent='样稿 · '+f.name+'（'+sample.count+' 段）';
   $('sampleStyle').hidden=false;$('reference').value='other';refreshReview();
   notify('仅提取样式参数。核对后可点“统一正文样式”。');
  }catch(e){fail(e)}finally{busy=false}
 };
 function clear(){
  fontReview.clear();
  formatUI.forget();personalFonts.close();
  comparison.close();templates.reset();photos.clear();replacement.clear();clearTimeout(timer);wordLetter.release(active);
  edits.clear();unsaved.clear();
  if(active?.wasDirty)window.webkit?.messageHandlers?.wordDirty?.postMessage(false);
  active=null;sample=null;
  $('wordPaper').replaceChildren();$('sourceList').replaceChildren();
  $('sourceName').textContent='';$('sourceName').title='';$('sampleStyle').textContent='样稿正文样式';$('sampleStyle').hidden=true;
  $('markExamples').replaceChildren();$('diagnostics').replaceChildren();
  $('inspection').open=false;resetFilter();
 }
 function close(){
  clear();queue=[];$('batchFile').replaceChildren();$('batchResults').textContent='';
  $('wordPanel').hidden=true;document.body.classList.remove('reading');
  scale=oldScale;render();editor.scrollTop=oldScroll;$('desk').scrollTop=oldTop;
 }
 function show(model,files,index){
  formatUI.forget();personalFonts.close();
  if(!active){oldScale=scale;oldScroll=editor.scrollTop;oldTop=$('desk').scrollTop;if(revision)remember()}
  clear();active=model;position=index;scale=0;
  section=model.recognized||model.meeting?'text':'all';$('wordTabs').hidden=!model.recognized&&!model.meeting;
  $('wordTabs').querySelector('[data-group="header"]').textContent=model.meeting?'会议信息':'表头与落款';
  $('wordTabs').querySelector('[data-group="table"]').textContent=model.meeting?'事项与签到':'材料表格';
  if(files!==queue){
   queue=files;
   $('batchFile').replaceChildren(...queue.map((f,i)=>new Option((i+1)+' · '+f.name,String(i))));
   $('batchResults').textContent='';
  }
  $('batch').hidden=files.length<2;$('batchFile').value=String(position);
  $('batchSummary').textContent='第 '+(position+1)+' / '+queue.length+' 份';
  $('sourceName').title=$('sourceName').textContent=model.file.name;
  $('toForm').textContent=model.sheetKind?'套用'+model.sheetKind+'模板 →':model.meeting?'套用纪要模板 →':model.publicKind?'套用'+model.publicKind+'模板 →':model.recognized?'套用函件模板 →':'提取到函件表单 →';
  $('toForm').hidden=!!(model.contractType||model.unsupported||model.box.sections>1||!model.sheetKind&&!model.recognized&&!model.meeting&&((model.tables.length&&model.publicKind!==dailyReport.kind)||model.media.length));
  $('ownStyle').disabled=!wordReview.compatible(model.sample?.style);
  $('reference').value=$('ownStyle').disabled?'letter':'own';
  previewSync.reset();workspace.leave();$('wordPanel').hidden=false;document.body.classList.add('reading');
  wordView.preview(model,()=>{if(active===model)refreshReview()});photos.start(model);facts(model);fields();updateDirty();const review=refreshReview();editor.scrollTop=0;
  fontReview.start();
  if((review?.consistency.length||model.meeting||model.publicKind||model.contractType||model.sheetKind)&&$('diagnostics').childElementCount)$('inspection').open=true;
  notify(templates.loaded()||'已打开原稿。可点击右侧文字定位，另存副本不会替换草稿。');
 }
 function goForm(d,name=''){
  if(active)close();
  if(d.format===projectDocs.format)return projectUI.openDraft(d,true,name);
  if(!projectUI.choose('工作联系函'))return false;
  restore(d);revision++;remember();$('subject').focus();
  notify('已提取到表单。请核对编号、日期和附件位置，再导出 Word。');
  return true;
 }
 $('toForm').onclick=async()=>{
  if(!templateGuard())return;
  busy=true;$('toForm').disabled=true;
  try{
   const model=active,signature=model.fields.map(t=>[t.value,t.p.override,t.marks]);
   const d=await wordLetter.convert(model);
   ensure(signature.every(([v,s,r],i)=>r===model.fields[i].marks&&v===model.fields[i].value&&s===model.fields[i].p.override),'内容已变动，请重新提取。');
   const note=d.sheet?'将已有内容套入“'+d.kind+'”。按模板重新排版，原有文字样式以模板为准。'+(model.media.length?'按原顺序提取 '+model.media.length+' 张图片，集中排入对应图文栏。':'')+'请复核日期、签字栏和内容。':model.meeting?[...wordLetter.dateNotes(model),'将保留表内会议日期并按会议记录表重新排版，星期按日期计算。请核对编号、人员、正文、事项与签到区。'].join('\n'):
    d.handover?[...dailyReport.handover.calculate(d.handover).notes,'已识别承接查验汇报的七个栏目。原稿按月、日填写，归档前请核对年份。'].join('\n'):
    d.daily?[...dailyReport.reconcile(d.daily).notes,'将按户内整改日报的实际栏目重新排版，空白保留为待填项。请复核统计日、各单位返单和复查情况。'].join('\n'):
    d.request?[...projectRequest.notes(d,model.file.name),'将按项目请示排版，保留识别到的文号与正文，使用模板页眉和居中落款。原件的图形和页眉页脚将替换，请核对金额、单位与附件。'].join('\n'):
    d.rect?[...rectification.notes(model.body.map(p=>p.text()).join('\n')),'将按整改通知书排版，统一空白签收栏和盖章位置。请核对主送、编号、时限与依据。'].join('\n'):
    d.job?[...maintenance.notes(model.body.map(p=>p.text()).join('\n'),model.file.name),'将保留原稿的统计日、汇总数据及原比例，按板块重新编号。请逐项核对台账。'].join('\n'):
    model.publicKind?'按标题识别为“'+model.publicKind+'”，将重新排版。请核对称谓、署名和日期。':
    model.recognized?'将按助手模板重排。编号会转为文字，表格和图片排到正文后，每组最多两张，多出的图另起一组。原页眉页脚和其他样式将由模板替换。':
    '仅将标题和文字提取到工作联系函表单，使用默认发文部门和今天的日期。请自行核对主送、落款和正文。';
   if(!confirm(note+'\n\n将退出原稿编辑。若需要保留原版修改，请先取消并另存 Word。继续吗？'))return;
   if(d.format===projectDocs.format?!projectUI.mayReplace(d.kind):!canReplace())return;
   goForm(d,model.file.name);
  }catch(e){fail(e)}finally{busy=false;$('toForm').disabled=false}
 };
 async function open(files,index=0){
  if(!files.length||!guard())return;
  const file=files[index];
  if(files.length===1&&/\.模板\.json$/i.test(file.name)){
   if(active)return notify('请先返回草稿，再打开内置文书模板。');
   return templates.presets.load(file);
  }
  busy=true;$('importWord').disabled=true;
  const text=files.length===1&&/\.(md|txt)$/i.test(file.name);
  const log=globalThis.letterLog?.operation?.(text?'TEXT_OPEN':'WORD_OPEN','web','verify');
  try{
   ensure(files.length<=50,'请每次选择不超过 50 份 Word 文档。');
   if(text){
    ensure(file.size<=512*1024,'文本文件过大，请拆分至 5 万字以内。');
    log?.at('read');
    const s=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    ensure(!s.includes('\0'),'请选择 UTF-8 编码的纯文本。');
    log?.at('parse');
    const d=wordLetter.parseText(s,/\.md$/i.test(file.name));
    if(mayLeave()&&canReplace()){
     log?.at('paint');
     if(goForm(d)){log?.ok();globalThis.letterDocumentCenter?.selected(file);return true}
     log?.cancel('unconfirmed');
    }
    return;
   }
   let m;
   const last=files!==queue?files.length:index+1;
   for(;index<last;index++){
    try{
     log?.at('read');
     m=await wordSource.open(files[index]);
     log?.at('verify');
     ensure(m.fields.length,'未找到可编辑的正文或表格文字。纯图片、扫描件或受保护内容请用 Word 或 WPS 处理。');
     break;
    }catch(e){if(index+1===last)throw e}
   }
   if(!mayLeave())return;
   const skipped=files!==queue&&index>0;
   log?.at('paint');
   filing.reset();show(m,files,index);
   log?.ok(skipped?'partial':'complete');
   globalThis.letterDocumentCenter?.selected(files[index]);
   if(skipped)notify('已跳过前 '+index+' 份无法编辑的文件。点“批量检查”查看每份结果。');
   return true;
  }catch(e){log?.fail();fail(e)}finally{
   log?.cancel('declined');
   if(active)$('batchFile').value=String(position);
   busy=false;$('importWord').disabled=false;
  }
 }
 $('batchFile').onchange=()=>{const i=+$('batchFile').value;$('batchFile').value=String(position);if(i!==position)open(queue,i)};
 $('batchCheck').onclick=async()=>{
  if(!guard())return;
  busy=true;$('batchCheck').disabled=true;
  let ok=0,issues=0;
  const seen=new Map(),duplicates=new Set();
  const status=$('batchResults');
  const log=globalThis.letterLog?.operation?.('WORD_BATCH','web','read');
  let firstError,stage;
  try{
   for(const [index,f] of queue.entries()){
    status.textContent='检查原件 '+(index+1)+' / '+queue.length;
    const item=$('batchFile').options[index];
    let result;
    try{
     stage='read';log?.at(stage);
     const m=await wordSource.open(f);
     stage='verify';log?.at(stage);
     const info=wordReview.inspect(m,wordReview.compatible(m.sample?.style)?m.sample.style:wordReview.standard);
     if(m.publicKind===rectification.kind||m.publicKind===projectRequest.kind){
      const no=m.publicKind===projectRequest.kind?projectRequest.serialKey(m.requestHead?.code||''):rectification.serialKey(m.body.map(p=>p.text()).join('\n'));
      const key=m.publicKind+':'+no;
      if(no&&!no.includes('_')&&seen.has(key)){
       const first=seen.get(key);duplicates.add(first);duplicates.add(index);
       info.notes.push(m.publicKind+'编号重复');
      }else if(no)seen.set(key,index);
     }
     result=info.format.length+' 段格式、'+info.punct.length+' 段标点、'+info.notes.length+' 项提醒';
     if(!m.fields.length)result='未找到可编辑文字';
     if(info.format.length||info.punct.length||info.notes.length||!m.fields.length)issues++;
     ok++;
    }catch(_){firstError=firstError||stage;result='无法读取，请单独打开核对'}
    item.textContent=(index+1)+' · '+result+' · '+f.name;
    await new Promise(resolve=>setTimeout(resolve,0));
   }
   for(const n of duplicates){
    const option=$('batchFile').options[n];option.textContent='编号重复 · '+option.textContent;
   }
   status.textContent=ok+' 份已检查，'+issues+' 份待复核，'+(queue.length-ok)+' 份无法读取。'+
    (duplicates.size?'第 '+[...duplicates].map(i=>i+1).join('、')+' 份有相同编号，请核对发文台账。':'')+'展开上方列表查看。';
   if(firstError){log?.at(firstError);log?.fail(ok?'partial':'error')}else log?.ok(issues?'review':'complete');
  }catch(e){log?.fail();throw e}finally{busy=false;$('batchCheck').disabled=false}
 };
 function saved(id,success,out){
  filing.saved(id,success,out);
  const item=waiting;
  if(!item||id!==item.id)return;
  waiting=null;$('saveWord').disabled=false;
  if(!success)return;
  if(item.filled){templates.saved(item.filled);updateDirty();return}
  active.savedPhoto=item.photo;
  // Deleting the first vs. second identical word may preserve different run formatting.
  for(const [field,value,style,marks,allocation] of item.snapshot){
   field.saved=value;field.savedStyle=style;field.savedMarks=marks;field.savedAllocation=allocation;
  }
  updateDirty();
 }
 async function saveDocument(template){
  if(!guard())return;
  const log=globalThis.letterLog?.operation?.('WORD_COPY','web','verify');
  try{
   const filled=templates.beforeSave();
   if(!template&&!filled&&!photos.edit&&templates.designing&&active.fields.some(t=>wordTemplate.has(t.value))){
    log?.cancel('changed');templates.request('file');return;
   }
   const id=String(++saveNumber);
   waiting={id,filled,photo:photos.edit?.url,snapshot:active.fields.map(t=>[t,t.value,t.p.override,t.marks,t.allocation])};$('saveWord').disabled=true;
   log?.at('copy');
   const blob=await wordSource.save(active,{template:!!template,photo:photos.edit});
   const stem=templates.fileTitle(active.file.name);
   const name=template?template.name+'.dotx':filled?stem+'-填报件.docx':stem+'-修订稿.docx';
   if(template){
    log?.at('verify');
    const parsed=await wordSource.open(new File([blob],name),{snapshot:template.mode==='library'});
    const check=wordTemplate.inspect(parsed);
    ensure(check.count===template.count&&JSON.stringify([...check.names.keys()])===JSON.stringify(template.keys),
     '另存后填写项不一致，未保存模板。');
    if(template.mode==='library'){
     log?.at('write');
     await templates.store(template.name,parsed.pkg.original,template.keys);
     log?.ok();saved(id,true);notify('已存入“我的模板”。可随时打开填写，也可以导出 DOTX。');return;
    }
   }
   const entry=template?null:filing.prepare(null,{publicKind:active.publicKind||(active.recognized?'工作联系函':''),sheetKind:active.sheetKind},name,filled?'Word 填报件':'Word 修订稿');
   log?.at('save');
   download(blob,name,id,entry);
   // The observer ends at dispatch. FILE/FILE_FAIL own native disk results.
   log?.ok(filing.nativeSave?'requested':'download');
   if(!filing.nativeSave){
    saved(id,true);notify('已生成'+(template?'模板':filled?'填报件':'修订稿')+'，请在下载位置核对副本。');
   }
  }catch(e){log?.fail();waiting=null;$('saveWord').disabled=false;fail(e)}
 }
 $('saveWord').onclick=()=>saveDocument();
 $('backDraft').onclick=()=>{if(guard()&&mayLeave())close()};
 $('importWord').onclick=()=>{if(guard())$('pickWord').click()};
 for(const id of ['formatLaunch','formatProject','formatOriginal']){
  const trigger=$(id);
  if(!trigger)continue;
  trigger.onclick=()=>{
   if(!guard())return;
   if(id==='formatOriginal'){
    if(!active||dirty()||edits.size||photos.edit||templates.filling)
     return notify('请先另存当前的修改，再打开副本进行套版。');
    if(!/\.docx$/i.test(active.file.name))return notify('请先将模板另存为普通 DOCX。');
    return letterFormatDialog.open([active.file]);
   }
   letterFormatDialog.open();
  };
 }
 $('pickWord').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';open(files)};
 window.addEventListener('beforeunload',e=>{
  if(dirty()){e.preventDefault();e.returnValue=''}
 });
 const acceptsFiles=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
 const covered=()=>!!document.querySelector('#laLocaleDialog[open],#laRegionalDialog[open],#formatDialog[open]');
 document.addEventListener('dragover',e=>{
  if(!acceptsFiles(e))return;
  e.preventDefault();
  if(covered()){e.dataTransfer.dropEffect='none';document.body.classList.remove('dragWord');return}
  e.dataTransfer.dropEffect='copy';document.body.classList.add('dragWord');
 });
 document.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('dragWord')});
 document.addEventListener('drop',e=>{
  document.body.classList.remove('dragWord');
  if(!acceptsFiles(e))return;
  e.preventDefault();
  if(!covered())open(Array.from(e.dataTransfer.files));
 });
 return {open,saved,presets:templates.presets,slot:templates.propose,replace:replacement.open,
  get unsaved(){return dirty()},
  get currentFile(){return active?queue[position]:null},
  get busy(){return !!(busy||waiting||photos.busy)},inputForIndex:i=>inputFor(active?.fields[i])};
})();
function importFiles(files){return wordSession.open(files)}
