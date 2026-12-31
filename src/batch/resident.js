// Excel rows for resident notices. The editor owns the document, wording and item IDs.
;(()=>{
 'use strict';
 const need=(ok,msg)=>{if(!ok)throw Error(msg)};
 const optional=new Set(['room','phone','access','reserve','bait','staffed','blessing']);
 const hints={
  access:'仅选择自填通行安排时必填。',
  reserve:'留空不承诺保留数量。已确认安排须逐条核实。',
  phase:'必须选择作业前或作业后。作业后须确认已完成并填写实际日期。',
  bait:'仅在作业后确认已投放时选择确认，投放提醒将加在第 2 项前。',
  staffed:'留空不声明在岗值守。仅经确认方可选择已值守。'
 };
 function define(kind){
  const def=workForms.records.get(kind);
  if(!def?.resident)return null;
  const C=globalThis.letterBatchCatalog,R=workForms.resident,fields=[C.identity()];
  const labels=Object.entries(def.labels),first=labels.find(([k])=>R.itemKey(k));
  function items(){
   const name=first?first[1].replace(/\s+1$/,''):'补充事项';
   fields.push(C.field('sheet_items',name,kind!==R.pause,
    '同一格内换行，每行一项，不写序号，不留空行。最多 200 项，每项最多 '+workForms.limit(def,'item1')+' 字。'));
  }
  for(const [k,title] of labels){
   if(R.itemKey(k)){if(k===first[0])items();continue}
   // Per-item visibility in the decoration form follows the supplied list.
   if(/^show\d+$/.test(k))continue;
   if(!first&&k==='issuer')items(); // Holiday shutdown has no fixed item slots.
   const date=R.dayFields.has(k);
   const help=hints[k]||(date?'按实际日期填写 YYYY-MM-DD。':R.times.has(k)?'24 小时制 HH:MM。':
    '单行，最多 '+workForms.limit(def,k)+' 字。');
   fields.push(C.field('sheet_'+k,title,!optional.has(k),help,'',date?'date':'text',Object.values(R.choices[k]||{})));
  }
  return {mode:'Resident',fields,help:'只填写实际事项，顺序按行保留。日期、单位及范围按原稿填写。无文号，不带页眉标识。图片、签章与授权须人工核对。'};
 }
 function prepare(t,v,no){
  const kind=t.title,spec=define(kind),R=workForms.resident;
  need(spec&&!t.blocked&&!t.custom,'请选择可用的住户通知模板。');
  need(!no&&!v.docNo,'住户通知不使用文号。');
  const d=projectDocs.blank(kind),q={};
  // Never merge the editor's demonstration project, date, schedule or sample items.
  d.branding=false;d.embed=false;d.noticeLogos={left:'none',right:'none'};
  if(kind===R.decor)q.photos=[];
  for(const f of spec.fields){
   if(f.key==='recordId')continue;
   const k=f.key.slice('sheet_'.length),value=v[f.key]??'';
   need(typeof value==='string','请按文本填写'+f.label+'。');
   need(!f.required||value.trim(),'请填写'+f.label+'。');
   if(k==='items'){
    const lines=value?value.replace(/\r\n?/g,'\n').split('\n'):[];
    need(lines.length<=200,'通知事项最多 200 条。');
    const ids=lines.map((line,i)=>{
     const id='item'+(i+1);
     need(line.trim()&&line.trim()===line,'第 '+(i+1)+' 项为空或首尾有空格，请核对。');
     q[id]=line;
     return id;
    });
    q.itemOrder=ids.join(',');
    if(kind===R.decor)for(const key of Object.keys(workForms.records.get(kind).labels)){
     if(/^show\d+$/.test(key))q[key]=ids.includes('item'+key.slice(4))?'yes':'no';
    }
   }else if(R.choices[k]){
    const code=value?Object.keys(R.choices[k]).find(id=>R.choices[k][id]===value):'pending';
    need(code&&Object.hasOwn(R.choices[k],code),'请核对'+f.label+'选项。');
    q[k]=code;
   }else{
    need(value.trim()===value&&!/[\r\n]/.test(value),f.label+'请填单行，首尾不要留空格。');
    q[k]=value;
   }
  }
  if(kind===R.lift&&q.reserve==='custom')need(q.access,'请填写自定义通行安排。');
  // Reject a missing mapping before the editor can restore its sample text.
  for(const key of Object.keys(d.sheet)){
   if(!R.itemKey(key))need(Object.hasOwn(q,key),'该通知有尚未适配的字段，请在原编辑器填写。');
  }
  d.sheet=q;
  const ready=projectDocs.prepare(d);
  for(const [key,value] of Object.entries(q)){
   if(typeof value==='string')need(ready.d.sheet[key]===value,'字段 '+key+' 含无法保留的字符，请核对。');
  }
  return ready;
 }
 globalThis.letterBatchResident=Object.freeze({define,prepare});
})();
