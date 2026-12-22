// Use the regular document inputs for title, salutation, date and signatures.
// Reparent, don't clone, so undo, selection and formatting stay attached.
function makeDispatchEditor({api,visible,input,changedDoc,sync,kind}){
 const rule=api.dispatch,layout=$('dispatchLayout'),prefix=$('dispatchPrefix'),year=$('dispatchYear');
 const serial=$('dispatchSerial'),note=$('dispatchNote'),result=$('dispatchResult');
 const issuer=input('issuer'),dept=input('dept'),stamp=input('showDate').closest('label');
 const authorRows=[issuer,dept].map(el=>el.closest('label'));
 function get(d){
  if(d.kind!==rule.kind)return;
  d.dispatch={prefix:prefix.value,year:year.value,serial:serial.value,note:note.checked};
  d.number='';
 }
 function set(q){
  prefix.value=q.prefix;year.value=q.year;serial.value=q.serial;
 }
 function write(d){
  const active=d.kind===rule.kind;
  visible('dispatchFields',active);
  if(active){
   $('dispatchAuthors').append(...authorRows);
   layout.value=d.layout;set(d.dispatch);note.checked=d.dispatch.note;input('number').value='';
  }else if($('dispatchAuthors').children.length){
   $('signFields').prepend(...authorRows);
   set(rule.blank().dispatch);note.checked=false;result.textContent='';
  }
  $('issuerLabel').textContent=active?'主办机关':'署名单位 / 签署人';
  $('deptLabel').textContent=active?'联合发文机关':'分公司 / 部门';
  dept.placeholder=active?'单独发文留空':'';
  $('stampLabel').textContent=active?'成文日期':'落款日期';
  stamp.hidden=active;
 }
 function update(d){
  if(!d.dispatch)return;
  const q=d.dispatch,number=rule.number(q,d.date);
  const value=number||(q.prefix||q.year||q.serial?'请核对代字、四位年份和正整数序号。':'示例　示办〔2026〕12号');
  if(result.textContent!==value)result.textContent=value;
  year.placeholder=d.date.slice(0,4)||'随日期';
 }
 function syncFields(d){
  if(!d.dispatch)return;
  visible('layoutFields',false);visible('docNumber',false);
  visible('styleHelp',true);
  $('styleHelp').textContent=d.layout==='red'?'按下行文排版。版头默认用主办机关名称，可在版头选项中修改。':'公开展示样式。标题下方独立显示发文字号，无红头和分隔线。';
  layout.value=d.layout;
  issuer.placeholder='请输入发文机关全称';
  $('titleLabel').textContent='印发文件名或完整通知标题';
  $('docTitle').placeholder='如 办公场所管理办法';
  $('toLabel').textContent='主送机关 *';$('docTo').placeholder='如 各有关单位';
  $('docBody').placeholder='现将《……》印发给你们，请认真贯彻执行。';
  update(d);
 }
 layout.onchange=()=>{
  if(kind()!==rule.kind)return;
  input('layout').value=layout.value;sync();changedDoc('layout');
 };
 prefix.onpaste=e=>{
  if(kind()!==rule.kind||!e.clipboardData)return;
  const raw=e.clipboardData.getData('text/plain').trim();
  if(!/[〔〕【】\[\]（）()\r\n]|号$/.test(raw))return;
  e.preventDefault();
  const parsed=rule.parseNumber(raw);
  if(!parsed){notify('未识别到一条完整发文字号，已保留原值。');return}
  set(parsed);changedDoc('number');
 };
 return {get,write,update,sync:syncFields};
}
