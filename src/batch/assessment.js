// One input row represents one employee. The existing form model produces both copies.
;(()=>{
 'use strict';
 const need=(ok,message)=>{if(!ok)throw Error(message)};
 const common=['day','department','employee','position','employeeId','detail','basis'];
 const hints={
  day:'按原件填写 YYYY-MM-DD，未定留空。',
  employeeId:'工号按文本填写，保留前导零。',
  result:'仅录入已核实的考核结果，未决定留空。',
  level:'仅按已确认的决定选择等级，未决定留空。',
  times:'只填确认的次数（1 至 999），未定留空，不按等级推算。'
 };
 function define(kind){
  const def=workForms.records.get(kind);
  if(!def?.assessment)return null;
  const C=globalThis.letterBatchCatalog,fields=[C.identity()];
  // Explicit allowlist. New signature, opinion or version fields must not appear automatically.
  for(const k of common.concat(def.warning?['level','times']:['result'])){
   const choices=k==='level'?Object.keys(workForms.assessment.levels).filter(Boolean):[];
   fields.push(C.field('sheet_'+k,def.labels[k],k==='employee'||k==='detail',
    hints[k]||'最多 '+workForms.limit(def,k)+' 字。','',k==='day'?'date':'text',choices));
  }
  return {mode:'Assessment',manualOnly:true,fields,
   help:'每人一行，存根与回执共用数据。请用无个人信息的记录 ID，不占发文流水。制表、考核、审批和签名留空手填。'+
    (def.warning?'原表预印员工声明，不代表本人已同意或签收。等级与次数均不预选。':
     '员工意见由本人填写。表单编号及版本生效时间请在原编辑器核对。')};
 }
 function prepare(t,v,no){
  const spec=define(t.title);
  need(spec&&!t.blocked&&!t.custom&&(!t.mode||t.mode===spec.mode),'请选择原版考核单或警告通知书。');
  need(!no&&!v.docNo&&!t.series,'人事双联表不使用发文编号。');
  const allowed=new Set(spec.fields.map(f=>f.key));
  need(Object.keys(v).every(k=>allowed.has(k)||k==='docNo'&&v[k]===''),
   '表中含不支持的栏位。请在原稿核对，勿批量代填意见、签字或审批。');
  need(typeof v.recordId==='string'&&v.recordId.trim()&&!v.recordId.trim().startsWith('EXAMPLE-'),'请填写独立的记录 ID。');
  const d=projectDocs.blank(t.title);
  d.branding=false;d.embed=false;
  const q=workForms.blank(t.title);
  for(const f of spec.fields.slice(1)){
   const value=Object.hasOwn(v,f.key)?v[f.key]:'';
   need(typeof value==='string'&&(!f.required||value.trim()),'请核对'+f.label+'。');
   need(!value||!f.choices.length||f.choices.includes(value),'请核对'+f.label+'选项。');
   q[f.key.slice(6)]=value.replace(/\r\n?/g,'\n');
  }
  d.sheet=q;
  const ready=projectDocs.prepare(d);
  need(Object.keys(q).every(k=>ready.d.sheet[k]===q[k]),'表内含无法原样保存的字符，请核对。');
  return ready;
 }
 const norm=s=>s.normalize('NFC').replace(/[\s\u3000\u200b]/gu,'');
 function verify(t,draft,model,full,values){
  // Compare against the original row, not just the just-exported draft. A value
  // present in the stub must not mask its omission or replacement in the receipt.
  const {d,m}=prepare(t,values,'');
  need(draft?.kind===t.title&&model?.assessment&&model.kind===t.title&&!draft.number&&!model.no&&
   Object.keys(d.sheet).every(k=>draft.sheet?.[k]===d.sheet[k]),'双联表草稿与填写记录不一致。');
  let text='',copies=0;
  for(const item of m.items){
   if(item.type==='p')text+=item.text;
   else if(item.type==='sheetPage'){
    copies++;
    for(const row of item.rows)for(const cell of row.cells)for(const p of cell.paras)text+=p.text;
   }
  }
  need(copies===2&&typeof full==='string'&&norm(text)===norm(full),'请核对成品存根、回执的人员、事项、结果和签名留空栏。');
 }
 globalThis.letterBatchAssessment=Object.freeze({define,prepare,verify});
})();
