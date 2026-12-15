// A template is a normal DOTX or DOCX with {{named}} text, never a copy of
// the source plus a sidecar of offsets. Joined Word runs share one text span.
const wordTemplate=(()=>{
 const {ensure}=wordArchive;
 const namePattern=/^[A-Za-z0-9\u3400-\u9fff][A-Za-z0-9\u3400-\u9fff _（）()·.-]{0,39}$/;
 const has=s=>s.includes('{{')||s.includes('}}');
 const snapshot=t=>({value:t.value,marks:t.marks,allocation:t.allocation});
 function token(name){
  ensure(name===name.trim()&&namePattern.test(name),'填写项名称请用 1 到 40 个字，以汉字、字母或数字开头。');
  return '{{'+name+'}}';
 }
 function parse(t){
  const out=[],s=t.value;
  let at=0;
  for(const m of s.matchAll(/\{\{([^{}\n\t]{1,40})\}\}/g)){
   ensure(!has(s.slice(at,m.index))&&s[m.index-1]!=='{'&&s[m.index+m[0].length]!=='}','请核对第 '+(t.p.index+1)+' 段的双花括号。');
   token(m[1]);at=m.index+m[0].length;
   out.push({t,a:m.index,b:at,name:m[1]});
  }
  ensure(!has(s.slice(at)),'请核对第 '+(t.p.index+1)+' 段。填写项须写成 {{名称}}，不跨换行和图片。');
  return out;
 }
 function checkParts(model){
  if(model.checkedTemplateParts)return;
  const message='页眉、页脚、批注、域或其他受保护位置有填写标记。请在 Word 中改为固定文字，或移到正文或普通表格中。';
  const ordinary=new Set(model.paras.filter(p=>p.editable&&!p.omitted).map(p=>p.node));
  const all=wordStyle.all;
  for(const p of all(model.pkg.doc,'p'))if(!ordinary.has(p))ensure(!has(p.textContent),message);
  for(const name of model.pkg.paths){
   if(!/^word\/(?:header|footer|comments|footnotes|endnotes)[^/]*\.xml$/i.test(name))continue;
   const part=model.pkg.xml(name);
   for(const p of all(part,'p'))ensure(!has(p.textContent),message);
  }
  model.checkedTemplateParts=true;
 }
 function inspect(model){
  checkParts(model);
  const names=new Map(),groups=new Map();
  let count=0;
  for(const p of model.paras){
   // Two halves in different editable blocks cannot be replaced safely.
   if(!has(p.text()))continue;
   const links=[];
   for(const t of p.parts){
    if(t.kind!=='text'||!has(t.value))continue;
    ensure(t.index!=null&&t.editable,'填写标记落在只读位置，请在 Word 中调整后重试。');
    const slots=parse(t);
    groups.set(t,{prior:snapshot(t),slots});
    for(const slot of slots){
     if(!names.has(slot.name))names.set(slot.name,[]);
     names.get(slot.name).push(slot);links.push(slot);count++;
    }
    ensure(count<=500&&names.size<=100,'每份模板最多 100 个填写项、500 处位置，请分开制作。');
   }
   ensure(links.length===(p.text().match(/\{\{/g)||[]).length&&links.length===(p.text().match(/\}\}/g)||[]).length,
    '填写标记不能跨图片或控件，请在同一文字块内重新设置。');
  }
  return {names,groups,count};
 }
 // Keep fixed prefixes and suffixes on their original runs. The inserted value
 // takes the first selected character's face even when Word split a marker.
 function rewrite(t,prior,ranges){
  let {value,marks}=prior;
  const pieces=wordSource.distribute({...t,...prior}).slice();
  let bound=value.length;
  for(const {a,b,insert} of [...ranges].sort((x,y)=>y.a-x.a)){
   ensure(a>=0&&a<=b&&b<=bound&&!/[\uDC00-\uDFFF]/.test(value.charAt(a)+value.charAt(b)),
     '选区重叠或不完整，请重新选择。');
   const next=value.slice(0,a)+insert+value.slice(b);
   marks=textMarks.edit(marks,value,next,null,[a,b]);value=next;
   bound=a;
   let pos=0,placed=false;
   for(let i=0;i<pieces.length;i++){
    const part=pieces[i],end=pos+part.length;
    if(end>a||i===pieces.length-1){
     const keep=part.slice(0,Math.max(0,a-pos));
     pieces[i]=keep+(placed?'':insert)+part.slice(Math.max(0,b-pos));
     placed=true;
     if(end>=b)break;
    }
    pos=end;
   }
  }
  ensure(value.length<=Math.max(50000,t.base.length+1000)&&value===pieces.join(''),'本段内容过长或文字分段不一致，请缩短后重试。');
  return {value,marks:marks?.length?marks:undefined,allocation:{value,pieces}};
 }
 function mark(model,selected){
  ensure(selected.length>0,'请至少选择一个位置。');
  const before=new Map(),edits=new Map();
  for(const {t,a,b,name,old} of selected){
   ensure(model.fields[t.index]===t&&t.value===old,'原稿已变化，请重新选择。');
   if(!edits.has(t)){before.set(t,snapshot(t));edits.set(t,[])}
   edits.get(t).push({a,b,insert:token(name)});
  }
  try{
   for(const [t,ranges] of edits)Object.assign(t,rewrite(t,before.get(t),ranges));
   inspect(model);
  }catch(e){for(const [t,s] of before)Object.assign(t,s);throw e}
  return before;
 }
 function fill(plan,values,only){
  const next=new Map();
  let length=0;
  for(const [name,slots] of plan.names){
   const v=values.get(name)||'';
   ensure(clean(v)===v&&!has(v)&&v.length<=5000&&!/[\ud800-\udfff]/u.test(v),'请检查“'+name+'”的文字，不能包含填写标记或特殊控制符，每项最多 5000 个字符。');
   length+=v.length*slots.length;
  }
  ensure(length<=200000,'重复填写后的内容超过 20 万个字符，请分开填写。');
  for(const [t,{prior,slots}] of plan.groups){
   if(only&&!slots.some(x=>x.name===only))continue;
   next.set(t,rewrite(t,prior,slots.map(x=>({...x,insert:values.get(x.name)||''}))));
  }
  for(const [t,s] of next)Object.assign(t,s);
  return [...next.keys()];
 }
 // The desktop and Python tools share labels, date blanks and protected
 // sign-off names. Text already present is always an opt-in suggestion.
 const rules='%%WORD_FIELDS%%';
 const signed=s=>rules.protected.some(k=>s.includes(k));
 const tidy=s=>s.trim().replace(/\s*[:：]\s*$/,'').replace(/\s+/g,' ');
 function label(t,a,b=a){
  const left=tidy(t.value.slice(0,a).split(/[，。；、！？\t\n_＿]| {2,}|　{2,}/).pop()||'');
  if(signed(left))return left;
  if(Object.prototype.hasOwnProperty.call(rules.byPrefix,left))return rules.byPrefix[left];
  const key=rules.labels.find(k=>left===k||left.endsWith(' '+k)||left.endsWith('）'+k));
  const after=t.value.slice(b).trimStart();
  const right=Object.keys(rules.bySuffix).find(k=>after.startsWith(k));
  const name=key||(!left&&right?rules.bySuffix[right]:left.length<=16&&namePattern.test(left)?left:t.columnName||'');
  return namePattern.test(name)?name:'';
 }
 // A tab splits an editable paragraph into several blocks, but does not
 // separate a signature label from its hand-written blank.
 function signContext(s,prior){
  for(const part of s.split(/[，。；、！？\t\n_＿]+| {2,}|　{2,}/)){
   const text=part.trim();
   if(signed(text))prior=true;
   else if(/[：:]/.test(text)||rules.labels.includes(text))prior=false;
  }
  return prior;
 }
 function suggest(model){
  const list=[];
  const add=(t,a,b,name)=>{
   if(!name||signed(name)||list.length>=500)return;
   list.push({t,a,b,name,old:t.value});
  };
  for(const t of model.fields)delete t.columnName;
  const sequence=new Map();
  const next=name=>{const n=1+(sequence.get(name)||0);sequence.set(name,n);return name+' '+n};
  // Label numbered rows vertically. Never link separate rows just because
  // both have an empty cell below the same heading.
  for(const tbl of model.tables){
   let heads;
   for(const row of tbl.rows){
    const first=tidy(row[0]?.text()||'');
    if(rules.numbered.includes(first)&&row.length>=3&&row.slice(1).every(c=>c.text().trim())){
     heads=row.map(c=>tidy(c.text()));continue;
    }
    const line=heads&&row.length===heads.length&&/^[0-9]{1,4}[.、]?$/.test(first);
    for(let i=1;i<row.length;i++){
     const cell=row[i],name=line?heads[i]:tidy(row[i-1].text());
     if(cell.ps.length!==1||cell.merge==='continue'||name.length>20||!namePattern.test(name)||/^\d+$/.test(name)||has(name))continue;
     const p=cell.ps[0],t=p.parts[0];
     if(p.parts.length===1&&t?.index!=null)t.columnName=line?next(name):name;
    }
   }
  }
  let heading='';
  const hand=new Set(),linked=new Set();
  for(const p of model.paras){
   let prior=false,previous;
   if(p.parts.length>1)for(const t of p.parts){
    if(t.kind!=='text'){
     if(t.value!=='\t'){prior=false;previous=null}
     continue;
    }
    if(prior)hand.add(t);
    prior=signContext(t.value,prior);
    // For "工号：<tab>____", suggest the actual blank only.
    if(previous&&/^\s*[_＿]{2}/.test(t.value)&&/[:：]\s*$/.test(previous.value)){
     const name=tidy(previous.value);
     if(rules.labels.includes(name)){linked.add(previous);t.columnName=name}
    }
    previous=t;
   }
   const s=p.text().trim();
   if(p.cell||!p.editable){heading='';continue}
   if(/^[_＿]+$/.test(s)){
    const t=p.parts[0];
    if(heading&&t?.index!=null&&p.parts.length===1)t.columnName=next(heading);
   }else if(s){
    const m=/^(?:[一二三四五六七八九十]+、|\d+[、.])\s*(.*)$/.exec(s);
    const title=tidy(m?m[1]:/[:：]$/.test(s)?s:'');
    heading=title.length<=16&&namePattern.test(title)?title:'';
   }
  }
  const pattern=new RegExp(rules.blankPattern,'g');
  for(const t of model.fields){
   const s=t.value;
   if(linked.has(t)||has(s)||s.length>5000||signed(t.columnName||''))continue;
   const blanks=[...s.matchAll(pattern)];
   if(blanks.length){
    let blocked=hand.has(t),pos=0;
    for(const m of blanks){
     blocked=signContext(s.slice(pos,m.index),blocked);pos=m.index+m[0].length;
     if(blocked)continue;
     const inferred=label(t,m.index,pos);
     if(!inferred&&signed(s))continue;
     add(t,m.index,m.index+m[0].length,inferred||('填写项'+(list.length+1)));
    }
    continue;
   }
   if(hand.has(t)&&signContext(s,true))continue;
   if(t.columnName&&(!s.trim()||rules.labels.includes(t.columnName))){
    // Adjacent headings (e.g. 姓名 | 工号) are not old values.
    if(!rules.labels.includes(tidy(s))&&!signed(s))add(t,0,s.length,t.columnName);
   }else if(!signed(s)){
    const line=/^(\s*([^：:\n]{1,18})\s*[:：])([^\n，；。]{0,80})$/.exec(s);
    if(line&&rules.labels.includes(tidy(line[2]))){
     const value=line[3],indent=value.trim()?value.length-value.trimStart().length:0;
     add(t,line[1].length+indent,s.length,tidy(line[2]));
    }else if(s===t.base){
     // Word forms often draw the blank with an underline on a space-only run.
     let a=0;
     for(const u of t.units){
      const b=a+u.original.length;
      if(u.style?.underline&&/^[ \u3000\u00a0]{2,}$/.test(u.original)&&label(t,a))add(t,a,b,label(t,a));
      a=b;
     }
    }
   }
  }
  return list;
 }
 // Promote empty positions in a generated paper form. Existing text and
 // signatures never opt in. Separate rows must remain independent in Word.
 function paperFields(model){
  const used=new Set(),out=[];
  for(const field of suggest(model)){
   const {old,a,b,t}=field,blank=old.slice(a,b);
   if(!t.editable||!/^([_＿\s]*|[_＿\s]+年[_＿\s]+月[_＿\s]+日)$/.test(blank))continue;
   if(!blank.trim()&&a!==b&&!t.columnName&&!old.trim())continue;
   const name=field.name.slice(0,36).trim();
   if(!namePattern.test(name)||signed(name))continue;
   let unique=name,i=1;
   while(used.has(unique))unique=name+' '+(++i);
   used.add(unique);out.push({...field,name:unique});
   if(out.length===100)break;
  }
  return out;
 }
 function choose(model,input){
  const t=input.richSource,a=input.selectionStart,b=input.selectionEnd;
  ensure(t&&t.editable&&t.value===input.value&&model.fields[t.index]===t,'位置已改变，请重新选择。');
  ensure(a<b||!t.value.trim()||/[:：]\s*$/.test(t.value.slice(0,a)),'请先选中文字，也可在空白单元格或冒号后设置填写项。');
  const s=t.value.slice(a,b),out=[{t,a,b,name:label(t,a),old:t.value}];
  if(s.trim()&&s.length<=100&&!has(s)&&!/^[_＿]+$/.test(s.trim())){
   for(const f of model.fields){
    if(out.length>=100)break;
    const slots=has(f.value)?parse(f):[];
    for(let i=0;(i=f.value.indexOf(s,i))!==-1&&out.length<100;i+=s.length){
     if(slots.some(x=>x.a<i+s.length&&x.b>i))continue;
     if(f!==t||i!==a)out.push({t:f,a:i,b:i+s.length,name:'',old:f.value});
    }
   }
  }
  return out;
 }
 return {has,token,inspect,mark,fill,suggest,paperFields,choose,snapshot};
})();
