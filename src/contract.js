// Integer cents and hundredths of a percent. No inferred parties, acceptance or paid amounts.
const projectContract=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const types=node?require('./contract-text.js'):contractLibrary;
 const {clean,dateOK}=node?require('./letter.js'):letterTools;
 const kind='项目合同',variants=Object.keys(types);
 const check=(ok,s)=>{if(!ok)throw Error(s)};
 const party={name:100,code:35,address:170,rep:45,phone:58,contact:45,bank:100,account:56,signDate:10};
 const common={project:100,address:180,number:48,tax:6,invoice:64,payment:360,dispute:320,effective:200,
  copiesA:3,copiesB:3,extra:3000,attachments:800};
 const spec={
  service:{start:10,end:10,sumpScope:3,sumpPrice:8,sumpDetail:360,sumpFee:15,instalments:3,cycle:36,
   billContact:90,billAddress:220,conditions:480,workTime:180,annex:1200},
  sump:{job:140,term:200,qty:7,unit:15,basis:5,conditions:480},
  pump:{job:140,term:200,equipment:500,gross:15,firstName:20,firstRate:6,paidTo:6,firstWhen:170,release:240,
   warranty:200,exceptions:360,acceptRule:480}
 };
 const quoteKeys={label:48,mode:5,count:7,times:4,price:15};
 const pointKeys={count:5,capacity:30,where:84};
 const options={sumpScope:['','no','yes'],sumpPrice:['','included','extra'],basis:['','net','gross'],mode:['unit','flat']};
 const long=new Set('extra attachments payment dispute effective annex sumpDetail conditions workTime term equipment firstWhen release warranty exceptions acceptRule'.split(' '));
 const dates=['start','end','signDate'];
 const priceKeys=['gross','price','sumpFee','unit'],percentKeys=['tax','firstRate','paidTo'];
 const integers=['qty','count','times','instalments','copiesA','copiesB'];
 const digits=s=>s.replace(/[０-９]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-65248)).replace(/．/g,'.');
 const fields=type=>({...common,...spec[type]});
 const quote=(label='',mode='unit')=>({label,mode,count:'',times:'',price:''});
 const point=()=>({count:'',capacity:'',where:''});
 const empty=defs=>Object.fromEntries(Object.keys(defs).map(k=>[k,'']));
 const isObject=o=>o&&typeof o==='object'&&!Array.isArray(o);
 function blank(type='service'){
  check(variants.includes(type),'请在年度清掏、集水井清掏或水泵采购安装中选择合同类型。');
  const terms=Object.fromEntries(Object.entries(types[type].terms).map(([k,t])=>[k,t.value]));
  const q={type,...empty(fields(type)),a:empty(party),b:empty(party),terms,watermark:true};
  if(type==='service'){
   q.quotes=[quote('化粪池清掏'),quote('污水井及管道疏通','flat')];
   q.points=Array.from({length:4},point);
  }
  return q;
 }
 function read(obj,defs,base,multi=false){
  check(isObject(obj),'合同字段应为对象。');
  for(const k of Object.keys(obj))check(Object.hasOwnProperty.call(defs,k),'未知合同字段 '+k);
  const out={...base};
  for(const [k,v] of Object.entries(obj)){
   check(typeof v==='string'&&v.length<=defs[k],'合同字段缺失或过长 '+k);
   const s=clean(v).replace(/\t/g,' ');
   check(multi||long.has(k)||!s.includes('\n'),'请使用单行合同字段 '+k);
   if(!multi&&options[k])check(options[k].includes(s),'请核对计价选项 '+k);
   if(dates.includes(k))check(!s||dateOK(s),'请核对合同日期。');
   out[k]=integers.includes(k)||priceKeys.includes(k)||percentKeys.includes(k)?digits(s.trim()):s;
  }
  return out;
 }
 function normalize(d,strict=false){
  const c=d.contract;
  check(d.layout==='report'&&d.standard==='company'&&!d.showDate&&!d.date,'请使用合同专用版式。签订日期请分别填写。');
  check(!d.rows.length&&!['body','to','issuer','dept','number','contact','attachments','afterTable','closing','scope','period','masthead'].some(k=>d[k].trim()),'项目合同请使用合同专用字段，通用正文和附件不会套入合同。');
  check(isObject(c)&&variants.includes(c.type),'请指定合同类型。');
  const q=blank(c.type),f=fields(c.type);
  const raw={};
  for(const k of Object.keys(c)){
   check(Object.hasOwnProperty.call(q,k),'该合同不适用字段 '+k);
   if(Object.hasOwnProperty.call(f,k))raw[k]=c[k];
  }
  Object.assign(q,read(raw,f,{}));
  for(const k of ['a','b'])if(c[k]!==undefined)q[k]=read(c[k],party,q[k]);
  if(c.type!=='service')check(!q.a.bank.trim()&&!q.a.account.trim(),'该类合同不设甲方开票账户，请改在补充约定中列明。');
  if(c.watermark!==undefined){check(typeof c.watermark==='boolean','请核对水印选项。');q.watermark=c.watermark}
  if(c.terms!==undefined){
   q.terms=read(c.terms,Object.fromEntries(Object.keys(q.terms).map(k=>[k,6000])),q.terms,true);
   check(Object.values(q.terms).join('').length<=40000,'合同条款过长，请将详细清单另附。');
  }
  if(c.type==='service')for(const [key,defs,max,init] of [['quotes',quoteKeys,40,quote],['points',pointKeys,200,point]]){
   if(c[key]===undefined)continue;
   check(Array.isArray(c[key])&&c[key].length>=1&&c[key].length<=max,'合同明细行数应为 1 至 '+max+' 行。');
   q[key]=c[key].map(row=>read(row,defs,init()));
  }
  if(strict){
   const {errors}=calculate(q);
   check(!errors.length,errors[0]);
  }
  return q;
 }
 const title=q=>types[q.type].title;
 const job=q=>q.type==='service'?q.project.trim():(q.job.trim()||(q.project.trim()||'____________')+types[q.type].suffix);
 const fileName=q=>[q.number.trim(),q.type==='service'?q.project.trim():q.job.trim()||q.project.trim(),title(q)].filter(Boolean).join('-');
 function style(q){
  const annual=q.type==='service',side=annual?1588:1800,top=annual?1580:1540;
  return {geo:{w:11906,h:16838,l:side,r:side,t:top,b:1440,header:851,footer:annual?567:992,width:11906-2*side,safeBottom:1440,printTop:top},
   size:14,line:annual?520:q.type==='sump'?440:460,family:'宋体',indent:2};
 }
 const max=99999999999999n;
 const cash=n=>n==null?'':String(n/100n)+'.'+String(n%100n).padStart(2,'0');
 const percent=n=>cash(n).replace(/\.?0+$/,'');
 const round=(a,b)=>(a+b/2n)/b;
 function uppercase(n){
  if(n==null)return '';
  check(n>=0n&&n<=max,'金额超出人民币大写范围。');
  const num='零壹贰叁肆伍陆柒捌玖',unit=['','拾','佰','仟'],large=['','万','亿'];
  const integer=String(n/100n),j=Number(n/10n%10n),f=Number(n%10n);
  let value='',zero=false;
  for(let i=0;i<integer.length;){
   const pos=integer.length-1-i,len=pos%4+1,block=integer.slice(i,i+len);
   i+=len;
   for(let a=0;a<block.length;a++){
    if(block[a]==='0'){zero=!!value;continue}
    value+=(zero?'零':'')+num[block[a]]+unit[block.length-1-a];zero=false;
   }
   if(Number(block))value+=large[Math.floor(pos/4)];
  }
  return (value||'零')+'元'+(j?num[j]+'角':f&&value?'零':'')+(f?num[f]+'分':j?'':'整');
 }
 // Only compare explicit, standalone yuan amounts. Free text remains authoritative for human review.
 function reviewAmounts(q,totals,notes){
  const keys=new Map([['合同含税总价','gross'],['含税总价','gross']]);
  if(q.type==='service'){
   keys.set('每期支付','each');
   keys.set('末期支付','last');
  }
  if(q.type==='pump'){
   keys.set('首款','first');
   keys.set('验收累计支付','cumulative');
   keys.set('验收补付','balance');
   keys.set('质保金','hold');
  }
  const sources=[['付款条件',q.payment],['补充约定',q.extra]];
  if(q.type==='pump')sources.push(['首款支付条件',q.firstWhen],['质保金支付条件',q.release]);
  for(const [source,text] of sources){
   if(!text)continue;
   text.split(/\r?\n/).forEach((line,i)=>{
    for(const part of line.split(/[。；;，]/)){
     const match=/^([一-龥]{2,8}?)\s*(?:为|[:：])?\s*(?:人民币\s*)?[￥¥]?\s*((?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})(?:\.\d{1,2})?)\s*元整?$/.exec(digits(part.trim()));
     if(!match)continue;
     const [,label,value]=match,key=keys.get(label);
     if(!key)continue;
     const location=source+'第 '+(i+1)+' 行“'+label+'”写明 '+value+' 元，';
     const expected=totals[key];
     if(!expected)notes.push(location+'计算依据不全或有误，暂无法核对。');
     else{
      const [whole,fraction='']=value.replace(/,/g,'').split('.');
      const delta=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'))-BigInt(expected.replace('.',''));
      const difference=delta?'，相差 '+cash(delta<0n?-delta:delta)+' 元':'';
      if(key==='each'&&expected!==totals.last)
       notes.push(location+'前 '+(Number(q.instalments)-1)+' 期每期 '+expected+' 元'+difference+'，末期 '+totals.last+' 元，请核对尾差约定。');
      else if(delta)notes.push(location+'按合同字段计算为 '+expected+' 元'+difference+'，请核对。');
     }
    }
   });
  }
 }
 function calculate(q){
  const errors=[],notes=[],totals={},rows=[];
  function decimal(s,label,rate=false){
   if(!s)return null;
   if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(s)){errors.push(label+'请填非负数，最多两位小数。');return null}
   const [a,b='']=s.split('.'),v=BigInt(a)*100n+BigInt(b.padEnd(2,'0'));
   if(rate&&v>10000n){errors.push(label+'不能超过 100%。');return null}
   return v;
  }
  function positive(s,label){
   if(!s)return null;
   if(!/^\d+$/.test(s)||!Number(s)){errors.push(label+'请填正整数。');return null}
   return BigInt(s);
  }
  function limit(n,label=''){
   if(n!=null&&n>max){errors.push(label+'金额超出 999999999999.99 元，请核对数量和单价。');return null}
   return n;
  }
  const tax=decimal(q.tax,'税率',true);
  let gross=null,net=null;
  if(q.type==='service'){
   if(q.start&&q.end&&q.start>q.end)errors.push('合同结束日期早于开始日期。');
   const names=new Set();
   q.quotes.forEach((line,i)=>{
    const label='报价第 '+(i+1)+' 行',name=line.label.trim();
    if(name&&names.has(name))notes.push('同名报价请核对服务范围，避免重复计费。');
    if(name)names.add(name);
    if(!name&&(line.price||line.count||line.times))errors.push(label+'缺少服务项目名称。');
    if(/集水井/.test(name))errors.push(label+'涉及集水井，请用单独的集水井计价栏，避免重复计费。');
    const missing=line.mode==='unit'?[!line.count&&'数量',!line.times&&'频次',!line.price&&'含税单价']:[!line.price&&'含税包干价'];
    if(missing.some(Boolean))notes.push(label+'未填'+missing.filter(Boolean).join('、')+'。');
    let n=decimal(line.price,label+'金额');
    if(line.mode==='unit'){
     const count=positive(line.count,label+'数量'),times=positive(line.times,label+'频次');
     n=n!=null&&count&&times?limit(n*count*times,label):null;
    }else if(line.count||line.times)errors.push(label+'为包干计价，请清除数量和次数。');
    rows.push(cash(n));
   });
   const separate=q.sumpScope==='yes'&&q.sumpPrice==='extra';
   const complete=q.sumpScope==='no'||q.sumpScope==='yes'&&q.sumpPrice;
   if(q.sumpScope!=='yes'&&(q.sumpPrice||q.sumpDetail.trim()||q.sumpFee))errors.push('请核对集水井服务范围，清除不适用的计价和说明。');
   if(!separate&&q.sumpFee)errors.push('集水井未选单独计费，请核对该项金额。');
   if(separate&&!q.sumpFee)notes.push('集水井单独计费，年费未填。');
   if(separate)rows.push(cash(decimal(q.sumpFee,'集水井年费')));
   if(!complete)notes.push('请明确地下室集水井是否纳入年度服务及计价方式。');
   if(q.sumpScope==='yes'&&!q.sumpDetail.trim())notes.push('请补充集水井范围、频次及对应的费用项目。');
   if(rows.every(Boolean)){
    const sum=limit(rows.reduce((a,s)=>a+BigInt(s.replace('.','')),0n),'报价合计');
    totals.subtotal=cash(sum);
    if(complete)gross=sum;
   }else notes.push('报价未填全，未填项目不按零计。');
   const count=positive(q.instalments,'付款期数');
   if(gross!=null&&count){
    const piece=gross/count;
    if(gross>0n&&!piece)notes.push('含税总价不足以每期支付一分钱，前 '+(count-1n)+' 期每期为 0.00 元，末期支付全部 '+cash(gross)+' 元，请核对期数。');
    totals.each=cash(piece);totals.last=cash(gross-piece*(count-1n));
   }
   const points=q.points.map((x,i)=>positive(x.count,'点位表第 '+(i+1)+' 行数量'));
   if(points.every(Boolean)){
    const n=points.reduce((a,b)=>a+b,0n);totals.points=String(n);
    const pits=q.quotes.filter(r=>r.mode==='unit'&&r.label.includes('化粪池'));
    if(pits.length===1&&/^\d+$/.test(pits[0].count)&&BigInt(pits[0].count)!==n)
     errors.push('化粪池报价数量与点位表合计 '+n+' 个不一致。');
   }else if(q.points.some(x=>x.count||x.where.trim()||x.capacity.trim()))notes.push('点位表有数量未填，请核对报价和附件。');
  }else if(q.type==='sump'){
   const qty=positive(q.qty,'集水井数量'),unit=decimal(q.unit,'单价');
   if(!q.basis)notes.push('请选定集水井单价是否含税。');
   if(qty&&unit!=null&&q.basis){
    if(q.basis==='net'){
     net=limit(qty*unit);
     if(net!=null&&tax!=null)gross=limit(net+round(net*tax,10000n));
    }else gross=limit(qty*unit);
   }
  }else{
   gross=decimal(q.gross,'含税总价');
   const first=decimal(q.firstRate,'首款比例',true),to=decimal(q.paidTo,'验收累计比例',true);
   if(first!=null&&to!=null&&first>to)errors.push('验收累计比例不能低于首款比例。');
   else{
    if(to!=null)totals.holdRate=percent(10000n-to);
    if(gross!=null){
     const advance=first==null?null:round(gross*first,10000n);
     const at=to==null?null:round(gross*to,10000n);
     totals.first=cash(advance);totals.cumulative=cash(at);
     totals.balance=cash(advance==null||at==null?null:at-advance);
     totals.hold=cash(at==null?null:gross-at);
     if(at!=null){
      const direct=round(gross*(10000n-to),10000n);
      if(direct!==gross-at)notes.push('质保金按总价扣除验收累计款为 '+totals.hold+' 元，按预留比例单独四舍五入为 '+cash(direct)+' 元，尾差 0.01 元，请核对付款约定。');
      if(advance!=null&&first<to&&advance===at)notes.push('验收累计比例高于首款比例，按分取整后验收补付为 0.00 元，请核对付款比例。');
     }
    }
   }
   if(first&&!q.firstName.trim())notes.push('请按约定填写首款性质。');
   if(!q.acceptRule.trim())notes.push('请明确验收生效条件，核对书面确认与投入使用的关系。');
   if(/书面/.test(q.acceptRule)&&/使用.*视为/.test(q.acceptRule))notes.push('验收条件同时提及书面确认与使用视为验收，请复核。');
  }
  if(gross!=null&&net==null&&tax!=null)net=round(gross*10000n,10000n+tax);
  Object.assign(totals,{gross:cash(gross),net:cash(net),tax:cash(net==null||gross==null?null:gross-net),upper:uppercase(gross)});
  reviewAmounts(q,totals,notes);
  const a=positive(q.copiesA,'甲方份数'),b=positive(q.copiesB,'乙方份数');
  if(a&&b)totals.copies=String(a+b);
  if(!q.a.name.trim()||!q.b.name.trim())notes.push('请核对签约双方全称、授权及收款账户。');
  if(q.a.name.trim()&&q.a.name.trim()===q.b.name.trim())errors.push('甲乙双方名称相同，请核对。');
  if(!q.tax)notes.push('税率尚未填写，不推定税率。');
  return {totals,rows,errors,notes};
 }
 return {kind,types,variants,party,fields,quoteKeys,pointKeys,quote,point,integers,priceKeys,percentKeys,dates,long,
  digits,cash,blank,normalize,job,title,fileName,style,calculate,uppercase};
})();
if(typeof module!=='undefined')module.exports=projectContract;
