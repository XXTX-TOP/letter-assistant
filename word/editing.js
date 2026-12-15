'use strict';
// Everything lives in the current Word document or this pane's memory.
// No document state in the URL, browser storage, analytics or remote services.
globalThis.letterWordPane=(()=>{
 const id=k=>document.getElementById(k);
 const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const marked=/^la1-[0-9a-f]{8}-[0-9]{1,3}$/;
 const plain=s=>String(s||'').replace(/\r\n?|\v/g,'\n');
 const fieldQuery='items/tag,items/id,items/text,items/title,items/cannotEdit';
 const bodyOf=source=>{
  const doc=new DOMParser().parseFromString(source,'application/xml');
  const bodies=doc.getElementsByTagNameNS(w,'body');
  if(doc.getElementsByTagName('parsererror').length||bodies.length!==1)return null;
  return bodies[0];
 };
 // Word can return a working URL, a final carriage return, section defaults
 // and several empty paragraphs for an untouched Mac document.
 function checkBlank(value,source){
  if(String(value||'').trim())return '正文中有文字';
  const {body}=wordSampler.parseParts(source);
  if(!body)return '无法确认文档内容';
  let sections=0;
  for(const n of body.getElementsByTagName('*')){
   const k=n.localName;
   if(k==='t'&&n.textContent.trim())return '正文中有文字';
   if(k==='tbl')return '文档中有表格';
   if(/^(?:pict|drawing|object|txbxContent|imagedata|oMath|oMathPara|sym|ink)$/.test(k))return '文档中有图片、公式或对象';
   if(/^(?:headerReference|footerReference)$/.test(k))return '文档中已有页眉或页脚';
   if(k==='sectPr'&&++sections>1)return '文档中有多个分节';
   if(k==='br'&&['page','column'].includes(n.getAttributeNS(w,'type')))return '文档中有分页或分栏';
   if(k==='bookmarkStart'&&n.getAttributeNS(w,'name')==='_GoBack')continue;
   if(/^(?:fldSimple|fldChar|sdt|instrText|commentRangeStart|commentReference|hyperlink|bookmarkStart|footnoteReference|endnoteReference|del|delText|ins|moveFrom|moveTo|altChunk|customXml|subDoc|permStart|numPr|pBdr|pageBreakBefore)$/.test(k))return '文档中有域、书签、编号、修订或其他受保护内容';
  }
  for(const child of body.children)
   if(child.namespaceURI!==w||!/^(?:p|sectPr|bookmarkStart|bookmarkEnd|proofErr)$/.test(child.localName))return '文档包含其他对象';
  return '';
 }
 function onlyText(body){
  if(!body||body.getElementsByTagNameNS(w,'p').length!==1)return false;
  for(const node of body.getElementsByTagName('*')){
   if(node.namespaceURI!==w||/^(?:tbl|sdt|fldSimple|fldChar|instrText|drawing|object|pict|br|cr|tab|sym|ins|del|moveFrom|moveTo|hyperlink|altChunk|bookmarkStart|commentRangeStart|footnoteReference|endnoteReference|permStart|customXml|subDoc)$/.test(node.localName))return false;
  }
  return true;
 }
 const error=(s)=>{throw Error(s)};
 function tell(s,failed=false){id('message').textContent=s;id('message').dataset.error=String(failed)}
 function fail(e){tell(e?.code?'Word 未完成此项操作。请检查编辑权限和当前文档，再重试。':e?.message||'本次操作未完成。',true)}
 function loadEngine(){
  if(window.letterWordTemplates)return Promise.resolve(letterWordTemplates);
  if(!loadEngine.task)loadEngine.task=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src='engine.js?v='+encodeURIComponent(window.letterBuild||window.letterVersion||'');
   const failed=()=>{loadEngine.task=null;script.remove();reject(Error('未能加载模板，请检查网络后重试。'))};
   script.onload=()=>window.letterWordTemplates?resolve(letterWordTemplates):failed();
   script.onerror=failed;
   document.head.appendChild(script);
  });
  return loadEngine.task;
 }
 function base64(file){
  return new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(reader.result.split(',')[1]);
   reader.onerror=()=>reject(Error('无法读取载入副本。'));
   reader.readAsDataURL(file);
  });
 }
 // Serialise Word requests. An IME composition won't dispatch intermediate
 // syllables. Re-reading Word before every write prevents stale overwrites.
 let queue=Promise.resolve(),busy=0,closed=false;
 function enqueue(work){
  queue=queue.then(async()=>{if(!closed)await work()}).catch(fail);
  return queue;
 }
 const links=new Set();
 function pending(){return busy||[...links].some(l=>l.pending||l.ime)}
 function wire(input,send){
  const link={pending:false,ime:false,stopped:false,serial:0};
  links.add(link);
  const changed=()=>{
   if(link.stopped||closed)return;
   link.pending=true;clearTimeout(link.timer);
   const revision=++link.serial;
   if(link.ime)return;
   tell('等待同步…');
   link.timer=setTimeout(()=>enqueue(async()=>{
    if(link.stopped||link.ime||revision!==link.serial||!links.has(link))return;
    try{
     await send(input.value);
     if(revision===link.serial){link.pending=false;if(!pending())tell('已同步到当前 Word 文档。')}
    }catch(e){
     link.pending=false;link.stopped=true;clearTimeout(link.timer);
     input.setAttribute('aria-invalid','true');
     input.readOnly=true;
     const detail=document.createElement('p');detail.className='conflict';
     detail.textContent='已暂停。请先复制需要保留的输入，再重新读取或连接。';
     input.after(detail);fail(e);
    }
   }),220);
  };
  input.oncompositionstart=()=>{link.ime=true;clearTimeout(link.timer)};
  input.oncompositionend=()=>{link.ime=false;changed()};
  input.oninput=e=>{if(!e.isComposing)changed()};
  link.detach=()=>{
   ++link.serial;clearTimeout(link.timer);links.delete(link);
   input.oncompositionstart=input.oncompositionend=input.oninput=null;
   input.readOnly=false;input.removeAttribute('aria-invalid');
   if(input.nextElementSibling?.classList.contains('conflict'))input.nextElementSibling.remove();
  };
  return link;
 }
 function snapshot(items){
  return items.map(c=>({id:c.id,tag:c.tag,title:c.title,text:plain(c.text),locked:c.cannotEdit})).sort((a,b)=>a.id-b.id);
 }
 let fieldLinks=[],connected=null,fieldDoc=false;
 // Track only paragraphs that have actually been recognised. Revalidate
 // their text and every matched range before queuing any write. No global
 // find-and-replace, no save, no re-insertion of the user's document.
 let originals=[];
 async function releaseOriginals(){
  const old=originals;originals=[];
  if(old.length)await Word.run(old,async ctx=>{
   for(const p of old)p.untrack();
   await ctx.sync();
  }).catch(()=>{});
 }
 const originalText=s=>plain(s).replace(/[\u0007\n]+$/,'');
 async function readOriginals(){
  const engine=await loadEngine();
  const links=new Map();let report;
  await Word.run(async ctx=>{
   const doc=ctx.document.body,list=doc.paragraphs;
   const part=doc.getOoxml();list.load('items/text');await ctx.sync();
   report=engine.originalFields(part.value,list.items.map(item=>item.text));
   if(closed||pending())return;
   for(const row of report.fields)for(const target of row.targets){
    if(links.has(target.index))continue;
    const p=list.items[target.index];p.track();
    links.set(target.index,{p,before:target.text});
   }
   await ctx.sync();
  });
  originals=[...links.values()].map(item=>item.p);
  if(!report.fields.length||!originals.length){
   id('fieldCount').textContent='未识别到可安全修改的文字。可选择模板，或在 Word 中选中普通文字后打开「选区编辑」。';
   id('goTemplates').hidden=false;tell('');return;
  }
  id('fieldCount').textContent='已识别'+report.kind+' · '+report.fields.length+' 个可修改字段。保留原段落，附图及受保护内容不动。';
  id('goTemplates').hidden=true;
  const container=id('fields');
  for(const [i,row] of report.fields.entries()){
   const label=document.createElement('label'),input=document.createElement('textarea');
   input.id=label.htmlFor='original-'+i;label.textContent=row.label;
   if(row.targets.length>1){
    const note=document.createElement('small');note.textContent='联动 '+row.targets.length+' 处';label.appendChild(note);
   }
   const nodes=row.targets.map(t=>links.get(t.index));
   input.rows=row.value.length>45?4:row.value.length>22?2:1;input.value=row.value;
   input.maxLength=row.targets.every(t=>t.full)?30000:240;
   container.append(label,input);
   let old=row.value;
   fieldLinks.push(wire(input,async value=>{
    if(value===old)return;
    if(!value.trim()||/[\r\n\v\u0007]/.test(value))error('原稿只修改当前段文字。请保留单段内容，新增段落可在 Word 中操作。');
    await Word.run(nodes.map(n=>n.p),async ctx=>{
     const plans=row.targets.map((target,i)=>{
      const where=nodes[i],p=where.p;
      p.load('text');
      const range=p.getRange('Content');
      const xml=range.getOoxml();
      let search;
      if(!target.full){
       if(old.includes('^')||old.length>240)error('无法唯一定位，请重新识别原稿。');
       search=range.search(old,{matchCase:true,matchWildcards:false,ignoreSpace:false,ignorePunct:false});
       search.load('items/text');
      }else range.load('text');
      return {target,range,where,xml,search};
     });
     await ctx.sync();
     for(const item of plans){
      const {where,range,xml,search}=item;
      const body=wordSampler.parseParts(xml.value).body;
      if(originalText(where.p.text)!==where.before||!body||
       [...body.getElementsByTagName('*')].some(n=>/^(?:drawing|pict|object|fldSimple|fldChar|instrText|sdt|del|ins|hyperlink|commentRangeStart|oMath|footnoteReference|endnoteReference)$/.test(n.localName)))
       error('原稿位置或内容已变动。请先保留输入再重新识别。');
      if(search&&(search.items.length!==1||where.before.split(old).length!==2))error('没有找到唯一的目标文字，未改动原稿。');
      item.hit=search?search.items[0]:range;
      if(item.hit.text!==old)error('目标文字已变化，未改动原稿。');
     }
     for(const item of plans){
      item.hit.insertText(value,'Replace');item.where.p.load('text');
     }
     await ctx.sync();
     for(const {where,target} of plans){
      const expected=target.full?value:where.before.replace(old,()=>value);
      if(originalText(where.p.text)!==expected)error('Word 中的实际内容和填写不符，请检查该段。');
      where.before=expected;
     }
     old=value;
    });
   }));
  }
  tell('输入后仅同步到对应原文。');
 }
 function loadFields(){
  if(pending())return tell('请等待当前内容同步完成。',true);
  return enqueue(async()=>{
   const groups=new Map();
   tell('正在识别文档…');
   await Word.run(async ctx=>{
    const all=ctx.document.contentControls;all.load(fieldQuery);await ctx.sync();
    const items=all.items.filter(c=>marked.test(c.tag));
    if(items.length>500)error('填写项超过 500 处，请拆分文档再填写。');
    for(const row of snapshot(items)){
     if(!groups.has(row.tag))groups.set(row.tag,[]);
     groups.get(row.tag).push(row);
    }
   });
   if(pending())return;
   fieldLinks.forEach(l=>l.detach());fieldLinks=[];
   const container=id('fields');container.replaceChildren();
   await releaseOriginals();
   if(!groups.size){
    fieldDoc=true;
    return readOriginals();
   }
   let count=0;
   const families=new Map();
   for(const [tag,rows] of groups){
    const key=tag.slice(0,12);
    if(!families.has(key))families.set(key,new Set());
    families.get(key).add(rows[0].title);
   }
   for(const [tag,rows] of groups){
    const first=rows[0],title=first.title||'填写项';
    count+=rows.length;
    const label=document.createElement('label'),input=document.createElement('textarea');
    label.htmlFor=input.id='field-'+tag;label.textContent=title;
    if(rows.length>1){
     const note=document.createElement('small');note.textContent='联动 '+rows.length+' 处';label.appendChild(note);
    }
    input.placeholder=title;input.maxLength=30000;
    const blank='〔'+title+'〕';
    let old=first.text;
    input.value=old===blank?'':old;
    input.rows=/正文|情况|原因|内容|要求|反馈|安排/.test(title)||input.value.length>24?4:1;
    container.append(label,input);
    if(rows.some(r=>r.text!==old||r.locked||r.title!==first.title)){
     input.readOnly=true;
     const hint=document.createElement('p');
     hint.textContent='同名位置内容不一致或已锁定。请在 Word 中核对后重新读取。';
     hint.className='conflict';container.appendChild(hint);continue;
    }
    const names=families.get(tag.slice(0,12));
    const letter=title==='正文'&&['主题','收文单位'].every(k=>names.has(k));
    const send=async(value,force=false)=>{
     const next=value||blank;
     if(next===old&&!force)return;
     const layout=letter?(await loadEngine()).letterBody(next):null;
     if(layout&&!force&&layout.rows.join('\n')===old.replace(/\n$/,''))return;
     await Word.run(async ctx=>{
      const set=ctx.document.contentControls.getByTag(tag);
      set.load(fieldQuery);await ctx.sync();
      const live=snapshot(set.items);
      if(live.length!==rows.length||live.some((c,i)=>c.id!==rows[i].id||c.tag!==tag||c.locked||c.title!==rows[i].title||c.text!==old))
       error('Word 里的「'+title+'」已改变，已暂停同步。');
      for(const control of set.items){
       if(layout)control.insertOoxml(layout.xml,'Replace');
       else control.insertText(next.replace(/\n/g,'\v'),'Replace');
      }
      const after=ctx.document.contentControls.getByTag(tag);
      after.load(fieldQuery);await ctx.sync();
      const check=snapshot(after.items);
      const expected=layout?layout.rows.join('\n'):next;
      if(check.length!==rows.length||check.some((c,i)=>c.id!==rows[i].id||c.text!==expected&&c.text!==expected+'\n'))
       error('Word 回读与输入不一致，请检查该位置再继续。');
      old=check[0].text;
     });
    };
    const tracking=wire(input,send);fieldLinks.push(tracking);
    if(letter){
     input.rows=7;
     const format=document.createElement('button');format.className='formatBody';format.textContent='整理正文';
     const hint=document.createElement('p');hint.textContent='每行一段，首行缩进两字。一级标题顶格。整理时使用联系函正文样式。';
     format.onclick=()=>{
      if(pending()||tracking.stopped)return tell('请先完成当前输入或重新读取 Word。',true);
      format.disabled=true;
      enqueue(async()=>{
       try{await send(input.value,true);tell('已按联系函格式整理正文。')}
       finally{format.disabled=false}
      });
     };
     container.append(format,hint);
    }
   }
   fieldDoc=true;
   id('fieldCount').textContent=groups.size?groups.size+' 个填写项 · '+count+' 处位置。输入后自动同步，清空会恢复标记。':'当前文档没有可联动的填写项。可载入模板，或切换到「选区」只改指定文字。';
   id('goTemplates').hidden=groups.size>0;
   tell('');
  });
 }
 async function disconnect(){
  if(!connected)return;
  const current=connected;connected=null;current.link.detach();
  id('selectionEditor').hidden=true;id('selected').value='';
  id('connect').disabled=false;
  await Word.run(current.range,async ctx=>{current.range.untrack();await ctx.sync()}).catch(()=>{});
 }
 function connect(){
  if(connected)return;
  enqueue(async()=>{
   let range,old;
   await Word.run(async ctx=>{
    range=ctx.document.getSelection().getRange('Whole');
    range.load('text');const part=range.getOoxml();await ctx.sync();
    old=range.text;
    if(!old?.trim()||old.length>6000||/[\r\n\v\u0007]/.test(old)||!onlyText(bodyOf(part.value)))
     error('请在同一段中选择普通文字，避开段落标记、域、控件、图片或表格。');
    range.track();await ctx.sync();
   });
   const box=id('selected');
   id('selectionEditor').hidden=false;id('connect').disabled=true;
   box.value=old;
   const live={range};
   live.link=wire(box,async value=>{
    if(!value.trim()||/[\r\n\v\u0007]/.test(value))error('选区保留为单段非空文字。没有清除原文。');
    if(value===old)return;
    await Word.run(live.range,async ctx=>{
     const prev=live.range;
     prev.load('text');const part=prev.getOoxml();await ctx.sync();
     if(prev.text!==old||!onlyText(bodyOf(part.value)))error('原选区已发生变化，已暂停同步。');
     const updated=prev.insertText(value,'Replace');updated.track();prev.untrack();
     await ctx.sync();live.range=updated;old=value;
    });
   });
   connected=live;box.focus();tell('正在同步到原选区。');
  });
 }
 let ready=null,source=null,seq=0,url=null,view='',catalog=null,loadCatalog=0;
 function reset(){
  seq++;ready=null;
  if(url)URL.revokeObjectURL(url);url=null;
  id('saveCopy').removeAttribute('href');
  id('saveCopy').hidden=id('reduce').hidden=id('summary').hidden=id('create').disabled=id('insert').disabled=true;
 }
 function api(ver){return Office.context.requirements.isSetSupported('WordApi',ver)}
 async function prepare(input,reduce=false){
  reset();source=input;
  if(!input)return;
  const ticket=seq;
  tell('正在检查模板…');
  try{
   const engine=await loadEngine();
   if(ticket!==seq)return;
   const result=await engine.prepare(input,reduce);
   if(ticket!==seq)return;
   ready=result;
   const name=typeof input==='string'?input:input.name.replace(/(?:\.模板)?\.[^.]+$/,'');
   const link=id('saveCopy');link.hidden=false;link.href=url=URL.createObjectURL(result.file);link.download=name+'（副本）.docx';
   const mb=result.file.size/1048576;
   id('summary').hidden=false;
   id('summary').textContent=name+' · '+(mb<1?Math.ceil(mb*1024)+' KB':mb.toFixed(2)+' MB')+' · '+result.names.length+' 个填写项'+(result.count?'（'+result.count+' 处）':'');
   id('reduce').hidden=!result.font||result.canInsert;
   id('create').disabled=!result.canInsert||!api('1.3');
   id('insert').disabled=!result.canInsert||!api('1.5');
   if(!result.canInsert)tell('超过 Word 的 4 MB 载入上限。'+(result.font?'可单独生成不嵌字体的副本，字体显示取决于本机字库。':'请先在桌面助手中缩小图片。'),true);
   else if(reduce)tell('原文件未修改。副本的字体由这台电脑提供。');
   else if(!api('1.5'))tell('当前 Word 仅支持新建文档，或另存后打开。');
   else tell('');
  }catch(e){if(ticket===seq)fail(e)}
 }
 function openTemplate(fresh){
  if(!ready?.canInsert||pending())return;
  const {file,count}=ready;
  busy++;
  id('insert').disabled=id('create').disabled=true;
  tell('正在载入 Word…');
  enqueue(async()=>{
   try{
    const data=await base64(file);
    await Word.run(async ctx=>{
     if(fresh){
      ctx.application.createDocument(data).open();
     }else{
      const doc=ctx.document,body=doc.body;
      body.load('text');const xml=body.getOoxml();await ctx.sync();
      const blocked=checkBlank(body.text,xml.value);
      if(blocked)error(blocked+'。请用「识别原稿」或「在新文档中打开」。原稿未改动。');
      doc.insertFileFromBase64(data,'Replace');
     }
     await ctx.sync();
    });
    if(fresh)tell('请在新文档中点「文书助手 → 同步填写」。');
    else{
     fieldDoc=false;
     if(count)switchTo('edit');else tell('已载入。可在 Word 中选中文字，再点「选区编辑」。');
    }
   }finally{
    busy--;
    if(ready?.file===file){id('create').disabled=!api('1.3');id('insert').disabled=!api('1.5')}
    if(!fresh&&view==='edit'&&!fieldDoc)loadFields();
   }
  });
 }
 function filter(){
  reset();
  const query=id('search').value.trim().toLowerCase();
  const choices=catalog.filter(o=>(o.name+' '+o.group).toLowerCase().includes(query));
  id('kinds').replaceChildren(...choices.map(o=>new Option(o.name,o.name)));
  id('kindCount').textContent=choices.length?'共 '+choices.length+' 个模板':'没有匹配的模板。请换个关键词。';
  if(!choices.length){tell('');return}
  id('kinds').selectedIndex=0;
  id('kinds').onchange();
 }
 async function browse(){
  const ticket=++loadCatalog;
  source=null;reset();
  id('browse').setAttribute('aria-pressed','true');id('importFile').setAttribute('aria-pressed','false');
  id('importPanel').hidden=true;id('catalog').hidden=false;tell('正在打开模板…');
  try{
   catalog=(await loadEngine()).catalog;
   if(ticket===loadCatalog)filter();
  }catch(e){if(ticket===loadCatalog)fail(e)}
 }
 function fromFile(){
  ++loadCatalog;reset();source=null;
  id('browse').setAttribute('aria-pressed','false');id('importFile').setAttribute('aria-pressed','true');
  id('importPanel').hidden=false;id('catalog').hidden=true;
  id('filename').textContent='支持 .docx、.dotx、.模板.json';tell('');
 }
 let startFonts=null,mounted=false,requested=null;
 function open(mode){
  if(!mounted){requested=mode;return}
  if(mode==='original'){fieldDoc=false;mode='edit'}
  switchTo(mode);
 }
 function switchTo(mode){
  const action=mode==='import'?'templates':mode;
  const key=['templates','edit','selection','layout','fonts'].includes(action)?action:'templates';
  if(view!==key){
   ++loadCatalog;
   if(view==='templates'){reset();source=null;id('file').value=''}
   tell('');
  }
  view=key;
  const tools=['templates','edit','selection'].includes(key);
  id('host').hidden=id('layoutPanel').hidden=key!=='layout';
  id('fontPanel').hidden=key!=='fonts';
  id('workspace').hidden=!tools;
  for(const n of ['templates','edit','selection'])id(n+'Panel').hidden=key!==n;
  for(const b of id('modes').children)b.setAttribute('aria-pressed',String(b.dataset.view===key));
  if(key==='templates')mode==='import'?fromFile():browse();
  if(key==='edit'&&!fieldDoc&&!busy)loadFields();
  if(key==='fonts'){
   if(startFonts){startFonts();startFonts=null}
   else if(!id('fontRetry').disabled)id('fontRetry').click();
  }
 }
 function mount(fontCheck){
  startFonts=fontCheck;
  id('release').textContent=window.letterVersion||'';
  id('modes').hidden=false;
  for(const b of id('modes').children)b.onclick=()=>switchTo(b.dataset.view);
  id('reloadFields').onclick=loadFields;
  id('connect').onclick=connect;
  id('disconnect').onclick=()=>{if(!pending())enqueue(async()=>{await disconnect();tell('已停止同步。')});else tell('请等待当前输入同步完成。')};
  id('goTemplates').onclick=()=>switchTo('templates');
  id('browse').onclick=browse;id('importFile').onclick=fromFile;
  id('choose').onclick=()=>{id('file').value='';id('file').click()};
  id('file').onchange=()=>{
   const f=id('file').files[0];if(!f)return;
   id('filename').textContent=f.name;prepare(f);
  };
  id('reduce').onclick=()=>prepare(source,true);
  id('insert').onclick=()=>openTemplate(false);id('create').onclick=()=>openTemplate(true);
  id('kinds').onchange=()=>prepare(id('kinds').value);
  let searchTimer;
  id('search').oninput=()=>{
   clearTimeout(searchTimer);reset();
   const ticket=loadCatalog;
   searchTimer=setTimeout(()=>{if(ticket===loadCatalog&&catalog)filter()},140);
  };
  window.addEventListener('pagehide',()=>{
   closed=true;reset();++loadCatalog;clearTimeout(searchTimer);
   for(const link of links)link.detach();
   disconnect();releaseOriginals();
  });
  mounted=true;
  const query=new URLSearchParams(location.search);
  if(query.get('host')!=='ribbon'||requested)open(requested||query.get('view')||'templates');
 }
 return {mount,open,checkBlank};
})();
