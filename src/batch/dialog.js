// Lazy, self-contained: entering this tool never modifies the open editor or starts auto-save.
;(()=>{
 'use strict';
 const C=letterBatchCatalog,R=letterBatchRender,F=letterBatchFlow,L=letterBatchLedger;
 const labels={create:'新增',update:'另存新版',blocked:'待核对',keep:'无变化',skip:'略过',issued:'已签发',archived:'已归档',manual:'人工改动'};
 // Translate only trusted captions. Row values, issues, filenames and mapping keys stay verbatim.
 const ui=(s,...args)=>globalThis.letterBatchLabel?.(s,...args)??s.replace(/\{(\d+)\}/g,(_,i)=>args[i]);
 const status=key=>Object.hasOwn(labels,key)?ui(labels[key]):'';
 const headings=(...names)=>names.map(s=>ui(s));
 const el=(tag,content)=>{
  const n=document.createElement(tag);
  if(content!==undefined)n.textContent=content;
  return n;
 };
 const action=(label,fn)=>{
  const b=el('button',label);
  b.type='button';b.addEventListener('click',fn);
  return b;
 };
 const option=(where,label,key)=>{
  const opt=el('option',label);opt.value=key;where.append(opt);
 };
 const grid=(parent,caption,headers)=>{
  const table=el('table');table.setAttribute('aria-label',caption);
  const h=table.createTHead().insertRow();
  for(const title of headers){const th=el('th',title);th.scope='col';h.append(th)}
  const body=table.createTBody();
  parent.append(table);
  return cells=>{
   const tr=body.insertRow();
   for(const value of cells){
    const c=tr.insertCell();
    if(value instanceof Node)c.append(value);else c.textContent=value??'';
   }
   return tr;
  };
 };
 async function download(blob,name){
  if(typeof saveWorkbenchCopy==='function')return saveWorkbenchCopy(blob,name);
  if(window.webkit?.messageHandlers?.fileStream)throw Error('本次未能确认保存。');
  const a=el('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;
  a.click();setTimeout(()=>URL.revokeObjectURL(url),45000);
 }
 let mounted;
 function open(){
  if(mounted?.open){mounted.focus();return}
  const box=document.getElementById('batchPanel').content.firstElementChild.cloneNode(true);
  const home=document.body.classList.contains('laHome')&&document.getElementById('documentRoot');
  (home||document.body).append(box);
  mounted=box;
  const x=id=>box.querySelector('#bx'+id);
  const hide=(key,v=true)=>{x(key).hidden=v};
  const say=(s,bad=false)=>{x('Notice').textContent=s;x('Notice').dataset.problem=String(bad)};
  const templates=C.list().slice(),pageSize=30;
  let awaitingPreset=null,pendingMapping=null;
  const personal=()=>x('Kind').value==='preset';
  const badges={same:'原件一致',changed:'文件已变化',renamed:'疑似改名',missing:'未提供',ambiguous:'无法唯一对应',
   unreadable:'无法读取',tooLarge:'文件过大',unsupported:'不支持的文件',unverifiable:'缺少可靠依据',unmatched:'未找到记录'};
  const badge=value=>ui(badges[value]||badges.unverifiable);
  let t,book,p,controller,locked=false,selectedPage=0,list=[],mode='fields',sequence=0;
  const invalid=msg=>{throw Error(msg)};
  async function save(blob,name,requested){
   const ok=await download(blob,name);
   if(ok===false)invalid(ui('本次未能确认保存。'));
   say(ok===true?ui('副本已保存并核对。'):ui(requested||'已请求下载，请核对文件。'));
  }
  function busy(on,stoppable){
   locked=on;
   for(const node of box.querySelectorAll('button:not(#bxStop), input, select')){
    if(on&&node.disabled===false){node.dataset.paused='';node.disabled=true}
    else if(!on&&node.hasAttribute('data-paused')){node.disabled=false;delete node.dataset.paused}
   }
   box.setAttribute('aria-busy',String(on));
   hide('Stop',!(on&&stoppable));
   if(!on)enabled();
  }
  function enabled(){
   const valid=!!t&&!t.blocked;
   x('Plan').disabled=!valid||!book||!!pendingMapping;
   x('MapSave').disabled=!!pendingMapping;
   x('Run').disabled=!p||!!p.finished||!x('Confirm').checked||!p.items.some(F.pending);
   for(const id of ['Book','Download','History'])x(id).disabled=!valid;
   x('Prior').disabled=selectedPage===0;
   x('Next').disabled=selectedPage*pageSize+pageSize>=list.length;
  }
  async function task(work,stoppable=false){
   if(locked)return;
   controller=new AbortController();busy(true,stoppable);
   try{await work(controller.signal)}
   catch(e){say(F.readable(e),e?.name!=='AbortError')}
   finally{busy(false,false);controller=null}
  }
  function stop(){controller?.abort()}
  x('Stop').onclick=stop;
  x('Close').onclick=()=>{if(!locked)box.close()};
  box.addEventListener('cancel',e=>{
   if(locked){e.preventDefault();if(!x('Stop').hidden)stop()}
   else if(!x('Picker').hidden){e.preventDefault();closeSearch(true)}
  });
  box.addEventListener('close',()=>{sequence++;box.remove();if(mounted===box)mounted=null});
  function clearDetails(){
   sequence++;x('Details').replaceChildren();hide('Details');
  }
  function clear(){
   discardMapping();hide('MapTools');
   selectedPage=0;p=null;list=[];mode='fields';
   x('Find').value='';x('Filter').value='';x('Confirm').checked=false;
   x('Audit').value='';x('AuditFilter').replaceChildren();hide('AuditFilter');hide('AuditRack');
   hide('Unmatched');x('Unmatched').querySelector('ol').replaceChildren();
   clearDetails();x('Scroll').replaceChildren();x('Deliver').replaceChildren();
   for(const name of ['Filters','Pages','Deliver','Report','Run','ConfirmBox','IgnoreBox','Back'])hide(name);
   hide('Plan',false);
  }
  function inputName(){
   // The file input is reset so the same path can be selected after an Excel edit.
   // Display only a successfully parsed source, never interpret or translate its name.
   for(const [id,draft] of [['InputName',false],['DraftName',true]]){
    const name=!!book?.localDraft===draft&&book?.inputName||'';
    x(id).textContent=name;hide(id,!name);
   }
  }
  function mapView(){
   inputName();
   clear();
   hide('MapTools',!book||!!book.localDraft);
   x('Heading').textContent=ui(book?'核对列与字段':'填写字段');
   if(!t||t.blocked){
    say(t?.blocked||ui(personal()?'先选择本软件导出的模板，核对文种后再确认。':'先选择 Word 模板，读取可填写的字段。'),!!t);enabled();return;
   }
   const headers=book?headings('模板字段','Excel 对应列','填写要求'):headings('字段','要求','填写说明');
   const line=grid(x('Scroll'),ui('模板对应关系'),headers);
   for(const f of t.fields){
    const detail=[f.help,f.choices?.length&&!f.choicesExplained?ui('可选 {0}',f.choices.join(ui('、'))):'',f.example?ui('示例 {0}',f.example):''].filter(Boolean).join('\n');
    if(!book){line([f.label,ui(f.required?'必填':'选填'),detail]);continue}
    const select=el('select');
    select.setAttribute('aria-label',ui('{0}对应列',f.label));
    option(select,ui('不导入'),-1);
    book.sheet.headers.forEach((h,i)=>option(select,(i+1)+' · '+(h||ui('无列名')),i));
    select.value=String(book.mapping[f.key]);
    select.onchange=()=>{discardMapping();book.mapping[f.key]=+select.value;x('Ignore').checked=false;checkMap();enabled()};
    line([f.label+(f.required?' *':''),select,detail]);
   }
   if(book)checkMap();
   else say(t.custom||t.preset?ui('共 {0} 个字段。请先下载填写表。',t.fields.length):catalogSummary());
   enabled();
  }
  function config(){
   const values={mask:x('Mask').value,ignore:x('Ignore').checked,revised:x('Revised').checked,complete:x('Complete').checked};
   if(t?.numbered&&!t.manualOnly&&x('Auto').checked)values.series={prefix:x('Prefix').value,start:+x('Start').value,width:+x('Width').value};
   return values;
  }
  function checkMap(){
   if(!book||!t)return;
   try{
    const ignored=F.fields({...t,series:config().series},book.sheet,book.mapping);
    hide('IgnoreBox',!ignored.length);
    const sheetName=book.localDraft?ui('自定义草稿'):book.sheet.name;
    say([ui('「{0}」共 {1} 条。',sheetName,book.sheet.rows.length),...book.warnings,
     ignored.length?ui('未对应列 {0}',ignored.join(ui('、'))):''].join(' '),!!ignored.length);
   }catch(e){hide('IgnoreBox');say(F.readable(e),true)}
  }
  function reset(template){
   book=null;t=template;x('Book').value='';x('Draft').value='';
   x('Ignore').checked=x('Revised').checked=x('Complete').checked=x('Auto').checked=false;
   x('Prefix').value=x('Start').value='';x('Width').value='3';x('Width').readOnly=t?.mode==='letter';
   x('Help').textContent=t?.help||ui('原文件仅供读取。');
   hide('Personal',!personal());
   hide('Local',x('Kind').value!=='custom');hide('RevisedBox',!(t?.custom||t?.preset));
   hide('SeriesPanel',!t?.numbered||!!t.manualOnly);hide('Series');x('Draft').closest('details').hidden=!t?.custom;
   mapView();
  }
  const groups=new Map();
  const catalogName=name=>globalThis.letterAppLocale?.templateName?.(name)||name;
  if(globalThis.letterRegional?.batchTemplates)option(x('Kind'),ui('地区与双语文书…'),'regional');
  option(x('Kind'),ui('使用自定义 Word 模板…'),'custom');
  option(x('Kind'),ui('使用「我的模板」版式…'),'preset');
  x('PresetPrompt').textContent=ui('选择 .模板.json 文件');
  x('UsePreset').textContent=ui('确认仅使用版式');
  x('AuditPrompt').textContent=ui('核对本机 Word 副本（可多选）');
  x('AuditFilter').setAttribute('aria-label',ui('筛选核对结果'));
  for(const item of templates){
   if(!groups.has(item.group)){const g=el('optgroup');g.label=item.group?catalogName(item.group):ui('其他');groups.set(item.group,g);x('Kind').append(g)}
   option(groups.get(item.group),catalogName(item.title)+(item.blocked?' · '+ui('需原表填写'):''),item.id);
  }
  function clearPreset(){
   awaitingPreset=null;hide('UsePreset');hide('PresetNote');x('PresetNote').textContent='';
  }
  // Materialise the same registered templates for browsing and search. Never
  // infer a selection from a query or read data from the current workbook.
  const mainCount=templates.length,mainAvailable=templates.filter(t=>!t.blocked).length;
  let regions;
  function catalogSummary(){
   if(regions)return ui('常用 {0} 个，地区与双语 {1} 个。支持批量出文 {2} 个。示范表和 EXAMPLE- 开头的记录均不生成。',
    mainCount,regions.length,mainAvailable+regions.filter(t=>!t.blocked).length);
   return globalThis.letterRegional?.batchTemplates?
    ui('常用模板可用 {0}/{1}。可另查地区与双语文书。示范表和 EXAMPLE- 开头的记录均不生成。',mainAvailable,mainCount):
    ui('共 {0} 个模板，{1} 个已接入批量字段。示范表和 EXAMPLE- 开头的记录均不生成。',mainCount,mainAvailable);
  }
  function regionalTemplates(){
   if(regions)return regions;
   if(!globalThis.letterRegional?.batchTemplates)return [];
   const update=!book&&t&&!t.custom&&!t.preset&&x('Notice').textContent===catalogSummary();
   const choices=globalThis.letterRegional.batchTemplates();
   if(!choices?.length)throw Error(ui('地区文书暂不可用。'));
   regions=choices;
   if(update)say(catalogSummary());
   return regions;
  }
  function listRegions(){
   const old=x('Kind').querySelector('option[value="regional"]');
   if(!old)return;
   const choices=regionalTemplates();
   const group=el('optgroup');group.label=ui('地区与双语文书');
   for(const item of choices)option(group,item.title+(item.blocked?' · '+ui('需原表填写'):''),item.id);
   templates.push(...choices);
   old.replaceWith(group);
  }
  const lookup=x('Lookup'),query=x('Query'),matches=x('Matches'),matchCount=x('Count');
  const fold=v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/gu,'').trim().toLowerCase();
  let index;
  function indexTemplates(){
   if(index)return index;
   const places=new Map(),items=new Map(templates.map(t=>[t.id,t]));
   for(const item of regionalTemplates())items.set(item.id,item);
   const locale=globalThis.letterLocale,tags=locale?.supported||[];
   const currentLanguage=globalThis.letterAppLocale?.get?.()?.ui||'zh-Hans-CN';
   const rows=[];
   function add(id,name,group,aliases,blocked=false){
    rows.push({id,name,group,blocked,caption:fold(name),haystack:fold([name,group,...aliases].join(' '))});
   }
   for(const key of ['custom','preset']){
    const name=x('Kind').querySelector('option[value="'+key+'"]').textContent;
    add(key,name,ui('我的模板'),[key,key==='custom'?'docx dotx Word 自定义 自訂':'模板 我的模板 範本']);
   }
   for(const item of items.values()){
    const regional=item.mode==='regional',code=item.group;
    const name=regional?item.title:catalogName(item.title);
    const key=regional?item.id.slice(7):item.title;
    let group=code?catalogName(code):ui('其他'),area=[];
    if(regional){
     group=ui('地区与双语文书');
     if(locale?.regionIds?.includes(code)){
      const source='region.'+code;
      if(!places.has(code))places.set(code,tags.map(tag=>locale.text(tag,source)));
      area=places.get(code);
      const translated=locale.text(currentLanguage,source);
      if(translated!==source)group=translated;
     }
    }
    add(item.id,name,group,[code,key,...area,...tags.map(lang=>locale.templateName(key,lang,''))],!!item.blocked);
   }
   index=rows;return rows;
  }
  function closeSearch(restore){
   hide('Picker');query.value='';matches.replaceChildren();matchCount.textContent='';
   lookup.setAttribute('aria-expanded','false');lookup.lastChild.textContent=ui('查找模板');
   if(restore)lookup.focus();
  }
  let selected='catalog/工作联系函';
  function changeTemplate(id){
   const kind=x('Kind');
   if(locked||!box.open){kind.value=selected;return false}
   if(id===selected){closeSearch(false);return true}
   if((book||awaitingPreset||t?.custom||t?.preset)&&!confirm(ui('切换模板后要重新选择数据文件。继续吗？'))){
    kind.value=selected;return false;
   }
   // Resolve a lazy region before clearing the current mapping. An unavailable
   // catalog must not throw away a user's import.
   if(id==='regional'||id.startsWith('region/')){
    try{
     listRegions();
     if(id==='regional')id=regions[0].id;
    }catch(e){kind.value=selected;say(F.readable(e),true);return false}
   }
   const item=templates.find(q=>q.id===id);
   if(!item&&id!=='custom'&&id!=='preset'){kind.value=selected;return false}
   selected=id;kind.value=id;
   if(!x('Picker').hidden)closeSearch(false);
   clearPreset();x('Preset').value='';x('Tag').value='';x('Doc').value='';
   reset(item);return true;
  }
  function choose(row){
   if(locked||!box.open)return;
   if(changeTemplate(row.id))x('Kind').focus();
  }
  function search(){
   if(locked||x('Picker').hidden)return;
   matches.replaceChildren();matchCount.textContent='';
   const q=fold(query.value);
   if(!q)return;
   const tokens=q.split(/\s+/u);
   let hits;
   try{hits=indexTemplates().filter(row=>tokens.every(token=>row.haystack.includes(token)))}
   catch(e){matchCount.textContent=ui('地区文书暂不可用。');return}
   const score=row=>row.caption===q?2:row.caption.startsWith(q)?1:0;
   hits.sort((a,b)=>score(b)-score(a));
   matchCount.textContent=hits.length?ui('找到 {0} 个模板',hits.length):ui('未找到模板，请换个关键词。');
   const fragment=document.createDocumentFragment();
   for(const row of hits){
    const b=action(row.name,()=>choose(row));
    b.dataset.template=row.id;
    b.append(el('small',row.group+(row.blocked?' · '+ui('需原表填写'):'')));
    if(x('Kind').value===row.id)b.setAttribute('aria-current','true');
    fragment.append(b);
   }
   matches.append(fragment);matches.scrollTop=0;
  }
  const glass=document.createElementNS('http://www.w3.org/2000/svg','svg');
  glass.setAttribute('viewBox','0 0 24 24');glass.setAttribute('aria-hidden','true');
  const path=document.createElementNS(glass.namespaceURI,'path');
  path.setAttribute('d','M17.5 10.2a7.3 7.3 0 1 1-14.6 0 7.3 7.3 0 1 1 14.6 0Zm-2.1 5.2L21 21');
  path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');
  path.setAttribute('stroke-width','2');path.setAttribute('stroke-linecap','round');
  glass.append(path);lookup.append(glass,el('span',ui('查找模板')));
  query.placeholder=ui('文种、模板名或地区');query.setAttribute('aria-label',query.placeholder);
  lookup.onclick=()=>{
   if(!x('Picker').hidden){closeSearch(true);return}
   hide('Picker',false);lookup.setAttribute('aria-expanded','true');
   lookup.lastChild.textContent=ui('收起查找');query.focus();
  };
  query.oninput=e=>{if(!e.isComposing)search()};
  // Some input methods commit without a subsequent non-composing input.
  query.addEventListener('compositionend',search);
  x('Picker').onkeydown=e=>{
   if(e.isComposing||e.keyCode===229||locked)return;
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeSearch(true);return}
   if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
   const target=e.target===query?(e.key==='ArrowDown'?matches.firstElementChild:null):
    e.key==='ArrowDown'?e.target.nextElementSibling:e.target.previousElementSibling||query;
   if(target){e.preventDefault();target.focus()}
  };
  x('Kind').onchange=()=>changeTemplate(x('Kind').value);
  x('Preset').onchange=()=>task(async()=>{
   clearPreset();reset(null);
   const file=x('Preset').files[0];if(!file||!personal())return;
   const draft=await letterBatchPreset.importFile(file);
   awaitingPreset=draft;
   x('PresetNote').textContent=draft.presetLabel+' · '+catalogName(draft.title)+'\n'+ui(draft.presetNote);
   hide('PresetNote',false);hide('UsePreset',false);say(ui('请确认模板的文种和用途。'));
  });
  x('UsePreset').onclick=()=>{
   if(locked||!awaitingPreset||!personal())return;
   const next=awaitingPreset;awaitingPreset=null;hide('UsePreset');reset(next);
  };
  x('Doc').onchange=x('Tag').oninput=()=>reset(null);
  x('ReadDoc').onclick=()=>task(async()=>{
   reset(await R.custom(x('Doc').files[0],x('Tag').value));
  });
  x('Download').onclick=()=>task(async()=>{
   const file=await letterBatchWorkbook.create(t);
   await save(file,R.safeName(t.presetLabel||t.title)+'-填写表.xlsx',
    '已生成填写表。请在「数据」工作表填入记录，每项用独立文本 ID。');
  });
  // Import the local header correspondence as a proposal. No cell data,
  // record IDs, missing-column waivers or number counters are transferred.
  function discardMapping(){
   pendingMapping=null;hide('MapReview');x('MapDiff').replaceChildren();
  }
  const mappedTemplate=()=>F.configure(t,config());
  for(const [id,label] of Object.entries({Summary:'复用列对应关系',Save:'导出列对应方案',Open:'读取列对应方案',
   Title:'核对表头和字段',Cancel:'取消',Use:'应用列对应关系',
   Note:'只保存所选表头与模板字段，不保存数据行、编号或确认状态。'}))x('Map'+id).textContent=ui(label);
  x('MapSave').onclick=()=>task(async()=>{
   if(!book||book.localDraft||mode!=='fields'||pendingMapping)return;
   const plan=letterBatchMapping.capture(mappedTemplate(),book.sheet.headers,book.mapping);
   const file=new Blob([JSON.stringify(plan)],{type:'application/json'});
   if(file.size>512*1024)invalid(ui('列对应文件无法读取。'));
   await save(file,'Excel-'+R.safeName(t.title)+'-列对应.json');
  });
  x('MapOpen').onclick=()=>{if(!locked)x('MapFile').click()};
  x('MapFile').onchange=()=>task(async()=>{
   const file=x('MapFile').files[0];x('MapFile').value='';
   if(!file||!book||book.localDraft||mode!=='fields')return;
   discardMapping();
   let plan;
   try{
    if(!/\.json$/i.test(file.name)||!file.size||file.size>512*1024)throw Error();
    plan=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
   }catch{invalid(ui('列对应文件无法读取。'))}
   const headers=book.sheet.headers,next=letterBatchMapping.restore(mappedTemplate(),headers,plan);
   const line=grid(x('MapDiff'),ui('核对表头和字段'),headings('模板字段','当前对应','方案对应'));
   const label=i=>i>=0?(i+1)+' · '+headers[i]:ui('不使用');
   for(const f of t.fields)line([f.label,label(book.mapping[f.key]),label(next[f.key])]);
   pendingMapping=plan;hide('MapReview',false);
   say(ui('请先确认列对应关系。'));
  });
  x('MapCancel').onclick=()=>{if(!locked){discardMapping();checkMap();enabled()}};
  x('MapUse').onclick=()=>task(async()=>{
   if(!pendingMapping||!book||mode!=='fields')return;
   book.mapping=letterBatchMapping.restore(mappedTemplate(),book.sheet.headers,pendingMapping);
   x('Ignore').checked=x('Complete').checked=x('Revised').checked=false;
   mapView();
  });
  x('Book').onchange=()=>task(async()=>{
   const file=x('Book').files[0];if(!file)return;
   book=null;mapView();x('Ignore').checked=false;
   x('Book').value='';x('Draft').value='';
   say(ui('正在读取表格，不运行公式…'));
   book={...await F.read(t,file),inputName:file.name};mapView();
  });
  x('Draft').onchange=()=>task(async()=>{
   const file=x('Draft').files[0];if(!file)return;
   x('Draft').value='';book=null;mapView();
   if(!t?.custom||file.size>16*1024*1024)invalid(ui('请先选择原 Word 模板和对应的填表草稿。'));
   const draft=JSON.parse(await file.text());
   if(draft?.format!=='letter-batch/custom-v1'||draft.templateId!==t.id||draft.version!==t.version||
       !draft.values||draft.values.recordId!==draft.recordId||!t.fields.every(f=>typeof draft.values[f.key]==='string'))
    invalid(ui('草稿与当前 Word 模板不匹配。'));
   const headers=t.fields.map(f=>f.label),cells=t.fields.map(f=>draft.values[f.key]);
   book={localDraft:true,inputName:file.name,sheet:{name:'自定义草稿',rows:[{line:1,cells,issues:[]}],headers},warnings:[],mapping:F.autoMap(t,headers)};
   mapView();
  });
  function setting(){
   if(pendingMapping){discardMapping();enabled()}
   hide('Series',!x('Auto').checked);
   if(mode!=='fields')mapView();else checkMap();
  }
  for(const key of ['Prefix','Start','Width','Mask'])x(key).oninput=setting;
  for(const key of ['Auto','Complete','Revised','Ignore'])x(key).onchange=setting;
  x('Back').onclick=mapView;
  function info(entry){
   const head=F.deliverable(entry);
   if(entry.failure)return ui('生成失败');
   if(head?.manual)return status('manual');
   if(head&&head.state!=='draft')return status(head.state)||ui('受保护');
   if(entry.head||mode==='history'&&head)return ui('已保存 v{0}',head.version);
   return status(entry.action);
  }
  const shownNumber=e=>t.mode==='Contract'?(e.values?.contractNo||e.previous?.contractNo||''):e.docNo;
  function paint(){
   clearDetails();x('Scroll').replaceChildren();
   const line=grid(x('Scroll'),ui('逐行核验'),headings('行','记录 ID','处理',t.mode==='Contract'?'合同编号':'文号','核对信息','操作'));
   const start=selectedPage*pageSize;
   for(const e of list.slice(start,start+pageSize)){
    const comment=e.failure||e.issues.join(' ')||e.head?.filename||
     (e.reason==='example'?ui('示范记录'):e.reason==='empty'?ui('空行'):e.previous?.filename||'');
    const button=e.action==='skip'?'':action(ui('查看'),()=>task(()=>details(e)));
    const state=e.audit?badge(e.audit.status):info(e);
    const note=e.audit?(e.audit.status==='renamed'?comment+' → '+e.audit.filename:comment)+'\n'+info(e):comment;
    const row=line([e.line,e.id,state,shownNumber(e)||'—',note,button]);
    if(e.audit)row.dataset.audit=e.audit.status;
    row.dataset.state=e.failure||e.audit&&e.audit.status!=='same'?'blocked':e.action;
   }
   if(!list.length)line(['',ui('没有匹配记录'),'','','','']);
   x('Scroll').scrollTop=0;hide('Pages',list.length<=pageSize);
   x('PageText').textContent=(start+1)+'–'+Math.min(start+pageSize,list.length)+' / '+list.length;
   enabled();
  }
  function filter(){
   const term=x('Find').value.trim().toLowerCase(),filter=x('Filter').value;
   const audited=mode==='history'?x('AuditFilter').value:'';
   list=p.items.filter(e=>(!audited||e.audit?.status===audited)&&(mode==='history'||!filter||filter===e.action||filter==='failed'&&e.failure)&&
    (!term||(e.id+' '+shownNumber(e)).toLowerCase().includes(term)));
   selectedPage=0;paint();
  }
  x('Find').oninput=x('Filter').onchange=filter;
  x('Prior').onclick=()=>{selectedPage--;paint()};
  x('Next').onclick=()=>{selectedPage++;paint()};
  async function report(){
   await save(new Blob([JSON.stringify(F.report(p),null,2)],{type:'application/json'}),R.safeName(t.title)+'-本批清单.json');
  }
  x('Report').onclick=()=>task(report);
  function recover(head,revision){
   return task(async signal=>{
    const version=revision?Number(revision.value):head.version;
    say(ui('逐份核对并打包中…'));
    const {zip,filename}=await F.recover(t,head,version,signal);
    if(signal.aborted)throw new DOMException('已停止打包。','AbortError');
    hide('Stop');
    await save(zip,filename,'文件包已生成。请核对下载结果及包内清单。');
   },true);
  }
  async function details(row){
   const panel=x('Details');clearDetails();hide('Details',false);
   panel.append(el('strong',row.id+'　'+info(row)),action(ui('收起'),clearDetails));
   const head=F.deliverable(row)||row.previous;
   if(head){
    // Each version is verified independently. A damaged current copy must
    // neither hide older versions nor grant access to unchecked current data.
    let file,failure;
    try{file=await L.files(head)}catch(error){failure=error}
    if(file)panel.append(action(ui('取回 v{0} 文件包',head.version),()=>recover(head)),
     action(ui('取回 v{0} Word',head.version),()=>task(()=>save(file.docx,head.filename))),
     action(ui('下载草稿'),()=>task(()=>save(file.draft,head.filename.slice(0,-5)+(t.mode==='regional'?'.region.json':'.草稿.json')))));
    if(head.version>1){
     const versions=el('select');
     versions.setAttribute('aria-label',ui('历史版本'));
     for(let n=head.version-1;n>0;n--)option(versions,'v'+n,n);
     panel.append(versions,action(ui('取回所选版本文件包'),()=>recover(head,versions)),
      action(ui('取回历史版本'),()=>task(async()=>{
      const prior=await L.revision(head,+versions.value);
      await save(prior.docx,prior.filename);
     })));
    }
    if(!file)throw failure;
    panel.append(el('p',ui('每个文件包只含该版本的 Word、草稿和清单，沿用原号。')));
    if(mode==='history'&&head.state==='draft'&&!head.manual){
     const marker=el('select');marker.setAttribute('aria-label',ui('设置只读保护'));
     for(const key of ['manual','issued','archived'])option(marker,status(key),key);
     panel.append(marker,action(ui('设置保护'),()=>task(async()=>{
      if(!confirm(ui('将此记录标为「{0}」并停止自动更新。此标记只在本机生效，不能撤回。确认继续？',status(marker.value))))return;
      await L.guard(head,marker.value);await history();
     })));
     const local=el('input');local.type='file';local.accept='.docx';
     const lab=el('label',ui('比对外部 Word 副本，识别人工修改'));lab.append(local);panel.append(lab);
     local.onchange=()=>task(async()=>{
      const selected=local.files[0];if(!selected)return;
      if(selected.size>120*1024*1024)invalid(ui('请提供对应的 Word 副本。'));
      if(await R.fingerprint(selected)===head.sha){say(ui('外部副本与这份 Word 完全一致。'));return}
      say(ui('两份 Word 字节不同。请核实是否修改，并设置人工改动保护。'),true);
      if(confirm(ui('外部副本有变化。确认将这一条标为人工改动，停止自动更新？'))){
       await L.guard(head,'manual');await history();
      }
     });
    }
    if(mode==='history'){
     const lines=grid(panel,ui('本机草稿内容'),headings('字段','当前值'));
     if(t.custom){
      for(const r of letterBatchCustomDiff.history(t,file))lines([r.label,r.value]);
     }else for(const f of t.fields)lines([f.label,file.values?.[f.key]]);
     return;
    }
   }
   const diffs=await F.difference(t,row);
   const insert=grid(panel,ui('字段变化'),headings('字段','原内容','导入内容'));
   for(const d of diffs)insert([d.label,d.old,d.value]);
   if(!diffs.length)insert([ui('无内容变化'),'','']);
   if(F.pending(row)&&!p.finished){
    panel.append(action(ui('预览 Word 文字'),()=>task(async()=>{
     const file=await R.render(t,row,(row.previous?.version||0)+1,p.mask,p.items.indexOf(row)+1);
     panel.append(el('pre',file.preview));
    })));
   }
  }
  function present(historyMode=false){
   discardMapping();hide('MapTools');
   mode=historyMode?'history':'plan';
   hide('AuditRack',!historyMode||!p.items.length);
   x('Filter').closest('label').hidden=historyMode;
   x('Heading').textContent=ui(historyMode?'本机版本':'逐行核对');
   hide('Back',false);x('Back').textContent=ui(book?'修改对应关系':'返回字段');
   hide('Filters',false);hide('IgnoreBox');hide('Plan');hide('Report',historyMode);
   x('Confirm').checked=false;filter();
   const count=key=>p.items.filter(i=>i.action===key).length;
   const ready=count('create')+count('update');
   hide('ConfirmBox',!ready||!!p.finished);hide('Run',!ready||!!p.finished);
   x('Run').textContent=ui('确认生成 {0} 份',ready);
   if(historyMode){
    say(ui('本模板已有 {0} 条记录。可取回历史版本，也可把外部人工改动、签发或归档的文稿标为受保护。',p.items.length));
    return;
   }
   if(p.finished)say(ui('本次保存 {0} 份，失败 {1} 份。{2}',p.finished.completed,p.finished.failures,
    ui(p.finished.stopped?'已停止，未提交部分可重新比对。':'重新比对只补未完成的记录。')),!!p.finished.failures);
   else say(['create','update','keep','blocked','skip'].map(key=>status(key)+' '+count(key)).join('　')+
    (p.missing.length?'　'+ui('缺少 {0} 条旧记录，不会删除。',p.missing.length):'')+
    (ready?'　'+ui('确认前请先核号，外部手工修改需在本机版本标记。'):''),!!count('blocked'));
   const d=x('Deliver');
   d.replaceChildren();hide('Deliver',false);
   if(p.missing.length){
    const omitted=el('details');omitted.append(el('summary',ui('缺少的旧记录 ID（保留）')),el('p',p.missing.map(x=>x.id).join(ui('、'))));d.append(omitted);
   }
   const groups=F.chunks(p,p.items.every(i=>!i.head)&&!p.items.some(F.pending));
   groups.forEach((heads,i)=>d.append(action(groups.length>1?ui('下载 第 {0} 包 · {1} 份 ZIP',i+1,heads.length):ui('下载 {0} 份 ZIP',heads.length),()=>task(async signal=>{
    say(ui('逐份核对并打包中…'));
    const zip=await F.bundle(p,heads,signal);
    if(signal.aborted)throw new DOMException('已停止打包。','AbortError');
    hide('Stop');
    await save(zip,R.safeName(t.title)+'-文稿-'+(i+1)+'-'+p.stamp.slice(0,8)+'.zip',
     '文件包已生成。请核对下载结果及包内清单。');
   },true))));
   if(p.finished)d.append(action(ui('重新比对'),()=>task(plan)));
   hide('Deliver',!d.childElementCount);
  }
  async function history(){
   clear();
   const {previous}=await L.snapshot(t);
   const items=previous.sort((a,b)=>b.at-a.at).map((h,i)=>({id:h.id,action:'keep',line:i+1,docNo:h.docNo,previous:h,issues:[]}));
   p={items,missing:[]};present(true);
  }
  x('History').onclick=()=>task(history);
  x('AuditFilter').onchange=filter;
  x('Audit').onchange=()=>task(async signal=>{
   const files=Array.from(x('Audit').files);
   if(mode!=='history'||!files.length)return;
   clearDetails();
   // Reset any prior comparison before starting; cancellation cannot leave stale badges.
   for(const item of p.items)delete item.audit;
   hide('Unmatched');hide('AuditFilter');x('AuditFilter').replaceChildren();filter();
   const ol=x('Unmatched').querySelector('ol');ol.replaceChildren();
   const result=await letterBatchExternalAudit.scan(t,p.items.map(i=>i.previous),files,{signal,
    progress:({completed,total})=>{if(completed===1||!(completed%10))say(ui('正在核对 {0} / {1}',completed,total))}
   });
   const {previous}=await L.snapshot(t);
   if(signal.aborted)throw new DOMException('已取消核对。','AbortError');
   const latest=new Map(previous.map(h=>[h.id,h]));
   if(latest.size!==p.items.length||p.items.some(({previous:h})=>{
    const now=latest.get(h.id);return !now||now.token!==h.token||now.version!==h.version||now.sha!==h.sha||now.state!==h.state||now.manual!==h.manual
   })){
    await history();invalid(ui('本机记录已变化，请重新选择文件核对。'));
   }
   const counts=new Map();
   result.items.forEach((r,i)=>{
    p.items[i].audit=r;
    counts.set(r.status,1+(counts.get(r.status)||0));
   });
   option(x('AuditFilter'),ui('全部核对结果'),'');
   for(const [key,count] of counts)option(x('AuditFilter'),badge(key)+' · '+count,key);
   hide('AuditFilter',false);filter();
   const loose=result.unmatched;
   if(loose.length){
    const panel=x('Unmatched');panel.open=false;
    panel.querySelector('summary').textContent=ui('未按原文件名对应的副本 {0} 份',loose.length);
    // Large selections stay out of the DOM until requested.
    let until=0;
    const more=action(ui('显示更多'),()=>{
     more.remove();
     const end=Math.min(until+40,loose.length);
     for(;until<end;until++)ol.append(el('li',badge(loose[until].status)+' · '+loose[until].filename));
     if(until<loose.length)ol.append(more);
    });
    more.click();hide('Unmatched',false);
   }
   say(ui('一致 {0} · 文件变化 {1} · 其他 {2}',counts.get('same')||0,counts.get('changed')||0,
    p.items.length-(counts.get('same')||0)-(counts.get('changed')||0))+'　'+
    ui('仅核对本次选择的文件。差异也可能来自另存。核实后可在「查看」中标记保护，原文件不受影响。'));
  },true);
  async function plan(){
   say(ui('读取本机编号与历史记录…'));
   const result=await F.plan(t,book.sheet,book.mapping,config());
   p=result;present();
  }
  x('Plan').onclick=()=>task(plan);
  x('Confirm').onchange=enabled;
  x('Run').onclick=()=>task(async signal=>{
   if(!x('Confirm').checked)return;
   const id=++sequence;
   const progress=({completed,failures,total})=>{
    if(sequence===id)say(ui('已处理 {0} / {1}　已保存 {2}　失败 {3}',completed+failures,total,completed,failures));
   };
   await F.run(p,{signal,progress});present();
  },true);
  x('Kind').value=selected;
  reset(templates.find(item=>item.id===x('Kind').value));
  box.showModal();
 }
 globalThis.letterBatchUI=Object.freeze({open});
})();
