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
  }else if(!def.id)ticket(m,d);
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
