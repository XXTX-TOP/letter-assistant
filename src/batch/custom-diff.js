// slotN is local to one Word template version. Only the ledger ID and number have fixed roles.
;(()=>{
 'use strict';
 const ID=Symbol('recordId'),NO=Symbol('docNo');
 const slot=/^slot(?:[1-9]\d?|100)$/;
 const number=/^(?:文号|发文字号|发文编号)$/;
 const unsafe=/[\x00-\x1f\x7f-\x9f\u200b\u2028-\u202e\u2066-\u2069\ud800-\udfff]/u;
 function check(ok,message){
  if(!ok)throw new TypeError(message||'自定义模板字段或记录无效，请核对原件。');
 }
 function record(o){
  check(o&&typeof o==='object'&&!Array.isArray(o));
  const proto=Object.getPrototypeOf(o);
  check(!proto||Object.getPrototypeOf(proto)===null);
 }
 // Read only own data properties. Never enumerate a template or a file record (they contain blobs).
 function read(o,key){
  const d=Object.getOwnPropertyDescriptor(o,key);
  if(!d)return undefined;
  check(d.enumerable&&Object.prototype.hasOwnProperty.call(d,'value'));
  return d.value;
 }
 function list(a,n){
  check(Array.isArray(a)&&(n?a.length===n:a.length>0&&a.length<=100));
  check(Reflect.ownKeys(a).length===a.length+1);
 }
 function version(v){
  check(typeof v==='string'&&/^[a-zA-Z0-9._-]{1,128}$/.test(v));
  return v;
 }
 function display(name){
  if(name==='记录ID')return '模板记录ID';
  if(name==='模板版本')return '{{模板版本}}';
  return name;
 }
 function definitions(keys){
  list(keys);
  const fields=new Map(),labels=new Set();
  for(let i=0;i<keys.length;i++){
   const pair=read(keys,i);
   list(pair,2);
   const key=read(pair,0),name=read(pair,1);
   check(typeof key==='string'&&(key==='docNo'||slot.test(key))&&!fields.has(key));
   check(typeof name==='string'&&name.length>0&&name.length<=40&&name.trim()===name&&!unsafe.test(name));
   check((key==='docNo')===number.test(name));
   const label=display(name);
   check(!labels.has(label),'模板字段名或显示名重复，请核对原件。');
   labels.add(label);
   fields.set(key,name);
  }
  return fields;
 }
 function capture(t){
  record(t);
  const keys=definitions(read(t,'keys'));
  return {templateVersion:version(read(t,'version')),keys:Array.from(keys)};
 }
 function data(values){
  record(values);
  const keys=Reflect.ownKeys(values),result=new Map();
  check(keys.length<=102);
  for(const key of keys){
   check(typeof key==='string'&&(key==='recordId'||key==='docNo'||slot.test(key)));
   const value=read(values,key);
   check(typeof value==='string'&&value.length<=65536);
   result.set(key,value);
  }
  return result;
 }
 function rows(fields,values){
  const result=new Map();
  if(values.has('recordId'))result.set(ID,{key:'recordId',label:'记录ID',value:values.get('recordId')});
  // Unmapped slots get distinct, non-string keys. Even a literal placeholder named "slot1" cannot match.
  for(const [key,name] of fields||values){
   if(key==='recordId')continue;
   const code=key==='docNo'?NO:fields?name:Symbol();
   const label=fields?display(name):(code===NO?'文号':key);
   check(values.has(key),'记录缺少模板字段，请核对原稿。');
   result.set(code,{key,label,value:values.get(key)});
  }
  if(fields){
   for(const key of values.keys())check(key==='recordId'||key==='docNo'||fields.has(key),'记录包含未登记字段，请核对原稿。');
   // The planner retains a reserved number even if the revised Word template omits its placeholder.
   if(!fields.has('docNo')&&values.get('docNo'))
    result.set(NO,{key:'docNo',label:'文号（仅台账）',value:values.get('docNo'),ledgerOnly:true});
  }
  return result;
 }
 function prior(t,entry,now){
  record(entry);
  const id=read(entry,'templateId');
  if(id!==undefined)check(typeof id==='string'&&id===read(t,'id'),'历史记录来自其他模板，请核对。');
  const v=version(read(entry,'templateVersion')),saved=read(entry,'fieldMap');
  let fields=null;
  if(saved!=null){
   record(saved);
   check(Reflect.ownKeys(saved).length===2&&read(saved,'templateVersion')===v,'字段映射与历史版本不一致，请核对。');
   fields=definitions(read(saved,'keys'));
   if(v===now.templateVersion)check(fields.size===now.keys.length&&now.keys.every(([k,n])=>fields.get(k)===n),
    '同一模板版本的字段映射不一致，请核对。');
  }
  const values=data(read(entry,'values'));
  for(const [key,prop] of [['recordId','id'],['docNo','docNo']]){
   const fixed=read(entry,prop);
   if(fixed===undefined)continue;
   check(typeof fixed==='string'&&fixed.length<=65536&&(!values.has(key)||fixed===values.get(key)),
    '历史记录 ID 或文号不一致，请核对。');
   if(fixed)values.set(key,fixed);
  }
  return {version:v,legacy:!fields,rows:rows(fields,values)};
 }
 function history(t,entry){
  const old=prior(t,entry,capture(t));
  return Array.from(old.rows,([code,row])=>old.legacy&&code!==ID&&code!==NO?
   {...row,label:row.key+'（旧版，需核对）',needsReview:true}:row);
 }
 function compare(t,entry,newValues){
  const now=capture(t),next=rows(new Map(now.keys),data(newValues));
  if(entry==null)return Array.from(next.values(),row=>({...row,old:'',status:'create'}));
  const old=prior(t,entry,now),out=[];
  if(old.version!==now.templateVersion)out.push({label:'模板版本',old:old.version,value:now.templateVersion,status:'version'});
  for(const code of [ID,NO]){
   const before=old.rows.get(code)?.value;
   if(before)check(before===next.get(code)?.value,'续改时不能更换记录 ID 或原文号，请核对。');
  }
  for(const [code,row] of next){
   const before=old.rows.get(code);
   if(before){
    if(code===NO&&!old.legacy&&before.ledgerOnly!==row.ledgerOnly){
     const label=row.ledgerOnly?before.label+'（旧版，本版仅台账保号，需核对）':row.label+'（新增文号栏，需核对）';
     out.push({...row,label,oldKey:before.key,old:before.value,status:row.ledgerOnly?'previous':'added',needsReview:true});
    }else if(before.value!==row.value)out.push({...row,oldKey:before.key,old:before.value,status:'changed'});
   }else if(old.legacy&&code!==ID&&code!==NO){
    out.push({...row,label:row.label+'（本版，需核对）',old:'',status:'unmapped',needsReview:true});
   }else out.push({...row,label:row.label+'（新增）',old:'',status:'added'});
  }
  for(const [code,row] of old.rows){
   if(next.has(code))continue;
   const review=old.legacy&&code!==ID&&code!==NO;
   out.push({label:row.label+(review?'（旧版，需核对）':'（旧版）'),oldKey:row.key,old:row.value,value:'',
    status:review?'unmapped':'previous',needsReview:review});
  }
  return out;
 }
 globalThis.letterBatchCustomDiff=Object.freeze({capture,compare,history});
})();
