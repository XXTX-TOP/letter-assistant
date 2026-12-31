// One local snapshot per source. Never use the active editor's session or save target.
;(()=>{
 'use strict';
 const profiles=['office','reference','paper'],pageSize=36,byteLimit=48*1024*1024;
 const check=(ok,message='原稿和预演无法逐段对应，已停止生成。')=>{if(!ok)throw Error(message)};
 const fail=e=>e?.message||'处理失败，请重试。';
 const key=name=>name.normalize('NFC').toLowerCase();
 const api=()=>globalThis.letterSmartFormat;
 // Freeze the editor's accepted roles once, never its page geometry. A missing
 // role is intentionally unavailable, not an invitation to use a preset.
 function currentStyle(){
  const value=globalThis.letterStyles?.current?.();
  if(!value)return null;
  check(value.format==='letter-styles/1'&&typeof value.name==='string'&&
   value.profile&&Object.keys(value.profile).length,'请重新选用有效的段落规则。');
  const profile={};
  for(const [role,style] of Object.entries(value.profile)){
   const sample=wordReview.styleSample(style);
   check(Object.hasOwn(api().roles,role)&&sample&&Object.keys(style).length===Object.keys(sample.style).length,
    '当前段落规则不兼容，请重新选用。');
   profile[role]=Object.freeze(sample.style);
  }
  const latin=Object.freeze({...value.latin});
  const footer=value.footer?Object.freeze({...value.footer}):null;
  return Object.freeze({name:value.name,profile:Object.freeze(profile),latin,footer});
 }
 // Only gate the obvious conflicts here. The footer writer owns the full
 // package, section, available space and field checks on the final copy.
 function footerRow(doc,footer,index){
  const {original:src,blocks}=doc,{pkg}=src;
  const row={id:'footer',index,footer:true,label:'仅为本稿副本添加页码'};
  const skip=reason=>({...row,reason:'页码不可用 · '+reason});
  if(pkg.headers.size||pkg.footers.size||pkg.paths.some(p=>/^word\/(?:_rels\/)?(?:header|footer)/i.test(p))||
   ['headerReference','footerReference','titlePg'].some(k=>pkg.doc.getElementsByTagNameNS('*',k).length))
   return skip('原有页眉、页脚或首页设置保留不变');
  const section=wordStyle.child(wordStyle.child(pkg.doc.documentElement,'body'),'sectPr');
  const cols=wordStyle.child(section,'cols');
  if(src.box.sections!==1||!section||src.box.w>=src.box.h||src.media.length||src.content.some(p=>p.kind!=='p')||
   cols&&(cols.childElementCount||(wordStyle.attr(cols,'num')||'1')!=='1'))
   return skip('仅支持单节、单栏、纵向的纯文字稿');
  if(!blocks.some(b=>b.kind==='paragraph'&&!b.locked&&b.text.trim())||
   !blocks.every(b=>b.kind==='paragraph'&&!b.locked||letterFormatSource.readonlyByline(src,b)))
   return skip('含签署、锁定或特殊内容');
  if(typeof wordSections==='undefined'||typeof globalThis.letterFooterCopy?.apply!=='function')
   return skip('未载入页码组件');
  const position={center:'居中',inside:'内侧（奇左偶右）',outside:'外侧（奇右偶左）',left:'靠左',right:'靠右'};
  const pattern={number:'数字页码',dash:'— 页码 —',of:'第 X 页 共 Y 页'};
  return {...row,patch:{footer},before:'无页眉页脚',
   after:[position[footer.position],pattern[footer.style],footer.font,footer.size+' 磅'].join(' · ')};
 }
 function choices(doc,selected){
  // Missing entries would let the engine auto-select other paragraphs.
  return new Map(doc.blocks.map(b=>[b.id,{use:selected.has(b.id)}]));
 }
 function inspect(doc,item){
  const custom=item.profile==='current'?item.rule.profile:null;
  const src=doc.original,eligible=new Set();
  check(!doc.guarded,'已签发、受保护或无法确认保护状态，仅可保留原件。');
  check(!src.unsupported&&[0,1].includes(src.box.sections)&&!src.locked,
   '存在不支持的结构、跨段域或多节版式，无法确认完整性。请用 Word 处理。');
  check(doc.blocks.length===doc.prediction.rows.length);
  const spans=src.spans(),tables=src.tables?.length&&globalThis.letterTableCopy?
   new Map(letterTableCopy.inspect(src).map(info=>[src.tables[info.index],info])):null;
  const rows=doc.blocks.map((b,i)=>{
   const row=doc.prediction.rows[i],p=src.content[i];
   const item={id:b.id,index:i,text:b.text,label:api().roles[api().initial(row)]};
   check(row.id===b.id);
   if(p?.kind==='table'&&tables?.has(p)&&b.kind==='table'){
    const table=tables.get(p);
    check(b.id==='w:'+i);
    item.label=table.summary;
    item.table=table.index;
    item.text=table.summary;
    if(!table.eligible)item.reason=table.reason;
    else{
     item.patch={table:table.index};
     item.before='保留原表内容、列宽及行列顺序';
     item.after='改为三线表 · 表顶、首行下方与表底三条横线';
    }
   }else if(b.locked||b.kind!=='paragraph'||!b.text.trim()){
    item.reason=({image:'图片',table:'表格',protected:'受保护内容或落款'})[b.kind]||
     (b.text.trim()?'文档结构无法安全定位':'空段');
   }else if(row.uncertain!==false||!item.label){
    item.reason='识别不确定 · '+row.reason;
   }else{
    check(b.id==='w:'+i&&p?.kind==='p'&&p.editable&&!p.cell&&p.text()===b.text&&spans.has(p.node));
    if(b.numbering||p.style.listLayout||p.style.prefix)item.reason='保留编号与列表缩进';
    else if(custom&&!Object.hasOwn(custom,api().initial(row)))item.reason='当前规则未选用此类段落';
    else eligible.add(b.id);
   }
   return item;
  });
  const plan=custom?letterFormatPlan.plan(doc.blocks,doc.prediction.rows,custom,eligible,item.rule.latin):
   api().plan(doc,item.profile,null,choices(doc,eligible));
  const planned=new Map(plan.changes.map(c=>[c.id,c]));
  for(const item of rows){
   if(item.reason||item.table!==undefined)continue;
   const style=src.content[item.index].style,change=planned.get(item.id),after=change?.after;
   if(!after||!wordReview.compatible(after)){item.reason='无需调整或样式冲突';continue}
   item.patch=wordReview.applicable(after,style);
   item.before=wordStyle.description(style);
   item.after=wordStyle.description(item.patch);
   if(change.latin){
    item.latin=change.latin;item.latinOnly=change.latinOnly;
    item.after+=' · 西文 '+item.latin;
   }
  }
  // Quote corrections affect text. Append separate, individually confirmed
  // pairs so that no paragraph or "select all styles" action enables them.
  if(globalThis.letterQuoteCopy&&rows.some(r=>/["']/u.test(r.text))){
   for(const q of letterQuoteCopy.inspect(src)){
    const origin=rows[q.slot];
    if(!origin||origin.text.slice(q.start,q.end)!==q.before)continue;
    const label='第 '+(q.slot+1)+' 段 · 第 '+(q.start+1)+' 位 · 成对引号';
    rows.push({id:'q:'+q.slot+':'+q.start,index:rows.length,quote:q,label,
     text:origin.text.slice(Math.max(0,q.start-16),q.end+16),patch:{quotes:true},before:q.before,after:q.after});
   }
  }
  // Append without shifting the original paragraph and quotation slots.
  if(custom&&item.rule.footer)rows.push(footerRow(doc,item.rule.footer,rows.length));
  return rows;
 }
 const isParagraph=r=>!r.footer&&!r.quote&&r.table===undefined;
 async function read(item){
  check(/\.docx$/i.test(item.file.name),'仅支持普通 .docx 文件，请先在 Word 中另存。');
  // Snapshot before preflight: replacing a file on disk cannot change a confirmed job.
  if(!item.source){
   item.source=new File([await item.file.arrayBuffer()],item.file.name,{type:item.file.type});
  }
  return api().file(item.source);
 }
 async function verify(source,rows,result){
  check(result.count===rows.length&&result.blob instanceof Blob,
   '副本与原件相同或段数有误，已拦截。');
  const copy=await wordSource.open(new File([result.blob],result.name));
  check(copy.paras.length===source.paras.length&&copy.paras.every((p,i)=>p.text()===source.paras[i].text())&&
   copy.media.length===source.media.length&&copy.box.sections===source.box.sections,
   '副本的正文、图片数或节数不匹配，已拦截。');
  check(JSON.stringify(source.pkg.paths)===JSON.stringify(copy.pkg.paths),'副本部件清单变化，已拦截。');
  // Reconstruct the only permitted XML changes from the confirmed plan. This
  // also protects tables and unselected XML that have no text representation.
  const spans=source.spans(),xml=source.pkg.source,parts=[],serializer=new XMLSerializer();
  let last=0;
  for(const row of rows){
   const p=source.content[row.index],[a,b]=spans.get(p.node)||[];
   check(last<=a&&a<b&&p.text()===row.text);
   const node=p.node.cloneNode(true);
   wordStyle.apply(node,row.patch);
   parts.push(xml.slice(last,a),serializer.serializeToString(node));
   last=b;
  }
  parts.push(xml.slice(last));
  check(parts.join('')===copy.pkg.source,'副本与勾选的格式或原稿不符，已拦截。');
  // Matching paths alone cannot prove headers, numbering or images are intact.
  // Compare one pair at a time with the queue byte budget per unpacked member.
  for(const path of source.pkg.paths){
   if(path==='word/document.xml')continue;
   const before=await source.pkg.resource(path,byteLimit);
   const after=await copy.pkg.resource(path,byteLimit);
   const message='非正文部件发生变化，已拦截。';
   check(before.length===after.length,message);
   for(let i=0;i<before.length;i++)if(before[i]!==after[i])throw Error(message);
  }
  // This only answers whether the paragraph pass changed the main part.
  // Explicitly selected Latin fonts, tables or quotes may still need work.
  return copy.pkg.source!==xml;
 }
 // The smart-format "custom" preset is body-only and derives other roles.
 // For sparse, individually approved role styles pass only their exact overrides.
 async function writeSelected(source,rows,name){
  const overrides=new Map(rows.map(r=>[source.content[r.index],r.patch]));
  let count=0;
  const paras=source.paras.map(p=>{
   if(!overrides.has(p))return p;
   count++;
   return {...p,override:overrides.get(p)};
  });
  check(count===rows.length);
  return {name,count,blob:await wordSource.save({...source,paras})};
 }
 async function generate(item){
  const doc=await read(item),rows=inspect(doc,item).filter(r=>item.selected.has(r.id));
  check(rows.length&&rows.length===item.selected.size&&rows.every(r=>r.patch&&
   JSON.stringify(r)===JSON.stringify(item.rows[r.index])));
  const paragraphs=rows.filter(r=>isParagraph(r)&&!r.latinOnly);
  const footer=rows.find(r=>r.footer);
  const pairs=rows.filter(r=>r.quote).map(r=>r.quote);
  const tables=rows.filter(r=>r.table!==undefined).map(r=>r.table);
  const western=rows.filter(r=>r.latin).map(r=>({slot:r.index,text:r.text,font:r.latin}));
  let blob=item.source;
  if(paragraphs.length){
   const result=item.profile==='current'?await writeSelected(doc.original,paragraphs,item.name):
    await api().output(doc,item.profile,null,choices(doc,new Set(paragraphs.map(r=>r.id))),item.id);
   if(await verify(doc.original,paragraphs,result))blob=result.blob;
  }
  // Each optional stage takes the last verified output and checks its exact
  // allowed XML changes, all unchanged package parts and a fresh readback.
  if(western.length){
   const styled=await letterLatinCopy.apply(blob,western);
   // An unchanged Latin pass can return a fresh File around the same XML.
   // Keep the original sentinel unless a verified stage made a real edit.
   if(blob!==item.source||(await wordArchive.open(new File([styled],item.name))).source!==doc.original.pkg.source)
    blob=styled;
  }
  if(tables.length)blob=await letterTableCopy.apply(blob,tables);
  if(pairs.length)blob=await letterQuoteCopy.apply(blob,pairs);
  // Never let a partial paragraph-only result escape on a footer error.
  if(footer){
   try{
    const copy=await globalThis.letterFooterCopy.apply(blob,footer.patch.footer);
    check(copy instanceof Blob&&copy.size&&copy!==blob,'未生成页码副本。');
    blob=copy;
   }catch(e){throw Error('页码未写入。'+fail(e)+' 请核对页码设置或取消勾选后重试。')}
  }
  check(blob!==item.source,paragraphs.length?'选中段落已符合规则，未生成重复原件。':'所选内容已符合规则，保留原件。');
  return blob;
 }

 // Allowlisted diagnostics only: exceptions can include source text or paths.
 // The on-screen number links an anonymous package entry to the local original.
 function reportRow(x){
  const row={id:x.id,selected:x.selected.size};
  if(x.blob){
   return {...row,status:'已回读',file:'套版副本-'+x.id+'.docx',
    ...(x.error?{reason:'单份另存未完成',retry:'可从本包取用或重新另存'}:{})};
  }
  if(x.error){
   if(x.error.startsWith('页码未写入。'))return {...row,status:'失败',reason:'页码写入或核验未通过',retry:'核对或取消本件页码后重试'};
   const reason=/非正文部件发生变化/.test(x.error)?'非正文部件变化':
    /段落已符合规则/.test(x.error)?'段落已符合规则':
    /部件过大/.test(x.error)?'文档部件超过核验上限':
    x.rows.length?'生成或副本校验未通过':
    !/\.docx$/i.test(x.file.name)?'文件类型不支持':
    /保护|签发|签名|加密/.test(x.error)?'文档受保护或保护状态不明':
    /多节|不支持|结构/.test(x.error)?'结构不支持':'原稿读取或预检失败';
   return {...row,status:'失败',reason,retry:x.rows.length?'核对选段后仅重试本件':'核对普通 DOCX 原稿后重试预检'};
  }
  const eligible=x.rows.some(r=>r.patch);
  return {...row,status:'未收录',reason:x.selected.size?'待确认生成':eligible?'未选段':'没有可安全调整的段落',
   retry:eligible?'勾选并核对生成后重新打包':'核对文档结构或更换段落规则'};
 }
 async function bundle(items){
  const rows=items.map(reportRow),files=[];
  rows.forEach((row,i)=>{
   if(row.file)files.push({name:row.file,data:items[i].blob});
  });
  check(files.length,'请先核对并生成副本。');
  files.push({name:'套版清单.json',data:JSON.stringify({format:'word-batch/1',included:files.length,rows},null,2)});
  return globalThis.letterBatchWorkbook.zip(files);
 }

 function el(tag,text,cls){
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  if(cls)node.className=cls;
  return node;
 }
 function button(label,click,disabled=false){
  const b=el('button',label);b.type='button';b.disabled=disabled;b.onclick=click;return b;
 }
 let panel;
 function open(){
  if(panel?.open)return;
  check(api()&&typeof wordSource!=='undefined'&&typeof wordStyle!=='undefined'&&typeof download==='function',
   '请先载入 Word 导入、智能排版和另存模块。');
  const rule=currentStyle();
  const dlg=panel=el('dialog'),items=[];
  dlg.id='letterWordBatch';dlg.setAttribute('aria-labelledby','wbTitle');
  let active,serial=0,busy=false,confirming=null;
  const head=el('header'),title=el('h2','Word 选段套版'),foot=el('footer');
  const split=el('div',null,'wb-split'),files=el('nav'),detail=el('section');
  const status=el('div',null,'wb-status'),input=el('input');
  title.id='wbTitle';files.setAttribute('aria-label','原稿与副本');
  status.setAttribute('role','status');
  input.type='file';input.accept='.docx';input.multiple=true;input.hidden=true;
  const add=button('添加 Word',()=>input.click()),close=button('关闭',()=>dlg.close());
  head.append(title,add,close,input);
  split.append(files,detail);
  dlg.append(head,el('p','只处理勾选项。简单表格须单独勾选才会改成三线表。自动编号、图片及复杂结构保留原样。关闭前请逐份另存或导出 ZIP，包内按面板序号列出处理结果。'),split,status,foot);
  // A document-level drop handler would otherwise open a new active draft.
  const blockDrop=e=>{if(dlg.open){e.preventDefault();e.stopPropagation()}};
  for(const name of ['dragover','drop'])window.addEventListener(name,blockDrop,true);
  dlg.onkeydown=e=>{
   e.stopPropagation();
   if((e.ctrlKey||e.metaKey)&&['s','o'].includes(e.key.toLowerCase()))e.preventDefault();
  };
  dlg.oncancel=e=>{if(busy||confirming){e.preventDefault();if(!busy){confirming=null;render()}}};
  dlg.onclose=()=>{
   for(const name of ['dragover','drop'])window.removeEventListener(name,blockDrop,true);
   items.length=0;active=confirming=null;dlg.remove();if(panel===dlg)panel=null;
  };
  const pending=()=>items.filter(x=>x.selected.size&&!x.blob);
  const count=x=>x.selected.size+' / '+x.rows.length+' 项';
  function list(){
   files.replaceChildren();
   const shown=confirming||items;
   shown.forEach(x=>{
    const b=button(x.id+' · '+x.file.name,()=>{
     active=x;render();files.querySelector('[aria-current=true]')?.focus();
    },busy);
    b.setAttribute('aria-current',String(x===active));
    b.append(el('small',x.state+' · '+count(x)+(x.selected.has('footer')?' · 含页码':'')));
    if(x.name)b.append(el('small','→ '+x.name));
    files.append(b);
   });
  }
  function actions(){
   const jobs=confirming||pending(),n=jobs.reduce((sum,x)=>sum+x.selected.size,0);
   add.disabled=busy||!!confirming;close.disabled=busy;
   foot.replaceChildren();
   if(confirming){
    foot.append(button('返回选段',()=>{confirming=null;render()},busy),
     button('确认生成 '+jobs.length+' 份副本',()=>run(jobs,produce),busy||!n));
   }else{
    const ready=items.filter(x=>x.blob).length;
    if(ready){
     if(typeof globalThis.letterBatchWorkbook?.zip==='function'){
      const zip=button('导出 ZIP（'+ready+' 份）',exportZip,busy);
      zip.title='只打包已核对的副本和逐项清单，按本面板序号命名';
      zip.className='wb-zip';foot.append(zip);
     }else foot.append(el('small','未加载打包组件，请逐份另存。'));
    }
    foot.append(el('span','待生成 '+jobs.length+' 份 · '+n+' 项'),
     button('核对所选',()=>{confirming=jobs;active=jobs[0];render()},busy||!n));
   }
   foot.lastChild.className='wb-primary';
   globalThis.letterWorkbenchRefresh?.(dlg);
  }
  function render(){
   try{display()}finally{globalThis.letterWorkbenchRefresh?.(dlg)}
  }
  function display(){
   list();actions();detail.replaceChildren();detail.scrollTop=0;
   if(!active){
    detail.append(el('h3','添加一份或多份普通 .docx 文档'),el('p','先逐份预检，再勾选标题或正文。默认不选中任何段落。'));
    return;
   }
   const x=active,bar=el('div',null,'wb-bar');
   const frozen=busy||!!confirming||!!x.blob;
   detail.append(el('h3',x.id+' · '+x.file.name),bar);
   if(x.rows.length){
    const profile=el('select');
    profile.setAttribute('aria-label','本文件套版样式');
    if(rule)profile.add(new Option('已选规则 · '+rule.name,'current'));
    profiles.forEach(id=>profile.add(new Option(api().choices[id],id)));
    profile.value=x.profile;profile.disabled=frozen;
    profile.onchange=()=>{x.profile=profile.value;x.selected.clear();run([x],scan)};
    bar.append(profile);
   }
   if(!busy&&!confirming){
    if(x.blob)bar.append(button('另存副本',()=>run([x],save)));
    else if(x.error)bar.append(button(x.rows.length?'仅重试本件':'重试预检',()=>{
     if(x.rows.length){confirming=[x];render()}else run([x],scan);
    }));
    bar.append(button('移除',()=>{
     const i=items.indexOf(x);items.splice(i,1);active=items[i]||items[i-1];status.textContent='';render();
    }));
   }
   if(x.profile==='current')detail.append(el('small','沿用选定的段落规则，保留原稿纸张、页边距和网格。'+(x.rule.footer?'页码需逐稿勾选。':'')));
   if(x.name)detail.append(el('p','副本名 · '+x.name));
   if(x.error)detail.append(el('p',x.error,'wb-error'));
   if(!x.rows.length){if(x.state==='已预检')detail.append(el('p','文档没有可选段落。'));return}
   const visible=confirming||x.blob?x.rows.filter(r=>x.selected.has(r.id)):x.rows.slice();
   if(visible.at(-1)?.footer)visible.unshift(visible.pop());
   if(!visible.length){detail.append(el('p','本文件未选段，将跳过。'));return}
   if(!x.rows.some(r=>r.patch))detail.append(el('p','没有可安全调整的段落，保留原件。'));
   if(!frozen&&x.rows.some(r=>r.patch)){
    for(const [label,condition,clear] of [['选中可用正文',r=>r.label===api().roles.body],['选中全部可用段落',isParagraph],['清空选择',()=>false,true]]){
     bar.append(button(label,()=>{
      x.selected=new Set(x.rows.filter(r=>r.patch&&(condition(r)||
       (!clear&&!isParagraph(r)&&x.selected.has(r.id)))).map(r=>r.id));
      x.reviewPage=0;x.error='';x.state='已预检';render();
     }));
    }
   }
   if(visible.some(isParagraph))detail.append(el('small','原稿列示主要文字样式。套版统一选中段的东亚字体和字号，保留原文与行内强调。核对时显示样式示意，字体和分页以 Word 为准。'));
   if(visible.some(r=>r.quote))detail.append(el('small','引号修正会改动文字，须在末尾逐对勾选。行政编号、引用和原稿均需复核。'));
   const start=confirming||x.blob?x.reviewPage:x.page;
   if(visible.length>pageSize){
    const turn=to=>{if(confirming||x.blob)x.reviewPage=to;else x.page=to;render()};
    const pages=el('div',null,'wb-bar');
    pages.append(button('上一页',()=>turn(start-pageSize),busy||!start),
     el('span',(start+1)+'–'+Math.min(start+pageSize,visible.length)+' / '+visible.length),
     button('下一页',()=>turn(start+pageSize),busy||start+pageSize>=visible.length));
    detail.append(pages);
   }
   for(const r of visible.slice(start,start+pageSize)){
    const line=el('div',null,'wb-row'),label=el('label'),box=el('input');
    box.type='checkbox';box.disabled=frozen||!r.patch;box.checked=x.selected.has(r.id);
    box.setAttribute('aria-label',r.quote||r.footer?r.label:r.table!==undefined?'表 '+(r.table+1)+' 转为三线表':'第 '+(r.index+1)+' 段');
    box.onchange=()=>{
     if(box.checked)x.selected.add(r.id);else x.selected.delete(r.id);
     x.error='';x.state='已预检';x.reviewPage=0;list();actions();
    };
    label.append(box,el('strong',(r.footer?'':String(r.index+1)+' · ')+(r.reason||r.label)));
    line.append(label);
    if(r.text&&!confirming&&!x.blob)line.append(el('div',r.text,'wb-text'));
    if(r.patch)line.append(el('small','原稿 · '+r.before),el('small','套版 · '+r.after,'wb-after'));
    if((confirming||x.blob)&&r.patch&&isParagraph(r)){
     const s=r.patch,sample=el('div',r.text,'wb-text wb-sample');
     // Only use validated profile values, never font names from imported XML.
     sample.style.fontFamily=(r.latin?'"'+r.latin+'",':'')+'"'+s.font+'",serif';
     sample.style.fontSize=s.size+'pt';
     if(s.line)sample.style.lineHeight=s.rule==='auto'?String(s.line/240):s.line/20+'pt';
     if(s.align)sample.style.textAlign=['both','distribute'].includes(s.align)?'justify':s.align;
     if(s.align==='distribute')sample.style.textAlignLast='justify';
     sample.style.textIndent=s.chars?s.chars/100+'em':s.indent/20+'pt';
     line.append(sample);
    }
    detail.append(line);
   }
  }
  async function scan(x){
   x.state='预检中';x.rows=[];x.page=x.reviewPage=0;
   const doc=await read(x);
   x.rows=inspect(doc,x);x.state='已预检';
  }
  async function produce(x){
   x.state='生成并回读中';
   x.blob=await generate(x);x.state='已回读，待另存';
  }
  async function exportZip(){
   if(busy||confirming)return;
   busy=true;render();
   status.textContent='正在整理已回读的副本和逐项清单…';
   try{
    const archive=await bundle(items);
    check(archive instanceof Blob&&archive.size>0,'未生成有效的 ZIP 文件。');
    const saved=await (globalThis.saveWorkbenchCopy||download)(archive,'Word套版副本.zip');
    check(saved!==false,'已取消或未能保存 ZIP。');
    status.textContent=(saved===true?'已收到 ZIP 保存回执。':'已请求另存 ZIP，请核对文件。')+
     '副本按面板序号命名，未收录原因见套版清单。';
   }catch(e){
    status.textContent=fail(e)+' 已保留核对结果，可重试打包或逐份另存。';
   }finally{busy=false;render()}
  }
  async function save(x){
   x.state='请求另存中';
   const saved=await (globalThis.saveWorkbenchCopy||download)(x.blob,x.name);
   check(saved!==false,'已取消或保存失败，可重新另存。');
   x.state=saved===true?'已收到保存回执':'已请求另存，请核对文件';
  }
  async function run(jobs,operation){
   if(busy||!jobs.length)return;
   busy=true;confirming=null;
   let failed=0,firstError;
   for(const [i,x] of jobs.entries()){
    x.error='';active=x;
    const work=operation(x);
    status.textContent=x.state+' · '+(i+1)+' / '+jobs.length;
    render();
    try{await work}
    catch(e){
     failed++;firstError??=x;
     x.error=fail(e);x.state=operation===scan?'预检未通过':operation===save?'请重试另存':'生成失败';
    }
   }
   busy=false;active=firstError||jobs[0];
   status.textContent=(operation===scan?'预检':operation===save?'另存请求':'生成并回读')+'结束 · '+jobs.length+' 份，失败 '+failed+' 份。'+
    (operation===produce?'请另存已回读的副本。':operation===save?active.state:'');
   render();
  }
  input.onchange=()=>{
   const picked=Array.from(input.files);input.value='';
   if(!picked.length||busy||confirming)return;
   const total=items.concat(picked.map(file=>({file}))).reduce((n,x)=>n+x.file.size,0);
   if(items.length+picked.length>20||total>byteLimit){
    status.textContent='未添加。为限制内存占用，每次最多 20 份、合计 48 MB，请分批添加。';return;
   }
   const names=new Set(items.flatMap(x=>[key(x.file.name),key(x.name)]));
   if(picked.some(file=>items.some(x=>key(x.name)===key(file.name)))){
    status.textContent='未添加。新原稿与待另存的副本同名，请另开一批。';return;
   }
   picked.forEach(f=>names.add(key(f.name)));
   const jobs=picked.map(file=>{
    const id=++serial,stem=Array.from(file.name.replace(/\.docx$/i,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_')).slice(0,52).join('')||'文稿';
    let n=0,name;
    do{name=stem+'-套版副本-'+id+(n?'-'+n:'')+'.docx';n++}while(names.has(key(name)));
    names.add(key(name));
    return {id,file,name,rule,profile:rule?'current':'office',state:'等待预检',rows:[],selected:new Set()};
   });
   items.push(...jobs);run(jobs,scan);
  };
  render();document.body.append(dlg);dlg.showModal();
 }
 globalThis.letterWordBatch=Object.freeze({open});
})();
