// One workbook row is one interview. Keep parallel lines, including empty replies.
;(()=>{
 'use strict';
 const need=(ok,msg)=>{if(!ok)throw Error(msg)};
 const kind='约谈记录表';
 const required=new Set(['project','day','subject','organizer','target']);
 // Only ordinary body fields. New forms must not opt into signatures or decisions implicitly.
 const keys=['project','day','time','venue','subject','mode','host','recorder','organizer','target',
  'attendees','background','feedback','feedbackBy','reviewer','notes','attachment'];
 const columns=['issue','reply','action','owner','deadline'];
 const norm=s=>s.normalize('NFC').replace(/[\s\u3000\u200b]/gu,'');
 function define(title){
  if(title!==kind)return null;
  const C=globalThis.letterBatchCatalog,def=workForms.records.get(kind),fields=[C.identity()];
  for(const k of keys){
   const date=workForms.dates.has(k);
   const hint=date?'按原件填 YYYY-MM-DD。':k==='time'?'24 小时制 HH:MM。':
    k==='attachment'?'仅列名称与编号，附件原件请另行核对。':
    (def.multi.includes(k)?'可在格内分段，':'单行，')+'最多 '+workForms.limit(def,k)+' 字。';
   fields.push(C.field('sheet_'+k,def.labels[k],required.has(k),hint,'',date?'date':'text'));
  }
  for(const k of columns){
   fields.push(C.field('column_'+k,'明细·'+def.columns[k],k==='issue',
    (k==='issue'?'一行一项，不留空行，最多 200 项。':'按问题行号填写，空项保留换行，整列无内容可留空。')+
    '每项最多 '+workForms.limit(def,k,true)+' 字。'));
  }
  return {mode:'Interview',fields,manualOnly:true,
   help:'每行生成一份约谈草稿，不使用发文编号。明细各列逐行对齐，缺项不代填。页眉按项目名称生成。自定义页眉、表单生效日期和处理及考核意见请在原表人工核对填写。签章及签署日期由双方现场填写。'};
 }

 function read(t,v,no){
  const spec=define(t.title);
  need(spec&&!t.custom&&!t.blocked,'请选择可用的约谈记录表。');
  need(!no&&!v.docNo&&!t.series,'约谈记录表不使用文号或自动编号。');
  const allowed=new Set(spec.fields.map(f=>f.key));
  for(const k of Object.keys(v))need(allowed.has(k)||k==='docNo','含未支持字段，请在原表核对，禁止代填签章或审批。');
  const input=Object.create(null);
  for(const f of spec.fields){
   const raw=Object.hasOwn(v,f.key)?v[f.key]??'':'';
   need(typeof raw==='string'&&!/[\u0000-\u0009\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/u.test(raw),
    '请核对'+f.label+'中的无效字符。');
   need(!f.required||norm(raw),'请填写'+f.label+'。');
   input[f.key]=raw.replace(/\r\n?/g,'\n');
  }
  need(!input.recordId.trim().startsWith('EXAMPLE-'),'示例行不能生成约谈记录。');
  const q=workForms.blank(kind);
  for(const k of keys)q[k]=input['sheet_'+k];
  const count=input.column_issue.split('\n').length;
  need(count<=200,'约谈事项最多 200 项。');
  const def=workForms.records.get(kind);
  q.entries=Array.from({length:count},()=>workForms.entry(def));
  for(const k of columns){
   const raw=input['column_'+k];
   if(!raw)continue;
   const lines=raw.split('\n');
   need(lines.length===count,def.columns[k]+'须与问题及依据逐行对齐，空项请保留换行。');
   lines.forEach((line,i)=>{
    need(k!=='issue'||norm(line),'第 '+(i+1)+' 项缺少问题及依据。');
    q.entries[i][k]=line;
   });
  }
  return q;
 }
 function prepare(t,v,no){
  const q=read(t,v,no),d=projectDocs.blank(kind);
  Object.assign(d,{sheet:q,branding:false,embed:false,weekday:false});
  return projectDocs.prepare(d);
 }

 // The normalized Word body excludes the running header and contains the repeated
 // meeting rows on each page. Compare in print order, not by substring membership.
 function verify(t,draft,model,full,values){
  const q=read(t,values,draft.number),saved=draft.sheet;
  need(draft.kind===kind&&model.interview&&!model.no&&!draft.branding&&!model.header.branding&&
   model.header.title===workForms.interview.title(q)&&!model.header.effective,'约谈表单或页眉与原稿不符。');
  for(const k of Object.keys(q))if(k!=='entries')need(q[k]===saved[k],'约谈草稿字段与原表不符。');
  need(saved.entries.length===q.entries.length,'约谈事项数量与原表不符。');
  const body=[],parts=new Map();
  const when=projectDocs.cnDate(q.day)+q.time;
  const head=['day','venue','subject','mode','host','recorder'];
  for(const page of model.items)for(const row of page.rows)for(const cell of row.cells)for(const p of cell.paras){
   body.push(p.text);
   if(p.tag)parts.set(p.tag,(parts.get(p.tag)||'')+p.text.slice(p.prefix));
   else if(head.includes(p.key)){
    need(norm(p.text)===norm(p.key==='day'?when:q[p.key]),'会议表头与原稿不符。');
    parts.set(p.key,p.text);
   }
  }
  need(full&&full===norm(body.join('')),'约谈成品与排版内容不一致，请核对表头、逐项记录及签署区。');
  for(const [i,entry] of q.entries.entries())for(const k of columns){
   const actual=parts.get('entries.'+i+'.'+k);
   need(entry[k]===saved.entries[i][k]&&actual===entry[k].trim(),
    '约谈第 '+(i+1)+' 项的'+workForms.interview.columns[k]+'缺失或错位。');
  }
  for(const k of keys){
   if(k==='time'||!q[k].trim())continue;
   const text=k==='day'?when:k==='feedbackBy'?projectDocs.cnDate(q[k]):q[k];
   need(parts.has(k)&&norm(parts.get(k))===norm(text),
    '成品未保留'+workForms.interview.labels[k]+'。');
  }
 }
 globalThis.letterBatchInterview=Object.freeze({define,prepare,verify});
})();
