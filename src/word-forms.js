// Read only a recognized printed form. If a value cannot be assigned uniquely,
// preserve the original in Word editing mode instead of dropping unmatched cells.
const wordForms=(()=>{
 const {ensure}=wordArchive,api=workForms;
 const dense=s=>s.replace(/[\s\u200b]/g,'');
 const simple=s=>dense(s).replace(/[：:]$/,'');
 const keep='表内存在无法对应的内容，请使用“另存 Word”保留原稿。';
 function paragraphKey(p){
  return wordStyle.all(p.node,'bookmarkStart').map(n=>wordStyle.attr(n,'name')).find(s=>/^LA_[a-zA-Z]+_[a-zA-Z0-9]+$/.test(s))||'';
 }
 function detect(m){
  const top=m.body.slice(0,4).map(p=>dense(p.text()));
  m.contractType=projectContract.variants.find(key=>top.includes(dense(projectContract.types[key].title)));
  if(m.contractType)return;
  if(!m.tables.length){
   if(top[0]===api.ticket)m.sheetKind=api.ticket;
   const marker=m.body.length&&paragraphKey(m.body[0]);
   if(marker){
    const index=api.resident.codes.indexOf(marker.split('_')[1]);
    if(index>=0)m.sheetKind=api.resident.kinds[index];
   }
   return;
  }
  const first=m.tables[0].rows[0]?.map(c=>simple(c.text()));
  if(first?.[0]==='部门'&&first[2]==='员工姓名'&&api.assessment.kinds.includes(top[0])){
   m.sheetKind=top[0];return;
  }
  if(first?.[0]==='会议时间'&&first[2]==='会议地点'&&
     m.tables[0].rows[3]?.[0]?.ps.some(p=>paragraphKey(p).startsWith('LA_talk_'))){
   m.sheetKind=api.interview.kind;return;
  }
  if(first?.[0]==='发生时间'&&first[2]==='发生地点'){m.sheetKind=api.incident;return}
  if(first?.[0]&&!first[0].startsWith('项目'))return;
  for(const path of m.pkg.headers.values()){
   let header;
   try{header=dense(wordStyle.all(m.pkg.xml(path,1024*1024),'t').map(n=>n.textContent).join(''))}catch(_){continue}
   const def=api.engineering.find(x=>header.includes(x.code)&&header.includes(x.kind));
   if(def){m.sheetKind=def.kind;return}
  }
 }
 const blank=s=>/^_+$/.test(s.trim())?'':s.trim();
 function ticket(m,d){
  ensure(!m.media.length&&!m.tables.length,keep);
  const lines=m.body.map(p=>p.text().trim()).filter(Boolean),q=d.sheet;
  // Derive the delimiters from the same wording used to generate a ticket.
  const sample=Object.fromEntries(Object.keys(q).map(k=>[k,'{'+k+'}']));
  const skeleton=api.ticketText(sample);ensure(lines.length===skeleton.length,keep);
  skeleton.forEach(([,s],i)=>{
   const parts=s.split(/\{([a-z]+)\}/),line=lines[i];
   ensure(line.startsWith(parts[0]),keep);let at=parts[0].length;
   for(let j=1;j<parts.length;j+=2){
    const key=parts[j],end=parts[j+1];
    const stop=j+2===parts.length?line.length-end.length:line.indexOf(end,at);
    ensure(stop>=at&&line.startsWith(end,stop),keep);
    const value=blank(line.slice(at,stop));
    q[key]=key==='action'&&value==='维修、改造或增设'?'':value;
    at=stop+end.length;
   }
   ensure(at===line.length,keep);
  });
  ensure(api.ticketText(q).every(([,s],i)=>s===lines[i]),keep);
 }
 function parseTime(raw){
  const s=dense(raw),match=/^(\d{4})?年(\d{1,2})?月(\d{1,2})?日(\d{1,2})?时(\d{1,2})?分$/.exec(s);
  ensure(match,keep);
  const [,y,mo,day,h,min]=match,pad=x=>x.padStart(2,'0');
  ensure(!!y===!!mo&&!!mo===!!day&&!!h===!!min,keep);
  return [y?y+'-'+pad(mo)+'-'+pad(day):'',h?pad(h)+':'+pad(min):''];
 }
 function readAssessment(m,d,def){
  const forms=api.assessment,all=wordStyle.all;
  const mismatch='存根与回执内容不一致，请先在 Word 原稿中核对两联。';
  const signed='签名或签批栏已有内容，请使用“另存 Word”保留原稿。';
  ensure(!m.media.length&&m.tables.length===2&&m.pkg.headers.size===1,keep);
  // Some older DOC converters attach a styled, completely empty footer.
  // Only tolerate that inert structure. Preserve fields, stamps and text.
  const refs=all(m.pkg.doc,'footerReference');
  ensure(refs.length<=1,keep);
  for(const ref of refs){
   const id=Array.from(ref.attributes).find(a=>a.localName==='id')?.value;
   const part=m.pkg.footers.get(id);
   const foot=part&&m.pkg.xml(part,1024*1024)?.documentElement;
   ensure(foot?.localName==='ftr'&&!foot.textContent.trim()&&Array.from(foot.getElementsByTagName('*')).every(
    n=>n.namespaceURI===foot.namespaceURI&&['p','pPr','pStyle','r','rPr','t'].includes(n.localName)),keep);
  }
  const header=m.pkg.xml([...m.pkg.headers.values()][0],1024*1024);
  const fields=all(header,'p').map(p=>all(p,'t').map(n=>n.textContent).join('').trim());
  const logos=all(header,'drawing').length;
  ensure(fields.length===2&&logos<=1&&!all(header,'fldChar').length&&!all(header,'fldSimple').length&&
    fields[0].startsWith('生效时间：')&&fields[1].startsWith('文件编号：'),keep);
  d.branding=!!logos;
  if(def.warning)ensure(fields[0]==='生效时间：25-07-01'&&fields[1]==='文件编号：'+def.code,keep);
  else{
   d.sheet.effectiveOn=blank(fields[0].slice(5));
   d.sheet.formNumber=blank(fields[1].slice(5));
  }
  const blocks=m.content.filter(b=>b.kind==='table'||b.text().trim());
  const take=()=>{const b=blocks.shift();ensure(b?.kind==='p',keep);return b.text().trim()};
  function readCopy(i){
   ensure(dense(take())===def.kind,keep);
   const stamp=dense(take()),prefix='（'+forms.copies[i]+'）日期：';
   ensure(stamp.startsWith(prefix),keep);
   const time=stamp.slice(prefix.length),day=/^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(time);
   ensure(day||time==='年月日',keep);
   const result={day:day?[day[1],day[2].padStart(2,'0'),day[3].padStart(2,'0')].join('-'):''};
   const table=blocks.shift();ensure(table===m.tables[i],keep);
   const rows=table.rows.map(row=>row.map(c=>c.text()));
   // The earlier paper template has merged handwriting lines and a separate
   // signature row. Never discard values someone has placed in those cells.
   if(rows.length===10){
    ensure([2,6,8].every(n=>rows[n].every(v=>!v))&&!rows[5][0]&&rows[5].length===2&&
      rows[7].length===1&&!(rows[4][1]&&rows[5][1]),keep);
    ensure(dense(rows[9].join(''))==='员工签名：',signed);
    rows[4][1]=rows[4][1]||rows[5][1];
    rows.splice(5,5,[rows[7][0]+'\n员工签名：']);rows.splice(2,1);
   }
   ensure(rows.map(r=>r.length).join(',')==='8,2,2,2,1',keep);
   forms.identity.forEach((key,j)=>{
    ensure(simple(rows[0][2*j])===def.labels[key],keep);
    result[key]=rows[0][2*j+1];
   });
   for(const [n,k]of [[1,'detail'],[2,'basis']]){
    ensure(simple(rows[n][0])===def.labels[k],keep);result[k]=rows[n][1];
   }
   const response=rows[4][0];
   ensure(/\n员工签名：\s*$/.test(response),signed);
   const note=response.replace(/\n员工签名：\s*$/,'');
   if(def.warning){
    ensure(simple(rows[3][0])==='处罚结果'&&dense(note)===forms.statement,keep);
    const found=/^首次（(√?)）严重（(√?)）最后（(√?)）警告(_*|[1-9]\d{0,2})次$/.exec(dense(rows[3][1]));
    ensure(found&&found.slice(1,4).filter(Boolean).length<=1,keep);
    result.level=Object.keys(forms.levels)[found.indexOf('√')]||'';
    result.times=blank(found[4]);
   }else{
    ensure(simple(rows[3][0])==='考核结果'&&note.startsWith('员工意见：'),keep);
    result.result=rows[3][1];result.comment=note.slice(5);
   }
   const maker=/^制表：\s*(.*?)\s*考核：\s*审批：$/.exec(take());
   ensure(maker,signed);result.maker=maker[1];
   return result;
  }
  const first=readCopy(0);
  if(blocks[0]?.kind==='p'&&/^…{30,44}$/.test(blocks[0].text().trim()))take();
  const second=readCopy(1);
  ensure(!blocks.length,keep);
  ensure(Object.keys(first).every(k=>first[k]===second[k]),mismatch);
  Object.assign(d.sheet,first);
 }
 function readInterview(m,d,def){
  const {all}=wordStyle,q=d.sheet;
  // Read visible Word values. Never restore an invisible saved copy over a
  // subsequent edit, handwritten signature, stamp, or additional comment.
  ensure(!m.media.length&&m.body.every(p=>!p.text().trim())&&m.pkg.headers.size===1&&!all(m.pkg.doc,'footerReference').length,keep);
  const xml=m.pkg.xml([...m.pkg.headers.values()][0],1024*1024);
  const header=all(xml,'p'),value=p=>all(p,'t').map(t=>t.textContent).join('').trim();
  ensure(header.length===2&&!all(xml,'fldChar').length&&!all(xml,'fldSimple').length&&all(xml,'drawing').length<=1,keep);
  d.branding=!!all(xml,'drawing').length;
  const stamp=value(header[0]),name=paragraphKey({node:header[1]});
  if(stamp){
   ensure(/^生效时间：\d{4}-\d\d-\d\d$/.test(stamp),keep);
   q.effectiveOn=stamp.slice(5);
  }
  ensure(name==='LA_talk_name'||name==='LA_talk_auto',keep);
  const seen=new Set(),index=new Map();
  const date=s=>{
   const a=/^(\d{4})年(\d\d?)月(\d\d?)日$/.exec(s);
   ensure(a,keep);
   return [a[1],a[2].padStart(2,'0'),a[3].padStart(2,'0')].join('-');
  };
  let previous='',top;
  for(const [page,t] of m.tables.entries()){
   const last=page===m.tables.length-1;
   ensure(t.rows.length===(last?5:4),keep);
   const rows=t.rows.slice(0,3).map(row=>row.map(c=>c.text()));
   ensure(rows.every(r=>r.length===4)&&rows[0][0]==='会议时间'&&rows[0][2]==='会议地点'&&
    rows[1][0]==='会议名称'&&rows[1][2]==='会议形式'&&rows[2][0]==='主持人'&&rows[2][2]==='记录人',keep);
   if(!top){
    top=JSON.stringify(rows);
    const when=/^(.*?年.*?月.*?日)(\d\d:\d\d)?$/.exec(dense(rows[0][1]));
    ensure(when,keep);
    Object.assign(q,{day:when[1]==='年月日'?'':date(when[1]),time:when[2]||'',venue:rows[0][3],subject:rows[1][1],
     mode:rows[1][3],host:rows[2][1],recorder:rows[2][3]});
   }else ensure(top===JSON.stringify(rows),'续页表头与首页不一致。'+keep);
   const cells=t.rows[3],ps=cells[0]?.ps;
   ensure(cells.length===1&&ps?.[0]?.text()===(page?'会议内容（续）：':'会议内容：'),keep);
   for(const p of ps.slice(1)){
    const mark=/^LA_talk_n\d+([FC])([a-z][a-zA-Z0-9]*)$/.exec(paragraphKey(p));
    ensure(mark,keep);
    const [,type,key]=mark,more=type==='C',row=/^r(\d{1,3})([a-z]+)$/.exec(key);
    ensure(more?previous===key:!seen.has(key),keep);
    let dst=q,field=key,prefix='';
    if(row){
     const id=Number(row[1]);field=row[2];
     ensure(id<200&&Object.hasOwnProperty.call(def.columns,field),keep);
     if(!index.has(id)){index.set(id,q.entries.length);q.entries.push(api.entry(def))}
     dst=q.entries[index.get(id)];
     prefix=(field==='issue'?(index.get(id)+1)+'．':'')+def.columns[field];
    }else{
     ensure(['project','organizer','target','attendees','background','disposition','feedback','feedbackBy','reviewer','notes','attachment'].includes(field),keep);
     prefix=def.labels[field];
    }
    prefix+=(more?'（续）':'')+'：';
    ensure(p.text().startsWith(prefix),keep);
    const s=p.text().slice(prefix.length);
    dst[field]+=(field==='feedbackBy'&&s?date(s):s);
    seen.add(key);previous=key;
   }
   if(last){
    const sign=t.rows[4].map(c=>dense(c.text()));
    ensure(sign.length===2&&sign[0]==='被约谈方（签字或盖章）日期：年月日'&&sign[1]==='约谈方（签字或盖章）日期：年月日',
     '签署区已有内容或格式变化，请使用“另存 Word”保留原稿。');
   }
  }
  ensure(['organizer','target','attendees','background','disposition','feedback','feedbackBy','reviewer','notes'].every(k=>seen.has(k))&&index.size,keep);
  for(const id of index.keys())ensure(Object.keys(def.columns).every(k=>seen.has('r'+id+k)),keep);
  if(name==='LA_talk_name'||value(header[1])!==api.interview.title(q))q.headline=value(header[1]);
  ensure(value(header[1]),keep);
  if(q.entries.length===1&&!api.interview.filled(q.entries[0]))q.entries=[];
 }
 function readRows(m,d,def){
  const q=d.sheet,seen=new Set(),labels=Object.entries(def.labels);
  const keyOf=s=>labels.find(([,label])=>simple(label)===simple(s))?.[0];
  function put(k,s,continuation=false){
   ensure(k&&Object.hasOwnProperty.call(q,k)&&typeof q[k]==='string',keep);
   if(continuation){ensure(seen.has(k),keep);q[k]+=s;return}
   ensure(!seen.has(k)||q[k]===s,'重复表头或字段内容不一致。'+keep);
   seen.add(k);q[k]=s;
  }
  const cleanCell=c=>c.ps.map(p=>p.text()).join('\n');
  let complete=false,previous='';
  for(const t of m.tables)for(const cells of t.rows){
   const row=cells.map(c=>c.text()),names=row.map(simple);
   if(row.every(s=>!s)&&!cells.some(c=>c.ps.some(p=>p.pictures().length)))continue;
   const first=names[0];
   if(def.id===12){
    if(first==='发生时间'&&names[2]==='发生地点'&&row.length===4){
     const [date,time]=parseTime(row[1]);put('day',date);put('time',time);put('place',row[3]);continue;
    }
    if(row.length===1){
     const source=cleanCell(cells[0]);
     const start=source.match(/^\s*(事件综述|采取措施|处理结果|结论)(（续）)?\s*[：:]/);
     ensure(start,keep);
     const key=keyOf(start[1]),value=source.slice(start[0].length);
     const signed=/((?:综述人|签名)\s*[/／]\s*日期\s*[：:])([^\n]*)\s*$/.exec(value);
     if(start[2])ensure(previous===key,keep);
     put(key,signed?value.slice(0,signed.index):value,!!start[2]);
     if(signed)put(key+'Sign',signed[2].trim());
     previous=key;continue;
    }
   }
   if(def.id===45&&first.startsWith('项目名称')){
    const match=row.join(' ').match(/^项目名称\s*[：:]([\s\S]*?)工程项目名\s*[：:]([\s\S]*)$/);
    ensure(match,keep);put('project',blank(match[1]));put('job',blank(match[2]));continue;
   }
   if(def.columns){
    const log=def.id===45,values=log?row.slice(1):row;
    if(dense(values.join(''))===dense(Object.values(def.columns).join(''))&&(!log||first==='序号')){
     complete=true;continue;
    }
    const footer=['contractor','engineer','quality'].includes(keyOf(first));
    if(complete&&!footer&&first!=='项目名称'){
     ensure(values.length===Object.keys(def.columns).length,keep);
     if(log&&first)ensure(first===String(q.entries.length+1),'进度序号不连续，请核对原表后再提取。');
     if(values.some(Boolean))q.entries.push(Object.fromEntries(Object.keys(def.columns).map((k,i)=>[k,values[i]])));
     continue;
    }
   }
   if(def.id===46&&row.length===2&&first.startsWith(def.labels.leader)){
    for(const [j,k] of ['leader','contractor'].entries()){
     const s=row[j],prefix=def.labels[k],match=/(\d{4})?\s*年\s*(\d{1,2})?\s*月\s*(\d{1,2})?\s*日$/.exec(s);
     ensure(s.startsWith(prefix)&&match,keep);
     put(k,s.slice(prefix.length,match.index).replace(/^\s*[:：]/,'').trim());
     put(k+'Date',parseTime(match[0]+'时分')[0]);
    }
    continue;
   }
   if(def.id===50&&row.length===3){
    const k=keyOf(first),number=row[2].replace(/^[￥¥]\s*/,'');
    const amount=api.refund(number),upper=dense(row[1]).replace(/^人民币/,'');
    ensure(['due','paid'].includes(k)&&amount&&
      (number?upper===amount.upper:upper==='万千百拾元整'),'质保金大小写无法相互核对，请保留原稿并确认金额。');
    put(k,number);continue;
   }
   ensure(row.length%2===0,keep);
   for(let j=0;j<row.length;j+=2){
    const name=names[j],continued=name.endsWith('（续）');
    const k=keyOf(name.replace(/（续）$/,''));
    const multiline=def.multi?.includes(k);
    ensure(!continued||multiline,keep);
    put(k,multiline?cleanCell(cells[j+1]):row[j+1],continued);
   }
  }
  ensure(Object.keys(def.labels).every(k=>seen.has(k))&&(!def.columns||complete),keep);
  for(const k of def.multi||[])q[k]=q[k].trim();
 }
 async function convert(m,{image,mediaData}){
  const d=projectDocs.blank(m.sheetKind),def=api.records.get(d.kind);
  if(def.resident){
   ensure(!m.tables.length&&(!m.media.length||def.photo&&m.media.length<=api.photoCount),keep);
   const rows=[];
   for(const p of m.body){
    const key=paragraphKey(p),s=p.text().trim();
    if(!key&&!s)continue;
    ensure(key.startsWith('LA_'+api.resident.codes[api.resident.kinds.indexOf(d.kind)]+'_'),keep);
    rows.push([key.split('_')[2],s]);
   }
   const photos=await readImages(m,def,image,mediaData);
   d.sheet=api.resident.read(d.kind,rows,photos);
  }else if(def.assessment)readAssessment(m,d,def);
  else if(def.interview)readInterview(m,d,def);
  else if(!def.id)ticket(m,d);
  else{
   for(const p of m.body){
    const s=dense(p.text());
    const oldRefundNote=def.id===50&&s===dense(def.note.replace('委托','委'));
    ensure(!s||s===def.kind||s===dense(def.note||'')||oldRefundNote,keep);
   }
   readRows(m,d,def);
   const photos=await readImages(m,def,image,mediaData);
   if(def.photo)d.sheet.photos=photos;
  }
  return projectDocs.normalize(d,true);
 }
 async function readImages(m,def,image,mediaData){
  ensure(!m.media.length||def.photo&&m.media.length<=api.photoCount,keep);
  const photos=[],urls=new Map();
  for(const pic of m.media){
   const item=await image(m,pic);ensure(item,'图片无法完整提取，请使用原稿编辑。');
   const {blob,w,h}=item;
   if(!urls.has(blob))urls.set(blob,await mediaData(blob));
   photos.push(api.picture({url:urls.get(blob),w,h}));
  }
  return photos;
 }
 return {detect,convert};
})();
