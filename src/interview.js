// One printed record per interview. The topic library suggests questions only.
// Dates, statements, measures, outcomes and signatures all require their own evidence.
const interviewRecord=(()=>{
 const kind='约谈记录表';
 const labels={project:'项目名称',headline:'页眉标题',effectiveOn:'表单生效日期',day:'会议日期',time:'开始时间',venue:'会议地点',subject:'会议名称',mode:'会议形式',
  host:'主持人',recorder:'记录人',organizer:'约谈单位',target:'被约谈单位',attendees:'参会人员',background:'约谈背景及依据',
  disposition:'处理及考核意见',feedback:'反馈与复查要求',feedbackBy:'书面反馈截止日期',reviewer:'复查人',notes:'双方补充意见',attachment:'附件及记录编号'};
 const columns={issue:'问题及依据',reply:'被约谈方说明',action:'整改要求',owner:'责任单位或责任人',deadline:'完成时限'};
 const outlines={
  '保安服务':{name:'秩序维护服务专项约谈',items:['门岗值守及交接班','来访登记与通行管理','公共出入口管理','岗位培训与巡查记录']},
  '电梯服务':{name:'电梯运行与维保服务专项约谈',items:['故障记录及涉及梯号','维保记录与检测材料','通话系统及现场反馈','后续复核与信息公示']},
  '垃圾清运':{name:'垃圾清运服务专项约谈',items:['清运区域、频次和时段','积存点位及清运记录','清运现场保洁与恢复','整改回执与现场复核']}
 };
 const definition={code:'',interview:true,columns,multi:['attendees','background','disposition','feedback','notes','attachment'],entryMulti:['issue','reply','action'],
  guide:'约谈纪要 约谈记录 供应商 外委单位 保安服务 秩序维护 电梯故障 垃圾清运 问题 整改责任 时限 双方签字'};
 const filled=r=>Object.values(r).some(s=>s.trim());
 const title=q=>q.headline.trim()||q.project.trim()+kind;
 function append(q,name){
  if(!Object.hasOwnProperty.call(outlines,name))throw Error('请选择约谈提纲。');
  const outline=outlines[name],issues=new Set(q.entries.map(r=>r.issue.trim()));
  const additions=outline.items.filter(s=>!issues.has(s));
  if(!additions.length)return 0;
  const entries=q.entries.slice();
  while(entries.length&&!filled(entries[entries.length-1]))entries.pop();
  if(entries.length+additions.length>200)throw Error('约谈事项最多 200 项。');
  q.entries=entries.concat(additions.map(issue=>({issue,reply:'',action:'',owner:'',deadline:''})));
  if(!q.subject.trim())q.subject=outline.name;
  return additions.length;
 }
 function limits(key,row){
  if(row)return definition.entryMulti.includes(key)?2000:90;
  if(['day','effectiveOn','feedbackBy'].includes(key))return 10;
  if(key==='time')return 5;
  return definition.multi.includes(key)?8000:({headline:24,project:20,mode:30,subject:80,venue:60,host:50,recorder:50})[key]||120;
 }
 function issues(q){
  const notes=[],problems=[];
  if(q.time&&!q.day)notes.push('已填开始时间，请补充会议日期。');
  if(q.day&&q.feedbackBy&&q.feedbackBy<q.day)problems.push('书面反馈截止日期早于会议日期，请核对。');
  const missing=[],incomplete=[];
  q.entries.forEach((e,i)=>{
   if(!filled(e))return;
   if(!e.issue.trim())missing.push(i+1);
   if(e.action.trim()&&(!e.owner.trim()||!e.deadline.trim()))incomplete.push(i+1);
  });
  if(missing.length)notes.push('第 '+missing.join('、')+' 项尚未填写问题及依据。');
  if(incomplete.length)notes.push('第 '+incomplete.join('、')+' 项已填整改要求，请核对责任人和时限。');
  return {notes,problems};
 }
 // Split by printable width, never UTF-16 code units. Reserve space for the
 // actual label on continuation pages. The concatenated fragments retain newlines.
 function build(q,{para,cell,row,label,field,measure,room,margin,widths,cnDate,units,lineCount}){
  const line=400,width=widths.reduce((a,b)=>a+b,0)-2*margin;
  const when=[q.day?cnDate(q.day):'　　年　月　日',q.time].filter(Boolean).join(' ');
  const head=[
   row(759,[label('会议时间'),cell(para(when,'day','center',{paths:['sheet.day','sheet.time']})),label(labels.venue),field('venue')]),
   row(733,[label(labels.subject),field('subject'),label(labels.mode),field('mode')]),
   row(733,[label(labels.host),field('host'),label(labels.recorder),field('recorder')])
  ];
  for(const r of head){
   for(const c of r.cells)c.paras[0].line=420;
   measure(r);
  }
  const sig=role=>cell([para(role+'（签字或盖章）','','left',{line,bold:true,size:13}),
   para('日期：　　　年　　月　　日','','left',{size:12,line:340,before:640})],2,true);
  const foot=row(1500,[sig('被约谈方'),sig('约谈方')]);
  const available=room-head.reduce((n,r)=>n+r.height,0)-100;
  if(available<foot.height+4*line)throw Error('约谈表头过长，请缩短会议名称或会议地点。');
  const groups=[];
  const group=()=>groups.push([]);
  function add(k,raw,prefix,space=0,optional=false){
   const value=raw.trim();
   if(optional&&!value)return;
   const list=groups[groups.length-1];
   // Keep short entries with their own response and deadline. A long entry
   // gets independent continuation paragraphs, rather than a non-splittable row.
   const n=lineCount(prefix+value,width-360,15);
   let offset=0;
   do{
    const lead=offset?prefix.replace(/：$/,'（续）：'):prefix;
    let end=value.length;
    if(n>8){
     let count=1,used=[...lead].reduce((v,c)=>v+units(c),0);
     const cap=(width-360)/300-.2;
     end=offset;
     for(const ch of value.slice(offset)){
      const step=units(ch);
      if(ch==='\n'||used+step>cap){if(++count>8)break;used=0}
      if(ch!=='\n')used+=step;
      end+=ch.length;
     }
    }
    const text=lead+value.slice(offset,end);
    const p=para(text,k,'left',{line,offset,prefix:lead.length,after:value?0:space,tag:k,more:offset>0});
    p.cost=lineCount(text,width-360,15)*line+p.after;
    list.push(p);
    offset=end;
   }while(offset<value.length);
  }
  const part=(k,space=0,optional=false)=>add(k,k==='feedbackBy'&&q[k]?cnDate(q[k]):q[k],labels[k]+'：',space,optional);
  group();part('project',0,true);part('organizer');part('target');part('attendees');
  group();part('background',line);
  const entries=q.entries.map((r,i)=>[r,i]).filter(([r])=>filled(r));
  if(!entries.length)entries.push([Object.fromEntries(Object.keys(columns).map(k=>[k,''])),0]);
  entries.forEach(([r,i],number)=>{
   group();
   for(const [k,label] of Object.entries(columns)){
    const lead=(k==='issue'?(number+1)+'．':'')+label+'：';
    add('entries.'+i+'.'+k,r[k],lead,k==='issue'||k==='action'||k==='reply'&&entries.length===1?line:0);
   }
  });
  group();part('disposition',line);part('feedback',line);
  group();part('feedbackBy');part('reviewer');part('notes',line);part('attachment',0,true);
  // The last content group travels with the two signature spaces. A page
  // break must not leave a detached, anonymous signature page.
  const chunks=[],cap=available-line;
  for(const list of groups){
   if(!list.length)continue;
   const height=list.reduce((n,p)=>n+p.cost,0);
   if(height<=Math.min(cap-foot.height,12*line))chunks.push({list,height});
   else for(const p of list)chunks.push({list:[p],height:p.cost});
  }
  const pages=[];
  let body=[],used=0;
  function finish(last){
   const title=para(pages.length?'会议内容（续）：':'会议内容：','','left',{line,bold:true});
   const height=available-(last?foot.height:0);
   const content=row(height,[cell([title,...body],4,true)]);
   pages.push([...head,content,...(last?[foot]:[])]);
   body=[];used=0;
  }
  chunks.forEach(({list,height},i)=>{
   const last=i===chunks.length-1,need=height+(last?foot.height:0);
   if(need>cap)throw Error('单项内容超出版面，请拆分约谈事项。');
   if(body.length&&used+need>cap)finish(false);
   for(const paragraph of list){
    const prev=body[body.length-1];
    if(paragraph.more&&prev?.tag===paragraph.tag){
     // Two adjacent pieces on the same page need no continuation heading.
     prev.text+=paragraph.text.slice(paragraph.prefix);
     prev.cost+=paragraph.cost;
    }else body.push(paragraph);
   }
   used+=height;
  });
  finish(true);
  return pages;
 }
 return {kind,labels,columns,definition,outlines,append,filled,title,limits,issues,build};
})();
if(typeof module!=='undefined')module.exports=interviewRecord;
