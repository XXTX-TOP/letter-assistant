// Conversion is a separate, explicit operation. It never changes the source-editing model.
const wordLetter=(()=>{
 const {ensure}=wordArchive;
 const pairedDate=(y,m,d)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
 function date(text){
  const found=/(\d{4})\s*[.年\/-]\s*(\d{1,2})\s*[.月\/-]\s*(\d{1,2})/.exec(text);
  if(!found)return '';
  const s=pairedDate(...found.slice(1));return dateOK(s)?s:'';
 }
 async function image(model,pic){
  if(model.released||!pic.path)return null;
  if(!model.images)model.images=new Map();
  if(model.images.has(pic.path))return model.images.get(pic.path);
  if(!model.loading)model.loading=new Map();
  if(model.loading.has(pic.path))return model.loading.get(pic.path);
  const task=extract(model,pic);
  model.loading.set(pic.path,task);
  try{return await task}finally{model.loading.delete(pic.path)}
 }
 async function extract(model,pic){
  const bin=await model.pkg.resource(pic.path,20*1024*1024);
  if(model.released)return null;
  const info=pictureInfo(bin);if(!info)return null;
  const {type,w,h}=info,blob=new Blob([bin],{type:'image/'+type});
  const item={blob,w,h};model.images.set(pic.path,item);return item;
 }
 function pictureInfo(bin){
  const png=bin.length>=24&&[137,80,78,71,13,10,26,10].every((x,i)=>x===bin[i]);
  const jpg=bin[0]===255&&bin[1]===216&&bin[2]===255;
  if(!png&&!jpg)return null;
  const view=new DataView(bin.buffer,bin.byteOffset,bin.byteLength);
  let w=0,h=0;
  if(png){w=view.getUint32(16);h=view.getUint32(20)}
  else{
   for(let i=2;i+9<bin.length&&bin[i]===255;){
    while(bin[i]===255)i++;
    if(i+8>=bin.length)break;
    const marker=bin[i++],length=view.getUint16(i);
    if(length<2||i+length>bin.length||marker===218)break;
    if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){
     w=view.getUint16(i+5);h=view.getUint16(i+3);break;
    }
    i+=length;
   }
  }
  if(!w||!h||w*h>45000000||Math.max(w,h)>30000)return null;
  return {type:png?'png':'jpeg',w,h};
 }
 function release(m){
  if(!m)return;
  m.released=true;m.stopImages?.();m.loading?.clear();
  if(m?.images){for(const {url} of m.images.values())if(url)URL.revokeObjectURL(url);m.images.clear()}
 }
 const marked=p=>(p.style.prefix+p.text().trim()).trim();
 const mediaData=blob=>new Promise((ok,fail)=>{
  const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>fail(Error('图片读取失败。'));r.readAsDataURL(blob);
 });
 function parseText(raw,markdown){
  const rows=clean(raw).replace(/^\uFEFF/,'').split('\n').map(s=>s.trim()).filter(Boolean);
  ensure(rows.length,'没有可导入的文字。');
  const head=rows[0]==='工作联系函'?rows.shift():null;
  const hasSubject=head||/^主题\s*[:：]/.test(rows[0])||markdown&&/^#\s+/.test(rows[0]);
  const subject=hasSubject?stripSubject((rows.shift()||'').replace(/^#\s+/,'')):'';
  const to=rows[0]&&/^致\s*[:：]/.test(rows[0])?stripTo(rows.shift()):'';
  const body=rows.map(s=>markdown?s.replace(/^#{1,6}\s+/,'').replace(/^\*\*(.+)\*\*$/,'$1'):s).join('\n');
  ensure(subject||body,'没有可导入的主题或正文。');
  return validateDraft({...defaults(),version:1,level:'普通',sync:true,embed:true,subject,to,body,blocks:[]});
 }
 // Unlike importing a file, pasting should not silently change the number,
 // replace images, invent a recipient or treat a signature date as the issue date.
 function parsePastedLetter(raw){
  const a=lines(raw.replace(/^\uFEFF/,'')).map(s=>s.replace(/^#\s+/,'')),out={};
  const banner=a[0]==='工作联系函';
  if(banner)a.shift();
  ensure(a.length,'请补充函件正文。');
  if(banner||/^(?:主题\s*[:：]|关于.+(?:函|建议|事宜|通知|申请)$)/.test(a[0]))out.subject=stripSubject(a.shift());
  if(a.length>1&&(/^致\s*[:：]/.test(a[0])||/^(?:尊敬的|各位|.{1,60}(?:公司|中心|管理处|项目部|部门|办公室|委员会|集团|领导|单位|先生|女士)).*[：:]$/.test(a[0])))out.to=stripTo(a.shift());
  if(a.length>1&&/^\d{4}\s*[年./-]\s*\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?$/.test(a[a.length-1])){
   out.signDate=date(a.pop());ensure(out.signDate,'请核对落款日期。');
  }
  if(a.length>1&&/^[\u3400-\u9fffA-Za-z\d·（）() —-]{1,64}(?:有限公司|分公司|服务中心|办公室|物业管理处|项目部|业主委员会)$/.test(a[a.length-1])){
   const unit=a.pop();
   if(/分公司$/.test(unit)&&a.length>1&&/公司$/.test(a[a.length-1])){out.branch=unit;out.org=a.pop()}
   else if(/服务中心$/.test(unit)&&a.length>2&&/分公司$/.test(a[a.length-1])&&/公司$/.test(a[a.length-2])){
    throw Error('识别到公司、分公司和服务中心三行落款。请去掉落款后粘贴正文，再在“发文与落款”中选择发文单位，或导入 Word 保留原稿。');
   }else{out.org=unit;out.branch=''}
  }
  if(a.length>1&&/^(?:特此(?:函达|致函|函告|通知)|此致|敬请|请予协调|感谢配合|顺颂)[^！。]{0,45}[！。!]*$/.test(a[a.length-1]))out.closing=a.pop();
  ensure(a.length,'未识别到正文，请把正文单独放在下一行。');
  out.body=a.join('\n');
  for(const [k,max] of Object.entries({subject:180,to:90,body:50000,org:70,branch:50,closing:300}))
   ensure(!(k in out)||out[k].length<=max,'识别到的内容超长，请核对标题、单位与正文的换行。');
  return out;
 }
 function metadata(m){
  ensure(!m.repeated.size,'表头编号或函件主题重复，请在原稿中核对。');
  const d={...defaults(),version:1,level:'普通',embed:true,sync:true,to:'',blocks:[]};
  const meta=m.meta.text(),rows=m.header.rows;
  const {code,day}=wordSource.letterMeta(meta);
  const flag=/[☑☒√✔✓]\s*(加急|紧急|普通)/g,selected=Array.from(meta.matchAll(flag));
  ensure(code&&selected.length===1,'请先在原稿中核对编号及勾选的紧急程度，再套用模板。');
  d.stem=code[1];d.numberYear=code[2];d.numberMonth=code[3].padStart(2,'0');d.seq=code[4].startsWith('_')?'':code[4];
  d.level=selected[0][1];d.date=day;
  ensure(d.date,'无法识别发文日期，已保留原稿。');
  d.subject=stripSubject(m.label.text().replace(/\n/g,''));
  const issuer=lines(rows[0][1]?.text());
  ensure(issuer.length>0&&issuer.length<=2&&wordSource.letterHeader(m.header),'发文表头不符合已知格式，请使用原稿编辑。');
  d.org=issuer[0];d.branch=issuer[1]||'';d.mode=rows.length===2?'both':'one';
  d.agent=one(rows[0][3].text());d.receiver=one(rows[1]?.[3]?.text());
  ensure(!rows.some(row=>row[5].text())&&!m.header.pictures().length,'签发、签收或表头已有附加内容，请使用原稿编辑以保留。');
  const greeting=m.salute?.text().trim();
  ensure(greeting&&![m.salute,m.meta,m.label].some(p=>p.pictures().length),'主送称谓缺失或表头含图片，请使用原稿编辑。');
  d.to=wordSource.recipient(greeting);d.salute=/^(?:致|主送)\s*[:：]/.test(greeting)?'zhi':'colon';
  ensure(!rows[1]||wordSource.recipient(rows[1][1].text())===d.to,'收文部门与主送称谓不同，请先核对原稿。');
  d.footerMode=({510:'standard',799:'classic',992:'high'})[m.box.footer]||'standard';
  if(layout.profiles[m.box.template]?.mode===d.mode)d.template=m.box.template;
  return d;
 }
 function point(t){
  const row=t.rows,content=row.slice(2).map(r=>r.flatMap(c=>c.ps.map(marked)).filter(Boolean).join('\n'));
  const problem=content.find(x=>/^问题\s*[:：]/.test(x)),advice=content.find(x=>/^建议\s*[:：]/.test(x));
  ensure(row.length>=4&&/^专业/.test(row[0][0]?.text())&&row[0].length===2&&row[1].length===4&&problem&&advice&&content.filter(Boolean).length===2,
   '含未识别的表格，请使用原稿编辑以保留全部表格。');
  return {kind:'point',trade:row[0][1].text(),drawing:row[1][1].text(),place:row[1][3].text(),
   problem:problem.replace(/^问题\s*[:：]\s*/,''),advice:advice.replace(/^建议\s*[:：]\s*/,''),pics:[]};
 }
 function requestDraft(m){
  ensure(m.requestHead,'请示页眉包含多个版头、域或复杂内容，请保留原稿编辑。');
  const d=projectRequest.parse(m.body.map(p=>p.text()).join('\n'),projectDocs.blank(projectRequest.kind),m.requestHead.code);
  d.branding=m.requestHead.branding;
  if(Math.abs(m.box.w-11906)<=20&&Math.abs(m.box.h-16838)<=20)d.request.paper='a4';
  return projectDocs.normalize(d);
 }
 async function convert(m){
  if(m.dispatchCopy&&m.publicKind===projectDocs.dispatch.kind&&m.box.sections<=1&&
    !m.media.length&&!m.tables.length&&!m.contractType&&!m.sheetKind){
   return projectUI.parseExternal(m.body.map(p=>p.text()).join('\n'),projectDocs.blank(m.publicKind),m.dispatchMarker);
  }
  ensure(!m.unsupported&&m.box.sections<=1,'含修订、分节、域或复杂对象，请使用原稿编辑保留这些内容。');
  if(m.sheetKind)return wordForms.convert(m,{image,mediaData});
  ensure(!m.contractType,'合同请使用原稿编辑并另存副本，避免改变原约定。');
  if(m.meeting)return meetingDraft(m);
  if(m.publicKind===dailyReport.kind&&!m.media.length){
   return projectUI.parseExternal(dailyReport.tableReport(m.content),projectDocs.blank(m.publicKind));
  }
  if(m.publicKind&&!m.media.length&&!m.tables.length){
   if(m.publicKind===projectRequest.kind)return requestDraft(m);
   const raw=m.body.map(marked).filter(Boolean).join('\n');
   return projectUI.parseExternal(raw,projectDocs.blank(m.publicKind),m.dispatchMarker);
  }
  if(!m.recognized){
   ensure(!m.tables.length&&!m.media.length,'普通 Word 包含表格或图片，请使用原稿编辑以免丢失内容。');
   const rows=m.body.map(marked).filter(Boolean);
   if(m.body.find(p=>p.text().trim())?.role==='title')rows[0]='主题：'+rows[0];
   return parseText(rows.join('\n'),false);
  }
  const d=metadata(m);
  const before=m.content.slice(0,m.content.indexOf(m.salute));
  ensure(!before.some(p=>p!==m.header&&p!==m.meta&&p!==m.label&&(p.kind==='table'||p.text().trim()&&p.text().trim()!=='工作联系函'))&&
   before.flatMap(b=>b.pictures()).length<=1,'表头存在额外内容，请使用原稿编辑。');
  const content=m.content.slice(m.content.indexOf(m.salute)+1);
  const rows=[],attachments=[];
  // Retain the per-occurrence byte limit for the serialized draft. Decode
  // shared image parts just once, leaving each editable point independent.
  const converted=new Map();
  let bytes=0,lastPhoto=null;
  for(const block of content){
   if(lastPhoto&&block.kind==='p'&&block.style.align==='center'&&block.style.size===12&&
      block.text().trim()&&!block.pictures().length&&!wordSource.signDate.test(block.text())&&!block.text().includes(d.org)){
    lastPhoto.caption=block.text().trim();lastPhoto=null;continue;
   }
   lastPhoto=null;
   const item=block.kind==='table'?point(block):null;
   const pics=[];
   for(const pic of block.pictures()){
    const img=await image(m,pic);
    ensure(img,'含无法转换的图片，请使用原稿编辑保留原图。');
    ensure((bytes+=img.blob.size)<=75*1024*1024,'图片超过模板限额，原稿仍可另存。');
    if(!converted.has(img)){
     const url=await mediaData(img.blob);
     const verify=new Image();verify.src=url;await verify.decode();
     converted.set(img,{url,w:verify.naturalWidth,h:verify.naturalHeight});
    }
    pics.push({...converted.get(img)});
   }
   if(item){item.pics=pics.splice(0,2);d.blocks.push(item)}
   while(pics.length){
    const group={kind:'photo',caption:'',pics:pics.splice(0,2)};
    d.blocks.push(group);
    if(!item)lastPhoto=group;
   }
   if(!item&&block.text().trim())rows.push(...lines(marked(block)));
  }
  const end=rows.pop();
  d.signDate=wordSource.dateLine(end||'');
  ensure(d.signDate&&(!d.branch||rows.pop()===d.branch)&&rows.pop()===d.org,
   '落款与发文部门不同或日期不完整，请在原稿中核对后再套用。');
  d.sync=d.signDate===d.date;
  const attach=rows.findIndex(s=>/^附件\s*[:：]/.test(s));
  if(attach>=0)attachments.push(...rows.splice(attach));
  if(wordSource.closing.test(rows[rows.length-1]||'')&&rows.length>1)d.closing=rows.pop();
  d.attachment=attachments.join('\n').replace(/^附件\s*[:：]\s*/,'');d.body=rows.join('\n');
  return prepare(d).d;
 }
 function dateNotes(m){
  const raw=m.tables[0].rows[1][1]?.text()||'',day=date(raw);
  if(!day)return ['未识别到有效的会议日期，请核对时间栏。'];
  const notes=[],fileWarning=projectDocs.filenameWarning(m.file.name,day);
  if(fileWarning)notes.push(fileWarning);
  const weekday=raw.match(/星期[一二三四五六日天]/);
  if(weekday&&!projectDocs.cnDate(day,true).endsWith(weekday[0].replace('天','日')))notes.push('会议时间中的日期和星期不一致，请核对。');
  return notes;
 }
 function meetingDraft(m){
  const form=m.tables[0],d=projectDocs.blank('会议纪要'),r=form.rows;
  const reason='会议表中存在额外信息或未识别的格式，请使用原稿编辑保留全部内容。';
  const filled=b=>b.kind==='p'?!!b.text().trim():true;
  ensure(!m.media.length&&r.length===3&&r[0].length===4&&r[2].length===4&&[2,4].includes(r[1].length)&&
   !r[1].slice(2).some(c=>c.text())&&m.content.find(filled)===form,reason);
  const raw=r[1][1].text().trim(),stamp=raw.match(/^\d{4}\s*[.年/-]\s*\d{1,2}\s*[.月/-]\s*\d{1,2}\s*日?\s*(星期[一二三四五六日天])?/);
  d.date=date(raw);ensure(d.date&&stamp,'请先在会议时间栏填写有效日期。');
  d.weekday=!!stamp[1];d.clock=raw.slice(stamp[0].length).trim();
  d.title=r[0][1].text();d.venue=r[0][3].text();d.host=r[2][1].text();d.recorder=r[2][3].text();
  const header=m.pkg.xml('word/header1.xml');
  const h=wordStyle.all(header,'t').map(el=>el.textContent).join('').replace(/\s/g,'');
  d.branding=!!wordStyle.all(header,'drawing').length||!!wordStyle.all(header,'pict').length;
  d.effective=h.match(/生效时间[：:](.*?)会议内容记录/)?.[1]||'';
  d.recordCode=h.match(/文件编号[：:](.*)$/)?.[1]||'';
  d.box='none';d.tableTitle='';
  const before=[],after=[],confirm=[];
  let target=before,done=false;
  for(const block of m.content.slice(m.content.indexOf(form)+1)){
   if(!filled(block)&&block.kind==='p')continue;
   ensure(!done,reason);
   if(block.kind==='table'){
    if(block.rows.length===1&&block.rows[0].length===1){
     ensure(!block.rows[0][0].text()&&/^二、会议签到区[：:]?$/.test(target.pop()||''),'已有签到信息或签到区无法识别，请保留原稿。');
     const tr=wordStyle.all(m.pkg.doc,'tbl')[m.tables.indexOf(block)];
     d.box=Number(wordStyle.attr(wordStyle.all(tr,'trHeight')[0]))>6500?'large':'normal';
     done=true;continue;
    }
    ensure(target===before&&block.rows.every(r=>r.length===4)&&block.rows.length>1,reason);
    const [head,...rows]=block.rows.map(r=>r.map(c=>c.text()));
    ensure(head[0]==='序号'&&rows.every((r,i)=>r[0]===String(i+1)&&r[1]),reason);
    if(head.join()!==projectDocs.taskHeaders.join()){d.grid='custom';d.headers=head.slice(1)}
    d.rows=rows.map(r=>r.slice(1));target=after;
    if(before.length&&/^(?:#{1,2} )?(?:[一二三四五六七八九十]+、)?(?:重点工作完成节点|跟进事项|工作事项|工作安排)$/.test(before[before.length-1]))d.tableTitle=before.pop().replace(/^#+ /,'');
    continue;
   }
   const s=marked(block);
   if(!before.length&&target===before&&s==='一、会议内容')continue;
   if(s==='参会人员确认'&&target!==confirm){target=confirm;continue}
   const meta=/^(会议主题|参会人员|请假人员)[：:]\s*(.+)$/.exec(s);
   const name=meta&&({'会议主题':'theme','参会人员':'attendees','请假人员':'excused'})[meta[1]];
   if(name&&!before.length&&target===before&&!d[name]&&meta[2].length<=projectDocs.schema[name]){d[name]=meta[2];continue}
   target.push(block.style.heading&&s.length<65&&!/^二、会议签到区/.test(s)?'## '+s:s);
  }
  ensure(target!==confirm||confirm.length,reason);
  d.body=before.join('\n');d.afterTable=after.join('\n');d.confirmation=confirm.join('\n');
  return projectDocs.normalize(d);
 }
 return {image,pictureInfo,release,parseText,parsePastedLetter,convert,dateNotes,requestDraft};
})();
