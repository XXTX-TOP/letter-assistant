// Mounted only while a project contract is open. HTML contains labels only.
// Data from a user or a saved draft is assigned via .value / .textContent.
function makeContractFields({input,changedDoc,choose}){
 const api=projectContract,root=$('contractFields');
 let q=null,defs=null;
 const button=(id,s)=>'<button type="button" class="link" id="'+id+'">'+s+'</button>';
 const group=(s,t,open=false)=>'<details class="ctGroup"'+(open?' open':'')+'><summary>'+s+'</summary><div class="group">'+t+'</div></details>';
 const cols=(...fields)=>'<div class="ctCols">'+fields.join('')+'</div>';
 const hint=s=>'<div class="hint">'+s+'</div>';
 const result=(label,key)=>'<div class="ctResult"><span>'+label+'</span><output data-calculated="'+key+'"></output></div>';
 const select=(k,label,choices)=>'<label class="field"><span>'+label+'</span><select data-ct="'+k+'">'+Object.entries(choices).map(([key,s])=>'<option value="'+key+'">'+s+'</option>').join('')+'</select></label>';
 const field=(k,label,hint='',multi=api.long.has(k))=>{
  const numeric=api.integers.includes(k)?'numeric':api.priceKeys.includes(k)||api.percentKeys.includes(k)?'decimal':'';
  const date=api.dates.includes(k);
  const a=`${k==='project'?'list="siteNames" ':''}data-ct="${k}" placeholder="${hint}"${numeric?' inputmode="'+numeric+'"':''}`;
  return '<label class="field"><span>'+label+'</span>'+(multi?'<textarea '+a+' rows="3"></textarea>':'<input '+a+(date?' type="date"':'')+'>')+'</label>';
 };
 function bind(box,obj,limits,where){
  for(const el of box.querySelectorAll('[data-ct]')){
   if(el.closest('[data-ct-box]')!==box)continue;
   const k=el.dataset.ct,group=box.dataset.ctBox;
   el.dataset.richPath='contract.'+(group==='main'?'':group+'.'+(box.dataset.row===undefined?'':box.dataset.row+'.'))+k;
   el.value=obj[k];
   if(el.tagName!=='SELECT'&&el.type!=='date')el.maxLength=limits[k];
   const target='ct'+(typeof where==='string'?where:where(k));
   const commit=()=>{
    let v=el.value;
    if(el.inputMode){
     v=api.digits(v.trim()).replace(/%|％/g,m=>api.percentKeys.includes(k)?'':m);
     if(el.inputMode==='numeric'?!/^\d*$/.test(v):!/^(?:\d+(?:\.\d{0,2})?)?$/.test(v)){
      el.value=obj[k];notify(el.inputMode==='numeric'?'请填写整数，未确定可留空。':'请填非负数，最多保留两位小数。');return;
     }
     if(el.value!==v)el.value=v;
    }
    if(v===obj[k])return;
    if(group==='quotes'&&k==='mode'){
     if((obj.count||obj.times||obj.price)&&!confirm('切换计价方式将清空这一项的数量、次数和金额。继续切换吗？')){el.value=obj[k];return}
     obj.count='';obj.times='';obj.price='';obj[k]=v;
     rebuild('quotes');changedDoc(target);return;
    }
    if(k==='sumpScope'&&v!=='yes'){
     if((q.sumpDetail||q.sumpFee||q.sumpPrice)&&!confirm('更改范围将清空本稿的集水井计价资料。继续吗？')){el.value=obj[k];return}
     q.sumpDetail=q.sumpPrice=q.sumpFee='';
     for(const s of ['sumpDetail','sumpPrice','sumpFee'])root.querySelector('[data-ct='+s+']').value='';
    }
    if(k==='sumpPrice'&&v!=='extra'&&q.sumpFee){
     if(!confirm('更改计价方式将移除集水井单独年费。继续吗？')){el.value=obj[k];return}
     root.querySelector('[data-ct=sumpFee]').value=q.sumpFee='';
    }
    obj[k]=v;syncScope();changedDoc(target);
   };
   el.oninput=e=>{if(!e.isComposing)commit()};
   el.oncompositionend=el.onchange=commit;
   el.onfocus=()=>followInput(target);
  }
 }
 function syncScope(){
  if(q?.type!=='service')return;
  $('ctIncluded').hidden=q.sumpScope!=='yes';
  $('ctExtraFee').hidden=q.sumpPrice!=='extra';
 }
 function rebuild(key){
  const quote=key==='quotes',list=$(quote?'ctQuotes':'ctPoints'),limit=quote?40:200;
  const add=$(quote?'ctAddQuote':'ctAddPoint');
  const entries=q[key],fresh=quote?api.quote:api.point;
  list.replaceChildren();
  entries.forEach((row,i)=>{
   const card=document.createElement('div');
   card.dataset.ctBox=key;card.dataset.row=i;card.className='ctCard group';
   const id='ctRemove'+key+i;
   card.innerHTML='<div class="labelrow"><b>'+(quote?'报价':'点位')+' '+(i+1)+'</b>'+button(id,'移除')+'</div>'+
    (quote?cols(field('label','服务项目'),select('mode','计价方式',{unit:'数量 × 次数 × 单价',flat:'年度包干'}))+
     (row.mode==='unit'?cols(field('count','数量（个）'),field('times','年清掏次数'),field('price','含税单价（元）')):field('price','年度含税包干价（元）'))+
     '<div class="ctLine">含税合价 <output data-quote="'+i+'"></output></div>':
     cols(field('count','数量（个）'),field('capacity','容积或编号'))+field('where','位置'));
   list.appendChild(card);
   bind(card,row,quote?api.quoteKeys:api.pointKeys,key);
   $(id).disabled=entries.length===1;
   $(id).onclick=()=>{
    if(Object.values(row).some(v=>v&&v!=='unit'&&v!=='flat')&&!confirm('移除第 '+(i+1)+' 项及其已填内容吗？'))return;
    formatUI.reindex('contract.'+key,i);entries.splice(i,1);rebuild(key);changedDoc('ct'+key);
   };
  });
  add.disabled=entries.length>=limit;
  add.onclick=()=>{
   if(entries.length>=limit)return;
   entries.push(fresh());rebuild(key);changedDoc('ct'+key);
   list.lastElementChild.querySelector('input').focus();
  };
 }
 function party(side){
  return '<div class="group" data-ct-box="'+side+'">'+
   field('name','单位全称')+field('code','统一社会信用代码')+field('address','联系地址')+
   cols(field('rep',side==='a'?'负责人 / 授权代表':'法定代表人 / 授权代表'),field('contact','联系人（选填）'))+field('phone','联系电话')+
   (side==='b'||q.type==='service'?field('bank','开户行')+field('account','银行账号','按原账户逐位填写'):'')+
   field('signDate','签订日期','留空供手写')+'</div>';
 }
 function annual(){
  return group('服务范围与期限',
   cols(field('start','开始日期'),field('end','结束日期'))+
   field('workTime','作业时段及应急响应')+
   select('sumpScope','年度服务是否包含地下室集水井',{'':'待确认',no:'不包含',yes:'包含'})+
   '<div id="ctIncluded" class="group">'+select('sumpPrice','集水井如何计价',{'':'待确认',included:'已包含在现有报价内',extra:'单独计费'})+
   '<div id="ctExtraFee">'+field('sumpFee','集水井含税年费（元）')+'</div>'+field('sumpDetail','集水井范围、频次及费用归属')+'</div>'+
   hint('仅填写本年度服务范围。另签的集水井工程不自动并入。'),true)+
   group('年度报价单',hint('按项目分别选择按次或包干。集水井费用在上方单列。')+
    '<div class="group" id="ctQuotes"></div>'+button('ctAddQuote','＋ 添加服务项目')+result('已列报价合计（元）','subtotal'),true);
 }
 function payment(){
  const service=q.type==='service',pump=q.type==='pump';
  const values=result('含税总价（元）','gross')+cols(result('不含税（元）','net'),result('税额（元）','tax'))+result('人民币大写','upper');
  const rates=cols(field('tax','税率（%）','按约定填写'),field('invoice','发票类型'));
  const cost=service?'':pump?field('gross','合同含税总价（元）'):select('basis','单价口径',{'':'请选择含税或不含税',net:'不含税单价',gross:'含税单价'})+cols(field('qty','集水井数量（个）'),field('unit','单价（元 / 个）'));
  const method=service?cols(field('cycle','结算周期','如 半年度'),field('instalments','等额付款期数'))+cols(result('每期应付（元）','each'),result('末期含尾差（元）','last'))+
   field('payment','付款条件及时限')+field('billContact','请款联系人及电话')+field('billAddress','甲方开票地址及电话'):
   pump?field('firstName','首款性质','按双方约定填写')+cols(field('firstRate','首款比例（%）'),field('paidTo','验收累计付至（%）'))+
    '<div class="ctTotals">'+cols(result('首款（元）','first'),result('验收累计（元）','cumulative'))+
    cols(result('验收时补付（元）','balance'),result('质保金（元）','hold'))+result('预留比例（%）','holdRate')+'</div>'+
    hint('补付额按验收累计金额减约定首款计算。实际付款以凭证为准。')+
    field('firstWhen','首款支付条件及时限')+field('payment','验收付款条件及时限')+field('release','质保金支付条件及时限'):
    field('payment','预付安排、付款条件及时限');
  return group('价税与付款',cost+rates+'<div class="ctTotals">'+values+'</div>'+method,true);
 }
 function write(d){
  root.replaceChildren();q=d.contract||null;
  if(!q)return;
  const service=q.type==='service',pump=q.type==='pump',def=api.types[q.type];
  defs=api.fields(q.type);
  const specific=service?annual():group(pump?'工程范围与工期':'一次性清掏范围与工期',
   field('job',pump?'工程名称':'服务项目全称','留空按项目名称自动组合')+field('term',pump?'工期及起算条件':'进场及完成时限')+
   (pump?field('equipment','水泵品牌、型号、规格及数量'):'')+hint(pump?'施工、调试及移交资料可在下方条款中逐项修改。':'点位增减与结算按本次约定填写，不引用年度报价。'),true);
  const terms=Object.entries(def.terms).map(([k,t])=>field(k,t.label,'',true)).join('');
  const options='<div id="ctBrand" class="ctChecks"></div>'+hint('空白 Word 清除本次全部填报内容及条款改动，只保留合同种类和版式选项。');
  root.dataset.ctBox='main';
  root.innerHTML='<div id="ctTypes" role="group" aria-label="合同类别">'+api.variants.map(t=>'<button type="button" data-contract-type="'+t+'" aria-pressed="'+(q.type===t)+'">'+api.types[t].name+'</button>').join('')+'</div>'+
   '<div class="ctSummary"><b>'+def.title+'</b><span>含税总价 <output id="ctTotal"></output></span></div>'+
   hint('三类合同各自暂存在本机。留空可手填，定稿请另存草稿。账号等信息会随草稿保存。')+
   '<div id="ctErrors" role="alert" hidden></div>'+
   field('project','项目名称','填写本次合同所属项目')+
   field('number','合同编号','未编号可留空')+field('address',service?'坐落位置':'履行地点')+
   group('甲方 · 委托方',party('a'))+group('乙方 · 承接方及收款账户',party('b'))+
   specific+payment()+
   (service?group('附件一 · 化粪池点位表',hint('按实际点位增减，容积和编号按原清单填写，不自动换算。')+
     '<div id="ctPoints" class="group"></div>'+button('ctAddPoint','＋ 添加点位')+result('已填点位合计（个）','points')+field('annex','清掏频次与补充要求')):
    pump?group('质保与验收',field('warranty','质保期及起算时间')+field('exceptions','质保除外情形')+field('acceptRule','验收生效条件','明确书面验收与设备投入使用的关系'),true):'')+
   group('违约、争议及生效约定',(!pump?field('conditions','违约责任及具体约定'):'')+
    field('dispute','争议解决方式')+field('effective','生效条件')+cols(field('copiesA','甲方持有份数'),field('copiesB','乙方持有份数'))+
    field('extra','补充约定（选填）')+field('attachments',service?'其他附件名称（选填）':'附件名称（选填）','每行一项，文件另附'))+
   group('逐条修改 · '+def.headings.length+' 个章节',hint('以下是可编辑的起草用语。每行一段，章节编号自动生成。其他各栏负责填入项目、金额和具体约定。')+
    '<div data-ct-box="terms" class="group">'+terms+'</div>')+
   group('页眉、水印与字体',options)+
   '<div id="ctReview" class="hint"></div>';
  for(const btn of root.querySelectorAll('[data-contract-type]')){
   btn.onclick=()=>{const type=btn.dataset.contractType;if(type!==q.type)choose(api.kind,null,false,type)};
  }
  const targets={qty:'price',unit:'price',gross:'price',tax:'price',basis:'price',invoice:'invoice',firstName:'firstRate',firstWhen:'firstRate',
   sumpPrice:'sumpScope',sumpDetail:'sumpScope',sumpFee:'quotes',cycle:'payment',instalments:'payment',end:'start',equipment:'content',copiesB:'copiesA'};
  bind(root,q,defs,k=>targets[k]||k);
  for(const side of ['a','b'])bind(root.querySelector('[data-ct-box='+side+']'),q[side],api.party,k=>k==='signDate'?'sign':side+k);
  bind(root.querySelector('[data-ct-box=terms]'),q.terms,Object.fromEntries(Object.keys(def.terms).map(k=>[k,6000])),k=>k);
  if(service){rebuild('quotes');rebuild('points');syncScope()}
  for(const [key,label] of [['branding','北方物业标识及费用合同页眉'],['watermark','北方物业浅色水印'],['embed','Word 内嵌字体']]){
   const el=document.createElement('label');el.className='check';
   const box=document.createElement('input');box.type='checkbox';box.dataset.ctOption=key;
   box.checked=key==='watermark'?q.watermark:input(key).checked;
   box.onchange=()=>{
    if(key==='watermark')q.watermark=box.checked;else input(key).checked=box.checked;
    changedDoc('');
   };
   el.append(box,label);$('ctBrand').append(el);
  }
  const style=document.createElement('select');
  style.setAttribute('aria-label','页码样式');
  for(const [v,s] of [['total',service?'原稿页码 · 1':'原稿页码 · 第 1 页 共 2 页'],['dash','— 1 —'],['none','隐藏页码']])style.add(new Option(s,v));
  style.value=d.pageStyle;style.onchange=()=>{input('pageStyle').value=style.value;changedDoc('pageStyle')};$('ctBrand').append(style);
  update(d);
 }
 function update(d){
  const result=api.calculate(d.contract);
  const {totals,rows,errors,notes}=result;
  $('ctTotal').textContent=totals.gross?'￥'+totals.gross:'待计算';
  for(const el of root.querySelectorAll('[data-calculated]'))el.textContent=totals[el.dataset.calculated]||'—';
  for(const el of root.querySelectorAll('[data-quote]'))el.textContent=rows[el.dataset.quote]?'￥'+rows[el.dataset.quote]:'—';
  $('ctErrors').textContent=[...new Set(errors)].join('\n');$('ctErrors').hidden=!errors.length;
  $('ctReview').textContent=notes.concat('签署前请按实际核对合同、报价、发票、授权和附件。').join('\n');
 }
 return {write,get:()=>q,update};
}
