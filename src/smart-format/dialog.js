// One visible model, bounded undo snapshots and one explicitly requested export.
// No background clipboard reads, workspace mutations or file history entries.
const letterFormatDialog=(()=>{
 'use strict';
 const api=letterSmartFormat,dlg=$('formatDialog'),rows=$('sfRows'),status=$('sfStatus');
 prepareTemplateDialog(dlg);
 const limit=24;
 let generation=0,queue=[],position=0,doc=null,state=null,offset=0,saving=false;
 const node=(tag,value,cls)=>{
  const el=document.createElement(tag);
  if(value!==undefined)el.textContent=value;
  if(cls)el.className=cls;
  return el;
 };
 function options(el,source){
  for(const [value,label] of Object.entries(source))el.add(new Option(label,value));
 }
 options($('sfKind'),api.kinds);
 options($('sfProfile'),api.choices);
 const saved=new Option('已选规则','saved');
 $('sfProfile').add(saved);
 const choice=()=>state.profile==='saved'?{...state.rule,applyLayout:!!state.applyLayout,applyGrid:!!state.applyGrid,
  applyFooter:!!state.applyFooter}:state.custom;
 function showRule(){
  saved.hidden=saved.disabled=!state.rule;
  saved.textContent=state.rule?'已选 · '+state.rule.name:'已选规则';
  $('sfLayoutRow').hidden=state.profile!=='saved'||!globalThis.letterPageCopy?.apply;
  $('sfLayout').checked=!!state.applyLayout;
  const grid=state.profile==='saved'&&state.rule?.grid;
  $('sfGridRow').hidden=!grid;
  $('sfGrid').disabled=!grid||!state.applyLayout||grid.columns!==null;
  $('sfGrid').checked=!!state.applyGrid;
  const footer=state.profile==='saved'&&state.rule?.footer;
  $('sfFooterRow').hidden=$('sfFooter').disabled=!footer;
  $('sfFooter').checked=!!footer&&state.applyFooter;
  $('sfGridLabel').textContent=!grid?'':grid.columns!==null?'每行字数仅供预览，写入行网格请先留空字数':
   !state.applyLayout?'写入行网格需先选用纸张与页边距':'副本写入每页 '+grid.rows+' 行的目标网格';
 }
 const setStatus=(msg='',error=false)=>{status.textContent=msg;status.dataset.error=String(error)};
 const failure=e=>setStatus(e?.message&&/[\u3400-\u9fff]/u.test(e.message)?e.message:'无法完整读取或还原原稿，请检查文件。',true);
 function reset(){
  generation++;
  doc=null;state=null;position=0;offset=0;queue=[];
  rows.replaceChildren();
  $('sfImport').hidden=false;$('sfReview').hidden=true;
  $('sfSave').hidden=true;$('sfSave').disabled=true;$('sfReset').hidden=true;
  $('sfChoose').disabled=false;$('sfFile').value='';
  $('sfName').textContent='';$('sfName').removeAttribute('title');
  $('sfOnly').checked=false;
  $('sfRead').disabled=!$('sfText').value.trim();
  $('sfCount').textContent=$('sfText').value.length?$('sfText').value.length+' 个字符':'输入后可预览段落结构';
  setStatus();
 }
 function open(files){
  if(dlg.open||saving)return;
  $('sfText').value='';reset();dlg.showModal();
  globalThis.letterWorkbenchRefresh?.(dlg);
  if(files)choose(files);
  else $('sfText').focus();
 }
 dlg.addEventListener('keydown',e=>e.stopPropagation());
 dlg.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
 dlg.addEventListener('close',()=>{
  if(dlg.open)return;
  $('sfText').value='';reset();
 });
 $('sfClose').onclick=()=>{if(!saving)dlg.close()};
 $('sfReset').onclick=()=>{if(!saving){reset();$('sfText').focus()}};
 $('sfChoose').onclick=()=>$('sfFile').click();
 $('sfFile').onchange=()=>{
  const files=Array.from($('sfFile').files);$('sfFile').value='';
  if(files.length)choose(files);
 };
 $('sfText').oninput=()=>{
  const text=$('sfText').value;
  $('sfCount').textContent=text.length+' 个字符';
  $('sfRead').disabled=!text.trim();
  setStatus();
 };
 $('sfRead').onclick=()=>{queue=[{source:$('sfText').value}];load(0)};
 function choose(files){
  if(files.length>50)return setStatus('请每次选择不超过 50 份文件。',true);
  queue=files.map(file=>({file}));
  load(0);
 }
 function batch(){
  $('sfBatch').hidden=queue.length<2;
  $('sfIndex').textContent=(position+1)+' / '+queue.length;
  $('sfPrev').disabled=position===0;
  $('sfNext').disabled=position===queue.length-1;
 }
 function fields(){
  return {font:$('sfFace').value,size:+$('sfSize').value,line:+$('sfLine').value*20,
   rule:'exact',indent:0,chars:String(Math.round(100*Number($('sfIndent').value)))};
 }
 function sync(){
  showRule();
  $('sfKind').value=state.kind;
  $('sfProfile').value=state.profile;
  const s=state.custom;
  $('sfFace').value=s.font;$('sfSize').value=s.size;$('sfLine').value=s.line/20;$('sfIndent').value=Number(s.chars)/100;
 }
 async function load(index){
  if(saving||!queue[index])return;
  const token=++generation,item=queue[index];
  position=index;doc=null;state=null;offset=0;
  $('sfOnly').checked=false;rows.replaceChildren();
  $('sfImport').hidden=true;$('sfReview').hidden=false;$('sfReset').hidden=false;
  $('sfSave').hidden=false;$('sfSave').disabled=true;
  $('sfName').textContent=item.file?.name||'粘贴文稿';$('sfName').title=$('sfName').textContent;
  batch();
  const controls=dlg.querySelectorAll('.sf-config,.sf-tools,.sf-head,.sf-pages');
  for(const el of controls)el.hidden=true;
  $('sfCustom').hidden=true;
  setStatus('正在本机解析文稿…');
  try{
   const current=item.file?await api.file(item.file):api.text(item.source);
   if(token!==generation||!dlg.open)return;
   doc=current;
   state=item.state??={kind:doc.prediction.kind,profile:doc.profileId,rule:globalThis.letterStyles?.current?.()||null,applyLayout:false,applyGrid:false,applyFooter:false,
    custom:{font:'宋体',size:14,line:520,rule:'exact',indent:0,chars:'200'},edits:new Map(),history:[]};
   for(const el of controls)el.hidden=false;
   refreshDetection();sync();render(true);
   if(item.exported)setStatus('此文稿已请求导出。再次导出会建议新文件名。');
  }catch(e){
   if(token!==generation||!dlg.open)return;
   rows.replaceChildren(node('li','保留原文件，可返回导入其他文稿或继续下一份。','sf-none'));
   failure(e);
  }
 }
 $('sfPrev').onclick=()=>load(position-1);
 $('sfNext').onclick=()=>load(position+1);
 function refreshDetection(){
  if(doc.prediction.kind===state.kind)return;
  doc.prediction=letterFormatDetect.detect(doc.blocks,state.kind);
 }
 function snapshot(){
  if(!state)return;
  const {kind,profile,custom,edits,history}=state;
  history.push({kind,profile,custom,rule:state.rule,applyLayout:state.applyLayout,applyGrid:state.applyGrid,
   applyFooter:state.applyFooter,edits:new Map(edits)});
  while(history.length>40||history.length>1&&history.reduce((sum,h)=>sum+h.edits.size,0)>24000)history.shift();
 }
 function change(fn,resetPage=false){
  if(!doc||saving)return;
  snapshot();fn();if(resetPage)offset=0;
  render(resetPage);
 }
 $('sfUndo').onclick=()=>{
  if(!state?.history.length||saving)return;
  Object.assign(state,state.history.pop());refreshDetection();sync();render();
 };
 $('sfKind').onchange=()=>change(()=>{
  const was=state.kind;
  state.kind=$('sfKind').value;
  refreshDetection();
  if(!['custom','saved'].includes(state.profile)&&(state.kind==='academic'||was==='academic')){
   state.profile=state.kind==='academic'?'paper':'office';$('sfProfile').value=state.profile;
  }
 });
 $('sfProfile').onchange=()=>change(()=>{state.profile=$('sfProfile').value;state.applyLayout=state.applyGrid=state.applyFooter=false});
 $('sfLayout').onchange=()=>change(()=>{state.applyLayout=$('sfLayout').checked;state.applyGrid=false});
 $('sfGrid').onchange=()=>change(()=>{state.applyGrid=state.applyLayout&&!$('sfGrid').disabled&&$('sfGrid').checked});
 $('sfFooter').onchange=()=>change(()=>{state.applyFooter=!$('sfFooter').disabled&&$('sfFooter').checked});
 $('sfConfigure').onclick=()=>{
  const token=generation;
  if(!doc||saving||!globalThis.letterStyles?.open())return;
  const box=$('letterStylesPanel');
  box?.addEventListener('close',()=>{
   if(!dlg.open||box.returnValue!=='selected'||token!==generation)return;
   const rule=letterStyles.current();
   if(rule)change(()=>{state.rule=rule;state.profile='saved';state.applyLayout=state.applyGrid=state.applyFooter=false;sync()});
  },{once:true});
 };
 for(const el of $('sfCustom').querySelectorAll('input,select')){
  el.onchange=()=>change(()=>{state.custom=fields()});
  el.oninput=()=>{$('sfSave').disabled=true;setStatus('修改完成后，请按回车或移出输入框以更新预览。')};
 }
 function pick(i){
  const row=doc.prediction.rows[i];
  return state.edits.get(row.id)||{type:api.initial(row),use:!row.uncertain&&doc.prediction.kind!=='unknown',confirmed:false};
 }
 function select(use){
  change(()=>{
   doc.prediction.rows.forEach((row,i)=>{
    const b=doc.blocks[i],choice=pick(i);
    if(!b.locked&&b.text.trim()&&choice.type)state.edits.set(row.id,{...choice,use:use&&(!row.uncertain||choice.confirmed)});
   });
  });
 }
 $('sfSelect').onclick=()=>select(true);
 $('sfClear').onclick=()=>select(false);
 $('sfOnly').onchange=()=>{offset=0;render(true)};
 $('sfBack').onclick=()=>{offset=Math.max(0,offset-limit);render(true)};
 $('sfMore').onclick=()=>{offset+=limit;render(true)};
 function renderRow(b,i,row,patch,skipped){
  const li=node('li',undefined,'sf-grid'),choice=pick(i),can=!!choice.type&&!b.locked&&!!b.text.trim();
  const byline=letterFormatSource.readonlyByline(doc.original,b);
  li.dataset.row=String(i);li.dataset.selected=String(!!patch);
  li.dataset.check=String(!!(row.uncertain&&!choice.confirmed));
  const label=node('label'),use=node('input');
  use.type='checkbox';use.disabled=!can;use.checked=!!(can&&choice.use);use.dataset.focus='use';
  use.setAttribute('aria-label','采用第 '+(i+1)+' 段');
  use.onchange=()=>change(()=>state.edits.set(b.id,{...choice,use:use.checked,confirmed:use.checked||choice.confirmed}));
  label.append(use,String(i+1));
  const input=node('div'),output=node('div');
  function paragraph(container){
   const text=byline?.value||b.text||({table:'表格',image:'图片',protected:'受保护内容'}[b.kind]||'空段');
   const p=node('p',text.length>220?Array.from(text).slice(0,180).join('')+'…':text);
   container.append(p);
   if(p.textContent!==text){
    const short=p.textContent,toggle=node('button','展开本段','link sf-zoom');
    toggle.type='button';toggle.setAttribute('aria-expanded','false');
    toggle.onclick=()=>{
     const all=toggle.getAttribute('aria-expanded')!=='true';
     p.textContent=all?text:short;toggle.textContent=all?'收起':'展开本段';toggle.setAttribute('aria-expanded',String(all));
    };
    container.append(toggle);
   }
   return p;
  }
  paragraph(input);
  input.append(node('small',byline?'Word 原有落款，保留文字和样式':
   (row.uncertain&&!choice.confirmed?'待核对 · ':'')+row.reason,'sf-note'));
  const role=node('select');
  role.setAttribute('aria-label','第 '+(i+1)+' 段角色');role.dataset.focus='role';
  if(can){
   options(role,api.roles);role.value=choice.type;
   role.onchange=()=>change(()=>state.edits.set(b.id,{type:role.value,use:true,confirmed:true}));
  }else{role.add(new Option(byline?.label||'原样保留',''));role.disabled=true}
  if(patch){
   const s=patch.after,preview=paragraph(output);
   preview.style.fontFamily=(patch.latin?'"'+patch.latin+'", ':'')+'"'+s.font+'", "Letter Song", serif';
   preview.style.fontSize=Math.min(25,s.size)+'px';
   preview.style.textAlign=({both:'justify',distribute:'justify'})[s.align]||s.align||'left';
   const style=doc.original?.content[Number(b.id.slice(2))]?.style;
   const list=style?.listLayout||style?.prefix;
   if(!list)preview.style.textIndent=(s.chars!==''?Number(s.chars)/100:s.indent/(20*s.size))+'em';
   output.append(node('small',s.font+(patch.latin?' · 西文 '+patch.latin:'')+' · '+s.size+' 磅 · 行距 '+s.line/20+' 磅'+(list?' · 保留原列表缩进':'')));
  }else{
   const reason={'level-conflict':'与 Word 原层级冲突，保留原样','unsafe-style':'请检查样式','invalid-line':'请检查行距','unchanged':'样式相同'};
   output.append(node('span',reason[skipped]||(row.uncertain&&!choice.confirmed?'确认角色后再勾选':'保留原样'),'sf-plain'));
  }
  li.append(label,input,role,output);
  return li;
 }
 function render(start=false){
  if(!doc)return;
  const previous=document.activeElement,focus=previous?.closest('[data-row]')?.dataset.row,part=previous?.dataset.focus;
  const y=rows.scrollTop;
  $('sfSave').disabled=true;$('sfUndo').disabled=!state.history.length;
  $('sfCustom').hidden=state.profile!=='custom';
  showRule();
  const labels={office:'参考当前联系函正文样式',reference:'通用公文示意，需按单位要求复核',paper:'通用论文示意，请核对院校规范',custom:'正文采用自定样式，标题按层级适配'};
  const alternatives=doc.prediction.alternatives.map(a=>api.kinds[a.id]).filter(Boolean);
  $('sfScope').textContent=(state.profile==='saved'?
   (state.applyLayout?'副本将使用 '+state.rule.layout.paper+' 纸张及选定边距':'原纸张和边距不变')+'，仅套用已选段落样式':
   labels[state.profile])+(alternatives.length?'。也可能是'+alternatives.join('、'):'');
  let plan,err='';
  try{
   if(state.profile==='custom'&&Array.from($('sfCustom').querySelectorAll('input')).some(el=>!el.value||!el.validity.valid))
    throw Error('请核对自定义数值和步长。');
   plan=api.plan(doc,state.profile,choice(),state.edits);
  }catch(e){plan={changes:[],skipped:[]};err=e.message}
  const changes=new Map(plan.changes.map(c=>[c.id,c]));
  const skipped=new Map(plan.skipped.map(s=>[s.id,s.reason]));
  const only=$('sfOnly').checked,shown=[];
  let awaiting=0;
  doc.prediction.rows.forEach((row,i)=>{
   const check=!!row.uncertain&&!pick(i).confirmed&&!doc.blocks[i].locked;
   if(check)awaiting++;
   if(!only||check)shown.push(i);
  });
  offset=Math.min(offset,Math.max(0,Math.floor((shown.length-1)/limit)*limit));
  const page=shown.slice(offset,offset+limit);
  rows.replaceChildren(...page.map(i=>renderRow(doc.blocks[i],i,doc.prediction.rows[i],
   changes.get(doc.blocks[i].id),skipped.get(doc.blocks[i].id))));
  if(!page.length)rows.append(node('li',only?'没有待核对的段落。':'未找到可用正文。','sf-none'));
  rows.scrollTop=start?0:y;
  if(part&&focus!==undefined){
   const next=rows.querySelector('[data-row="'+focus+'"] [data-focus="'+part+'"]');
   (next||$('sfOnly')).focus({preventScroll:true});
  }
  $('sfRange').textContent=shown.length?'第 '+(offset+1)+'–'+(offset+page.length)+' 段，共 '+shown.length+' 段':'';
  $('sfBack').hidden=$('sfMore').hidden=shown.length<=limit;
  $('sfBack').disabled=offset===0;$('sfMore').disabled=offset+limit>=shown.length;
  $('sfTotal').textContent='套用 '+changes.size+' 段 · 待核对 '+awaiting+' 段';
  $('sfSave').disabled=!changes.size||doc.guarded||!!err;
  if(err)setStatus(err,true);
  else if(doc.guarded)setStatus('原稿有签发、归档或只读标记，或无法确认其保护状态，仅供查看。',true);
  else if(doc.blocks.every(b=>b.locked))setStatus('文稿含受保护内容或复杂结构，请在原应用中核对。',true);
  else if(!changes.size)setStatus('请选择段落。无法确定的内容默认保留原样。');
  else setStatus(state.profile==='saved'&&state.applyFooter?'副本将添加页码。仅支持没有页眉页脚的单节纯文字稿，请在 Word 中核对页码和分页。':
   state.profile==='saved'&&state.applyGrid?'副本将写入纸张、边距和目标行网格。实际行数受段落设置和字体影响，请在 Word 中核对。':
   state.profile==='saved'&&state.applyLayout?'副本将使用所选纸张及边距。请核对换行和页数，文字及编号不变。':
   '只调整所选段落的样式。编号、文字、版心和图片保持原样。');
  globalThis.letterWorkbenchRefresh?.(dlg);
 }
 $('sfSave').onclick=async()=>{
  if(!doc||saving||$('sfSave').disabled)return;
  const ticket=generation,item=queue[position];
  saving=true;
  $('sfReview').inert=true;
  $('sfReset').disabled=$('sfClose').disabled=$('sfSave').disabled=true;
  setStatus('正在生成并回读 Word 副本…');
  try{
   const copy=(item.exported||0)+1;
   const result=await api.output(doc,state.profile,choice(),state.edits,queue.length>1?position+1:0,copy);
   if(!dlg.open||ticket!==generation)return;
   const saved=await (globalThis.saveWorkbenchCopy||download)(result.blob,result.name);
   if(saved===false){setStatus('未收到保存确认，样式与预演仍保留。');return}
   item.exported=copy;
   setStatus('已核对 '+result.count+(saved===true?' 段并保存副本。':' 段并请求另存，请在目标位置确认副本。'));
  }catch(e){failure(e)}
  finally{
   saving=false;$('sfReview').inert=false;
   $('sfReset').disabled=$('sfClose').disabled=$('sfSave').disabled=false;
  }
 };
 return Object.freeze({open});
})();
