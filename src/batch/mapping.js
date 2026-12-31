// Reuse column selections, never row data, positions, numbering or user confirmations.
// Runs in the batch group after pipeline.js. documentCRC is shared with the XLSX reader.
;(()=>{
 'use strict';
 const schema='letter-batch-mapping/v1';
 const invalid='列对应方案无效或已被更改，请重新核对列对应关系。';
 const unsafe=/[\x00-\x1f\x7f-\x9f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff\ud800-\udfff]/u;
 const clean=s=>s.normalize('NFKC').trim().toLowerCase();
 function need(ok,message=invalid){if(!ok)throw new TypeError(message)}
 function record(o){
  need(o&&typeof o==='object'&&!Array.isArray(o));
  const proto=Object.getPrototypeOf(o);
  need(!proto||Object.getPrototypeOf(proto)===null);
 }
 // Never spread an imported object or read any rows, examples, blobs or accessors.
 function read(o,k){
  const d=Object.getOwnPropertyDescriptor(o,k);
  if(!d)return undefined;
  need(d.enumerable&&Object.hasOwn(d,'value'));
  return d.value;
 }
 function exact(o,keys){
  record(o);
  need(Reflect.ownKeys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)));
 }
 function list(a,n){
  need(Array.isArray(a)&&a.length>0&&a.length<=256&&(n===undefined||a.length===n));
  need(Reflect.ownKeys(a).length===a.length+1);
  return Array.from({length:a.length},(_,i)=>{const v=read(a,i);need(v!==undefined);return v});
 }
 function text(s){
  need(typeof s==='string'&&s.length<=512&&!unsafe.test(s)&&clean(s),'模板标识、字段名或表头为空、过长或含不可见字符。');
  return s;
 }
 function safeName(s){
  const name=clean(text(s));
  const path=/\\|:\/\/|^(?:\/|~\/|[a-z]:\/)|(?:^|\/)\.{1,2}\/|\/[^/]+\.(?:xlsx?|xlsm|docx?|dotx?|json|pdf|pem|key)$/;
  const secret=/^(?:bearer\s|(?:sk-|ghp_|github_pat_)[\w-]{12,}|(?:api[_ -]?key|token|password|密钥|密码)\s*[:=])/;
  need(!path.test(name)&&!secret.test(name),
    '列对应方案不能包含路径、网址或凭据。');
  return name;
 }
 function describe(t){
  record(t);
  const id=read(t,'id'),version=read(t,'version'),mode=read(t,'mode'),custom=read(t,'custom');
  const numbered=read(t,'numbered'),manualOnly=read(t,'manualOnly'),title=read(t,'title');
  safeName(id);
  if(title!==undefined){
   text(title);
   if(/^(?:catalog|word)\//.test(id))need(id.slice(id.indexOf('/')+1)===title,'模板标识与文种不符。');
  }
  if(typeof version==='string'){safeName(version);need(version===version.trim())}
  else need(Number.isSafeInteger(version),'模板版本无效。');
  need(id===id.trim()&&!read(t,'blocked'),'模板不可用。');
  if(mode!==undefined)text(mode);
  for(const flag of [custom,numbered,manualOnly])need(flag===undefined||typeof flag==='boolean');
  const names=new Map(),keys=new Set();
  const fields=list(read(t,'fields')).map(f=>{
   record(f);
   const key=text(read(f,'key')),label=text(read(f,'label')),required=read(f,'required'),format=read(f,'format');
   need(key===key.trim().normalize('NFC')&&!['__proto__','constructor','prototype'].includes(clean(key))&&!keys.has(key),'模板字段名重复或无效。');
   safeName(key);
   need(required===undefined||typeof required==='boolean');
   need(key!=='recordId'||required!==false,'记录ID必须是必填字段。');
   if(format!==undefined)text(format);
   const choices=read(f,'choices');
   need(choices==null||Array.isArray(choices),'模板可选值须为列表。');
   keys.add(key);
   // A custom Word slot number has no meaning outside its template version.
   for(const alias of custom?[label]:[label,key]){
    const name=clean(alias);
    need(!names.has(name)||names.get(name)===key,'模板字段名或显示名归一化后重名。');
    names.set(name,key);
   }
   const field={key,label,required:key==='recordId'||!!required,format};
   if(choices?.length)field.choices=list(choices).map(text);
   return field;
  });
  need(keys.has('recordId')&&(numbered===undefined||numbered===keys.has('docNo')),'模板缺少记录ID或文号定义不一致。');
  let slots=null;
  if(custom){
   // The writer uses keys, not field labels. Reject a damaged slot table even if the version is unchanged.
   slots=letterBatchCustomDiff.capture(t).keys;
   const byKey=new Map(slots);
   need(byKey.size===fields.length-1&&fields.every(f=>{
    const name=byKey.get(f.key);
    return f.key==='recordId'||f.required&&f.label===(name==='记录ID'?'模板记录ID':name);
   }),'自定义模板填写项与字段不一致，请重新核对。');
  }
  const series=read(t,'series');
  let options={};
  if(series!=null){
   record(series);
   need(read(series,'scope')===undefined||read(series,'scope')===id,'编号范围不属于当前模板。');
   options={series:{prefix:read(series,'prefix'),width:read(series,'width'),start:read(series,'start')}};
  }
  // Validate the caller's current numbering policy. No prefix, grant or counter goes into the plan.
  const current=letterBatchFlow.configure({id,version,mode,fields,numbered,manualOnly,title},options);
  return {current,names,slots};
 }
 function columns(headers){
  const labels=list(headers),byName=new Map(),seen=new Set();
  labels.forEach((label,i)=>{
   // Ignore internal spacing only to reject ambiguities, never to guess a replacement column.
   const name=clean(text(label)),compact=clean(label.normalize('NFKC').replace(/\s+/gu,''));
   need(!byName.has(name)&&!seen.has(compact),'表头重名或归一化后冲突，请先区分列名。');
   seen.add(compact);
   byName.set(name,i);
  });
  return {labels,byName};
 }
 // Corruption check only. Files are untrusted; confirmation and the usual F.plan checks still apply.
 function checksum({current:t,slots},pairs){
  const data=[schema,t.id,t.version,t.mode,slots,!!t.numbered,!!t.manualOnly,t.fields,pairs];
  // Catalog and Word IDs already contain the title. Opaque preset IDs do not.
  if(t.title!==undefined&&!/^(?:catalog|word)\//.test(t.id))data.push(t.title);
  return (~documentCRC(new TextEncoder().encode(JSON.stringify(data)))>>>0).toString(16).padStart(8,'0');
 }
 function validate({current:t,names},labels,map){
  letterBatchFlow.fields(t,{headers:labels},map);
  for(const {key} of t.fields){
   if(map[key]===-1)continue;
   const name=safeName(labels[map[key]]);
   need(!names.has(name)||names.get(name)===key,'所选表头属于另一模板字段，请核对。');
   if(key==='recordId')need(!/^example-|^(?=.*[0-9])[a-z0-9._-]+$/u.test(name),
    '请选择记录ID的列名，不能使用记录值。');
  }
 }
 function capture(template,headers,mapping){
  const info=describe(template),{current:t}=info,{labels}=columns(headers);
  exact(mapping,t.fields.map(f=>f.key));
  const map=Object.create(null);
  for(const {key} of t.fields)map[key]=read(mapping,key);
  validate(info,labels,map);
  const pairs=t.fields.map(({key})=>[key,map[key]===-1?-1:labels[map[key]]]);
  return {schema,templateId:t.id,templateVersion:t.version,pairs,check:checksum(info,pairs)};
 }
 function restore(template,headers,plan){
  const info=describe(template),{current:t}=info,{labels,byName}=columns(headers);
  exact(plan,['schema','templateId','templateVersion','pairs','check']);
  need(read(plan,'schema')===schema);
  need(read(plan,'templateId')===t.id&&read(plan,'templateVersion')===t.version,'模板或版本已变化，请重新确认列对应关系。');
  const pairs=list(read(plan,'pairs'),t.fields.length).map(p=>list(p,2));
  const map=Object.create(null);
  for(const [key,header] of pairs){
   need(typeof key==='string'&&!Object.hasOwn(map,key));
   const index=header===-1?-1:byName.get(safeName(header));
   need(index!==undefined,'当前工作表缺少已选列，请重新核对表头。');
   map[key]=index;
  }
  exact(map,t.fields.map(f=>f.key));
  validate(info,labels,map);
  need(read(plan,'check')===checksum(info,pairs));
  return map;
 }
 globalThis.letterBatchMapping=Object.freeze({capture,restore});
})();
