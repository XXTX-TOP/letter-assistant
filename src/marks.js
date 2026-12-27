// Store formatting separately from plain text. Ranges use textarea UTF-16 offsets,
// [start, end, flags, RGB, optional family key]. Bits 1/2 turn bold/underline on, 4/8 turn them off.
const textMarks=(()=>{
 const faces=typeof module!=='undefined'&&module.exports?require('./font-library.js'):officeFaces;
 const range=(a,b,f,c,id)=>id?[a,b,f,c,id]:[a,b,f,c];
 const validColor=s=>typeof s==='string'&&/^(?:[0-9A-F]{6})?$/.test(s);
 const own=(o,k)=>Object.hasOwnProperty.call(o,k);
 function lookup(doc,key){
  if(!/^[a-z][a-zA-Z0-9]*(?:\.(?:[a-zA-Z][a-zA-Z0-9]*|\d{1,4})){0,6}$/.test(key))return;
  let value=doc;
  for(const k of key.split('.')){
   if(['url','format','marks','photos','pics'].includes(k)||!value||typeof value!=='object'||!own(value,k))return;
   value=value[k];
  }
  return typeof value==='string'?value:undefined;
 }
 function validate(doc){
  faces.validate(doc);
  if(doc.marks===undefined)return;
  const fail=()=>{throw Error('文字格式与内容不符，请核对草稿中的选区和颜色。')};
  if(!doc.marks||typeof doc.marks!=='object'||Array.isArray(doc.marks))fail();
  let count=0;
  for(const [path,list] of Object.entries(doc.marks)){
   const s=lookup(doc,path);
   if(typeof s!=='string'||!Array.isArray(list)||!list.length)fail();
   let end=0;
   for(const r of list){
    if(!Array.isArray(r)||r.length!==4&&(r.length!==5||!faces.valid(r[4])))fail();
    const [a,b,flags,color]=r;
    if(!Number.isInteger(a)||!Number.isInteger(b)||a<end||a>=b||b>s.length||!Number.isInteger(flags)||flags<0||flags>15||
     (flags&5)===5||(flags&10)===10||!validColor(color)||(!flags&&!color&&!r[4])||++count>10000||
     /[\udc00-\udfff]/.test(s.charAt(a)+s.charAt(b)))fail();
    end=b;
   }
  }
 }
 // Form normalization may trim both ends of a field. Validate the original
 // offsets first and map the surviving text without mutating the caller's draft.
 function normalize(original,d){
  if(!original.marks){validate(d);return}
  validate(original);
  const out={};
  for(const [key,list] of Object.entries(original.marks)){
   const before=lookup(original,key),after=lookup(d,key);
   if(before===after){out[key]=list;continue}
   if(before.trim()!==after)throw Error('文字格式与规范化后的内容不符，请核对 '+key+'。');
   const start=before.length-before.trimStart().length;
   const ranges=clip(list,start,start+after.length);
   if(ranges.length)out[key]=ranges;
  }
  if(Object.keys(out).length)d.marks=out;else delete d.marks;
 }
 // Both desktop forms store formatting by row index. Move it atomically
 // with the row, including captions whose text happens to be identical.
 function rowPath(path,prefix,at,removed=1,added=0,swap=false){
  if(!path.startsWith(prefix))return path;
  const key=path.slice(prefix.length).split('.')[0],n=Number(key);
  if(!swap&&n>=at&&n<at+removed)return null;
  const next=swap?(n===at?n-1:n===at-1?n+1:n):n>=at?n+added-removed:n;
  return prefix+next+path.slice(prefix.length+key.length);
 }
 function compact(list){
  const out=[];
  for(const [a,b,f,c,id] of list){
   if(b<=a||(!f&&!c&&!id))continue;
   const last=out[out.length-1];
   if(last&&last[1]===a&&last[2]===f&&last[3]===c&&last[4]===id)last[1]=b;
   else out.push(range(a,b,f,c,id));
  }
  return out;
 }
 // Ranges are sorted, validated and never overlap. Read the window directly
 // when painting text. Only materialize the ranges retained in a new model.
 function firstAfter(list,at){
  let lo=0,hi=list.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(list[mid][1]<=at)lo=mid+1;else hi=mid}
  return lo;
 }
 function clip(list,a,b,shift=-a){
  if(!list?.length||b<=a)return [];
  const result=[];
  for(let i=firstAfter(list,a);i<list.length;i++){
   const [start,end,f,c,id]=list[i];
   if(start>=b)break;
   result.push(range(Math.max(a,start)+shift,Math.min(b,end)+shift,f,c,id));
  }
  return result;
 }
 function visit(list,from,to,cb){
  if(to<=from)return;
  let pos=from;
  if(list?.length)for(let i=firstAfter(list,from);i<list.length;i++){
   const [a,b,f,c,id]=list[i];
   if(a>=to)break;
   if(pos<a)cb(pos,a,0,'');
   pos=Math.min(b,to);
   cb(Math.max(a,from),pos,f,c,id);
  }
  if(pos<to)cb(pos,to,0,'');
 }
 function on(list,a,b,bit,base=false){
  let enabled=true;
  visit(list,a,b,(_i,_j,f)=>{if(!(f&bit)&&(!base||f&(bit<<2)))enabled=false});
  return b>a&&enabled;
 }
 // Copy the interval list, not every preceding range. An earlier draft,
 // undo entry or in-flight worker snapshot may still point at those ranges.
 function rewrite(list,a,b,delta,insert){
  list=list||[];
  const first=firstAfter(list,a),out=list.slice(0,first);
  function append(i,j,f,c,id,unchanged){
   if(i>=j||!f&&!c&&!id)return;
   const n=out.length-1,prev=out[n];
   if(prev&&prev[1]===i&&prev[2]===f&&prev[3]===c&&prev[4]===id){
    out[n]=range(prev[0],j,f,c,id);
   }else out.push(unchanged||range(i,j,f,c,id));
  }
  const left=list[first];
  if(left&&left[0]<a)append(left[0],a,left[2],left[3],left[4]);
  insert(append);
  const next=a===b?first:firstAfter(list,b);
  for(let k=next;k<list.length;k++){
   const r=list[k],i=Math.max(r[0],b);
   append(i+delta,r[1]+delta,r[2],r[3],r[4],!delta&&r[0]===i?r:null);
   if(!delta&&k===next){
    // Only the first untouched suffix interval can join the replacement.
    for(let j=k+1;j<list.length;j++)out.push(list[j]);
    break;
   }
  }
  return out;
 }
 function set(list,a,b,cmd,value,base=false){
  const bit=cmd==='bold'?1:cmd==='underline'?2:0;
  const remove=bit&&on(list,a,b,bit,base);
  return rewrite(list,a,b,0,add=>visit(list,a,b,(i,j,f,c,id)=>{
   if(bit)f=(f&~(bit|(bit<<2)))|(remove?(base?bit<<2:0):bit);
   else if(cmd==='color'&&validColor(value))c=value;
   else if(cmd==='font'&&(value===''||faces.valid(value)))id=value||undefined;
   else if(cmd==='clear'){f=0;c='';id=undefined}
   add(i,j,f,c,id);
  }));
 }
 function edit(list,old,next,typing=null,selection=null){
  if(old===next||!list?.length&&!typing)return list||[];
  let at=0,tail=0;
  const limit=Math.min(old.length,next.length);
  // Without an exact selection the diff uses the longest common prefix.
  // A match two UTF-16 units beyond the last range proves that even
  // backing up one unit for a split surrogate leaves every mark untouched.
  if(!typing&&!selection){
   const bound=list[list.length-1][1]+2;
   if(limit>=bound&&next.startsWith(old.slice(0,bound)))return list;
  }
  if(selection&&next.startsWith(old.slice(0,selection[0]))&&next.endsWith(old.slice(selection[1]))&&
     next.length>=old.length-(selection[1]-selection[0])){at=selection[0];tail=old.length-selection[1]}
  else{
   while(at<limit&&old[at]===next[at])at++;
   while(tail<limit-at&&old[old.length-tail-1]===next[next.length-tail-1])tail++;
  }
  if(at&&/[\ud800-\udbff]/.test(next[at-1]))at--;
  if(tail&&/[\udc00-\udfff]/.test(next[next.length-tail]))tail--;
  const stop=old.length-tail,end=next.length-tail;
  if(!typing&&at>list[list.length-1][1])return list;
  // Insertions inherit the range on the left. A replacement must lie
  // inside a single existing range to inherit its formatting.
  const r=!typing&&list[firstAfter(list,stop===at?at-1:at)];
  const style=typing||(r&&r[0]<=at&&r[1]>=stop&&(at>r[0]||stop>at)?r:null);
  if(!typing&&style&&stop===end)return list;
  return rewrite(list,at,stop,next.length-old.length,add=>{
   if(style&&end>at)add(at,end,style[2],style[3],style[4]);
  });
 }
 function format(s,list,plain,styled,offset=0){
  if(!list?.length)return plain(s);
  let html='';
  visit(list,offset,offset+s.length,(a,b,f,c,id)=>{
   const value=s.slice(a-offset,b-offset);
   html+=f||c||id?styled(value,f,c,id):plain(value);
  });
  return html;
 }
 const css=(f,c,id)=>(faces.valid(id)?'font-family:var(--face-'+id+',LA_'+id+'),OriginalSong,Letter Song,serif;':'')+(f&1?'font-weight:700;':f&4?'font-weight:400;':'')+
  (f&2?'text-decoration:underline;text-underline-offset:.12em;':f&8?'text-decoration:none;':'')+(c&&validColor(c)?'color:#'+c+';':'');
 function html(s,list,escape,offset=0){
  return format(s,list,escape,(v,f,c,id)=>'<span class="textMark'+(f&1?' markedBold':f&4?' markedPlain':'')+'" style="'+css(f,c,id)+'">'+escape(v)+'</span>',offset);
 }
 function subject(s,list,escape){
  const line=v=>'<span class="inheritLine">'+v+'</span>';
  return format(s,list,v=>line(escape(v)),(v,f,c,id)=>{
   const part=html(v,[range(0,v.length,f,c,id)],escape);return f&10?part:line(part);
  });
 }
 function styledFont(f,flags,color,id){
  f=faces.props(f,id);
  if(flags&5){
   f=f.replace(/<w:b(?:Cs)?(?: w:val="[^"]*")?\/>/g,'');
   f=f.replace(/<w:rFonts [^>]*\/>/,s=>s+(flags&1?'<w:b/>':'<w:b w:val="0"/>'));
  }
  if(flags&10){
   f=f.replace(/<w:u [^>]*\/>/g,'').replace('<w:lang ','<w:u w:val="'+(flags&2?'single':'none')+'"/><w:lang ');
  }
  if(color&&validColor(color))f=f.replace(/<w:color w:val="[0-9a-fA-F]+"\/>/,'<w:color w:val="'+color+'"/>');
  return f;
 }
 // Locate a literal input within a generated label, trimming only surrounding
 // whitespace. Never style repeated words by global replacement.
 function bind(doc,s,keys,cursors={},after=0,spans=null){
  if(!doc.marks||!spans&&!keys.some(key=>doc.marks[key]))return [];
  const out=[];
  for(const key of keys){
   const list=doc.marks[key];
   const raw=lookup(doc,key);if(!raw)continue;
   let at=cursors[key]||0;
   const rest=raw.slice(at).trim();
   const piece=rest&&s.includes(rest,after)?rest:rest.split('\n',1)[0].trim();
   if(!piece)continue;
   let needle=piece,pos=s.indexOf(piece,after);
   if(pos<0&&!after&&s.trim()&&raw.indexOf(s,at)>=0){needle=s;pos=0}
   if(pos<0)continue;
   at=raw.indexOf(needle,at);
   if(spans)spans.push([key,pos,needle.length,at]);
   out.push(...clip(list,at,at+needle.length,pos-at));after=pos+needle.length;
   cursors[key]=at+needle.length;
  }
  return compact(out);
 }
 function join(lines,lists){
  let offset=0;
  return lines.flatMap((s,i)=>{
   const result=clip(lists?.[i],0,s.length,offset);
   offset+=s.length+1;
   return result;
  });
 }
 function letter(d,m){
  const ranges=d.marks;
  const pieces=(raw,lines,list,strip=s=>s)=>{
   let at=0;
   return lines.map(line=>{
    if(!list)return [];
    const s=strip(line),pos=raw.indexOf(s,at);
    if(pos<0||!s)return [];
    at=pos+s.length;
    return clip(list,pos,at,line.lastIndexOf(s)-pos);
   });
  };
  const org=d.org.trim()?'org':'branch';
  const sign=m.sign.map((s,i)=>i===m.sign.length-1?[]:bind(d,s,[i?'branch':org]));
  const rows=m.rows.map((row,i)=>row.map((s,j)=>{
   if(j===1&&!i)return sign.slice(0,-1);
   const key=j===1?'to':j===3?i?'receiver':'agent':'';
   return [key?bind(d,s,[key]):[]];
  }));
  const full=m.subjectLines.join(''),at=d.subject.replace(/[\t\n]+/g,' ').indexOf(m.subject);
  const from=full.length-m.subject.length;
  let cut=0;
  const title=m.subjectLines.map(s=>{
   const p=cut;cut+=s.length;
   return clip(ranges.subject,Math.max(at,at+p-from),at+cut-from,from-p-at);
  });
  return {sign,title,rows,greeting:bind(d,m.greeting,['to']),closing:bind(d,m.closing,['closing']),
   attachments:pieces(d.attachment,m.attachments,ranges.attachment,s=>s.replace(/^(?:附件：)?(?:\d+、)?/,'')),
   body:pieces(d.body,m.body,ranges.body),
   blocks:d.blocks.map((b,i)=>Object.fromEntries(['trade','drawing','place','problem','advice','caption'].map(k=>[k,ranges['blocks.'+i+'.'+k]])))};
 }
 // A selection can span both a literal field and generated words. Layer
 // its attributes without replacing the formatting of unrelated runs.
 function overlay(list,extra){
  if(!list?.length)return extra;
  if(!extra?.length)return list;
  // Sweep the two ordered sets once, advancing at each boundary. Only
  // flags explicitly supplied by the preview override a field's styles.
  const result=[];
  let i=0,j=0,at=Math.min(list[0][0],extra[0][0]);
  while(i<list.length||j<extra.length){
   const base=list[i],top=extra[j];
   const a=base&&base[0]<=at?base:null,b=top&&top[0]<=at?top:null;
   const end=Math.min(a?a[1]:base?.[0]??Infinity,b?b[1]:top?.[0]??Infinity);
   if(a||b){
    let f=a?.[2]||0;
    if(b){
     if(b[2]&5)f&=~5;
     if(b[2]&10)f&=~10;
     f|=b[2];
    }
    const c=b?.[3]||a?.[3]||'',face=b?.[4]||a?.[4],last=result[result.length-1];
    if(last&&last[1]===at&&last[2]===f&&last[3]===c&&last[4]===face)last[1]=end;
    else result.push(range(at,end,f,c,face));
   }
   if(a&&a[1]===end)i++;
   if(b&&b[1]===end)j++;
   at=end;
  }
  return result;
 }
 function project(doc,m,trace=false){
  if(doc.typography)m.typography=doc.typography;
  if(doc.typography||doc.marks)m.faceIDs=faces.used(doc);
  if(!trace&&(!doc.marks||!Object.keys(doc.marks).length))return m;
  if(trace&&!doc.marks)doc={...doc,marks:{}};
  const cursor={};
  for(const [index,b] of m.items.entries()){
   if(b.type==='sheetPage'){
    for(const row of b.rows)for(const cell of row.cells)for(const p of cell.paras){
     if(!p.path)continue;
     const raw=lookup(doc,p.path);
     if(!raw)continue;
     if(p.offset!=null){
      const at=raw.length-raw.trimStart().length+p.offset;
      p.marks=clip(doc.marks[p.path],at,at+p.text.length-p.prefix,p.prefix-at);
     }else p.marks=bind(doc,p.text,p.paths||[p.path]);
    }
   }else if(b.type==='p'){
    const key=b.field,refs=trace?b.links=[]:null;
    const link=(keys,cursors,at)=>bind(doc,b.text,keys,cursors,at,refs);
    const source=doc.job&&/^progress\d+$/.test(key)?'job.areas.'+key.slice(8)+'.progress':
     doc.request&&['terms','decision'].includes(key)?'request.'+key:
     doc.rect&&typeof doc.rect[key]==='string'?'rect.'+key:key;
    if(b.sourceSpans)b.marks=b.sourceSpans.flatMap(([k,start,len])=>{
     const raw=doc.sheet[k],at=raw.length-raw.trimStart().length;
     if(refs)refs.push(['sheet.'+k,start,len,at]);
     return clip(doc.marks['sheet.'+k],at,at+len,start-at);
    });
    else if(b.offset!=null&&(doc.marks[source]||trace&&lookup(doc,source)?.slice(b.offset,b.offset+b.text.length)===b.text)){
     if(refs)refs.push([source,0,b.text.length,b.offset]);
     b.marks=clip(doc.marks[source],b.offset,b.offset+b.text.length);
    }
    else if((doc.handover||doc.dispatch)&&b.paths)b.marks=link(b.paths,cursor,b.fieldStart||0);
    else if(b.paths)b.marks=link(b.paths,{},b.text.indexOf('：')<0||b.field==='wfarea'?0:b.text.indexOf('：')+1);
    else if(doc.contract){
     const k=key.slice(2),party=/^([ab])(name|code|address|rep|phone|contact|bank|account)$/.exec(k);
     const keys=party?['contract.'+party[1]+'.'+party[2]]:['contract.'+k,'contract.terms.'+k];
     if(k==='project'||k==='job')keys.splice(0,keys.length,'contract.'+(doc.contract.job?.trim()&&b.text.includes(doc.contract.job.trim())?'job':'project'));
     if(k==='points')keys.push('contract.project');
     if(k==='content')keys.push('contract.equipment');
     if(k==='firstRate')keys.push('contract.firstName','contract.firstWhen');
     if(k==='paidTo')keys.push('contract.payment');
     if(k==='payment'){keys.unshift('contract.cycle');keys.push('contract.invoice')}
     if(k==='sumpScope')keys.push('contract.sumpDetail');
     b.marks=link([...new Set(keys)],doc.contract.terms[k]!==undefined||['extra','attachments'].includes(k)?cursor:{});
    }else if(doc.daily){
     if(key==='dailyTitle')b.marks=link(['daily.project']);
     const row=/^daily(Unit|Trade)(\d+)(Next)?$/.exec(key);
     if(row){
      const pro=row[1]==='Trade',prefix='daily.'+(pro?'trades':'urgentUnits')+'.'+row[2]+'.';
      // A room, quantity, area and issue can contain the same digits.
      // Match each editable field only within its own part of the line.
      const parts=[];
      if(!row[3]){
       parts.push(...link([prefix+(pro?'trade':'room')],{},b.text.indexOf('. ')+2));
       const area=b.text.indexOf('｜');
       if(pro&&area>=0&&area<b.text.indexOf('：'))parts.push(...link([prefix+'area'],{},area+1));
      }
      parts.push(...link([prefix+(row[3]?'progress':'pending')],{},b.text.indexOf('：')+1));
      b.marks=parts;
     }
     const firm=/^dailyFirm(\d+)/.exec(key);
     if(firm){
      const prefix='daily.firms.'+firm[1]+'.';
      const entries=['施工单位：','涉及范围（楼栋、单元或房号）：','具体问题及数量：','需协调原因：','请地产协调事项：'];
      const i=entries.findIndex(s=>b.text.startsWith(s));
      const keys=i===2?doc.daily.firms[Number(firm[1])].issues.map((_,j)=>prefix+'issues.'+j+'.label'):[prefix+['name','range','','reason','request'][i]];
      if(i>=0)b.marks=link(keys,{},entries[i].length);
     }
    }
    else{
     const keys=[key,'request.'+key,'rect.'+key];
     if(key==='issuer')keys.push('dept','request.center','contact');
     if(key==='to'&&doc.rect)keys.unshift('rect.room');
     if(key==='date')keys.push('clock');
     if(key.startsWith('area'))keys.push('job.areas.'+key.slice(4)+'.name','job.areas.'+key.slice(4)+'.range');
     b.marks=link(keys,key.startsWith('area')?{}:cursor);
    }
    const id='p'+index;
    if(doc.generated?.[id]===b.text&&doc.marks['generated.'+id])b.marks=overlay(b.marks,doc.marks['generated.'+id]);
   }else if(b.type==='grid'||b.type==='form'){
    b.marks=b.rows.map((row,i)=>row.map((s,j)=>{
     if(b.rateGrid||b.groupGrid)return b.origins[i]?.[j]?bind(doc,s,[b.origins[i][j]]):[];
     if(b.type==='form')return bind(doc,s,[['','title','','venue'],['','clock'],['','host','','recorder']][i].slice(j,j+1));
     if(doc.contract){
      if(!i)return [];
      if(b.field==='ctquotes')return j?[]:bind(doc,s,['contract.quotes.'+(i-1)+'.label']);
      if(j===1)return bind(doc,s,['contract.project']);
      return j<3?[]:bind(doc,s,['contract.points.'+(i-1)+'.'+(j===3?'capacity':'where')]);
     }
     if(!j||!i&&doc.grid!=='custom')return [];
     return bind(doc,s,[(i?'rows.'+b.indices[i-1]:'headers')+'.'+(j-1)]);
    }));
   }
  }
  return m;
 }
 return {faces,validate,normalize,lookup,rowPath,clip,edit,set,on,overlay,format,html,styledFont,subject,bind,join,letter,project,css};
})();
if(typeof module!=='undefined')module.exports=textMarks;
