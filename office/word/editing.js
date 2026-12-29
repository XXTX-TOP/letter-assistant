'use strict';
// Everything lives in the current Word document or this pane's memory.
// No document state in the URL, browser storage, analytics or remote services.
globalThis.letterWordPane=(()=>{
 const id=k=>document.getElementById(k);
 const title=name=>globalThis.letterWordLabels?.title(name)??name;
 const copy=(key,previous)=>globalThis.letterWordLabels?.copy(key,previous)??previous;
 let identifying=true;
 function showKind(kind=null){
  identifying=kind===null;
  id('documentKind').textContent=identifying?copy('office.detect','正在识别…'):title(kind);
 }
 const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const marked=/^la1-[0-9a-f]{8}-[0-9]{1,3}(?:~[^~]{1,32})?$/;
 const plain=s=>String(s||'').replace(/\r\n?|\v/g,'\n');
 const dispatchFields=new Map([
  ['机关代字',['prefix','仅填写机关代字，如“示办发”。']],
  ['年份',['year','年份应为四位数字。']],
  ['发文序号',['serial','发文序号应为正整数，不加“第”或“号”。']]
 ]);
 const fieldQuery='items/tag,items/id,items/text,items/title,items/cannotEdit';
 // Word can return a working URL, a final carriage return, section defaults
 // and several empty paragraphs for an untouched Mac document.
 function checkBlank(value,source){
  if(String(value||'').trim())return '正文中有文字';
  const {body,settings}=wordSampler.parseParts(source);
  if(!body)return '无法确认文档内容';
  if(settings&&[...settings.getElementsByTagNameNS(w,'documentProtection')].some(x=>
   !/^(0|false|off)$/i.test(x.getAttributeNS(w,'enforcement')||'')))return '文档受保护';
  let sections=0;
  for(const n of body.getElementsByTagName('*')){
   const k=n.localName;
   if(k==='t'&&n.textContent.trim())return '正文中有文字';
   if(k==='tbl')return '文档中有表格';
   if(/^(?:pict|drawing|object|txbxContent|imagedata|oMath|oMathPara|sym|ink)$/.test(k))return '文档中有图片、公式或对象';
   if(/^(?:headerReference|footerReference)$/.test(k))return '文档中已有页眉或页脚';
   if(k==='sectPr'&&(n.parentNode!==body||++sections>1))return '文档中有多个分节';
   if(/(?:PrChange|GridChange|RangeStart|RangeEnd)$/.test(k)||k==='numberingChange'||k==='delInstrText'||k==='permEnd')return '文档保留有修改记录或受保护位置';
   if(k==='br'&&['page','column'].includes(n.getAttributeNS(w,'type')))return '文档中有分页或分栏';
   if(k==='bookmarkStart'&&n.getAttributeNS(w,'name')==='_GoBack')continue;
   if(/^(?:fldSimple|fldChar|sdt|instrText|commentRangeStart|commentReference|hyperlink|bookmarkStart|footnoteReference|endnoteReference|del|delText|ins|moveFrom|moveTo|altChunk|customXml|subDoc|permStart|numPr|pBdr|pageBreakBefore)$/.test(k))return '文档中有域、书签、编号、修订或其他受保护内容';
  }
  for(const child of body.children)
   if(child.namespaceURI!==w||!/^(?:p|sectPr|bookmarkStart|bookmarkEnd|proofErr)$/.test(child.localName))return '文档包含其他对象';
  return '';
 }
 function onlyText(engine,xml,text){
  const {body,settings}=wordSampler.parseParts(xml);
  if(!body||body.getElementsByTagNameNS(w,'p').length!==1)return false;
  for(const node of body.getElementsByTagName('*')){
   if(node.namespaceURI!==w||/^(?:tbl|sdt|fldSimple|fldChar|instrText|drawing|object|pict|br|cr|tab|sym|ins|del|moveFrom|moveTo|hyperlink|altChunk|bookmarkStart|commentRangeStart|footnoteReference|endnoteReference|permStart|customXml|subDoc)$/.test(node.localName))return false;
  }
  return engine.originalRangeSafe(body,settings,text,true);
 }
 const error=(s)=>{throw Error(s)};
 function tell(s,failed=false){id('message').textContent=s;id('message').dataset.error=String(failed)}
 function fail(e){
  if(identifying){
   showKind('Word 文稿');
   id('fieldCount').textContent='未能完成识别。';
  }
  tell(e?.code?'Word 未完成此项操作。请检查编辑权限和当前文档，再重试。':e?.message||'本次操作未完成。',true)}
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
 function pending(){return !!busy||[...links].some(l=>l.pending||l.ime||l.writing)}
 function wire(input,send,validate){
  const link={pending:false,ime:false,stopped:false,serial:0};
  links.add(link);
  const changed=()=>{
   if(link.stopped||closed)return;
   link.pending=true;clearTimeout(link.timer);
   const revision=++link.serial;
   if(link.ime)return;
   if(validate){
    const reason=validate(input.value);
    if(reason){link.invalid=true;link.pending=false;input.setAttribute('aria-invalid','true');tell(reason,true);return}
    link.invalid=false;input.removeAttribute('aria-invalid');
   }
   tell('等待同步…');
   link.timer=setTimeout(()=>enqueue(async()=>{
    if(link.stopped||link.ime||revision!==link.serial||!links.has(link))return;
    try{
     // A later invalid keystroke cancels its own debounce, but cannot
     // cancel a write already in flight in the Word host.
     link.writing=true;
     let note;
     try{note=await send(input.value)}finally{link.writing=false}
     if(revision===link.serial){
      link.pending=false;
      if(note)tell(note,true);
      else if(!pending()&&![...links].some(l=>l.invalid||l.stopped))tell('已同步到当前 Word 文档。');
     }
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
  const begin=()=>{link.ime=true;clearTimeout(link.timer)};
  const finish=()=>{link.ime=false;changed()};
  const typing=e=>{if(!e.isComposing)changed()};
  input.addEventListener('compositionstart',begin);
  input.addEventListener('compositionend',finish);
  input.addEventListener('input',typing);
  link.detach=()=>{
   ++link.serial;clearTimeout(link.timer);links.delete(link);
   input.removeEventListener('compositionstart',begin);
   input.removeEventListener('compositionend',finish);
   input.removeEventListener('input',typing);
   input.readOnly=false;input.removeAttribute('aria-invalid');
   if(input.nextElementSibling?.classList.contains('conflict'))input.nextElementSibling.remove();
  };
  return link;
 }
 function snapshot(items){
  return items.map(c=>({id:c.id,tag:c.tag,title:c.title,text:plain(c.text),locked:c.cannotEdit})).sort((a,b)=>a.id-b.id);
 }
 let fieldLinks=[],connected=null,connecting=false,fieldDoc=false,reading=false;
 const unsent=()=>pending()||[...links].some(l=>l.stopped||l.invalid);
 // Track only paragraphs that have actually been recognised. Revalidate
 // their text and every matched range before queuing any write. No global
 // find-and-replace, no save, no re-insertion of the user's document.
 let originals=[],originalCollection;
 async function releaseOriginals(){
  const old=originals.map(n=>n.p);originals=[];
  if(originalCollection)old.push(originalCollection);
  originalCollection=null;
  if(old.length)await Word.run(old,async ctx=>{
   for(const p of old)p.untrack();
   await ctx.sync();
  }).catch(()=>{});
 }
 const originalText=s=>plain(String(s||'').replace(/[\r\n\u0007]+$/,''));
 async function readOriginals(){
  const engine=await loadEngine();
  const links=new Map();let report;
  await Word.run(async ctx=>{
   const doc=ctx.document.body,list=doc.paragraphs;
   const part=doc.getOoxml();list.load('items/text');await ctx.sync();
   const text=list.items.map(item=>item.text);
   if(!text.some(t=>originalText(t).trim())&&!checkBlank('',part.value)){
    report={empty:true,fields:[]};return;
   }
   report=engine.originalFields(part.value,text);
   if(closed||pending())return;
   if(!report.fields.length)return;
   list.track();originalCollection=list;
   for(const target of [...report.fields.flatMap(row=>row.targets),...report.anchors]){
    if(links.has(target.index))continue;
    const p=list.items[target.index];p.track();
    links.set(target.index,{p,before:target.text});
   }
   await ctx.sync();
  }).catch(async e=>{originals=[...links.values()];await releaseOriginals();throw e});
  originals=[...links.values()];
  if(closed){await releaseOriginals();return}
  if(report.empty){
   if(view==='edit')switchTo('templates');
   return;
  }
  id('styleSample').hidden=!report.style;
  id('styleSample').textContent=report.style?'正文 · '+report.style:'';
  if(!report.fields.length||!originals.length){
   id('fieldCount').textContent=report.reason||'未找到可直接填写的文字。可以在 Word 选中文字，再点功能区的「选区」。';
   showKind(report.kind);tell('');return;
  }
  id('fieldCount').textContent=report.fields.length+' 项 · 只改填写位置'+(report.skipped?' · 已跳过复杂内容':'');
  showKind(report.kind);
  const container=id('fields');
  const contacts=report.anchors.map(t=>links.get(t.index));
  for(const [i,row] of report.fields.entries()){
   const label=document.createElement('label'),input=document.createElement('textarea');
   input.id=label.htmlFor='original-'+i;label.textContent=row.label;
   if(row.targets.length>1){
    const note=document.createElement('small');note.textContent='联动 '+row.targets.length+' 处';label.appendChild(note);
   }
   const nodes=row.targets.map(t=>links.get(t.index));
   const context=contacts.filter(n=>!nodes.includes(n));
   input.rows=row.value.length>45?4:row.value.length>22?2:1;input.value=row.value;
   input.maxLength=row.targets.every(t=>t.full)?30000:240;
   container.append(label,input);
   if(row.readOnly){input.readOnly=true;continue}
   const body=report.kind==='工作联系函'&&row.targets.length===1&&row.targets[0].role==='body'&&row.targets[0].full;
   if(body)input.rows=Math.max(3,input.rows);
   const validate=value=>{
    if(!value.trim())return '请继续输入，留空时保留 Word 原文。';
    if(row.field&&!row.targets.every(t=>t.full)&&value.includes('^'))return '此处无法安全定位含 ^ 的文字，请在 Word 中修改。';
    if(row.field==='issue'&&value!==old){
     const q=engine.dispatch.parseNumber(value);
     if(!q||engine.dispatch.number(q,'')!==value)return '请填写完整发文字号，如国办发〔2025〕41号。';
    }
    if(row.field==='date'&&(!/^\d{4}年\d{1,2}月\d{1,2}日$/.test(value)||!engine.originalDate(value)))return '请填写有效的成文日期。';
    if(row.field==='agency'&&/[、：:；;\t　]/.test(value))return '请只填写本栏对应的一家机关。';
    if(row.field==='file'&&/[《》]/.test(value))return '书名号已保留，只填写文件名。';
    if(row.field==='recipient'&&/[：:]$/.test(value))return '原稿已保留冒号。';
    if(value.includes('\u0007')||!body&&/[\r\n\v]/.test(value))return '此处只接受单段文字，请移除换行。';
    return '';
   };
   let old=row.value;
   fieldLinks.push(wire(input,async value=>{
    const layout=body?engine.letterBody(value):null;
    const expectedValue=layout?layout.rows.join('\n'):value;
    await Word.run([...nodes,...context].map(n=>n.p),async ctx=>{
     for(const n of context)n.p.load('text');
     const plans=row.targets.map((target,i)=>{
      const where=nodes[i],p=where.p;
      p.load('text');
      const range=where.block?p:p.getRange('Content');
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
     if(context.some(n=>originalText(n.p.text)!==n.before))
      error('Word 中的房号、主送或项目信息已改变，请重新识别原稿。');
     for(const item of plans){
      const {where,range,xml,search,target}=item;
      const {body,settings}=wordSampler.parseParts(xml.value);
      if(originalText(where.p.text)!==where.before||!engine.originalRangeSafe(body,settings,where.block?null:old,target.full))
       error('原稿位置或内容已变动。请先保留输入再重新识别。');
      if(search&&(search.items.length!==1||where.before.split(old).length!==2))error('没有找到唯一的目标文字，未改动原稿。');
      item.hit=search?search.items[0]:range;
      if(originalText(item.hit.text)!==old)error('目标文字已变化，未改动原稿。');
     }
     if(value===old||expectedValue===old)return;
     if(row.field==='agency'){
      const other=report.fields.find(f=>f!==row&&f.field==='agency');
      if(other&&(value.includes(other.value)||other.value.includes(value)))
       error('两家机关的名称会重叠，请在 Word 核对。未改动原稿。');
     }
     if(row.field&&plans.some(({target,where})=>!target.full&&
       where.before.replace(old,()=>expectedValue).split(expectedValue).length!==2))
      error('改动后无法唯一定位该字段，未改动原稿。');
     for(const item of plans){
      const {where,hit}=item;
      if(layout&&(where.block||value.includes('\n')||old.includes('\n'))){
       const updated=hit.insertOoxml(layout.xml,'Replace');
       updated.track();where.p.untrack();where.p=updated;where.block=true;
      }else{
       hit.insertText(expectedValue,'Replace');
       if(layout){
        const group=window.letterPrintRules.letter;
        const heading=layout.heading[0];
        where.p.firstLineIndent=(heading?group.heading:group.body).firstLine/20;
       }
      }
      where.p.load('text');
     }
     await ctx.sync();
     for(const {where,target} of plans){
      const expected=target.full?expectedValue:where.before.replace(old,()=>expectedValue);
      if(originalText(where.p.text)!==expected)error('Word 中的实际内容和填写不符，请检查该段。');
      where.before=expected;
     }
     old=expectedValue;
     if(row.field)row.value=expectedValue;
    });
   },validate));
  }
  tell('');
 }
 // A calculated group must be read as a unit. Word might have been edited
 // directly while the pane was open. Check inputs AND results before any
 // write and do not replace the other input or its in-progress IME text.
 async function writeFields(watch,changes){
  // Keep references to the field states, never a second copy of the initial
  // values. A prior successful edit may have filled, cleared or relinked one.
  for(const f of watch){
   if(f.daily&&f.rows.length!==(f.positions||1))error('日报填写位置缺失或重复，请核对原稿后重新识别。');
   for(const target of f.context||[]){
    if(!target)error('房号、主送或明细行标识缺失、重复或已锁定，请重新识别。');
    watch.add(target);
   }
  }
  for(const [field,c] of changes){
   c.expected=c.layout?c.layout.rows.join('\n'):c.next;
   const old=field.rows[0].text;
   if(c.expected===old||c.expected+'\n'===old)changes.delete(field);
  }
  // Returning to the pane's original value is only a no-op after
  // confirming that Word still contains the same value at every target.
  if(!watch.size)return;
  await Word.run(async ctx=>{
   const controls=ctx.document.contentControls;
   const read=async fields=>{
    const out=new Map();
    for(const f of fields){
     const set=controls.getByTag(f.tag);
     set.load(fieldQuery);out.set(f,set);
    }
    await ctx.sync();return out;
   };
   const before=await read(watch);
   const mismatch=(c,f,i)=>c.id!==f.rows[i].id||c.tag!==f.tag||c.locked||c.title!==f.rows[i].title;
   for(const [f,set] of before){
    const live=snapshot(set.items);
    if(live.length!==f.rows.length||live.some((c,i)=>mismatch(c,f,i)||c.text!==f.rows[i].text))
     error('Word 里的「'+f.title+'」已改变，已暂停同步。');
   }
   if(!changes.size)return;
   for(const [f,c] of changes)for(const control of before.get(f).items){
    if(c.layout)control.insertOoxml(c.layout.xml,'Replace');
    else control.insertText(c.next.replace(/\n/g,'\v'),'Replace');
   }
   const after=await read(changes.keys());
   for(const [f,set] of after){
    const check=snapshot(set.items),{expected}=changes.get(f);
    if(check.length!==f.rows.length||check.some((c,i)=>mismatch(c,f,i)||c.text!==expected&&c.text!==expected+'\n'))
     error('Word 回读与输入不一致，请检查该位置再继续。');
    f.rows=check;
    if(f.input.readOnly)f.input.value=expected===f.blank?'':expected;
   }
  });
 }
 // Group names and control identities are scoped to one embedded template.
 // Users can edit the original in Word. Detect stale results on reread,
 // but never change a file merely because it was opened for inspection.
 function dailyChanges(forms,familyFields,title,next,watch){
  const spec=forms.pairs.get(title),changes=new Map();
  const group=spec?null:forms.detailGroup(familyFields);
  if(group&&!group.complete)error('加急户明细字段缺失、重复或已锁定，请核对原稿后重新识别。');
  if(!spec&&!group)return {changes};
  for(const key of group?group.keys:spec.keys||[spec.total,spec.done,spec.open,spec.rate].filter(Boolean)){
   const target=familyFields.get(key);
   if(!target)error('这组日报字段缺失、重复或已锁定，请核对原稿后重新识别。');
   watch.add(target);
  }
  const read=key=>{
   const target=familyFields.get(key);
   const v=key===title&&next!=null?next:target.rows[0].text.replace(/\n$/,'');
   return v===target.blank||v==='〔'+key+'〕'?'':v;
  };
  const result=group?group.read(read):forms.calculations(title,read);
  if(result.invalid)error(result.invalid);
  for(const [key,v] of result.updates){
   const target=familyFields.get(key);
   if(target.rows[0].text.replace(/\n$/,'')!==(v||target.blank))
    changes.set(target,{next:v||target.blank});
  }
  return {changes,note:result.note};
 }
 function dailyTools(forms,fields,container){
  const menu=document.createElement('select');
  menu.className='jump';menu.setAttribute('aria-label','跳至日报栏目');
  menu.add(new Option('跳至日报栏目…',''));
  for(const [title,label] of forms.sections){
   const f=fields.get(title);if(!f)continue;
   menu.add(new Option(label,f.input.id));
  }
  menu.onchange=()=>{
   const field=id(menu.value);
   if(field){field.scrollIntoView({block:'center'});field.focus({preventScroll:true})}
   menu.selectedIndex=0;
  };
  if(menu.options.length>2)container.prepend(menu);
  function compare(){
   const watch=new Set(),changes=new Map(),alerts=[];
   const titles=new Set();
   for(const key of fields.keys())if(forms.pairs.has(key))titles.add(forms.pairs.get(key).total);
   if(forms.detailGroup(fields))titles.add(null);
   for(const title of titles){
    try{
     const diff=dailyChanges(forms,fields,title,null,watch);
     if(diff.note)alerts.push(forms.kind?diff.note:'「'+title+'」与销项数不符。');
     for(const [f,n] of diff.changes)changes.set(f,n);
    }catch(e){alerts.push(e.message)}
   }
   return {watch,changes,alerts};
  }
  const review=document.createElement('details'),summary=document.createElement('summary');
  const list=document.createElement('ul'),button=document.createElement('button');
  review.className='dailyReview';review.append(summary,list);
  container.prepend(review,button);
  function refresh(){
   const {changes,alerts}=compare();
   const messages=forms.reviewDaily(title=>{
    const f=fields.get(title);if(!f)return '';
    const value=f.rows[0].text.replace(/\n$/,'');
    return value===f.blank||value==='〔'+title+'〕'?'':value;
   });
   const notes=[...new Set([...messages,...alerts])];
   review.hidden=!notes.length;
   summary.textContent='日报核对 · '+notes.length+' 项提醒';
   list.replaceChildren(...notes.map(text=>{
    const li=document.createElement('li');li.textContent=text;return li;
   }));
   button.hidden=!changes.size;
   button.textContent='按 Word 原数重算 '+changes.size+' 项差额或比例';
  }
  button.onclick=()=>{
   if(unsent()||reading)return tell('请先处理尚未同步的输入。',true);
   button.disabled=true;
   enqueue(async()=>{
    if(!button.isConnected)return;
    const latest=compare();
    await writeFields(latest.watch,latest.changes);
    refresh();tell('已按当前 Word 中的原数更新计算结果。');
   }).finally(()=>{button.disabled=false});
  };
  refresh();
  return refresh;
 }
 const needsDiscard=()=>fieldLinks.some(l=>l.invalid||l.stopped);
 function loadFields(confirmed=false){
  if(pending())return tell('请等待当前内容同步完成。',true);
  if(needsDiscard()&&!confirmed)return tell('有未写入的输入，请先核对或点“重新识别当前文档”。',true);
  if(reading)return;
  // A confirmation applies only to the values present at the click.
  const revisions=fieldLinks.map(l=>l.serial);
  reading=true;
  return enqueue(async()=>{
   if(!fieldLinks.length)showKind();
   const groups=new Map();let headline='';
   tell('正在识别文档…');
   await Word.run(async ctx=>{
    const first=ctx.document.body.paragraphs.getFirstOrNullObject();
    first.load('text');
    const all=ctx.document.contentControls;all.load(fieldQuery);await ctx.sync();
    headline=first.isNullObject?'':first.text;
    const items=all.items.filter(c=>marked.test(c.tag));
    if(items.length>500)error('填写项超过 500 处，请拆分文档再填写。');
    for(const row of snapshot(items)){
     if(!groups.has(row.tag))groups.set(row.tag,[]);
     groups.get(row.tag).push(row);
    }
   });
   if(closed)return;
   if(pending()||fieldLinks.some((l,i)=>l.serial!==revisions[i])){
    fieldDoc=fieldLinks.length>0;
    return tell('识别期间有新输入，已保留填写内容。请核对后再重新识别。',true);
   }
   fieldDoc=false;id('styleSample').hidden=true;
   fieldLinks.forEach(l=>l.detach());fieldLinks=[];
   const container=id('fields');container.replaceChildren();
   await releaseOriginals();
   if(!groups.size){
    await readOriginals();
    fieldDoc=view==='edit';
    return;
   }
   const families=new Map();
   for(const [tag,rows] of groups){
    const key=tag.slice(0,12);
    if(!families.has(key))families.set(key,new Set());
    families.get(key).add(rows[0].title);
   }
   const engine=await loadEngine();
   const kinds=new Map();
   for(const [key,names] of families){
    const tags=[...groups.keys()].filter(t=>t.startsWith(key));
    kinds.set(key,names.has('主题')&&names.has('收文单位')?'工作联系函':engine.kindFor(tags,headline));
   }
   const formFor=kind=>kind===engine.forms?.dailyKind?engine.forms:
    kind&&kind===engine.forms?.handover?.kind?engine.forms.handover:
    kind&&kind===engine.forms?.groupReport?.kind?engine.forms.groupReport:null;
   let refreshReport;
   const editable=[];
   const fieldSets=new Map([...families.keys()].map(key=>[key,new Map()]));
   for(const [tag,rows] of groups){
    const first=rows[0],title=first.title||'填写项';
    const label=document.createElement('label'),input=document.createElement('textarea');
    label.htmlFor=input.id='field-'+tag;label.textContent=title;
    if(rows.length>1){
     const note=document.createElement('small');note.textContent='联动 '+rows.length+' 处';label.appendChild(note);
    }
    input.placeholder=title;input.maxLength=30000;
    const kind=kinds.get(tag.slice(0,12));
    const forms=formFor(kind),daily=!!forms;
    const family=tag.slice(0,12),familyFields=fieldSets.get(family);
    const blank=daily?'____':'〔'+title+'〕';
    const old=first.text,trimmed=old.replace(/\n$/,'');
    input.value=trimmed===blank||trimmed==='〔'+title+'〕'?'':trimmed;
    input.rows=/正文|情况|原因|内容|要求|反馈|安排/.test(title)||input.value.length>24?4:1;
    container.append(label,input);
    if(rows.some(r=>r.text!==old||r.locked||r.title!==first.title)){
     for(const r of rows)familyFields.set(r.title,null);
     input.readOnly=true;
     const hint=document.createElement('p');
     hint.textContent='同名位置内容不一致或已锁定。请在 Word 中核对后重新读取。';
     hint.className='conflict';container.appendChild(hint);continue;
    }
    const body=title==='正文'||title==='会议内容'&&kind==='会议纪要';
    const letter=kind==='工作联系函'&&body;
    const state={rows,tag,title,input,blank,daily,positions:forms?.positions?.get(title)||1};
    editable.push({state,familyFields,forms});
    if(familyFields.has(title))familyFields.set(title,null);
    else familyFields.set(title,state);
    if(daily&&forms.outputs.has(title)){
     input.readOnly=true;input.placeholder='自动计算';
     input.setAttribute('aria-description',forms===engine.forms.handover||forms===engine.forms.groupReport?'按查验汇报中的对应分组自动计算。':forms.outputs.get(title).detail?'按已填的加急户明细计算。':'按对应的累计和正式销项自动计算。');
     label.append('（自动）');continue;
    }
    const numeric=daily&&forms.numbers.has(title);
    const issue=engine.dispatch&&(kind==='通知'||kind===engine.dispatch.kind||kind===engine.jointDispatch)&&dispatchFields.get(title);
    if(numeric||issue&&issue[0]!=='prefix')input.inputMode='numeric';
    const normalizeIssue=issue&&((value)=>engine.dispatch.issuePart(issue[0],value));
    const validate=issue?value=>normalizeIssue(value)===null?issue[1]:'':numeric?value=>forms.numeric(title,value)!==null?'':
      (forms.numbers.get(title).startsWith('due')||['day','month'].includes(forms.numbers.get(title))?
       '请核对月、日或小时的范围。':'数量仅填 0 至 99999999 的整数，不确定请留空。'):null;
    const send=async value=>{
     const next=(issue?normalizeIssue(value):numeric?forms.numeric(title,value):value)||blank;
     const layout=body?engine.bodyLayout(kind,next):null;
     const linked=daily&&(forms.pairs.has(title)||forms.detailGroup(familyFields)?.keys.includes(title));
     const changes=new Map([[state,{next,layout}]]);
     const watch=new Set([state]);
     let note='';
     if(linked){
      const diff=dailyChanges(forms,familyFields,title,next,watch);
      note=diff.note;
      for(const [f,n] of diff.changes)changes.set(f,n);
     }
     await writeFields(watch,changes);
     if((numeric||issue)&&input.value===value)input.value=next===blank?'':next;
     refreshReport?.();
     return note;
    };
    fieldLinks.push(wire(input,send,validate));
    if(letter){
     input.rows=7;
     input.setAttribute('aria-description','每行一段，首行自动缩进两字，一级标题顶格。');
    }
   }
   const identities=new Map();
   for(const fields of fieldSets.values()){
    const keys=[...fields.keys()].filter(k=>/^(?:房号|楼栋及房号(?:（选填）)?|房屋编号|主送|收文单位|收文部门|称谓或主送|项目名称|项目及班组|汇报月份|汇报日期)$/.test(k));
    identities.set(fields,keys.map(k=>fields.get(k)));
   }
   for(const {state,familyFields,forms} of editable){
    const row=forms?.identities.get(state.title);
    state.context=[...identities.get(familyFields),...(row||[]).map(k=>familyFields.get(k))];
   }
   const form=fieldSets.size===1&&formFor([...kinds.values()][0]);
   if(form)refreshReport=dailyTools(form,[...fieldSets.values()][0],container);
   fieldDoc=true;
   id('fieldCount').textContent=groups.size+' 项 · 输入后自动同步';
   showKind(new Set(kinds.values()).size===1?[...kinds.values()][0]:'组合文稿');
   tell('');
  }).finally(()=>{reading=false});
 }
 async function disconnect(){
  if(!connected)return;
  const current=connected;connected=null;current.link.detach();
  id('selectionEditor').hidden=true;id('selected').value='';
  id('connect').disabled=false;
  await Word.run(current.range,async ctx=>{current.range.untrack();await ctx.sync()}).catch(()=>{});
 }
 function connect(){
  if(connected||connecting)return;
  connecting=true;id('connect').disabled=true;
  enqueue(async()=>{
   let range,old;
   const engine=await loadEngine();
   await Word.run(async ctx=>{
    range=ctx.document.getSelection().getRange('Whole');
    range.load('text');const part=range.getOoxml();await ctx.sync();
    old=range.text;
    if(!old?.trim()||old.length>6000||/[\r\n\v\u0007]/.test(old)||!onlyText(engine,part.value,old))
     error('请在同一段中选择格式一致的普通文字，避开修订、受保护内容、域、控件、图片或表格。');
    range.track();await ctx.sync();
   });
   if(closed){
    await Word.run(range,async ctx=>{range.untrack();await ctx.sync()});return;
   }
   const box=id('selected');
   id('selectionEditor').hidden=false;
   box.value=old;
   const live={range};
   live.link=wire(box,async value=>{
    await Word.run(live.range,async ctx=>{
     const prev=live.range;
     prev.load('text');const part=prev.getOoxml();await ctx.sync();
     if(prev.text!==old||!onlyText(engine,part.value,old))error('原选区内容、格式或编辑权限已改变，已暂停同步。');
     if(value===old)return;
     const updated=prev.insertText(value,'Replace');updated.track();prev.untrack();updated.load('text');
     await ctx.sync();live.range=updated;
     if(updated.text!==value)error('Word 回读与输入不一致，请核对原选区。');
     old=value;
    });
   },value=>!value.trim()||/[\r\n\v\u0007]/.test(value)?'选区保留为单段非空文字。请继续输入，原文已保留。':'');
   connected=live;if(view==='selection'){box.focus();tell('正在同步到原选区。')}
  }).finally(()=>{connecting=false;id('connect').disabled=!!connected});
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
   const daily=input===engine.forms.dailyKind;
   id('dailyRows').hidden=!daily;
   const options=daily?{work:id('dailyWorkRows').valueAsNumber,urgent:id('dailyUrgentRows').valueAsNumber,
    trades:id('dailyTradeRows').valueAsNumber}:undefined;
   const result=await engine.prepare(input,reduce,options);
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
  if(!ready?.canInsert)return;
  if(unsent()||connecting)return tell('请先处理尚未同步的输入，再载入模板。',true);
  const {file}=ready,created=typeof source==='string';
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
      if(blocked)error(blocked+'。请用「填写」识别原稿，或选择「在新文档中打开」。原稿未改动。');
      doc.insertFileFromBase64(data,'Replace');
     }
     await ctx.sync();
    });
    if(fresh)tell('已在新文档中打开。点「文书助手 → 填写」即可识别。');
    else{
     fieldDoc=false;
     if(created)await rememberCreated();
     switchTo('edit');
    }
   }finally{
    busy--;
    if(ready?.file===file){id('create').disabled=!api('1.3');id('insert').disabled=!api('1.5')}
    if(!fresh&&view==='edit'&&!fieldDoc)loadFields();
   }
  });
 }
 function listTemplates(choices){
  // A translated caption is never a routing key, even when two captions coincide.
  id('kinds').replaceChildren(...choices.map(o=>new Option(title(o.name),o.name)));
  id('kindCount').textContent=globalThis.letterWordLabels?.count(choices.length)??
   (choices.length?'共 '+choices.length+' 个模板':'没有匹配的模板。请换个关键词。');
 }
 function filter(){
  reset();
  const query=id('search').value.trim().toLowerCase();
  const choices=catalog.filter(o=>!query||[o.name,o.group,title(o.name),title(o.group)].join(' ').toLowerCase().includes(query));
  listTemplates(choices);
  if(!choices.length){id('dailyRows').hidden=true;tell('');return}
  id('kinds').selectedIndex=0;
  id('kinds').onchange();
 }
 let issuePane;
 function audienceVisible(show){
  id('byAudience').setAttribute('aria-pressed',String(show));
  id('audiencePanel').hidden=!show;
  id('dailyRows').hidden=true;
 }
 async function audience(){
  const ticket=++loadCatalog;
  source=null;reset();audienceVisible(true);
  id('importPanel').hidden=id('catalog').hidden=true;
  for(const key of ['browse','importFile'])id(key).setAttribute('aria-pressed','false');
  tell('正在打开起草工具…');
  try{
   const engine=await loadEngine();
   if(ticket!==loadCatalog)return;
   if(!issuePane)issuePane=engine.issueEditor(id('audiencePanel'),{
    action:'生成当前对象草稿',
    changed(){
     if(view==='templates'&&!id('audiencePanel').hidden){reset();source=null;tell('')}
    },
    prepare:async(d,mode,fresh)=>{
     const stage=loadCatalog;
     const file=await engine.issueFile(d);
     if(!fresh()||stage!==loadCatalog)return;
     await prepare(file);
     if(!fresh()||stage!==loadCatalog||source!==file)return;
     return ready?'已生成'+(mode==='developer'?'联系函':'通知')+'，请核对后打开或另存。':'生成未完成，请检查下方提示。';
    }
   });
   issuePane.refresh();issuePane.focus();
  }catch(e){if(ticket===loadCatalog)fail(e)}
 }
 async function browse(quick){
  audienceVisible(false);
  const ticket=++loadCatalog;
  source=null;reset();
  id('browse').setAttribute('aria-pressed','true');id('importFile').setAttribute('aria-pressed','false');
  id('importPanel').hidden=true;id('catalog').hidden=false;tell('正在打开模板…');
  try{
   catalog=(await loadEngine()).catalog;
   if(ticket!==loadCatalog)return;
   if(!quick){filter();return}
   id('search').value='';
   listTemplates(catalog);
   id('kinds').value=quick;
   if(!id('kinds').value)return filter();
   await prepare(quick);
   // Let the user choose row counts before inserting a daily report.
   if(ticket===loadCatalog&&source===quick&&ready?.canInsert&&api('1.5')&&id('dailyRows').hidden)openTemplate(false);
  }catch(e){if(ticket===loadCatalog)fail(e)}
 }
 function fromFile(){
  audienceVisible(false);
  ++loadCatalog;reset();source=null;
  id('browse').setAttribute('aria-pressed','false');id('importFile').setAttribute('aria-pressed','true');
  id('importPanel').hidden=false;id('catalog').hidden=true;
  id('filename').textContent='支持 .docx、.dotx、.模板.json';tell('');
 }
 let startFonts=null,mounted=false,requested=null;
 function open(mode){
  if(!mounted){requested=mode;return}
  checkUpdate();
  if(!mode||mode==='original')mode='edit';
  if(mode==='edit'&&!unsent())fieldDoc=false;
  switchTo(mode);
 }
 let auditView,auditNumber=0;
 function forgetAudit(){
  auditNumber++;auditView?.reset();auditView=null;
  id('auditPanel').replaceChildren();
 }
 async function toggleAudit(){
  forgetAudit();
  if(!id('hostAudit').open||view!=='layout')return;
  const root=id('auditPanel'),request=auditNumber;
  root.textContent='正在准备检查工具…';
  try{
   const engine=await loadEngine();
   if(request!==auditNumber||!id('hostAudit').open||view!=='layout')return;
   const current=wordSampler.canReadDocx(Office)?cancelled=>wordSampler.docx(Office,cancelled):null;
   auditView=engine.auditView(root,{current,waiting:()=>unsent()||reading||connecting});
   if(!current){
    const note=document.createElement('p');
    note.textContent='当前 Word 未提供完整副本读取，可先另存 DOCX 后选择文件。';
    root.prepend(note);
   }
  }catch(_){if(request===auditNumber)root.textContent='检查工具未载入，请关闭本节并重新打开。'}
 }
 function switchTo(mode){
  const quick=mode.startsWith('new:')?mode.slice(4):'';
  const action=mode==='import'||quick?'templates':mode;
  const key=['templates','edit','selection','inspect','layout','fonts'].includes(action)?action:'templates';
  if(view!==key){
   ++loadCatalog;
   if(view==='templates'){reset();source=null;id('file').value=''}
   if(view==='layout'){id('hostAudit').open=false;forgetAudit()}
   tell('');
  }
  view=key;
  const tools=['templates','edit','selection'].includes(key);
  id('host').hidden=id('layoutPanel').hidden=key!=='layout';
  id('fontPanel').hidden=key!=='fonts';
  id('inspectPanel').hidden=key!=='inspect';
  window.letterInspector?.setVisible(key==='inspect',loadEngine);
  id('workspace').hidden=!tools;
  for(const n of ['templates','edit','selection'])id(n+'Panel').hidden=key!==n;
  document.querySelector('footer').hidden=key==='edit';
  if(key==='templates')mode==='import'?fromFile():browse(quick);
  if(key==='edit'&&!fieldDoc&&!busy)loadFields();
  if(key==='fonts'){
   if(startFonts){startFonts();startFonts=null}
   else if(!id('fontRetry').disabled)id('fontRetry').click();
  }
 }
 async function rememberCreated(){
  const box=id('resume');
  if(id('resumeRow').hidden||box.checked||box.disabled)return;
  try{
   await Office.addin.setStartupBehavior(Office.StartupBehavior.load);
   box.checked=true;
  }catch(_){/* The template itself is already loaded. */}
 }
 async function followDocument(query){
  const api=Office.addin,behavior=Office.StartupBehavior;
  if(query.get('host')!=='ribbon'||!behavior||!api?.setStartupBehavior||!api.getStartupBehavior)return;
  try{
   const current=await api.getStartupBehavior();
   const box=id('resume');box.checked=current===behavior.load;
   id('resumeRow').hidden=false;
   box.onchange=async()=>{
    box.disabled=true;
    try{
     await api.setStartupBehavior(box.checked?behavior.load:behavior.none);
     tell('已更新此稿件的打开方式。保存文档后生效。');
    }catch(_){box.checked=!box.checked;tell('当前 Word 不能记住打开方式，可从功能区重新识别。',true)}
    finally{box.disabled=false}
   };
   if(box.checked&&!view){
    await api.showAsTaskpane();
    if(!view)open('edit');
   }
  }catch(_){id('resumeRow').hidden=true}
 }
 // Network traffic contains a build stamp only. Never reload over a draft
 // or a field that Word has refused to synchronise.
 let lastCheck=0;
 async function checkUpdate(){
  if(location.protocol!=='https:'||!window.letterRevision||Date.now()-lastCheck<60000)return;
  lastCheck=Date.now();
  try{
   const response=await fetch('version.json?t='+lastCheck,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',mode:'same-origin'});
   if(!response.ok)return;
   const next=await response.json(),button=id('refresh');
   if(!/^[a-f0-9]{16}$/.test(next.revision)||next.revision===window.letterRevision)return;
   button.hidden=false;
   button.onclick=()=>{
    if(unsent()||reading){button.textContent='请先处理尚未同步的输入';return}
    const url=new URL(location.href);
    url.searchParams.set('build',next.revision);
    url.searchParams.set('view','edit');
    location.replace(url.href);
   };
  }catch(_){/* Offline edits are unaffected. */}
 }
 function mount(fontCheck){
  startFonts=fontCheck;
  id('release').textContent=window.letterVersion||'';
  id('showInspector').hidden=!window.letterInspector;
  id('showInspector').onclick=()=>open('inspect');
  id('hostAudit').ontoggle=toggleAudit;
  let discard=false;
  const reload=id('reloadFields');
  const cancelDiscard=()=>{discard=false;reload.textContent=copy('office.rescan','重新识别当前文档')};
  id('fields').addEventListener('input',cancelDiscard);
  reload.onclick=()=>{
   if(!discard&&needsDiscard()){
    discard=true;reload.textContent='已保留输入，确认重新识别';
    tell('存在尚未写入 Word 的内容。请先复制需要保留的输入。再点一次会按 Word 当前内容重新读取。',true);
    return;
   }
   const confirmed=discard;cancelDiscard();loadFields(confirmed);
  };
  id('connect').onclick=connect;
  const stop=id('disconnect');
  let discardSelection=false;
  const cancelStop=()=>{discardSelection=false;stop.textContent=copy('office.stop','停止同步')};
  id('selected').addEventListener('input',cancelStop);
  stop.onclick=()=>{
   if(!connected)return;
   if(pending())return tell('请等待当前输入同步完成。');
   const {link}=connected,revision=link.serial;
   if(!discardSelection&&(link.invalid||link.stopped)){
    discardSelection=true;stop.textContent='确认放弃未写入的选区内容';
    return tell('选区内容尚未写入 Word。请先复制需要保留的输入，再点一次停止同步。',true);
   }
   cancelStop();
   enqueue(async()=>{
    if(connected?.link!==link||pending()||link.serial!==revision)return;
    await disconnect();tell('已停止同步。');
   });
  };
  id('browse').onclick=()=>browse();id('importFile').onclick=fromFile;id('byAudience').onclick=audience;
  id('choose').onclick=()=>{id('file').value='';id('file').click()};
  id('file').onchange=()=>{
   const f=id('file').files[0];if(!f||view!=='templates'||id('importPanel').hidden)return;
   id('filename').textContent=f.name;prepare(f);
  };
  id('reduce').onclick=()=>prepare(source,true);
  id('insert').onclick=()=>openTemplate(false);id('create').onclick=()=>openTemplate(true);
  id('kinds').onchange=()=>prepare(id('kinds').value);
  id('dailyRows').oninput=()=>prepare(id('kinds').value);
  let searchTimer;
  id('search').oninput=()=>{
   clearTimeout(searchTimer);reset();
   const ticket=loadCatalog;
   searchTimer=setTimeout(()=>{if(ticket===loadCatalog&&catalog)filter()},140);
  };
  window.addEventListener('pagehide',()=>{
   window.letterInspector?.setVisible(false);
   closed=true;reset();forgetAudit();++loadCatalog;clearTimeout(searchTimer);
   for(const link of links)link.detach();
   disconnect();releaseOriginals();
  });
  mounted=true;
  const query=new URLSearchParams(location.search);
  if(query.get('host')!=='ribbon'||query.has('build')||requested)open(requested||query.get('view')||'edit');
  followDocument(query);
  checkUpdate();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkUpdate()});
  if(Office.addin?.onVisibilityModeChanged){
   Office.addin.onVisibilityModeChanged(event=>{
    window.letterInspector?.setVisible(event.visibilityMode==='Taskpane'&&view==='inspect',loadEngine);
    if(event.visibilityMode!=='Taskpane')return;
    checkUpdate();
    if(!view)open('edit');
   }).catch(()=>{});
  }
 }
 const syncState=()=>({pending:pending()||reading,unsent:unsent()});
 return {mount,open,checkBlank,syncState};
})();
