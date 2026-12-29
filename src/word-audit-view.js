// Shared by the desktop, the Word pane and the standalone offline reader.
// A result describes one immutable read, never a live approval or a save.
function wordAuditView(root,{current,caption,save,waiting}={}){
 const api=wordAudit;
 const el=(tag,text='',cls='')=>{
  const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
 };
 const button=(text,cls)=>{const b=el('button',text,cls);b.type='button';return b};
 const hint=text=>el('p',text,'auditHint');
 const block=(name,open=false)=>{
  const d=el('details','','auditBlock');d.open=open;d.append(el('summary',name));return d;
 };
 const pairs=items=>{
  const dl=el('dl','','auditList');
  for(const [key,value] of items)dl.append(el('dt',key),el('dd',value));
  return dl;
 };
 const measure=t=>Number.isFinite(t)?(t*25.4/1440).toFixed(2)+' mm · '+t+' twip':'待核';
 const bytes=v=>v>=1048576?(v/1048576).toFixed(2)+' MiB':v>=1024?(v/1024).toFixed(1)+' KiB':v+' B';
 const fields=el('div','','auditTools'),profile=el('select'),upload=el('input');
 const inspect=button(caption||'检查当前 Word','primary'),choose=button('选择 DOCX 检查','auditChoose'),clear=button('清除结果','auditClear');
 const label=el('label','对照版式','auditLabel'),status=el('p','','auditStatus'),out=el('div','','auditResults');
 profile.add(new Option('仅查看文件设置',''));
 for(const [key,name] of Object.entries(api.names))profile.add(new Option('联系函 · '+name,key));
 profile.setAttribute('aria-label','对照版式');
 label.append(profile);
 upload.className='auditInput';upload.type='file';upload.accept='.docx';upload.hidden=true;
 status.setAttribute('role','status');
 inspect.hidden=!current;
 fields.append(inspect,choose,clear,upload);
 root.classList.add('wordAudit');
 root.replaceChildren(hint(current?'只读一次完整文件副本，在本机核对。修改后请重新检查。':'文件留在本机。只读一次所选副本，修改后请重新检查。'),
  fields,label,status,out);
 function pageBox(container,sections){
  const comparisons=sections.map(sec=>api.compare(sec.box,profile.value));
  const diffs=comparisons.filter(d=>d.length).length;
  const selected=profile.value;
  container.replaceChildren();
  if(!sections.length){container.append(hint('当前未能核对分节。'));return}
  if(selected){
   const match=el('p',api.names[selected]+' · '+(diffs?diffs+' 节有差异或缺值':'已读取的各节纸张和边距一致'),'auditCompare');
   container.append(match,hint('按文件保存的 twip 精确对照。页脚距边界和下边距分别核对。实际页数请用 Word 检查。'));
  }else container.append(hint('可在上方选择一款联系函版式，对照纸张及 6 个边距值。'));
  const list=el('div'),more=button('继续查看分节');
  let offset=0;
  function show(){
   const last=Math.min(offset+8,sections.length);
   for(;offset<last;offset++){
    const sec=sections[offset],diff=comparisons[offset];
    const name='第 '+sec.index+' 节'+(diff.length?' · '+diff.length+' 项需核对':'');
    const box=sections.length>1?block(name,sections.length<=3||offset===0):el('div');
    const details=Object.entries(api.titles).map(([k,title])=>{
     const difference=diff.find(x=>x.key===k);
     return [title,measure(sec.box[k])+(difference?'，参考 '+measure(difference.expected):'')];
    });
    box.append(pairs(details),pairs(sec.rows.map(r=>[r.label,r.value])));
    for(const warning of sec.warnings)box.append(hint(warning));
    list.append(box);
   }
   more.hidden=last>=sections.length;
  }
  more.onclick=show;show();container.append(list,more);
 }
 function paragraphs(target,result){
  const status=hint(''),contents=el('div'),controls=el('div','','auditTools');
  const prev=button('上一组'),next=button('下一组'),jump=el('input'),go=button('定位');
  const track=[];
  let offset=0;
  jump.type='number';jump.inputMode='numeric';jump.step=1;jump.min=1;jump.max=result.first.total;
  jump.setAttribute('aria-label','起始段落序号');
  controls.append(prev,jump,go,next);
  status.setAttribute('role','status');
  target.append(hint('按文档顺序编号，含表格内段落。这里只列声明来源，实际显示还受宿主及本机字体影响。'),controls,status,contents);
  function render(first){
   if(!Number.isSafeInteger(first)||first<0||first>=result.first.total){
    status.textContent='请输入 1 至 '+result.first.total+' 的段落序号。';return;
   }
   const page=first?result.source(first):result.first;
   offset=first;prev.disabled=first===0;next.disabled=!page.truncated;
   const last=first+page.paragraphs.length;
   status.textContent='第 '+(first+1)+'–'+last+' 段，共 '+page.total+' 段。本组 '+page.unresolved+' 段有待核项。';
   jump.value=first+1;
   contents.replaceChildren();
   for(const row of page.paragraphs){
    const part=block('第 '+row.index+' 段'+(row.style?' · '+row.style:'')+(row.warnings.length?' · 待核':''),row.index===first+1);
    if(row.chain.length)part.append(hint('样式继承顺序　'+row.chain.join(' → ')));
    part.append(pairs(row.values.map(v=>[v.label,v.value+' · '+v.source])));
    if(!row.values.length)part.append(hint('未读到明确的段落或字体设置。'));
    for(const msg of row.warnings)part.append(hint(msg));
    contents.append(part);
   }
   next.onclick=()=>{track.push(offset);render(last)};
  }
  prev.onclick=()=>render(track.pop()??Math.max(0,offset-16));
  go.onclick=()=>{track.length=0;render(jump.valueAsNumber-1)};
  jump.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();go.click()}};
  render(0);
 }
 function difference(result){
  const job=seq,box=block('与原稿对比 · 文字和附图');
  const pick=button('选择原稿 DOCX','auditBaseline'),file=el('input'),report=el('div','','auditDelta');
  file.type='file';file.accept='.docx';file.hidden=true;file.className='auditOriginal';
  file.setAttribute('aria-label','原稿 DOCX');
  report.setAttribute('role','status');
  const cancelled=()=>seq!==job;
  pick.onclick=()=>{file.value='';file.click()};
  file.onchange=async()=>{
   const prior=file.files[0];file.value='';
   if(cancelled()||pick.disabled)return;
   if(!prior){globalThis.letterLog?.operation?.('DOCX_DIFF','web','chooseFile')?.cancel('declined',null);return}
   const compare=globalThis.letterLog?.operation?.('DOCX_DIFF','web','compare');
   pick.disabled=true;report.textContent='正在本机比对原稿…';
   try{
    const d=await api.compareOriginal(result,prior,cancelled);
    if(cancelled()){compare?.cancel('changed');return}
    compare?.at('paint');
    const title=d.changes?'发现 '+d.changes+' 项变化':d.warnings.length?'已比对部分未见变化，仍有待核内容':'已比对部分未见变化';
    const head=el('strong',title,'auditCompare');
    head.dataset.state=d.changes?'changed':d.warnings.length?'partial':'compared';
    report.replaceChildren(head,hint('左侧为原稿，右侧为本次检查的副本。段号包含表格内段落。'),
     pairs([['段落','paragraphs'],['正文标识','logos'],['内嵌附图','pictures'],['图组','groups'],['相邻图注','captions']]
      .map(([title,key])=>[title,d.before[key]+' → '+d.after[key]])));
    if(d.rows.length)report.append(pairs(d.rows));
    if(d.changes>d.rows.length)report.append(hint('只列出前 '+d.rows.length+' 项。'));
    for(const message of d.warnings)report.append(hint(message));
    report.append(hint('按位置比较正文文字、换行、PNG 和 JPEG 原始字节、显示尺寸及可识别的相邻图注。增删可能引起后续位置变化。请另核样式、分页、页眉页脚与实际图像。'));
    compare?.ok(d.warnings.length?'partial':d.changes?'review':'unchanged');
   }catch{
    if(cancelled())compare?.cancel('changed');else compare?.fail();
    if(!cancelled())report.textContent='无法完成比对。请确认两份文件均为 64 MiB 以内的普通 DOCX，正文不超过 12000 段、300 处图形。';
   }finally{if(!cancelled())pick.disabled=false}
  };
  box.append(hint('先检查修改稿，再选一份原稿。若修改稿有更新，请重新检查。比对结果仅在本次窗口显示。'),pick,file,report);
  return box;
 }
 let seq=0,url=null;
 function show(result,origin){
  const {evidence,notes,sections,first}=result;
  const {counts,size,structure:s}=evidence;
  const risk=Object.entries(api.label).filter(([k])=>counts[k]);
  const text={partial:'检查不完整',review:'有项目需复核',no_listed_markers:'未发现所列标记'}[evidence.state];
  const facts=el('strong',text,'auditState');facts.dataset.state=evidence.state;
  const stamp=new Date().toLocaleTimeString('zh-CN',{hour12:false});
  out.append(facts,hint(origin+' · '+stamp+' · '+bytes(size.total)+' · '+s.tables+' 个表格 · '+s.pictures+' 处图片引用'));
  if(risk.length)out.append(pairs(risk.map(([key,label])=>[label,counts[key]])));
  for(const msg of notes)out.append(hint(msg));
  if(counts.external)out.append(hint('外部关系含普通超链接。请核实收件方是否有权查看所链接的材料。'));
  if(counts.revisions||counts.comments||counts.references)
   out.append(hint('请在 Word 的“审阅”里检查批注和修订，再决定如何处理。'));
  if(counts.hidden)out.append(hint('隐藏声明包括样式设置，请在 Word 中显示隐藏文字后核对。'));
  if(counts.active||counts.objects||counts.embeddings)out.append(hint('未打开嵌入对象，未运行文件中的程序。请另行核实来源。'));
  const detail=block('检查范围 · '+evidence.checked+' 个结构部件');
  detail.append(pairs(Object.entries(api.label).map(([k,label])=>[label,counts[k]||'未检出'])));
  detail.append(hint('修订按标记计，隐藏按声明计，文件和引用分开计。未检查正文语义、照片内容、历史版本或作者属性。检查不完整时，未检出不代表不存在。'));
  out.append(hint('请人工复核收件方、项目、房号和附图。此结果不能代替签发或审批。'),difference(result),detail);
  const weight=block('文件体积 · '+bytes(size.total));
  const heavy=size.groups[0];
  for(const g of size.groups.filter(x=>x.count)){
   const row=el('div','','auditBar');
   const bar=el('progress');bar.value=g.bytes;bar.max=size.total;bar.setAttribute('aria-label',api.kinds[g.key]);
   row.append(el('strong',api.kinds[g.key]+' · '+g.count+' 个'),bar,hint(bytes(g.bytes)+' · '+(100*g.bytes/size.total).toFixed(1)+'%　解压后 '+bytes(g.raw)));
   weight.append(row);
  }
  weight.append(hint('压缩包额外开销 '+bytes(size.overhead)+'。文件大小按实际压缩字节统计，未解压字体和图片。'));
  if(heavy?.key==='fonts')weight.append(hint('字库占用最多。可在导出时选精简嵌字，收件人需要补字时请先核对字体。'));
  if(heavy?.key==='media')weight.append(hint('媒体占用最多。请保留原图，另存发送副本后再调整图片。'));
  const fonts=block('中文字体 · '+(s.embedRefs?s.linked+' / '+s.embedRefs+' 个嵌入引用可定位':'未见嵌入引用'));
  fonts.append(pairs([['东亚字体声明',s.configured],['主题引用',s.theme],['字体表条目',s.declared],['待核嵌入',s.unresolved]]));
  if(result.fonts.length)fonts.append(hint('文件指定　'+result.fonts.join('、')));
  if(result.themes.length)fonts.append(hint('主题候选　'+result.themes.join('、')));
  fonts.append(hint('仅核对声明与非空字体文件的关联。含样式和历史声明，不代表所有字形齐全或已经安装。'));
  const section=block('页面和页眉页脚 · '+sections.length+' 节',!!profile.value);
  const items=el('div','','auditPages');
  section.append(items);pageBox(items,sections);
  profile.onchange=()=>{pageBox(items,sections);section.open=true};
  out.append(weight,fonts,section);
  if(first?.total){
   const detail=block('段落与样式来源 · '+first.total+' 段');
   detail.ontoggle=()=>{
    if(detail.open&&detail.childElementCount===1)paragraphs(detail,result);
   };
   out.append(detail);
  }
  const payload=new Blob([JSON.stringify(evidence,null,2)],{type:'application/json'});
  const download=el(save?'button':'a','保存无正文统计（JSON）','auditSave');
  const name='Word发送前检查.json';
  if(save){download.type='button';download.onclick=()=>save(payload,name)}
  else{download.download=name;download.href=url=URL.createObjectURL(payload)}
  out.append(download,hint('统计仅含结构、数量及体积，不含文件名、正文、人员、字体名和链接地址。'));
  status.textContent='';
 }
 function reset(){
  seq++;if(url)URL.revokeObjectURL(url);url=null;
  inspect.disabled=choose.disabled=false;
  clear.textContent='清除结果';clear.hidden=true;out.replaceChildren();
  upload.value=status.textContent='';profile.value='';profile.onchange=null;
 }
 async function run(get,origin){
  const selected=profile.value;
  reset();profile.value=selected;
  const job=seq,cancelled=()=>job!==seq;
  const log=globalThis.letterLog?.operation?.('DOCX_AUDIT','web','read');
  clear.hidden=false;clear.textContent='取消检查';inspect.disabled=choose.disabled=true;
  status.textContent='正在读取文件副本…';
  const blocked=()=>{
   if(get!==current||!waiting?.())return false;
   status.textContent='填写项尚未同步或正在读取，请回到“填写”或“选区”核对后重试。也可独立选择已保存的 DOCX。';
   return true;
  };
  try{
   if(blocked())return;
   const file=await get(cancelled);
   if(cancelled()||blocked())return;
   if(!file||file.size>64*1048576||!/\.docx$/i.test(file.name))throw Error('选择 DOCX');
   status.textContent='正在核对文档结构…';
   log?.at('verify');
   const result=await api.inspect(file,cancelled);
   if(!cancelled()&&!blocked()){log?.at('paint');show(result,origin);log?.ok()}
  }catch(_){
   if(cancelled())return;
   log?.fail();
   out.replaceChildren();
   status.textContent='检查未完成。请选取 64 MiB 以内、未加密的普通 DOCX 副本。也可先用 Word 另存，再选择文件。';
  }finally{
   log?.cancel(cancelled()?'cancel':'busy');
   if(!cancelled()){
    inspect.disabled=choose.disabled=false;clear.hidden=false;clear.textContent='清除结果';
   }
  }
 }
 upload.onchange=()=>{
  const f=upload.files[0];if(!f)return;
  run(()=>f,'所选文件');
 };
 choose.onclick=()=>{upload.value='';upload.click()};
 inspect.onclick=()=>run(current,'当前 Word 副本');
 clear.onclick=()=>{reset();choose.focus()};
 reset();
 return {reset,run};
}
