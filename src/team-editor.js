// Structured entry is reversible. Keep the visible text authoritative when
// the layout of a pasted duty list is not the one this editor understands.
function makeTeamEditor({changedDoc,get,openDraft}){
 const api=projectDocs.team,root=$('teamFields'),parts=$('teamParts'),body=$('docBody'),title=$('docTitle');
 let kind='',q=null;
 function button(host,label,click,id='',off=false){
  const b=document.createElement('button');
  b.type='button';b.className='link';b.textContent=label;b.onclick=click;b.disabled=off;
  if(id)b.id=id;host.append(b);return b;
 }
 function commit(order){
  const next=api.compose(kind,q);
  if(next.length>projectDocs.schema.body){
   q=api.read(kind,body.value);draw();notify('内容过长，已保留上次可保存的内容。请拆分日报。');return;
  }
  if(order)formatUI.arrangeLines(body.value,next,null,order);
  if(body.value!==next||order){body.value=next;changedDoc('docBody')}
  count();
 }
 function count(){
  const status=$('teamStatus');if(!status)return;
  const missing=q.rows.filter(v=>kind===api.plan?!v.plan.trim():![v.done,v.pending,v.impact].some(s=>s.trim()));
  const names=q.rows.map(v=>v.name.trim()).filter(Boolean);
  const same=[...new Set(names.filter((n,i)=>names.indexOf(n)!==i))];
  const extra=same.length?'　同名人员按序号分开保留，建议补充班组或岗位（'+same.join('、')+'）':'';
  status.textContent=q.rows.length+' 人 · '+(missing.length?(kind===api.plan?'待安排 ':'待反馈 ')+missing.length+' 人　'+missing.map(r=>r.name||'未填姓名').join('、'):kind===api.plan?'任务已填写':'已有反馈，请核实结果')+extra;
 }
 function field(host,caption,id,obj,key,rows=0){
  const label=document.createElement('label'),name=document.createElement('span'),el=document.createElement(rows?'textarea':'input');
  label.className='field';name.textContent=caption;el.id=id;el.value=obj[key];el.maxLength=rows?6000:60;
  if(rows)el.rows=rows;
  if(key==='when')el.type='time';
  el.oninput=el.oncompositionend=e=>{
   if(e.isComposing)return;
   const value=el.value.replace(/[\r\n]+/g,'；');
   const s=key==='name'?value.replace(/[：:]/g,''):value;
   if(el.value!==s)el.value=s;obj[key]=s;commit();
  };
  label.append(name,el);host.append(label);
 }
 function draw(focus=-1){
  parts.replaceChildren();parts.hidden=!q;$('plainBody').hidden=!!q;
  $('teamMode').textContent=q?'编辑全文':'分项填写';
  if(!q)return;
  const plan=kind===api.plan,toolbar=document.createElement('div');
  toolbar.className='dailyActions';parts.append(toolbar);
  button(toolbar,'日期填今天',()=>{
   const [,m,d]=letterTools.today().split('-');
   const prior=/^(\d+)月(\d+)日[｜|]/.exec(title.value.normalize('NFKC'));
   if(!plan&&prior&&(+prior[1]!==+m||+prior[2]!==+d)){
    const filled=q.summary.trim()||q.rows.some(row=>api.keys.some(k=>k!=='plan'&&row[k].trim()));
    if(filled&&!confirm('只将日期从'+prior[1]+'月'+prior[2]+'日改为'+(+m)+'月'+(+d)+'日，保留已填的完成情况、未完点位、异常、证据和汇总。若需清空旧进度，请取消并选择“沿用人员另起一份”。确认只改日期？'))return;
   }
   title.value=+m+'月'+(+d)+'日｜'+title.value.replace(/^[\d０-９_＿]+月[\d０-９_＿]+日[｜|]/,'');
   title.dispatchEvent(new Event('input',{bubbles:true}));
  },'teamToday');
  if(plan)button(toolbar,'按分工生成工作日报',()=>{
   try{
    const draft=api.fromPlan(get());
    if(!confirm('只带入人员和计划，实际完成、异常、未测点位和证据均留空。确认生成日报？'))return;
    openDraft(draft);
   }catch(e){notify(e.message)}
  },'teamToReport');
  button(toolbar,'沿用人员另起一份',()=>{
   if(!confirm('保留标题中的项目和人员，清空任务、进度与日期。继续吗？'))return;
   const d=projectDocs.blank(kind),next=api.initial(kind,0);
   next.rows=q.rows.map(v=>({...api.row(),name:v.name}));next.when=q.when;
   d.body=api.compose(kind,next);d.embed=get().embed;d.pageStyle=get().pageStyle;
   const matched=/^[\d_]+月[\d_]+日[｜|](.+)$/.exec(title.value);
   if(matched)d.title='____月____日｜'+matched[1];
   openDraft(d);
  },'teamAnother');
  const area=document.createElement('textarea');
  area.id='teamText';area.readOnly=true;area.hidden=true;area.setAttribute('aria-label','分工或日报群消息');
  toolbar.after(area);
  button(toolbar,'复制群消息',()=>{
   try{
    const {d}=projectDocs.prepare(get());
    if(!documentCheck.inspect(d,null,true))return;
    const text=[d.title,d.body.split('\n').join(plan?'\n\n':'\n'),d.closing,d.issuer,d.dept,d.showDate?projectDocs.cnDate(d.date):''].filter(Boolean).join('\n\n');
    return filing.copyMessage(text,d,area,'群消息文字已复制，未发送。');
   }catch(e){notify(e.message)}
  },'teamCopy');
  const info=document.createElement('output');info.id='teamStatus';info.className='hint';parts.append(info);count();
  q.rows.forEach((v,i)=>{
   const card=document.createElement('section'),bar=document.createElement('div'),label=document.createElement('strong'),tools=document.createElement('div');
   card.className='teamCard group';bar.className='labelrow';label.textContent='第 '+(i+1)+' 人';tools.className='actions2';
   const order=q.rows.map((_,j)=>j);
   function rebuild(j){
    const n=plan?1:api.keys.length+1;
    commit(order.flatMap(at=>Array.from({length:n},(_,k)=>n*at+k)));draw(j);
   }
   function move(j){
    [order[i],order[j]]=[order[j],order[i]];
    [q.rows[i],q.rows[j]]=[q.rows[j],q.rows[i]];rebuild(j);
   }
   button(tools,'上移',()=>move(i-1),'',i===0);button(tools,'下移',()=>move(i+1),'',i===q.rows.length-1);
   button(tools,'删除',()=>{
    if(Object.values(v).some(Boolean)&&!confirm('删除这一位人员及其任务记录吗？'))return;
    q.rows.splice(i,1);order.splice(i,1);rebuild(Math.min(i,q.rows.length-1));
   },'',q.rows.length===1);
   bar.append(label,tools);card.append(bar);parts.append(card);
   field(card,'姓名','teamName'+i,v,'name');
   for(const key of plan?['plan']:api.keys)field(card,plan?'工作安排、重点点位和反馈要求':api.labels[key],'team-'+key+i,v,key,key==='plan'?4:2);
  });
  button(parts,'＋ 添加人员',()=>{q.rows.push(api.row());commit();draw(q.rows.length-1)},'teamAdd',q.rows.length>=80);
  field(parts,'汇总时间','teamWhen',q,'when');field(parts,plan?'统一反馈要求':'汇总与需协调事项','teamSummary',q,'summary',3);
  if(focus>=0)$('teamName'+focus)?.focus();
 }
 function write(d){
  kind=d.kind;root.hidden=!api.is(kind);q=null;parts.replaceChildren();
  if(root.hidden)return;
  $('teamHeading').textContent=kind;
  q=api.read(kind,d.body);draw();
 }
 parts.oninput=()=>{const area=$('teamText');if(area)area.hidden=true};
 $('teamMode').onclick=()=>{
  if(q){q=null;draw();body.focus();return}
  q=api.read(kind,body.value);
  if(!q)return notify('无法完整分项，已保留原文。请核对逐人编号、姓名及最后的汇总行。');
  draw();
 };
 return {write};
}
