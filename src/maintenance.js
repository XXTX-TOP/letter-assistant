// Narrative engineering log. Only the denominators and verified close-outs entered by the user count.
// Pasted reports keep their own summary until the user elects to recalculate or changes its inputs.
const maintenance=(()=>{
 const {clean,lines,one,dateOK}=typeof module!=='undefined'?require('./letter.js'):letterTools;
 const kind='工程维改工作报告',headings=['一、总体概况','二、各批次整改进度汇报','三、需重点协调及督办事项'];
 const sequence=['一','二','三','四','五','六','七','八','九','十','十一','十二'];
 const area=(name='')=>({name,range:'',total:'',closed:'',progress:''});
 const blank=()=>({project:'',areas:['一期','二期','公区及地下室'].map(area),source:'',keepSource:false,precision:'1'});
 const check=(ok,err)=>{if(!ok)throw Error(err)};
 const isTitle=s=>one(s).endsWith(kind);
 const count=s=>/^(?:0|[1-9]\d{0,7})$/.test(s);
 function ratio(a,b,places){
  if(!a||b<0||b>a)return '—';
  const factor=10**places;
  return (Math.floor((b*100*factor+a/2)/a)/factor).toFixed(places)+'%';
 }
 function parseSummary(raw){
  const [line='',...parts]=lines(raw);
  const found=/^截至(\d{4})年(\d{1,2})月(\d{1,2})日，(.{1,80})项目存量工程缺陷台账累计(\d{1,10})项，已完成整改闭环销项(\d{1,10})项，整体缺陷整改闭环率(\d{1,3}(?:\.\d{1,2})?%|—)。各板块具体情况如下：$/.exec(line);
  if(!found||!parts.length||parts.length>12)return null;
  const [,y,m,d,project,total,closed,rate]=found,areas=[];
  for(const s of parts){
   const match=/^(.{1,32})：累计(\d{1,8})项，完成整改闭环销项(\d{1,8})项，整改闭环率(\d{1,3}(?:\.\d{1,2})?%|—)[；。]$/.exec(s);
   if(!match)return null;
   const [,name,total,closed,rate]=match;
   areas.push({name,total,closed,rate});
  }
  return {date:[y,m.padStart(2,'0'),d.padStart(2,'0')].join('-'),project,total,closed,rate,areas};
 }
 function stats(job,date){
  let total=0,closed=0,valid=true;
  const rates=job.areas.map(g=>{
   if(!count(g.total)||!count(g.closed)||+g.closed>+g.total){valid=false;return '—'}
   total+=+g.total;closed+=+g.closed;
   return ratio(+g.total,+g.closed,+job.precision);
  });
  const rate=valid?ratio(total,closed,+job.precision):'—';
  const old=job.source?parseSummary(job.source):null,notes=[];
  const matching=!!(valid&&old&&date===old.date&&old.project===one(job.project)&&old.areas.length===job.areas.length&&
   old.areas.every((a,i)=>['name','total','closed'].every(k=>a[k]===one(job.areas[i][k]))));
  if(matching){
   if(+old.total!==total||+old.closed!==closed)notes.push('原稿汇总与分项合计不一致，请核对累计和销项数。');
   const compare=(key,total,closed,rate)=>{
    const decimal=rate.match(/\.(\d+)%$/),calc=ratio(+total,+closed,decimal?decimal[1].length:0);
    if(calc!==rate)notes.push(key+'原稿为 '+rate+'，按相同小数位四舍五入为 '+calc+'。');
   };
   compare('整体闭环率',old.total,old.closed,old.rate);
   old.areas.forEach(a=>compare(a.name+'闭环率',a.total,a.closed,a.rate));
  }
  return {total,closed,rate,rates,valid,matching,notes};
 }
 function normalize(d,strict){
  const v=d.job,base=blank();
  check(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>Object.prototype.hasOwnProperty.call(base,k)),'维改报告字段无效。');
  const j={...base,...v};
  const line=(s,n)=>typeof s==='string'&&s.length<=n&&!/[\n\r]/.test(s);
  check(line(j.project,80)&&typeof j.keepSource==='boolean'&&['1','2'].includes(j.precision),'请核对项目和比例位数。');
  check(typeof j.source==='string'&&j.source.length<=3000&&(!j.source||parseSummary(j.source)),'原稿汇总结构不完整。');
  check(Array.isArray(j.areas)&&j.areas.length>0&&j.areas.length<=sequence.length,'请设置 1 至 12 个板块。');
  const names=new Set(),shape=area();
  let length=d.body.length;
  j.areas=j.areas.map((a,i)=>{
   const n='第 '+(i+1)+' 个板块';
   check(a&&Object.keys(a).every(k=>Object.prototype.hasOwnProperty.call(shape,k)),'请检查'+n+'的字段。');
   const g={...shape,...a};
   check(line(g.name,32)&&line(g.range,60)&&line(g.total,8)&&line(g.closed,8)&&typeof g.progress==='string'&&g.progress.length<=20000,'请核对'+n+'的文字长度和数量。');
   g.name=one(g.name);g.range=one(g.range);g.progress=clean(g.progress);
   length+=g.progress.length;
   if(strict){
    check(g.name&&!/[：:]/.test(g.name)&&!names.has(g.name),n+'名称缺失、重名或包含冒号。');
    check(count(g.total)&&count(g.closed),n+'请填写累计数和已闭环数，使用非负整数。');
    check(+g.closed<=+g.total,n+'已闭环数不能大于累计数。');
    check(g.progress.trim(),n+'请补充本期进度，或按实际情况说明无新增进展。');
    names.add(g.name);
   }
   return g;
  });
  check(length<=50000,'各板块进度和督办事项合计不得超过 5 万字。');
  check(d.layout==='report'&&!d.masthead&&!d.to&&!d.scope&&!d.period&&!d.number,'请使用维改报告专用版式及统计日期。');
  if(strict){
   check(dateOK(d.date),'请填写有效统计截止日。');
   check(j.project.trim(),'请填写项目名称。');
   check(d.body.trim(),'请填写本期需重点协调及督办事项。');
  }
  if(j.keepSource&&!stats(j,d.date).matching)j.keepSource=false;
  return j;
 }
 function summary(d,cnDate){
  const j=d.job,s=stats(j,d.date);
  if(j.keepSource&&s.matching)return lines(j.source);
  const linesOut=['截至'+(cnDate(d.date)||'____年__月__日')+'，'+(one(j.project)||'____')+'项目存量工程缺陷台账累计'+
   (s.valid?s.total:'____')+'项，已完成整改闭环销项'+(s.valid?s.closed:'____')+'项，整体缺陷整改闭环率'+s.rate+'。各板块具体情况如下：'];
  j.areas.forEach((a,i)=>linesOut.push((a.name||'____')+'：累计'+(a.total||'____')+'项，完成整改闭环销项'+(a.closed||'____')+
   '项，整改闭环率'+s.rates[i]+(i===j.areas.length-1?'。':'；')));
  return linesOut;
 }
 function parse(raw,d){
  const a=lines(raw),err='维改报告结构不完整。请保留原稿编辑，或核对总体概况、各批次进度和督办事项。';
  d.title=a.shift().replace(/^#\s+/,'');
  check(isTitle(d.title)&&a.shift()===headings[0],err);
  const pos=a.indexOf(headings[1]);check(pos>=2,err);
  const source=a.splice(0,pos).join('\n'),old=parseSummary(source);
  check(old&&dateOK(old.date),err);
  a.shift();d.date=old.date;
  const j=d.job;j.project=old.project;j.keepSource=true;j.source=source;
  j.areas=old.areas.map(({name,total,closed},i)=>{
   const head=a.shift()||'',label='（'+sequence[i]+'）'+name;
   check(head.startsWith(label),err);
   const suffix=head.slice(label.length);
   check(!suffix||/^（.*）$/.test(suffix),err);
   const stop=i===old.areas.length-1?headings[2]:'（'+sequence[i+1]+'）'+old.areas[i+1].name;
   const next=a.findIndex(s=>s.startsWith(stop));check(next>0,err);
   return {name,range:suffix.slice(1,-1),total,closed,progress:readItems(a.splice(0,next))};
  });
  check(a.shift()===headings[2]&&a.length,err);
  d.body=readItems(a);
  return d;
 }
 // Keep secondary labels and continuations, and start a fresh automatic list for each batch.
 function readItems(items){
  let n=1;
  return items.map(s=>{
   const p=/^(\d{1,3})[.．、](?!\d)\s*/.exec(s);
   if(p&&+p[1]===n){n++;return s.slice(p[0].length)}
   return n>1?'> '+s:s;
  }).join('\n');
 }
 function write(d,{text,heading,cnDate,size,line,indent}){
  const h=(i,field)=>heading(headings[i],field,{indent,before:i?60:0,after:0});
  const addItems=(raw,id,field)=>{
   let n=0,search=0;
   for(const s of lines(raw)){
    const at=raw.indexOf(s,search);search=at+s.length;
    const sub=s.startsWith('> '),value=sub?s.slice(2):s.replace(new RegExp('^'+(n+1)+'[.．、](?![0-9])\\s*'),'');
    const list=sub?null:{id,n:++n};
    text(value,field,{list,strong:!sub,left:Math.round(3*size*20),offset:at+s.length-value.length});
   }
  };
  text(one(d.title),'title',{role:'title',font:'宋体',bold:true,size:14,line:Math.max(line,420),align:'center',after:line,keep:true,together:true});
  h(0,'date');summary(d,cnDate).forEach((s,i)=>text(s,i?'area'+(i-1):'date',{indent:i?1.5:indent,keep:!i}));
  h(1,'area0');
  d.job.areas.forEach((a,i)=>{
   heading('（'+sequence[i]+'）'+a.name+(a.range?'（'+a.range+'）':''),'area'+i,{role:'subheading',indent:1.5,before:0,after:0});
   addItems(a.progress,i+1,'progress'+i);
  });
  h(2,'body');addItems(d.body,d.job.areas.length+1,'body');
 }
 function dateWarning(filename,date){
  const found=filename.match(/(?:^|\D)((?:19|20)\d{2})[.\-/]?(\d{1,2})[.\-/]?(\d{1,2})(?!\d)/);
  const day=found&&[found[1],found[2].padStart(2,'0'),found[3].padStart(2,'0')].join('-');
  return day&&dateOK(day)&&day!==date?'文件名日期 '+day+' 与统计截止日 '+date+' 不同，请以台账核对。':'';
 }
 function notes(raw,filename=''){
  try{
   const {job,date}=parse(raw,{job:blank()});
   const notes=stats(job,date).notes,warning=dateWarning(filename,date);
   if(warning)notes.unshift(warning);
   return notes;
  }catch(_){return ['无法完整识别维改报告分项，请使用原稿编辑核对。']}
 }
 return {kind,headings,area,blank,normalize,stats,parse,summary,write,notes,dateWarning,isTitle};
})();
if(typeof module!=='undefined')module.exports=maintenance;
