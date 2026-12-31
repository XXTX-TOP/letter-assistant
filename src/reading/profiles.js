// Session-local rule library. Only styles contains executable smart-format roles.
;(() => {
 'use strict';
 const format='letter-reading-profile/1';
 const roles={title:'文稿标题',part:'部',chapter:'章',heading1:'一级标题',heading2:'二级标题',
  heading3:'三级标题',heading4:'四级标题',heading5:'五级标题',abstract:'摘要',keywords:'关键词',
  body:'正文',figureCaption:'图题',tableCaption:'表题',references:'参考文献标题',referenceEntry:'文献条目',thanks:'致谢',appendix:'附录',
  recipient:'主送或称谓',signer:'落款',date:'成文日期',attachment:'附件说明'};
 const recordOnly=new Set(['part','chapter','referenceEntry','thanks','appendix']);
 const scopeFields={type:'类别',name:'学校或机构',degree:'学位',major:'专业或部门',stage:'适用阶段',year:'规范年份'};
 const sourceFields={kind:'依据类型',publisher:'发布单位',title:'文件名称及版本',locator:'官方网址或文件出处',page:'条款或页码'};
 const kinds={personal:'个人约定',official:'官方文件线索（待核）',example:'通用示例'};
 const types={school:'学校',office:'机构'};
 const switches={yes:'是',no:'否'},flags=['keepNext','keepLines','widow'];
 const fields={font:'中文字体',latin:'西文字体',size:'字号（磅）',align:'对齐方式',rule:'行距方式',
  line:'行距值',indentUnit:'首行缩进单位',indent:'缩进量',before:'段前（磅）',after:'段后（磅）',
  keepNext:'与下段同页',keepLines:'段中不分页',widow:'孤行控制',scope:'适用范围或例外'};
 const options={align:{left:'左对齐',right:'右对齐',center:'居中',both:'两端对齐',distribute:'分散对齐'},
  rule:{exact:'固定值（磅）',atLeast:'最小值（磅）',auto:'多倍行距（倍）'},
  indentUnit:{pt:'磅',char:'字符'},keepNext:switches,keepLines:switches,widow:switches};
 const entries=[],keys=Object.keys,historical=new WeakMap();
 let dialog,current,role='body';
 const clone=value=>JSON.parse(JSON.stringify(value));
 function sample(id){
  const engine=globalThis.letterSmartFormat;
  const rows={};
  for(const [key,s] of Object.entries(engine.profile(id))){
   if(!Object.hasOwn(roles,key))continue;
   const row={font:s.font,size:String(s.size),align:s.align,rule:s.rule,line:String(s.line/(s.rule==='auto'?240:20)),
    indentUnit:s.chars?'char':'pt',indent:String(s.chars?s.chars/100:s.indent/20)};
   for(const k of ['before','after'])if(s[k]!=null)row[k]=String(s[k]/20);
   for(const k of flags)if(s[k]!=null)row[k]=s[k]?'yes':'no';
   rows[key]=row;
  }
  return {example:true,base:id,origin:engine.choices[id],scope:{},source:{kind:'example',title:engine.choices[id],locator:'智能套版 / '+id},rows};
 }
 function scopeError(s){
  if(!Object.hasOwn(types,s.type)||!s.name||!s.stage)return '请填写学校或机构及适用阶段。';
  if(!/^[1-9]\d{3}$/.test(s.year))return '请填写四位规范年份。';
  if(s.type==='school'&&(!s.major||!s.degree))return '请填写学位和专业，通用时请明确填“通用”。';
  if(s.type==='office'&&s.degree)return '机构档案不使用学位。';
 }
 // Blank inputs remain absent. Convert only explicitly supplied values.
 function checkRow(row){
  const style={},errors=[],missing=[];
  const val=k=>(row[k]||'').trim();
  for(const k of ['font','size','rule','line','align','indentUnit','indent'])
   if(!val(k))missing.push(fields[k]);
  for(const k of keys(options))if(val(k)&&!Object.hasOwn(options[k],val(k)))errors.push(fields[k]);
  if(val('font')){
   style.font=val('font');
   if(!/^[\u3400-\u9fffA-Za-z0-9_ .（）-]{1,64}$/.test(style.font)||!/[\u3400-\u9fffA-Za-z0-9]/.test(style.font))
    errors.push('中文字体请填 64 字以内的单个字体名');
  }
  function number(k,scale,min,max){
   const v=val(k),n=Number(v)*scale,r=Math.round(n);
   if(!/^\d+(?:\.\d{1,6})?$/.test(v)||!Number.isFinite(n)||Math.abs(n-r)>1e-7||r<min||r>max)
    errors.push(fields[k]+'需在 '+min/scale+'–'+Number((max/scale).toFixed(4))+' 之间，且能精确换算');
   return r;
  }
  if(val('size'))style.size=number('size',2,10,96)/2;
  if(val('align'))style.align=val('align');
  if(val('line')&&val('rule')){
   style.rule=val('rule');
   style.line=style.rule==='auto'?number('line',240,120,2000):number('line',20,(style.size||5)*20,2000);
  }
  if(val('indent')&&val('indentUnit')){
   if(val('indentUnit')==='char'){
    const chars=number('indent',100,0,600);
    style.chars=String(chars);
    style.indent=Math.round(chars*(style.size||0)/5);
    if(style.indent>2880)errors.push('首行缩进超过 144 磅');
   }else{
    style.chars='';
    style.indent=number('indent',20,0,2880);
   }
  }
  for(const k of ['before','after'])if(val(k))style[k]=number(k,20,0,6000);
  for(const k of flags)if(val(k))style[k]=val(k)==='yes';
  if(!missing.length&&!errors.length&&typeof wordReview!=='undefined'&&!wordReview.compatible(style))errors.push('超出引擎支持范围');
  return {style,errors,missing};
 }
 function inspect(entry){
  const styles={},checks={},errors=[],unrecorded=[];
  for(const k of keys(roles)){
   const row=entry.rows[k]||{},result=checks[k]=checkRow(row);
   if(result.errors.length)errors.push(roles[k]+' · '+result.errors.join('，'));
   if(!row.latin?.trim())unrecorded.push(k);
   if(!recordOnly.has(k)&&!result.missing.length&&!result.errors.length)styles[k]=result.style;
  }
  const sourceMissing=entry.source.kind==='official'?keys(sourceFields).filter(k=>!entry.source[k]?.trim()).map(k=>sourceFields[k]):[];
  return {styles,checks,errors,sourceMissing,unrecorded};
 }
 function output(entry){
  const {styles,checks,errors,sourceMissing,unrecorded}=inspect(entry);
  if(errors.length)throw Error(errors[0]);
  return clone({format,verification:entry.example?'example':'pending',origin:entry.origin,
   scope:entry.scope,source:entry.source,rows:entry.rows,styles,
   review:{sourceMissing,missing:keys(roles).filter(k=>checks[k].missing.length),
    missingLatin:unrecorded,recordOnly:[...recordOnly],latinRecordOnly:true}});
 }
 // Never trust a saved verification, derived styles, or an imported role name.
 function readPersonal(data){
  const fail=()=>{throw Error('请选择本面板导出的个人规则 JSON。')};
  const record=v=>v&&typeof v==='object'&&!Array.isArray(v);
  function clean(v,schema){
   if(!record(v))fail();
   for(const [k,x] of Object.entries(v))
    if(!Object.hasOwn(schema,k)||typeof x!=='string'||x.length>256||/[\u0000-\u001f\ud800-\udfff]/u.test(x))fail();
   return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,x.trim()]));
  }
  if(data?.format!==format||data.verification!=='pending'||!record(data.rows))fail();
  const scope=clean(data.scope,scopeFields),source=clean(data.source,sourceFields),rows={};
  if(scopeError(scope)||!['official','personal'].includes(source.kind))fail();
  for(const [k,v] of Object.entries(data.rows)){
   if(!Object.hasOwn(roles,k))fail();
   rows[k]=clean(v,fields);
  }
  const entry={scope,source,rows,origin:clean({origin:data.origin},{origin:true}).origin};
  output(entry);
  return entry;
 }
 function el(tag,text){
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  return node;
 }
 function optionList(select,items,blank){
  if(blank)select.add(new Option(blank,''));
  for(const [key,label] of Object.entries(items))select.add(new Option(label,key));
 }
 function control(parent,name,label,value,choices,edit,blank=''){
  const wrap=el('label',label),field=el(choices?'select':'input');
  if(choices)optionList(field,choices,blank);
  else{field.maxLength=256;field.placeholder='未登记'}
  field.name=name;
  field.value=value||'';
  field.disabled=!edit;
  if(edit)field.addEventListener(choices?'change':'input',()=>edit(field.value));
  wrap.append(field);
  parent.append(wrap);
  return field;
 }
 const get=id=>dialog.querySelector('[data-ui="'+id+'"]');
 function message(text){get('message').textContent=text}
 function labelOf(entry){
  const s=entry.scope;
  return entry.example?entry.origin+' · 示例':[types[s.type],s.name,s.degree,s.major,s.stage,s.year+' 年'].filter(Boolean).join(' / ');
 }
 function selectEntry(entry){
  current=entry;
  role='body';
  const list=get('list');
  list.replaceChildren();
  entries.forEach((item,i)=>list.add(new Option((i+1)+' · '+labelOf(item),String(i))));
  list.value=String(entries.indexOf(entry));
  const archived=historical.get(entry),archive=get('archive');
  const checklist=get('checklist'),stageOnly=archived?.page.status==='unknown';
  checklist.hidden=!stageOnly;checklist.replaceChildren();
  archive.hidden=!archived;
  if(stageOnly){
   archive.textContent=archived.applicability+' 纸型、页边距与段落样式待核。保留原稿和原页设置。';
   const rows=el('ul');
   for(const item of [...archived.evidence,...archived.manual]){
    const line=el('li');
    const name=item.scope?item.role:roles[item.role];
    line.append(el('strong',name+' · '+item.section),el('div',item.scope||entry.rows[item.role].scope));
    rows.append(line);
   }
   checklist.append(el('h3','本阶段核对事项'),rows);
  }else if(archived){
   const p=archived.page;
   archive.textContent=archived.applicability+' '+p.paper+'，页边距上、下、左、右分别为 '+
    [p.top,p.bottom,p.left,p.right].join('、')+' mm，装订线 '+p.gutter+' mm，页眉 '+p.header+' mm，页脚 '+p.footer+
    ' mm。保留原页设置。需另核时请先复制为个人规则。';
  }
  get('scope').textContent=archived?labelOf(entry)+(stageOnly?' · 只读阶段核对':' · 只读历史参考'):entry.example?'通用示例 · 不对应特定学校或机构':labelOf(entry)+' · 个人待核 · 起点为'+entry.origin;
  get('new').hidden=true;
  get('library').hidden=false;
  const sources=get('sources');
  sources.parentElement.open=!entry.example&&entry.source.kind==='official';
  sources.replaceChildren();
  for(const [key,label] of Object.entries(sourceFields)){
   const choices=key==='kind'?(entry.example?kinds:{personal:kinds.personal,official:kinds.official}):null;
   control(sources,key,label,entry.source[key],choices,entry.example||archived?null:value=>{
    entry.source[key]=value;
    message('');
    refresh();
   });
  }
  get('export').disabled=!!entry.example;
  get('nav').replaceChildren();
  for(const [key,name] of Object.entries(roles)){
   const button=el('button');
   button.dataset.role=key;
   button.append(el('span',name),el('small'));
   button.onclick=()=>{role=key;renderRow();message('')};
   get('nav').append(button);
  }
  get('nav').scrollTop=0;
  renderRow();
  message('');
 }
 function renderRow(){
  const row=current.rows[role]||{},editor=get('fields');
  editor.replaceChildren();
  get('name').textContent=roles[role]+(recordOnly.has(role)?' · 仅登记':'');
  for(const [k,name] of Object.entries(fields)){
   const field=control(editor,k,name,row[k],options[k],current.example||historical.has(current)?null:value=>{
    current.rows[role]=row;
    row[k]=value;
    message('');
    refresh();
   },'未登记');
   if(k==='scope')field.placeholder='例如 仅限中文摘要';
   if(['line','size','indent','before','after'].includes(k))field.inputMode='decimal';
  }
  refresh();
 }
 function refresh(){
  const {styles,checks,errors,sourceMissing,unrecorded}=inspect(current);
  for(const btn of get('nav').children){
   const k=btn.dataset.role;
   btn.setAttribute('aria-pressed',String(role===k));
   btn.lastChild.textContent=checks[k].errors.length?'有误':recordOnly.has(k)?'仅登记':styles[k]?'可传递':'缺项';
  }
  get('sourceCheck').textContent=sourceMissing.length?'待补 · '+sourceMissing.join('、'):
   '来源仅作登记，未核验现行性或适用性。复制到新阶段需重新登记。';
  const {missing,errors:invalid}=checks[role];
  get('check').textContent=invalid.join('，')||(missing.length?'待补 · '+missing.join('、'):'基础参数已填写')+
   (unrecorded.includes(role)?' · 未登记西文字体':'');
  if(['references','referenceEntry','body'].includes(role))get('check').textContent+='。文献条目会被识别为正文，请单独核对。';
  const count=keys(styles).length,available=typeof globalThis.letterStyles?.open==='function';
  get('summary').textContent=(errors.length?errors[0]+'。 ':'')+count+' / '+(keys(roles).length-recordOnly.size)+
   ' 项可传递，另有 '+recordOnly.size+' 项仅登记。'+(available?'':'样式面板未接入。');
  get('send').disabled=historical.has(current)||!available||!count||errors.length>0;
 }
 function create(blank){
  const draft={type:'school'},box=get('identity');
  get('new').hidden=false;
  get('library').hidden=true;
  get('action').textContent=blank?'新建空白规则':'复制个人规则 · '+labelOf(current);
  box.replaceChildren();
  message('');
  for(const [k,name] of Object.entries(scopeFields)){
   const field=control(box,k,name,draft[k],k==='type'?types:null,v=>{
    draft[k]=v.trim();
    if(k==='type'){
     const degree=box.querySelector('[name=degree]');
     degree.disabled=v==='office';
     if(degree.disabled)degree.value=draft.degree='';
    }
   });
   if(k==='stage')field.placeholder='例如 初稿、送审、定稿';
   if(k==='year'){field.inputMode='numeric';field.placeholder='四位年份'}
  }
  get('confirm').onclick=()=>{
   const error=scopeError(draft);
   if(error)return message(error);
   const entry={scope:draft,origin:blank?'空白规则':current.origin,source:{kind:'personal'},rows:blank?{}:clone(current.rows)};
   for(const row of Object.values(entry.rows))delete row.scope;
   entries.push(entry);
   selectEntry(entry);
   get('sources').parentElement.open=true;
  };
  box.querySelector('[name=name]').focus();
 }
 async function restore(input){
  const file=input.files[0];
  input.value='';
  if(!file)return;
  const previous=current;
  try{
   if(file.size>512*1024)throw Error('规则文件超过 512 KB。');
   const entry=readPersonal(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())));
   entries.push(entry);
   if(dialog.open&&previous===current&&get('new').hidden)selectEntry(entry);
   else message('已添加个人规则，可在列表中选择。');
  }catch(e){message(e instanceof SyntaxError?'规则文件无法解析。':e.message)}
 }
 // The panel only understands letter-styles/1. Keep provenance, exemptions and
 // non-executable rows in the profile archive, never turn them into paragraph keys.
 function panelRule(entry,styles){
  const s=entry.scope;
  const base=entry.example?entry.base:s.type==='school'?'paper':'office';
  const label=entry.example?labelOf(entry):['待核',s.year,s.stage,s.name,s.degree,s.major].filter(Boolean).join(' · ');
  const name=label.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,48).replace(/[\ud800-\udbff]$/,'').trim();
  return {format:'letter-styles/1',name,base,profile:styles};
 }
 async function deliver(send){
  const entry=current;
  try{
   const payload=output(entry);
   if(send){
    if(historical.has(entry))return message('请复制为个人规则，核对当前专业要求并补齐字段。');
    const opened=await globalThis.letterStyles.open(panelRule(entry,payload.styles),payload.rows);
    if(opened===false)return message('样式面板已有编辑中的规则。请先完成或取消该规则。');
    if(entry===current&&get('new').hidden)dialog.close();
   }else{
    const {name,degree,major,stage,year}=entry.scope;
    const filename=[name,degree,major,stage,year].filter(Boolean).map(v=>Array.from(v).slice(0,10).join(''))
     .join('-').replace(/[\\/:*?"<>|]/g,'_')+'.profile.json';
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
    if(typeof download==='function')await (globalThis.saveWorkbenchCopy||download)(blob,filename);
    else{
     const a=el('a');
     a.href=URL.createObjectURL(blob);
     a.download=filename;
     dialog.append(a);
     a.click();
     a.remove();
     setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    }
   }
  }catch(e){if(entry===current)message(e.message||'操作未完成。')}
 }
 function init(){
  dialog=el('dialog');
  dialog.id='readingProfiles';
  dialog.setAttribute('aria-labelledby','readingProfilesTitle');
  dialog.innerHTML=`
   <div class="rp-bar"><h2 id="readingProfilesTitle">学校与机构规范</h2><button data-ui="close">关闭</button></div>
   <div data-ui="library">
    <div class="rp-bar"><select aria-label="规范档案" data-ui="list"></select>
     <button data-ui="blank">新建空白</button><button data-ui="copy">复制为个人规则</button>
     <button data-ui="load">导入个人规则</button><input type="file" hidden accept=".json" data-ui="file"></div>
    <strong data-ui="scope"></strong>
    <details><summary>来源登记与核对</summary><div class="rp-grid" data-ui="sources"></div></details>
    <p data-ui="sourceCheck"></p><p hidden data-ui="archive"></p>
    <section data-ui="checklist" hidden></section>
    <details data-ui="pending"><summary>院校来源待核 · 仅涉及提交材料</summary>
     <p>以下通知未核明专业适用范围和论文排版参数，不作为模板，不随所选规则传递。</p>
     <p>新疆大学物理科学与技术学院 · 2026 年 3 月 6 日 · 研究生图书馆提交<br>https://phy.xju.edu.cn/info/1027/1475.htm</p>
     <p>云南大学软件学院、人工智能学院 · 2026 年春季 · 硕士送审与定稿<br>https://www.sei.ynu.edu.cn/info/1057/2555.htm</p>
     <p>云南大学信息学院 · 2026 年上半年 · 博士、硕士送审与定稿<br>https://www.ise.ynu.edu.cn/page/133/?news_list_id=3</p>
    </details>
    <div class="rp-main">
     <div data-ui="nav" role="group" aria-label="文稿结构"></div>
     <div><h3 data-ui="name"></h3><div class="rp-grid" data-ui="fields"></div>
      <p data-ui="check" aria-live="polite"></p>
      <p>字号以半磅递增。空白保留原值。样式面板只接收完整段落样式。西文字体需在支持列表中。来源与适用范围随个人规则导出。</p>
     </div>
    </div>
    <div class="rp-bar"><p data-ui="summary"></p><button data-ui="export">导出个人规则</button>
     <button data-ui="send" class="primary">交给样式面板</button></div>
   </div>
   <div data-ui="new" hidden><h3 data-ui="action"></h3><p>各阶段独立存放，复制时不沿用来源和适用范围。学位或专业不限时请填“通用”。</p>
    <div class="rp-grid" data-ui="identity"></div>
    <div class="rp-bar"><button data-ui="cancel">取消</button><button class="primary" data-ui="confirm">建立个人规则</button></div>
   </div>
   <strong role="status" data-ui="message"></strong>
   <p>仅本次窗口保留。请导出个人规则以便下次导入。示例和个人规则均不能证明符合正式规范。</p>`;
  document.body.append(dialog);
  get('close').onclick=()=>dialog.close();
  get('list').onchange=e=>selectEntry(entries[Number(e.target.value)]);
  get('blank').onclick=()=>create(true);
  get('copy').onclick=()=>create(false);
  get('cancel').onclick=()=>{get('new').hidden=true;get('library').hidden=false;message('')};
  get('load').onclick=()=>get('file').click();
  get('file').onchange=e=>restore(e.target);
  get('send').onclick=()=>deliver(true);
  get('export').onclick=()=>deliver(false);
  if(globalThis.letterSmartFormat?.profile&&typeof wordReview!=='undefined')
   entries.push(...['paper','office','reference'].map(sample));
  else entries.push({example:true,origin:'空白 · 通用样式未加载',source:{kind:'example'},scope:{},rows:{}});
  for(const archive of [globalThis.letterAcademicLibrary,globalThis.letterAcademicSupplement,
   globalThis.letterAcademicYunnan,globalThis.letterAcademicNefu]){
   if(!archive)continue;
   for(const reference of archive.list()){
    const entry=readPersonal(archive.get(reference.id));
    historical.set(entry,reference);entries.push(entry);
   }
  }
  selectEntry(entries[0]);
 }
 function open(){
  if(!dialog)init();
  refresh();
  if(!dialog.open)dialog.showModal();
 }
 globalThis.letterProfiles=Object.freeze({open});
})();
