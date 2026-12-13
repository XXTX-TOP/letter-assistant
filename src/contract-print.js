// The same section sequence drives print, preview, DOCX and the portable skill.
function writeContract(d,api,{text,items,cnDate}){
 const q=d.contract,def=api.types[q.type],annual=q.type==='service',sump=q.type==='sump';
 const {geo,size,line,family}=api.style(q),{totals:t,rows}=api.calculate(q);
 const show=(v,n=12)=>String(v??'').trim()||'_'.repeat(n);
 const value=(k,n)=>show(q[k],n);
 const money=k=>show(t[k],10);
 const day=s=>cnDate(s)||'______年____月____日';
 const dateNames='一 二 三 四 五 六 七 八 九 十 十一 十二'.split(' ');
 const write=(s,field,opts={})=>text(s,'ct'+field,{indent:2,flow:true,align:s.includes('___')?'left':'both',...opts});
 const lineText=(s,field,opts={})=>write(s,field,{indent:0,align:'left',...opts});
 let section=0,num=0;
 function heading(){
  const title=def.headings[section++];
  num=0;
  lineText((annual?dateNames[section-1]+'、':'第'+section+'条　')+title,'section'+section,
   {role:'heading',bold:true,keep:true,together:true,before:100,after:30});
 }
 function each(s,key,numbered=true){
  const a=show(s,32).split('\n').map(x=>x.trim()).filter(Boolean);
  for(const v of a){
   let prefix='';
   if(numbered){num++;prefix=annual?num+'、':section+'.'+num+'　'}
   write(prefix+v,key);
  }
 }
 const term=(key,numbered=true)=>each(q.terms[key],key,numbered);
 const entry=(label,s,key)=>write(section+'.'+(++num)+'　'+label+'：'+s,key);
 const plain=(label,s,key,opts)=>lineText(label+'：'+s,key,opts);
 const grid=(field,widths,rows)=>items.push({type:'grid',contract:true,field:'ct'+field,widths,rows,heights:rows.map((_,i)=>i?520:490)});
 if(q.number.trim())lineText('合同编号：'+value('number'),'number',{align:'right',size:11,line:340,keep:true});
 lineText(def.title,'project',{role:'title',size:annual?22:18,line:annual?730:600,bold:true,keep:true,together:true,align:'center',before:80,after:annual?240:80});
 if(!annual)lineText('（'+api.job(q)+'）','job',{size:15,line:460,bold:true,align:'center',keep:true,together:true,after:200});
 for(const side of ['a','b']){
  const p=q[side],a=side==='a',label=a?'甲方':'乙方';
  const party=(k,name,len=28,more={})=>plain(name,show(p[k],len),side+k,{keep:k!=='phone',...more});
  party('name',label,28,{bold:true,before:a?0:120});
  party('code','统一社会信用代码',24);
  party('address',annual?'住所':'联系地址',30);
  party('rep',a?'负责人 / 授权代表':'法定代表人 / 授权代表',14);
  if(p.contact.trim())party('contact','联系人',18);
  party('phone','联系电话',22,{after:120});
 }
 write('经甲乙双方协商，甲方将'+(annual?value('project')+'的清掏服务':api.job(q))+'委托乙方承担。双方就有关事项约定如下。','project',{keep:true});
 const price='含税总价为人民币'+show(t.upper,18)+'（小写￥'+money('gross')+'），税率'+value('tax',4)+'%，不含税金额'+money('net')+'元，税额'+money('tax')+'元。';
 const account=()=>{
  plain('乙方收款户名',show(q.b.name,24),'bname',{keep:true});
  plain('开户行',show(q.b.bank,28),'bbank',{keep:true});
  plain('银行账号',show(q.b.account,26),'baccount');
 };
 const copies='本合同一式'+show(t.copies,3)+'份，甲方执'+value('copiesA',3)+'份，乙方执'+value('copiesB',3)+'份。';
 const ending=()=>{
  term('delivery');
  each('生效条件：'+value('effective',30),'effective');
  each(copies,'copiesA');
  term('supplement');
  if(q.extra.trim())each(q.extra,'extra');
  if(!annual&&q.attachments.trim())each('附件：'+q.attachments.trim(),'attachments');
 };
 const annexName=value('project')+'化粪池、污水井清掏项目一览表';
 if(annual){
  heading();
  plain('项目名称',value('project',28),'project');
  plain('坐落位置',value('address',28),'address');
  heading();
  term('scope',false);
  const scope=q.sumpScope==='no'?'不纳入本合同服务范围。':q.sumpScope==='yes'?
   '纳入本合同服务范围，'+(q.sumpPrice==='extra'?'年度费用单列':q.sumpPrice==='included'?'费用包含在现有报价内，不重复计费':'计价方式____________')+'。范围、频次及费用归属：'+value('sumpDetail',24):
   '是否纳入年度服务及计价方式________________________。';
  write('地下室集水井：'+scope,'sumpScope');
  heading();term('quality');
  heading();term('mode',false);
  heading();term('rightsA');
  heading();term('rightsB');
  heading();term('hours');
  each('作业时段及应急响应：'+value('workTime',24),'workTime');
  heading();
  write('本合同年度服务费'+price,'price',{keep:true});
  const list=q.quotes.map((r,i)=>[show(r.label,6),r.mode==='unit'?show(r.count,3):'包干',r.mode==='unit'?show(r.times,3):'—',
   r.mode==='unit'?show(r.price,6):'—',show(rows[i],6)]);
  if(q.sumpScope==='yes'&&q.sumpPrice==='extra')list.push(['地下室集水井清掏','包干','—','—',show(rows[rows.length-1],6)]);
  grid('quotes',[2570,1120,1060,1900,2080],[['服务项目','数量','次/年','含税单价（元）','含税合价（元）'],...list,['报价合计','—','—','—',show(t.subtotal,6)]]);
  term('costScope',false);
  heading();
  const split=q.instalments==='1'?'一次支付'+money('each')+'元':t.each&&t.last!==t.each?
   '前'+(Number(q.instalments)-1)+'期每期支付'+money('each')+'元，末期支付'+money('last')+'元':'每期支付'+money('each')+'元';
  each('按'+value('cycle',8)+'结算，共'+value('instalments',3)+'期，'+split+'。付款条件及时限：'+value('payment',24),'payment');
  term('billing');
  each('发票类型：'+value('invoice',20),'invoice');
  account();
  plain('请款联系人及电话',value('billContact',20),'billContact',{after:80});
  lineText('甲方开票信息','aname',{keep:true});
  for(const [label,s,k] of [['公司名称',q.a.name,'aname'],['纳税人识别号',q.a.code,'acode'],['地址及电话',q.billAddress,'billAddress'],['开户行',q.a.bank,'abank'],['银行账号',q.a.account,'aaccount']])
   plain(label,show(s,24),k,{keep:k!=='aaccount'});
  heading();each('合同期限自'+day(q.start)+'起至'+day(q.end)+'止。','start');
  term('breach');each(value('conditions',32),'conditions');
  heading();each('争议解决方式：'+value('dispute',28),'dispute');ending();
  heading();each('《'+annexName+'》','points');
  if(q.attachments.trim())each(q.attachments,'attachments');
 }else{
  heading();
  entry(sump?'项目名称':'工程名称',api.job(q),'job');
  if(q.project.trim()&&q.job.trim()&&!q.job.includes(q.project.trim()))plain('所属项目',value('project'),'project');
  entry(sump?'服务地点':'工程地点',value('address',24),'address');
  if(sump)entry('服务范围',show(q.terms.scope,24)+'　本次约定清掏集水井'+value('qty',5)+'个。','scope');
  entry(sump?'服务期限':'工期',value('term',30),'term');
  entry('质量标准',show(q.terms.quality,30),'quality');
  if(sump){
   for(const [key,label] of [['content','服务内容'],['exclusions','不包含内容'],['mode','承包方式']])entry(label,show(q.terms[key],30),key);
   const basis=q.basis==='net'?'不含税':q.basis==='gross'?'含税':'________';
   entry('合同价款','按'+value('qty',5)+'个集水井、'+basis+'单价'+value('unit',8)+'元/个计算。'+price,'price');
   entry('付款方式及账户',value('payment',30)+'　发票类型：'+value('invoice',20),'payment');
   account();
  }else{
   entry('合同价款',price,'price');
   entry('施工内容',show(q.terms.content,30)+'　设备名称、品牌、型号及数量：'+value('equipment',26),'content');
   entry('施工要求',show(q.terms.methods,30),'methods');
   entry('调试及资料要求',show(q.terms.documents,30),'documents');
   entry('付款方式','发票类型为'+value('invoice',18)+'，付款安排如下。','invoice');
   write('（1）首款性质为'+value('firstName',8)+'，占合同含税总价的'+value('firstRate',4)+'%，金额为'+money('first')+'元。支付条件及时限：'+value('firstWhen',22),'firstRate');
   write('（2）验收后累计支付至合同含税总价的'+value('paidTo',4)+'%，累计金额为'+money('cumulative')+'元，扣除约定首款后本次应付'+money('balance')+'元。支付条件及时限：'+value('payment',22),'paidTo');
   write('（3）质保金占合同含税总价的'+show(t.holdRate,4)+'%，金额为'+money('hold')+'元。支付条件及时限：'+value('release',22),'release');
   if(q.b.bank.trim()||q.b.account.trim())account();
  }
  heading();term('rightsA');
  heading();term('rightsB');
  heading();term('site');
  if(!sump){
   entry('质保期及起算时间',value('warranty',24),'warranty');
   entry('质保范围及响应',show(q.terms.warrantyScope,26),'warrantyScope');
   entry('质保除外情形',value('exceptions',24),'exceptions');
  }
  heading();term('acceptance');
  if(sump)term('reduction');
  else entry('验收生效条件',value('acceptRule',36),'acceptRule');
  heading();
  if(sump){term('breach');each(value('conditions',30),'conditions')}
  each('争议解决方式：'+value('dispute',28),'dispute');
  heading();ending();
 }
 // Keep a short closing article and the signature block on the same page.
 for(let i=items.length-1,chars=0;i>=Math.max(0,items.length-6);i--){
  const item=items[i];
  if(item.type!=='p'||(chars+=item.text.length)>260)break;
  item.keep=true;
  if(item.role==='heading')break;
 }
 lineText('（以下无正文）','sign',{keep:true,align:'center',before:160,after:180,size:12,line:400});
 const signature=['甲','乙'].map((role,i)=>[role+'方（盖章）：','授权代表：',...(annual?['经办人：']:[]),'日期：'+day(i?q.b.signDate:q.a.signDate)]);
 items.push({type:'contractSign',field:'ctsign',signature});
 if(annual){
  lineText('附件一','points',{pageBefore:true,bold:true,keep:true});
  lineText(annexName,'points',{align:'center',size:16,bold:true,line:540,keep:true,together:true,after:180});
  grid('points',[760,2210,1260,1510,2990],[['序号','项目名称','数量（个）','容积或编号','位置'],...q.points.map((r,i)=>[String(i+1),show(q.project,8),show(r.count,3),show(r.capacity,4),show(r.where,8)])]);
  if(t.points)lineText('化粪池合计：'+t.points+'个。','points',{keep:true});
  lineText('清掏频次及工作要求','frequency',{bold:true,before:180,keep:true});
  num=0;term('frequency');each(value('annex',34),'annex');
 }
 const headingText=(d.branding?'深圳市北方物业管理有限公司湖南分公司':'')+'费用合同';
 return {project:true,contract:q.type,kind:d.kind,subject:api.fileName(q),embed:d.embed,geo,size,line,family,items,
  no:q.number.trim(),record:false,header:{branding:d.branding,watermark:q.watermark,code:headingText},
  pageStyle:d.pageStyle==='total'&&annual?'single':d.pageStyle,date:''};
}
if(typeof module!=='undefined')module.exports=writeContract;
