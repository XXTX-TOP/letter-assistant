// One source per employee. Both copies always share all editable values.
// The form number identifies a layout, never an issuance or an approval.
const staffAssessment=(()=>{
 const kinds=['考核单','警告通知书'];
 const common={day:'日期',department:'部门',employee:'员工姓名',position:'职位',employeeId:'工号'};
 const levels={'':'留空手填',首次:'首次',严重:'严重',最后:'最后'};
 const statement='本人同意以上的处罚结果，对此无疑义，并将在日后工作中自觉遵守公司的各项管理规定。';
 const copies=['存根','回执'];
 const definitions=kinds.map((kind,i)=>{
  const warning=!!i;
  const labels={...common,...(warning?
    {detail:'违纪行为详述',basis:'处罚依据',level:'警告等级',times:'警告次数'}:
    {detail:'考核事项详述',basis:'考核依据',result:'考核结果',comment:'员工意见'}),maker:'制表人',
    ...(!warning&&{effectiveOn:'表单生效时间',formNumber:'表单编号'})};
  return {kind,labels,code:warning?'JL-RS-50':'',assessment:true,warning,
   multi:warning?['detail','basis']:['detail','basis','result','comment'],
   guide:(warning?'JL-RS-50 违纪行为 处罚依据 警告等级':'员工考核 绩效 考核事项 考核依据 考核结果 员工意见')+' 部门 工号 存根 回执 双联 签名'};
 });
 const limits={day:10,department:24,employee:24,position:24,employeeId:24,level:2,times:3,maker:8,
   effectiveOn:10,formNumber:20,detail:1600,basis:1200,result:1200,comment:720};
 const widths=[1834,1186,1342,1101,953,1230,719,1462],margin=84;
 const wideDepartment=[1834,1422,1182,1101,877,1230,719,1462];
 const columns=q=>q.department.trim().length>4?wideDepartment:widths;
 const identity=['department','employee','position','employeeId'];
 const cut='…'.repeat(39);
 const width=(v)=>v.codePointAt(0)<128?(/[MW@]/.test(v)?.95:/[A-Z]/.test(v)?.76:.56):1;
 function lines(s,n){
  let count=1,w=0;
  for(const v of s){
   if(v==='\n'){count++;w=0;continue}
   const next=width(v);
   if(w+next>n){count++;w=0}
   w+=next;
  }
  return count;
 }
 // Allow the complete second copy to move to another sheet before any
 // signature can be separated. Never shrink or clip the statement to fit.
 function plan(def,q){
  const grid=columns(q);
  const info=Math.max(...identity.map((k,i)=>lines(q[k],(grid[i*2+1]-margin*2)/240-.18)));
  const grow=(k,n=30)=>lines(q[k],n)*314+92;
  const heights=[Math.max(556,info*314+92),Math.max(1196,grow('detail')),Math.max(1010,grow('basis')),
    def.warning?990:Math.max(990,grow('result')),def.warning?1530:Math.max(1530,grow('comment',37)+710)];
  const used=heights.reduce((a,b)=>a+b,0)+565+455+90+564;
  // A two-line department or a second line of notes alone should not
  // double paper consumption. Reclaim blank writing space only.
  let excess=used-6880;
  if(excess>0){
   const floors=[0,Math.max(870,grow('detail')),Math.max(740,grow('basis')),
    def.warning?685:Math.max(740,grow('result')),def.warning?1250:Math.max(1250,grow('comment',37)+710)];
   const adjusted=heights.slice();
   for(const i of [2,3,1,4]){
    const delta=Math.min(excess,heights[i]-floors[i]);
    adjusted[i]-=delta;excess-=delta;
   }
   if(!excess)return {heights:adjusted,separate:false,tooTall:false};
  }
  return {heights,separate:excess>0,tooTall:used>14100};
 }
 function issues(def,q){
  const problems=[],notes=[];
  if(def.warning){
   if(!Object.hasOwnProperty.call(levels,q.level))problems.push('警告等级请单选首次、严重或最后，也可留空。');
   if(q.times&&!/^[1-9]\d{0,2}$/.test(q.times))problems.push('警告次数请填 1 至 999 的整数，未确认时留空。');
  }else if(q.formNumber&&/^_+$/.test(q.formNumber.trim()))problems.push('表单编号待填时请直接留空。');
  const layout=plan(def,q);
  if(layout.tooTall)problems.push('一联内容已超过一页，请精简长段或另附明细。草稿保留原文。');
  else if(layout.separate)notes.push('内容较长，存根和回执将各用一张 A4。');
  return {problems,notes};
 }
 function options(q){
  return Object.keys(levels).slice(1).map(name=>name+'（'+(q.level===name?'√':'　')+'）').join('　')+
   '　警告 '+(q.times||'______')+' 次';
 }
 function signature(q){
  const name=q.maker.trim();
  const n=Math.max(1,9-Math.ceil(Array.from(name).reduce((sum,c)=>sum+width(c),0)));
  return '制表：'+name+'　'.repeat(n)+'考核：　　　　审批：　　　';
 }
 function build(d,def,base,{text,items,cnDate,para,cell,label,row,field}){
  const q=d.sheet,{warning}=def,{heights,separate}=plan(def,q);
  const effective=warning?'25-07-01':q.effectiveOn||'____________';
  const code=def.code||q.formNumber.trim()||'____________';
  const day=q.day?cnDate(q.day):'　　 年　　月　　日';
  const p=(s,key='',align='left',opts={})=>para(s,key,align,{line:314,...opts});
  function rows(){
   const pair=k=>[label(def.labels[k]),field(k)];
   const detail=k=>[label(def.labels[k]),cell(p(q[k],k),7)];
   const decision=warning?[label('处罚结果'),cell(p(options(q),'level','center',{paths:['sheet.level','sheet.times']}),7)]:detail('result');
   const note=warning?p(statement,'','center',{size:11}):p('员工意见：'+q.comment,'comment');
   const signed=p('员工签名：','','left',{before:330,left:5400});
   return [identity.flatMap(pair),detail('detail'),detail('basis'),decision,[cell([note,signed],8)]]
    .map((cells,i)=>row(heights[i],cells));
  }
  const center={align:'center',together:true};
  const fang={...center,font:'仿宋_GB2312',size:14};
  for(const [i,name]of copies.entries()){
   if(i&&!separate)text(cut,'wfcut',{...center,size:12,line:350});
   text(Array.from(def.kind).join(' '),'title',{...center,bold:true,role:'title',size:18,line:565,keep:true,pageBefore:i===1&&separate});
   text('（'+name+'）　　日期：'+day,'wfday',{...fang,line:455,after:90,keep:true,underline:true});
   items.push({type:'sheetPage',field:'wfpage',rows:rows(),widths:columns(q),margin,keep:true});
   text(signature(q),'wfmaker',{...fang,line:564,align:'left',left:1120,paths:['sheet.maker']});
  }
  return {...base,no:'',assessment:true,date:q.day,header:{branding:d.branding,effective,code},separate};
 }
 return {kinds,definitions,identity,levels,statement,copies,limits,cut,issues,options,signature,build};
})();
if(typeof module!=='undefined')module.exports=staffAssessment;
