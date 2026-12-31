// An editable project-contract draft. Contract IDs never use the dispatch ledger.
;(()=>{
 'use strict';
 const kind='项目合同',types=['service','sump','pump'];
 const need=(ok,message)=>{if(!ok)throw Error(message)};
 const norm=s=>s.normalize('NFC').replace(/[\s\u3000\u200b]/gu,'');
 const key=s=>norm(s.normalize('NFKC')).toLowerCase();
 const entered=s=>/[^\s_\u200b-\u200f\u2060.—\-＿]/u.test(s);
 const basis=['按委托稿起草，乙方全称作收款户名','按委托稿起草，不列收款户名'];
 const options={sumpScope:{包含:'yes',不包含:'no'},sumpPrice:{已含在报价内:'included',单独计费:'extra'},
  basis:{含税:'gross',不含税:'net'}};
 const common={project:'所属项目',address:'服务或工程地点',tax:'税率（%）',invoice:'发票类型',payment:'付款条件及时限',
  dispute:'争议解决方式',effective:'生效条件',copiesA:'甲方份数',copiesB:'乙方份数',extra:'补充约定',attachments:'附件名称'};
 const required=['project','address','tax','invoice','payment'];
 const detail={
  start:'年度服务开始日',end:'年度服务结束日',workTime:'作业时段及响应',sumpScope:'年度服务是否含集水井',
  sumpPrice:'年度集水井计价',sumpFee:'另计集水井含税年费（元）',sumpDetail:'集水井范围、频次和费用归属',
  cycle:'年度结算周期',instalments:'等额付款期数',annex:'点位表补充要求',conditions:'违约责任补充',
  job:'服务或工程名称',term:'服务期限或工期',qty:'集水井数量（个）',unit:'集水井单价（元）',basis:'集水井单价口径',
  equipment:'水泵设备规格及数量',gross:'水泵含税总价（元）',firstName:'首款性质',firstRate:'约定首款比例（%）',
  paidTo:'约定验收累计付至（%）',firstWhen:'首款支付条件及时限',release:'质保金支付条件及时限',
  warranty:'质保期及起算时间',exceptions:'质保除外情形',acceptRule:'验收生效条件'
 };
 const necessary={
  service:['start','end','sumpScope','cycle','instalments','quotes','points','term_scope'],
  sump:['job','term','qty','unit','basis','term_scope'],
  pump:['job','term','equipment','gross','firstRate','paidTo','acceptRule','term_content']
 };
 // Only schema metadata survives between rows. Callers receive independent
 // copies because the catalog may disambiguate labels in place.
 let columns;
 function schema(){
  if(columns)return columns;
  const C=globalThis.letterBatchCatalog,A=projectContract,fields=[C.identity()];
  const add=(k,label,must,help,choices=[])=>{
   const format=A.dates.includes(k)?'date':A.integers.includes(k)?'number':
    A.priceKeys.includes(k)||A.percentKeys.includes(k)?'decimal':'text';
   fields.push(C.field(k,label,must,help,'',format,choices));
  };
  add('type','合同类型',true,'同一行只填所选子类对应的栏目。',types.map(k=>A.types[k].name));
  add('draftBasis','起草口径',true,'原版有“经甲乙双方协商”的委托引言。两种清掏稿固定用乙方全称作收款户名，水泵稿不列账户。不适用请人工起草。',basis.slice());
  add('contractNo','合同编号',false,'已核实才填，保留前导零。不得使用发文字号或联系函流水。');
  add('aName','甲方全称',true,'填写本次合同主体，授权代表和签署信息另行核对。');
  add('bName','乙方全称',true,'清掏稿同时印为收款户名，户名不符请人工处理。');
  for(const [k,label] of Object.entries(common))add(k,label,required.includes(k),
   k==='tax'?'按百分数填，不加 %，免税或零税率不得推定。':'按本次约定填写，未填不取示例。');
  const terms=new Map(),allowed=new Map(types.map(type=>[type,A.fields(type)]));
  for(const type of types){
   for(const [k,term] of Object.entries(A.types[type].terms)){
    if(!terms.has(k))terms.set(k,{labels:new Set(),types:[]});
    terms.get(k).labels.add(term.label);
    terms.get(k).types.push(type);
   }
  }
  const hint=(k,list)=>list.map(type=>A.types[type].name+(necessary[type].includes(k)?'必填':'选填')).join('、')+'。';
  for(const [k,label] of Object.entries(detail)){
   const applicable=types.filter(type=>Object.hasOwn(allowed.get(type),k));
   const tip=A.percentKeys.includes(k)?'填 0 至 100，表示约定比例，不代表实际付款。':
    k==='sumpPrice'?'包含集水井时须明确计价、范围与频次，单独计费须填年费。':'';
   add(k,label,false,hint(k,applicable)+tip,Object.keys(options[k]||{}));
  }
  add('quotes','年度报价明细',false,'年度清掏必填。每行“项目｜按次｜数量｜年次数｜含税单价”或“项目｜包干｜年度含税价”。集水井另列。');
  add('points','年度点位明细',false,'年度清掏必填。每行“数量｜容积或编号｜位置”。');
  for(const [k,term] of terms)add('term_'+k,'条款·'+[...term.labels].join(' / '),false,hint('term_'+k,term.types)+'仅按所填内容起草，留空不套默认条款。');
  columns=fields;
  return columns;
 }
 function define(name){
  if(name!==kind)return null;
  const fields=schema().map(f=>({...f,choices:f.choices.slice()}));
  return {mode:'Contract',fields,manualOnly:true,
   help:'每行一份可编辑委托草稿。清掏须填范围，水泵须填施工内容。其他条款空缺请人工补齐。账户、联系方式、签字、盖章及签署日期均另行核对办理。'};
 }

 function lines(s,max,label,parse){
  const rows=s.split('\n');
  need(rows.length<=max,label+'最多 '+max+' 行。');
  return rows.map((line,i)=>{
   const cells=line.split(/[|｜\t]/).map(x=>x.trim());
   const item=cells.every(entered)&&parse(cells);
   need(item,label+'第 '+(i+1)+' 行请按说明完整填写。');
   return item;
  });
 }
 function draftFor(t,values,no){
  need(t?.title===kind&&(!t.mode||t.mode==='Contract')&&!t.custom&&!t.blocked,'请选择内置项目合同。');
  need(values&&typeof values==='object'&&!Array.isArray(values),'请提供一行合同填写值。');
  need(!t.series&&!t.numbered&&(no==null||no==='')&&(values.docNo==null||values.docNo===''),'项目合同不使用公文文号或自动流水。');
  const A=projectContract,v=Object.create(null),labels=new Map();
  for(const f of schema()){
   const raw=Object.hasOwn(values,f.key)?values[f.key]??'':'';
   need(typeof raw==='string'&&projectDocs.dispatch.xmlText(raw),'请将“'+f.label+'”作为有效文本填写。');
   const s=raw.replace(/\r\n?/g,'\n').trim();
   need(!f.required||entered(s),'请填写“'+f.label+'”。');
   need(!s||!f.choices.length||f.choices.includes(s),'请从列表选择“'+f.label+'”。');
   v[f.key]=s;labels.set(f.key,f.label);
  }
  need(Object.keys(values).every(k=>k==='docNo'||labels.has(k)),'表中有非合同填写项，签章、经办及账户等资料请另行核实。');
  need(!key(v.recordId).startsWith('example-'),'示例行不能生成项目合同。');
  need(key(v.aName)!==key(v.bName),'甲乙双方名称相同，请核对。');
  const code=key(v.contractNo).replace(/[‐‑–—]/g,'-');
  need(!/-\d{4}-\d{2}-\d{3}$/.test(code)&&!projectDocs.dispatch.parseNumber(v.contractNo),
   '请填写独立合同编号，不能使用工作联系函流水或公文文号。');
  const type=types.find(k=>A.types[k].name===v.type);
  need(type&&v.draftBasis===basis[type==='pump'?1:0],'请核对委托引言和收款户名口径，不符时请人工起草。');
  const d=projectDocs.blank(kind);
  for(const k of Object.keys(projectDocs.schema))d[k]='';
  Object.assign(d,{embed:false,branding:false,weekday:false,showDate:false});
  const q=d.contract=A.blank(type);
  q.watermark=false;q.number=v.contractNo;q.a.name=v.aName;q.b.name=v.bName;
  // Keep the original field shape, but never inherit the editor's sample terms or quote lines.
  const valid=A.fields(type);
  for(const [k,label] of labels){
   if(k.startsWith('term_')){
    const name=k.slice(5);
    if(Object.hasOwn(q.terms,name))q.terms[name]=v[k];
    else need(!v[k],label+'不适用于所选合同。');
   }else if(Object.hasOwn(common,k)||Object.hasOwn(detail,k)){
    need(!v[k]||Object.hasOwn(valid,k),label+'不适用于所选合同。');
    if(Object.hasOwn(valid,k))q[k]=options[k]&&v[k]?options[k][v[k]]:v[k];
   }
  }
  for(const k of necessary[type])need(entered(v[k]),'请填写“'+labels.get(k)+'”。');
  need(!!q.copiesA===!!q.copiesB,'甲乙双方份数请配对填写。');
  if(type==='service'){
   q.quotes=lines(v.quotes,40,'年度报价',cells=>{
    const [label,mode,count,times,price]=cells;
    if(mode==='按次'&&cells.length===5)return {label,mode:'unit',count,times,price};
    if(mode==='包干'&&cells.length===3)return {...A.quote(label,'flat'),price:count};
   });
   q.points=lines(v.points,200,'年度点位',cells=>{
    const [count,capacity,where]=cells;
    if(cells.length===3)return {count,capacity,where};
   });
  }else need(!v.quotes&&!v.points,'年度报价和点位仅供年度清掏合同使用。');
  return d;
 }
 function prepare(t,values,no){
  const ready=projectDocs.prepare(draftFor(t,values,no));
  const {notes,totals}=projectContract.calculate(ready.d.contract);
  need(!notes.length,notes[0]);
  const price=ready.m.items.find(item=>item.field==='ctprice')?.text;
  need(price&&[totals.gross,totals.upper,totals.net,totals.tax].every(s=>s&&price.includes(s)),
   '价税信息不完整，请核对合同计价口径。');
  return ready;
 }
 // wordSource returns paragraphs in document order, including the cells of both
 // the detail grids and the signature block. Compare that exact sequence.
 function printed(model){
  return norm(model.items.map(item=>{
   if(item.type==='p')return item.text;
   if(item.type==='grid'&&item.contract)return item.rows.flat().join('');
   if(item.type==='contractSign')return item.signature.flat().join('');
   throw Error('项目合同有未识别的版面内容，请人工核对。');
  }).join(''));
 }
 function verify(t,draft,model,full,values){
  // Rebuild only from this row so a stale draft and its own matching file cannot pass together.
  const expected=prepare(t,values,''),actual=typeof full==='string'?norm(full):'';
  need(JSON.stringify(draft)===JSON.stringify(expected.d),'合同草稿与本行填写内容不一致。');
  need(model.contract===draft.contract.type&&!model.header.branding&&!model.header.watermark&&
   actual&&actual===printed(model)&&actual===printed(expected.m),
   '合同成品与本行不一致，请核对双方、价税、条款、明细和空白签署栏。');
  // Also check authored material against the file independently of the writer.
  // Its automatic item numbering can appear between consecutive input lines.
  const q=expected.d.contract;
  const supplied=[q.a.name,q.b.name,q.number,q.project,q.job,q.address,q.payment,q.attachments,q.extra,...Object.values(q.terms)];
  if(q.type==='service')supplied.push(projectDocs.cnDate(q.start),projectDocs.cnDate(q.end));
  need(supplied.every(s=>!s||s.split('\n').every(line=>actual.includes(norm(line)))),
   '成品中缺少合同填写内容，请对照原表核实。');
  return true;
 }
 globalThis.letterBatchContract=Object.freeze({define,prepare,verify});
})();
