// A plan is a snapshot. Only the caller's successful transaction may issue a
// number or replace an output. No file, storage, transport or logging access.
;(()=>{
 'use strict';
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 const text=v=>typeof v==='string'?v.replace(/\r\n?/g,'\n').trim().normalize('NFC'):'';
 const badKey=/[\x00-\x1f\x7f\u200b\u202a-\u202e\u2066-\u2069]/u;
 const invisible=/[\u200b-\u200f\u2060\ufeff]/gu;
 const example=id=>id.normalize('NFKC').replace(invisible,'').toUpperCase().startsWith('EXAMPLE-');
 const protectedStates=new Set(['signed','issued','sent','archived','manual',
  '签发','已签发','已发出','已送达','已签收','归档','已归档','人工改动']);
 // Use the ledger's comparison key, without changing the printed number.
 function numberKey(no){
  if(typeof letterBatchLedger!=='undefined')return letterBatchLedger.code(no);
  return typeof dispatchRules!=='undefined'?dispatchRules.numberKey(no):
   no.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
 }
 function dateOK(value){
  if(typeof letterTools!=='undefined')return letterTools.dateOK(value);
  return /^(?:19|[2-9]\d)\d\d-\d\d-\d\d$/.test(value)&&
   Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
 }
 function counter(series,taken){
  const {prefix,width,start,scope}=series;
  if(!text(scope)||typeof prefix!=='string'||badKey.test(prefix)||
     !Number.isSafeInteger(width)||width<1||width>32||!Number.isSafeInteger(start)||start<0)
   throw new TypeError('请核对编号范围、前缀、位数和起始号。');
  let next=start;
  return ()=>{
   while(Number.isSafeInteger(next)&&String(next).length<=width){
    const no=text(prefix+String(next++).padStart(width,'0')),key=numberKey(no);
    if(!taken.has(key)){taken.add(key);return no}
   }
   return '';
  };
 }
 function checkedNumber(value){
  const no=text(value);
  if((value!=null&&typeof value!=='string')||badKey.test(no))throw new TypeError('已有文号须为有效文本。');
  return no;
 }
 function suggestNumber({series,used=[]}){
  if(series==null)return '';
  if(!Array.isArray(used))throw new TypeError('已用文号须为列表。');
  const taken=new Set();
  for(const no of used)if(checkedNumber(no))taken.add(numberKey(no));
  return counter(series,taken)();
 }
 function schema(template){
  const fields=[],keys=new Set();
  for(const f of template.fields){
   const key=text(f.key);
   if(!key||key!==f.key||badKey.test(key)||keys.has(key)||['__proto__','constructor','prototype'].includes(key))
    throw new TypeError('请核对模板字段名是否为空、重复或无效。');
   if(f.choices!=null&&!Array.isArray(f.choices))throw new TypeError('模板可选值须为列表。');
   keys.add(key);
   fields.push({key,label:text(f.label)||key,required:!!f.required,format:text(f.format).toLowerCase(),
    choices:f.choices?.length?new Set(f.choices.map(text)):null});
  }
  if(!keys.has('recordId'))throw new TypeError('模板缺少 recordId 字段。');
  // A series can supply a number even when the input template omits this column.
  if(!keys.has('docNo'))fields.push({key:'docNo',label:'文号',implicit:true});
  return fields;
 }
 function readRow(row,fields){
  const raw=row.values||{},values={},issues=[];
  if(row.issues!=null&&!Array.isArray(row.issues))throw new TypeError('行问题须为列表。');
  for(const issue of row.issues||[])if(text(issue))issues.push(text(issue));
  const id=text(own(raw,'recordId')?raw.recordId:null);
  const item={line:row.line,id,action:'skip',values,hash:'',docNo:'',issues};
  if(example(id)){item.reason='example';return item}
  let empty=true;
  for(const {key,label,implicit} of fields){
   const v=own(raw,key)?raw[key]:null;
   if(v!=null&&typeof v!=='string'&&(!Number.isFinite(v)||key==='recordId'||key==='docNo'))
    issues.push(label+'须按文本填写。');
   // Preserve intentional spaces, newlines and the exact spelling of template content.
   const value=typeof v==='number'&&Number.isFinite(v)?String(v):key==='recordId'||key==='docNo'||typeof v!=='string'?text(v):v.replace(/\r\n?/g,'\n');
   if(value||!implicit)values[key]=value;
   if(value.trim())empty=false;
  }
  if(empty&&!issues.length){item.reason='empty';return item}
  item.action='create';
  if(!id||badKey.test(id))issues.push('请填写有效的文本记录 ID。');
  item.docNo=values.docNo||'';
  if(badKey.test(item.docNo))issues.push('文号含无效字符。');
  for(const {key,label,format,choices,required} of fields){
   if(key==='recordId'||key==='docNo')continue;
   const value=values[key];
   if(!value?.trim()){if(required)issues.push('缺少必填项：'+label);continue}
   if(choices&&!choices.has(value))issues.push(label+'不在可选值中。');
   if((format==='date'||format==='日期')&&!dateOK(value))issues.push(label+'须为有效日期 YYYY-MM-DD。');
   if(['amount','money','currency','金额'].includes(format)){
    // Match contract.js: nonnegative integer cents, no floating point rounding.
    const amount=value.replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/．/g,'.');
    if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(amount))issues.push(label+'须为非负金额，最多两位小数。');
    else{
     const [whole,part='']=amount.split('.');
     values[key]=whole.replace(/^0+(?=\d)/,'')+'.'+part.padEnd(2,'0');
    }
   }
  }
  return item;
 }
 function count(map,key){map.set(key,(map.get(key)||0)+1)}
 async function plan({template,rows,previous=[],occupied=[],complete=false,checkAllocation}){
  const templateId=text(template?.id),version=text(template?.version)||(
   Number.isSafeInteger(template?.version)?String(template.version):'');
  if(!templateId||!version||!Array.isArray(template.fields))throw new TypeError('请核对模板标识、版本和字段。');
  if(![rows,previous,occupied].every(Array.isArray))throw new TypeError('记录、历史和占号信息须为列表。');
  const fields=schema(template),docField=fields.find(f=>f.key==='docNo');
  const scope=template.series==null?templateId:text(template.series.scope);
  const history=new Map(),priorRows=[],owners=new Map(),ids=new Map(),numbers=new Map(),taken=new Set();
  // Compare visible aliases only to detect collisions. Never bind, merge or
  // rewrite a history key on the basis of a stripped ID.
  const visible=new Map();
  function visibleId(id){
   const stripped=id.replace(invisible,'');
   return stripped===id?id:text(stripped);
  }
  function remember(id){
   const key=visibleId(id);
   if(!visible.has(key))visible.set(key,id);
   else if(visible.get(key)!==id)visible.set(key,null);
  }
  const allocate=template.series==null?null:counter(template.series,taken);
  function reserve(no,owner){
   if(!no)return;
   const key=numberKey(no);
   taken.add(key);
   owners.set(key,owners.has(key)&&owners.get(key)!==owner?null:owner);
  }
  for(const p of previous){
   if(text(p.templateId)!==templateId)continue;
   const id=text(p.id);
   if(example(id))continue;
   if(!id||badKey.test(id))throw new TypeError('历史记录标识无效。');
   const old={...p,id,docNo:checkedNumber(p.docNo)};
   reserve(old.docNo,id);
   remember(id);
   priorRows.push(old);
   history.set(id,history.has(id)?null:old);
  }
  for(const o of occupied){
   if(text(o.scope)!==scope)continue;
   reserve(checkedNumber(o.docNo),text(o.templateId)===templateId?text(o.id):null);
  }

  // Count before allocating. A duplicate must block the first occurrence too.
  const items=rows.map(row=>readRow(row,fields));
  for(const item of items){
   if(item.action==='skip')continue;
   const {id,issues}=item,old=history.get(id);
   if(id){count(ids,id);remember(id)}
   // Do not suggest a number typed in another row, even if that row needs correction.
   if(item.docNo)taken.add(numberKey(item.docNo));
   if(old===null)issues.push('同一记录 ID 有多条历史，请人工核对。');
   if(old){
    item.previous=old;
    if(old.manual||protectedStates.has(text(old.state).toLowerCase()))
     issues.push('该稿已签发、归档或经人工改动，禁止覆盖。');
    if(old.docNo){
     if(item.docNo&&numberKey(item.docNo)!==numberKey(old.docNo))
      issues.push('文号与历史记录不一致，不能自动改号。');
     item.docNo=old.docNo;
    }
   }
   if(item.docNo){
    const key=numberKey(item.docNo);
    if(owners.has(key)&&owners.get(key)!==id)issues.push('文号已被其他记录占用。');
    else count(numbers,key);
   }else if(docField.required&&!allocate)issues.push('缺少必填文号，请手工核号。');
  }
  const automatic=[];
  for(const item of items){
   if(item.action==='skip')continue;
   const key=visibleId(item.id);
   if(item.id&&(!key||visible.get(key)===null))
    item.issues.push('记录 ID 仅含不可见字符，或与另一记录仅相差不可见字符，请核对原始 ID。');
   if(ids.get(item.id)>1)item.issues.push('记录 ID 重复。');
   if(item.docNo&&numbers.get(numberKey(item.docNo))>1)item.issues.push('本批文号重复。');
   if(item.issues.length){item.action='blocked';continue}
   if(!item.docNo&&allocate)automatic.push(item);
  }
  // Allocate in stable ID order, never in spreadsheet order. Preserve row order in the result.
  automatic.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  let candidate;
  for(const item of automatic){
   // A rejected template must not waste even the last *proposed* serial.
   // Only a successfully committed output makes the serial persistent.
   candidate??=allocate();
   if(!candidate){item.action='blocked';item.issues.push('当前编号范围已用完，请核对编号规则。');continue}
   if(checkAllocation){
    const problem=await checkAllocation(item,candidate);
    if(problem){item.action='blocked';item.issues.push(problem);continue}
   }
   item.docNo=candidate;candidate=null;
  }
  const missing=complete===true?priorRows.filter(old=>!ids.has(old.id)):[];

  // Snapshot everything above before yielding. Bound the number of live digest buffers.
  const keys=fields.map(f=>f.key).sort(),pending=items.filter(i=>i.action==='create');
  if(pending.length){
   if(!globalThis.crypto?.subtle)throw new Error('本机无法核对记录摘要，请检查运行环境。');
   const encoder=new TextEncoder();
   async function compare(item){
    if(item.docNo)item.values.docNo=item.docNo;
    const data=[templateId,version,keys.map(key=>[key,item.values[key]??''])];
    const bytes=await globalThis.crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(data)));
    item.hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
    if(item.previous)item.action=item.previous.hash===item.hash?'keep':'update';
   }
   for(let i=0;i<pending.length;i+=16)await Promise.all(pending.slice(i,i+16).map(compare));
  }
  return {items,missing};
 }
 globalThis.letterBatchRecords=Object.freeze({plan,suggestNumber,example});
})();
