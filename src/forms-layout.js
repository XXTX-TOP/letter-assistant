// Make the physical row plan once in twips. Desktop, browser and Word share the
// same spans, repeated identifiers, signature rows and attachment positions.
function buildWorkForm(d,api,{items,text,cnDate}){
 const def=api.records.get(d.kind),q=d.sheet,{id,labels}=def;
 const {geo,size,line,family}=api.style(d.kind),subject=api.fileName(d);
 const base={project:true,kind:d.kind,subject,embed:d.embed,geo,size,line,family,items,no:def.code,record:false,header:null,pageStyle:'none',date:''};
 const path=k=>k?'sheet.'+k:'';
 if(def.schedule){
  const widths=[2128,2128,2128,2128,geo.width-8512],margin=36;
  const month=(q.year||'____')+'年'+(q.month||'__')+'月',title=q.headline.trim()||'电梯维保进行中';
  const para=(s,k='',opts={})=>({text:s,key:k,path:path(k),size:11.5,line:288,before:0,after:0,align:'center',...opts});
  const cell=(s,k,opts)=>({span:1,paras:[para(s,k,opts)]});
  const heading=()=>({height:398,cells:['工作时间','维保电梯区域','保养人','本月维保次数','备注'].map(name=>({...cell(name,'',{color:'FFFFFF',bold:true}),fill:'946F5B'}))});
  const val=(k,placeholder)=>q[k].trim()||placeholder;
  const content=(s,k,opts={})=>text(s,'wf'+k,{font:'宋体',size:11.5,line:440,indent:0,align:'left',paths:[path(k)],...opts});
  const intro='您好！为了确保小区的电梯良好运行，便于业主出行，'+val('company','________________')+'将在'+month+'份对'+val('scope','________')+'进行维保，具体安排如下：';
  const note=val('access','通行安排：________________________________________________________');
  const reminder=val('remark','维保内容：');
  const times=n=>n?'第'+(n<=10?' 一二三四五六七八九十'[n]:n)+'次维保':'';
  function lines(s,n){
   let rows=0,width=0;
   for(const ch of s){
    if(ch==='\n'){rows+=Math.max(1,Math.ceil(width/n));width=0}
    else width+=ch.charCodeAt(0)<128 ? .55 : 1;
   }
   return rows+Math.max(1,Math.ceil(width/n));
  }
  const plan=api.visits(q).rows;
  if(!plan.length)for(let i=0;i<def.capacity;i++)plan.push({i,day:'',area:'',workers:'',n:0});
  const printRow=r=>{
   const key='entries.'+r.i+'.';
   return {height:Math.max(377,80+288*lines(r.workers,8)),area:r.area,cells:[
    cell(r.day?month+String(Number(r.day)).padStart(2,'0')+'日':'',key+'days'),
    cell(r.area.replace(/[、，]/g,'\n'),key+'area'),cell(r.workers,key+'workers'),cell(times(r.n)),cell('')]};
  };
  const merge=(rows,col,start,end)=>{
   if(end-start<2)return;
   const c=rows[start].cells[col];
   c.down=end-start;c.merge='restart';
   for(let j=start+1;j<end;j++)rows[j].cells[col]={...cell(''),merge:'continue'};
  };
  function pageRows(part){
   const rows=part.map(printRow);
   for(let i=0;i<rows.length;){
    let j=i+1;
    while(j<rows.length&&rows[i].area&&rows[j].area===rows[i].area)j++;
    const label=rows[i].cells[1].paras[0],length=lines(label.text,8);
    if(length>j-i){label.size=10;label.line=224}
    const needed=80+label.line*length;
    const spare=needed-rows.slice(i,j).reduce((t,r)=>t+r.height,0);
    if(spare>0)rows[j-1].height+=spare;
    merge(rows,1,i,j);i=j;
   }
   rows[0].cells[4]=cell(reminder,'remark',{line:420});
   merge(rows,4,0,rows.length);
   const extra=80+420*lines(reminder,8)-rows.reduce((s,r)=>s+r.height,0);
   if(extra>0)for(const r of rows)r.height+=Math.ceil(extra/rows.length);
   return [heading(),...rows];
  }
  const pages=[];
  for(let at=0;at<plan.length;){
   let n=Math.min(def.capacity,plan.length-at),batch;
   for(;n;n--){
    batch=pageRows(plan.slice(at,at+n));
    if(batch.reduce((v,r)=>v+r.height,0)<=8420)break;
   }
   if(!n)throw Error('单条维保信息或备注过长，请将详细内容另附。');
   pages.push(batch);at+=n;
  }
  pages.forEach((rows,i)=>{
   content(title+(i?'（续）':''),'headline',{role:'title',size:17.5,bold:true,line:550,indent:3,align:'left',after:170,color:'946F5B',keep:true,together:true,pageBefore:!!i});
   if(!i){
    content(val('salutation','尊敬的________：'),'salutation',{left:375,keep:true});
    content(intro,'company',{indent:2,left:375,after:145,paths:['company','year','month','scope'].map(path),keep:true});
   }
   items.push({type:'sheetPage',lift:true,rows,widths,margin,note:'',field:'wfpage',pageBefore:false});
  });
  content(note,'access',{before:130,line:405,left:170,keep:true});
  const left=Math.max(0,geo.width-3000);
  content(val('issuer','________________'),'issuer',{left,line:385,align:'center',keep:true});
  content(cnDate(q.day)||'____年__月__日','day',{left,line:385,align:'center'});
  return {...base,liftPaper:true,header:{branding:true},date:q.day};
 }
 if(def.resident){
  api.resident.write(d.kind,q,{text,geo,items});
  return {...base,resident:true};
 }
 if(!id){
  const fields=['subject','place','urgency','funds','contact','phone'];
  for(const [key,value] of api.ticketText(q)){
   const title=key==='title',head=/^h\d$/.test(key),intro=key==='description',label=fields.includes(key);
   const paths=key==='area'?['area','current','issue','impact','purpose','target','action']:key==='inspect'?['inspect','verify']:[key];
   text(value,'wf'+key,{paths:paths.map(path),handLines:value.includes('____'),role:title?'title':head?'heading':'',size:title?22:14,line:title?660:line,
    align:title?'center':label||head||intro||value.includes('___')?'left':'both',
    indent:label||head||title||intro?0:2,bold:head||title||intro,font:title?'宋体':family,
    before:intro?180:head?105:0,after:title?220:0,keep:title||intro||head,together:title||head,flow:!head});
  }
  return base;
 }
 const widths={
  24:[1567,3250,1511,3070],21:[2068,6623],22:[1222,315,2484,1540,3034],
  12:[965,277,1378,965,1193,696,546,463,2771],45:[709,1276,3260,2127,2126,1984,1985,1119],
  46:[1080,900,2709,12,1934,2743],48:[1778,3118,104,1597,8,3475],50:[2235,2599,1795,425,2517],
  57:[2198,2491,5,1941,2743],58:[2198,2491,1946,2743],59:[2198,2491,1946,2743]
 }[id];
 const head=[],data=[],foot=[],margin=84;
 const room=geo.h-geo.printTop-geo.b-330-(def.note?700:0)-(def.elevator?1540:0);
 const value=s=>s.trim();
 const para=(s,k='',align='center',opts={})=>({text:s,key:k,path:path(k),align,size,line:308,before:0,after:0,...opts});
 const cell=(p,span=1,top=false)=>({paras:Array.isArray(p)?p:[p],span,top});
 const label=(s,n=1)=>cell(para(s),n);
 const field=(k,n=1)=>cell(para(value(q[k]),k),n);
 const row=(height,cells,min=height)=>({height,cells,min});
 const pair=(left,right,height,spans=[1,1,1,1])=>row(height,[label(labels[left],spans[0]),field(left,spans[1]),label(labels[right],spans[2]),field(right,spans[3])],Math.min(height,650));
 function units(s){
  const n=s.codePointAt(0);
  return n<128?(s===' '?0.5:/[MW@]/.test(s)?.95:/[A-Z]/.test(s)?.75:.55):n>65535?1.2:1;
 }
 function lineCount(s,width,pt){
  const per=Math.max(1,width/(pt*20)-.14);
  let n=1,used=0;
  for(const ch of s){
   if(ch==='\n'){n++;used=0;continue}
   const step=units(ch);
   if(used&&used+step>per){n++;used=0}
   used+=step;
  }
  return n;
 }
 function measure(r){
  let at=0;
  r.need=0;
  for(const c of r.cells){
   const w=widths.slice(at,at+c.span).reduce((a,b)=>a+b,0)-margin*2;
   at+=c.span;
   let height=60;
   for(const p of c.paras){
    p.before=0;
    const n=p.pics?1:lineCount(p.text,w-(p.left||0),p.size);
    height+=p.line*n+p.after;
   }
   c.height=height;
   r.need=Math.max(r.need,height);
  }
  if(at!==widths.length)throw Error('表格列数不匹配');
  r.height=Math.max(r.height,r.need);r.min=Math.max(r.min,r.need);
  return r;
 }
 function imageLine(photos,width){
  const w=Math.floor((width-2*margin-180-(photos.length-1)*160)/photos.length);
  const pics=photos.map(photo=>{
   const scale=Math.min(w/photo.w,(photos.length===1?2700:photos.length===2?2460:2080)/photo.h);
   return {photo,w:Math.max(1,Math.floor(photo.w*scale)),h:Math.max(1,Math.floor(photo.h*scale))};
  });
  return para('','photos','center',{pics,line:Math.max(...pics.map(p=>p.h))+130,after:40});
 }
 // Break exceptionally long cells into independently printable continuation rows.
 // Never truncate rows, duplicate a signature or infer an approval.
 function narrative(k,height,opts={}){
  const incident=id===12,first=incident?0:1,span=widths.length-first;
  const width=widths.slice(first).reduce((a,b)=>a+b,0);
  const photo=def.photo===k?q.photos:[];
  const chunks=[];
  let current='',n=0,used=0;
  const cap=Math.floor((width-2*margin)/240)-2;
  for(const ch of value(q[k])){
   if(used+units(ch)>cap||ch==='\n'){n++;used=0}
   if(n>=21){chunks.push(current);current='';n=0}
   current+=ch;if(ch!=='\n')used+=units(ch);
  }
  chunks.push(current);
  const groups=[];
  for(let i=0;i<photo.length;i+=4)groups.push(imageLine(photo.slice(i,i+4),width));
  const total=Math.max(1,chunks.length+Math.ceil(Math.max(0,groups.length-1)/2));
  let offset=0;
  for(let i=0;i<total;i++){
   const raw=chunks[i]||'',prefix=incident?labels[k]+(i?'（续）':'')+'：':'';
   const blocks=[para(prefix+raw,k,'left',{offset,prefix:prefix.length})];
   offset+=raw.length;
   if(i===chunks.length-1&&groups.length)blocks.push(groups.shift());
   else if(i>=chunks.length)blocks.push(...groups.splice(0,2));
   if(incident&&i===total-1){
    const key=k+'Sign',signature=value(q[key]);
    blocks.push(para(labels[key]+'：'+signature,key,'left',{bottom:true,left:signature.length>11?2700:4560}));
   }
   const cells=[cell(blocks,span,true)];
   if(!incident)cells.unshift(label((opts.label||labels[k])+(i?'（续）':'')));
   data.push(row(i===0?height:640,cells,incident?960:680));
  }
 }
 function progressOrMaterials(){
  const log=id===45,sample=id===57,spans=sample?[1,1,2,1]:[1,1,1,1];
  if(log){
   head.push(row(465,[cell(para('项目名称：'+value(q.project),'project','left'),3),cell(para('工程项目名：'+value(q.job),'job','left'),5)]));
   head[0].plain=true;
  }else head.push(pair('project','category',799,spans));
  const names=Object.keys(def.columns);
  const headings=names.map((k,i)=>label(def.columns[k],log?1:spans[i]));
  if(log)headings.unshift(label('序号'));
  head.push(row(log?585:799,headings));
  const populated=Math.max(def.capacity,q.entries.length);
  for(let i=0;i<populated;i++){
   const r=q.entries[i]||api.entry(def);
   const cells=names.map((k,j)=>cell(para(r[k].trim(),'entries.'+i+'.'+k,k==='content'?'left':'center'),log?1:spans[j]));
   if(log)cells.unshift(label(Object.values(r).some(v=>v.trim())?String(i+1):''));
   data.push(row(log?552:799,cells,log?500:680));
  }
  if(sample)foot.push(pair('contractor','center',1964,[1,2,1,1]),row(1441,[label(labels.engineer),field('engineer',4)],1120),row(1432,[label(labels.quality),field('quality',4)],1120));
  else if(!log)foot.push(pair('contractor','center',1152),pair('engineer','quality',1174));
 }
 function elevatorRows(){
  const wk=id===21;
  const heading=(s,key,align,opts={})=>text(s,key,{font:'宋体',size:14,line:560,indent:0,align,keep:true,together:true,...opts});
  heading(d.kind,'title','center',{role:'title',bold:true,size:22,before:0,after:wk?300:0});
  const p=(s,k,align='left',opts={})=>para(s,k,align,{line:385,...opts});
  if(wk){
   heading('日期：'+(q.day?cnDate(q.day):'　　年　月　日')+'　 公司：'+(q.project.trim()||'　　　　　　')+'　 第 '+(q.week||'　')+' 周',
    'wfday','center',{size:12,after:80});
   const answer=(k,h)=>row(h,[cell(p(labels[k],'','center',{line:560})),cell(p(q[k],k))]);
   data.push(answer('previous',2476),answer('risks',2452));
   const options=api.riskOptions.map((s,i)=>p((q.evaluation===String(i+1)?'☑':'☐')+' '+s,'evaluation','left',{line:560}));
   data.push(row(1892,[cell(p(labels.evaluation,'','center',{line:560})),cell(options)]),answer('next',1459));
   for(const k of ['officer','director']){
    const date=q[k+'Date'];
    const sig=p('签名：　　　　　　　　　'+(date?cnDate(date):'　　 年　 月　 日'),k+'Date','right',{bottom:true});
    foot.push(row(k==='officer'?1584:1288,[cell([p(labels[k]+'：'+q[k],k),sig],2,true)]));
   }
  }else{
   heading((q.year||'　　　')+'年（'+(q.month||'　')+'）月','wfyear','center',{size:15,after:280});
   head.push(pair('meetingTime','venue',488,[2,1,1,1]),pair('host','recorder',523,[2,1,1,1]));
   data.push(row(1690,[cell(p('参会人员：'+q.attendees,'attendees'),5,true)]));
   const topics=Object.entries(api.monthlyTopics).map(([k,label],i)=>p((i+1)+'.'+label+'：'+q[k],k,'left',{after:720}));
   data.push(row(7499,[cell([p('会议内容：','','left',{after:105}),...topics],5,true)]));
   foot.push(row(728,[label('备 注'),cell(p(q.remark,'remark'),4)]));
  }
 }
 if(def.assessment)return api.assessment.build(d,def,base,{text,items,cnDate,para,cell,label,row,field});
 if(def.interview){
  const pages=api.interview.build(q,{para,cell,row,label,field,measure,room,margin,widths,cnDate,units,lineCount});
  pages.forEach((rows,i)=>items.push({type:'sheetPage',field:'wfpage',rows,widths,margin,pageBefore:i>0}));
  const header={branding:d.branding,title:api.interview.title(q),effective:q.effectiveOn,custom:!!q.headline.trim(),pt:18};
  return {...base,interview:true,header,date:q.day};
 }
 if(def.elevator)elevatorRows();
 else if(id===12){
  const date=q.day?cnDate(q.day):'　　年　月　日',time=q.time?q.time.slice(0,2)+'时'+q.time.slice(3)+'分':'　时　分';
  const when=para(date+' '+time,'day','center',{paths:[path('day'),path('time')]});
  head.push(row(643,[label('发生时间',2),cell(when,3),label('发生地点',2),field('place',2)]));
  Object.keys(api.sections).forEach((k,i)=>narrative(k,[3750,2496,2496,2200][i]));
  foot.push(row(1184,[label('记录人'),field('recorder',2),label('负责人'),field('leader',2),label('备注',2),field('remark')],880));
 }else if(def.columns)progressOrMaterials();
 else if(id===46){
  const sign=k=>cell([para(labels[k]+'：'+value(q[k]),k,'left'),para(q[k+'Date']?cnDate(q[k+'Date']):'　年　月　日',k+'Date','right',{bottom:true})],k==='leader'?4:2,true);
  const spans=[2,1,2,1];
  head.push(pair('project','category',799,spans));
  data.push(pair('amount','company',730,spans),pair('contact','vendor',796,spans),pair('phone','vendorPhone',723,spans));
  narrative('content',4111,{label:'验\n收\n内\n容'});
  for(const [k,h] of [['reviewers',1124],['opinion',1474],['quality',1382]])narrative(k,h);
  foot.push(row(1775,[sign('leader'),sign('contractor')],1410));
 }else if(id===48){
  head.push(pair('project','job',799,[1,1,2,2]));data.push(pair('inspector','when',796,[1,1,2,2]));
  narrative('content',4936,{label:'工\n程\n整\n改\n内\n容'});
  data.push(pair('deadline','leader',1330,[1,2,2,1]));
  narrative('recheck',2889);narrative('opinion',1959);
 }else if(id===50){
  head.push(pair('project','applicationDate',806,[1,1,2,1]));
  data.push(pair('job','company',830,[1,1,2,1]),pair('term','acceptanceDate',884,[1,1,2,1]));
  for(const k of ['due','paid']){
   const amount=api.refund(q[k]);
   data.push(row(k==='due'?910:935,[label(labels[k]),cell(para('人民币'+(amount?.upper||'　万　千　百　拾　元整'),k,'center'),3),
    cell(para('￥'+(amount?.digits||''),k,'left'))]));
  }
  narrative('reason',2611);narrative('withheld',2691);
  foot.push(pair('manager','accountant',1221,[1,1,1,2]),pair('leader','contractor',1335,[1,1,1,2]));
 }else if(id===59){
  head.push(pair('project','category',799));
  data.push(pair('contact','phone',799),pair('amount','urgency',799),row(799,[label(labels.address),field('address',3)]));
  narrative('description',4601);narrative('materials',1619);narrative('quantity',1469);
  foot.push(pair('applicant','approver',2024));
 }
 const all=[...head,...data,...foot];
 all.forEach(measure);
 const sum=(list,k='height')=>list.reduce((n,r)=>n+r[k],0);
 function put(list){
  const extra=Math.max(0,sum(list)-room),space=sum(list)-sum(list,'min');
  const rows=list.map(r=>{
   const height=Math.max(r.min,r.height-(extra&&space?Math.ceil(extra*(r.height-r.min)/space):0));
   const cells=r.cells.map(c=>{
    const paras=c.paras.map(p=>p.bottom?{...p,before:Math.max(0,height-c.height-42)}:p);
    return {...c,paras};
   });
   return {...r,height,cells};
  });
  if(sum(rows)>room)throw Error('某一行内容超过整页，请分行或拆分记录。');
  items.push({type:'sheetPage',field:'wfpage',rows,widths,margin,note:def.note||'',pageBefore:!def.elevator&&!!items.length});
 }
 if(def.elevator){
  // Source geometry is retained for ordinary entries. A longer weekly or
  // monthly record can use another page, never a clipped exact-height row.
  if(sum(all,'min')>room){
   const index=data.findIndex(r=>r.min>room);
   if(index>=0)throw Error('单行内容过长，请移入附件材料，原文仍在编辑区。');
   const pages=[];let batch=[];
   for(const r of all){
    if(batch.length&&sum(batch,'min')+r.min>room){pages.push(batch);batch=[]}
    batch.push(r);
   }
   if(batch.length)pages.push(batch);
   pages.forEach((part,i)=>{put(part);items[items.length-1].pageBefore=i>0});
  }else put(all);
  if(id===22)text('附件材料：'+q.attachment,'wfattachment',{font:'宋体',size:12,line:385,indent:0,align:'left',before:75});
  return base;
 }
 if(sum(all,'min')<=room&&(!def.capacity||data.length<=def.capacity))put(all);
 else{
  const pending=data.slice();
  while(pending.length){
   const batch=[...head],max=def.capacity||Infinity;
   let count=0;
   while(pending.length&&count<max){
    const tail=pending.length===1?foot:[];
    if(sum(batch,'min')+pending[0].min+sum(tail,'min')>room)break;
    batch.push(pending.shift());count++;
   }
   if(!count)throw Error('单行记录过长，请拆分为多条。');
   if(!pending.length)batch.push(...foot);
   put(batch);
  }
 }
 return {...base,formCode:def.code,header:{code:def.code,branding:d.branding,title:d.kind,pt:id===46?16:18}};
}
if(typeof module!=='undefined')module.exports=buildWorkForm;
