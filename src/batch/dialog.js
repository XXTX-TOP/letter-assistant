// Lazy, self-contained: entering this tool never modifies the open editor or starts auto-save.
;(()=>{
 'use strict';
 const C=letterBatchCatalog,R=letterBatchRender,F=letterBatchFlow,L=letterBatchLedger;
 const labels={create:'新增',update:'另存新版',blocked:'待核对',keep:'无变化',skip:'略过',issued:'已签发',archived:'已归档',manual:'人工改动'};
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
 function download(blob,name){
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
  const templates=C.list(),pageSize=30;
  let t,book,p,controller,locked=false,selectedPage=0,list=[],mode='fields',sequence=0;
  const invalid=msg=>{throw Error(msg)};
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
   x('Plan').disabled=!valid||!book;
   x('Run').disabled=!p||!!p.finished||!x('Confirm').checked||!p.items.some(F.pending);
   for(const id of ['Book','Download','History'])x(id).disabled=!valid;
   x('Prior').disabled=selectedPage===0;
   x('Next').disabled=selectedPage*pageSize+pageSize>=list.length;
  }
  async function task(work,stoppable=false){
   if(locked)return;
   controller=new AbortController();busy(true,stoppable);
   try{await work(controller.signal)}
   catch(e){say(F.readable(e),true)}
   finally{busy(false,false);controller=null}
  }
  function stop(){controller?.abort()}
  x('Stop').onclick=stop;
  x('Close').onclick=()=>{if(!locked)box.close()};
  box.addEventListener('cancel',e=>{if(locked){e.preventDefault();if(!x('Stop').hidden)stop()}});
  box.addEventListener('close',()=>{sequence++;box.remove();if(mounted===box)mounted=null});
  function clearDetails(){
   sequence++;x('Details').replaceChildren();hide('Details');
  }
  function clear(){
   selectedPage=0;p=null;list=[];mode='fields';
   x('Find').value='';x('Filter').value='';x('Confirm').checked=false;
   clearDetails();x('Scroll').replaceChildren();x('Deliver').replaceChildren();
   for(const name of ['Filters','Pages','Deliver','Report','Run','ConfirmBox','IgnoreBox','Back'])hide(name);
   hide('Plan',false);
  }
  function mapView(){
   clear();
   x('Heading').textContent=book?'核对列与字段':'填写字段';
   if(!t||t.blocked){
    say(t?.blocked||'先选择 Word 模板，读取可填写的字段。',!!t);enabled();return;
   }
   const headers=book?['模板字段','Excel 对应列','填写要求']:['字段','要求','填写说明'];
   const line=grid(x('Scroll'),'模板对应关系',headers);
   for(const f of t.fields){
    const detail=[f.help,f.choices?.length?'可选 '+f.choices.join('、'):'',f.example?'示例 '+f.example:''].filter(Boolean).join('\n');
    if(!book){line([f.label,f.required?'必填':'选填',detail]);continue}
    const select=el('select');
    select.setAttribute('aria-label',f.label+'对应列');
    option(select,'不导入',-1);
    book.sheet.headers.forEach((h,i)=>option(select,(i+1)+' · '+(h||'无列名'),i));
    select.value=String(book.mapping[f.key]);
    select.onchange=()=>{book.mapping[f.key]=+select.value;x('Ignore').checked=false;checkMap()};
    line([f.label+(f.required?' *':''),select,detail]);
   }
   const info=templates.filter(row=>!row.blocked).length;
   if(book)checkMap();
   else say(t.custom?'共 '+t.fields.length+' 个字段。请先下载填写表。':
     '共 '+templates.length+' 个文种，'+info+' 个已接入批量字段。示范表和 EXAMPLE- 开头的记录均不生成。');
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
    say(['「'+book.sheet.name+'」共 '+book.sheet.rows.length+' 条。',...book.warnings,ignored.length?'未对应列 '+ignored.join('、'):''].join(' '),!!ignored.length);
   }catch(e){hide('IgnoreBox');say(F.readable(e),true)}
  }
  function reset(template){
   book=null;t=template;x('Book').value='';x('Draft').value='';
   x('Ignore').checked=x('Revised').checked=x('Complete').checked=x('Auto').checked=false;
   x('Prefix').value=x('Start').value='';x('Width').value='3';x('Width').readOnly=t?.mode==='letter';
   x('Help').textContent=t?.help||'原文件仅供读取。';
   hide('Local',x('Kind').value!=='custom');hide('RevisedBox',!t?.custom);
   hide('SeriesPanel',!t?.numbered||!!t.manualOnly);hide('Series');x('Draft').closest('details').hidden=!t?.custom;
   mapView();
  }
  const groups=new Map();
  option(x('Kind'),'使用自定义 Word 模板…','custom');
  for(const item of templates){
   if(!groups.has(item.group)){const g=el('optgroup');g.label=item.group||'其他';groups.set(item.group,g);x('Kind').append(g)}
   option(groups.get(item.group),item.title+(item.blocked?' · 需原表填写':''),item.id);
  }
  x('Kind').onchange=()=>{x('Tag').value='';x('Doc').value='';reset(templates.find(q=>q.id===x('Kind').value))};
  x('Doc').onchange=x('Tag').oninput=()=>reset(null);
  x('ReadDoc').onclick=()=>task(async()=>{
   reset(await R.custom(x('Doc').files[0],x('Tag').value));
  });
  x('Download').onclick=()=>task(async()=>{
   const file=await letterBatchWorkbook.create(t);
   download(file,R.safeName(t.title)+'-填写表.xlsx');
   say('已生成填写表。请在「数据」工作表填入记录，每项用独立文本 ID。');
  });
  x('Book').onchange=()=>task(async()=>{
   const file=x('Book').files[0];if(!file)return;
   book=null;mapView();x('Ignore').checked=false;
   x('Book').value='';x('Draft').value='';
   say('正在读取表格，不运行公式…');
   book=await F.read(t,file);mapView();
  });
  x('Draft').onchange=()=>task(async()=>{
   const file=x('Draft').files[0];if(!file)return;
   x('Draft').value='';book=null;mapView();
   if(!t?.custom||file.size>16*1024*1024)invalid('请先选择原 Word 模板和对应的填表草稿。');
   const draft=JSON.parse(await file.text());
   if(draft?.format!=='letter-batch/custom-v1'||draft.templateId!==t.id||draft.version!==t.version||
       !draft.values||draft.values.recordId!==draft.recordId||!t.fields.every(f=>typeof draft.values[f.key]==='string'))
    invalid('草稿与当前 Word 模板不匹配。');
   const headers=t.fields.map(f=>f.label),cells=t.fields.map(f=>draft.values[f.key]);
   book={sheet:{name:'自定义草稿',rows:[{line:1,cells,issues:[]}],headers},warnings:[],mapping:F.autoMap(t,headers)};
   mapView();
  });
  function setting(){
   hide('Series',!x('Auto').checked);
   if(mode!=='fields')mapView();else checkMap();
  }
  for(const key of ['Prefix','Start','Width','Mask'])x(key).oninput=setting;
  for(const key of ['Auto','Complete','Revised','Ignore'])x(key).onchange=setting;
  x('Back').onclick=mapView;
  function info(entry){
   const head=F.deliverable(entry);
   if(entry.failure)return '生成失败';
   if(head?.manual)return labels.manual;
   if(head&&head.state!=='draft')return labels[head.state]||'受保护';
   if(entry.head)return '已保存 v'+head.version;
   return labels[entry.action];
  }
  function paint(){
   clearDetails();x('Scroll').replaceChildren();
   const line=grid(x('Scroll'),'逐行核验',['行','记录 ID','处理','文号','核对信息','操作']);
   const start=selectedPage*pageSize;
   for(const e of list.slice(start,start+pageSize)){
    const comment=e.failure||e.issues.join(' ')||e.head?.filename||
     (e.reason==='example'?'示范记录':e.reason==='empty'?'空行':e.previous?.filename||'');
    const button=e.action==='skip'?'':action('查看',()=>task(()=>details(e)));
    const row=line([e.line,e.id,info(e),e.docNo||'—',comment,button]);
    row.dataset.state=e.failure?'blocked':e.action;
   }
   if(!list.length)line(['','没有匹配记录','','','','']);
   x('Scroll').scrollTop=0;hide('Pages',list.length<=pageSize);
   x('PageText').textContent=(start+1)+'–'+Math.min(start+pageSize,list.length)+' / '+list.length;
   enabled();
  }
  function filter(){
   const term=x('Find').value.trim().toLowerCase(),filter=x('Filter').value;
   list=p.items.filter(e=>(!filter||filter===e.action||filter==='failed'&&e.failure)&&
    (!term||(e.id+' '+e.docNo).toLowerCase().includes(term)));
   selectedPage=0;paint();
  }
  x('Find').oninput=x('Filter').onchange=filter;
  x('Prior').onclick=()=>{selectedPage--;paint()};
  x('Next').onclick=()=>{selectedPage++;paint()};
  function report(){
   download(new Blob([JSON.stringify(F.report(p),null,2)],{type:'application/json'}),R.safeName(t.title)+'-本批清单.json');
  }
  x('Report').onclick=report;
  async function details(row){
   const panel=x('Details');clearDetails();hide('Details',false);
   panel.append(el('strong',row.id+'　'+info(row)),action('收起',clearDetails));
   const head=F.deliverable(row)||row.previous;
   if(head){
    const file=await L.files(head);
    panel.append(action('取回 v'+head.version+' Word',()=>download(file.docx,head.filename)),
     action('下载草稿',()=>download(file.draft,head.filename.slice(0,-5)+'.草稿.json')));
    if(head.version>1){
     const versions=el('select');
     versions.setAttribute('aria-label','历史版本');
     for(let n=head.version-1;n>0;n--)option(versions,'v'+n,n);
     panel.append(versions,action('取回历史版本',()=>task(async()=>{
      const prior=await L.revision(head,+versions.value);
      download(prior.docx,prior.filename);
     })));
    }
    if(mode==='history'&&head.state==='draft'&&!head.manual){
     const marker=el('select');marker.setAttribute('aria-label','设置只读保护');
     for(const key of ['manual','issued','archived'])option(marker,labels[key],key);
     panel.append(marker,action('设置保护',()=>task(async()=>{
      if(!confirm('将此记录标为「'+labels[marker.value]+'」并停止自动更新。此标记只在本机生效，不能撤回。确认继续？'))return;
      await L.guard(head,marker.value);await history();
     })));
     const local=el('input');local.type='file';local.accept='.docx';
     const lab=el('label','比对外部 Word 副本，识别人工修改');lab.append(local);panel.append(lab);
     local.onchange=()=>task(async()=>{
      const selected=local.files[0];if(!selected)return;
      if(selected.size>120*1024*1024)invalid('请提供对应的 Word 副本。');
      if(await R.fingerprint(selected)===head.sha){say('外部副本与这份 Word 完全一致。');return}
      say('两份 Word 字节不同。请核实是否修改，并设置人工改动保护。',true);
      if(confirm('外部副本有变化。确认将这一条标为人工改动，停止自动更新？')){
       await L.guard(head,'manual');await history();
      }
     });
    }
    if(mode==='history'){
     const lines=grid(panel,'本机草稿内容',['字段','当前值']);
     for(const f of t.fields)lines([f.label,file.values?.[f.key]]);
     return;
    }
   }
   const diffs=await F.difference(t,row);
   const insert=grid(panel,'字段变化',['字段','原内容','导入内容']);
   for(const d of diffs)insert([d.label,d.old,d.value]);
   if(!diffs.length)insert(['无内容变化','','']);
   if(F.pending(row)&&!p.finished){
    panel.append(action('预览 Word 文字',()=>task(async()=>{
     const file=await R.render(t,row,(row.previous?.version||0)+1,p.mask,p.items.indexOf(row)+1);
     panel.append(el('pre',file.preview));
    })));
   }
  }
  function present(historyMode=false){
   mode=historyMode?'history':'plan';
   x('Heading').textContent=historyMode?'本机版本':'逐行核对';
   hide('Back',false);x('Back').textContent=book?'修改对应关系':'返回字段';
   hide('Filters',false);hide('IgnoreBox');hide('Plan');hide('Report',historyMode);
   x('Confirm').checked=false;filter();
   const count=key=>p.items.filter(i=>i.action===key).length;
   const ready=count('create')+count('update');
   hide('ConfirmBox',!ready||!!p.finished);hide('Run',!ready||!!p.finished);
   x('Run').textContent='确认生成 '+ready+' 份';
   if(historyMode){
    say('本模板已有 '+p.items.length+' 条记录。可取回历史版本，也可把外部人工改动、签发或归档的文稿标为受保护。');
    return;
   }
   if(p.finished)say('本次保存 '+p.finished.completed+' 份，失败 '+p.finished.failures+' 份。'+(p.finished.stopped?'已停止，未提交部分可重新比对。':'重新比对只补未完成的记录。'),!!p.finished.failures);
   else say(['create','update','keep','blocked','skip'].map(key=>labels[key]+' '+count(key)).join('　')+
    (p.missing.length?'　缺少 '+p.missing.length+' 条旧记录，不会删除。':'')+
    (ready?'　确认前请先核号，外部手工修改需在本机版本标记。':''),!!count('blocked'));
   const d=x('Deliver');
   d.replaceChildren();hide('Deliver',false);
   if(p.missing.length){
    const omitted=el('details');omitted.append(el('summary','缺少的旧记录 ID（保留）'),el('p',p.missing.map(x=>x.id).join('、')));d.append(omitted);
   }
   const groups=F.chunks(p,p.items.every(i=>!i.head)&&!p.items.some(F.pending));
   groups.forEach((heads,i)=>d.append(action('下载 '+(groups.length>1?'第 '+(i+1)+' 包 · ':'')+heads.length+' 份 ZIP',()=>task(async signal=>{
    say('逐份核对并打包中…');
    const zip=await F.bundle(p,heads,signal);
    download(zip,R.safeName(t.title)+'-文稿-'+(i+1)+'-'+p.stamp.slice(0,8)+'.zip');
    say('文件包已生成。请核对下载结果及包内清单。');
   },true))));
   if(p.finished)d.append(action('重新比对',()=>task(plan)));
   hide('Deliver',!d.childElementCount);
  }
  async function history(){
   clear();
   const {previous}=await L.snapshot(t);
   const items=previous.sort((a,b)=>b.at-a.at).map((h,i)=>({id:h.id,action:'keep',line:i+1,docNo:h.docNo,previous:h,issues:[]}));
   p={items,missing:[]};present(true);
  }
  x('History').onclick=()=>task(history);
  async function plan(){
   say('读取本机编号与历史记录…');
   const result=await F.plan(t,book.sheet,book.mapping,config());
   p=result;present();
  }
  x('Plan').onclick=()=>task(plan);
  x('Confirm').onchange=enabled;
  x('Run').onclick=()=>task(async signal=>{
   if(!x('Confirm').checked)return;
   const id=++sequence;
   const progress=({completed,failures,total})=>{
    if(sequence===id)say('已处理 '+(completed+failures)+' / '+total+'　已保存 '+completed+'　失败 '+failures);
   };
   await F.run(p,{signal,progress});present();
  },true);
  x('Kind').value='catalog/工作联系函';
  reset(templates.find(item=>item.id===x('Kind').value));
  box.showModal();
 }
 document.getElementById('batchLaunch')?.addEventListener('click',open);
 globalThis.letterBatchUI=Object.freeze({open});
})();
