// The original editor, field designer and filling mode all use the same
// parsed paragraphs. Only changes to the current field repaint the preview.
function makeTemplateUI({current,guard,open,save,dirty,refresh,update,fail}){
 const {make}=wordView,{ensure}=wordArchive,api=wordTemplate;
 const library=makeWordLibrary({guard,open});
 const panel=$('wordPanel'),dialog=$('slotBox'),title=panel.querySelector('h2');
 const buttons=[$('keepTemplate'),$('sendTemplate')];
 let plan,undo,candidates,session,timer,manual=false,awaitingPick=false;
 prepareTemplateDialog(dialog);
 const fileTitle=name=>Array.from(name.replace(/\.do[ct]x$/i,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/^\.+|[. ]+$/g,'')).slice(0,52).join('')||'文书';
 function design(on){
  panel.classList.toggle('designing',on);
  $('templateDesign').hidden=!on;
  $('designTemplate').setAttribute('aria-expanded',String(on));
  $('designTemplate').textContent=on?'收起制作':'制作模板';
  title.textContent=on?'制作模板':'编辑原稿';
 }
 function count(){
  clearTimeout(timer);plan=null;
  const m=current();
  if(!m||session)return;
  let problem='';
  try{
   if(m.fields.some(t=>api.has(t.value)))plan=api.inspect(m);
  }catch(e){problem=e.message}
  const n=plan?.names.size||0;
  $('templateCount').textContent=n?n+' 项 · '+plan.count+' 处':problem?'标记待核对':'';
  $('templateHint').textContent=problem;
  $('fillTemplate').hidden=!n;
  for(const el of buttons)el.disabled=!n;
  return plan;
 }
 function changed(t){
  if(session)return;
  if(t){const el=$('original-'+t.index);el?.closest('.sourceField')?.classList.toggle('withSlot',api.has(t.value))}
  if(!t&&!plan&&!panel.classList.contains('designing')&&!$('templateCount').textContent)return;
  if(t&&!plan&&!panel.classList.contains('designing')&&!api.has(t.value)&&!$('templateCount').textContent)return;
  clearTimeout(timer);timer=setTimeout(count,180);
 }
 function reset(){
  clearTimeout(timer);plan=undo=session=candidates=null;
  if(dialog.open)dialog.close();
  $('slotRows').replaceChildren();$('slotName').value='';
  $('knownSlots').replaceChildren();$('fillList').replaceChildren();
  $('templateName').value=$('templateHint').textContent=$('templateCount').textContent='';
  $('fillTemplate').hidden=$('templateForm').hidden=$('undoSlots').hidden=true;
  $('allowBlanks').checked=false;document.body.classList.remove('tplFilling');design(false);
 }
 function loaded(){
  const m=current();
  $('templateName').value=m.pkg.template?fileTitle(m.file.name):'';
  if(count()?.count){start(plan);return '已打开模板。填写同名内容会同步更新，导出另存为 Word。'}
  if(m.pkg.template||$('templateHint').textContent&&m.fields.some(t=>t.value.includes('{{'))){
   design(true);return '请选择要填写的位置，确认后另存为模板。';
  }
 }
 $('designTemplate').onclick=()=>{
  if(!guard())return;
  design($('templateDesign').hidden);count();
 };
 function endUndo(){undo=null;$('undoSlots').hidden=true}
 function finishMark(items){
  const before=api.mark(current(),items);
  undo=Array.from(before,([t,prior])=>({t,prior,now:api.snapshot(t)}));
  $('undoSlots').hidden=false;
  refresh([...before.keys()]);count();
  $('templateHint').textContent='本次设置 '+items.length+' 处。导出前请复核其余固定文字、图片和签字栏。';
 }
 $('undoSlots').onclick=()=>{
  if(!guard()||!undo)return;
  if(!undo.every(({t,now})=>t.value===now.value&&t.marks===now.marks&&t.allocation===now.allocation)){
   endUndo();notify('所选位置已修改，已保留新内容。');return;
  }
  const fields=undo.map(({t,prior})=>Object.assign(t,prior));
  endUndo();refresh(fields);count();
 };
 function selectionChanged(){
  if(!candidates)return;
  const picks=candidates.filter(x=>x.box.checked),names=new Map();
  for(const row of picks){
   const name=(manual?$('slotName'):row.input).value.trim();
   names.set(name,(names.get(name)||0)+1);
  }
  const repeated=[...names.keys()].filter(n=>n&&(names.get(n)>1||plan?.names.has(n)));
  $('slotNote').textContent='已选 '+picks.length+' 处'+(repeated.length?'，有 '+repeated.length+' 项同名联动。':'。');
  $('slotApply').disabled=!picks.length||names.has('');
 }
 function propose(input){
  if(!guard()||session||dialog.open)return;
  const reading=globalThis.letterLog?.operation?.('SLOTS_READ','web','parse');
  try{
   manual=!!input;
   const m=current(),all=api.suggest(m);
   candidates=manual?api.choose(m,input):all;
   ensure(candidates.length,'未找到可直接识别的位置。请选中原文或在空白单元格里点“设为填写项”。');
   reading?.at('paint');
   count();formatUI.forget();design(true);
   $('slotHeading').textContent=manual?'设为填写项':'识别填写项';
   $('slotInstructions').textContent=manual?'只替换勾选处。其他相同文字保留原样，最多显示 100 处。':
    '勾选每次变化的内容，核对名称。相同名称只填一次，不同位置要分开填时请分别命名。最多显示 500 处。';
   $('slotLabel').hidden=!manual;
   $('slotName').value=manual?candidates[0].name:'';
   $('knownSlots').replaceChildren(...[...(plan?.names.keys()||[])].map(n=>new Option(n,n)));
   const rows=$('slotRows');rows.replaceChildren();
   for(const [i,c] of candidates.entries()){
    const row=make('div','slotRow'),box=c.box=make('input'),label=make('label'),info=make('div');
    box.type='checkbox';box.id='slotCheck'+i;box.checked=manual?i===0:/^[\s_＿年月日]*$/.test(c.old.slice(c.a,c.b));
    box.onchange=selectionChanged;
    const value=c.old.slice(c.a,c.b),context=c.old.slice(Math.max(0,c.a-9),c.a)+'【'+(value.length>50?value.slice(0,50)+'…':value||'空白')+'】'+c.old.slice(c.b,c.b+9);
    label.htmlFor=box.id;label.textContent=context;
    info.append(label,make('span','hint',c.t.label+' · 第 '+(c.t.p.index+1)+' 段'));
    row.append(box,info);
    if(!manual){
     const name=c.input=make('input');name.maxLength=40;name.value=c.name;name.autocomplete='off';
     name.setAttribute('aria-label','第 '+(i+1)+' 个位置名称');
     name.oninput=()=>{box.checked=true;selectionChanged()};row.append(name);
    }
    rows.append(row);
   }
   selectionChanged();dialog.showModal();rows.scrollTop=0;
   if(manual){$('slotName').focus();$('slotName').select()}
   awaitingPick=true;reading?.ok();
  }catch(e){reading?.fail();fail(e)}
 }
 $('slotName').oninput=selectionChanged;
 $('slotCancel').onclick=()=>dialog.close();
 $('slotClear').onclick=()=>{
  for(const c of candidates)c.box.checked=false;
  selectionChanged();
 };
 dialog.onclose=()=>{
  if(awaitingPick)globalThis.letterLog?.operation?.('SLOTS_SET','web','verify')?.cancel('declined',null);
  awaitingPick=false;
  candidates=null;$('slotRows').replaceChildren();$('knownSlots').replaceChildren();$('slotName').value=''};
 dialog.onkeydown=e=>{
  if(e.key==='Enter'&&manual&&!e.isComposing&&e.target===$('slotName')){e.preventDefault();$('slotApply').click()}
  e.stopPropagation();
 };
 $('slotApply').onclick=()=>{
  if(!guard()||!candidates)return;
  // Begin after confirmation. Time spent choosing fields is not engine time.
  awaitingPick=false;
  const write=globalThis.letterLog?.operation?.('SLOTS_SET','web','verify');
  try{
   const picks=candidates.filter(c=>c.box.checked).map(c=>({...c,name:(manual?$('slotName'):c.input).value.trim()}));
   write?.at('write');finishMark(picks);dialog.close();write?.ok();
  }catch(e){write?.fail();$('slotNote').textContent=e.message}
 };
 $('suggestSlots').onclick=()=>propose();
 function paint(items){
  for(const t of items){
   t.el.classList.add('tplTarget');
   t.el.classList.toggle('blank',!t.value);
   wordView.drawText(t,true);
  }
  update(items);
 }
 const stamp=()=>JSON.stringify([...session.values.values()]);
 function formChanged(){
  const vals=[...session.values.values()],empty=vals.filter(v=>!v.trim()).length;
  $('fillCount').textContent='已填 '+(vals.length-empty)+' / '+vals.length+' 项 · 同步 '+session.plan.count+' 处'+(empty?' · '+empty+' 项待填':'');
  $('allowBlanks').parentElement.hidden=!empty;
  $('allowBlanks').checked=false;
 }
 function start(schema){
  if(!schema&&!count()?.count)return;
  formatUI.forget();clearTimeout(timer);
  const values=new Map([...plan.names.keys()].map(n=>[n,'']));
  session={plan,values,priorDirty:dirty(),inputs:new Map()};
  session.saved=stamp();
  const nodes=$('fillList');nodes.replaceChildren();
  for(const [name,slots] of plan.names){
   const row=make('div','field'),bar=make('div','labelrow'),label=make('label','',name);
   const input=make('textarea'),jump=make('button','link',slots.length>1?'查看 '+slots.length+' 处':'查看位置');
   input.id='templateValue'+session.inputs.size;input.rows=1;input.maxLength=5000;
   input.spellcheck=false;input.autocomplete='off';input.placeholder='填写'+name;
   label.htmlFor=input.id;session.inputs.set(name,input);
   const visit=i=>wordView.focus(slots[i].t.p);
   let k=0;
   input.onfocus=()=>visit(0);
   input.oninput=()=>{
    const old=values.get(name);values.set(name,input.value);
    try{
     const items=api.fill(plan,values,name);
     input.rows=Math.min(6,Math.max(input.value.split('\n').length,Math.ceil(input.value.length/24),1));
     formChanged();paint(items);
    }catch(e){values.set(name,old);input.value=old;fail(e)}
   };
   jump.type='button';jump.onclick=()=>{visit(k);jump.textContent='位置 '+(k+1)+' / '+slots.length;k=(k+1)%slots.length};
   bar.append(label,jump);row.append(bar,input);nodes.append(row);
  }
  document.body.classList.add('tplFilling');$('templateForm').hidden=false;
  title.textContent='填写模板';formChanged();paint(api.fill(plan,values));
  document.querySelector('.editor').scrollTop=0;
 }
 function discard(){
  return stamp()===session.saved||confirm('还有未导出的填写内容。是否放弃本次填写？空白模板保留。');
 }
 $('returnTemplate').onclick=()=>{
  if(!guard()||!session||!discard())return;
  const items=[];
  for(const [t,{prior}] of session.plan.groups){
   t.el.classList.remove('tplTarget','blank');items.push(Object.assign(t,prior));
  }
  session=null;
  $('fillList').replaceChildren();$('templateForm').hidden=true;
  document.body.classList.remove('tplFilling');design(true);
  refresh(items);count();
 };
 $('clearFilled').onclick=()=>{
  if(!guard()||!session||!discard())return;
  for(const [name,el] of session.inputs){
   el.value='';el.rows=1;session.values.set(name,'');
  }
  session.saved=stamp();formChanged();paint(api.fill(session.plan,session.values));
  session.inputs.values().next().value.focus();
 };
 $('saveFilled').onclick=()=>$('saveWord').click();
 $('fillTemplate').onclick=()=>{if(guard())start()};
 function locate(t){
  const group=session?.plan.groups.get(t);
  if(group){const el=session.inputs.get(group.slots[0].name);el.focus({preventScroll:true});el.scrollIntoView({block:'center'})}
 }
 function beforeSave(){
  if(!session)return;
  const missing=[...session.values].filter(([,v])=>!v.trim()).map(([n])=>n);
  if(missing.length&&!$('allowBlanks').checked){
   const first=session.inputs.get(missing[0]);first.focus();
   throw Error('“'+missing[0]+'”还未填写。确需留空时，请在表单下方确认。');
  }
  ensure(!current().fields.some(t=>api.has(t.value)),'仍有填写标记，请核对后再导出。');
  return stamp();
 }
 function request(mode){
  if(!guard()||session)return;
  design(true);
  if(!count()?.count){notify($('templateHint').textContent||'请先设置填写项。');return}
  const name=$('templateName').value.trim()||'通用模板';
  if(fileTitle(name)!==name){notify('请使用简短的模板名称，不含文件扩展名或特殊符号。');return}
  const m=current();
  const alerts=[];
  if(m.media.length)alerts.push(m.media.length+' 幅正文图片');
  if(m.unsupported)alerts.push('只读内容');
  if(m.pkg.paths.some(n=>/comments|thumbnail|customXml/i.test(n)))alerts.push('批注、缩略图或附加数据');
  if(!confirm('确认将“'+name+'”'+(mode==='library'?'存入本机模板库':'另存为 DOTX')+'？\n'+plan.names.size+' 项填写内容，共 '+plan.count+' 处。其余文字、页眉页脚、图片和原文档属性都会保留。'+(alerts.length?'本稿含'+alerts.join('、')+'。':'')+'\n请先核对姓名、房号、旧签名和批注，确认适合复用。'))return;
  save({mode,name,keys:[...plan.names.keys()],count:plan.count});
 }
 $('sendTemplate').onclick=()=>request('file');
 $('keepTemplate').onclick=()=>request('library');
 return {reset,loaded,changed,propose,locate,beforeSave,request,fileTitle,store:library.store,presets:library.preset,
  get designing(){return panel.classList.contains('designing')||current()?.pkg.template||!!plan?.count},
  get filling(){return !!session},get dirty(){return !!session&&(session.priorDirty||stamp()!==session.saved)},
  saved:value=>{if(session)session.saved=value}};
}
