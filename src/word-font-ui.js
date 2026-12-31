// Check the open source, independently of edits and archive writes. A
// delayed font lookup or clipboard reply must not affect another document.
function makeWordFontUI(current){
 const panel=$('wordFonts'),summary=$('wordFontSummary'),list=$('wordFontList'),advice=$('wordFontAdvice');
 const retry=$('wordFontRetry'),copy=$('wordFontCopy'),note=$('wordFontNote'),status=$('wordFontCopied');
 const labels={title:'标题',body:'正文',table:'表格',header:'页眉',footer:'页脚',symbol:'符号'};
 const local={system:'桌面接口确认字名，版本待核',library:'助手已核验本地字库，系统未核实',web:'浏览器可引用字名，实际字库未确认',unconfirmed:'当前环境无法确认字库'};
 const embedding={full:'声明完整嵌入',subset:'声明嵌入子集',none:'未见有效嵌入声明'};
 const faces={regular:'常规',bold:'粗体',italic:'斜体',boldItalic:'粗斜体'};
 let task,timer,scan;
 function reset(){
  clearTimeout(timer);task?.abort();task=null;scan?.cancel('changed');scan=null;
  panel.classList.remove('needsReview');
  summary.title=summary.textContent=advice.textContent=status.textContent=note.value='';
  list.replaceChildren();list.hidden=note.hidden=copy.disabled=true;
 }
 function clear(){reset();panel.open=false;panel.hidden=true}
 function heading(text,warn){
  summary.textContent=text;summary.title=text;
  panel.classList.toggle('needsReview',warn);
 }
 function recipient(rows){
  const names=rows.filter(r=>r.embedded!=='full').map(r=>r.name);
  const needed=names.length?names:rows.map(r=>r.name);
  const sample=needed.slice(0,6).map(name=>'“'+name+'”').join('、');
  const families=sample+(needed.length>6?'等 '+needed.length+' 款字体':'');
  return '请在 Word 或 WPS 中核对'+families+'的显示效果。若出现缺字、字体替换或分页变化，请使用已获授权的相应字体，或联系我索取 PDF 核对版式。';
 }
 function show({used,incomplete},available){
  const rows=used.map(f=>({...f,where:available.get(f.name)||'unconfirmed'}));
  rows.sort((a,b)=>Number(a.where==='system')-Number(b.where==='system'));
  const pending=rows.filter(r=>r.where!=='system'),recipientCheck=rows.filter(r=>r.embedded!=='full');
  const text=!rows.length?'未能识别字体':pending.length?'字库来源待核实 '+pending.length+' 款 · '+pending[0].name+(pending.length>1?' 等':''):
   incomplete?'部分字体信息待核实':recipientCheck.length?'收件人需核对 '+recipientCheck.length+' 款':'已确认本机字名 '+rows.length+' 款 · 版本待核';
  const conflicts=rows.filter(r=>r.identity.some(item=>item.state==='mismatch'));
  heading(conflicts.length?'字库身份不符 · '+conflicts[0].name+(conflicts.length>1?' 等':''):text,
   !!pending.length||incomplete||!rows.length);
  const frag=document.createDocumentFragment();
  for(const row of rows){
   const li=document.createElement('li'),name=document.createElement('bdi'),detail=document.createElement('small');
   name.textContent=row.name;
   const alerts=row.identity.filter(item=>item.state!=='matched');
   li.classList.toggle('needsReview',row.where!=='system'||alerts.length>0);
   const parts=Object.entries(row.embeddedFaces).map(([face,kind])=>faces[face]+(kind==='subset'?'子集':''));
   detail.textContent=(alerts.length?'原稿字库待核':local[row.where])+' · '+(row.embedded==='none'&&parts.length?'仅声明嵌入'+parts.join('、'):embedding[row.embedded]);
   if(row.alternate){
    const backup=document.createElement('bdi');backup.textContent=row.alternate;
    detail.append(' · 备用 ',backup);
    if(row.alternateEmbedded!=='none')detail.append('（'+embedding[row.alternateEmbedded]+'）');
   }
   for(const item of alerts)detail.append(' · '+(item.alternate?'备用':'')+faces[item.face]+item.note);
   if(!alerts.length&&row.identity.length)detail.append(' · 内部名称相符，文件来源待核');
   li.append(name,' · '+row.roles.map(k=>labels[k]).join('、'),detail);frag.append(li);
  }
  list.append(frag);list.hidden=!rows.length;
  advice.textContent=(incomplete||!rows.length?'部分字体信息无法核实，请在 Word 或 WPS 中复查。':'')+
   (pending.length?'当前窗口可能无法访问已安装的字体，请在 Word 中复查。':'')+
   (rows.some(r=>Object.values(r.embeddedFaces).includes('subset')||r.alternateEmbedded==='subset')?'子集可能不含新增文字。':'')+
   '只核对打开时的原稿。声明和内部名称相符也不能保证来源、授权或字形齐全。修改后请重开副本复查。';
  if(rows.length){note.value=recipient(used);copy.disabled=note.hidden=false}
 }
 function start(){
  const model=current();if(!model)return;
  reset();panel.hidden=false;retry.disabled=true;
  const audit=scan=globalThis.letterLog?.operation?.('SOURCE_FONTS','web','parse');
  const job=task=typeof AbortController==='function'?new AbortController():{signal:{aborted:false},abort(){this.signal.aborted=true}};
  const live=()=>task===job&&!job.signal.aborted&&current()===model;
  heading('正在检查…',false);
  // Let the file name and editing controls render before visiting the XML.
  timer=setTimeout(async()=>{
   try{
    let result=await wordFontReport.scan(model,{signal:job.signal});
    if(!live()){audit?.cancel('changed');return}
    audit?.at('check');
    let known=new Map();
    try{if(result.used.length)known=await fontAvailability.check(result.used.map(r=>r.name))}
    catch(_){result={...result,incomplete:true}}
    if(!live()){audit?.cancel('changed');return}
    audit?.at('paint');show(result,known);
    audit?.ok(result.incomplete||!result.used.length||result.used.some(r=>known.get(r.name)!=='system')?'review':'complete');
   }catch(_){
    if(live()){
     audit?.fail();
     heading('字体信息待核实',true);
     advice.textContent='未能完成检查。可继续编辑，或在 Word 或 WPS 中核对原稿字体。';
    }
   }finally{
    if(scan===audit)scan=null;
    if(live())retry.disabled=false;else audit?.cancel('changed');
   }
  },0);
 }
 retry.onclick=start;
 $('wordFontManage').onclick=()=>{
  const button=$('fontToggle');
  if($('fontPanel').hidden)button.click();
  button.focus({preventScroll:true});button.scrollIntoView({block:'nearest'});
 };
 copy.onclick=async()=>{
  const job=task,text=note.value;
  if(!job||copy.disabled||!text)return;
  copy.disabled=true;status.textContent='';
  let ok=false;
  try{if(navigator.clipboard?.writeText)ok=await navigator.clipboard.writeText(text)!==false}catch(_){}
  if(task!==job||note.value!==text)return;
  if(!ok){
   panel.open=true;note.focus();note.select();
   try{ok=document.activeElement===note&&note.selectionStart===0&&note.selectionEnd===text.length&&document.execCommand('copy')}catch(_){}
  }
  if(task!==job)return;
  status.textContent=ok?'说明已复制，可粘贴给收件人。':'无法自动复制，请手动复制上方说明。';
  copy.disabled=false;
 };
 return {start,clear};
}
