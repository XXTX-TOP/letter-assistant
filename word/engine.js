(function(module){
'use strict';
// Measured page boxes in twips. Keeping these separate preserves pre-1.1.2 drafts.
const northLayout=(()=>{
 const rules=typeof module!=='undefined'?require('./print-rules.json'):globalThis.letterPrintRules;
 const profiles=Object.freeze(Object.fromEntries(Object.entries(rules.page).map(([key,value])=>[key,Object.freeze(value)])));
 const units=Object.freeze({pt:t=>t/20,px:t=>t/15,mm:t=>t*25.4/1440,emu:t=>t*635});
 function apply(d){
  if(d.template==null)d.template='legacy';
  if(d.template!=='legacy'){
   if(!Object.hasOwnProperty.call(profiles,d.template))throw Error('未知函件模板');
   const {mode,footerMode}=profiles[d.template];
   d.mode=mode;d.footerMode=footerMode;
  }
  return d;
 }
 function page(d){
  const two=d.mode==='both',profile=profiles[d.template];
  const l=profile?.l??1247,r=profile?.r??1247,header=profile?.header??720;
  const w=two?11906:11900,h=two?16838:16840;
  const footer=({standard:510,high:992,classic:799})[d.footerMode]||510;
  const b=d.footerMode==='classic'?816:709;
  return {w,h,l,r,header,footer,t:851,b,width:w-l-r,safeBottom:Math.max(b,footer+535)};
 }
 // Preserve every character. Insert explicit line breaks only in controlled CJK subjects.
 function title(subject,geo){
  const text='主题：'+subject,limit=Math.floor(geo.width/280);
  if(text.length<=limit||!/^[\u3400-\u9fff，。：、（）《》“”]+$/u.test(text))return [text];
  const lines=[],boundary=/(?:关于|进一步|项目|园区|情况|工作|及|完成|开展|协调|加强|做好|落实|整改|检查|管理|交付|有关|方案|要求|申请|建议|，|、)$/;
  for(let pos=0;pos<text.length;){
   const left=text.length-pos;
   if(left<=limit){lines.push(text.slice(pos));break}
   const ideal=left/Math.ceil(left/limit);
   let best=Infinity,cut=limit;
   for(let n=Math.max(4,Math.floor(ideal)-5);n<=Math.min(limit,left-3);n++){
    const a=text.slice(pos,pos+n),b=text.slice(pos+n);
    if(/^[，。、）》”]/.test(b)||/[（《“]$/.test(a))continue;
    const score=Math.abs(n-ideal)-(boundary.test(a)?4:0)-(/^(?:关于|项目|园区|加强|协助|开展|设备|维护|施工|整改|管理|有关)/.test(b)?3:0);
    if(score<best){best=score;cut=n}
   }
   if(!Number.isFinite(best))return [text];
   lines.push(text.slice(pos,pos+cut));pos+=cut;
  }
  return lines;
 }
 // Code point -> UTF-16 position for measured line fragments. A shared
 // contiguous index avoids rebuilding arrays of single-character strings.
 function positions(text){
  const indices=new (text.length>65535?Uint32Array:Uint16Array)(text.length+1);
  let n=0;
  for(let i=0;i<text.length;){
   i+=text.codePointAt(i)>65535?2:1;
   indices[++n]=i;
  }
  return indices.subarray(0,n+1);
 }
 // Most Chinese paragraphs map code points to UTF-16 offsets directly.
 // Reuse one code path for the letter and all other template splitters.
 function cursor(text){
  if(!/[\ud800-\udbff][\udc00-\udfff]/.test(text))return {count:text.length,at:identity};
  const index=positions(text);
  return {count:index.length-1,at:i=>index[i]};
 }
 function identity(i){return i}
 // Count Unicode characters without allocating an array for every glyph.
 // The editor measures ranges in UTF-16, but displays one unit per scalar.
 function characters(s){
  return s.replace(/\s|[\ud800-\udbff](?=[\udc00-\udfff])/g,'').length;
 }
 return Object.freeze({units,profiles,apply,page,title,positions,cursor,characters,rules});
})();
if(typeof module!=='undefined')module.exports=northLayout;

// The portable catalog is metadata only. A draft contains stable keys, never paths,
// a font URL or font bytes. Two versions can share a Word family name.
const officeFaces=(()=>{
 const list=typeof module!=='undefined'&&module.exports?require('./faces.json'):[{"id":"fzTitle","title":"方正大标宋简体","cn":"方正大标宋简体","en":"FZDaBiaoSong-B06S","source":"方正大标宋简体.TTF","sha":"c7e50c2b574ab3632185873b526460e790bb512609d04bb8b731306637c97ad6","bytes":3561824,"part":0,"bits":2},{"id":"fzFang","title":"方正仿宋_GBK","cn":"方正仿宋_GBK","en":"FZFangSong-Z02","source":"方正仿宋_GBK.TTF","sha":"0210c1d490ddf37e8f58412ffbe34e08597acf7f9aa1aead61a54b336f5e477b","bytes":12256238,"part":0,"bits":4},{"id":"fzHei","title":"方正黑体_GBK","cn":"方正黑体_GBK","en":"FZHei-B01","source":"方正黑体_GBK.TTF","sha":"3bfa92b9e30aca6b9bb691d9a742ab14e77b324b6dfd4c1373f7640de0ffae7b","bytes":9961614,"part":0,"bits":4},{"id":"fzKai","title":"方正楷体_GBK","cn":"方正楷体_GBK","en":"FZKai-Z03","source":"方正楷体_GBK.TTF","sha":"3cfc4617e79091713003996035dc9f73708ed90ab57df765a9b7f4d5ac0d0223","bytes":14119658,"part":0,"bits":4},{"id":"fzLi","title":"方正隶二简体","cn":"方正隶二简体","en":"FZLiShu II-S06S","source":"方正隶二简体.ttf","sha":"b166f100717bb66bc15f3796d33c46e784f34e5cb350f12de5d0efc66a343b2f","bytes":4746104,"part":0,"bits":2},{"id":"fzQi","title":"方正启体简体","cn":"方正启体简体","en":"FZQiTi-S14S","source":"方正启体简体.ttf","sha":"2ea685171d352183049d70d8cca8419990e8c347071ebdc30b7e7997ceb9ec4e","bytes":6570960,"part":0,"bits":8},{"id":"fzSmallGbk","title":"方正小标宋_GBK","cn":"方正小标宋_GBK","en":"FZXiaoBiaoSong-B05","source":"方正小标宋_GBK.TTF","sha":"ca81f055765cdfff6dd44e01c35c18c426b77ab1807620e4a74aac9f8006e9b9","bytes":13904802,"part":0,"bits":4},{"id":"fzSmallShort","title":"方正小标宋简 · 7751 字形","cn":"方正小标宋简体","en":"FZXiaoBiaoSong-B05S","source":"方正小标宋简.TTF","sha":"f6154b97ee71bad19efa7f78edc152cf515c1f943220fc6e98360005d53d1c62","bytes":3835244,"part":0,"bits":2},{"id":"fzSmall","title":"方正小标宋简体 · 7833 字形","cn":"方正小标宋简体","en":"FZXiaoBiaoSong-B05S","source":"方正小标宋简体.ttf","sha":"5b1d10a2543c436df12aa292b05bff59ce6dae1b5351a90892599a7b3fed5904","bytes":3806520,"part":0,"bits":2},{"id":"fang","title":"仿宋_GB2312","cn":"仿宋_GB2312","en":"FangSong_GB2312","source":"仿宋_GB2312.ttf","sha":"fef7cf991b458cabd184b73378918d9d15429010e1d6c804f08d394395c3c3b4","bytes":3996872,"part":0,"bits":0},{"id":"zhong","title":"华文中宋","cn":"华文中宋","en":"STZhongsong","source":"华文中宋.ttf","sha":"0d0e8ba436f803236fa10c27903327284c39186a6e7d859e0fae423d11c44583","bytes":12128500,"part":0,"bits":8},{"id":"kai","title":"楷体_GB2312","cn":"楷体_GB2312","en":"KaiTi_GB2312","source":"楷体_GB2312.ttf","sha":"99092cbb0df301625f46509e85854db8685556551742097ab3fbbc2e2ca0778b","bytes":4135804,"part":0,"bits":0},{"id":"sun","title":"宋体 · TTC","cn":"宋体","en":"SimSun","source":"simsun.ttc","sha":"ff7d69bfa6588d3fdedbddbe3a29ac11f0c50236723ee72a9ea49ec3e2553f5d","bytes":15323200,"part":0,"bits":8},{"id":"nsun","title":"新宋体 · TTC","cn":"新宋体","en":"NSimSun","source":"simsun.ttc","sha":"ff7d69bfa6588d3fdedbddbe3a29ac11f0c50236723ee72a9ea49ec3e2553f5d","bytes":15323200,"part":1,"bits":8},{"id":"sunTtf","title":"宋体 · TTF","cn":"宋体","en":"SimSun","source":"simsun.ttf","sha":"ca4da082cd970f0c8abaa79f213ddcbc475f7b5afabcb81b385998f9ebfbb53f","bytes":10499104,"part":0,"bits":0}];
 const index=new Map(list.map(row=>[row.id,Object.freeze(row)]));
 const get=id=>index.get(id);
 const names=new Map();
 for(const row of list)for(const family of [row.cn,row.en])if(!names.has(family)||row.id==='fzSmall')names.set(family,row);
 const fromName=name=>names.get(name);
 const css=id=>get(id)?'LA_'+id+',OriginalSong,"Letter Song",serif':'';
 const name=(id,base)=>get(id)?.cn||base;
 const editable=row=>!!row&&!(row.bits&0x206);
 const displayName=row=>row.bits&2?'仅本机显示，Word 记录字名':row.bits&4?'可预览与打印，Word 记录字名':'可内嵌到可编辑 Word';
 const valid=id=>typeof id==='string'&&index.has(id);
 function validate(doc){
  if(doc.typography===undefined)return;
  const t=doc.typography;
  if(!t||typeof t!=='object'||Array.isArray(t)||Object.entries(t).some(([k,id])=>!['title','body'].includes(k)||!valid(id)))
   throw Error('草稿中包含未识别的字体选项。');
 }
 function used(doc){
  const ids=new Set(Object.values(doc.typography||{}));
  if(doc.marks)for(const list of Object.values(doc.marks))for(const row of list)if(row[4])ids.add(row[4]);
  return Array.from(ids).filter(valid);
 }
 function label(id){const row=get(id);return row?row.title+' · '+displayName(row):'使用模板字体'}
 function props(f,id){
  if(!valid(id))return f;
  const font=get(id).cn;
  return f.replace(/<w:rFonts [^>]*\/>/,'<w:rFonts w:ascii="'+font+'" w:hAnsi="'+font+'" w:eastAsia="'+font+'" w:cs="'+font+'" w:hint="eastAsia"/>');
 }
 return {list,get,css,name,fromName,editable,label,valid,validate,used,props};
})();
if(typeof module!=='undefined')module.exports=officeFaces;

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
     if(b.rateGrid)return b.origins[i]?.[j]?bind(doc,s,[b.origins[i][j]]):[];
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
 return {faces,validate,normalize,lookup,clip,edit,set,on,overlay,format,html,styledFont,subject,bind,join,letter,project,css};
})();
if(typeof module!=='undefined')module.exports=textMarks;

const letterMarks=typeof module!=='undefined'?require('./marks.js'):textMarks;
const layout=typeof module!=='undefined'?require('./layout.js'):northLayout;
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const defaults=()=>({template:'legacy',mode:'both',footerMode:'standard',subject:'',to:'鑫远集团长沙项目开发管理中心',numberYear:'',numberMonth:'',seq:'',date:today(),body:'',closing:'',attachment:'',org:'深圳市北方物业管理有限公司',branch:'湖南分公司',stem:'BFWY/HN',agent:'',receiver:'',salute:'auto',signDate:today()});
const clean=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/\r\n?/g,'\n');
const one=s=>clean(s).replace(/[\t\n]+/g,' ').trim();
// One household key for both the dispatch ledger and urgent daily rows.
// Keep the original spelling and leading zeroes in the saved document.
const roomKey=s=>String(s??'').normalize('NFKC').replace(/\s+/g,'').toLowerCase()
 .replace(/幢|栋|号楼|单元|[~～—－#]/g,'-').replace(/-+/g,'-').replace(/室$/,'');
// Excel and WPS delimit rows with a newline but can also quote a cell
// containing tabs, line breaks or double quotes. Keep the first physical
// line for error messages. The ledger worker serializes this function alone.
function* pastedRows(raw,{trim=true,keepBlank=false}={}){
 const text=raw.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
 function need(ok,why){if(!ok)throw Error(why)}
 let i=0,line=1;
 while(i<text.length){
  const at=line,row=[];
  for(;;){
   need(row.length<64,'第 '+at+' 行超过 64 列，请只复制所需列。');
   let v='';
   if(text[i]==='"'){
    ++i;
    for(;;){
     const end=text.indexOf('"',i);
     need(end>=0,'第 '+at+' 行有未配对的引号。');
     const part=text.slice(i,end);
     line+=(part.match(/\n/g)||[]).length;
     v+=part;i=end+1;
     if(text[i]!=='"')break;
     ++i;v+='"';
    }
    need(i===text.length||text[i]==='\t'||text[i]==='\n','第 '+at+' 行的引号后有未识别的内容。');
   }else{
    const start=i;
    while(i<text.length&&text[i]!=='\t'&&text[i]!=='\n')++i;
    v=text.slice(start,i);
   }
   row.push(trim?v.trim():v);
   if(text[i]!=='\t')break;
   ++i;
  }
  if(keepBlank||row.some(Boolean))yield {row,at};
  ++line;++i;
 }
}
const stripSubject=s=>one(s).replace(/^主题\s*[:：]\s*/,'');
const stripTo=s=>one(s).replace(/^致\s*[:：]\s*/,'').replace(/[：:]\s*$/,'').trim();
const lines=s=>clean(s).split('\n').map(p=>p.trim()).filter(Boolean);
const symbols={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'};
const esc=s=>clean(s).replace(/[&<>"']/g,c=>symbols[c]);
function letterModel(d,body=lines(d.body)){
 const two=d.mode==='both';
 const [y,m,day]=(d.date||today()).split('-'),[yy,mm,dd]=((d.sync?d.date:d.signDate)||d.date||today()).split('-');
 const stem=one(d.stem).replace(/-+$/,'');
 const prefix=stem+'-'+(d.numberYear||y)+'-'+(d.numberMonth||m).padStart(2,'0')+'-';
 const no=prefix+(d.seq?d.seq.padStart(3,'0'):'___');
 const to=stripTo(d.to),subject=stripSubject(d.subject);
 const greeting=(d.salute==='zhi'||(d.salute==='auto'&&!two))?'致：'+to:to+'：';
 const issuer=[one(d.org),one(d.branch)].filter(Boolean);
 const rows=[['发文部门',issuer.join('\n'),'经办人',one(d.agent),'签发','']];
 if(two)rows.push(['收文部门',to,'经办人',one(d.receiver),'签收','']);
 const closing=one(d.closing);
 const attachments=lines(d.attachment).map((s,i,a)=>(i===0?'附件：':'')+(a.length>1?(i+1)+'、':'')+s.replace(/^附件[：:]\s*/,'').replace(a.length>1?/^\d+[、.．]\s*/:/^$/,''));
 const sign=[...issuer,yy+'年'+Number(mm)+'月'+Number(dd)+'日'];
 // All lines use the company name's horizontal center, even for single-digit months.
 const signWidth=Math.min(31,Math.max(10,Array.from(issuer[0]||'').length)+0.25);
 const geo=layout.page(d);
 const subjectLines=d.template==='legacy'?['主题：'+subject]:layout.title(subject,geo);
 const rich=d.marks?letterMarks.letter(d,{subject,subjectLines,body,rows,greeting,closing,sign,attachments,to}):null;
 return {...d,...(rich?{rich}:{}),subject,subjectLines,two,geo,to,stem,prefix,no,greeting,rows,body,closing:body[body.length-1]===closing?'':closing,attachments,sign,signWidth,stamp:y+'.'+Number(m)+'.'+Number(day)};
}
const col=[1199,3196,990,1278,993,1700],levels=['加急','紧急','普通'];
const isHeading=s=>/^[一二三四五六七八九十百]+[、.．]/.test(s)&&s.length<=42;
const imageFit=(pic,W,H)=>{const ratio=Math.min(W/pic.w,H/pic.h);return [pic.w*ratio,pic.h*ratio]};
function picDimensions(b,pic,geo){
 const pair=b.pics.length===2,cell=b.kind==='point';
 return imageFit(pic,((geo.width/20-(cell?16:0))-(pair?6:0))/(pair?2:1),cell?188:(pair?244:345));
}
// A letter can be validated on every synchronized text change. Cache only
// the immutable data URL, and recheck it whenever the property is replaced.
const checkedLetterImages=new WeakMap();
function validateDraft(d){
 letterMarks.validate(d);
 if(d?.version!==1||typeof d.sync!=='boolean'||!levels.includes(d.level)||!['both','one'].includes(d.mode)||!['auto','colon','zhi'].includes(d.salute)||!Array.isArray(d.blocks)||d.blocks.length>80)throw Error();
 layout.apply(d);
 // v1.0.x drafts always took the number from the issue date.
 if(d.numberYear==null)d.numberYear='';
 if(d.numberMonth==null)d.numberMonth='';
 if(d.footerMode==null)d.footerMode='standard';
 const limits={subject:180,to:90,seq:3,numberYear:4,numberMonth:2,closing:300,org:70,branch:50,stem:12,agent:20,receiver:20};
 for(const k of Object.keys(defaults())){
  if(typeof d[k]!=='string'||d[k].length>(limits[k]||50000))throw Error('字段缺失或过长 '+k);
 }
 for(const b of d.blocks){
  if(!['photo','point'].includes(b.kind)||!Array.isArray(b.pics)||b.pics.length>2)throw Error();
  for(const k of ['caption','trade','drawing','place','problem','advice'])if(typeof b[k]!=='string'||b[k].length>5000)throw Error();
  for(const p of b.pics){
   if(!Number.isInteger(p.w)||!Number.isInteger(p.h)||p.w<=0||p.h<=0||p.w>60000||p.h>60000||typeof p.url!=='string'||checkedLetterImages.get(p)!==p.url&&!/^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[a-zA-Z0-9+/]+={0,2}$/.test(p.url))throw Error();
   checkedLetterImages.set(p,p.url);
  }
 }
 if(!['standard','high','classic'].includes(d.footerMode))d.footerMode='standard';
 return d;
}
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function dateOK(s) {
  return /^(?:19|[2-9]\d)\d\d-\d\d-\d\d$/.test(s)
    && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
}
function known(data, fields) {
  check(data && typeof data === 'object' && !Array.isArray(data), '请提供 JSON 对象');
  for (const key of Object.keys(data)) check(Object.prototype.hasOwnProperty.call(fields,key), '未知字段 '+key);
}
function prepare(input) {
  if (input?.format==='letter-assistant/v1') {
    input={...input};delete input.format;
  }
  const base = {...defaults(),version:1,level:'普通',embed:true,sync:true,blocks:[]};
  known(input,{...base,marks:{},typography:{}});
  // The editor's suggested recipient is never a safe default for another project.
  check(typeof input.to === 'string' && input.to.trim(), '请明确收文单位 to');
  const d = {...base,...input};
  if (input.signDate !== undefined && input.sync === undefined) d.sync=false;
  if (d.sync) d.signDate=d.date;
  check(typeof d.embed === 'boolean' && typeof d.sync === 'boolean','请用布尔值指定 embed、sync');
  check(['standard','high','classic'].includes(d.footerMode),'页脚版式无效');
  check(dateOK(d.date) && dateOK(d.signDate),'请填写有效的 YYYY-MM-DD 日期');
  check(Array.isArray(d.blocks) && d.blocks.length<=80,'最多 80 组材料');
  const blank={kind:'point',trade:'',drawing:'',place:'',problem:'',advice:'',caption:'',pics:[]};
  d.blocks=d.blocks.map(block=>{known(block,blank);return {...blank,...block}});
  validateDraft(d);
  check(!d.numberYear || /^(?:19|[2-9]\d)\d{2}$/.test(d.numberYear),'编号年份须为 1900 至 9999');
  check(!d.numberMonth || /^(?:0?[1-9]|1[0-2])$/.test(d.numberMonth),'编号月份须为 01 至 12');
  check(/^\d{0,3}$/.test(d.seq),'流水号须为 1 至 3 位数字或留空');
  if(d.numberMonth)d.numberMonth=d.numberMonth.padStart(2,'0');
  if(d.seq)d.seq=d.seq.padStart(3,'0');
  for (const [key,value] of Object.entries(d)) {
    if(typeof value==='string' && !['body','attachment'].includes(key))
      check(!/[\r\n]/.test(value),'该字段应为单行 '+key);
  }
  let total=0;
  for(const [i,b] of d.blocks.entries()) {
    check(b.kind==='photo'?b.pics.length:b.problem.trim() && b.advice.trim(),'请补全第 '+(i+1)+' 组的照片或问题建议');
    for(const pic of b.pics){
      known(pic,{url:'',w:0,h:0});
      total+=pic.url.length;
      check(total < 110*1024*1024,'图片过大，请压缩后重试');
    }
  }
  const m=letterModel(d);
  check(m.subject && m.to && m.body.length && m.org.trim() && m.stem,'请填写主题、主送、正文、公司与编号前缀');
  return {d,m};
}
const letterTools={roomKey,pastedRows,clean,dateOK,one,lines,prepare,validateDraft,defaults,today,letterModel,esc,col,levels,isHeading,picDimensions};
if(typeof module!=='undefined')module.exports=letterTools;

// A notice is project-specific. Do not infer an inspection result, deadline, service or liability.
const rectification=(()=>{
 const {one,clean,lines,dateOK}=typeof module!=='undefined'?require('./letter.js'):letterTools;
 const kind='整改通知书',titles=['装修整改通知书','装修渗漏整改通知书','装修违规整改温馨提示',kind,'整改告知书'];
 // Known titles are reusable. A title with a unit or other private text is not.
 const advisory='整改告知书';
 const defaults=title=>title===advisory?
  {to:'业主及装修施工负责人',closing:'特此告知。',receipt:'both'}:
  {to:'业主/房屋使用人',closing:'特此通知。',receipt:'single'};
 function chooseTitle(d,title){
  const before=defaults(d.title),after=defaults(title);
  if(titles.includes(d.title)&&d.rect.mode==='fields'&&!d.rect.room&&!d.rect.serial&&!d.number&&!d.body&&!d.marks){
   if(d.to===before.to)d.to=after.to;
   if(d.closing===before.closing)d.closing=after.closing;
   if(d.rect.receipt===before.receipt)d.rect.receipt=after.receipt;
  }
  d.title=title;
 }
 // Editable observations, requests and follow-up. No default finding of fault or deadline.
 const cases=[
  ["结构与外观","墙体开槽或打孔","墙面可见开槽或钻孔痕迹，墙体性质及影响范围待核实。","请暂停该部位开槽、钻孔及封闭作业，核对原设计图纸。涉及结构的，请由具备相应资质的专业单位评估，并按确认的方案处理。","请提供部位照片、图纸核对结果及适用的处理记录，封闭前联系复查。"],
  ["结构与外观","拆改墙体或门洞","墙体或门洞有拆改痕迹，是否与设计及报备范围一致尚需核对。","请暂停相关拆改并保留现场，提交原设计图及拟调整方案。涉及结构变动的，请取得相应专业意见并按核定方案处理。","请提供处理前后对照照片及相关方案，约定现场复查时间。"],
  ["结构与外观","入户门移位或改变开启方向","入户门安装位置或开启方向有变化，需核对公共通行及相邻住户使用情况。","请核对原设计门位和开启方向，暂停扩大改动。对确认不符合要求的部位，请按核定方案恢复或调整，确保不影响公共通行。","请提供门位及开启状态照片，预约现场核对门扇开启范围和相邻通道。"],
  ["结构与外观","飘窗及企口拆改","飘窗或外墙连接部位可见拆改痕迹，相关防水及结构情况待核对。","请暂停该部位拆改及封闭，核对原设计及允许施工范围，按专业确认的方案修复受影响部位。","请保留隐蔽前照片和修复记录，覆盖前联系复查。"],
  ["结构与外观","封窗样式或外立面改动","现场窗框样式、颜色或开启方式与项目统一样式的一致性需核对。","请暂缓后续安装，提供拟用型材、颜色、玻璃、五金和开启方式资料，按本项目确认的范围和样式调整。","请提供样式确认资料和整改后外观照片，联系复核。"],
  ["结构与外观","空调外机超出设备平台","空调室外机或支架伸出设备平台边界，需核对设计机位。","请联系专业安装单位核对原设计机位，按确认的安装范围调整外机和支架，并核查冷凝水排放。","请提供机位、支架及排水走向照片，预约复查。"],
  ["防水与管线","装修用水或疑似渗漏","施工区域存在积水或相邻部位可见水迹，水源和影响范围尚待查明。","请先暂停该区域大量用水，清理积水并做好相邻区域保护，配合查明原因后按确认的方案处理。","请提供排查和处理记录，约定上下层相关点位的复查时间。"],
  ["防水与管线","防水层受损或试验待核","厨卫或阳台防水部位可见拆改，防水恢复及检查情况需核实。","请在覆盖前核对原防水设计，按适用要求恢复受影响部位并完成相应试验。","请留存施工过程、试验和相邻部位检查记录，预约隐蔽前复查。"],
  ["防水与管线","排水立管或检修口遮挡","排水立管、存水弯或检查口被包封，现场检修空间需核实。","请按原设计和检修需要调整封板，保留可正常操作的检修口，勿遮挡公共管道。","请提供调整后照片，现场核对检修口能否正常开启和使用。"],
  ["防水与管线","管道改接或排水异常","现场管线接口或排水走向有变化，接入位置和排水情况需核对。","请暂停相关接驳和隐蔽作业，核对原设计及现状管线，由专业人员按确认的方案调整。","请提供管线走向、接驳部位照片及适用的检查记录。"],
  ["公共区域","占用楼道或消防通道","公共通道内放置材料或个人物品，影响通行。","请清走占道物品，恢复通行，保持疏散通道、安全出口和消防设施前方畅通。","请反馈清理后的现场照片，并联系管家现场核查。"],
  ["公共区域","装修垃圾未按要求清运","装修废料堆放在约定区域以外，现场尚有散落物。","请将废料分类装袋，按项目约定的路线、地点和时间清运，清理沿途遗撒。","请提供清运完成后的照片，联系核查堆放点及运输通道。"],
  ["公共区域","电梯或公共区域保护不足","施工材料搬运路径及电梯轿厢的防护措施不完整。","请在继续搬运前按项目要求补齐防护，清理遗撒物，对已有损伤请配合共同记录和核查。","请提供防护照片，搬运前联系管家核对。"],
  ["公共区域","公共设施受损待核","公共区域设施出现破损，具体成因及责任尚待核实。","请保护现场，避免扩大影响，配合核对现场记录。处理范围及恢复方式以共同核查结果为准。","请提供相关作业记录，安排现场核实并记录处理结果。"],
  ["施工管理","施工内容与报备不一致","现场作业内容与已提交的装修资料存在差异，涉及范围需进一步核对。","请暂停存在差异的工序，补充实际施工范围、图纸和负责人信息，按本项目要求办理变更手续。","请提供更新后的资料及现场对照照片，联系核对后续安排。"],
  ["施工管理","非约定时段施工或噪声扰民","收到装修作业噪声反馈，具体作业时段及声源待核。","请核对本项目施工时段，停止时段外的噪声作业，并向施工人员交代允许的作业时间。","请反馈调整后的施工安排和现场负责人联系方式，便于后续巡查。"],
  ["施工管理","临时用电布置不规范","施工现场临时线路敷设及用电防护情况需进一步核实。","请暂停使用存在疑问的临时用电设施，由具备相应资格的人员检查处理，确认符合要求后再使用。","请提供检查处理记录和现场照片，并联系复查。"],
  ["施工管理","动火作业手续或防护待核","现场涉及动火作业，相关手续和现场防护措施尚待核对。","请暂停相关作业，按项目管理要求核对作业手续、人员资格和现场防护措施，落实后再安排施工。","请提供适用的作业资料及防护记录，作业前联系现场核查。"]
 ].map(([category,label,fact,action,review])=>({category,label,fact,action,review}));
 function draftCase(index,position){
  const c=cases[index];if(!c)return;
  const location=one(position),prefix=location?location+'：':'';
  return {body:prefix+c.fact,actions:prefix+c.action,review:prefix+c.review,
   message:'业主您好！关于'+(location?location+'的':'')+'“'+c.label+'”事项，想请您和施工负责人一起核对一下。'+c.fact+'\n'+c.action+'\n'+c.review+'如有疑问，请随时联系管家。感谢您的理解与配合！',
   revisit:'业主您好！想跟您确认一下'+(location?location+'的':'')+'“'+c.label+'”事项目前的处理进度。'+c.review+'如果还在处理中，麻烦告知预计完成时间，方便我们跟进。谢谢！'};
 }
 const schema={room:40,serial:8,phone:40,basis:3000,actions:10000,reply:250,due:250,review:3000,late:1600,service:1600,handDate:42,caseName:80,position:50,tone:10,message:5000,revisit:5000};
 const extra=['basis','actions','reply','due','review','late','service'];
 const blank=()=>({room:'',serial:'',phone:'',basis:'',actions:'',reply:'',due:'',review:'',late:'',service:'',
  caseName:'',position:'',tone:'message',message:'',revisit:'',handDate:'______年____月____日',seal:true,receipt:'single',log:false,mode:'fields'});
 const isTitle=s=>s.length<=120&&/整改(?:通知书|告知书|温馨提示)(?:[（(][^）)]{1,70}[）)])?$/.test(one(s));
 const check=(ok,why)=>{if(!ok)throw Error(why)};
 function normalize(d,strict){
  const r=blank(),v=d.rect;
  check(v&&typeof v==='object'&&!Array.isArray(v),'整改字段不完整。');
  for(const key of Object.keys(v)){
   check(Object.prototype.hasOwnProperty.call(r,key),'未知整改字段 '+key);
   r[key]=v[key];
  }
  for(const [k,n] of Object.entries(schema)){
   check(typeof r[k]==='string'&&r[k].length<=n,'整改栏位超出范围 '+k);
   r[k]=clean(r[k]);
   if(!['basis','actions','review','late','service','message','revisit'].includes(k))check(!r[k].includes('\n'),'请使用单行内容 '+k);
  }
  check(['message','revisit'].includes(r.tone)&&(!r.caseName||cases.some(c=>c.label===r.caseName)),'请核对整改话术类型。');
  check(typeof r.seal==='boolean'&&typeof r.log==='boolean'&&['single','contact','both','none'].includes(r.receipt)&&
   ['fields','whole'].includes(r.mode),'请核对整改通知书选项。');
  check(/^\d{0,8}$/.test(r.serial),'请用数字填写流水号，或改填完整编号。');
  check(!r.handDate||/^[\d_年月日 年　.-]+$/.test(r.handDate),'请核对手写日期留空线。');
  check(d.layout==='plain'&&!d.masthead&&!d.scope&&!d.period,'整改通知书请使用专用普通版式，将范围和时间填入整改栏。');
  check(r.mode==='fields'||!extra.some(k=>one(r[k])),'分项栏尚有文字，请先保留内容再改为整篇。');
  if(strict){
   check(d.body.trim(),'请填写现场情况或完整正文。');
   if(r.mode==='fields'){
    check(r.actions.trim(),'请填写具体整改要求。');
    check(r.due.trim(),'请明确完成时限或填写另行确定的安排。');
   }
  }
  return r;
 }
 function unit(s){
  const t=one(s),match=/^(\d+)\s*[-－~～栋幢#号楼]+\s*(\d+)室?$/.exec(t);
  return match?{title:match[1]+'-'+match[2]+'室',address:match[1]+'栋'+match[2]+'室'}:{title:t,address:t};
 }
 function label(d){
  const t=one(d.title),room=unit(d.rect.room);
  return t+(room.title?'（'+room.title+'）':'');
 }
 function number(d){
  const no=one(d.number).replace(/^编号\s*[:：]\s*/,'');
  if(no)return no;
  const stamp=d.showDate?d.date:d.rect.handDate;
  const y=(stamp.match(/\d{4}/)||['____'])[0];
  const issuer=one(d.issuer)||'____________';
  return '【'+issuer+'】整字〔'+y+'〕第'+(d.rect.serial?d.rect.serial.padStart(4,'0'):'____')+'号';
 }
 function sections(d){
  const r=d.rect;
  if(r.mode==='whole')return [['','body',d.body]];
  const due=[one(r.reply)&&'反馈时限：'+one(r.reply),one(r.due)&&'完成时限：'+one(r.due)].filter(Boolean).join('\n');
  return [['现场情况','body',d.body],['依据与风险说明','basis',r.basis],['整改要求','actions',r.actions],
   ['整改时限','due',due],['资料提交与复查','review',r.review],['逾期处理','late',r.late],['送达说明','service',r.service]]
   .filter(([,,v])=>v.trim());
 }
 function receipt(r){
  const date='______年____月____日',rows=[];
  if(r.receipt!=='none'){
   if(r.receipt==='both'){
    rows.push('业主 / 使用人签收：____________　日期：'+date,'施工方负责人签收：____________　日期：'+date);
   }else{
    rows.push('受送达人签字：____________　签收日期：'+date);
    if(r.receipt==='contact')rows.push('联系电话：________________________');
   }
  }
  if(r.log)rows.push('送达时间：'+date+'____时____分　经办人：________',
   '送达方式及现场情况：____________________________________');
  return rows;
 }
 function notes(raw){
  const a=lines(raw),s=a.join('\n'),out=[];
  if(/拒(?:绝)?(?:签|接收)[^\n。]{0,65}(?:视为|默认|等同)|发至[^\n。]{0,25}群[^\n。]{0,15}生效/.test(s))
   out.push('文中涉及拒签、送达或生效的判断，请核对依据。签收栏不预填处理结果。');
  if(a.filter(x=>/^(?:受送达人|业主)[^：:]{0,22}签(?:字|收|名)\s*[:：]/.test(x)).length>1)
   out.push('原稿有多处签收区。套用模板将合并重复的空白栏，已填写的签字请用原稿编辑。');
  if(!a.some(x=>/^(?:编号[：:])?.*整字.*第\s*\d+\s*号/.test(x)))out.push('编号未填写或采用其他格式，请核对发文台账。');
  return out;
 }
 const serialKey=raw=>{
  const no=lines(raw).find(x=>/^编号\s*[:：]/.test(x))||'';
  if(!/第\s*\d+\s*号/.test(no))return '';
  return no.replace(/^编号\s*[:：]/,'').replace(/[\s【】]/g,'');
 };
 // Only consume empty form lines that we can reproduce. Never discard a filled receipt.
 function parse(raw,d){
  const a=lines(raw);
  check(a.length>=3,'请至少粘贴标题、主送对象和正文。');
  const r=d.rect;
  d.title=a.shift().replace(/^#\s+/,'');
  const split=d.title.match(/^(.+?)[（(](\d+[-－~～]\d+室?)[）)]$/);
  if(split){d.title=split[1];r.room=split[2]}
  d.number=/^编号\s*[：:]/.test(a[0])?a.shift().replace(/^编号\s*[：:]\s*/,''):'';
  check(/^致\s*[:：]/.test(a[0]),'请核对“致：”一栏。无法可靠识别时请保留原稿编辑。');
  d.to=a.shift().replace(/^致\s*[:：]\s*/,'');
  if(r.room){
   const {address,title}=unit(r.room),prefix=[address,title].find(t=>d.to.startsWith(t));
   check(prefix,'标题与主送栏房号不同，请在原稿中核对。');
   d.to=d.to.slice(prefix.length).trim();
  }
  if(/^联系电话\s*[:：]/.test(a[0]))r.phone=a.shift().replace(/^联系电话\s*[:：]\s*/,'');
  const cut=a.findIndex((s,i)=>/^.*(?:服务中心|物业|公司|管理处|项目部|办公室|服务处|中心|工作组|委员会)(?:[（(](?:物业服务中心)?盖章[）)])?$/.test(s)&&
    /^(?:联系电话[：:]|[_\d ]+年|受送达人签字[：:]|业主.*签[字收][：:])/.test(a[i+1]||''));
  check(cut>0,'未找到独立署名、日期和签收区，请使用原稿编辑，或补齐后再套用。');
  const tail=a.splice(cut),sign=tail.shift();
  r.seal=/[（(](?:物业服务中心)?盖章[）)]$/.test(sign);
  d.issuer=sign.replace(/[（(](?:物业服务中心)?盖章[）)]$/,'');
  if(/^联系电话\s*[：:]/.test(tail[0]))d.contact=tail.shift().replace(/^联系电话\s*[：:]\s*/,'');
  d.showDate=false;d.date='';r.handDate='';
  if(/^[_\d ]+年[_\d ]+月[_\d ]+日$/.test(tail[0])){
   const label=tail.shift(),match=label.replace(/[_\s]/g,'').match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
   if(match){
    d.date=[match[1],match[2].padStart(2,'0'),match[3].padStart(2,'0')].join('-');
    check(dateOK(d.date),'原稿落款日期无效，请核对。');d.showDate=true;
   }else r.handDate=label;
  }
  r.receipt='none';
  const protect='落款后有已签收内容或其他文字，请在原稿编辑中保留，避免丢失。';
  const log=receipt({...r,log:true});
  if(tail.length>=2&&tail.slice(-2).join('\n')===log.join('\n')){r.log=true;tail.splice(-2)}
  const duo=receipt({...r,receipt:'both',log:false});
  if(tail.join('\n')===duo.join('\n'))r.receipt='both';
  else if(tail.length){
   check(/^(?:受送达人|业主\s*[/／]\s*使用人)签字\s*[：:]\s*_+(?:\s*签收日期[：:]_*年_*月_*日)?$/.test(tail.shift()),protect);
   r.receipt='single';
   if(/^联系电话[：:]\s*_+$/.test(tail[0])){r.receipt='contact';tail.shift()}
   if(/^签收日期[：:]\s*_+年_+月_+日$/.test(tail[0]))tail.shift();
   check(!tail.length,protect);
  }
  if(a.length>3&&/^物业服务中心（盖章）[：:]\s*_+$/.test(a[a.length-3])&&/^业主\s*[/／]\s*施工方签收[：:]\s*_+$/.test(a[a.length-2])&&/^签收日期[：:]\s*_+年_+月_+日$/.test(a[a.length-1])){
   r.receipt='both';a.splice(-3);
  }
  check(!a.some(s=>/^(?:受送达人|业主)[^：:]{0,24}签(?:字|收|名)[：:]/.test(s)),protect);
  d.closing=/^特此(?:通知|告知)[。！!]?$/u.test(a[a.length-1])?a.pop():'';
  r.mode='whole';d.body=a.join('\n');
  check(d.body.trim(),'未识别到完整正文。');
  return d;
 }
 return {kind,titles,advisory,defaults,chooseTitle,cases,draftCase,blank,schema,extra,normalize,unit,isTitle,label,number,sections,receipt,parse,notes,serialKey};
})();
if(typeof module!=='undefined')module.exports=rectification;

// Narrative engineering log. Only the denominators and verified close-outs entered by the user count.
// Pasted reports keep their own summary until the user elects to recalculate or changes its inputs.
const maintenance=(()=>{
 const {clean,lines,one,dateOK}=typeof module!=='undefined'?require('./letter.js'):letterTools;
 const kind='工程维改工作报告',headings=['一、总体概况','二、各批次整改进度汇报','三、需重点协调及督办事项'];
 const sequence=['一','二','三','四','五','六','七','八','九','十','十一','十二'];
 const area=(name='')=>({name,range:'',total:'',closed:'',progress:''});
 const blank=()=>({project:'',areas:['一期','二期','公区及地下室'].map(area),source:'',keepSource:false,precision:'1'});
 const check=(ok,err)=>{if(!ok)throw Error(err)};
 const isTitle=s=>one(s).endsWith(kind);
 const count=s=>/^(?:0|[1-9]\d{0,7})$/.test(s);
 function ratio(a,b,places){
  if(!a||b<0||b>a)return '—';
  const factor=10**places;
  return (Math.floor((b*100*factor+a/2)/a)/factor).toFixed(places)+'%';
 }
 function parseSummary(raw){
  const [line='',...parts]=lines(raw);
  const found=/^截至(\d{4})年(\d{1,2})月(\d{1,2})日，(.{1,80})项目存量工程缺陷台账累计(\d{1,10})项，已完成整改闭环销项(\d{1,10})项，整体缺陷整改闭环率(\d{1,3}(?:\.\d{1,2})?%|—)。各板块具体情况如下：$/.exec(line);
  if(!found||!parts.length||parts.length>12)return null;
  const [,y,m,d,project,total,closed,rate]=found,areas=[];
  for(const s of parts){
   const match=/^(.{1,32})：累计(\d{1,8})项，完成整改闭环销项(\d{1,8})项，整改闭环率(\d{1,3}(?:\.\d{1,2})?%|—)[；。]$/.exec(s);
   if(!match)return null;
   const [,name,total,closed,rate]=match;
   areas.push({name,total,closed,rate});
  }
  return {date:[y,m.padStart(2,'0'),d.padStart(2,'0')].join('-'),project,total,closed,rate,areas};
 }
 function stats(job,date){
  let total=0,closed=0,valid=true;
  const rates=job.areas.map(g=>{
   if(!count(g.total)||!count(g.closed)||+g.closed>+g.total){valid=false;return '—'}
   total+=+g.total;closed+=+g.closed;
   return ratio(+g.total,+g.closed,+job.precision);
  });
  const rate=valid?ratio(total,closed,+job.precision):'—';
  const old=job.source?parseSummary(job.source):null,notes=[];
  const matching=!!(valid&&old&&date===old.date&&old.project===one(job.project)&&old.areas.length===job.areas.length&&
   old.areas.every((a,i)=>['name','total','closed'].every(k=>a[k]===one(job.areas[i][k]))));
  if(matching){
   if(+old.total!==total||+old.closed!==closed)notes.push('原稿汇总与分项合计不一致，请核对累计和销项数。');
   const compare=(key,total,closed,rate)=>{
    const decimal=rate.match(/\.(\d+)%$/),calc=ratio(+total,+closed,decimal?decimal[1].length:0);
    if(calc!==rate)notes.push(key+'原稿为 '+rate+'，按相同小数位四舍五入为 '+calc+'。');
   };
   compare('整体闭环率',old.total,old.closed,old.rate);
   old.areas.forEach(a=>compare(a.name+'闭环率',a.total,a.closed,a.rate));
  }
  return {total,closed,rate,rates,valid,matching,notes};
 }
 function normalize(d,strict){
  const v=d.job,base=blank();
  check(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>Object.prototype.hasOwnProperty.call(base,k)),'维改报告字段无效。');
  const j={...base,...v};
  const line=(s,n)=>typeof s==='string'&&s.length<=n&&!/[\n\r]/.test(s);
  check(line(j.project,80)&&typeof j.keepSource==='boolean'&&['1','2'].includes(j.precision),'请核对项目和比例位数。');
  check(typeof j.source==='string'&&j.source.length<=3000&&(!j.source||parseSummary(j.source)),'原稿汇总结构不完整。');
  check(Array.isArray(j.areas)&&j.areas.length>0&&j.areas.length<=sequence.length,'请设置 1 至 12 个板块。');
  const names=new Set(),shape=area();
  let length=d.body.length;
  j.areas=j.areas.map((a,i)=>{
   const n='第 '+(i+1)+' 个板块';
   check(a&&Object.keys(a).every(k=>Object.prototype.hasOwnProperty.call(shape,k)),'请检查'+n+'的字段。');
   const g={...shape,...a};
   check(line(g.name,32)&&line(g.range,60)&&line(g.total,8)&&line(g.closed,8)&&typeof g.progress==='string'&&g.progress.length<=20000,'请核对'+n+'的文字长度和数量。');
   g.name=one(g.name);g.range=one(g.range);g.progress=clean(g.progress);
   length+=g.progress.length;
   if(strict){
    check(g.name&&!/[：:]/.test(g.name)&&!names.has(g.name),n+'名称缺失、重名或包含冒号。');
    check(count(g.total)&&count(g.closed),n+'请填写累计数和已闭环数，使用非负整数。');
    check(+g.closed<=+g.total,n+'已闭环数不能大于累计数。');
    check(g.progress.trim(),n+'请补充本期进度，或按实际情况说明无新增进展。');
    names.add(g.name);
   }
   return g;
  });
  check(length<=50000,'各板块进度和督办事项合计不得超过 5 万字。');
  check(d.layout==='report'&&!d.masthead&&!d.to&&!d.scope&&!d.period&&!d.number,'请使用维改报告专用版式及统计日期。');
  if(strict){
   check(dateOK(d.date),'请填写有效统计截止日。');
   check(j.project.trim(),'请填写项目名称。');
   check(d.body.trim(),'请填写本期需重点协调及督办事项。');
  }
  if(j.keepSource&&!stats(j,d.date).matching)j.keepSource=false;
  return j;
 }
 function summary(d,cnDate){
  const j=d.job,s=stats(j,d.date);
  if(j.keepSource&&s.matching)return lines(j.source);
  const linesOut=['截至'+(cnDate(d.date)||'____年__月__日')+'，'+(one(j.project)||'____')+'项目存量工程缺陷台账累计'+
   (s.valid?s.total:'____')+'项，已完成整改闭环销项'+(s.valid?s.closed:'____')+'项，整体缺陷整改闭环率'+s.rate+'。各板块具体情况如下：'];
  j.areas.forEach((a,i)=>linesOut.push((a.name||'____')+'：累计'+(a.total||'____')+'项，完成整改闭环销项'+(a.closed||'____')+
   '项，整改闭环率'+s.rates[i]+(i===j.areas.length-1?'。':'；')));
  return linesOut;
 }
 function parse(raw,d){
  const a=lines(raw),err='维改报告结构不完整。请保留原稿编辑，或核对总体概况、各批次进度和督办事项。';
  d.title=a.shift().replace(/^#\s+/,'');
  check(isTitle(d.title)&&a.shift()===headings[0],err);
  const pos=a.indexOf(headings[1]);check(pos>=2,err);
  const source=a.splice(0,pos).join('\n'),old=parseSummary(source);
  check(old&&dateOK(old.date),err);
  a.shift();d.date=old.date;
  const j=d.job;j.project=old.project;j.keepSource=true;j.source=source;
  j.areas=old.areas.map(({name,total,closed},i)=>{
   const head=a.shift()||'',label='（'+sequence[i]+'）'+name;
   check(head.startsWith(label),err);
   const suffix=head.slice(label.length);
   check(!suffix||/^（.*）$/.test(suffix),err);
   const stop=i===old.areas.length-1?headings[2]:'（'+sequence[i+1]+'）'+old.areas[i+1].name;
   const next=a.findIndex(s=>s.startsWith(stop));check(next>0,err);
   return {name,range:suffix.slice(1,-1),total,closed,progress:readItems(a.splice(0,next))};
  });
  check(a.shift()===headings[2]&&a.length,err);
  d.body=readItems(a);
  return d;
 }
 // Keep secondary labels and continuations, and start a fresh automatic list for each batch.
 function readItems(items){
  let n=1;
  return items.map(s=>{
   const p=/^(\d{1,3})[.．、](?!\d)\s*/.exec(s);
   if(p&&+p[1]===n){n++;return s.slice(p[0].length)}
   return n>1?'> '+s:s;
  }).join('\n');
 }
 function write(d,{text,heading,cnDate,size,line,indent}){
  const h=(i,field)=>heading(headings[i],field,{indent,before:i?60:0,after:0});
  const addItems=(raw,id,field)=>{
   let n=0,search=0;
   for(const s of lines(raw)){
    const at=raw.indexOf(s,search);search=at+s.length;
    const sub=s.startsWith('> '),value=sub?s.slice(2):s.replace(new RegExp('^'+(n+1)+'[.．、](?![0-9])\\s*'),'');
    const list=sub?null:{id,n:++n};
    text(value,field,{list,strong:!sub,left:Math.round(3*size*20),offset:at+s.length-value.length});
   }
  };
  text(one(d.title),'title',{role:'title',font:'宋体',bold:true,size:14,line:Math.max(line,420),align:'center',after:line,keep:true,together:true});
  h(0,'date');summary(d,cnDate).forEach((s,i)=>text(s,i?'area'+(i-1):'date',{indent:i?1.5:indent,keep:!i}));
  h(1,'area0');
  d.job.areas.forEach((a,i)=>{
   heading('（'+sequence[i]+'）'+a.name+(a.range?'（'+a.range+'）':''),'area'+i,{role:'subheading',indent:1.5,before:0,after:0});
   addItems(a.progress,i+1,'progress'+i);
  });
  h(2,'body');addItems(d.body,d.job.areas.length+1,'body');
 }
 function dateWarning(filename,date){
  const found=filename.match(/(?:^|\D)((?:19|20)\d{2})[.\-/]?(\d{1,2})[.\-/]?(\d{1,2})(?!\d)/);
  const day=found&&[found[1],found[2].padStart(2,'0'),found[3].padStart(2,'0')].join('-');
  return day&&dateOK(day)&&day!==date?'文件名日期 '+day+' 与统计截止日 '+date+' 不同，请以台账核对。':'';
 }
 function notes(raw,filename=''){
  try{
   const {job,date}=parse(raw,{job:blank()});
   const notes=stats(job,date).notes,warning=dateWarning(filename,date);
   if(warning)notes.unshift(warning);
   return notes;
  }catch(_){return ['无法完整识别维改报告分项，请使用原稿编辑核对。']}
 }
 return {kind,headings,area,blank,normalize,stats,parse,summary,write,notes,dateWarning,isTitle};
})();
if(typeof module!=='undefined')module.exports=maintenance;

// Enterprise requests use an independent running header, not the red agency masthead.
const projectRequest=(()=>{
 const {clean,one,lines,dateOK}=typeof module!=='undefined'?require('./letter.js'):letterTools;
 const kind='项目请示';
 const presets={
  '其他事项':['','说明拟办理的事项、方案和理由。','列明涉及的费用、办理条件和时间安排。'],
  '固定资产采购':['采购固定资产的请示','说明使用场景、拟购资产名称、数量与采购方式。','列明采购金额、交付地点、验收和质保条件。'],
  '定制物料采购':['项目定制物料采购的请示','说明物料用途、主要品类、数量和拟选供应商。','列明含税价、税率、付款条件、交付与质保安排。'],
  '消杀服务合同':['四害消杀服务合同的请示','说明服务需求、拟选单位及服务区域。','列明服务期、频次、分期单价、总价、验收及结算方式。'],
  '物业责任险':['购买物业责任险的请示','说明拟投保项目、投保原因、保险产品与拟选承保单位。','分别列明保险期限、保障范围、赔偿限额、免赔条件与保费。'],
  '标识标牌制作':['物料标识标牌制作合同的请示','说明导视、标牌或物料的用途、制作与安装范围。','区分报价、议价结果与结算依据，说明开票、验收、付款和质保条件。'],
  '保安服务外包':['保安服务外包的合同请示','说明外包需求、拟选服务商与岗位职责。','列明合同期限、分期人数和月费、总价、考核与付款条件。']
 };
 const blank=()=>({project:'',category:'其他事项',paper:'original',year:'',serial:'',center:'',terms:'',decision:''});
 const isTitle=s=>/^.{1,178}请示$/.test(one(s));
 function title(q){
  const project=one(q.project),suffix=presets[q.category]?.[0];
  if(!project||!suffix)return '';
  return '关于'+project+(project.endsWith('项目')?suffix.replace(/^项目/,''):suffix);
 }
 const center=q=>one(q.center)||(one(q.project)?one(q.project)+'客户服务中心':'');
 const number=d=>one(d.number)||one(d.dept)+(one(d.request.project)||'________')+'['+
  (d.request.year||d.date.slice(0,4)||'____')+']'+(d.request.serial?d.request.serial.padStart(3,'0'):'___')+'号';
 function cells(s){
  let width=0;
  for(const c of s)width+=c.codePointAt(0)<128?0.5:1;
  return width;
 }
 function check(test,why){if(!test)throw Error(why)}
 function normalize(d,strict){
  const src=d.request,base=blank();
  check(src&&typeof src==='object'&&!Array.isArray(src)&&Object.keys(src).every(k=>Object.prototype.hasOwnProperty.call(base,k)),'项目请示字段无效。');
  const q={...base,...src};
  for(const [k,max] of Object.entries({project:48,center:80,terms:30000,decision:8000,category:18,paper:8,year:4,serial:3})){
   check(typeof q[k]==='string'&&q[k].length<=max,'请核对项目请示的文字长度。');
   q[k]=clean(q[k]);
   if(k!=='terms'&&k!=='decision')check(!q[k].includes('\n'),'项目名称、文号和落款需使用单行文字。');
  }
  check(Object.prototype.hasOwnProperty.call(presets,q.category)&&['original','a4'].includes(q.paper),'请选择有效的请示类别和纸型。');
  check(/^\d{0,3}$/.test(q.serial)&&/^\d{0,4}$/.test(q.year),'请使用数字填写年份和流水号。');
  check(d.layout==='plain'&&d.standard==='company'&&!d.masthead&&!d.scope&&!d.period&&!d.rows.length&&!d.afterTable,'请使用项目请示专用版式。');
  check(d.body.length+q.terms.length+q.decision.length<=50000,'请示正文各栏合计不得超过 5 万字。');
  if(strict){
   check(q.project.trim(),'请填写项目简称。');
   check(d.dept.trim()||d.number.trim(),'请填写分公司或自定文号。');
   check(d.number.trim()||!q.year||/^(?:19|[2-9]\d)\d{2}$/.test(q.year),'请填写完整的四位文号年份，或留空跟随日期。');
   check(d.number.trim()||q.year||dateOK(d.date),'请设置文号年份或日期。');
   check(q.decision.trim(),'请写明本次申请领导决定的事项。');
  }
  return q;
 }
 function style(d){
  const orig=d.request.paper==='original',sheet=10320,w=orig?sheet:11906,h=orig?12940:16838;
  // Center the original text area on both paper sizes.
  const width=sheet-2*850,l=(w-width)/2,t=orig?1360:1750,b=orig?567:1320;
  const footer=d.pageStyle==='none'?0:orig?300:640;
  const geo={w,h,l,r:l,width,t,b,printTop:t,header:orig?430:820,footer,safeBottom:b,original:orig};
  return {geo,size:12,line:orig?450:468,indent:2,family:'仿宋_GB2312'};
 }
 function header(d,g){
  const code=number(d),space=g.width/20-(d.branding?123:8);
  const pt=Math.min(15.5,Math.floor(2*space/Math.max(cells(code),1))/2);
  return {branding:d.branding,code,pt:Math.max(10.5,pt),wide:pt<10.5};
 }
 function write(d,{text,items,g,line,cnDate}){
  const q=d.request,body=[['body',d.body],['terms',q.terms],['decision',q.decision]];
  const sign=[one(d.issuer),one(d.dept),center(q),d.showDate?cnDate(d.date):''].filter(Boolean);
  const width=Math.min(g.width,Math.max(4380,Math.ceil(Math.max(0,...sign.map(cells))*252)+36));
  const label=one(d.title),recipient=one(d.to).replace(/[：:]+$/,'');
  const long=body.reduce((n,[,s])=>n+cells(s),0)>380&&g.original;
  text(label,'title',{role:'title',size:14,bold:true,align:'center',line:436,tracking:-10,after:long?30:480,keep:true,together:true});
  if(recipient)text(recipient+'：','to',{align:'left',line,tracking:12,keep:true,together:true});
  function para(s,field,offset,opts={}){
   // Some readers drop the final punctuation when justifying a line on A4.
   text(s,field,{align:g.original?'both':'left',indent:2,tracking:10,before:88,offset,...opts});
  }
  let last='';
  for(const [field,raw] of body){
   let at=0;
   for(const s of lines(raw)){
    const index=raw.indexOf(s,at);at=index+s.length;last=s;
    para(s,field,index);
   }
  }
  if(items.length&&items[items.length-1].field==='decision')items[items.length-1].keep=true;
  if(one(d.closing)&&last!==one(d.closing))para(one(d.closing),'closing',null,{keep:true,together:true});
  const list=lines(d.attachments);
  list.forEach((s,i)=>para((i?'':'附件：')+(list.length>1?(i+1)+'、':'')+s.replace(/^附件[：:]\s*/,''),'attachments',null,{keep:i===list.length-1}));
  if(one(d.contact))para('联系方式：'+one(d.contact),'contact',null,{keep:true});
  // Use one centered paragraph and line breaks. Manual first-line indents drift when the project or date changes.
  if(sign.length){
   const height=items.reduce((sum,p)=>{
    const cap=g.width/(p.size*20+(p.tracking||0));
    return sum+p.before+p.after+p.line*Math.ceil((cells(p.text)+p.indent)/cap);
   },0);
   const free=g.h-g.printTop-g.safeBottom-height-550*sign.length;
   const gap=Math.max(0,Math.min(g.original?2800:3440,free-560));
   text(sign.join('\n'),'issuer',{role:'signature',align:'center',left:g.width-width,line:550,tracking:12,before:gap,together:true});
  }
 }
 function splitNumber(code,dept,project){
  const prefix=dept+project;
  if(!code.startsWith(prefix))return null;
  return /^\[(\d{4}|____)\](\d{3}|___)号$/.exec(code.slice(prefix.length));
 }
 const serialKey=s=>s.replace(/\s+/g,'').replace(/[【〔［]/g,'[').replace(/[】〕］]/g,']');
 function filenameWarning(name,code){
  const match=/公文[-_ ]*(\d{1,3})(?!\d)/.exec(name),seq=/\](\d{1,3})号$/.exec(serialKey(code));
  return match&&seq&&+match[1]!==+seq[1]?'文件名序号与请示页眉文号不一致，请核对登记。':'';
 }
 function notes(d,filename=''){
  const no=number(d),warning=filenameWarning(filename,no),all=[d.body,d.request.terms,d.request.decision].join('\n');
  const year=/\[(\d{4})\]/.exec(serialKey(no));
  const issues=warning?[warning]:[];
  if(/_{3,}/.test(no))issues.push('文号留空，发文前请核对登记。');
  if(year&&d.date&&year[1]!==d.date.slice(0,4))issues.push('文号年份与落款年份不同，请核对。');
  if(/(该项|本项目|本合同|申请)\1/.test(all))issues.push('正文中有连续重复用词，请核对。');
  if((all.match(/[（(]/g)||[]).length!==(all.match(/[）)]/g)||[]).length)issues.push('正文中括号未成对，请核对。');
  if(/附件|附表/.test(all)||d.attachments.trim())issues.push('请另附对应文件，本稿只列附件名称。');
  if(d.request.project.trim()&&d.title.trim()&&!d.title.includes(one(d.request.project)))issues.push('标题未包含当前项目简称，请核对。');
  return issues;
 }
 function parse(raw,d,code=''){
  const a=lines(raw),q=d.request;
  if(/[\]〕】］][\d_]+号$/.test(a[0])&&!code)code=a.shift();
  d.title=(a.shift()||'').replace(/^#\s+/,'');
  check(isTitle(d.title)&&a.length>=6&&/[：:]$/.test(a[0]),'请核对请示标题、主送、正文、落款和日期，或保留原稿编辑。');
  d.to=a.shift().replace(/[：:]+$/,'');
  const day=/^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/.exec(a[a.length-1]);
  d.date='';d.showDate=!!day;
  if(day){
   d.date=day[1]+'-'+day[2].padStart(2,'0')+'-'+day[3].padStart(2,'0');a.pop();
   check(dateOK(d.date),'请先核对原稿中的落款日期。');
  }
  const prefix=one(code).match(/^(.+)[\[〔【［](?:\d{4}|____)[\]〕】］][\d_]+号$/)?.[1];
  const knownUnit=/(?:服务中心|管理处|项目部|办公室)$/.test(a[a.length-1])&&/(?:分公司|部门|公司|事业部)$/.test(a[a.length-2]);
  check(a.length>=5&&(knownUnit||prefix?.startsWith(a[a.length-2])),
   '未识别公司、分公司和项目落款，请保留原稿编辑或补齐落款后粘贴。');
  const unit=a.pop();d.dept=a.pop();d.issuer=a.pop();
  q.project=unit.replace(/(?:客户服务中心|服务中心|管理处|项目部|办公室)$/,'');
  if(prefix&&prefix.startsWith(d.dept)&&prefix.length>d.dept.length)q.project=prefix.slice(d.dept.length);
  if(center(q)!==unit)q.center=unit;
  const match=splitNumber(code,d.dept,q.project);
  if(match){
   q.year=match[1]==='____'?'':match[1];
   q.serial=match[2]==='___'?'':match[2];
  }else d.number=one(code);
  for(const key of Object.keys(presets)){
   if((presets[key][0]&&d.title.endsWith(presets[key][0]))||key!=='其他事项'&&d.title.includes(key)){q.category=key;break}
  }
  if(/^联系方式[：:]/.test(a[a.length-1]))d.contact=a.pop().replace(/^联系方式[：:]\s*/,'');
  const attach=a.findIndex(s=>/^附件[：:]/.test(s));
  if(attach>=0)d.attachments=a.splice(attach).map((s,i)=>s.replace(/^附件[：:]\s*/,'').replace(new RegExp('^'+(i+1)+'、'),'')).join('\n');
  d.closing=/^(?:妥否|以上妥否|以上请示|特此请示|请予批示|敬请批示)/.test(a[a.length-1])?a.pop():'';
  check(a.length>=2,'请保留请示缘由和具体请示事项，分别换行。');
  d.body=a.shift();q.decision=a.pop();q.terms=a.join('\n');
  return d;
 }
 return {kind,blank,presets,isTitle,title,center,number,normalize,style,header,write,parse,serialKey,filenameWarning,notes};
})();
if(typeof module!=='undefined')module.exports=projectRequest;

// One source of wording for the editable report, clipboard, Word and print preview.
// A blank string is unknown. In particular it must never enter an arithmetic sum as zero.
const dailyReport=(()=>{
 const {clean,one,dateOK,roomKey,pastedRows}=typeof module!=='undefined'&&module.exports?require('./letter.js'):letterTools;
 const kind='户内整改日报',suffix='户内整改进度汇报';
 const sections=[
  ['一、总体整改进度',{
   homes:'累计涉及户数',total:'累计问题',closed:'累计正式销项',open:'尚未销项',rate:'整体销项率',full:'整户销项',partial:'未整户销项'
  },'户内问题累计涉及{homes}户、{total}条，累计正式销项{closed}条，尚未销项{open}条，整体销项率{rate}。按户统计，已整户销项{full}户，未整户销项{partial}户。'],
  ['二、今日整改及复查',{
   added:'新增问题',returnedFirms:'返单单位',returned:'返单数量',checked:'现场复查',passed:'通过并销项',failed:'退回返修'
  },'今日新增问题{added}条，收到{returnedFirms}家施工单位返单，共{returned}条。物业现场复查{checked}条，其中通过并销项{passed}条，未通过退回返修{failed}条。'],
  ['三、未销项问题分布',{
   unassigned:'未安排整改',assigned:'已安排未返单',waiting:'已返单待复查',rework:'未通过待返修'
  },'尚未销项的事项中，未安排整改{unassigned}条，已安排但未返单{assigned}条，已返单待复查{waiting}条，复查未通过待返修{rework}条。按每条问题的当前状态统计，不重复计入。'],
  ['四、加急整改进度',{
   urgentHomes:'累计加急户数',urgentTotal:'累计加急问题',urgentClosed:'累计正式销项',urgentOpen:'尚未销项',urgentToday:'今日销项',affected:'仍受影响户数',urgentFull:'加急已整户销项',urgentPartial:'加急未整户销项',urgentRate:'加急销项率',urgentHomeRate:'加急销户率'
  },'加急整改涉及{urgentHomes}户、{urgentTotal}条，累计正式销项{urgentClosed}条，尚未销项{urgentOpen}条，其中今日销项{urgentToday}条。目前仍有{affected}户因整改影响收房、装修或入住。加急事项已计入总体数据，不另行累加。'],
  ['五、需地产协调的施工单位及原因',{},''],
  ['六、下一步安排',{plan:'计划跟进整改',planCheck:'计划现场复查'},
   '下一工作日计划跟进整改{plan}条、现场复查{planCheck}条。请施工单位负责人及地产专业工程师签字返单，物业按原点位复查，通过后销项，并向业主反馈进度。']
 ];
 const labels=Object.assign({},...sections.map(s=>s[1]));
 const summary='涉及户数：{homes}户；问题合计：{total}条。',due='需反馈时间：{dueMonth}月{dueDay}日{dueHour}时前。';
 const noFirms='今日无须地产协调。';
 const issue=()=>({label:'',count:''});
 const firm=()=>({name:'',range:'',issues:[issue(),issue()],homes:'',total:'',reason:'',request:'',dueMonth:'',dueDay:'',dueHour:''});
 const balances=[
  ['open','total','closed','sourceOpen','未销项条数'],
  ['partial','homes','full','sourcePartial','未整户销项户数'],
  ['urgentOpen','urgentTotal','urgentClosed','sourceUrgentOpen','加急未销项条数'],
  ['urgentPartial','urgentHomes','urgentFull','sourceUrgentPartial','加急未整户销项户数'],
  ['soldOpen','soldTotal','soldClosed','sourceSoldOpen','已售未销项条数'],
  ['unsoldOpen','unsoldTotal','unsoldClosed','sourceUnsoldOpen','未售未销项条数']
 ];
 const sales=['sold','unsold'];
 const salesNames=['已售房源','未售房源'];
 const salesInput=sales.flatMap(k=>[k+'Total',k+'Closed']);
 const ratios=[
  ['rate','total','closed','整体销项率'],
  ['urgentRate','urgentTotal','urgentClosed','加急销项率'],
  ['urgentHomeRate','urgentHomes','urgentFull','加急销户率'],
  ['soldRate','soldTotal','soldClosed','已售销项率'],
  ['unsoldRate','unsoldTotal','unsoldClosed','未售销项率']
 ];
 const derived=new Set([...ratios,...balances].map(([key])=>key));
 const bySales='总体按已售和未售合计。';
 const urgentProgress='加急销项率{urgentRate}。按加急户统计，已整户销项{urgentFull}户，未整户销项{urgentPartial}户，加急销户率{urgentHomeRate}。';
 const workTitle='各施工单位及工种销项情况（单位为条，不重复计入总体）';
 const rateText='累计{total}条，正式销项{closed}条，未销项{open}条，销项率{rate}。';
 const hasSales=q=>salesInput.some(k=>present(q[k]));
 const hasUrgent=q=>['urgentTotal','urgentClosed','urgentHomes','urgentFull'].some(k=>present(q[k]));
 const remaining=(total,closed)=>present(total)&&present(closed)&&+closed<=+total?String(+total- +closed):'';
 const tally=(total,closed)=>({total,closed,open:remaining(total,closed),rate:rate({total,closed})});
 const split=(q,prefix)=>tally(q[prefix+'Total'],q[prefix+'Closed']);
 function salesSum(q){
  if(!salesInput.every(k=>present(q[k])&&valid(k,String(q[k])))||sales.some(k=>+q[k+'Closed']>+q[k+'Total']))return null;
  const sum=tally(String(+q.soldTotal+ +q.unsoldTotal),String(+q.soldClosed+ +q.unsoldClosed));
  return valid('total',sum.total)?sum:null;
 }
 function workRate(raw={}){
  const row={company:'',trade:'',total:'',closed:''};
  check(raw&&typeof raw==='object'&&!Array.isArray(raw)&&Object.keys(raw).every(k=>Object.hasOwnProperty.call(row,k)),'单位工种包含无法识别的字段。');
  for(const k of Object.keys(row)){
   const n=k==='total'||k==='closed',v=raw[k]===undefined?'':raw[k];
   check(typeof v==='string'||(n&&Number.isFinite(v)),'单位工种的字段格式不正确。');
   const s=String(v).trim();
   if(n){
    check(valid(k,digits(s)),'各工种数量仅填非负整数，未知请留空。');
    row[k]=digits(s);
   }else{
    check(s.length<=limits[k]&&!/[：:｜|\r\n\t]/.test(s)&&!/^[_＿]+$/.test(s),'单位和工种请单行填写，不能仅填下划线或使用冒号、竖线。');
    row[k]=clean(s);
   }
  }
  return row;
 }
 function parseWork(raw){
  check(typeof raw==='string'&&raw.length<=50000,'请分批粘贴单位及工种。');
  const rows=[],limit='请粘贴 1 至 '+maxRows+' 行单位工种数据。';
  let first=true;
  for(const {row,at} of pastedRows(clean(raw))){
   const [company,trade,total,closed]=row;
   if(first){
    first=false;
    if(row.length===4&&/^(施工单位|单位)$/.test(company)&&trade==='工种'&&
       /^(累计问题|累计|总数|问题总数)(（条）)?$/.test(total)&&/^(累计正式销项|正式销项|已销项)(（条）)?$/.test(closed))continue;
   }
   check(rows.length<maxRows,limit);
   check(row.length===4&&company&&trade,'第 '+at+' 行需包含单位、工种、累计问题、正式销项四列，前两列必填。');
   // Preserve the single-line fields without folding a multi-line count into a number.
   try{rows.push(workRate({company:one(company),trade:one(trade),total,closed}))}
   catch(e){throw Error('第 '+at+' 行'+e.message)}
  }
  check(rows.length,limit);
  return rows;
 }
 // Subtotals use sums of the two counts. Never add contractor rows, urgent
 // counts or inspection events to the overall ledger.
 function workStats(rows){
  const companies=new Map(),notes=[];
  const id=s=>s.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
  for(const [i,r] of rows.entries()){
   const name=id(r.company),type=id(r.trade),label='单位工种第 '+(i+1)+' 行';
   if(!name||!type)notes.push(label+'请补全单位和工种。');
   if(present(r.total)&&present(r.closed)&&+r.closed>+r.total)notes.push(label+'销项超过该工种累计问题。');
   if(!name)continue;
   if(!companies.has(name))companies.set(name,{name:r.company,types:new Set(),rows:[],valid:true});
   const company=companies.get(name);
   if(type&&company.types.has(type)){
    notes.push(label+'同一单位的工种重复，请核对后合并，不重复计入小计。');
    company.valid=false;
   }
   if(!type||remaining(r.total,r.closed)==='')company.valid=false;
   company.types.add(type);company.rows.push(r);
  }
  const sums=[];
  for(const c of companies.values())if(c.valid&&c.rows.length>1){
   const sum=k=>String(c.rows.reduce((a,r)=>a+Number(r[k]),0));
   sums.push({name:c.name,...tally(sum('total'),sum('closed'))});
  }
  return {sums,notes};
 }
 const workHeader=['序号','施工单位','工种','累计问题','正式销项','未销项','销项率'];
 const workColumns=r=>[show(r.total),show(r.closed),show(r.open),r.rate||'____%'];
 function workGrid(items){
  const rows=[workHeader.slice()],origins=[[]];
  for(const [i,r] of items.entries()){
   rows.push([String(i+1),show(r.company,8),show(r.trade,6),...workColumns(tally(r.total,r.closed))]);
   origins.push(['','daily.workRates.'+i+'.company','daily.workRates.'+i+'.trade']);
  }
  const totals=workStats(items).sums;
  for(const r of totals)rows.push(['小计',r.name,'—',...workColumns(r)]);
  return {type:'grid',field:'dailyWorkRates',rateGrid:true,origins,rows,subtotal:items.length+1,
   widths:[720,2240,1500,1260,1260,1160,1270],heights:rows.map((_,i)=>i?452:440)};
 }
 function isWorkGrid(table){
  const header=table.rows[0]||[];
  return header.length===workHeader.length&&header.every((cell,j)=>cell.text()===workHeader[j])&&
   table.rows.every(row=>row.length===workHeader.length&&row.every(cell=>cell.span===1&&!cell.merge&&cell.ps.length===1));
 }
 // Restore the same checked plain-text representation used for clipboard
 // imports. Require the full schema and row order to avoid dropping data.
 function tableReport(content){
  const lines=[];
  for(const block of content){
   if(block.kind==='p'){lines.push(block.text());continue}
   check(lines[lines.length-1]===workTitle&&isWorkGrid(block)&&block.rows.length>1,'单位工种表的列或位置已变化，请使用原稿编辑。');
   for(const row of block.rows.slice(1)){
    const [index,name,trade,total,closed,open,rate]=row.map(c=>c.text());
    check(!row.some(c=>/[\t\n\r]/.test(c.text())),'单位工种表中有多行内容，请使用原稿编辑。');
    const numbers='累计'+show(total)+'条，正式销项'+show(closed)+'条，未销项'+show(open)+'条，销项率'+(rate||'____%')+'。';
    if(index==='小计'){
     check(trade==='—','小计行包含其他工种，请核对原稿。');
     lines.push('单位小计｜'+name+'：'+numbers);
    }else{
     check(/^[1-9]\d*$/.test(index),'请核对单位工种表的行号。');
     lines.push(index+'. '+show(name,8)+'｜'+show(trade,6)+'：'+numbers);
    }
   }
  }
  return lines.join('\n');
 }
 function rateLines(q,asGrid){
  const out=[],opts={indent:0,together:true};
  if(hasSales(q)||q.workRates?.length){
   for(const [i,k]of sales.entries())out.push([salesNames[i]+'：'+fill(rateText,split(q,k)),'dailySales'+i,{...opts,keep:!i}]);
  }
  if(q.workRates?.length){
   out.push([workTitle,'dailyWorkRates',{strong:true,indent:0,keep:true,together:true,before:100}]);
   if(asGrid)return out;
   q.workRates.forEach((r,i)=>out.push([(i+1)+'. '+show(r.company,8)+'｜'+show(r.trade,6)+'：'+fill(rateText,tally(r.total,r.closed)),'dailyWork'+i,opts]));
   for(const s of workStats(q.workRates).sums)out.push(['单位小计｜'+s.name+'：'+fill(rateText,s),'dailyWorkSum',{...opts,strong:true}]);
  }
  return out;
 }
 const blank=()=>({previous:null,salesAuto:false,omitCoordination:false,...Object.fromEntries(balances.map(([,,,k])=>[k,''])),project:'紫境雅苑一期',month:'',day:'',...Object.fromEntries([...Object.keys(labels),...salesInput,...derived].map(k=>[k,''])),sourceRate:'',firms:[firm()]});
 const limits={company:100,room:60,trade:48,area:160,count:8,pending:1000,progress:600,project:48,name:100,range:400,label:120,reason:1000,request:1000,month:2,day:2,dueMonth:2,dueDay:2,dueHour:2};
 const digits=v=>v.replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/．/g,'.');
 function valid(k,v){
  if(v==='')return true;
  return /^\d+$/.test(v)&&v.length<=(limits[k]||8);
 }
 function check(ok,message){if(!ok)throw Error(message)}
 function normalize(d){
  check(d.layout==='report'&&d.standard==='company'&&!d.rows.length&&!d.showDate&&!d.date&&
   ![d.body,d.to,d.number,d.closing,d.issuer,d.dept,d.contact,d.scope,d.period,d.afterTable,d.attachments,d.masthead].some(Boolean),
   '户内整改日报请使用专用字段，日期只填月、日。');
  function row(source,defaults){
   check(source&&typeof source==='object'&&!Array.isArray(source)&&
    Object.keys(source).every(k=>Object.prototype.hasOwnProperty.call(defaults,k)),'日报含无法识别的字段。');
   for(const k of Object.keys(defaults)){
    const v=source[k]===undefined?defaults[k]:source[k];
    if(ratios.some(([key])=>k===key))continue; // No saved percentage is authoritative.
    if(k==='salesAuto'||k==='omitCoordination'){
     check(typeof v==='boolean','请核对日报汇总和协调选项。');defaults[k]=v;continue;
    }
    if(k==='workRates'){
     check(Array.isArray(v)&&v.length<=maxRows,'最多登记 '+maxRows+' 条单位工种。');
     defaults[k]=v.map(workRate);continue;
    }
    if(k==='previous'){
     if(v===null)continue;
     check(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(part=>['date','project',...previousKeys].includes(part)),'上日记录字段无效。');
     plusDay(v.date);
     const old=row({project:v.project,...Object.fromEntries(previousKeys.map(key=>[key,v[key]]))},{project:'',...Object.fromEntries(previousKeys.map(key=>[key,'']))});
     check(old.project,'上日记录缺少项目。');defaults.previous={date:v.date,...old};
    }else if(k==='sourceRate'){
     check(typeof v==='string'&&/^(?:\d{1,3}(?:\.\d{1,6})?%|—)?$/.test(v),'请核对原稿中的销项率。');
     defaults[k]=v;
    }else if(k==='urgentUnits'||k==='trades'){
     check(Array.isArray(v)&&v.length<=maxRows,'每组最多登记 '+maxRows+' 行整改明细。');
     defaults[k]=v.map(r=>detail(r,k==='trades'));
    }else if(k==='firms'||k==='issues'){
     const companies=k==='firms';
     check(Array.isArray(v)&&v.length<=30&&(companies||v.length),companies?'最多登记 30 家单位。':'每家单位请登记 1 至 30 项问题。');
     defaults[k]=v.map(r=>row(r,companies?firm():issue()));
    }else if(['project','name','range','label','reason','request'].includes(k)){
     check(typeof v==='string'&&v.length<=limits[k]&&!/[\r\n]/.test(v),'项目、单位、问题、范围和协调内容请分别单行填写，注意字数限制。');
     defaults[k]=clean(v).trim();
     if(k==='label')check(!/条；/.test(v),'问题之间请用“添加问题”分别填写。');
    }else{
     const s=typeof v==='string'?v.trim():Number.isFinite(v)?String(v):null;
     check(s!==null&&valid(k,digits(s)),'请核对日期、时限及数量，数量只填非负整数。');
     defaults[k]=digits(s);
    }
   }
   return defaults;
  }
  const defaults=blank();
  for(const k of ['urgentUnits','trades','workRates'])if(d.daily&&Object.prototype.hasOwnProperty.call(d.daily,k))defaults[k]=[];
  const q=row(d.daily,defaults);
  check(!q.omitCoordination||!q.firms.length,'仍有地产协调栏，无法略去。请先核对已填内容。');
  if(!q.trades?.length)delete q.trades;
  if(!q.workRates?.length)delete q.workRates;
  calculate(q,true);
  check(JSON.stringify(q).length<50000,'日报内容过长，请分批整理。');
  return q;
 }
 const present=v=>v!==''&&v!=null;
 const show=(s,n=4)=>present(s)?String(s):'_'.repeat(n);
 // Round half up to a hundredth of a percentage point, using exact integer intermediates.
 function rate({closed,total}){
  if(!present(total))return '';
  const n=Number(total),done=Number(closed);
  if(!n)return '—';
  if(!present(closed))return '';
  if(done>n)return '—';
  return Math.floor((done*20000+n)/(2*n))/100+'%';
 }
 // Keep conflicting imported values in the draft, never in a computed field.
 // Callers editing a total must not turn the last computed result into a source value.
 function calculate(q,importing=false){
  const combined=salesSum(q);
  if(combined&&!present(q.total)&&!present(q.closed))q.salesAuto=true;
  if(q.salesAuto){
   // An explicit prior ledger always wins over an inconsistent imported flag.
   const conflict=importing&&['total','closed'].some(k=>present(q[k])&&(!combined||+q[k]!==+combined[k]));
   if(conflict)q.salesAuto=false;
   else {q.total=combined?.total||'';q.closed=combined?.closed||''}
  }
  for(const [key,total,done] of ratios)q[key]=rate({total:q[total],closed:q[done]});
  for(const [key,total,done,source] of balances){
   const next=remaining(q[total],q[done]);
   if(importing&&!q[source]&&present(q[key])&&(!next||+q[key]!==+next))q[source]=String(q[key]);
   q[key]=next;
  }
  return q;
 }
 // The printed report deliberately remains month/day only. A carry-over
 // keeps an internal, explicitly confirmed ISO date, never a guessed year.
 const previousKeys=['total','closed','urgentClosed','homes','full','urgentTotal','urgentHomes','urgentFull',...salesInput];
 const plusDay=iso=>{
  check(typeof iso==='string'&&dateOK(iso)&&iso!=='9999-12-31','请确认上报年份和有效日期。');
  return new Date(Date.parse(iso)+86400000).toISOString().slice(0,10);
 };
 const rollFields=[['total','added','累计问题'],['closed','passed','累计正式销项'],['urgentClosed','urgentToday','加急累计销项']];
 function nextDay(q,iso,carryFirms=false,carryDetails=false){
  const date=plusDay(iso);
  check(q.project.trim()&&Number(q.month)===Number(iso.slice(5,7))&&Number(q.day)===Number(iso.slice(8)),'请先核对本稿的项目、月份和日期。');
  for(const [,a,b] of balances)check(!present(q[a])||!present(q[b])||+q[a]>=+q[b],'上日数据存在负差额，请核对后再沿用。');
  const next=blank(),previous={date:iso,project:q.project.trim()};
  for(const k of previousKeys)next[k]=previous[k]=q[k];
  next.project=previous.project;next.month=String(+date.slice(5,7));next.day=String(+date.slice(8));next.previous=previous;
  next.salesAuto=!!q.salesAuto;
  if(q.omitCoordination){next.omitCoordination=true;next.firms=[]}
  if(q.workRates?.length)next.workRates=q.workRates.map(r=>({...r}));
  if(carryDetails){
   if(q.urgentUnits?.length)next.urgentUnits=q.urgentUnits.map(r=>({...r,count:''}));
   if(q.trades?.length)next.trades=q.trades.map(r=>({...r,count:'',progress:''}));
  }
  if(carryFirms&&q.firms.length){
   next.firms=q.firms.map(({name,range,issues})=>({...firm(),name,range,issues:issues.map(({label})=>({label,count:''}))}));
  }
  return calculate(next);
 }
 function comparison(q){
  const prior=q.previous;
  if(!prior)return {changes:[],notes:[]};
  const date=plusDay(prior.date),changes=[],notes=[];
  if(prior.project!==q.project.trim()||Number(q.month)!==Number(date.slice(5,7))||Number(q.day)!==Number(date.slice(8))){
   return {changes,blocked:true,notes:['当前项目或日期与上日记录不连续，已停用跨日复算。请核对或解除关联。']};
  }
  for(const [key,delta,label] of rollFields){
   if(!present(prior[key])||!present(q[delta]))continue;
   const expected=String(+prior[key]+Number(q[delta]));
   if(!valid(key,expected)){notes.push(label+'超出允许范围，请核对。');continue}
   if(!present(q[key])||+q[key]!==+expected){
    changes.push({key,expected,label});
    notes.push(label+'按上日 '+prior[key]+' 加今日 '+q[delta]+' 应为 '+expected+'，请核对是否另有增减。');
   }
  }
  return {changes,notes,blocked:false};
 }
 function difference(q){
  const prior=q.previous;
  if(!prior)return '';
  const check=comparison(q);
  if(check.blocked)return check.notes[0];
  const delta=(key,base)=>{
   if(!present(q[key])||!present(base))return '待核';
   const n=Number(q[key])-Number(base);
   return (n>0?'+':'')+n;
  };
  const last=calculate({...prior});
  return '较 '+prior.date+'　累计问题 '+delta('total',prior.total)+' 条，销项 '+delta('closed',prior.closed)+' 条，未销项 '+delta('open',last.open)+' 条，整户销项 '+delta('full',prior.full)+' 户。';
 }
 const title=q=>show(q.project,8)+'｜'+show(q.month)+'月'+show(q.day)+'日'+suffix;
 const fill=(s,obj)=>s.replace(/\{(\w+)\}/g,(_,k)=>k==='rate'?rate(obj)||'____%':k.endsWith('Rate')?obj[k]||'____%':show(obj[k]));
 // Optional detail rows are distinct from cumulative issues and formal closures.
 // Missing, zero and a confirmed empty list must survive a round trip.
 const maxRows=100;
 const urgentUnit=()=>({room:'',count:'',pending:''});
 const trade=(name='')=>({trade:name,area:'',count:'',pending:'',progress:''});
 const trades=['地坪漆','燃气','消防','弱电','强电','给排水','电梯','暖通','门窗','土建','园林','公共照明'];
 const missingTrades=rows=>trades.slice(0,5).filter(name=>!rows?.some(r=>r.trade.trim()===name)).map(trade);
 const urgentTitle='加急户主要未整改内容',noUrgent='当前无加急户待整改。',tradeTitle='五、分专业整改进度';
 const follow='进展及下一步：';
 const slot=s=>/^[_＿]+$/.test(s.trim())?'':s.trim();
 function detail(source,professional){
  const r=professional?trade():urgentUnit();
  check(source&&typeof source==='object'&&!Array.isArray(source)&&
   Object.keys(source).every(k=>Object.prototype.hasOwnProperty.call(r,k)),'整改明细含无法识别的字段。');
  for(const k of Object.keys(r)){
   let v=source[k]===undefined?'':source[k];
   if(k==='count'&&Number.isFinite(v))v=String(v);
   check(typeof v==='string'&&v.length<=(limits[k]||8)&&!/[\r\n]/.test(v),'整改明细请逐行填写，核对各栏字数。');
   v=clean(v).trim();
   if(k==='count'){
    v=digits(v);check(valid(k,v),'未整改条数请填非负整数，无数据请留空。');
   }
   if(['room','trade','area'].includes(k))check(!/[：:｜|]/.test(v),'房号、专业和区域中请勿使用冒号或竖线。');
   r[k]=v;
  }
  return r;
 }
 function unitStats(rows){
  const seen=new Map(),notes=[];
  let amount=0,identified=true,complete=true;
  for(const [i,r] of rows.entries()){
   const id=roomKey(r.room),row='加急明细第 '+(i+1)+' 行';
   if(!id||/^[\-_]+$/.test(id)){
    notes.push(row+'缺少房号。');identified=false;
   }else if(seen.has(id)){
    notes.push(row+'与第 '+seen.get(id)+' 行是同一户，请合并核对，暂不合计条数。');complete=false;
   }else seen.set(id,i+1);
   if(!present(r.count)){notes.push(row+'未填条数。');complete=false}
   else{
    amount+=Number(r.count);
    if(!Number(r.count))notes.push(row+'的未整改条数为 0，请核对是否仍列入。');
   }
   if(!r.pending.trim())notes.push(row+'未填主要未整改内容。');
  }
  return {homes:identified?String(seen.size):'',total:complete&&identified?String(amount):'',notes};
 }
 const overview=(stats)=>urgentTitle+'（共'+show(stats.homes)+'户、'+show(stats.total)+'条）：';
 const nextHeading=q=>(q.trades?.length?'六、':'五、')+sections[5][0].slice(2);
 function label(i,q){
  if(i<4)return sections[i][0];
  if(q.omitCoordination)return i===4?'地产协调（本次不列出）':nextHeading(q);
  return q.trades?.length?(i===4?'六、':'七、')+sections[i][0].slice(2):sections[i][0];
 }
 const blankTrade=r=>!r.area&&!r.count&&!r.pending&&!r.progress;
 function itemText(r,i,professional){
  const name=professional?r.trade:r.room;
  const area=professional&&(r.area||blankTrade(r))?'｜'+show(r.area,12):'';
  return (i+1)+'. '+show(name,8)+'（'+show(r.count)+'条）'+area+'：'+show(r.pending,professional?30:34);
 }
 function detailLines(rows,professional){
  const result=[];
  if(!professional){
   if(!rows.length)return [[noUrgent,'daily3']];
   result.push([overview(unitStats(rows)),'dailyUnits',{strong:true,keep:true,together:true,indent:0,before:80}]);
  }
  for(const [i,r] of rows.entries()){
   const key=(professional?'dailyTrade':'dailyUnit')+i;
   const value=itemText(r,i,professional),next=professional&&(r.progress||blankTrade(r));
   const opts={flow:true,indent:0,align:'left',strong:!value.split('：',1)[0].includes('____'),together:value.length<=100,keep:!!next&&value.length<=90};
   result.push([value,key,opts]);
   if(next)result.push([follow+show(r.progress,44),key+'Next',{flow:true,indent:1,together:r.progress.length<=100}]);
  }
  // Keep short professional lists on one page. Longer ones may split between entries.
  if(professional&&result.length<=10&&result.every(([s])=>s.length<=70)){
   result.forEach((row,j)=>row[2].keep=j<result.length-1);
  }
  return result;
 }
 // Accept mixed Chinese/ASCII punctuation and numbering even when copied
 // without spaces. Reject the entire edit if a row was not understood.
 function parseDetails(raw,professional=false){
  check(typeof raw==='string'&&raw.length<=50000,'请分批粘贴整改明细。');
  const list=clean(raw).split('\n').map(s=>s.trim()).filter(Boolean);
  let summary;
  if(!professional&&list[0]===noUrgent&&list.length===1)return [];
  if(!professional&&list[0]?.startsWith(urgentTitle)){
   summary=/^加急户主要未整改内容[（(]共([\d_＿]+)户[、,，]([\d_＿]+)条[)）][：:]$/.exec(digits(list.shift()).replace(/\s/g,''));
   check(summary,'加急户明细汇总格式有误，请核对原文。');
  }
  if(professional&&list[0]===tradeTitle)list.shift();
  const out=[];
  for(const [i,s] of list.entries()){
   if(professional&&s.startsWith(follow)&&out.length&&!out[out.length-1].progress){
    const progress=s.slice(follow.length).trim();
    check(progress,'请填进展及下一步，或去掉空行。');
    out[out.length-1]=detail({...out[out.length-1],progress:slot(progress)},true);continue;
   }
   const m=/^(?:[0-9０-９]+\s*[.．、]\s*)?([^：:｜|]+?)\s*[（(]\s*([0-9０-９_＿]*)\s*条\s*[）)]\s*(?:[｜|]\s*([^：:｜|]+))?[：:]\s*(.*)$/.exec(s);
   check(m&&(!m[3]||professional),'第 '+(i+1)+' 行无法识别，请按“'+(professional?'专业（条数条）｜区域':'房号（条数条）')+'：主要未整改内容”填写。');
   const item=professional?{trade:slot(m[1]),area:slot(m[3]||'')}:{room:slot(m[1])};
   out.push(detail({...item,count:slot(m[2]),pending:slot(m[4])},professional));
  }
  check(out.length&&out.length<=maxRows,'请填写 1 至 '+maxRows+' 行明细。');
  if(summary){
   const info=unitStats(out);
   check(slot(summary[1])===info.homes&&slot(summary[2])===info.total,'原稿加急户汇总与逐户明细不符，请核对后再导入。');
  }
  return out;
 }
 function reportGroups(q,asGrid=false){
  const out=[];
  for(const [i] of sections.entries()){
   if(i===4&&q.trades?.length)out.push([tradeTitle,'dailyTrades',detailLines(q.trades,true)]);
   if(i===4&&q.omitCoordination)continue;
   const body=lines(q,i,asGrid);
   if(i===3&&q.urgentUnits)body.push(...detailLines(q.urgentUnits,false));
   out.push([label(i,q),'daily'+i,body]);
  }
  return out;
 }
 function lines(q,index,asGrid){
  if(index!==4){
   const result=[[fill(sections[index][2],q)+(index===0&&q.salesAuto?bySales:''),'daily'+index]];
   if(index===0)result.push(...rateLines(q,asGrid));
   if(index===3&&(hasUrgent(q)||q.workRates?.length)){
    result[0][2]={keep:true};
    result.push([fill(urgentProgress,q),'dailyUrgentRates',{indent:2,together:true}]);
   }
   return result;
  }
  if(!q.firms.length)return [[noFirms,'daily4']];
  return q.firms.flatMap((f,i)=>{
   const field='dailyFirm'+i;
   const rows=[
    ['施工单位：'+show(f.name,32),field,{keep:true,before:i?160:0,strong:true}],
    ['涉及范围（楼栋、单元或房号）：'+show(f.range,32),field,{keep:f.range.length<=50}],
    ['具体问题及数量：'+f.issues.map(r=>show(r.label,8)+'，'+show(r.count)+'条').join('；')+'。',field+'Issues',{keep:f.issues.length<=3}],
    [fill(summary,f),field+'Issues',{}],
    ['需协调原因：'+show(f.reason,48),field+'Reason',{keep:f.reason.length<=45}],
    ['请地产协调事项：'+show(f.request,48),field+'Request',{keep:f.request.length<=80}],
    [fill(due,f),field+'Request',{together:true}]
   ];
   // Short blocks travel as a unit. Keep long descriptions independently splittable.
   if(rows.reduce((n,[s])=>n+s.length,0)<=350){
    rows.forEach((row,j)=>Object.assign(row[2],{keep:j<rows.length-1,together:true}));
   }
   return rows;
  });
 }
 function plain(q){
  q=calculate({...q});
  return [title(q),...reportGroups(q).map(([name,,body])=>[name,...body.map(([s])=>s)].join('\n'))].join('\n\n');
 }
 function write(q,text,insert){
  q=calculate({...q});
  text(title(q),'dailyTitle',{role:'title',font:'宋体',bold:true,size:18,line:580,align:'center',after:90,keep:true,together:true});
  reportGroups(q,!!insert).forEach(([s,section,body])=>{
   text(s,section,{role:'heading',font:'宋体',bold:true,size:14,line:500,before:150,after:35,keep:true,together:true,align:'left'});
   const firm=section==='daily4';
   for(const [value,field,opts] of body)text(value,field,{flow:firm,indent:firm?0:2,align:'left',handLines:value.includes('____'),together:!firm,...opts});
   if(insert&&section==='daily0'&&q.workRates?.length)insert(workGrid(q.workRates));
  });
 }
 // Suggest only uniquely determined quantities. No inference from receipt to inspection or closure.
 function reconcile(q,fillGaps=false){
  const notes=[];let filled=0;
  function compare(obj,k,keys,op,message){
   const values=keys.map(key=>obj[key]);
   if(!values.every(present))return;
   const expected=op(...values.map(Number));
   if(!Number.isFinite(expected)||expected<0)return;
   if(!present(obj[k])){
    const s=String(expected);
    if(fillGaps&&valid(k,s)){obj[k]=s;filled++}
   }else if(+obj[k]!==expected)notes.push(message+'，复算为 '+expected+'。');
  }
  function subset(s,t,message){
   if(present(s)&&present(t)&&+s>+t)notes.push(message+'。');
  }
  function calendar(m,d,h,label){
   if(present(m)&&(+m<1||+m>12)||present(d)&&(+d<1||+d>([0,31,29,31,30,31,30,31,31,30,31,30,31][+m]||31)))notes.push(label+'的月、日超出范围。');
   if(present(h)&&+h>23)notes.push(label+'的小时请填 0 至 23。');
  }
  const sum=(...a)=>a.reduce((t,x)=>t+x,0);
  calendar(q.month,q.day,null,'汇报日期');
  calculate(q);
  for(const [key,,,source,label] of balances){
   if(present(q[source])&&(!present(q[key])||+q[key]!==+q[source]))
    notes.push('原稿'+label+'为 '+q[source]+(present(q[key])?'，自动计算为 '+q[key]:'，请核对总数和销项数')+'。');
  }
  if(present(q.total)&&+q.total===0)notes.push('累计问题为 0，销项率显示为“—”。');
  if(q.sourceRate&&q.sourceRate!==rate(q))notes.push('原稿销项率为 '+q.sourceRate+'，当前按累计正式销项和累计问题重算，请核对数量。');
  compare(q,'checked',['passed','failed'],sum,'今日通过与退回之和与现场复查不符');
  if(present(q.open))compare(q,'open',['unassigned','assigned','waiting','rework'],sum,'四种当前状态合计与未销项不符');
  for(const [a,b,label] of [
   ['closed','total','销项超过累计问题'],['full','homes','整户销项超过涉及户数'],['homes','total','涉及户数超过累计问题'],
   ['urgentClosed','urgentTotal','加急销项超过加急总数'],['urgentHomes','homes','加急户数超过累计户数'],['urgentTotal','total','加急问题超过累计问题'],
   ['urgentClosed','closed','加急销项超过总体销项'],['urgentOpen','open','加急未销项超过总体未销项'],['urgentToday','urgentClosed','今日加急销项超过累计加急销项'],
   ['urgentToday','passed','今日加急销项超过今日通过并销项'],['affected','urgentHomes','仍受影响户数超过加急户数'],['passed','closed','今日销项超过累计销项']
  ])subset(q[a],q[b],label);
  // Each affected home has at least one issue. A fully closed home
  // needs a formal closure, and each remaining home needs an open issue.
  subset(q.full,q.closed,'整户销项户数超过累计正式销项条数');
  subset(q.partial,q.open,'未整户销项户数超过尚未销项条数');
  subset(q.urgentPartial,q.partial,'加急未整户销项户数超过总体未整户销项户数');
  subset(q.urgentFull,q.urgentHomes,'加急整户销项超过累计加急户数');
  subset(q.urgentFull,q.full,'加急整户销项超过总体整户销项');
  subset(q.urgentFull,q.urgentClosed,'加急整户销项超过加急已销项条数');
  subset(q.urgentHomes,q.urgentTotal,'加急户数超过累计加急问题');
  for(const [i,k] of sales.entries()){
   const s=split(q,k);
   subset(s.closed,s.total,salesNames[i]+'销项超过该组累计问题');
   subset(s.total,q.total,salesNames[i]+'累计问题超过整体问题数');
   subset(s.closed,q.closed,salesNames[i]+'销项超过整体销项');
   subset(s.open,q.open,salesNames[i]+'未销项超过整体未销项');
  }
  for(const [k,part,name] of [['total','Total','累计问题'],['closed','Closed','正式销项']]){
   const a=q['sold'+part],b=q['unsold'+part];
   if(present(a)&&present(b)){
    if(!valid(k,String(+a+ +b)))notes.push('已售与未售的'+name+'合计超出范围。');
    else if(present(q[k])&&+q[k]!==+a+ +b)notes.push('已售与未售的'+name+'合计为 '+(+a+ +b)+'，与总体 '+q[k]+' 不符，请核对销售状态或统计日期。');
   }
  }
  if(q.workRates?.length){
   const stats=workStats(q.workRates);
   notes.push(...stats.notes);
   for(const [i,r]of q.workRates.entries()){
    subset(r.total,q.total,'单位工种第 '+(i+1)+' 行累计问题超过总体');
    subset(r.closed,q.closed,'单位工种第 '+(i+1)+' 行正式销项超过总体');
   }
   if(!stats.notes.length){
    for(const [k,name] of [['total','累计问题'],['closed','正式销项']]){
     const subtotal=sum(...q.workRates.filter(r=>present(r[k])).map(r=>+r[k]));
     subset(subtotal,q[k],'各工种已填'+name+'合计超过总体，请核对有无重复归属');
    }
   }
  }
  if(q.urgentUnits){
   const stats=unitStats(q.urgentUnits);
   notes.push(...stats.notes);
   subset(stats.homes,q.urgentHomes,'加急明细户数超过累计加急户数');
   subset(stats.homes,q.urgentPartial,'加急待整改明细户数超过加急未整户销项户数');
   subset(stats.total,q.urgentOpen,'加急明细条数超过加急未销项数');
   subset(stats.total,q.urgentTotal,'加急明细条数超过累计加急问题');
  }
  for(const [i,r] of (q.trades||[]).entries()){
   if(!r.trade||!r.pending)notes.push('专业明细第 '+(i+1)+' 行请补充专业和主要未整改内容。');
  }
  q.firms.forEach((f,i)=>{
   const name='单位 '+(i+1);
   calendar(f.dueMonth,f.dueDay,f.dueHour,name+'反馈时限');
   const counts=f.issues.map(r=>r.count);
   if(counts.every(present)){
    const expected=sum(...counts.map(Number));
    if(!present(f.total)){
     if(fillGaps&&valid('total',String(expected))){f.total=String(expected);filled++}
    }else if(+f.total!==expected)notes.push(name+' 的问题合计与明细不符，复算为 '+expected+'。');
   }
  });
  notes.push(...comparison(q).notes);
  return {notes,filled};
 }

 const headline=/^(.+?)[｜|]\s*([0-9０-９_＿]*)月\s*([0-9０-９_＿]*)日户内整改进度汇报$/;
 const isTitle=s=>headline.test(s.trim());
 // Match complete sections in order. Do not drop extra sentences during an import.
 function parse(raw,d){
  const rows=clean(raw).split('\n').map(x=>x.trim().replace(/^#{1,3}\s+/,'')).filter(Boolean);
  const first=headline.exec(rows.shift()||'');
  check(first,'首行请使用“项目｜月日户内整改进度汇报”的格式。');
  const read=s=>/^[_＿]*$/.test(s.trim())?'':s.trim();
  const q={...blank(),project:read(first[1]),month:read(first[2]),day:read(first[3]),firms:[]};
  let pos=0;
  function extract(template,out,raw=rows[pos++]||''){
   const keys=[];
   const pattern=template.replace(/\{(\w+)\}/g,(_,k)=>{keys.push(k);return (k==='rate'||k.endsWith('Rate'))?'([0-9０-９.．_＿%—]*)':'([0-9０-９_＿]*)'});
   const match=new RegExp('^'+pattern+'$').exec(raw.replace(/\s/g,'').replace(/％/g,'%'));
   check(match,'日报文字或数字格式与模板不一致，请检查第 '+(pos+1)+' 行，原稿未改动。');
   keys.forEach((k,j)=>out[k]=read(match[j+1]));
  }
  function extractRates(raw){
   const values={};
   extract(rateText,values,raw);
   const t=tally(digits(values.total),digits(values.closed));
   check(t.open===digits(values.open)&&t.rate===digits(values.rate).replace(/^[_＿]+%$/,''),'分组未销项或销项率与条数不一致，请核对原文。');
   return t;
  }
  function breakdown(){
   if(rows[pos]?.startsWith(salesNames[0]+'：')){
    for(const [i,k]of sales.entries()){
     const t=extractRates(after(salesNames[i]+'：'));
     q[k+'Total']=t.total;q[k+'Closed']=t.closed;
    }
   }
   if(rows[pos]!==workTitle)return;
   pos++;
   const list=[];
   while(/^\d+\.\s/.test(rows[pos]||'')){
    const match=/^(\d+)\.\s+([^｜]+)｜([^：]+)：(.+)$/.exec(rows[pos++]);
    check(match&&Number(match[1])===list.length+1,'单位工种明细序号或格式有误，请核对原文。');
    const {total,closed}=extractRates(match[4]);
    list.push(workRate({company:read(match[2]),trade:read(match[3]),total,closed}));
   }
   check(list.length&&list.length<=maxRows,'单位工种明细不完整，请核对原文。');
   q.workRates=list;
   for(const s of workStats(list).sums)check(rows[pos++]==='单位小计｜'+s.name+'：'+fill(rateText,s),'单位小计与工种明细不符。');
  }
  function after(label){
   const line=rows[pos++]||'';
   check(line.startsWith(label),'请按模板顺序填写“'+label+'”。');
   return read(line.slice(label.length));
  }
  for(const [i,[,,template]] of sections.entries()){
   if(i===4&&rows[pos]===tradeTitle){
    const start=pos++;
    while(pos<rows.length&&!['六、'+sections[4][0].slice(2),'六、'+sections[5][0].slice(2)].includes(rows[pos]))pos++;
    q.trades=parseDetails(rows.slice(start,pos).join('\n'),true);
   }
   if(i===4&&rows[pos]===nextHeading(q)){q.omitCoordination=true;continue}
   const expected=label(i,q);
   check(rows[pos++]===expected,'日报缺少“'+expected+'”或前面有多余文字。');
   if(i!==4){
    if(i===0){
     let raw=rows[pos++]||'';
     if(raw.endsWith(bySales)){q.salesAuto=true;raw=raw.slice(0,-bySales.length)}
     extract(raw.includes('整体销项率')?template:template.replace('整体销项率','销项率'),q,raw);
     breakdown();
    }else extract(template,q);
    if(i===3&&rows[pos]?.startsWith('加急销项率')){
     extract(urgentProgress,q);
     for(const [num,done,key] of [['urgentTotal','urgentClosed','urgentRate'],['urgentHomes','urgentFull','urgentHomeRate']]){
      const expected=rate({total:digits(q[num]),closed:digits(q[done])});
      check(digits(q[key]).replace(/^[_＿]+%$/,'')===expected,'加急销项率或销户率与原稿数字不符，请核对。');
     }
    }
    if(i===3&&(rows[pos]?.startsWith(urgentTitle)||rows[pos]===noUrgent)){
     const start=pos++;
     while(pos<rows.length&&rows[pos]!==tradeTitle&&rows[pos]!==sections[4][0]&&rows[pos]!==nextHeading(q))pos++;
     q.urgentUnits=parseDetails(rows.slice(start,pos).join('\n'));
    }
    continue;
   }
   if(rows[pos]===noFirms){pos++;continue}
   do{
    const f=firm();
    f.name=after('施工单位：');f.range=after('涉及范围（楼栋、单元或房号）：');
    const issues=after('具体问题及数量：').replace(/。$/,'').split('条；');
    f.issues=issues.map((s,j)=>{
     const a=/^(.*)[，,]\s*([0-9０-９_＿]*)条$/.exec(j===issues.length-1?s:s+'条');
     check(a,'每项问题请写成“问题，数量条”，多项之间用中文分号分隔。');
     return {label:read(a[1]),count:read(a[2])};
    });
    extract(summary,f);
    f.reason=after('需协调原因：');f.request=after('请地产协调事项：');
    extract(due,f);q.firms.push(f);
   }while(rows[pos]?.startsWith('施工单位：'));
  }
  check(pos===rows.length,'末尾还有未识别的内容，请保留原稿并核对。');
  const imported=digits(q.rate).replace(/^[_＿]*%?$/,'');
  q.rate=rate({closed:digits(q.closed),total:digits(q.total)});
  if(imported&&imported!==q.rate&&parseFloat(imported)!==parseFloat(q.rate))q.sourceRate=imported;
  return {...d,title:title(q),daily:q};
 }
 return {kind,sections,urgentProgress,blank,ratios,sales,salesInput,salesNames,salesSum,tally,workGrid,isWorkGrid,tableReport,workRate,workStats,parseWork,urgentUnit,trade,trades,missingTrades,unitStats,parseDetails,tradeTitle,label,maxRows,comparison,difference,plusDay,nextDay,balances,calculate,firm,issue,limits,digits,valid,normalize,title,rate,write,plain,reconcile,parse,isTitle};
})();
if(typeof module!=='undefined')module.exports=dailyReport;

// Editable starting language. Project identity, dates, amounts, accounts, approvals and
// negotiated conditions belong to a single draft, never to a template definition.
const contractLibrary=(()=>{
 const types={
  service:{name:'年度清掏',title:'化粪池、污水管、井清掏服务合同',suffix:'',headings:[
   '项目基本情况','清掏服务承包范围','清掏服务标准','承包方式','甲方的权利和义务','乙方的权利和义务',
   '工作时间及工作要求','承包费用','结算与付款方式','合同期限及违约责任','其他事项','附件']},
  sump:{name:'集水井清掏',title:'零星服务采购合同',suffix:'地下停车场集水井清掏工程',headings:[
   '服务概况','甲方权利义务','乙方权利义务','服务质量、安全文明及环境保护','服务验收及结算','违约责任及争议解决','附则']},
  pump:{name:'水泵采购安装',title:'零星工程维修合同',suffix:'水泵采购及安装',headings:[
   '工程概况','甲方权利义务','乙方权利义务','工程质量、安全及文明施工','工程质量及验收','争议解决','附则']}
 };
 const service={
  scope:['承包范围（集水井另选）','项目红线内化粪池、污水井及室外污水管网的清掏、疏通和清掏物外运处置，具体点位和服务频次见附件。'],
  quality:['清掏标准与现场配合',
   '乙方应按双方确认的清单逐项清掏，清除影响排水的积存物，作业后检查排水情况并恢复井盖及周边环境。',
   '作业前由双方确认作业区域和时间。乙方设置警示及防护设施，甲方协调现场通行和用水。',
   '每次作业完成后，乙方提交点位记录、作业前后照片和清运凭证。发现漏项时，双方记录并安排复查。'],
  mode:['承包方式','乙方组织作业人员、设备、材料和运输，按约定范围完成清掏、清运及现场恢复。'],
  rightsA:['甲方权利义务',
   '甲方有权核验乙方的相关资质及进场人员资料，核对作业计划、服务记录和清运凭证。',
   '甲方协调作业条件，告知现场设施及管理要求，安排人员检查、验收。',
   '对未达到约定标准的点位，甲方可要求乙方整改并重新申请验收。',
   '甲方按合同约定的条件和时间支付服务费。'],
  rightsB:['乙方权利义务',
   '乙方按双方确认的工作计划组织作业，向甲方报送人员、设备及作业范围。',
   '乙方负责人员管理、现场防护及清掏物的收集、运输和处置，保护现场设施。',
   '乙方应保存各次作业和处置记录，配合甲方检查，按约定处理不合格事项。',
   '未经甲方书面同意，乙方不得转包或分包合同约定的服务。',
   '发现管道破损、堵塞或其他超出承包范围的情况，乙方应记录位置并及时通知甲方。'],
  hours:['工作时间及要求','作业时段、进场通知和应急响应按双方约定执行。乙方应减少对住户和车辆通行的影响，节约用水，作业后清理现场。'],
  costScope:['费用包含及变更','费用包括约定范围内的人工、材料、设备、运输、处置及税费。范围或费用发生变更时，由双方书面确认。'],
  billing:['请款资料与发票','乙方请款时提交本期服务记录、验收资料、清运凭证和约定发票。甲方核对请款资料及收款账户。'],
  breach:['违约、解除及交接','一方未按约定履行义务，另一方可通知其限期改正。违约责任、提前解除条件及费用清算按双方以下约定办理。'],
  frequency:['附件内的频次及补充范围','化粪池的数量及年度清掏次数按报价明细执行。污水井、管道疏通及临时增加清掏的具体安排由双方在本附件列明。']
 };
 const sump={
  scope:['服务范围','甲方指定的地下停车场集水井，具体位置按双方确认的点位清单执行。'],
  quality:['质量标准','井内积泥、杂物清理到位，排水通道通畅，井盖复位，作业区域清洁，原有设施及设备完好。'],
  content:['服务内容','乙方负责设备进退场、抽排、清掏、装运、处置及现场恢复，按点位提交作业前后照片和记录。'],
  exclusions:['不包含内容','泵体维修、更换及管道改造等未列入本次服务范围的项目，另行书面确认。'],
  mode:['承包方式','乙方包人工、设备、材料、运输、处置和现场恢复，按约定单价及点位清单报价。'],
  rightsA:['甲方权利义务',
   '甲方确认作业范围和进场时间，协调人员、车辆通行及现场配合事项。',
   '甲方有权核验作业人员、车辆、设备和相关资质资料。',
   '甲方可根据现场情况安排分区作业，变更点位时与乙方书面确认。',
   '甲方发现隐患或者质量问题时可要求乙方暂停作业、整改并复查。',
   '甲方组织验收，核对结算资料，依约支付服务费。'],
  rightsB:['乙方权利义务',
   '乙方应具备承接本项目所需条件，按约定时间和范围组织作业。',
   '乙方在进场前提交作业方案、人员名单、设备资料及有关证明。',
   '乙方负责作业设备、车辆、防护用品及人员管理，服从现场管理。',
   '乙方保护水泵、管线、液位装置及其他现场设施，发现异常及时通知甲方。',
   '未经甲方书面同意，乙方不得将服务转包或分包。',
   '乙方应按点位保存作业和清运记录，配合甲方查验。'],
  site:['质量、安全文明及环境保护',
   '乙方按双方确认的作业方案组织进场，落实现场警示、防护和应急管理要求。',
   '集水井清掏优先采用机械作业。未经审批不得擅自下井或安排人员进入有限空间。',
   '乙方车辆进入地下停车场前应核对通行条件，遵守现场车辆管理要求。',
   '乙方负责对清掏物收集、装运和处置，防止遗撒、渗漏和二次污染。',
   '作业完成后，乙方恢复现场并通知甲方检查。'],
  acceptance:['验收与结算资料',
   '乙方按区域或批次报验，双方逐点核对服务数量、清掏质量及现场恢复情况，填写验收记录。',
   '对验收发现的漏项及不合格点位，乙方整改后重新报验。',
   '乙方申请结算时应提交双方确认的点位清单、验收记录、作业前后照片、清运凭证和发票。'],
  reduction:['点位增减与结算','减少作业点位或现场条件发生变化时，双方书面确认实际完成并验收合格的数量及相应结算金额。'],
  breach:['违约责任','对延误进场、清掏质量不合格、擅自转包、票据异常或逾期付款等情形，双方按以下约定承担责任。']
 };
 const pump={
  quality:['质量标准','设备品牌、型号、参数、数量及安装质量按双方书面确认的技术要求和采购清单执行。'],
  content:['施工内容','乙方负责设备供应、运输、安装、调试和交付，施工界面以双方确认的范围为准。'],
  methods:['施工要求','乙方进场前核对安装条件，按确认的方案施工，保护原有设施并清理现场。'],
  documents:['调试与资料','乙方完成调试后向甲方提交设备合格证明、使用说明、质保资料、调试记录及验收资料。'],
  rightsA:['甲方权利义务',
   '甲方提供现场协调和必要的施工条件，与乙方确认安装位置及施工范围。',
   '甲方有权检查进场设备、材料及安装质量，对不符合约定的事项要求整改。',
   '甲方组织验收，按约定办理付款。'],
  rightsB:['乙方权利义务',
   '乙方按约定完成设备采购、进场验货、安装、调试和交付。',
   '乙方做好现场防护、文明施工和成品保护，服从现场管理。',
   '乙方按约定工期组织施工，涉及变更的事项应经双方书面确认。',
   '乙方提供符合约定的设备和配件，未经确认不得更换品牌、规格或型号。',
   '乙方负责其进场人员管理，提交相关作业资料。',
   '乙方配合验收，完成整改及资料移交，并履行约定的质保义务。'],
  site:['工程质量、安全及文明施工',
   '乙方按约定的质量标准组织施工，做好设备验收和施工过程记录。',
   '乙方落实现场安全和文明施工要求，保护相关设备、管线及周边设施。'],
  warrantyScope:['质保范围及响应','乙方对质保范围内的设备及安装质量问题按约定检修，并将处理结果提交甲方复核。'],
  acceptance:['验收标准和整改',
   '双方按约定的设备清单、技术参数和调试要求逐项核验，记录设备运行情况及资料移交情况。',
   '对验收提出的问题，乙方整改后通知甲方复查，双方保留处理记录。']
 };
 const common={
  delivery:['通知与送达','双方确认本合同所列的联系地址和联系方式用于通知与送达。发生变更时，变更方应及时书面通知对方。'],
  supplement:['未尽事项','本合同未尽事宜，由甲乙双方协商并签订书面补充协议。']
 };
 for(const [type,defs] of Object.entries({service,sump,pump})){
  types[type].terms=Object.fromEntries(Object.entries({...defs,...common}).map(([key,[label,...lines]])=>[key,{label,value:lines.join('\n')}]));
 }
 return types;
})();
if(typeof module!=='undefined')module.exports=contractLibrary;

// Integer cents and hundredths of a percent. No inferred parties, acceptance or paid amounts.
const projectContract=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const types=node?require('./contract-text.js'):contractLibrary;
 const {clean,dateOK}=node?require('./letter.js'):letterTools;
 const kind='项目合同',variants=Object.keys(types);
 const check=(ok,s)=>{if(!ok)throw Error(s)};
 const party={name:100,code:35,address:170,rep:45,phone:58,contact:45,bank:100,account:56,signDate:10};
 const common={project:100,address:180,number:48,tax:6,invoice:64,payment:360,dispute:320,effective:200,
  copiesA:3,copiesB:3,extra:3000,attachments:800};
 const spec={
  service:{start:10,end:10,sumpScope:3,sumpPrice:8,sumpDetail:360,sumpFee:15,instalments:3,cycle:36,
   billContact:90,billAddress:220,conditions:480,workTime:180,annex:1200},
  sump:{job:140,term:200,qty:7,unit:15,basis:5,conditions:480},
  pump:{job:140,term:200,equipment:500,gross:15,firstName:20,firstRate:6,paidTo:6,firstWhen:170,release:240,
   warranty:200,exceptions:360,acceptRule:480}
 };
 const quoteKeys={label:48,mode:5,count:7,times:4,price:15};
 const pointKeys={count:5,capacity:30,where:84};
 const options={sumpScope:['','no','yes'],sumpPrice:['','included','extra'],basis:['','net','gross'],mode:['unit','flat']};
 const long=new Set('extra attachments payment dispute effective annex sumpDetail conditions workTime term equipment firstWhen release warranty exceptions acceptRule'.split(' '));
 const dates=['start','end','signDate'];
 const priceKeys=['gross','price','sumpFee','unit'],percentKeys=['tax','firstRate','paidTo'];
 const integers=['qty','count','times','instalments','copiesA','copiesB'];
 const digits=s=>s.replace(/[０-９]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-65248)).replace(/．/g,'.');
 const fields=type=>({...common,...spec[type]});
 const quote=(label='',mode='unit')=>({label,mode,count:'',times:'',price:''});
 const point=()=>({count:'',capacity:'',where:''});
 const empty=defs=>Object.fromEntries(Object.keys(defs).map(k=>[k,'']));
 const isObject=o=>o&&typeof o==='object'&&!Array.isArray(o);
 function blank(type='service'){
  check(variants.includes(type),'请在年度清掏、集水井清掏或水泵采购安装中选择合同类型。');
  const terms=Object.fromEntries(Object.entries(types[type].terms).map(([k,t])=>[k,t.value]));
  const q={type,...empty(fields(type)),a:empty(party),b:empty(party),terms,watermark:true};
  if(type==='service'){
   q.quotes=[quote('化粪池清掏'),quote('污水井及管道疏通','flat')];
   q.points=Array.from({length:4},point);
  }
  return q;
 }
 function read(obj,defs,base,multi=false){
  check(isObject(obj),'合同字段应为对象。');
  for(const k of Object.keys(obj))check(Object.hasOwnProperty.call(defs,k),'未知合同字段 '+k);
  const out={...base};
  for(const [k,v] of Object.entries(obj)){
   check(typeof v==='string'&&v.length<=defs[k],'合同字段缺失或过长 '+k);
   const s=clean(v).replace(/\t/g,' ');
   check(multi||long.has(k)||!s.includes('\n'),'请使用单行合同字段 '+k);
   if(!multi&&options[k])check(options[k].includes(s),'请核对计价选项 '+k);
   if(dates.includes(k))check(!s||dateOK(s),'请核对合同日期。');
   out[k]=integers.includes(k)||priceKeys.includes(k)||percentKeys.includes(k)?digits(s.trim()):s;
  }
  return out;
 }
 function normalize(d,strict=false){
  const c=d.contract;
  check(d.layout==='report'&&d.standard==='company'&&!d.showDate&&!d.date,'请使用合同专用版式。签订日期请分别填写。');
  check(!d.rows.length&&!['body','to','issuer','dept','number','contact','attachments','afterTable','closing','scope','period','masthead'].some(k=>d[k].trim()),'项目合同请使用合同专用字段，通用正文和附件不会套入合同。');
  check(isObject(c)&&variants.includes(c.type),'请指定合同类型。');
  const q=blank(c.type),f=fields(c.type);
  const raw={};
  for(const k of Object.keys(c)){
   check(Object.hasOwnProperty.call(q,k),'该合同不适用字段 '+k);
   if(Object.hasOwnProperty.call(f,k))raw[k]=c[k];
  }
  Object.assign(q,read(raw,f,{}));
  for(const k of ['a','b'])if(c[k]!==undefined)q[k]=read(c[k],party,q[k]);
  if(c.type!=='service')check(!q.a.bank.trim()&&!q.a.account.trim(),'该类合同不设甲方开票账户，请改在补充约定中列明。');
  if(c.watermark!==undefined){check(typeof c.watermark==='boolean','请核对水印选项。');q.watermark=c.watermark}
  if(c.terms!==undefined){
   q.terms=read(c.terms,Object.fromEntries(Object.keys(q.terms).map(k=>[k,6000])),q.terms,true);
   check(Object.values(q.terms).join('').length<=40000,'合同条款过长，请将详细清单另附。');
  }
  if(c.type==='service')for(const [key,defs,max,init] of [['quotes',quoteKeys,40,quote],['points',pointKeys,200,point]]){
   if(c[key]===undefined)continue;
   check(Array.isArray(c[key])&&c[key].length>=1&&c[key].length<=max,'合同明细行数应为 1 至 '+max+' 行。');
   q[key]=c[key].map(row=>read(row,defs,init()));
  }
  if(strict){
   const {errors}=calculate(q);
   check(!errors.length,errors[0]);
  }
  return q;
 }
 const title=q=>types[q.type].title;
 const job=q=>q.type==='service'?q.project.trim():(q.job.trim()||(q.project.trim()||'____________')+types[q.type].suffix);
 const fileName=q=>[q.number.trim(),q.type==='service'?q.project.trim():q.job.trim()||q.project.trim(),title(q)].filter(Boolean).join('-');
 function style(q){
  const annual=q.type==='service',side=annual?1588:1800,top=annual?1580:1540;
  return {geo:{w:11906,h:16838,l:side,r:side,t:top,b:1440,header:851,footer:annual?567:992,width:11906-2*side,safeBottom:1440,printTop:top},
   size:14,line:annual?520:q.type==='sump'?440:460,family:'宋体',indent:2};
 }
 const max=99999999999999n;
 const cash=n=>n==null?'':String(n/100n)+'.'+String(n%100n).padStart(2,'0');
 const percent=n=>cash(n).replace(/\.?0+$/,'');
 const round=(a,b)=>(a+b/2n)/b;
 function uppercase(n){
  if(n==null)return '';
  check(n>=0n&&n<=max,'金额超出人民币大写范围。');
  const num='零壹贰叁肆伍陆柒捌玖',unit=['','拾','佰','仟'],large=['','万','亿'];
  const integer=String(n/100n),j=Number(n/10n%10n),f=Number(n%10n);
  let value='',zero=false;
  for(let i=0;i<integer.length;){
   const pos=integer.length-1-i,len=pos%4+1,block=integer.slice(i,i+len);
   i+=len;
   for(let a=0;a<block.length;a++){
    if(block[a]==='0'){zero=!!value;continue}
    value+=(zero?'零':'')+num[block[a]]+unit[block.length-1-a];zero=false;
   }
   if(Number(block))value+=large[Math.floor(pos/4)];
  }
  return (value||'零')+'元'+(j?num[j]+'角':f&&value?'零':'')+(f?num[f]+'分':j?'':'整');
 }
 function calculate(q){
  const errors=[],notes=[],totals={},rows=[];
  function decimal(s,label,rate=false){
   if(!s)return null;
   if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(s)){errors.push(label+'请填非负数，最多两位小数。');return null}
   const [a,b='']=s.split('.'),v=BigInt(a)*100n+BigInt(b.padEnd(2,'0'));
   if(rate&&v>10000n){errors.push(label+'不能超过 100%。');return null}
   return v;
  }
  function positive(s,label){
   if(!s)return null;
   if(!/^\d+$/.test(s)||!Number(s)){errors.push(label+'请填正整数。');return null}
   return BigInt(s);
  }
  function limit(n){
   if(n!=null&&n>max){errors.push('金额超出 999999999999.99 元，请核对数量和单价。');return null}
   return n;
  }
  const tax=decimal(q.tax,'税率',true);
  let gross=null,net=null;
  if(q.type==='service'){
   if(q.start&&q.end&&q.start>q.end)errors.push('合同结束日期早于开始日期。');
   const names=new Set();
   q.quotes.forEach((line,i)=>{
    const label='报价第 '+(i+1)+' 行',name=line.label.trim();
    if(name&&names.has(name))notes.push('同名报价请核对服务范围，避免重复计费。');
    if(name)names.add(name);
    if(!name&&(line.price||line.count||line.times))errors.push(label+'缺少服务项目名称。');
    if(/集水井/.test(name))errors.push(label+'涉及集水井，请用单独的集水井计价栏，避免重复计费。');
    let n=decimal(line.price,label+'金额');
    if(line.mode==='unit'){
     const count=positive(line.count,label+'数量'),times=positive(line.times,label+'频次');
     n=n!=null&&count&&times?limit(n*count*times):null;
    }else if(line.count||line.times)errors.push(label+'为包干计价，请清除数量和次数。');
    rows.push(cash(n));
   });
   const separate=q.sumpScope==='yes'&&q.sumpPrice==='extra';
   const complete=q.sumpScope==='no'||q.sumpScope==='yes'&&q.sumpPrice;
   if(q.sumpScope!=='yes'&&(q.sumpPrice||q.sumpDetail.trim()||q.sumpFee))errors.push('请核对集水井服务范围，清除不适用的计价和说明。');
   if(!separate&&q.sumpFee)errors.push('集水井未选单独计费，请核对该项金额。');
   if(separate)rows.push(cash(decimal(q.sumpFee,'集水井年费')));
   if(!complete)notes.push('请明确地下室集水井是否纳入年度服务及计价方式。');
   if(q.sumpScope==='yes'&&!q.sumpDetail.trim())notes.push('请补充集水井范围、频次及对应的费用项目。');
   if(rows.every(Boolean)){
    const sum=limit(rows.reduce((a,s)=>a+BigInt(s.replace('.','')),0n));
    totals.subtotal=cash(sum);
    if(complete)gross=sum;
   }else notes.push('报价未填全，未填项目不按零计。');
   const count=positive(q.instalments,'付款期数');
   if(gross!=null&&count){
    const piece=gross/count;
    totals.each=cash(piece);totals.last=cash(gross-piece*(count-1n));
   }
   const points=q.points.map((x,i)=>positive(x.count,'点位表第 '+(i+1)+' 行数量'));
   if(points.every(Boolean)){
    const n=points.reduce((a,b)=>a+b,0n);totals.points=String(n);
    const pits=q.quotes.filter(r=>r.mode==='unit'&&r.label.includes('化粪池'));
    if(pits.length===1&&/^\d+$/.test(pits[0].count)&&BigInt(pits[0].count)!==n)
     errors.push('化粪池报价数量与点位表合计 '+n+' 个不一致。');
   }else if(q.points.some(x=>x.count||x.where.trim()||x.capacity.trim()))notes.push('点位表有数量未填，请核对报价和附件。');
  }else if(q.type==='sump'){
   const qty=positive(q.qty,'集水井数量'),unit=decimal(q.unit,'单价');
   if(!q.basis)notes.push('请选定集水井单价是否含税。');
   if(qty&&unit!=null&&q.basis){
    if(q.basis==='net'){
     net=limit(qty*unit);
     if(net!=null&&tax!=null)gross=limit(net+round(net*tax,10000n));
    }else gross=limit(qty*unit);
   }
  }else{
   gross=decimal(q.gross,'含税总价');
   const first=decimal(q.firstRate,'首款比例',true),to=decimal(q.paidTo,'验收累计比例',true);
   if(first!=null&&to!=null&&first>to)errors.push('验收累计比例不能低于首款比例。');
   else{
    if(to!=null)totals.holdRate=percent(10000n-to);
    if(gross!=null){
     const advance=first==null?null:round(gross*first,10000n);
     const at=to==null?null:round(gross*to,10000n);
     totals.first=cash(advance);totals.cumulative=cash(at);
     totals.balance=cash(advance==null||at==null?null:at-advance);
     totals.hold=cash(at==null?null:gross-at);
    }
   }
   if(first&&!q.firstName.trim())notes.push('请按约定填写首款性质。');
   if(!q.acceptRule.trim())notes.push('请明确验收生效条件，核对书面确认与投入使用的关系。');
   if(/书面/.test(q.acceptRule)&&/使用.*视为/.test(q.acceptRule))notes.push('验收条件同时提及书面确认与使用视为验收，请复核。');
  }
  if(gross!=null&&net==null&&tax!=null)net=round(gross*10000n,10000n+tax);
  Object.assign(totals,{gross:cash(gross),net:cash(net),tax:cash(net==null||gross==null?null:gross-net),upper:uppercase(gross)});
  const a=positive(q.copiesA,'甲方份数'),b=positive(q.copiesB,'乙方份数');
  if(a&&b)totals.copies=String(a+b);
  if(!q.a.name.trim()||!q.b.name.trim())notes.push('请核对签约双方全称、授权及收款账户。');
  if(q.a.name.trim()&&q.a.name.trim()===q.b.name.trim())errors.push('甲乙双方名称相同，请核对。');
  if(!q.tax)notes.push('税率尚未填写，不推定税率。');
  return {totals,rows,errors,notes};
 }
 return {kind,types,variants,party,fields,quoteKeys,pointKeys,quote,point,integers,priceKeys,percentKeys,dates,long,
  digits,cash,blank,normalize,job,title,fileName,style,calculate,uppercase};
})();
if(typeof module!=='undefined')module.exports=projectContract;

// The same section sequence drives print, preview, DOCX and the portable skill.
function writeContract(d,api,{text,items,cnDate}){
 const q=d.contract,def=api.types[q.type],annual=q.type==='service',sump=q.type==='sump';
 const {geo,size,line,family}=api.style(q),{totals:t,rows}=api.calculate(q);
 const show=(v,n=12)=>String(v??'').trim()||'_'.repeat(n);
 const value=(k,n)=>show(q[k],n);
 const money=k=>show(t[k],10);
 const day=s=>cnDate(s)||'______年____月____日';
 const dateNames='一 二 三 四 五 六 七 八 九 十 十一 十二'.split(' ');
 const write=(s,field,opts={})=>text(s,'ct'+field,{indent:2,flow:true,align:s.includes('___')?'left':'both',...opts});
 const lineText=(s,field,opts={})=>write(s,field,{indent:0,align:'left',...opts});
 let section=0,num=0;
 function heading(){
  const title=def.headings[section++];
  num=0;
  lineText((annual?dateNames[section-1]+'、':'第'+section+'条　')+title,'section'+section,
   {role:'heading',bold:true,keep:true,together:true,before:100,after:30});
 }
 function each(s,key,numbered=true){
  const a=show(s,32).split('\n').map(x=>x.trim()).filter(Boolean);
  for(const v of a){
   let prefix='';
   if(numbered){num++;prefix=annual?num+'、':section+'.'+num+'　'}
   write(prefix+v,key);
  }
 }
 const term=(key,numbered=true)=>each(q.terms[key],key,numbered);
 const entry=(label,s,key)=>write(section+'.'+(++num)+'　'+label+'：'+s,key);
 const plain=(label,s,key,opts)=>lineText(label+'：'+s,key,opts);
 const grid=(field,widths,rows)=>items.push({type:'grid',contract:true,field:'ct'+field,widths,rows,heights:rows.map((_,i)=>i?520:490)});
 if(q.number.trim())lineText('合同编号：'+value('number'),'number',{align:'right',size:11,line:340,keep:true});
 lineText(def.title,'project',{role:'title',size:annual?22:18,line:annual?730:600,bold:true,keep:true,together:true,align:'center',before:80,after:annual?240:80});
 if(!annual)lineText('（'+api.job(q)+'）','job',{size:15,line:460,bold:true,align:'center',keep:true,together:true,after:200});
 for(const side of ['a','b']){
  const p=q[side],a=side==='a',label=a?'甲方':'乙方';
  const party=(k,name,len=28,more={})=>plain(name,show(p[k],len),side+k,{keep:k!=='phone',...more});
  party('name',label,28,{bold:true,before:a?0:120});
  party('code','统一社会信用代码',24);
  party('address',annual?'住所':'联系地址',30);
  party('rep',a?'负责人 / 授权代表':'法定代表人 / 授权代表',14);
  if(p.contact.trim())party('contact','联系人',18);
  party('phone','联系电话',22,{after:120});
 }
 write('经甲乙双方协商，甲方将'+(annual?value('project')+'的清掏服务':api.job(q))+'委托乙方承担。双方就有关事项约定如下。','project',{keep:true});
 const price='含税总价为人民币'+show(t.upper,18)+'（小写￥'+money('gross')+'），税率'+value('tax',4)+'%，不含税金额'+money('net')+'元，税额'+money('tax')+'元。';
 const account=()=>{
  plain('乙方收款户名',show(q.b.name,24),'bname',{keep:true});
  plain('开户行',show(q.b.bank,28),'bbank',{keep:true});
  plain('银行账号',show(q.b.account,26),'baccount');
 };
 const copies='本合同一式'+show(t.copies,3)+'份，甲方执'+value('copiesA',3)+'份，乙方执'+value('copiesB',3)+'份。';
 const ending=()=>{
  term('delivery');
  each('生效条件：'+value('effective',30),'effective');
  each(copies,'copiesA');
  term('supplement');
  if(q.extra.trim())each(q.extra,'extra');
  if(!annual&&q.attachments.trim())each('附件：'+q.attachments.trim(),'attachments');
 };
 const annexName=value('project')+'化粪池、污水井清掏项目一览表';
 if(annual){
  heading();
  plain('项目名称',value('project',28),'project');
  plain('坐落位置',value('address',28),'address');
  heading();
  term('scope',false);
  const scope=q.sumpScope==='no'?'不纳入本合同服务范围。':q.sumpScope==='yes'?
   '纳入本合同服务范围，'+(q.sumpPrice==='extra'?'年度费用单列':q.sumpPrice==='included'?'费用包含在现有报价内，不重复计费':'计价方式____________')+'。范围、频次及费用归属：'+value('sumpDetail',24):
   '是否纳入年度服务及计价方式________________________。';
  write('地下室集水井：'+scope,'sumpScope');
  heading();term('quality');
  heading();term('mode',false);
  heading();term('rightsA');
  heading();term('rightsB');
  heading();term('hours');
  each('作业时段及应急响应：'+value('workTime',24),'workTime');
  heading();
  write('本合同年度服务费'+price,'price',{keep:true});
  const list=q.quotes.map((r,i)=>[show(r.label,6),r.mode==='unit'?show(r.count,3):'包干',r.mode==='unit'?show(r.times,3):'—',
   r.mode==='unit'?show(r.price,6):'—',show(rows[i],6)]);
  if(q.sumpScope==='yes'&&q.sumpPrice==='extra')list.push(['地下室集水井清掏','包干','—','—',show(rows[rows.length-1],6)]);
  grid('quotes',[2570,1120,1060,1900,2080],[['服务项目','数量','次/年','含税单价（元）','含税合价（元）'],...list,['报价合计','—','—','—',show(t.subtotal,6)]]);
  term('costScope',false);
  heading();
  const split=q.instalments==='1'?'一次支付'+money('each')+'元':t.each&&t.last!==t.each?
   '前'+(Number(q.instalments)-1)+'期每期支付'+money('each')+'元，末期支付'+money('last')+'元':'每期支付'+money('each')+'元';
  each('按'+value('cycle',8)+'结算，共'+value('instalments',3)+'期，'+split+'。付款条件及时限：'+value('payment',24),'payment');
  term('billing');
  each('发票类型：'+value('invoice',20),'invoice');
  account();
  plain('请款联系人及电话',value('billContact',20),'billContact',{after:80});
  lineText('甲方开票信息','aname',{keep:true});
  for(const [label,s,k] of [['公司名称',q.a.name,'aname'],['纳税人识别号',q.a.code,'acode'],['地址及电话',q.billAddress,'billAddress'],['开户行',q.a.bank,'abank'],['银行账号',q.a.account,'aaccount']])
   plain(label,show(s,24),k,{keep:k!=='aaccount'});
  heading();each('合同期限自'+day(q.start)+'起至'+day(q.end)+'止。','start');
  term('breach');each(value('conditions',32),'conditions');
  heading();each('争议解决方式：'+value('dispute',28),'dispute');ending();
  heading();each('《'+annexName+'》','points');
  if(q.attachments.trim())each(q.attachments,'attachments');
 }else{
  heading();
  entry(sump?'项目名称':'工程名称',api.job(q),'job');
  if(q.project.trim()&&q.job.trim()&&!q.job.includes(q.project.trim()))plain('所属项目',value('project'),'project');
  entry(sump?'服务地点':'工程地点',value('address',24),'address');
  if(sump)entry('服务范围',show(q.terms.scope,24)+'　本次约定清掏集水井'+value('qty',5)+'个。','scope');
  entry(sump?'服务期限':'工期',value('term',30),'term');
  entry('质量标准',show(q.terms.quality,30),'quality');
  if(sump){
   for(const [key,label] of [['content','服务内容'],['exclusions','不包含内容'],['mode','承包方式']])entry(label,show(q.terms[key],30),key);
   const basis=q.basis==='net'?'不含税':q.basis==='gross'?'含税':'________';
   entry('合同价款','按'+value('qty',5)+'个集水井、'+basis+'单价'+value('unit',8)+'元/个计算。'+price,'price');
   entry('付款方式及账户',value('payment',30)+'　发票类型：'+value('invoice',20),'payment');
   account();
  }else{
   entry('合同价款',price,'price');
   entry('施工内容',show(q.terms.content,30)+'　设备名称、品牌、型号及数量：'+value('equipment',26),'content');
   entry('施工要求',show(q.terms.methods,30),'methods');
   entry('调试及资料要求',show(q.terms.documents,30),'documents');
   entry('付款方式','发票类型为'+value('invoice',18)+'，付款安排如下。','invoice');
   write('（1）首款性质为'+value('firstName',8)+'，占合同含税总价的'+value('firstRate',4)+'%，金额为'+money('first')+'元。支付条件及时限：'+value('firstWhen',22),'firstRate');
   write('（2）验收后累计支付至合同含税总价的'+value('paidTo',4)+'%，累计金额为'+money('cumulative')+'元，扣除约定首款后本次应付'+money('balance')+'元。支付条件及时限：'+value('payment',22),'paidTo');
   write('（3）质保金占合同含税总价的'+show(t.holdRate,4)+'%，金额为'+money('hold')+'元。支付条件及时限：'+value('release',22),'release');
   if(q.b.bank.trim()||q.b.account.trim())account();
  }
  heading();term('rightsA');
  heading();term('rightsB');
  heading();term('site');
  if(!sump){
   entry('质保期及起算时间',value('warranty',24),'warranty');
   entry('质保范围及响应',show(q.terms.warrantyScope,26),'warrantyScope');
   entry('质保除外情形',value('exceptions',24),'exceptions');
  }
  heading();term('acceptance');
  if(sump)term('reduction');
  else entry('验收生效条件',value('acceptRule',36),'acceptRule');
  heading();
  if(sump){term('breach');each(value('conditions',30),'conditions')}
  each('争议解决方式：'+value('dispute',28),'dispute');
  heading();ending();
 }
 // Keep a short closing article and the signature block on the same page.
 for(let i=items.length-1,chars=0;i>=Math.max(0,items.length-6);i--){
  const item=items[i];
  if(item.type!=='p'||(chars+=item.text.length)>260)break;
  item.keep=true;
  if(item.role==='heading')break;
 }
 lineText('（以下无正文）','sign',{keep:true,align:'center',before:160,after:180,size:12,line:400});
 const signature=['甲','乙'].map((role,i)=>[role+'方（盖章）：','授权代表：',...(annual?['经办人：']:[]),'日期：'+day(i?q.b.signDate:q.a.signDate)]);
 items.push({type:'contractSign',field:'ctsign',signature});
 if(annual){
  lineText('附件一','points',{pageBefore:true,bold:true,keep:true});
  lineText(annexName,'points',{align:'center',size:16,bold:true,line:540,keep:true,together:true,after:180});
  grid('points',[760,2210,1260,1510,2990],[['序号','项目名称','数量（个）','容积或编号','位置'],...q.points.map((r,i)=>[String(i+1),show(q.project,8),show(r.count,3),show(r.capacity,4),show(r.where,8)])]);
  if(t.points)lineText('化粪池合计：'+t.points+'个。','points',{keep:true});
  lineText('清掏频次及工作要求','frequency',{bold:true,before:180,keep:true});
  num=0;term('frequency');each(value('annex',34),'annex');
 }
 const headingText=(d.branding?'深圳市北方物业管理有限公司湖南分公司':'')+'费用合同';
 return {project:true,contract:q.type,kind:d.kind,subject:api.fileName(q),embed:d.embed,geo,size,line,family,items,
  no:q.number.trim(),record:false,header:{branding:d.branding,watermark:q.watermark,code:headingText},
  pageStyle:d.pageStyle==='total'&&annual?'single':d.pageStyle,date:''};
}
if(typeof module!=='undefined')module.exports=writeContract;

// Resident messages share one set of fields. Only the chat rendition uses emoji.
// Status statements are positive choices. New/blank forms never claim past work.
const residentNotices=(()=>{
 const {today,dateOK}=typeof module!=='undefined'&&module.exports?require('./letter.js'):letterTools;
 const lift='电梯保养通知',pest='全域消杀温馨提示',pause='节假日装修停工通知',water='装修用水防渗漏温馨提示';
 const decor='装修施工温馨提示';
 const codes=['Lift','Pest','Pause','Water','Decor'];
 const kinds=[lift,pest,pause,water,decor],group='业主通知与提示';
 const dayFields=new Set(['issued','workDate','firstDay','lastDay']),times=new Set(['start','end']);
 const switches=Object.fromEntries(Array.from({length:5},(_,i)=>['show'+(i+1),{yes:'列入提示',no:'本户不涉及'}]));
 const choices={...switches,
  reserve:{pending:'尚未确认保留数量',one:'已确认每单元保留一部',custom:'自填通行安排'},
  phase:{planned:'作业前通知',done:'作业后播报（确认已完成）'},
  bait:{pending:'未确认投放',yes:'确认已投放灭鼠防虫药剂'},
  staffed:{pending:'未确认值守安排',yes:'已确认各部门在岗值守'}
 };
 const closingFields={issuer:'落款单位',issued:'发布日期'};
 const hello='尊敬的各位业主、住户：';
 const centers=['紫境雅苑','融泽府'].map(project=>({project,center:project+'客户服务中心'}));
 const defaults={issuer:centers[1].center,issued:''};
 function greeting(raw,project){
  return raw.replace(/^(尊敬的)(?:融泽府|紫境雅苑)?((?:各位)?业主(?:、住户)?[：:]?)$/,'$1'+project+'$2');
 }
 function applyCenter(kind,q,site){
  const {project,center}=site,values={issuer:center,salutation:greeting(q.salutation,project)},warnings=[];
  const other=centers.find(s=>s.project!==project);
  if(q.issuer.includes(other.project)||q.place?.includes(other.project)){
   if(kind===lift){
    if(q.place==='融泽府12栋'||q.place===other.project+'____栋')values.place=project+'____栋';
    else if(q.place.includes(other.project))warnings.push('自填保养地点仍有其他项目名称，请修改。');
    if(q.reserve==='one')values.reserve='pending';
    warnings.push('请重新核对保养楼栋、时段和通行安排。');
   }
   if(defs.get(kind).standardNotice&&(q.site||q.schedule))warnings.push('原有通知时间及范围将保留，请核对新项目的安排。');
   if(q.phone?.trim()){values.phone='';warnings.push('将清空另一项目的热线，请填写本项目的公开号码。')}
   if(kind===pause&&q.staffed==='yes'){values.staffed='pending';warnings.push('请重新确认值守安排。')}
   if(kind===pest&&q.phase==='done'){values.phase='planned';warnings.push('消杀状态将恢复为作业前通知，请重新确认。')}
   if(kind===decor&&(q.room||q.photos.length))warnings.push('原有房号和照片将保留，请核对是否属于同一项目。');
  }
  if(kind===lift&&!q.place.trim())values.place=project+'____栋';
  return {values,warnings};
 }
 const numbered=(n,word)=>Object.fromEntries(Array.from({length:n},(_,i)=>['item'+(i+1),word+' '+(i+1)]));
 const defs=new Map();
 function add(kind,labels,initial,guide){
  defs.set(kind,{kind,labels:{...labels,...closingFields},initial:{...defaults,...initial},guide,resident:true});
 }
 add(lift,{workDate:'保养日期',start:'开始时间',end:'结束时间',place:'保养地点及楼栋',company:'维保单位',reserve:'轮流维保安排',access:'通行安排',
  salutation:'称呼',...numbered(5,'保养内容'),thanks:'结束语'},
  {salutation:hello,workDate:'',start:'14:00',end:'16:00',place:'融泽府12栋',company:'电梯维保单位',reserve:'pending',access:'',
   item1:'检查电梯控制柜及井道内设备的运行情况。',
   item2:'清洁轿厢内外的按钮、镜面等设施。',
   item3:'检查电梯门的开闭情况及感应功能，按需调整。',
   item4:'检查电梯上行、下行速度及运行情况，按需调整。',
   item5:'检查紧急报警装置和应急照明的工作情况。',
   thanks:'由此给您带来不便，敬请谅解！'},
  '维保 例行保养 梯控 维护时间 轮流保养 保留电梯 通行安排');
 add(pest,{phase:'作业状态',workDate:'消杀日期',site:'消杀范围',bait:'药剂投放情况',salutation:'称呼',...numbered(3,'温馨提醒'),thanks:'结束语'},
  {phase:'planned',workDate:'',site:'园区公共区域、绿化带、楼道及隐蔽角落',bait:'pending',salutation:hello,
   item1:'消杀后绿植表面可能残留药剂，请勿触摸、采摘花草。',
   item2:'请勿靠近药剂投放点，不要触碰、捡拾药剂。',
   item3:'请照看好老人和孩子，牵好宠物，避免宠物啃食绿植或在隐蔽角落逗留。',
   thanks:'用心守护家园环境，愿您尽享静谧雅致生活！'},
  '管家播报 消杀 除四害 灭蚊虫 药剂 绿植 宠物');
 add(pause,{holiday:'节日名称',firstDay:'停工首日（含）',lastDay:'停工末日（含）',range:'停工范围',phone:'服务中心热线（选填）',
   staffed:'值守情况',salutation:'称呼',cleanup:'节前安排',cooperate:'配合事项',blessing:'祝福语（留空自动生成）'},
  {holiday:'国庆',firstDay:'',lastDay:'',range:'园区内所有装修施工作业',phone:'',staffed:'pending',salutation:hello,
   cleanup:'请正在装修的业主及施工单位提前安排工期，节前完成现场清理和物料归置，关闭施工用水、用电，落实现场安全防护措施。',
   cooperate:'请严格遵守假期停工安排，相互转告、共同监督，一起维护安静舒适的居住环境。',blessing:''},
  '国庆 春节 中秋 假期 禁止施工 暂停装修 节前清场 停工时间 热线 值守');
 add(water,{salutation:'称呼',intro:'提醒事由',...numbered(3,'注意事项'),thanks:'结束语'},
  {salutation:'尊敬的融泽府业主：',issuer:'融泽府物业服务中心',
   intro:'您好！为避免装修过程中因大量用水发生渗漏、影响邻里，现温馨提醒：',
   item1:'请勿将楼板直接当作防水层使用，请勿在室内大面积冲水或浸泡地面。',
   item2:'地面清洗、打磨等作业时，请做好防水保护，及时清理积水，避免积水通过楼板缝隙渗漏至楼下。',
   item3:'卫生间、厨房等区域施工前，请按装修管理要求做好相关防护。',
   thanks:'感谢您的理解与配合，共同维护安全、舒适的居住环境。'},
  '装修用水 楼板渗漏 防水 楼下 邻里 清洗 打磨 积水 厨房 卫生间');
 add(decor,{room:'楼栋及房号（选填）',salutation:'称呼',intro:'开场说明',...numbered(5,'提醒事项'),
   ...Object.fromEntries(Object.keys(switches).map((k,i)=>[k,['飘窗及企口','防水与闭水试验','空调外机','阳台检修口','飘窗底部防水'][i]])),
   thanks:'结束语'},
  {room:'',salutation:'业主您好！',intro:'您家装修有以下事项需要提醒，请您和施工人员一起核对：',
   item1:'飘窗企口涉及外墙连接部位，请勿擅自拆改，也不要使用电锤等工具强行凿除。如有设计调整需求，请先核对图纸和允许施工的范围，避免开裂、渗水。',
   item2:'厨房、卫生间、阳台等原有防水层如因施工受到影响，请按设计要求恢复防水，并做好闭水试验及检查记录。',
   item3:'空调外机须安装在原设计的设备平台内，严禁外挑或搭出设备平台。',
   item4:'阳台存水弯处封板前，请预留检修口，方便后续检查和维修。',
   item5:'如需处理飘窗底部防水，请联系物业，物业可协助联系开发单位核实处理方案。',
   ...Object.fromEntries(Object.keys(switches).map(k=>[k,'yes'])),thanks:'感谢您的理解与配合！'},
  '单户装修提醒 飘窗 企口 设备平台 厨卫防水 闭水试验 空调外机 存水弯 检修口');
 defs.get(decor).photo='photos';
 // One source of truth for the picker, editor, chat, DOCX and Word re-import.
 const scenarios=[
  ["Supply","设施维护","计划停水通知","计划停水","因供水设施检修需要，以下区域拟暂停供水。","请根据家庭需要提前安排用水。","停水期间请留意家中用水设备的状态，外出前确认水龙头已关闭。","恢复供水后如发现水压或水质异常，请及时联系客户服务中心。"],
  ["Power","设施维护","计划停电通知","计划停电","因供电设施检修需要，以下区域拟暂停供电。","请提前保存电子设备中的工作资料，合理安排用电。","如家中有需要持续供电的设备，请提前做好安排，必要时联系管家。","电梯及门禁的通行安排请以现场指引为准。"],
  ["Tank","设施维护","二次供水水箱清洗通知","二次供水水箱清洗","为维护二次供水设施，拟分区开展水箱清洗作业。","作业期间供水可能受到影响，请提前安排生活用水。","请留意本楼栋供水调整信息，具体恢复时间以现场通知为准。","如有用水异常，请告知管家所在楼栋、楼层和具体情况。"],
  ["Drain","设施维护","排水管道疏通通知","排水管道疏通","为保持公共排水管道畅通，拟开展管道检查及疏通作业。","作业区域周边请勿堆放杂物或停放车辆。","如需入户配合，管家将另行联系，请先核实上门人员身份。","如发现排水不畅或返水，请及时反馈具体位置。"],
  ["Access","设施维护","门禁系统维护通知","门禁系统维护","为改善通行体验，拟对门禁系统进行维护。","维护期间部分出入口可能短时无法使用，请按现场指引通行。","请勿替陌生人员刷卡开门。","如维护结束后仍无法通行，请联系管家协助处理。"],
  ["Alarm","设施维护","消防设施检测通知","消防设施检测","拟对园区消防设施开展例行检测，部分区域可能出现短时测试声响。","请留意现场工作人员和广播的指引，保持疏散通道畅通。","如发现烟雾、明火等异常情况，请立即报警并及时疏散，切勿自行认定为测试。"],
  ["Garage","车辆与通行","地下车库清洗通知","地下车库清洗及车辆临时移位","为便于清洗车库地面，拟分区安排清洗作业。","请在作业开始前将涉及区域的车辆临时移至允许停放的位置。","请避开正在清洗的区域，慢行并留意地面湿滑。","如车辆暂时无法移动，请提前与管家联系。"],
  ["Road","车辆与通行","道路临时封闭通知","园区道路临时封闭","因园区道路施工作业需要，拟对以下路段实施临时通行调整。","请提前规划出行路线，按现场指引绕行。","请勿将车辆停放在临时通道、转弯处和施工围挡旁。","如有搬家、送货等需求，请提前联系管家协调通行。"],
  ["Bike","车辆与通行","电动自行车停放充电温馨提示","电动自行车规范停放及充电","为保障公共通行和用电安全，温馨提醒大家：","请将电动自行车停放在指定区域，保持楼梯间、疏散通道和安全出口畅通。","请使用配套充电设施，勿私拉电线充电。","请勿将电动自行车或其蓄电池带入电梯或住宅内充电。"],
  ["Trees","环境与秩序","园区绿化修剪通知","园区绿化修剪","为维护园区绿化环境，拟开展树木及绿篱修剪作业。","请提前移走作业区域内的车辆和个人物品。","请勿进入作业围挡内，经过附近时请照看好儿童及宠物。","作业期间可能产生短时噪声，敬请谅解。"],
  ["Bulk","环境与秩序","大件垃圾集中清运通知","大件垃圾集中清运","为方便住户处置废旧家具等大件物品，拟安排集中清运。","有清运需求的住户，请提前联系管家确认可接收的物品和投放地点。","请在约定时段送至指定位置，勿将大件物品堆放在楼道或电梯厅。","装修垃圾请按装修管理要求另行办理清运。"],
  ["Passage","环境与秩序","公共通道杂物清理通知","公共通道杂物清理","为保持楼道及公共区域整洁、畅通，请各位住户配合清理个人物品。","请检查自家门前、电梯厅及楼梯间，及时收回鞋柜、纸箱、童车等个人物品。","请勿在疏散通道、安全出口及消防设施前堆放物品。","如大件物品搬运有困难，请提前联系管家协调。"],
  ["Pet","环境与秩序","文明养宠温馨提示","文明养宠","为维护整洁、安静的居住环境，温馨提醒各位养宠家人：","携犬外出请使用牵引绳，主动避让老人、儿童和其他行人。","请随身携带清洁用品，及时清理宠物排泄物。","请照看好宠物，避免持续吠叫影响邻里休息。"],
  ["Noise","装修与服务","装修施工时段通知","装修施工时段及噪声管理","为减少装修作业对邻里休息的影响，请装修业主和施工人员共同遵守本项目施工安排。","请提前告知施工单位允许作业的日期和时段，合理安排工序。","涉及敲击、切割、钻孔等噪声较大的作业，请遵守本项目规定的作业时段。","如需核对特殊日期的施工安排，请在施工前咨询客户服务中心。"],
  ["Window","装修与服务","设备平台封窗温馨提示","规范设备平台封窗样式","为维护建筑外立面整体风貌，请有设备平台封窗需求的业主先核对本项目要求。","施工前请向客户服务中心咨询允许封闭的范围，按要求提交图纸并办理相关手续。","型材、颜色、玻璃、五金件及开启方式请以本项目确认的样式和技术要求为准。","请勿擅自拆改原有窗框、窗台及外立面。"],
  ["Visit","装修与服务","入户查验预约通知","入户查验预约","为便于核对户内待跟进事项，现征集方便入户查验的时间。","请私信专属管家预约时段，并说明拟查验的部位和问题。","请勿在业主群公开房号、电话号码或门锁密码。","入户前请核实工作人员身份。如需改约，请提前联系管家。"],
  ["Cold","天气提醒","低温雨雪冰冻温馨提示","低温雨雪冰冻天气防范","如遇低温、雨雪或道路结冰，请大家关注当地气象预警，提前做好出行和居家安排。","出行请留意台阶、坡道及地库出入口的湿滑路面。","请检查门窗和室外用水设施，如发现漏水或结冰，请及时联系管家。","请留意园区临时通行提示，照看好老人和儿童。"],
  ["Rain","天气提醒","强降雨防范温馨提示","强降雨天气防范","雨季来临，请关注当地气象预警，提前检查门窗及阳台排水情况。","请收好窗台和阳台外侧容易掉落的物品。","请留意地库出入口、低洼路段的积水及临时管控提示。","发现公共区域积水或排水异常时，请向管家反馈位置。"]
 ];
 const timeless=new Set(['Bike','Pet','Cold','Rain','Window']);
 const reminder=new Set([...timeless,'Passage']);
 for(const [code,category,kind,topic,intro,...points] of scenarios){
  const when=!timeless.has(code),title='关于'+topic+(kind.endsWith('提示')?'的温馨提示':'的通知');
  kinds.push(kind);codes.push(code);
  add(kind,{headline:'通知标题',salutation:'称呼',intro:'通知事由',...(when?{schedule:code==='Passage'?'清理时限':'时间安排',site:'涉及范围或地点'}:{}),
    ...numbered(points.length,'注意事项'),phone:'服务中心热线（选填）',thanks:'结束语'},
   {headline:title,salutation:hello,intro,...(when?{schedule:'',site:''}:{}),
    ...Object.fromEntries(points.map((s,i)=>['item'+(i+1),s])),phone:'',thanks:reminder.has(code)?'感谢您的理解与配合！':'由此给您带来不便，敬请谅解。'},
   [category,topic,...points].join(' '));
  Object.assign(defs.get(kind),{category,when,standardNotice:true});
 }
 const itemKey=k=>/^item[1-9]\d{0,5}$/.test(k);
 const standardItems=kind=>Object.keys(defs.get(kind).labels).filter(itemKey);
 // Stable field ids keep formatting attached when rows move. Old drafts have
 // neither a sequence nor extra keys, so continue to use the original order.
 const order=(kind,q)=>q.itemOrder==null?standardItems(kind):q.itemOrder?q.itemOrder.split(','):[];
 const visibleItems=(kind,q)=>order(kind,q).filter(k=>q['show'+k.slice(4)]!=='no');
 function prepareList(kind,target,raw){
  if(!raw||typeof raw!=='object')return;
  const standard=standardItems(kind),names=Object.keys(raw).filter(itemKey);
  if(!Object.prototype.hasOwnProperty.call(raw,'itemOrder')&&!names.some(k=>!standard.includes(k)))return;
  if(raw.itemOrder!==undefined&&(typeof raw.itemOrder!=='string'||raw.itemOrder.length>2200))throw Error('事项顺序格式错误。');
  const ids=raw.itemOrder===undefined?[...new Set([...standard,...names])]:order(kind,raw);
  if(ids.length>200||!ids.every(itemKey)||new Set(ids).size!==ids.length||names.some(k=>!ids.includes(k)))throw Error('请核对通知事项编号与顺序。');
  for(const k of standard)if(!ids.includes(k))delete target[k];
  for(const k of ids)if(!Object.prototype.hasOwnProperty.call(target,k))target[k]='';
  target.itemOrder=ids.join(',');
 }
 function blank(kind,paper=false){
  const q={...defs.get(kind).initial,issued:paper?'':today()};
  if(kind===decor)q.photos=[];
  if(paper){
   q.issuer='';
   if(kind===lift)q.place=q.start=q.end='';
   if(kind===water)q.salutation=hello;
   if(kind===pause)q.holiday='';
  }
  return q;
 }
 function issues(kind,q){
  const problems=[],notes=[];
  for(const k of Object.keys(q)){
   if(choices[k]&&!Object.prototype.hasOwnProperty.call(choices[k],q[k]))problems.push('请核对'+defs.get(kind).labels[k]+'。');
   if(dayFields.has(k)&&q[k]&&!dateOK(q[k]))problems.push('请核对日期。');
   if(times.has(k)&&q[k]&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(q[k]))problems.push('请使用 24 小时制时分。');
  }
  if(kind!==pause&&!visibleItems(kind,q).length)problems.push('请至少保留一条提示。');
  if(kind===pest&&q.bait==='yes'&&!visibleItems(kind,q).includes('item2'))problems.push('删除药剂提醒前请先取消已投放选项。');
  if(defs.get(kind).standardNotice){
   if(!q.headline.trim())problems.push('请填写通知标题。');
   if(defs.get(kind).when&&(!q.schedule.trim()||!q.site.trim()))notes.push('请补充本次时间和范围，未填会保留空白线。');
  }
  if(kind===lift){
   if(q.start&&q.end&&q.end<=q.start)problems.push('保养结束时间须晚于开始时间。');
   if(q.reserve!=='custom'&&q.access.trim())problems.push('请核对自填通行安排。');
   if(q.reserve==='pending')notes.push('未确认轮流维保，通知中不承诺保留电梯数量。');
  }
  if(kind===pest){
   if(q.phase!=='done'&&q.bait==='yes')problems.push('作业前通知不得沿用已投放的表述。');
   if(q.phase==='done'&&q.workDate&&q.issued&&q.workDate>q.issued)problems.push('消杀完成日期不能晚于播报日期。');
   if(q.phase==='done'&&q.workDate>today())problems.push('未来日期不能标为已完成。');
   if(q.phase==='done'&&!q.workDate)problems.push('确认已完成时请填写实际消杀日期。');
  }
  if(kind===pause&&q.firstDay&&q.lastDay&&q.lastDay<q.firstDay)problems.push('停工末日不能早于首日。');
  const begin=q.firstDay||q.workDate;
  if(kind!==water&&q.phase!=='done'&&q.issued&&begin&&begin<q.issued)notes.push('发布日期晚于作业或停工首日，请核对。');
  if(q.issued&&q.issued!==today())notes.push('本稿发布日期并非今天，复用时请更新日期。');
  return {problems,notes};
 }
 const date=s=>s&&dateOK(s)?s.split('-').map(Number).map((v,i)=>v+'年月日'[i]).join(''):'____年__月__日';
 function value(k,v){
  if(dayFields.has(k))return date(v);
  if(times.has(k))return v||'__:__';
  return v.trim()||'________';
 }
 // Store the literal source intervals while expanding. Repeated names, locations
 // and repeated Chinese words can be independently marked in the editor.
 function lines(kind,q,chat=false){
  const out=[];
  function add(id,pattern,role='body'){
   let text='',ranges=[];
   for(const [i,s] of pattern.split(/\{([A-Za-z0-9]+)\}/).entries()){
    if(i%2){
     const v=value(s,q[s]);
     if(v===q[s].trim()&&v)ranges.push([s,text.length,v.length]);
     text+=v;
    }else text+=s;
   }
   out.push({id,pattern,text,role,ranges});
  }
  const salute=()=>add('salutation','{salutation}','hello');
  const list=()=>visibleItems(kind,q).forEach((k,i)=>{
   const emoji=chat&&[lift,decor].includes(kind)&&i<9;
   const extra=kind===pest&&k==='item2'&&q.bait==='yes'&&q.phase==='done'?'园区隐蔽点位已投放灭鼠防虫药剂。':'';
   add(k,(emoji?(i+1)+'️⃣ ':(i+1)+'. ')+extra+'{'+k+'}','item');
  });
  if(kind===lift){
   add('title','关于电梯例行保养的通知','title');salute();
   add('company','{company}将开展电梯例行保养工作。具体安排如下：');
   add('workHead',chat?'⏰ 维护时间':'一、维护时间及地点','head');
   add('workDate','日期：{workDate}','label');
   add('start','时间：{start}—{end}','label');
   add('place','地点：{place}','label');
   add('tasksHead',chat?'🔧 维护内容':'二、维护内容','head');list();
   const reserve=q.reserve==='one'?'物业已协调各单元电梯轮流维保，期间每单元保留一部电梯正常通行。':
    q.reserve==='custom'?'{access}':'保养期间请留意现场提示，提前安排出行。';
   add('reserve',(chat?'🚧 ':'')+reserve,'body');
   add('thanks','{thanks}','close');
  }else if(kind===pest){
   add('title',chat?'🙋‍♂️管家播报·全域消杀温馨提示':pest,'title');
   if(chat)add('broadcast',q.phase==='done'?'📢【园区全域消杀 如约开展】':'📢【园区全域消杀 温馨预告】','head');
   salute();
   const when=q.workDate&&q.workDate===q.issued?'今日':'{workDate}';
   add('site','为改善园区居住环境，减少蚊虫等害虫滋生，'+(q.phase==='done'?when+'已对{site}开展专业消杀作业。':'计划于'+when+'对{site}开展专业消杀作业。'));
   add('reminders',chat?'🎀 温馨提醒各位家人：':'请各位业主、住户注意以下事项：','head');
   list();
   add('thanks','{thanks}'+(chat?'✨':''),'close');
  }else if(kind===pause){
   add('holiday','{holiday}假期禁止施工温馨通知','title');salute();
   add('intro','您好！{holiday}假期将至，为保障各位业主和住户假期休息，营造安静舒适的居住环境，现将装修停工安排通知如下：');
   add('firstDay','{firstDay}至{lastDay}，全面暂停{range}。','strong');
   add('cleanup','{cleanup}');add('cooperate','{cooperate}');list();
   add('phone',(q.staffed==='yes'?'假期物业各部门在岗值守，园区物业服务正常运行。':'')+
    '如需帮助，请联系专属管家'+(q.phone.trim()?'或拨打服务中心热线：{phone}':'')+'。');
   add('blessing',q.blessing.trim()?'{blessing}':'预祝各位业主及家人{holiday}喜乐，阖家安康，万事顺遂！','close');
  }else if(kind===decor){
   if(!chat)add('title',decor,'title');
   if(q.room.trim())add('room','房号：{room}','label');
   salute();add('intro','{intro}');
   list();
   if(q.photos?.length)add('photos','现场位置见附图。','photo');
   add('thanks','{thanks}'+(chat?'[愉快]':''),'close');
  }else if(kind===water){
   if(!chat)add('title',water,'title');
   salute();add('intro','{intro}');list();add('thanks','{thanks}','close');
  }else{
   add('headline','{headline}','title');salute();add('intro','{intro}');
   const def=defs.get(kind);
   if(def.when){
    add('schedule',def.labels.schedule+'：{schedule}','strong');
    add('site','涉及范围：{site}','label');
   }
   list();
   if(q.phone.trim())add('phone','服务中心热线：{phone}','label');
   add('thanks','{thanks}','close');
  }
  if(!chat||kind!==decor){add('issuer','{issuer}','issuer');add('issued','{issued}','date')}
  return out;
 }
 function message(kind,q){
  const rows=lines(kind,q,true);
  return rows.map(({text,role},i)=>{
   const previous=rows[i-1]?.role;
   const tight=role==='date'||role==='label'||role==='item'&&kind!==pest||previous==='hello'||previous==='head';
   return (i===0?'':tight?'\n':'\n\n')+text;
  }).join('');
 }
 function write(kind,q,{text,geo,items}){
  const rows=lines(kind,q);
  const signatureWidth=Math.min(geo.width,Math.max(3500,Array.from(q.issuer.trim()).length*285+200));
  for(const {id,text:s,role,ranges} of rows){
   const top=role==='title',head=role==='head',sign=role==='issuer'||role==='date',list=role==='item',strong=role==='strong';
   text(s,'wf'+id,{noticeKey:'LA_'+codes[kinds.indexOf(kind)]+'_'+id,role:top?'title':head?'heading':sign?'signature':'',sourceSpans:ranges,
    size:top?21:14,line:top?720:sign?490:505,bold:top||head||strong,font:top?'宋体':'仿宋_GB2312',
    align:top||sign?'center':head||role==='hello'||role==='label'||s.includes('____')?'left':'both',
    left:sign?geo.width-signatureWidth:0,indent:['body','close','strong'].includes(role)?2:0,
    before:role==='issuer'?280:head||strong?110:list?38:0,after:top?260:strong?85:0,handLines:s.includes('____'),
    keep:top||head||role==='photo'||role==='hello'||role==='issuer'||role==='close',together:top||sign||head||list,flow:!top&&!sign});
   if(role==='photo')for(let i=0;i<q.photos.length;i+=2){
    const band=q.photos.slice(i,i+2),width=(geo.width-400)/band.length;
    const pics=band.map(photo=>{
     const scale=Math.min(width/photo.w,3000/photo.h);
     return {photo,w:Math.max(1,Math.floor(photo.w*scale)),h:Math.max(1,Math.floor(photo.h*scale))};
    });
    items.push({type:'photoLine',field:'wfphotos',pics,line:Math.max(...pics.map(p=>p.h))+180,keep:i+2>=q.photos.length});
   }
  }
  return items;
 }
 // Bookmark names identify paragraphs only. All values are read back from the
 // actual visible text. Any mismatch falls back to editing the original Word.
 function read(kind,rows,photos){
  const check=ok=>{if(!ok)throw Error('通知内容或段落已变化，请使用“另存 Word”保留原稿。')};
  const raw=new Map(rows);
  check(raw.size===rows.length&&rows.length<=225);
  const q=blank(kind,true),seen=new Map();
  const ids=rows.map(([id])=>id).filter(itemKey);
  if(kind===decor)for(const k of standardItems(kind))if(!ids.includes(k))ids.push(k);
  if(ids.join(',')!==standardItems(kind).join(','))prepareList(kind,q,{itemOrder:ids.join(',')});
  if(defs.get(kind).standardNotice&&raw.has('phone'))q.phone='?';
  function decode(k,v){
   if(dayFields.has(k)){
    if(v==='____年__月__日')return '';
    const m=/^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(v);check(m);
    return m.slice(1).map(x=>x.padStart(2,'0')).join('-');
   }
   return v===(times.has(k)?'__:__':'________')?'':v;
  }
  q.issued=decode('issued',raw.get('issued')||'');
  const lookup=id=>lines(kind,q).find(line=>line.id===id)?.text;
  if(kind===decor){
   q.room=raw.has('room')?'?':'';q.photos=photos;
   for(let i=1;i<=5;i++)q['show'+i]=raw.has('item'+i)?'yes':'no';
  }else if(kind===lift){
   if(lookup('reserve')!==raw.get('reserve')){
    q.reserve='one';
    if(lookup('reserve')!==raw.get('reserve'))q.reserve='custom';
   }
  }else if(kind===pest){
   const message=raw.get('site')||'';
   q.phase=message.includes('，计划于')?'planned':'done';
   if(message.includes('今日')&&message.indexOf('今日')<message.indexOf('对'))q.workDate=q.issued;
   q.bait=/^\d+\. 园区隐蔽点位已投放灭鼠防虫药剂。/.test(raw.get('item2')||'')?'yes':'pending';
  }else if(kind===pause){
   q.phone=raw.get('phone')?.includes('或拨打服务中心热线：')?'?':'';
   q.staffed=raw.get('phone')?.startsWith('假期物业各部门在岗值守')?'yes':'pending';
   const name=raw.get('holiday')||'';
   q.holiday=decode('holiday',name.slice(0,-'假期禁止施工温馨通知'.length));
   if(lookup('blessing')!==raw.get('blessing'))q.blessing='?';
  }
  const rules=lines(kind,q);check(rules.length===rows.length);
  rules.forEach(({id,pattern},i)=>{
   const [key,s]=rows[i],parts=pattern.split(/\{([A-Za-z0-9]+)\}/);
   check(id===key&&s.startsWith(parts[0])&&s.length<2048);
   let at=parts[0].length;
   for(let j=1;j<parts.length;j+=2){
    const k=parts[j],end=parts[j+1],last=j+2===parts.length;
    const stop=last?s.length-end.length:s.indexOf(end,at);
    check(stop>=at&&s.startsWith(end,stop));
    const v=decode(k,s.slice(at,stop));
    check(!seen.has(k)||seen.get(k)===v);
    seen.set(k,v);q[k]=v;at=stop+end.length;
   }
  });
  check(lines(kind,q).every((line,i)=>line.text===rows[i][1]));
  return q;
 }
 return {read,codes,itemKey,order,visibleItems,prepareList,centers,greeting,applyCenter,kinds,group,lift,pest,pause,water,decor,defs,blank,issues,choices,dayFields,times,lines,message,write};
})();
if(typeof module!=='undefined')module.exports=residentNotices;

// One printed record per interview. The topic library suggests questions only.
// Dates, statements, measures, outcomes and signatures all require their own evidence.
const interviewRecord=(()=>{
 const kind='约谈记录表';
 const labels={project:'项目名称',headline:'页眉标题',effectiveOn:'表单生效日期',day:'会议日期',time:'开始时间',venue:'会议地点',subject:'会议名称',mode:'会议形式',
  host:'主持人',recorder:'记录人',organizer:'约谈单位',target:'被约谈单位',attendees:'参会人员',background:'约谈背景及依据',
  disposition:'处理及考核意见',feedback:'反馈与复查要求',feedbackBy:'书面反馈截止日期',reviewer:'复查人',notes:'双方补充意见',attachment:'附件及记录编号'};
 const columns={issue:'问题及依据',reply:'被约谈方说明',action:'整改要求',owner:'责任单位或责任人',deadline:'完成时限'};
 const outlines={
  '保安服务':{name:'秩序维护服务专项约谈',items:['门岗值守及交接班','来访登记与通行管理','公共出入口管理','岗位培训与巡查记录']},
  '电梯服务':{name:'电梯运行与维保服务专项约谈',items:['故障记录及涉及梯号','维保记录与检测材料','通话系统及现场反馈','后续复核与信息公示']},
  '垃圾清运':{name:'垃圾清运服务专项约谈',items:['清运区域、频次和时段','积存点位及清运记录','清运现场保洁与恢复','整改回执与现场复核']}
 };
 const definition={code:'',interview:true,columns,multi:['attendees','background','disposition','feedback','notes','attachment'],entryMulti:['issue','reply','action'],
  guide:'约谈纪要 约谈记录 供应商 外委单位 保安服务 秩序维护 电梯故障 垃圾清运 问题 整改责任 时限 双方签字'};
 const filled=r=>Object.values(r).some(s=>s.trim());
 const title=q=>q.headline.trim()||q.project.trim()+kind;
 function append(q,name){
  if(!Object.hasOwnProperty.call(outlines,name))throw Error('请选择约谈提纲。');
  const outline=outlines[name],issues=new Set(q.entries.map(r=>r.issue.trim()));
  const additions=outline.items.filter(s=>!issues.has(s));
  if(!additions.length)return 0;
  const entries=q.entries.slice();
  while(entries.length&&!filled(entries[entries.length-1]))entries.pop();
  if(entries.length+additions.length>200)throw Error('约谈事项最多 200 项。');
  q.entries=entries.concat(additions.map(issue=>({issue,reply:'',action:'',owner:'',deadline:''})));
  if(!q.subject.trim())q.subject=outline.name;
  return additions.length;
 }
 function limits(key,row){
  if(row)return definition.entryMulti.includes(key)?2000:90;
  if(['day','effectiveOn','feedbackBy'].includes(key))return 10;
  if(key==='time')return 5;
  return definition.multi.includes(key)?8000:({headline:24,project:20,mode:30,subject:80,venue:60,host:50,recorder:50})[key]||120;
 }
 function issues(q){
  const notes=[],problems=[];
  if(q.time&&!q.day)notes.push('已填开始时间，请补充会议日期。');
  if(q.day&&q.feedbackBy&&q.feedbackBy<q.day)problems.push('书面反馈截止日期早于会议日期，请核对。');
  const missing=[],incomplete=[];
  q.entries.forEach((e,i)=>{
   if(!filled(e))return;
   if(!e.issue.trim())missing.push(i+1);
   if(e.action.trim()&&(!e.owner.trim()||!e.deadline.trim()))incomplete.push(i+1);
  });
  if(missing.length)notes.push('第 '+missing.join('、')+' 项尚未填写问题及依据。');
  if(incomplete.length)notes.push('第 '+incomplete.join('、')+' 项已填整改要求，请核对责任人和时限。');
  return {notes,problems};
 }
 // Split by printable width, never UTF-16 code units. Reserve space for the
 // actual label on continuation pages. The concatenated fragments retain newlines.
 function build(q,{para,cell,row,label,field,measure,room,margin,widths,cnDate,units,lineCount}){
  const line=400,width=widths.reduce((a,b)=>a+b,0)-2*margin;
  const when=[q.day?cnDate(q.day):'　　年　月　日',q.time].filter(Boolean).join(' ');
  const head=[
   row(759,[label('会议时间'),cell(para(when,'day','center',{paths:['sheet.day','sheet.time']})),label(labels.venue),field('venue')]),
   row(733,[label(labels.subject),field('subject'),label(labels.mode),field('mode')]),
   row(733,[label(labels.host),field('host'),label(labels.recorder),field('recorder')])
  ];
  for(const r of head){
   for(const c of r.cells)c.paras[0].line=420;
   measure(r);
  }
  const sig=role=>cell([para(role+'（签字或盖章）','','left',{line,bold:true,size:13}),
   para('日期：　　　年　　月　　日','','left',{size:12,line:340,before:640})],2,true);
  const foot=row(1500,[sig('被约谈方'),sig('约谈方')]);
  const available=room-head.reduce((n,r)=>n+r.height,0)-100;
  if(available<foot.height+4*line)throw Error('约谈表头过长，请缩短会议名称或会议地点。');
  const groups=[];
  const group=()=>groups.push([]);
  function add(k,raw,prefix,space=0,optional=false){
   const value=raw.trim();
   if(optional&&!value)return;
   const list=groups[groups.length-1];
   // Keep short entries with their own response and deadline. A long entry
   // gets independent continuation paragraphs, rather than a non-splittable row.
   const n=lineCount(prefix+value,width-360,15);
   let offset=0;
   do{
    const lead=offset?prefix.replace(/：$/,'（续）：'):prefix;
    let end=value.length;
    if(n>8){
     let count=1,used=[...lead].reduce((v,c)=>v+units(c),0);
     const cap=(width-360)/300-.2;
     end=offset;
     for(const ch of value.slice(offset)){
      const step=units(ch);
      if(ch==='\n'||used+step>cap){if(++count>8)break;used=0}
      if(ch!=='\n')used+=step;
      end+=ch.length;
     }
    }
    const text=lead+value.slice(offset,end);
    const p=para(text,k,'left',{line,offset,prefix:lead.length,after:value?0:space,tag:k,more:offset>0});
    p.cost=lineCount(text,width-360,15)*line+p.after;
    list.push(p);
    offset=end;
   }while(offset<value.length);
  }
  const part=(k,space=0,optional=false)=>add(k,k==='feedbackBy'&&q[k]?cnDate(q[k]):q[k],labels[k]+'：',space,optional);
  group();part('project',0,true);part('organizer');part('target');part('attendees');
  group();part('background',line);
  const entries=q.entries.map((r,i)=>[r,i]).filter(([r])=>filled(r));
  if(!entries.length)entries.push([Object.fromEntries(Object.keys(columns).map(k=>[k,''])),0]);
  entries.forEach(([r,i],number)=>{
   group();
   for(const [k,label] of Object.entries(columns)){
    const lead=(k==='issue'?(number+1)+'．':'')+label+'：';
    add('entries.'+i+'.'+k,r[k],lead,k==='issue'||k==='action'||k==='reply'&&entries.length===1?line:0);
   }
  });
  group();part('disposition',line);part('feedback',line);
  group();part('feedbackBy');part('reviewer');part('notes',line);part('attachment',0,true);
  // The last content group travels with the two signature spaces. A page
  // break must not leave a detached, anonymous signature page.
  const chunks=[],cap=available-line;
  for(const list of groups){
   if(!list.length)continue;
   const height=list.reduce((n,p)=>n+p.cost,0);
   if(height<=Math.min(cap-foot.height,12*line))chunks.push({list,height});
   else for(const p of list)chunks.push({list:[p],height:p.cost});
  }
  const pages=[];
  let body=[],used=0;
  function finish(last){
   const title=para(pages.length?'会议内容（续）：':'会议内容：','','left',{line,bold:true});
   const height=available-(last?foot.height:0);
   const content=row(height,[cell([title,...body],4,true)]);
   pages.push([...head,content,...(last?[foot]:[])]);
   body=[];used=0;
  }
  chunks.forEach(({list,height},i)=>{
   const last=i===chunks.length-1,need=height+(last?foot.height:0);
   if(need>cap)throw Error('单项内容超出版面，请拆分约谈事项。');
   if(body.length&&used+need>cap)finish(false);
   for(const paragraph of list){
    const prev=body[body.length-1];
    if(paragraph.more&&prev?.tag===paragraph.tag){
     // Two adjacent pieces on the same page need no continuation heading.
     prev.text+=paragraph.text.slice(paragraph.prefix);
     prev.cost+=paragraph.cost;
    }else body.push(paragraph);
   }
   used+=height;
  });
  finish(true);
  return pages;
 }
 return {kind,labels,columns,definition,outlines,append,filled,title,limits,issues,build};
})();
if(typeof module!=='undefined')module.exports=interviewRecord;

// One source per employee. Both copies always share all editable values.
// The form number identifies a layout, never an issuance or an approval.
const staffAssessment=(()=>{
 const kinds=['考核单','警告通知书'];
 const common={day:'日期',department:'部门',employee:'员工姓名',position:'职位',employeeId:'工号'};
 const levels={'':'留空手填',首次:'首次',严重:'严重',最后:'最后'};
 const statement='本人同意以上的处罚结果，对此无疑义，并将在日后工作中自觉遵守公司的各项管理规定。';
 const copies=['存根','回执'];
 const definitions=kinds.map((kind,i)=>{
  const warning=!!i;
  const labels={...common,...(warning?
    {detail:'违纪行为详述',basis:'处罚依据',level:'警告等级',times:'警告次数'}:
    {detail:'考核事项详述',basis:'考核依据',result:'考核结果',comment:'员工意见'}),maker:'制表人',
    ...(!warning&&{effectiveOn:'表单生效时间',formNumber:'表单编号'})};
  return {kind,labels,code:warning?'JL-RS-50':'',assessment:true,warning,
   multi:warning?['detail','basis']:['detail','basis','result','comment'],
   guide:(warning?'JL-RS-50 违纪行为 处罚依据 警告等级':'员工考核 绩效 考核事项 考核依据 考核结果 员工意见')+' 部门 工号 存根 回执 双联 签名'};
 });
 const limits={day:10,department:24,employee:24,position:24,employeeId:24,level:2,times:3,maker:8,
   effectiveOn:10,formNumber:20,detail:1600,basis:1200,result:1200,comment:720};
 const widths=[1834,1186,1342,1101,953,1230,719,1462],margin=84;
 const wideDepartment=[1834,1422,1182,1101,877,1230,719,1462];
 const columns=q=>q.department.trim().length>4?wideDepartment:widths;
 const identity=['department','employee','position','employeeId'];
 const cut='…'.repeat(39);
 const width=(v)=>v.codePointAt(0)<128?(/[MW@]/.test(v)?.95:/[A-Z]/.test(v)?.76:.56):1;
 function lines(s,n){
  let count=1,w=0;
  for(const v of s){
   if(v==='\n'){count++;w=0;continue}
   const next=width(v);
   if(w+next>n){count++;w=0}
   w+=next;
  }
  return count;
 }
 // Allow the complete second copy to move to another sheet before any
 // signature can be separated. Never shrink or clip the statement to fit.
 function plan(def,q){
  const grid=columns(q);
  const info=Math.max(...identity.map((k,i)=>lines(q[k],(grid[i*2+1]-margin*2)/240-.18)));
  const grow=(k,n=30)=>lines(q[k],n)*314+92;
  const heights=[Math.max(556,info*314+92),Math.max(1196,grow('detail')),Math.max(1010,grow('basis')),
    def.warning?990:Math.max(990,grow('result')),def.warning?1530:Math.max(1530,grow('comment',37)+710)];
  const used=heights.reduce((a,b)=>a+b,0)+565+455+90+564;
  // A two-line department or a second line of notes alone should not
  // double paper consumption. Reclaim blank writing space only.
  let excess=used-6880;
  if(excess>0){
   const floors=[0,Math.max(870,grow('detail')),Math.max(740,grow('basis')),
    def.warning?685:Math.max(740,grow('result')),def.warning?1250:Math.max(1250,grow('comment',37)+710)];
   const adjusted=heights.slice();
   for(const i of [2,3,1,4]){
    const delta=Math.min(excess,heights[i]-floors[i]);
    adjusted[i]-=delta;excess-=delta;
   }
   if(!excess)return {heights:adjusted,separate:false,tooTall:false};
  }
  return {heights,separate:excess>0,tooTall:used>14100};
 }
 function issues(def,q){
  const problems=[],notes=[];
  if(def.warning){
   if(!Object.hasOwnProperty.call(levels,q.level))problems.push('警告等级请单选首次、严重或最后，也可留空。');
   if(q.times&&!/^[1-9]\d{0,2}$/.test(q.times))problems.push('警告次数请填 1 至 999 的整数，未确认时留空。');
  }else if(q.formNumber&&/^_+$/.test(q.formNumber.trim()))problems.push('表单编号待填时请直接留空。');
  const layout=plan(def,q);
  if(layout.tooTall)problems.push('一联内容已超过一页，请精简长段或另附明细。草稿保留原文。');
  else if(layout.separate)notes.push('内容较长，存根和回执将各用一张 A4。');
  return {problems,notes};
 }
 function options(q){
  return Object.keys(levels).slice(1).map(name=>name+'（'+(q.level===name?'√':'　')+'）').join('　')+
   '　警告 '+(q.times||'______')+' 次';
 }
 function signature(q){
  const name=q.maker.trim();
  const n=Math.max(1,9-Math.ceil(Array.from(name).reduce((sum,c)=>sum+width(c),0)));
  return '制表：'+name+'　'.repeat(n)+'考核：　　　　审批：　　　';
 }
 function build(d,def,base,{text,items,cnDate,para,cell,label,row,field}){
  const q=d.sheet,{warning}=def,{heights,separate}=plan(def,q);
  const effective=warning?'25-07-01':q.effectiveOn||'____________';
  const code=def.code||q.formNumber.trim()||'____________';
  const day=q.day?cnDate(q.day):'　　 年　　月　　日';
  const p=(s,key='',align='left',opts={})=>para(s,key,align,{line:314,...opts});
  function rows(){
   const pair=k=>[label(def.labels[k]),field(k)];
   const detail=k=>[label(def.labels[k]),cell(p(q[k],k),7)];
   const decision=warning?[label('处罚结果'),cell(p(options(q),'level','center',{paths:['sheet.level','sheet.times']}),7)]:detail('result');
   const note=warning?p(statement,'','center',{size:11}):p('员工意见：'+q.comment,'comment');
   const signed=p('员工签名：','','left',{before:330,left:5400});
   return [identity.flatMap(pair),detail('detail'),detail('basis'),decision,[cell([note,signed],8)]]
    .map((cells,i)=>row(heights[i],cells));
  }
  const center={align:'center',together:true};
  const fang={...center,font:'仿宋_GB2312',size:14};
  for(const [i,name]of copies.entries()){
   if(i&&!separate)text(cut,'wfcut',{...center,size:12,line:350});
   text(Array.from(def.kind).join(' '),'title',{...center,bold:true,role:'title',size:18,line:565,keep:true,pageBefore:i===1&&separate});
   text('（'+name+'）　　日期：'+day,'wfday',{...fang,line:455,after:90,keep:true,underline:true});
   items.push({type:'sheetPage',field:'wfpage',rows:rows(),widths:columns(q),margin,keep:true});
   text(signature(q),'wfmaker',{...fang,line:564,align:'left',left:1120,paths:['sheet.maker']});
  }
  return {...base,no:'',assessment:true,date:q.day,header:{branding:d.branding,effective,code},separate};
 }
 return {kinds,definitions,identity,levels,statement,copies,limits,cut,issues,options,signature,build};
})();
if(typeof module!=='undefined')module.exports=staffAssessment;

// Reusable forms follow the supplied printed headings. Empty values are deliberately
// distinct from zero, agreement, signatures, inspection, conclusions and approval.
const workForms=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const {clean,dateOK}=node?require('./letter.js'):letterTools;
 const currency=node?require('./contract.js'):projectContract;
 const resident=node?require('./resident.js'):residentNotices;
 const interview=node?require('./interview.js'):interviewRecord;
 const assessment=node?require('./assessment.js'):staffAssessment;
 const incident='突发事件处理记录表',ticket='工作报事单';
 const sections={summary:'事件综述',actions:'采取措施',result:'处理结果',conclusion:'结论'};
 const notice='备注：本表所称突发事件指辖区内的治安刑事案件、交通事故、意外事件、紧急事件、大面积非计划停水停电事件、车辆非正常受损、煤气泄漏等事件。';
 const ticketHeadings=['一、现场情况及报事原因','二、拟实施内容','三、现场核实及报价','四、完工检查'];
 const ticketQuote='请协调专业施工单位到场核实实施范围、工程量和施工条件，提交实施方案及分项报价。涉及停水、停电、设备停用或影响通行的，请一并明确影响范围及预计时长。经审批后组织实施。';
 const records=new Map();
 function define(id,kind,labels,config={}){
  const code=id?'RC-'+(id===12?'ZW':'GW')+'-'+id:'';
  records.set(kind,{id,code,kind,labels,guide:[code,...Object.values(labels)].join(' '),...config});
 }
 const elevator=['每周电梯安全排查报告','每月安全调度会议纪要','电梯月度维保安排表'];
 const riskOptions=['安全风险可控，无较大安全风险隐患','存在安全风险隐患，需尽快采取防范措施'];
 const monthlyTopics={problems:'本月巡查主要问题',measures:'本月整改方案落实情况',pending:'本月还未解决的问题',
   changes:'月调度相关内容（如制度修订、人员岗位职责变化等）',other:'其他安全事项',decisions:'会议研究采取的措施'};
 // IDs only select the internal renderer. Neither source form carries an RC code.
 define(21,elevator[0],{day:'排查日期',project:'公司',week:'第几周',previous:'上周安全风险隐患问题整改核实情况',risks:'本周主要安全风险隐患和整改情况',
   evaluation:'本周安全管理情况评价',next:'下周工作重点',officer:'安全员意见',officerDate:'安全员签署日期',director:'安全总监意见',directorDate:'安全总监签署日期'},
   {elevator:true,code:'',multi:['previous','risks','next','officer','director'],guide:'电梯周排查 报告 安全风险隐患 现场核实 安全员 安全总监'});
 define(22,elevator[1],{year:'年份',month:'月份',meetingTime:'会议时间',venue:'会议地点',host:'会议主持人',recorder:'会议记录人',attendees:'参会人员',
   ...monthlyTopics,remark:'备注',attachment:'附件材料'},
   {elevator:true,code:'',multi:['attendees',...Object.keys(monthlyTopics),'remark','attachment'],guide:'每月电梯安全调度会议纪要 巡查 整改落实 六项议题 附件材料'});
 define(23,elevator[2],{headline:'标题',salutation:'称呼',company:'维保单位',year:'年份',month:'月份',scope:'维保范围',remark:'维保内容',access:'轮流维保与通行安排',issuer:'署名单位',day:'落款日期'},
   {code:'',elevator:true,schedule:true,capacity:20,columns:{area:'维保电梯区域',days:'维保日',workers:'保养人'},
    multi:['remark','access'],guide:'电梯维保进行中 维保计划 维保公示 电梯保养 维保安排表 底图 区域'});
 define(24,interview.kind,interview.labels,interview.definition);
 assessment.definitions.forEach((def,i)=>define(25+i,def.kind,def.labels,def));
 define(12,incident,{day:'发生日期',time:'发生时间',place:'发生地点',
  ...Object.fromEntries(Object.entries(sections).flatMap(([k,v],i)=>[[k,v],[k+'Sign',i?'签名/日期':'综述人/日期']])),
  recorder:'记录人',leader:'负责人',remark:'备注'},
  {photo:'summary',note:notice,multi:Object.keys(sections),guide:'RC-ZW-12 突发事件 应急 电梯困人 报警 事件综述 采取措施 处理结果 结论 现场照片'});
 define(45,'工程进度记录表',{project:'项目名称',job:'工程项目名'},
  {capacity:13,columns:{day:'日期',content:'施工内容',company:'施工单位',worker:'施工人员签字',engineer:'工程人员签字',leader:'项目负责人签字',remark:'备注'},landscape:true});
 const identity={project:'项目名称',category:'工程类别'};
 define(46,'对外委托项目（工程）验收表',{...identity,amount:'工程金额',company:'施工单位',contact:'项目联系人',vendor:'施工单位联系人',phone:'联系人电话',vendorPhone:'施工单位电话',
  content:'验收内容',reviewers:'验收人签字',opinion:'项目/业委会验收意见',quality:'运营品质部验收意见',leader:'项目负责人签字',leaderDate:'项目签署日期',contractor:'施工单位负责人签字（盖章）',contractorDate:'施工单位签署日期'},
  {multi:['content','reviewers','opinion','quality'],guide:'RC-GW-46 2024修改版 对外委托项目工程验收表 施工单位 项目联系人 业委会 运营品质部'});
 define(48,'工程整改通知单',{project:'项目名称',job:'工程名称',inspector:'检查人',when:'时间',content:'工程整改内容',deadline:'工程整改期限',leader:'项目负责人签字确认',recheck:'工程复验情况',opinion:'公司领导审批意见'},
  {multi:['content','recheck','opinion']});
 define(50,'质保金退款申请表',{project:'项目（小区）名称',applicationDate:'申请日期',job:'工程项目',company:'施工单位',term:'质保年限',acceptanceDate:'验收日期',
  due:'应退质保金金额',paid:'实退质保金金额',reason:'退款事由',withheld:'扣款事由',manager:'项目工程主管签字',accountant:'项目会计签字',leader:'项目负责人签字',contractor:'施工单位签字'},
  {multi:['reason','withheld'],note:'注：须将施工合同和对外委托项目验收表作为附件'});
 for(const id of [57,58]){
  const sample=id===57;
  const columns={name:sample?'样本名称':'材料名称',model:'品牌型号',quantity:'数量',match:'是否与报价单相符'};
  define(id,sample?'施工材料样本确认表':'施工材料进场确认表',{...identity,contractor:sample?'送样单位确认':'施工方确认',center:'项目服务中心'+(sample?'确认':''),
   engineer:'分公司工程负责人'+(sample?'确认':''),quality:'运营品质部'+(sample?'确认':'')},{columns,capacity:sample?8:10});
 }
 define(59,'维改工程需求申请表',{project:'项目',category:'工程类别',contact:'现场联系人',phone:'电话',amount:'评估维改金额',urgency:'紧急程度',address:'工程维改地址',
  description:'维改情况描述（附现场图片）',materials:'指定材料需求或（特殊工艺）',quantity:'工程量描述',applicant:'申请人',approver:'审批人'},
  {photo:'description',multi:['description','materials','quantity'],guide:'RC-GW-59 工程维改需求申请表 评估维改金额 现场图片 特殊工艺 工程量描述'});
 define(0,ticket,{subject:'报事事项',place:'报事地点',urgency:'缓急程度',funds:'资金来源',contact:'现场联系人',phone:'联系方式',
  area:'区域',current:'现有设施或现状',issue:'存在问题',impact:'影响',purpose:'申请目的',target:'实施对象',action:'作业方式',
  scope:'拟实施范围',content:'主要工作内容',requirements:'材料、设备及施工要求',inspect:'重点检查',verify:'需确认符合使用要求的对象'},
  {multi:['scope','content','requirements','inspect'],guide:'工作报事单 资金来源 缓急程度 情况描述 报事原因 现场核实及报价 完工检查'});
 for(const [kind,def] of resident.defs)define(0,kind,def.labels,def);
 const engineering=[...records.values()].filter(x=>x.id>=45);
 const dates=new Set([...resident.dayFields,'effectiveOn','feedbackBy','day','applicationDate','acceptanceDate','leaderDate','contractorDate','officerDate','directorDate']);
 const empty=labels=>Object.fromEntries(Object.keys(labels).map(k=>[k,'']));
 function blank(kind,paper=false){
  const def=records.get(kind);
  if(def.resident)return resident.blank(kind,paper);
  const row={...empty(def.labels)};
  if(def.columns)row.entries=[];
  if(def.photo)row.photos=[];
  return row;
 }
 const entry=def=>empty(def.columns);
 const check=(ok,s)=>{if(!ok)throw Error(s)};
 const own=(o,k)=>Object.hasOwnProperty.call(o,k);
 const limit=(def,key,row=false)=>def.assessment?assessment.limits[key]:def.interview?interview.limits(key,row):def.resident?key==='itemOrder'?2200:key==='headline'?180:resident.dayFields.has(key)?10:resident.times.has(key)?5:/^(?:item\d+|intro|thanks|cleanup|access|cooperate|blessing)$/.test(key)?480:96:row?key==='content'?400:100:def.multi?.includes(key)?12000:dates.has(key)?10:key==='time'?5:['paid','due'].includes(key)?15:140;
 const photoCount=12,photoBytes=70*1024*1024;
 const checkedPictures=new WeakSet();
 function picture(pic){
  if(checkedPictures.has(pic))return pic;
  check(pic&&typeof pic==='object'&&Object.keys(pic).every(k=>['url','w','h'].includes(k))&&
   Number.isInteger(pic.w)&&Number.isInteger(pic.h)&&pic.w>0&&pic.h>0&&Math.max(pic.w,pic.h)<=30000&&pic.w*pic.h<=45000000&&
   typeof pic.url==='string'&&pic.url.length<28*1024*1024&&/^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[a-zA-Z0-9+/]+={0,2}$/.test(pic.url),
   '请使用有效的 JPG 或 PNG 现场图片，单张不超过 20 MB、4500 万像素。');
  const safe=Object.freeze({...pic});
  checkedPictures.add(safe);return safe;
 }
 function refund(s){
  if(!s)return {digits:'',upper:''};
  if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(s))return null;
  const [yuan,fen='']=s.split('.'),n=BigInt(yuan)*100n+BigInt(fen.padEnd(2,'0'));
  return {digits:currency.cash(n),upper:currency.uppercase(n),n};
 }
 // One row can carry several days. Recombine equal service areas so that
 // the chronological visit count remains stable across page boundaries.
 function visits(q){
  const groups=new Map(),problems=[],notes=[];
  const year=Number(q.year),month=Number(q.month);
  const max=year>=1000&&month>=1&&month<=12?new Date(Date.UTC(year,month,0)).getUTCDate():31;
  let count=0;
  q.entries.forEach((r,i)=>{
   const area=r.area.trim(),workers=r.workers.trim(),raw=r.days.trim();
   if(!area&&!workers&&!raw)return;
   const days=raw?raw.split(/[、，,；;\/\s]+/):[''];
   if(days.length>31){problems.push('第 '+(i+1)+' 行超出一个月的天数。');return}
   const key=area||'#'+i;
   if(!groups.has(key))groups.set(key,[]);
   const group=groups.get(key);
   if(!area||!workers||!raw)notes.push('第 '+(i+1)+' 行的日期、区域或保养人未填全。');
   for(const value of days){
    const day=value.replace(/日$/,'');
    if(value&&(!/^\d{1,2}$/.test(day)||+day<1||+day>max)){
     problems.push('第 '+(i+1)+' 行日期无效，请填当月 1 至 '+max+' 日。');continue;
    }
    if(day&&group.some(item=>+item.day===+day)){
     problems.push('第 '+(i+1)+' 行与同区域 '+Number(day)+' 日的安排重复，请核对。');continue;
    }
    if(++count<=400)group.push({day,area,workers,i});
   }
  });
  if(count>400)problems.push('展开后超过 400 次，请按区域分开制表。');
  if(count&&(!q.year||!q.month))notes.push('请补齐维保年月，核对具体日期。');
  if(!q.access.trim())notes.push('尚未填写通行安排，勿在未确认时承诺留梯。');
  const rows=[];
  for(const group of groups.values()){
   group.sort((a,b)=>(Number(a.day)||32)-(Number(b.day)||32));
   group.forEach((item,i)=>rows.push({...item,n:item.day?i+1:0}));
  }
  return {rows,notes,problems};
 }
 function issues(def,q){
  if(def.assessment)return assessment.issues(def,q);
  if(def.interview)return interview.issues(q);
  if(def.resident)return resident.issues(def.kind,q);
  const problems=[],notes=[];
  if(def.id===50){
   const due=refund(q.due),paid=refund(q.paid);
   if(!due||!paid)problems.push('金额请填写非负数，最多两位小数。');
   if(due?.digits&&paid?.digits){
    if(paid.n>due.n)problems.push('实退金额大于应退金额，请核对。');
    if(paid.n<due.n&&!q.withheld.trim())notes.push('两项金额存在差额，请核对扣款事由。');
   }
   if(q.applicationDate&&q.acceptanceDate&&q.applicationDate<q.acceptanceDate)notes.push('申请日期早于验收日期，请核对。');
  }
  if(def.id===21){
   if(q.week&&!/^(?:0?[1-9]|[1-4]\d|5[0-3])$/.test(q.week))problems.push('请核对周次，填写 1 至 53。');
   if(!['','1','2'].includes(q.evaluation))problems.push('请选择一项安全管理评价或留空。');
   if(!q.evaluation)notes.push('尚未勾选本周评价，打印后可手填。');
  }else if(def.id===22||def.schedule){
   if(q.month&&!/^(?:0?[1-9]|1[012])$/.test(q.month)||q.year&&!/^[1-9]\d{3}$/.test(q.year))problems.push('年份用四位数字，月份填写 1 至 12。');
  }
  if(def.schedule){
   const result=visits(q);
   problems.push(...result.problems);notes.push(...result.notes);
  }
  if(def.id===12&&(!q.day!==!q.time))notes.push('请核对事件发生日期和时分。');
  if(def.id===59&&!q.photos.length&&q.description.trim())notes.push('请核对现场图片是否另附。');
  return {problems,notes};
 }
 function normalize(d,strict=false){
  const def=records.get(d.kind),input=d.sheet,base=blank(d.kind);
  check(d.layout===(def.id?'table':'report')&&d.standard==='company'&&!d.date&&!d.showDate&&!d.rows.length&&
   !['body','to','issuer','dept','number','contact','attachments','afterTable','closing','scope','period','masthead'].some(k=>d[k].trim()),'该表使用专用字段，不接收通用正文或落款。');
  function read(raw,target,row=false){
   check(raw&&typeof raw==='object'&&!Array.isArray(raw),'表单数据格式不正确。');
   for(const [k,s] of Object.entries(raw)){
    check(own(target,k),'本表没有字段 '+k);
    if(!row&&(k==='entries'||k==='photos'))continue;
    check(typeof s==='string'&&s.length<=limit(def,k,row),'表单文字格式错误或过长 '+k);
    let value=clean(s).replace(/\t/g,' ');
    if(def.resident)value=value.replace(/\n+/g,' ');
    check((row?def.entryMulti:def.multi)?.includes(k)||!value.includes('\n'),'请在单行栏中填写一行文字。');
    if(!row&&dates.has(k))check(!value||dateOK(value),'请核对表内日期。');
    if(def.resident&&resident.choices[k])check(own(resident.choices[k],value),'通知选项无效。');
    if(k==='time'||def.resident&&resident.times.has(k))check(!value||/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value),'请使用 24 小时制时分。');
    target[k]=value;
   }
   return target;
  }
  if(def.resident)resident.prepareList(d.kind,base,input);
  read(input,base);
  if(def.columns&&input.entries!==undefined){
   check(Array.isArray(input.entries)&&input.entries.length<=200,'明细最多 200 行。');
   base.entries=input.entries.map(row=>read(row,entry(def),true));
   if(def.interview)check(base.entries.reduce((n,r)=>n+Object.values(r).reduce((t,s)=>t+s.length,0),0)<=50000,'单份约谈明细超过 5 万字，请拆分记录。');
  }
  if(def.photo&&input.photos!==undefined){
   check(Array.isArray(input.photos)&&input.photos.length<=photoCount,'一份表单最多附 '+photoCount+' 张现场图片。');
   check(input.photos.reduce((n,p)=>n+(p?.url?.length||0),0)*.75<=photoBytes,'附件合计不能超过 70 MB。');
   base.photos=input.photos.map(picture);
  }
  if(strict){const {problems}=issues(def,base);check(!problems.length,problems[0])}
  return base;
 }
 function style(kind){
  const {id,landscape}=records.get(kind);
  const w=landscape?16838:11906,h=landscape?11906:16838;
  if(records.get(kind).assessment)return {geo:{w,h,l:1040,r:1039,t:1290,b:825,header:284,footer:665,width:9827,safeBottom:825,printTop:1290},size:12,line:314,family:'宋体',indent:0};
  if(id===24)return {geo:{w,h,l:1418,r:1090,t:1900,b:1134,header:851,footer:0,width:9398,safeBottom:1134,printTop:1900},size:15,line:400,family:'宋体',indent:0};
  if(id===23)return {geo:{w,h,l:727,r:560,t:3295,b:1110,header:0,footer:600,width:w-1287,safeBottom:1110,printTop:3295},size:11.5,line:440,family:'宋体',indent:0};
  if(id===21||id===22){
   const width=id===21?8691:8595,l=(w-width)/2|0;
   return {geo:{w,h,l,r:w-l-width,t:1440,b:1440,header:851,footer:992,width,safeBottom:1440,printTop:1440},size:12,line:385,family:'宋体',indent:0};
  }
  const l=id===48?1058:landscape?1300:1418;
  const width=({12:9254,45:14586,46:9378,48:10080,50:9571,57:9378,58:9378,59:9378})[id]||9354;
  const top=id?2000:1418;
  return {geo:{w,h,l,r:w-l-width,t:top,b:1134,header:851,footer:id?0:668,width,safeBottom:1134,printTop:top,landscape:!!landscape},
   size:id===45?11:id?12:14,line:id?308:500,family:id?'宋体':'仿宋_GB2312',indent:id?0:2};
 }
 function fileName(d){
  const def=records.get(d.kind),q=d.sheet;
  if(def.assessment)return [q.day,def.code,d.kind].filter(Boolean).join('-');
  if(def.interview)return [q.day,q.project,q.subject||q.target,d.kind].map(s=>s.trim()).filter(Boolean).join('-');
  if(def.schedule)return [[q.year,q.month].filter(Boolean).join('-'),q.issuer,d.kind].filter(Boolean).join('-');
  if(def.elevator)return [q.day||[q.year,q.month].filter(Boolean).join('-'),d.kind].filter(Boolean).join('-');
  if(def.resident)return [q.workDate||q.firstDay||q.issued,q.room||q.place||q.holiday,d.kind].filter(Boolean).join('-');
  return [def.code,def.id===12?q.day.replace(/-/g,''):def.id?q.project.trim():q.subject.trim(),d.kind].filter(Boolean).join('-');
 }
 const show=(s,n=8)=>s.trim()||'_'.repeat(n);
 function ticketText(q){
  const v=k=>show(q[k]);
  const labeled=Object.entries(records.get(ticket).labels).slice(0,6).map(([key,name])=>[key,name+'：'+v(key)]);
  return [['title',ticket],...labeled,['description','情况描述：'],['h0',ticketHeadings[0]],
   ['area',v('area')+'区域现有'+v('current')+'，目前存在'+v('issue')+'问题，影响'+v('impact')+'。为'+v('purpose')+'，现申请对'+v('target')+'进行'+(q.action.trim()||'维修、改造或增设')+'。'],
   ['h1',ticketHeadings[1]],['scope','拟实施范围：'+v('scope')+'。'],['content','主要工作内容：'+v('content')+'。'],['requirements','材料、设备及施工要求：'+v('requirements')+'。'],
   ['h2',ticketHeadings[2]],['quote',ticketQuote],['h3',ticketHeadings[3]],['inspect','完工后按确认的方案核对实际完成范围及工程量，重点检查'+v('inspect')+'，确认'+v('verify')+'符合使用要求。']];
 }
 return {records,visits,resident,interview,assessment,elevator,riskOptions,monthlyTopics,engineering,incident,ticket,sections,ticketHeadings,ticketText,ticketQuote,notice,blank,entry,limit,dates,normalize,style,issues,refund,photoCount,photoBytes,picture,fileName};
})();
if(typeof module!=='undefined')module.exports=workForms;

// Make the physical row plan once in twips. Desktop, browser and Word share the
// same spans, repeated identifiers, signature rows and attachment positions.
function buildWorkForm(d,api,{items,text,cnDate}){
 const def=api.records.get(d.kind),q=d.sheet,{id,labels}=def;
 const {geo,size,line,family}=api.style(d.kind),subject=api.fileName(d);
 const base={project:true,kind:d.kind,subject,embed:d.embed,geo,size,line,family,items,no:def.code,record:false,header:null,pageStyle:'none',date:''};
 const path=k=>k?'sheet.'+k:'';
 if(def.schedule){
  const widths=[2128,2128,2128,2128,geo.width-8512],margin=36;
  const month=(q.year||'____')+'年'+(q.month||'__')+'月',title=q.headline.trim()||'电梯维保进行中';
  const para=(s,k='',opts={})=>({text:s,key:k,path:path(k),size:11.5,line:288,before:0,after:0,align:'center',...opts});
  const cell=(s,k,opts)=>({span:1,paras:[para(s,k,opts)]});
  const heading=()=>({height:398,cells:['工作时间','维保电梯区域','保养人','本月维保次数','备注'].map(name=>({...cell(name,'',{color:'FFFFFF',bold:true}),fill:'946F5B'}))});
  const val=(k,placeholder)=>q[k].trim()||placeholder;
  const content=(s,k,opts={})=>text(s,'wf'+k,{font:'宋体',size:11.5,line:440,indent:0,align:'left',paths:[path(k)],...opts});
  const intro='您好！为了确保小区的电梯良好运行，便于业主出行，'+val('company','________________')+'将在'+month+'份对'+val('scope','________')+'进行维保，具体安排如下：';
  const note=val('access','通行安排：________________________________________________________');
  const reminder=val('remark','维保内容：');
  const times=n=>n?'第'+(n<=10?' 一二三四五六七八九十'[n]:n)+'次维保':'';
  function lines(s,n){
   let rows=0,width=0;
   for(const ch of s){
    if(ch==='\n'){rows+=Math.max(1,Math.ceil(width/n));width=0}
    else width+=ch.charCodeAt(0)<128 ? .55 : 1;
   }
   return rows+Math.max(1,Math.ceil(width/n));
  }
  const plan=api.visits(q).rows;
  if(!plan.length)for(let i=0;i<def.capacity;i++)plan.push({i,day:'',area:'',workers:'',n:0});
  const printRow=r=>{
   const key='entries.'+r.i+'.';
   return {height:Math.max(377,80+288*lines(r.workers,8)),area:r.area,cells:[
    cell(r.day?month+String(Number(r.day)).padStart(2,'0')+'日':'',key+'days'),
    cell(r.area.replace(/[、，]/g,'\n'),key+'area'),cell(r.workers,key+'workers'),cell(times(r.n)),cell('')]};
  };
  const merge=(rows,col,start,end)=>{
   if(end-start<2)return;
   const c=rows[start].cells[col];
   c.down=end-start;c.merge='restart';
   for(let j=start+1;j<end;j++)rows[j].cells[col]={...cell(''),merge:'continue'};
  };
  function pageRows(part){
   const rows=part.map(printRow);
   for(let i=0;i<rows.length;){
    let j=i+1;
    while(j<rows.length&&rows[i].area&&rows[j].area===rows[i].area)j++;
    const label=rows[i].cells[1].paras[0],length=lines(label.text,8);
    if(length>j-i){label.size=10;label.line=224}
    const needed=80+label.line*length;
    const spare=needed-rows.slice(i,j).reduce((t,r)=>t+r.height,0);
    if(spare>0)rows[j-1].height+=spare;
    merge(rows,1,i,j);i=j;
   }
   rows[0].cells[4]=cell(reminder,'remark',{line:420});
   merge(rows,4,0,rows.length);
   const extra=80+420*lines(reminder,8)-rows.reduce((s,r)=>s+r.height,0);
   if(extra>0)for(const r of rows)r.height+=Math.ceil(extra/rows.length);
   return [heading(),...rows];
  }
  const pages=[];
  for(let at=0;at<plan.length;){
   let n=Math.min(def.capacity,plan.length-at),batch;
   for(;n;n--){
    batch=pageRows(plan.slice(at,at+n));
    if(batch.reduce((v,r)=>v+r.height,0)<=8420)break;
   }
   if(!n)throw Error('单条维保信息或备注过长，请将详细内容另附。');
   pages.push(batch);at+=n;
  }
  pages.forEach((rows,i)=>{
   content(title+(i?'（续）':''),'headline',{role:'title',size:17.5,bold:true,line:550,indent:3,align:'left',after:170,color:'946F5B',keep:true,together:true,pageBefore:!!i});
   if(!i){
    content(val('salutation','尊敬的________：'),'salutation',{left:375,keep:true});
    content(intro,'company',{indent:2,left:375,after:145,paths:['company','year','month','scope'].map(path),keep:true});
   }
   items.push({type:'sheetPage',lift:true,rows,widths,margin,note:'',field:'wfpage',pageBefore:false});
  });
  content(note,'access',{before:130,line:405,left:170,keep:true});
  const left=Math.max(0,geo.width-3000);
  content(val('issuer','________________'),'issuer',{left,line:385,align:'center',keep:true});
  content(cnDate(q.day)||'____年__月__日','day',{left,line:385,align:'center'});
  return {...base,liftPaper:true,header:{branding:true},date:q.day};
 }
 if(def.resident){
  api.resident.write(d.kind,q,{text,geo,items});
  return {...base,resident:true};
 }
 if(!id){
  const fields=['subject','place','urgency','funds','contact','phone'];
  for(const [key,value] of api.ticketText(q)){
   const title=key==='title',head=/^h\d$/.test(key),intro=key==='description',label=fields.includes(key);
   const paths=key==='area'?['area','current','issue','impact','purpose','target','action']:key==='inspect'?['inspect','verify']:[key];
   text(value,'wf'+key,{paths:paths.map(path),handLines:value.includes('____'),role:title?'title':head?'heading':'',size:title?22:14,line:title?660:line,
    align:title?'center':label||head||intro||value.includes('___')?'left':'both',
    indent:label||head||title||intro?0:2,bold:head||title||intro,font:title?'宋体':family,
    before:intro?180:head?105:0,after:title?220:0,keep:title||intro||head,together:title||head,flow:!head});
  }
  return base;
 }
 const widths={
  24:[1567,3250,1511,3070],21:[2068,6623],22:[1222,315,2484,1540,3034],
  12:[965,277,1378,965,1193,696,546,463,2771],45:[709,1276,3260,2127,2126,1984,1985,1119],
  46:[1080,900,2709,12,1934,2743],48:[1778,3118,104,1597,8,3475],50:[2235,2599,1795,425,2517],
  57:[2198,2491,5,1941,2743],58:[2198,2491,1946,2743],59:[2198,2491,1946,2743]
 }[id];
 const head=[],data=[],foot=[],margin=84;
 const room=geo.h-geo.printTop-geo.b-330-(def.note?700:0)-(def.elevator?1540:0);
 const value=s=>s.trim();
 const para=(s,k='',align='center',opts={})=>({text:s,key:k,path:path(k),align,size,line:308,before:0,after:0,...opts});
 const cell=(p,span=1,top=false)=>({paras:Array.isArray(p)?p:[p],span,top});
 const label=(s,n=1)=>cell(para(s),n);
 const field=(k,n=1)=>cell(para(value(q[k]),k),n);
 const row=(height,cells,min=height)=>({height,cells,min});
 const pair=(left,right,height,spans=[1,1,1,1])=>row(height,[label(labels[left],spans[0]),field(left,spans[1]),label(labels[right],spans[2]),field(right,spans[3])],Math.min(height,650));
 function units(s){
  const n=s.codePointAt(0);
  return n<128?(s===' '?0.5:/[MW@]/.test(s)?.95:/[A-Z]/.test(s)?.75:.55):n>65535?1.2:1;
 }
 function lineCount(s,width,pt){
  const per=Math.max(1,width/(pt*20)-.14);
  let n=1,used=0;
  for(const ch of s){
   if(ch==='\n'){n++;used=0;continue}
   const step=units(ch);
   if(used&&used+step>per){n++;used=0}
   used+=step;
  }
  return n;
 }
 function measure(r){
  let at=0;
  r.need=0;
  for(const c of r.cells){
   const w=widths.slice(at,at+c.span).reduce((a,b)=>a+b,0)-margin*2;
   at+=c.span;
   let height=60;
   for(const p of c.paras){
    p.before=0;
    const n=p.pics?1:lineCount(p.text,w-(p.left||0),p.size);
    height+=p.line*n+p.after;
   }
   c.height=height;
   r.need=Math.max(r.need,height);
  }
  if(at!==widths.length)throw Error('表格列数不匹配');
  r.height=Math.max(r.height,r.need);r.min=Math.max(r.min,r.need);
  return r;
 }
 function imageLine(photos,width){
  const w=Math.floor((width-2*margin-180-(photos.length-1)*160)/photos.length);
  const pics=photos.map(photo=>{
   const scale=Math.min(w/photo.w,(photos.length===1?2700:photos.length===2?2460:2080)/photo.h);
   return {photo,w:Math.max(1,Math.floor(photo.w*scale)),h:Math.max(1,Math.floor(photo.h*scale))};
  });
  return para('','photos','center',{pics,line:Math.max(...pics.map(p=>p.h))+130,after:40});
 }
 // Break exceptionally long cells into independently printable continuation rows.
 // Never truncate rows, duplicate a signature or infer an approval.
 function narrative(k,height,opts={}){
  const incident=id===12,first=incident?0:1,span=widths.length-first;
  const width=widths.slice(first).reduce((a,b)=>a+b,0);
  const photo=def.photo===k?q.photos:[];
  const chunks=[];
  let current='',n=0,used=0;
  const cap=Math.floor((width-2*margin)/240)-2;
  for(const ch of value(q[k])){
   if(used+units(ch)>cap||ch==='\n'){n++;used=0}
   if(n>=21){chunks.push(current);current='';n=0}
   current+=ch;if(ch!=='\n')used+=units(ch);
  }
  chunks.push(current);
  const groups=[];
  for(let i=0;i<photo.length;i+=4)groups.push(imageLine(photo.slice(i,i+4),width));
  const total=Math.max(1,chunks.length+Math.ceil(Math.max(0,groups.length-1)/2));
  let offset=0;
  for(let i=0;i<total;i++){
   const raw=chunks[i]||'',prefix=incident?labels[k]+(i?'（续）':'')+'：':'';
   const blocks=[para(prefix+raw,k,'left',{offset,prefix:prefix.length})];
   offset+=raw.length;
   if(i===chunks.length-1&&groups.length)blocks.push(groups.shift());
   else if(i>=chunks.length)blocks.push(...groups.splice(0,2));
   if(incident&&i===total-1){
    const key=k+'Sign',signature=value(q[key]);
    blocks.push(para(labels[key]+'：'+signature,key,'left',{bottom:true,left:signature.length>11?2700:4560}));
   }
   const cells=[cell(blocks,span,true)];
   if(!incident)cells.unshift(label((opts.label||labels[k])+(i?'（续）':'')));
   data.push(row(i===0?height:640,cells,incident?960:680));
  }
 }
 function progressOrMaterials(){
  const log=id===45,sample=id===57,spans=sample?[1,1,2,1]:[1,1,1,1];
  if(log){
   head.push(row(465,[cell(para('项目名称：'+value(q.project),'project','left'),3),cell(para('工程项目名：'+value(q.job),'job','left'),5)]));
   head[0].plain=true;
  }else head.push(pair('project','category',799,spans));
  const names=Object.keys(def.columns);
  const headings=names.map((k,i)=>label(def.columns[k],log?1:spans[i]));
  if(log)headings.unshift(label('序号'));
  head.push(row(log?585:799,headings));
  const populated=Math.max(def.capacity,q.entries.length);
  for(let i=0;i<populated;i++){
   const r=q.entries[i]||api.entry(def);
   const cells=names.map((k,j)=>cell(para(r[k].trim(),'entries.'+i+'.'+k,k==='content'?'left':'center'),log?1:spans[j]));
   if(log)cells.unshift(label(Object.values(r).some(v=>v.trim())?String(i+1):''));
   data.push(row(log?552:799,cells,log?500:680));
  }
  if(sample)foot.push(pair('contractor','center',1964,[1,2,1,1]),row(1441,[label(labels.engineer),field('engineer',4)],1120),row(1432,[label(labels.quality),field('quality',4)],1120));
  else if(!log)foot.push(pair('contractor','center',1152),pair('engineer','quality',1174));
 }
 function elevatorRows(){
  const wk=id===21;
  const heading=(s,key,align,opts={})=>text(s,key,{font:'宋体',size:14,line:560,indent:0,align,keep:true,together:true,...opts});
  heading(d.kind,'title','center',{role:'title',bold:true,size:22,before:0,after:wk?300:0});
  const p=(s,k,align='left',opts={})=>para(s,k,align,{line:385,...opts});
  if(wk){
   heading('日期：'+(q.day?cnDate(q.day):'　　年　月　日')+'　 公司：'+(q.project.trim()||'　　　　　　')+'　 第 '+(q.week||'　')+' 周',
    'wfday','center',{size:12,after:80});
   const answer=(k,h)=>row(h,[cell(p(labels[k],'','center',{line:560})),cell(p(q[k],k))]);
   data.push(answer('previous',2476),answer('risks',2452));
   const options=api.riskOptions.map((s,i)=>p((q.evaluation===String(i+1)?'☑':'☐')+' '+s,'evaluation','left',{line:560}));
   data.push(row(1892,[cell(p(labels.evaluation,'','center',{line:560})),cell(options)]),answer('next',1459));
   for(const k of ['officer','director']){
    const date=q[k+'Date'];
    const sig=p('签名：　　　　　　　　　'+(date?cnDate(date):'　　 年　 月　 日'),k+'Date','right',{bottom:true});
    foot.push(row(k==='officer'?1584:1288,[cell([p(labels[k]+'：'+q[k],k),sig],2,true)]));
   }
  }else{
   heading((q.year||'　　　')+'年（'+(q.month||'　')+'）月','wfyear','center',{size:15,after:280});
   head.push(pair('meetingTime','venue',488,[2,1,1,1]),pair('host','recorder',523,[2,1,1,1]));
   data.push(row(1690,[cell(p('参会人员：'+q.attendees,'attendees'),5,true)]));
   const topics=Object.entries(api.monthlyTopics).map(([k,label],i)=>p((i+1)+'.'+label+'：'+q[k],k,'left',{after:720}));
   data.push(row(7499,[cell([p('会议内容：','','left',{after:105}),...topics],5,true)]));
   foot.push(row(728,[label('备 注'),cell(p(q.remark,'remark'),4)]));
  }
 }
 if(def.assessment)return api.assessment.build(d,def,base,{text,items,cnDate,para,cell,label,row,field});
 if(def.interview){
  const pages=api.interview.build(q,{para,cell,row,label,field,measure,room,margin,widths,cnDate,units,lineCount});
  pages.forEach((rows,i)=>items.push({type:'sheetPage',field:'wfpage',rows,widths,margin,pageBefore:i>0}));
  const header={branding:d.branding,title:api.interview.title(q),effective:q.effectiveOn,custom:!!q.headline.trim(),pt:18};
  return {...base,interview:true,header,date:q.day};
 }
 if(def.elevator)elevatorRows();
 else if(id===12){
  const date=q.day?cnDate(q.day):'　　年　月　日',time=q.time?q.time.slice(0,2)+'时'+q.time.slice(3)+'分':'　时　分';
  const when=para(date+' '+time,'day','center',{paths:[path('day'),path('time')]});
  head.push(row(643,[label('发生时间',2),cell(when,3),label('发生地点',2),field('place',2)]));
  Object.keys(api.sections).forEach((k,i)=>narrative(k,[3750,2496,2496,2200][i]));
  foot.push(row(1184,[label('记录人'),field('recorder',2),label('负责人'),field('leader',2),label('备注',2),field('remark')],880));
 }else if(def.columns)progressOrMaterials();
 else if(id===46){
  const sign=k=>cell([para(labels[k]+'：'+value(q[k]),k,'left'),para(q[k+'Date']?cnDate(q[k+'Date']):'　年　月　日',k+'Date','right',{bottom:true})],k==='leader'?4:2,true);
  const spans=[2,1,2,1];
  head.push(pair('project','category',799,spans));
  data.push(pair('amount','company',730,spans),pair('contact','vendor',796,spans),pair('phone','vendorPhone',723,spans));
  narrative('content',4111,{label:'验\n收\n内\n容'});
  for(const [k,h] of [['reviewers',1124],['opinion',1474],['quality',1382]])narrative(k,h);
  foot.push(row(1775,[sign('leader'),sign('contractor')],1410));
 }else if(id===48){
  head.push(pair('project','job',799,[1,1,2,2]));data.push(pair('inspector','when',796,[1,1,2,2]));
  narrative('content',4936,{label:'工\n程\n整\n改\n内\n容'});
  data.push(pair('deadline','leader',1330,[1,2,2,1]));
  narrative('recheck',2889);narrative('opinion',1959);
 }else if(id===50){
  head.push(pair('project','applicationDate',806,[1,1,2,1]));
  data.push(pair('job','company',830,[1,1,2,1]),pair('term','acceptanceDate',884,[1,1,2,1]));
  for(const k of ['due','paid']){
   const amount=api.refund(q[k]);
   data.push(row(k==='due'?910:935,[label(labels[k]),cell(para('人民币'+(amount?.upper||'　万　千　百　拾　元整'),k,'center'),3),
    cell(para('￥'+(amount?.digits||''),k,'left'))]));
  }
  narrative('reason',2611);narrative('withheld',2691);
  foot.push(pair('manager','accountant',1221,[1,1,1,2]),pair('leader','contractor',1335,[1,1,1,2]));
 }else if(id===59){
  head.push(pair('project','category',799));
  data.push(pair('contact','phone',799),pair('amount','urgency',799),row(799,[label(labels.address),field('address',3)]));
  narrative('description',4601);narrative('materials',1619);narrative('quantity',1469);
  foot.push(pair('applicant','approver',2024));
 }
 const all=[...head,...data,...foot];
 all.forEach(measure);
 const sum=(list,k='height')=>list.reduce((n,r)=>n+r[k],0);
 function put(list){
  const extra=Math.max(0,sum(list)-room),space=sum(list)-sum(list,'min');
  const rows=list.map(r=>{
   const height=Math.max(r.min,r.height-(extra&&space?Math.ceil(extra*(r.height-r.min)/space):0));
   const cells=r.cells.map(c=>{
    const paras=c.paras.map(p=>p.bottom?{...p,before:Math.max(0,height-c.height-42)}:p);
    return {...c,paras};
   });
   return {...r,height,cells};
  });
  if(sum(rows)>room)throw Error('某一行内容超过整页，请分行或拆分记录。');
  items.push({type:'sheetPage',field:'wfpage',rows,widths,margin,note:def.note||'',pageBefore:!def.elevator&&!!items.length});
 }
 if(def.elevator){
  // Source geometry is retained for ordinary entries. A longer weekly or
  // monthly record can use another page, never a clipped exact-height row.
  if(sum(all,'min')>room){
   const index=data.findIndex(r=>r.min>room);
   if(index>=0)throw Error('单行内容过长，请移入附件材料，原文仍在编辑区。');
   const pages=[];let batch=[];
   for(const r of all){
    if(batch.length&&sum(batch,'min')+r.min>room){pages.push(batch);batch=[]}
    batch.push(r);
   }
   if(batch.length)pages.push(batch);
   pages.forEach((part,i)=>{put(part);items[items.length-1].pageBefore=i>0});
  }else put(all);
  if(id===22)text('附件材料：'+q.attachment,'wfattachment',{font:'宋体',size:12,line:385,indent:0,align:'left',before:75});
  return base;
 }
 if(sum(all,'min')<=room&&(!def.capacity||data.length<=def.capacity))put(all);
 else{
  const pending=data.slice();
  while(pending.length){
   const batch=[...head],max=def.capacity||Infinity;
   let count=0;
   while(pending.length&&count<max){
    const tail=pending.length===1?foot:[];
    if(sum(batch,'min')+pending[0].min+sum(tail,'min')>room)break;
    batch.push(pending.shift());count++;
   }
   if(!count)throw Error('单行记录过长，请拆分为多条。');
   if(!pending.length)batch.push(...foot);
   put(batch);
  }
 }
 return {...base,formCode:def.code,header:{code:def.code,branding:d.branding,title:d.kind,pt:id===46?16:18}};
}
if(typeof module!=='undefined')module.exports=buildWorkForm;

// Purposes are data. Each chooses defaults and suggested sections, not its own renderer.
// Names double as portable draft identifiers. Changing a label requires a migration.
const documentCatalog=(()=>{
 const forms=typeof module!=='undefined'?require('./forms.js'):workForms;
 const layouts={plain:'普通公文',red:'红头文件',letter:'信函',minutes:'会议记录表',brief:'纪要式',table:'表格式',report:'报告式',order:'命令式'};
 const standards={company:'企业标准',official:'国标参照',custom:'自定义'};
 const groups=new Map(),items=new Map();
 function group(title,rows){
  const names=[];
  for(const [types,layout,guide,recipient=false] of rows){
   for(const name of types.split(' ')){
    if(items.has(name))throw Error('重复的模板名称 '+name);
    const publicNotice=['通知','对外通知','公告','通告','公示','温馨提示','启事','风险提示书','告知书','声明','会议通知'].includes(name);
    const privateLetter=name==='工作联系函';
    const ends=({通知:'特此通知。',对外通知:'特此通知。',公告:'特此公告。',通告:'特此通告。',通报:'特此通报。',
     请示:'妥否，请批示。',项目请示:'妥否，请领导批示。',报告:'特此报告。',批复:'特此批复。',温馨提示:'感谢您的理解与配合！',整改通知书:'特此通知。',声明:'特此声明。',公示:'特此公示。'})[name]||
      (layout==='letter'?'特此函达。':'');
    names.push(name);items.set(name,{name,group:title,layout,guide,recipient,publicNotice,privateLetter,ends});
   }
  }
  groups.set(title,names);
 }
 group('标准公文',[
  ['决议','red','审议事项、决议内容、执行安排'],
  ['决定','red','决定依据、明确事项、执行要求'],
  ['命令（令）','order','发布依据、具体事项、施行时间'],
  ['公报','plain','事项背景、主要情况、公布内容'],
  ['公告','plain','公告事项、适用范围、生效时间、咨询方式'],
  ['通告','plain','适用范围、应知事项、执行期限'],
  ['意见','red','总体要求、主要措施、实施安排'],
  ['通知','plain','通知事项、时间地点、办理要求'],
  ['通报','plain','基本情况、原因分析、后续要求'],
  ['报告','report','工作概况、主要问题、下一步安排',true],
  ['请示','red','请示缘由、拟办意见、请示事项',true],
  ['批复','red','来文及文号、答复意见、落实要求',true],
  ['议案','report','提请审议事项、依据、具体方案',true],
  ['函','letter','来函缘由、商洽事项、回复要求',true],
  ['纪要','brief','会议情况、讨论事项、议定事项']
 ]);
 group('商务函件',[
  ['工作联系函','letter','使用项目原稿表头、签发栏和图文附件'],
  ['对外通知','plain','事由、具体时间、影响范围、配合事项、联系方式'],
  ['温馨提示','plain','提示缘由、办理方法、注意事项、感谢语'],
  ['公示','plain','公示内容、公示期限、意见反馈渠道'],
  ['启事','plain','基本情况、办理地点、联系方式'],
  ['告知书 告知函','letter','告知缘由、告知内容、办理方式',true],
  ['风险提示书 风险提示函','letter','风险情形、影响范围、防范建议',true],
  ['整改函 催办函','letter','事项依据、未完成事项、办理时限、反馈要求',true],
  ['协调函','letter','背景、协调事项、建议安排',true],
  ['回复函','letter','来函文号、逐项回复、后续联系',true],
  ['询价函','letter','需求说明、规格与数量、报价要求、截止时间',true],
  ['邀请函','letter','邀请事由、时间地点、参加方式、回执',true],
  ['感谢函','letter','致谢事由、具体帮助、感谢与祝愿',true]
 ]);
 group('工程技术',[
  ['人员分工','plain','逐人安排项目工程任务、重点点位、汇总时刻和反馈要求'],
  ['工作日报','plain','工程组个人计划、实绩、未测未完、影响、照片、下一步和汇总'],
  ['户内整改日报','report','户内整改进度汇报、按户销项、今日复查、加急进度、施工单位协调和次日安排'],
  ['工程维改工作报告','report','总体概况、各批次整改进度汇报、需重点协调及督办事项'],
  ['工程查验报告 查验报告 检查报告 专项检查报告','report','范围与依据、现场情况、问题清单、处理建议'],
  ['技术处理意见书 设计优化建议书','report','现状与问题、技术依据、建议方案、待确认事项'],
  ['技术联系单 技术核定单 技术交底书 工程签证单','table','工程部位、图纸依据、事项说明、签认意见'],
  ['整改通知书','plain','现场情况、整改要求、整改时限、资料提交与复查',true],
  ['复查报告 验收报告','report','范围与依据、核验记录、遗留事项、待确认结论'],
  ['整改回复单','table','原问题、处理说明、证明材料、待复查事项'],
  ['调研报告 可行性研究报告 评估报告 事故调查报告','report','调查范围、事实和资料、分析判断、处理建议']
 ]);
 group('行政制度',[
  ['项目请示','plain','请示缘由与方案、费用和主要条件、费用来源与请示事项',true],
  ['管理制度 管理办法 实施细则 管理规定 工作指引','report','目的与范围、职责分工、实施程序、监督与修订'],
  ['岗位职责','report','岗位目标、工作职责、权限、交接要求'],
  ['考核办法 奖惩规定','report','适用范围、评价依据、实施程序、申诉和复核'],
  ['任命书','red','任命事项、岗位职责、履职时间'],
  ['申请书 立项申请 费用申请 签报','report','申请原因、具体事项、所需资源、申请意见',true],
  ['审批单 呈批件','table','申请部门、事由、拟办意见、审批栏']
 ]);
 group('计划与汇报',[
  ['工作计划 工作部署','report','目标与范围、重点任务、时间安排、保障措施'],
  ['实施方案 专项方案','report','背景与目标、组织分工、实施步骤、检查要求'],
  ['工作总结 工作报告 述职报告','report','工作完成情况、存在问题、下一步计划'],
  ['专题汇报 专题报告','report','事项背景、当前进度、主要问题、拟办建议'],
  ['情况说明','plain','事项起因、核实经过、当前情况、后续安排'],
  ['工作简报','report','本期重点、工作进展、后续安排']
 ]);
 group('会议管理',[
  ['会议纪要 会议记录','minutes','会议主题、讨论情况、决定事项、跟进要求'],
  ['会议通知','plain','会议主题、会议时间和地点、参会范围、准备事项'],
  [forms.interview.kind,'table',forms.interview.definition.guide],
  ['会议议程','brief','会议主题、时间安排、议题与发言人'],
  ['会议决议','brief','审议事项、表决情况、通过事项、执行要求']
 ]);
 group('员工考核',forms.assessment.definitions.map(def=>[def.kind,'table',def.guide]));
 group('法律及合同',[
  ['项目合同','report','年度清掏、化粪池、污水管、污水井、集水井清掏、零星服务采购合同、水泵采购及安装、零星工程维修合同'],
  ['合同 协议书','report','签约主体与标的、双方权利义务、履行安排、争议处理、签署'],
  ['承诺书','plain','承诺主体、承诺事项、期限、签署'],
  ['授权委托书','plain','委托人与受托人、权限范围、有效期、签署'],
  ['异议函 违约通知书 违约告知函','letter','依据、事实、具体意见、回复要求',true],
  ['声明 声明书','plain','声明主体、事项与范围、说明内容']
 ]);
 group(forms.resident.group,forms.resident.kinds.map(k=>[k,'report',forms.records.get(k).guide]));
 group('电梯安全管理',forms.elevator.map(name=>[name,'table',forms.records.get(name).guide]));
 group('工程管理表单',forms.engineering.map(def=>[def.kind,'table',def.guide]));
 group('标准化管理',[
  ...[forms.incident,forms.ticket].map(name=>[name,forms.records.get(name).id?'table':'report',forms.records.get(name).guide]),
  ['SOP 操作规程 作业指导书','report','适用范围、人员与准备、操作步骤、异常处理、记录要求'],
  ['应急预案','report','适用场景、组织职责、响应流程、恢复与复盘'],
  ['巡检标准 服务标准 技术标准','report','适用范围、检查项目、判定依据、记录与复核'],
  ['移交清单 移交确认书 签收单 交接记录 档案目录','table','交接双方、移交范围、明细、遗留问题、签收']
 ]);
 const pins=['工作联系函','会议纪要','会议通知',forms.interview.kind,...forms.assessment.kinds,'人员分工','工作日报','对外通知','公告','温馨提示','整改通知书','项目请示','工程维改工作报告','户内整改日报','项目合同',forms.incident,forms.ticket,...forms.elevator,...forms.resident.kinds,...forms.engineering.map(def=>def.kind)];
 return {groups,items,layouts,standards,pins};
})();
if(typeof module!=='undefined')module.exports=documentCatalog;

// Shared, serializable draft and print model. All dimensions in twips except named font sizes (pt).
const projectDocs=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const marks=node?require('./marks.js'):textMarks;
 const catalog=node?require('./catalog.js'):documentCatalog;
 const fix=node?require('./rectification.js'):rectification;
 const request=node?require('./request.js'):projectRequest;
 const forms=node?require('./forms.js'):workForms;
 const formPrint=node?require('./forms-layout.js'):buildWorkForm;
 const contract=node?require('./contract.js'):projectContract;
 const contractPrint=node?require('./contract-print.js'):writeContract;
 const daily=node?require('./daily.js'):dailyReport;
 const work=node?require('./maintenance.js'):maintenance;
 const {today,clean,dateOK,one,lines}=node?require('./letter.js'):{today:()=>letterTools.today(),clean:letterTools.clean,dateOK:letterTools.dateOK,one:letterTools.one,lines:letterTools.lines};
 const format='project-document/v1',fontBody='仿宋_GB2312',fontTitle='宋体';
 const standardMargins=[25,20,20,25],officialMargins=[37,26,35,28];
 const meetingWidths=[1392,3407,1348,3453],normalBox=4735,largeBox=8606;
 const taskHeaders=['序号','工作事项','责任主体','完成时限'];
 const schema={
  title:180,to:150,number:68,date:10,issuer:95,dept:80,contact:240,body:50000,closing:300,attachments:3000,
  venue:90,clock:80,host:90,recorder:90,attendees:1400,excused:1000,theme:400,recordCode:30,effective:25,
  tableTitle:100,afterTable:10000,confirmation:900,scope:500,period:250,masthead:100
 };
 const mm=n=>Math.round(n*1440/25.4);
 const choices={standard:Object.keys(catalog.standards),layout:Object.keys(catalog.layouts),box:['normal','large','none'],pageStyle:['none','total','dash'],
  family:[fontBody,fontTitle],grid:['tasks','handover','action','approval','custom']};
 const ranges={size:[10.5,18],leading:[14,42],indent:[0,4],top:[16,45],bottom:[16,45],left:[16,42],right:[16,42]};
 const grids={tasks:taskHeaders,handover:['序号','移交内容','数量 / 单位','备注'],action:['序号','事项 / 部位','处理意见','跟进人'],approval:['序号','审批环节','意见','签字与日期']};
 const isMeeting=d=>['minutes','brief'].includes(d.layout);
 function check(ok,message){if(!ok)throw Error(message)}
 function config(name){
  const c=catalog.items.get(name);check(c&&!c.privateLetter,'请选择通用文书类型。');return c;
 }
 // Keep the plan and the report as ordinary editable title/body data. A
 // non-round-tripping import stays in full-text mode, without lost lines.
 const team=(()=>{
  const plan='人员分工',report='工作日报',is=k=>k===plan||k===report;
  const labels={plan:'计划任务',done:'实际完成',pending:'未测或未完点位',impact:'异常及影响',evidence:'照片或记录编号',next:'下一步及预计时间'};
  const keys=Object.keys(labels);
  const row=()=>({name:'',...Object.fromEntries(keys.map(k=>[k,'']))});
  const initial=(kind,n=1)=>({rows:Array.from({length:n},row),when:'17:40',summary:kind===plan?
   '各人报实际完成、未测或未完点位、照片及下一步时间。影响交付或安全的事项当场报，不等汇总。':''});
  function compose(kind,q){
   const lines=[];
   q.rows.forEach((r,i)=>{
    const tag=(i+1)+'. '+(r.name.trim()||'____');
    if(kind===plan)lines.push(tag+'：'+(r.plan.trim()||'________'));
    else{
     lines.push(tag);
     for(const k of keys)lines.push(labels[k]+'：'+(r[k].trim()||'________'));
    }
   });
   lines.push((q.when||'____:____')+'汇总：'+(q.summary.trim()||'________'));
   return lines.join('\n');
  }
  function read(kind,s){
   if(!is(kind))return;
   const a=s.split('\n'),tail=/^((?:[01]\d|2[0-3]):[0-5]\d|____:____)汇总：(.+)$/.exec(a.pop());
   if(!tail||!a.length)return;
   const unmask=s=>/^_{4,}$/.test(s)?'':s;
   const out={rows:[],when:tail[1].includes('_')?'':tail[1],summary:unmask(tail[2])};
   for(let i=0;i<a.length;){
    const m=(kind===plan?/^(\d+)\. ([^：]+)：(.+)$/:/^(\d+)\. (.+)$/).exec(a[i++]);
    if(!m||+m[1]!==out.rows.length+1||out.rows.length>=80)return;
    const v=row();v.name=unmask(m[2]);
    if(kind===plan)v.plan=unmask(m[3]);
    else for(const k of keys){
     const prefix=labels[k]+'：';
     if(!a[i]?.startsWith(prefix))return;
     v[k]=unmask(a[i++].slice(prefix.length));
    }
    out.rows.push(v);
   }
   return compose(kind,out)===s?out:undefined;
  }
  function fromPlan(d){
   const tasks=read(plan,d.body);
   check(d.kind===plan&&tasks,'请先按人员逐项填写，或在全文模式核对编号、姓名和汇总行。');
   const next=blank(report),q=initial(report,0);
   q.when=tasks.when;q.rows=tasks.rows.map(v=>({...row(),name:v.name,plan:v.plan}));
   next.title=d.title.endsWith(plan)?d.title.slice(0,-plan.length)+report:d.title+' · '+report;
   next.body=compose(report,q);next.embed=d.embed;next.pageStyle=d.pageStyle;
   if(d.standard==='custom')for(const key of ['standard','size','leading','indent','family','left','right','top','bottom'])next[key]=d[key];
   if(d.typography)next.typography=d.typography;
   return normalize(next);
  }
  return {plan,report,is,labels,keys,row,initial,compose,read,fromPlan};
 })();
 const meetingNotice=(()=>{
  const kind='会议通知',heads=['一、会议基本信息','二、会议议程','三、会议要求'];
  const defaults=()=>({
   intro:'为统筹推进各项工作，明确本月工作重点，现将月度会议有关事项通知如下：',
   when:'',early:'10',venue:'',attendees:'',
   agenda:['通报各项目经营情况，说明上月预算执行情况、存在的问题及改进措施。',
    '传达近期经营目标、工作部署和相关要求，明确本月工作重点。',
    '排查各项目安全隐患，部署后续安全管控工作。',
    '解读近期行业新规及公司相关政策，明确落实时间节点和责任分工。',
    '讨论各项目其他需要重点跟进的事项。'],
   rules:['请围绕会议议程，提前梳理相关工作，做好发言准备。',
    '请遵守会议纪律，将手机调至静音或振动状态，不随意离场，不闲聊。',
    '因特殊情况无法参会的，请提前向会议组织部门请假。请勿无故缺席、迟到、早退。']
  });
  const mask='____月____日（星期____）____时____分';
  function compose(q){
   const numbered=items=>items.map((s,i)=>(i+1)+'. '+(s.trim()||'________'));
   const sign=q.early&&q.early!=='0'?'请提前'+q.early+'分钟到场签到':'';
   const when=(q.when.trim()||mask)+(sign?(!q.when.trim()||q.when.length>20?'\n签到安排：'+sign+'。':'（'+sign+'）'):'');
   return [q.intro.trim(),heads[0],'会议时间：'+when,'会议地点：'+(q.venue.trim()||'________________________'),
    '参会人员：'+(q.attendees.trim()||'___________________________________'),heads[1],...numbered(q.agenda),
    heads[2],...numbered(q.rules)].filter(Boolean).join('\n');
  }
  // Use the full text as the saved document. Only offer structured editing
  // when the entire body can be represented, including every numbered line.
  function read(s){
   const a=lines(s).map(v=>v.replace(/^#{1,3}\s+/,'')),[b,c,d]=heads.map(h=>a.indexOf(h));
   if(b<0||c<=b||d<=c||d===a.length-1||c===d-1)return;
   const base=a.slice(b+1,c).map(v=>v.replace(/^[-•]\s*/,''));
   if(base.length===4&&/^(?:签到安排[：:])?请(?:参会人员)?提前(?:\d{1,3}|____)分钟到场签到。?$/.test(base[1])){
    base[0]+='（'+base.splice(1,1)[0].replace(/^签到安排[：:]/,'').replace(/。$/,'')+'）';
   }
   if(base.length!==3||!['会议时间','会议地点','参会人员'].every((v,i)=>new RegExp('^'+v+'[：:]').test(base[i])))return;
   const parse=v=>v.slice(5).trim().replace(/^_{4,}$/,'');
   const q={intro:a.slice(0,b).join('\n'),when:parse(base[0]),venue:parse(base[1]),attendees:parse(base[2]),early:''};
   q.when=q.when.replace(/[（(]请(?:参会人员)?提前(\d{1,3}|____)分钟到场签到[）)]$/,(_,n)=>{q.early=n;return ''}).trim();
   if(q.when===mask)q.when='';
   const items=rows=>rows.map((v,i)=>{
    if(/^[-•]\s+/.test(v))return v.replace(/^[-•]\s+/,'');
    const m=/^(\d{1,3})[、．.）)](?!\d)\s*(.+)$/.exec(v);
    return m&&Number(m[1])===i+1?m[2].replace(/^_{8}$/,''):null;
   });
   q.agenda=items(a.slice(c+1,d));q.rules=items(a.slice(d+1));
   if(q.agenda.includes(null)||q.rules.includes(null))return;
   return q;
  }
  return {kind,defaults,compose,read};
 })();
 const noticeEnding=kind=>kind==='公告'?'的公告':kind==='对外通知'?'的通知':'';
 function completeTitle(kind,value){
  const end=noticeEnding(kind),raw=one(value);
  if(!end||!raw)return raw;
  const t=raw.replace(/[：:。]\s*$/,'').trim();
  const core=(t.startsWith('关于')?t.slice(2):t).trim();
  const topic=(core.endsWith(end)?core.slice(0,-end.length):core).trim();
  return topic?'关于'+topic+end:'';
 }
 // Stationery belongs to this draft. Brand-specific art never becomes a process-wide default.
 const noticeKinds=new Set(['通知','对外通知','公告','通告','温馨提示','会议通知','告知书',fix.kind,...forms.resident.kinds]);
 const noticeBrand=kind=>noticeKinds.has(kind);
 const logoDefaults=()=>({left:'north',right:'key'});
 const checkedLogos=new WeakMap();
 function validateLogos(q){
  const valid=(ok)=>check(ok,'页眉标识无效，请重新选择图片。');
  valid(q&&Object.keys(q).length===2);
  for(const logo of [q.left,q.right]){
   if(['none','north','key'].includes(logo))continue;
   valid(logo&&typeof logo==='object'&&Object.keys(logo).length===3);
   const {w,h,url}=logo,last=checkedLogos.get(logo);
   if(last&&last.url===url&&last.w===w&&last.h===h)continue;
   valid([w,h].every(n=>Number.isInteger(n)&&n>0&&n<=1600)&&typeof url==='string'&&url.length<=245782&&
    /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(url)&&url.length%4===2);
   const b64=url.slice(22);
   const buf=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(b64):Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
   const view=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
   const n=i=>view.getUint32(i);
   valid(buf.length>=57&&buf.length<=184320&&n(8)===13&&n(12)===0x49484452&&n(16)===w&&n(20)===h);
   let data=false,finished=false;
   for(let i=33;i+12<=buf.length;){
    const size=n(i),tag=n(i+4);
    i+=size+12;
    valid(i<=buf.length&&tag!==0x49484452&&tag!==0x6163544c);
    if(tag===0x49444154&&size)data=true;
    if(tag===0x49454e44){finished=size===0&&i===buf.length;break}
   }
   valid(data&&finished);checkedLogos.set(logo,{url,w,h});
  }
 }
 function stationery(d,m){
  if(!noticeBrand(d.kind)||!d.branding||m.header||m.record)return m;
  const logos=d.noticeLogos||logoDefaults(),marks=[];
  const height=Math.min(29,m.geo.t/20-19);
  const mid=Math.min(39,m.geo.t/20-height/2-6);
  for(const side of ['left','right']){
   const value=logos[side];
   if(value==='none')continue;
   const source=typeof value==='string'?value:'custom';
   const ratio=source==='north'?836/194:source==='key'?1:value.w/value.h;
   const w=Math.min(source==='north'?100:116,height*ratio),h=w/ratio;
   marks.push({side,source,w,h,y:mid-h/2,...(source==='custom'?{url:value.url}:{})});
  }
  if(marks.length)m.header={notice:true,branding:true,marks};
  return m;
 }
 function blank(kind){
  const c=config(kind),record=c.layout==='minutes',brief=c.layout==='brief',publicView=c.publicNotice;
  const grid=/移交|签收|交接|档案/.test(kind)?'handover':/审批|呈批/.test(kind)?'approval':c.layout==='table'?'action':'tasks';
  return {format,kind,standard:'company',layout:c.layout,
   ...Object.fromEntries(Object.keys(schema).map(k=>[k,''])),
   date:today(),showDate:true,weekday:true,venue:record?'物业办公室':'',recordCode:'JL-XZ-06B',effective:'23-05-26',
   issuer:record||brief||publicView||c.group==='法律及合同'?'':'深圳市北方物业管理有限公司',dept:record||brief||publicView||c.group==='法律及合同'?'':'湖南分公司',
   box:record?'normal':'none',branding:true,grid,tableTitle:record?'重点工作完成节点':'',rows:[],headers:taskHeaders.slice(1),
   pageStyle:record||publicView?'none':'total',embed:true,family:fontBody,size:record?12:14,leading:record?16:26,indent:record?0:2,
   top:25,right:20,bottom:20,left:25,
   ...(team.is(kind)?{issuer:'',dept:'',date:'',showDate:false,indent:0,size:kind===team.plan?13:12,leading:kind===team.plan?21:17,left:20,right:20,top:19,bottom:19,title:'____月____日｜________'+kind,body:team.compose(kind,team.initial(kind))}:{}),
   ...(kind===meetingNotice.kind?{to:'各位参会人员',showDate:false,body:meetingNotice.compose(meetingNotice.defaults())}:{}),
   ...(noticeBrand(kind)?{noticeLogos:logoDefaults()}:{}),
   ...(kind===fix.kind?{rect:fix.blank(),title:fix.titles[0],to:'业主/房屋使用人',issuer:'',dept:'',closing:c.ends,size:12,leading:20,top:20,left:20}:{}),
   ...(kind===request.kind?{request:request.blank(),to:'分公司领导',closing:c.ends,pageStyle:'none',size:12,leading:22.5}:{}),
   ...(forms.records.has(kind)?{sheet:forms.blank(kind),title:kind,date:'',showDate:false,issuer:'',dept:'',recordCode:forms.records.get(kind).code,effective:'',family:forms.records.get(kind).id?fontTitle:fontBody,pageStyle:'none'}:{}),
   ...(kind===contract.kind?{contract:contract.blank(),date:'',showDate:false,issuer:'',dept:'',family:fontTitle,pageStyle:'total'}:{}),
   ...(kind===daily.kind?{daily:daily.blank(),date:'',showDate:false,issuer:'',dept:'',pageStyle:'none',branding:false,size:13,leading:24,top:22,bottom:19,left:22,right:22}:{}),
   ...(kind===work.kind?{job:work.blank(),title:kind,issuer:'',dept:'',pageStyle:'none',showDate:false,family:fontTitle,size:12,leading:23.5,left:32,right:32,top:25.5,bottom:25.5}:{})};
 }
 function normalize(input,strict=false){
  check(input&&input.format===format,'无法识别此文书草稿。');
  const base=blank(input.kind),d={...base,...input};
  for(const k of Object.keys(input))check(k==='marks'||k==='typography'||k==='generated'||Object.hasOwnProperty.call(base,k),'未知文书字段 '+k);
  for(const [k,max] of Object.entries(schema)){
   check(typeof d[k]==='string'&&d[k].length<=max,'字段缺失或过长 '+k);
   d[k]=clean(d[k]);
   if(!['body','attachments','afterTable','confirmation','attendees','excused'].includes(k))check(!d[k].includes('\n'),'请使用单行字段 '+k);
  }
  for(const [k,list] of Object.entries(choices))check(list.includes(d[k]),'无效文书选项 '+k);
  for(const [k,[a,b]] of Object.entries(ranges))check(Number.isFinite(d[k])&&d[k]>=a&&d[k]<=b&&Number.isInteger(d[k]*2),'自定义参数超出范围 '+k);
  check(d.standard!=='custom'||d.leading>=d.size+2,'行距请至少比字号大 2 磅。');
  for(const k of ['embed','weekday','branding','showDate'])check(typeof d[k]==='boolean','无效的文书开关 '+k);
  check(!d.date||dateOK(d.date),'请核对日期。');
  if(noticeBrand(d.kind))validateLogos(d.noticeLogos);
  if(d.kind===fix.kind)d.rect=fix.normalize(d,strict);
  if(d.kind===work.kind)d.job=work.normalize(d,strict);
  const row=(r,limit)=>Array.isArray(r)&&r.length===3&&r.every(s=>typeof s==='string'&&s.length<=limit&&!/[\r\n]/.test(s));
  check(row(d.headers,28)&&d.headers.every(s=>s.trim()),'请填写三列表头。');
  check(Array.isArray(d.rows)&&d.rows.length<=200&&d.rows.every(r=>row(r,200)),'最多 200 行，每个单元格最多 200 字。');
  if(d.kind===request.kind)d.request=request.normalize(d,strict);
  if(d.kind===daily.kind){d.daily=daily.normalize(d);d.title=daily.title(d.daily)}
  if(d.kind===contract.kind){d.contract=contract.normalize(d,strict);d.title=contract.title(d.contract)}
  if(forms.records.has(d.kind)){
   d.sheet=forms.normalize(d,strict);d.title=d.kind;
   check(d.recordCode===forms.records.get(d.kind).code,'表单编号与所选模板不符。');
   check(!d.recordCode||d.pageStyle==='none','编号表单沿用原表，不另加页脚。');
  }
  if(strict&&!d.daily&&!d.contract&&!d.sheet){
   check(d.title.trim(),'请填写文书标题或会议名称。');
   check(d.body.trim()||d.rows.some(r=>r[0].trim()),'请填写正文或工作事项。');
   check(!d.rows.some(r=>r.some(s=>s.trim())&&!r[0].trim()),'请补全明细表第一栏的内容。');
   if(isMeeting(d)||d.showDate)check(dateOK(d.date),'请填写有效日期。');
   if(isMeeting(d))check(d.venue.trim(),'请填写会议地点。');
   if(d.layout==='minutes')check([...d.recordCode].reduce((n,x)=>n+(x.charCodeAt(0)>255?2:1),0)<=18,'页眉编号过长，请使用 18 个半角字符以内的编号。');
   if(!isMeeting(d)&&config(d.kind).recipient)check(d.to.trim(),'请填写主送对象。');
   if(!isMeeting(d)&&d.layout!=='table'&&(!d.job||d.showDate||d.dept)&&(!team.is(d.kind)||d.showDate||d.dept))check(d.issuer.trim(),'请填写署名单位或签署人。');
   if(['red','letter','order'].includes(d.layout))check(d.issuer.trim()||d.masthead.trim(),'请填写版头单位。');
   if(d.layout==='order')check(d.number.trim(),'命令式须填写完整编号。');
  }
  if(strict&&d.request)check(!request.header(d,style(d).geo).wide,'页眉文号过长，请缩短项目简称或改用简短的自定文号。');
  if(d.generated!==undefined){
   check(d.generated&&typeof d.generated==='object'&&!Array.isArray(d.generated)&&Object.keys(d.generated).length<=1000,'预览标记格式错误。');
   for(const [key,s] of Object.entries(d.generated))check(/^p\d{1,5}$/.test(key)&&typeof s==='string'&&s.length<=50000,'预览标记内容错误。');
  }
  marks.normalize(input,d);
  if(d.generated){
   // Generated text (e.g. a calculated rate) never supplies document content.
   // Keep its formatting only when both the paragraph and its value still match.
   const items=buildModel(d).items,keep={};
   d.marks={...d.marks};
   for(const [key,s] of Object.entries(d.generated)){
    const item=items[+key.slice(1)],path='generated.'+key;
    if(d.marks[path]&&item?.type==='p'&&item.text===s)keep[key]=s;else delete d.marks[path];
   }
   if(!Object.keys(d.marks).length)delete d.marks;
   if(Object.keys(keep).length)d.generated=keep;else delete d.generated;
  }
  return d;
 }
 function style(d){
  if(d.sheet)return forms.style(d.kind);
  if(d.contract)return contract.style(d.contract);
  if(d.request)return request.style(d);
  if(d.daily){
   const side=mm(22),top=mm(22),end=mm(19);
   return {geo:{w:11906,h:16838,l:side,r:side,t:top,b:end,header:720,footer:560,width:11906-2*side,safeBottom:end,printTop:top},size:13,line:d.daily.workRates?.length?420:480,family:fontBody,indent:2};
  }
  const record=d.layout==='minutes',custom=d.standard==='custom',official=d.standard==='official';
  const [t,r,b,l]=(custom?[d.top,d.right,d.bottom,d.left]:official?officialMargins:d.rect?[20,20,20,20]:standardMargins).map(mm);
  const header=record?851:720,footer=d.pageStyle==='none'?0:Math.min(720,b-320);
  const geo={w:11906,h:16838,l,r,t,b,header,footer,width:11906-l-r,safeBottom:b};
  if(!custom&&!official&&!d.rect){geo.l=1418;geo.t=1418;geo.width=geo.w-geo.l-geo.r}
  if(!custom&&!official&&team.is(d.kind)){
   const side=mm(20),end=mm(19);
   return {geo:{...geo,l:side,r:side,t:end,b:end,printTop:end,safeBottom:end,width:geo.w-2*side},size:d.kind===team.plan?13:12,line:d.kind===team.plan?420:340,family:fontBody,indent:0};
  }
  if(!custom&&!official&&d.job){
   Object.assign(geo,{t:1440,b:1440,safeBottom:1440,l:1800,r:1800,width:geo.w-3600});
   return {geo:{...geo,printTop:geo.t},size:12,line:468,family:fontTitle,indent:2};
  }
  if(official){geo.width=mm(156);geo.r=geo.w-geo.l-geo.width;geo.b=geo.safeBottom=geo.h-geo.t-mm(225)}
  geo.printTop=record?Math.max(geo.t,header+980):geo.t;
  const size=custom?d.size:official?16:record||d.rect?12:14;
  const line=custom?d.leading*20:official?Math.floor(mm(225)/22):record?312:d.rect?400:520;
  return {geo,size,line,family:custom?d.family:fontBody,indent:custom?d.indent:record?0:2};
 }
 const cnDate=(s,weekday=false)=>{
  if(!dateOK(s))return '';
  const [year,month,day]=s.split('-').map(Number);
  return year+'年'+month+'月'+day+'日'+(weekday?'星期'+'日一二三四五六'[new Date(Date.UTC(year,month-1,day)).getUTCDay()]:'');
 };
 const normalizeTo=s=>one(s).replace(/[：:]\s*$/,'');
 function titleLevel(text){
  if(text.length>65||/[，。；！？]$/.test(text))return 0;
  return /^(?:[一二三四五六七八九十百]+[、．]|第.{1,6}[章节部分])/.test(text)?1:/^[（(][一二三四五六七八九十百]+[)）]/.test(text)?2:0;
 }
 function model(d,trace=false){return marks.project(d,stationery(d,buildModel(d)),trace)}
 function buildModel(d){
  const c=config(d.kind),{geo:g,size,line,family,indent}=style(d);
  const meeting=isMeeting(d),record=d.layout==='minutes',items=[];
  const text=(s,field,opts={})=>{
   if(s)items.push({type:'p',text:s,field,size,line,font:family,align:'both',indent:0,before:0,after:0,...opts});
  };
  if(d.sheet)return formPrint(d,forms,{text,items,cnDate});
  if(d.contract)return contractPrint(d,contract,{text,items,cnDate});
  if(d.daily){
   daily.write(d.daily,text,item=>items.push(item));
   return {project:true,kind:d.kind,subject:daily.title(d.daily),embed:d.embed,geo:g,size,line,family,items,no:'',record:false,header:null,pageStyle:d.pageStyle,date:''};
  }
  if(d.request){
   const header=request.header(d,g);
   request.write(d,{text,items,g,line,cnDate});
   return {project:true,request:true,kind:d.kind,subject:one(d.title),embed:d.embed,geo:g,size,line,family,items,
    no:header.code,header,pageStyle:d.pageStyle,date:d.date};
  }
  const r=d.rect,title=r?fix.label(d):one(d.title)||(noticeEnding(d.kind)?'关于________'+noticeEnding(d.kind):''),issuer=one(d.issuer),dept=one(d.dept),no=r?fix.number(d):one(d.number);
  const meetingTime=[cnDate(d.date,d.weekday),one(d.clock)].filter(Boolean).join('　');
  const stamp=cnDate(d.date),prefix=one(d.masthead)||issuer;
  const heading=(s,field,opts={})=>text(s,field,{role:'heading',bold:true,before:130,after:50,keep:true,together:true,...opts});
  if(d.job){
   work.write(d,{text,heading,cnDate,size,line,indent});
   // Match Word's Chinese punctuation compression only in the original report style.
   if(d.standard==='company')for(const item of items)if(item.role!=='title')item.reportSpacing=true;
  }else if(r){
   text(title,'title',{role:'title',font:fontTitle,bold:true,size:20,line:620,align:'center',after:180,keep:true,together:true});
   text('编号：'+no,'number',{size:11,line:360,align:'right',keep:true,together:true,after:60});
   const recipient=one(d.to).replace(/^致\s*[：:]\s*/,'');
   text('致：'+[fix.unit(r.room).address,recipient].filter(Boolean).join(' '),'to',{bold:true,keep:true,together:true});
   if(one(r.phone))text('联系电话：'+one(r.phone),'phone',{keep:true,together:true});
  }else if(record){
   const form=[
    ['会议名称',title,'会议地点',one(d.venue)],
    ['会议时间',meetingTime],
    ['主持人',one(d.host),'记录人',one(d.recorder)]
   ];
   items.push({type:'form',field:'title',rows:form,widths:meetingWidths,heights:[526,531,516]});
   heading('一、会议内容','body',{font:fontTitle,size:12,line:330,before:20,after:0});
  }else{
   const red=['red','order','brief'].includes(d.layout),letter=d.layout==='letter';
   if((red||letter)&&prefix){
    const suffix=({red:'文件',order:'命令',brief:'纪要'})[d.layout]||'';
    const s=prefix+(one(d.masthead)||!suffix||prefix.endsWith(suffix)?'':suffix);
    text(s,'masthead',{role:'masthead',font:fontTitle,bold:true,size:s.length>18?21:25,line:780,align:'center',color:red?'B02024':'111111',keep:true,rule:letter||!no,after:150});
   }
   if(no)text(no,'number',{align:letter?'right':'center',size:13,line:430,rule:red,keep:true,after:100});
   text(title,'title',{role:'title',handLines:(d.kind===meetingNotice.kind||team.is(d.kind))&&title.includes('____'),font:fontTitle,bold:true,size:d.layout==='report'?22:d.standard==='official'?22:20,line:650,align:'center',before:red||letter?380:80,after:340,keep:true,together:true});
   if(meeting){
    for(const [label,s,k] of [['会议时间',meetingTime,'date'],['会议地点',d.venue,'venue'],['主持人',d.host,'host'],['记录人',d.recorder,'recorder']]){
     if(one(s))text(label+'：'+one(s),k,{keep:true});
    }
   }else if(normalizeTo(d.to))text(normalizeTo(d.to)+'：','to',{keep:true,together:true});
  }
  if(meeting){
   for(const [label,k] of [['会议主题','theme'],['参会人员','attendees'],['请假人员','excused']])if(d[k].trim())text(label+'：'+lines(d[k]).join('、'),k,{strong:true});
  }else{
   for(const [label,k] of [['涉及范围','scope'],['时间安排','period']])if(one(d[k]))text(label+'：'+one(d[k]),k,{strong:true,indent});
  }
  const teamRows=team.read(d.kind,d.body);
  const lastBreak=teamRows?d.body.lastIndexOf('\n'):-1;
  function paragraphs(raw,field){
   let search=0;
   for(const s of lines(raw)){
    const at=raw.indexOf(s,search);search=at+s.length;
    // Explicit Markdown headings and ordinary Chinese outline labels share the same typography.
    const marked=s.match(/^(#{1,3})\s+(.+)$/),title=marked?marked[2]:s;
    const level=marked?Math.min(2,marked[1].length):titleLevel(s);
    const offset=at+(s.length-title.length);
    if(level)heading(title,field,{role:level===1?'heading':'subheading',size:size+(record?level===1?3:1:0),line:record?Math.max(line,level===1?480:400):line,offset});
    else{
     const strong=/^[\u3400-\u9fff]{2,8}：\S/.test(s)&&c.publicNotice;
     const list=/^(?:\d{1,3}[、．.）)](?!\d)|[（(]\d{1,3}[）)]|[•●])/.test(s);
     const notice=d.kind===meetingNotice.kind||team.is(d.kind),numbered=notice&&list;
     if(field==='body'&&teamRows){
      const summary=/^(?:\d\d:\d\d|____:____)汇总：/.test(s),group=d.kind===team.report;
      const next=s.startsWith(team.labels.next+'：');
      const last=raw.indexOf('\n',search)===lastBreak;
      const written=group&&!list&&/：________$/.test(s)?s+'________________________':s;
      text(written,field,{indent:0,left:group&&!summary&&!list?size*30:0,handLines:s.includes('____'),offset,
       strong:!group||!list,bold:group&&list,before:summary?100:group&&list?80:0,
       keep:!summary&&(group&&!next||last),together:s.length<340});
      continue;
     }
     text(s,field,{indent:numbered?-1.5:list?0:indent,left:numbered?size*30:0,handLines:notice&&s.includes('____'),strong,offset});
    }
   }
  }
  if(r){
   fix.sections(d).forEach(([name,key,value],i)=>{
    if(name)heading('一二三四五六七八九'[i]+'、'+name,key,{before:70,after:0});
    paragraphs(value,key);
   });
  }else if(!d.job)paragraphs(d.body,'body');
  const indices=[];
  const data=d.rows.filter((r,i)=>{if(r.some(s=>one(s))){indices.push(i);return true}return false});
  if(data.length||d.layout==='table'){
   if(one(d.tableTitle))heading(one(d.tableTitle),'tableTitle');
   const headers=d.grid==='custom'?['序号',...d.headers]:grids[d.grid];
   const body=data.length?data:Array.from({length:4},()=>['','','']);
   items.push({type:'grid',field:'rows',indices,rows:[headers,...body.map((r,i)=>[String(i+1),...r.map(one)])],
    widths:[706,3336,2136,2196],heights:[500,...body.map(()=>data.length?460:720)]});
  }
  paragraphs(d.afterTable,'afterTable');
  if(meeting){
   if(d.confirmation.trim()){
    heading('参会人员确认','confirmation',{size:13,line:410});
    paragraphs(d.confirmation,'confirmation');
   }
   if(d.box!=='none'){
    items.push({type:'signBox',field:'box',label:record?'二、会议签到区：':'会议签到区：',height:d.box==='large'?largeBox:normalBox});
   }
  }else{
   if(r&&items.length&&items[items.length-1].type==='p'){
    // Keep a short final subsection with the sign-off, not only its closing sentence.
    const end=items.length-1;
    let last=end;
    for(let j=end;j>=Math.max(0,end-4)&&items[j].type==='p';j--){
     if(items[j].role==='heading'){last=j;break}
    }
    if(items.slice(last).reduce((n,b)=>n+b.text.length,0)>350)last=end;
    for(let j=last;j<=end;j++)items[j].keep=true;
   }
   const closing=one(d.closing);
   if(closing){
    const raw=d.body.trimEnd();
    if(raw.slice(raw.lastIndexOf('\n')+1).trim()!==closing)text(closing,'closing',{indent,keep:true,together:true});
   }
   const attached=lines(d.attachments);
   attached.forEach((s,i)=>text((i?'':'附件：')+(attached.length>1?(i+1)+'、':'')+s.replace(/^附件[：:]\s*/,''),'attachments',{indent,keep:i===attached.length-1}));
   if(!r&&one(d.contact))text('联系方式：'+one(d.contact),'contact',{indent,keep:true});
   const receipt=r?fix.receipt(r):[];
   const sign=[issuer+(r?.seal&&!/盖章[）)]$/.test(issuer)?'（盖章）':''),dept,r&&one(d.contact)?'联系电话：'+one(d.contact):'',d.showDate?stamp:r?.handDate].filter(Boolean);
   if(sign.length){
    if(d.kind===meetingNotice.kind&&items.length)items[items.length-1].keep=true;
    const width=Math.min(g.width,Math.max(...sign.map(s=>Array.from(s).length),10)*size*20+10);
    text(sign.join('\n'),'issuer',{role:'signature',handLines:d.kind===meetingNotice.kind&&issuer.includes('____'),align:'center',left:g.width-width,before:line*.8|0,together:true,keep:!!receipt.length,line:Math.max(line-40,size*24)});
   }
   if(receipt.length)text(receipt.join('\n'),'receipt',{role:'receipt',font:fontTitle,align:'left',together:true,size:11,line:470,before:220});
  }
  return {project:true,kind:d.kind,subject:title,embed:d.embed,geo:g,size,line,family,items,no,record,
    listCount:d.job?d.job.areas.length+1:0,
    header:record?{branding:d.branding,effective:one(d.effective),code:one(d.recordCode)}:null,pageStyle:d.pageStyle,date:d.date};
 }
 function prepare(raw){
  const d=normalize(raw,true);
  return {d,m:model(d)};
 }
 function nextRequest(src){
  const d=blank(request.kind),q=src.request;
  d.issuer=one(src.issuer);d.dept=one(src.dept);d.branding=src.branding;d.embed=src.embed;
  Object.assign(d.request,{project:one(q.project),center:one(q.center),paper:q.paper,category:q.category});
  d.title=request.title(d.request);
  return d;
 }
 // Start from a clean draft. Neither the historical body nor old counts, contacts or signatures
 // are copied to a blank form. Handwriting rules only exist in the printable model.
 function emptyForm(input){
  const src=normalize(input),d=src.request?nextRequest(src):blank(src.kind);
  check(catalog.pins.includes(d.kind),'此文种请使用普通导出。');
  d.date='';d.embed=src.embed;
  if(d.noticeLogos){
   d.branding=src.branding;
   d.noticeLogos=Object.fromEntries(Object.entries(src.noticeLogos).map(([k,v])=>[k,typeof v==='string'?v:{...v}]));
  }
  if(src.typography)d.typography=src.typography;
  if(team.is(d.kind)){
   const q=team.initial(d.kind,d.kind===team.plan?7:2);
   d.body='';
   return {d,m:model({...d,body:team.compose(d.kind,q)})};
  }
  if(d.kind===meetingNotice.kind){
   const q=meetingNotice.defaults();q.early='____';d.body='';
   return {d,m:model({...d,title:'______________月度会议通知',body:meetingNotice.compose(q),issuer:'________________'})};
  }
  if(d.sheet){d.sheet=forms.blank(d.kind,true);d.branding=src.branding;return {d,m:model(d)}}
  if(d.contract){
   d.contract=contract.blank(src.contract.type);
   d.contract.watermark=src.contract.watermark;d.branding=src.branding;d.pageStyle=src.pageStyle;
   d.title=contract.title(d.contract);
   return {d,m:model(d)};
  }
  if(d.daily){
   d.daily.project=src.daily.project;d.pageStyle=src.pageStyle;d.title=daily.title(d.daily);
   // Retain the requested amount of writing space. Never copy rooms, points, counts or free text.
   if(src.daily.workRates?.length)d.daily.workRates=src.daily.workRates.map(()=>daily.workRate());
   else if(daily.salesInput.some(k=>src.daily[k])||src.daily.urgentFull)d.daily.workRates=[daily.workRate()];
   if(src.daily.omitCoordination){d.daily.omitCoordination=true;d.daily.firms=[]}
   if(src.daily.urgentUnits?.length)d.daily.urgentUnits=src.daily.urgentUnits.map(()=>daily.urgentUnit());
   if(src.daily.trades?.length)d.daily.trades=src.daily.trades.map(r=>daily.trade(daily.trades.includes(r.trade)?r.trade:''));
   return {d,m:model(d)};
  }
  if(d.request){
   const f=normalize(d),fill=n=>Array(n).fill('＿'.repeat(f.request.paper==='original'?30:31)).join('\n');
   f.title=d.title||'关于'+(d.request.project||'________')+'________的请示';
   f.body=fill(3);f.request.terms=fill(4);f.request.decision=fill(2);
   if(!f.request.project&&!f.request.center)f.request.center='________客户服务中心';
   f.issuer=f.issuer||'________________';
   const m=model(f);
   for(const b of m.items){
    if(b.role==='signature')b.text+='\n______年____月____日';
    if(/^＿+$/.test(b.text)){b.font=fontTitle;b.color='777777';b.tracking=0}
   }
   return {d,m};
  }
  if(d.job){
   d.job.project=src.job.project;
   d.job.areas=src.job.areas.map(a=>({...work.area(a.name),range:a.range}));
   d.title=one(d.job.project)+d.kind;
  }else if(d.layout==='minutes'){
   d.venue='';d.branding=src.branding;d.recordCode=src.recordCode;d.effective=src.effective;
  }else{
   d.issuer=one(src.issuer);d.dept=one(src.dept);
   if(d.rect){
    if(fix.titles.includes(src.title))fix.chooseTitle(d,src.title);
    d.rect.receipt=src.rect.receipt;d.rect.log=src.rect.log;d.rect.seal=src.rect.seal;
   }else d.showDate=src.showDate;
  }
  const f=normalize(d),fill=(n,w)=>Array(n).fill('＿'.repeat(w)).join('\n');
  if(f.job){
   f.title=(one(f.job.project)||'________')+f.kind;
   for(const a of f.job.areas)a.progress=fill(3,29);
   f.body=fill(3,29);
  }else if(f.layout==='minutes'){
   f.body=fill(5,36);
   f.rows=Array.from({length:3},()=>['______________','________','________']);
  }else{
   f.showDate=false;f.issuer=f.issuer||'________________';
   if(f.rect){
    f.rect={...f.rect,room:'____栋____室',basis:fill(2,35),actions:fill(3,35),reply:fill(1,28),due:fill(1,28),review:fill(2,35)};
    f.contact='________________';f.body=fill(3,35);
   }else{
    f.title='关于____________的'+(d.kind==='对外通知'?'通知':d.kind);
    if(d.kind!=='公告')f.to='尊敬的各位业主';
    f.body=fill(12,30);f.closing=config(f.kind).ends;
   }
  }
  const m=model(f);
  for(const b of m.items){
   if(b.type==='grid'){
    b.heights=b.heights.map((h,i)=>i?660:h);
    b.rows.slice(1).forEach(row=>row.fill('',1));
   }
   if(b.field==='body'&&m.record)b.line=470;
   if(b.type==='p'&&/^＿+$/.test(b.text)){b.font=fontTitle;b.color='777777'}
   if(b.role==='signature'&&d.showDate&&!d.rect)b.text+='\n______年____月____日';
   if(d.job&&b.type==='p')b.text=b.text.replace(/闭环率—/g,'闭环率____%');
  }
  return {d,m};
 }
 function filenameWarning(name,day){
  const stamp=name.match(/(?:^|[^\d])((?:19|20)\d{2})(\d{2})(\d{2})(?!\d)/);
  const fileDay=stamp&&stamp.slice(1).join('-');
  return fileDay&&dateOK(fileDay)&&day&&fileDay!==day?'文件名日期 '+fileDay+' 与表内会议日期 '+day+' 不同，请核对。':'';
 }
 return {format,catalog,team,meetingNotice,noticeBrand,logoDefaults,validateLogos,noticeEnding,completeTitle,blank,config,normalize,model,prepare,emptyForm,nextRequest,style,schema,choices,cnDate,grids,ranges,isMeeting,taskHeaders,filenameWarning};
})();
if(typeof module!=='undefined')module.exports=projectDocs;

// A project document shares the archive, fonts and OOXML primitives with the original letter.
function writeProject(m,kit){
 const {fmt,p,textP,run,font,table,imageRun,art,rels,files,links,xml,ns}=kit;
 const parts=[],width=m.geo.width;
 let bookmarkId=10000;
 function interviewField(name,value){
  const id=++bookmarkId;
  return '<w:bookmarkStart w:id="'+id+'" w:name="LA_talk_'+name+'"/>'+value+'<w:bookmarkEnd w:id="'+id+'"/>';
 }
 // Only properties from the current document live here. Repeated form cells
 // and table rows usually share two or three complete Word run styles.
 const faces=new Map();
 const face=(name,size,bold=false,color,tracking=0)=>{
  const key=name+'|'+size+'|'+(bold?1:0)+'|'+(color||'')+'|'+tracking;
  let props=faces.get(key);if(props)return props;
  props=font(name,Math.round(size*2),bold?'b':'');
  if(color)props=props.replace('000000',color);
  if(tracking)props=props.replace('<w:sz ','<w:spacing w:val="'+tracking+'"/><w:sz ');
  if(faces.size<64)faces.set(key,props);
  return props;
 };
 const song=(size,bold=false)=>face('宋体',size,bold);
 const titleFont=f=>fmt.faces.props(f,m.typography?.title),bodyFont=f=>fmt.faces.props(f,m.typography?.body);
 const empty=(keep=false)=>p('',{line:20,keep,f:song(1)});
 const body=(s,f,opts={})=>textP(s,{f,align:'center',line:340,...opts});
 const fit=w=>{
  const sum=w.reduce((a,b)=>a+b,0),out=w.map(n=>Math.round(n*width/sum));
  out[out.length-1]+=width-out.reduce((a,b)=>a+b,0);return out;
 };
 if(m.listCount){
  const left=Math.round(60*m.size),hanging=Math.round(30*m.size);
  const defs=Array.from({length:m.listCount},(_,i)=>'<w:num w:numId="'+(i+1)+'"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>');
  const level='<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0">'+
   '<w:start w:val="1"/><w:numFmt w:val="decimal"/><w:suff w:val="tab"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/>'+
   '<w:pPr><w:tabs><w:tab w:val="num" w:pos="'+left+'"/></w:tabs><w:ind w:left="'+left+'" w:hanging="'+hanging+'"/></w:pPr>'+
   bodyFont(face(m.family,m.size))+'</w:lvl></w:abstractNum>';
  files.push(['word/numbering.xml',xml+'<w:numbering '+ns+'>'+level+defs.join('')+'</w:numbering>']);
  links.push([links.length+1,'numbering','numbering.xml']);
 }
 if(m.liftPaper){
  const rs=[];
  const backdrop=imageRun(art.backdrop,m.geo.w/20,m.geo.h/20,rs,'维保通知底图')
   .replace(/<wp:inline [^>]*>/,'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV>')
   .replace('<wp:docPr','<wp:wrapNone/><wp:docPr').replace('</wp:inline>','</wp:anchor>');
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+p(backdrop,{line:20,f:song(1)})+'</w:hdr>'],['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.assessment){
  const {branding,effective,code}=m.header,rs=[],small=song(10.5,true);
  const mark=branding?imageRun(art.request,92,20,rs,'北方物业'):'';
  const tab='<w:r><w:tab/></w:r>',tabs='<w:tabs><w:tab w:val="right" w:pos="'+(width-18)+'"/></w:tabs>';
  const border='<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="000000"/></w:pBdr>';
  const date=p(run('生效时间：'+effective,small),{align:'right',line:400,f:small});
  const number=p(mark+tab+run('文件编号：'+code,small),{line:465,border,tabs,f:small});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+date+number+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.interview){
  const {branding,effective,title,custom,pt}=m.header,rs=[],small=song(10.5,true),large=titleFont(song(pt,true));
  const mark=branding?imageRun(art.request,92,20,rs,'北方物业'):'';
  const tabs='<w:tabs><w:tab w:val="right" w:pos="'+(width-18)+'"/></w:tabs>';
  const date=effective?'<w:r><w:tab/></w:r>'+interviewField('date',run('生效时间：'+effective,small)):'';
  const border='<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="000000"/></w:pBdr>';
  const first=p(mark+date,{line:466,tabs,f:small});
  const second=p(interviewField(custom?'name':'auto',run(title,large)),{line:465,align:'center',border,f:large});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+first+second+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.formCode){
  const {branding,title,pt,code}=m.header,rs=[];
  const logo=branding?imageRun(art.request,99,22.5,rs,'北方物业'):'';
  const small=song(10,true),tab='<w:r><w:tab/></w:r>';
  const tabs='<w:tabs><w:tab w:val="center" w:pos="'+Math.round(width/2)+'"/><w:tab w:val="right" w:pos="'+(width-14)+'"/></w:tabs>';
  const border='<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="000000"/></w:pBdr>';
  const block=p(logo+tab+run(title,titleFont(song(pt,true)))+tab+run('文件编号：'+code,small),{before:360,line:520,border,tabs,f:small});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+block+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.contract){
  const {branding,watermark,code}=m.header,rs=[],annual=m.contract==='service';
  const mark=branding?imageRun(annual?art.service:art.job,annual?81:86,annual?25.5:26.25,rs,'北方物业'):'';
  // Use one floating drawing behind text in the repeating header. A normal inline picture
  // would displace the body, and adding it once per page would duplicate the image bytes.
  const background=watermark?imageRun(art.watermark,5274310/12700,7325995/12700,rs,'北方物业底纹')
   .replace(/<wp:inline [^>]*>/,'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH><wp:positionV relativeFrom="margin"><wp:align>center</wp:align></wp:positionV>')
   .replace('<wp:docPr','<wp:wrapNone/><wp:docPr').replace('</wp:inline>','</wp:anchor>')
   .replace(/(<a:blip r:embed="[^"]+")\/>/,'$1><a:lum bright="69998" contrast="-70001"/></a:blip>'):'';
  const f=face('宋体',annual?9:10.5,false,annual?'333333':'0000CC');
  const tabs='<w:tabs><w:tab w:val="right" w:pos="'+(width-12)+'"/></w:tabs>';
  const label=run(code,annual?f:font('宋体',21,'u').replace('000000','0000CC'));
  const block=p(background+mark+'<w:r><w:tab/></w:r>'+label,{line:600,tabs,f});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+block+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.request){
  const {branding,code,pt}=m.header,rs=[];
  const mark=branding?imageRun(art.request,97.5,24.5,rs,'北方物业'):'';
  const f=face(m.family,pt,false,'808070',-12);
  const tabs='<w:tabs><w:tab w:val="right" w:pos="'+(width-12)+'"/></w:tabs>';
  const border='<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="1" w:color="111111"/></w:pBdr>';
  const block=p(mark+'<w:r><w:tab/></w:r>'+run(code,f),{indent:branding?300:0,line:560,f,border,tabs});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+block+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.header?.notice){
  // Floating header marks stay in the margin, never in the body text flow.
  const rs=[],images=m.header.marks.map(({side,source,w,h,y,url},i)=>{
   const north=source==='north',key=source==='key';
   const draw=imageRun(north?art.record:key?art.key:url,w,h,rs,north?'北方物业':key?'金钥匙标识':'自定义页眉标识');
   return draw.replace(/<wp:inline [^>]*>/,'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="'+i+'" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>'+
    '<wp:positionH relativeFrom="margin"><wp:align>'+side+'</wp:align></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>'+Math.round(y*12700)+'</wp:posOffset></wp:positionV>')
    .replace('<wp:docPr','<wp:wrapNone/><wp:docPr').replace('</wp:inline>','</wp:anchor>');
  }).join('');
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+p(images,{line:20,f:song(1)})+'</w:hdr>'],['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.record){
  const {branding,code,effective}=m.header,rs=[];
  const small=song(10.5,true),label=titleFont(song(18,true));
  const mark=branding?imageRun(art.record,70.2,15.8,rs,'北方物业'):'';
  const seal=branding?imageRun(art.key,15.7,15.7,rs,'金钥匙标识'):'';
  const info=effective?body('生效时间：'+effective,small,{align:'right',line:300}):'';
  const tab='<w:r><w:tab/></w:r>';
  const name=run('会议内容记录',label);
  const no=code?run('文件编号：'+code+(seal?'  ':''),small):'';
  const tabs='<w:tabs><w:tab w:val="center" w:pos="'+Math.round(width*.435)+'"/><w:tab w:val="right" w:pos="'+(width-12)+'"/></w:tabs>';
  const border='<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="000000"/></w:pBdr>';
  const block=p(mark+tab+name+tab+no+seal,{line:465,auto:true,border,tabs,f:small,after:90});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+info+block+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }
 for(const item of m.items){
  if(item.type==='photoLine'){
   const f=song(10),value=item.pics.map(({photo,w,h})=>imageRun(photo.url,w/20,h/20,undefined,'现场照片')).join(run(' ',f));
   parts.push(p(value,{f,align:'center',line:item.line,keep:item.keep,together:true}));
  }else if(item.type==='sheetPage'){
   if(item.pageBefore)parts.push(p('',{line:20,pageBefore:true,f:song(1),keep:true}));
   const rows=item.rows.map((row,i)=>{
    const cells=row.cells.map(c=>{
     const blocks=c.paras.map(b=>{
      const f=bodyFont(face('宋体',b.size,b.bold,b.color)),value=b.pics?b.pics.map(({photo,w,h})=>imageRun(photo.url,w/20,h/20,undefined,'现场照片')).join(run(' ',song(10))):run(b.text,f,b.marks);
      const tag=b.tag&&b.tag.replace(/^entries\.(\d+)\./,'r$1');
      const content=tag?interviewField('n'+bookmarkId+(b.more?'C':'F')+tag,value):value;
      return p(content,{f,align:b.align,line:b.line,before:b.before,after:b.after,left:b.left||0});
     });
     return [blocks.join(''),c.span,c.top,c.merge,c.fill];
    });
    // Word adds 1.5 pt cell padding above and below its minimum row height.
    cells.height=row.height-60;cells.repeat=i===0;return cells;
   });
   if(item.rows[0].plain)parts.push(table(item.widths,[rows.shift()],0,item.margin,true),empty(true));
   parts.push(table(item.widths,rows,0,item.margin));
   if(item.note)parts.push(body(item.note,bodyFont(song(10.5)),{align:'left',line:285,before:50}));
   else if(item===m.items[m.items.length-1])parts.push(empty());
  }else if(item.type==='form'||item.type==='grid'){
   const form=item.type==='form';
   const rows=item.rows.map((cells,i)=>{
    const row=cells.map((s,j)=>{
     const label=form&&j%2===0;
     const f=bodyFont(item.rateGrid?i&&i<item.subtotal?face('仿宋_GB2312',11):song(11,true):item.contract?song(12,!i):form?song(12):i?face('仿宋_GB2312',12):song(12,true));
     const span=form&&i===1&&j===1?3:1;
     const align=label?'distribute':form&&i===1||!item.rateGrid&&!form&&i&&j===1?'left':'center';
     return [body(s,f,{marks:item.marks?.[i]?.[j],align,line:form?440:340,keep:form||!i}),span];
    });
    row.height=item.heights[i];row.repeat=!form&&i===0;
    return row;
   });
   parts.push(table(fit(item.widths),rows,0,form?88:80));
   if(!form)parts.push(empty());
  }else if(item.type==='contractSign'){
   const cells=item.signature.map(labels=>[labels.map((s,i)=>body(s,bodyFont(song(12,!i)),{align:'left',line:420,after:i?220:560})).join('')]);
   parts.push(table(fit([1,1]),[cells],0,24,true),empty());
  }else if(item.type==='signBox'){
   parts.push(body(item.label,bodyFont(song(12)),{line:340,align:'left',keep:true,before:60}));
   parts.push(table([width],[[[empty()]]],item.height),empty());
  }else{
   const family=item.role==='title'?titleFont:bodyFont;
   const f=family(item.underline?font(item.font,Math.round(item.size*2),'u'):face(item.font,item.size,item.bold,item.color,item.tracking));
   const label=item.strong&&/^[^：；。\n]{1,48}[：；]/.exec(item.text);
   const rest=label?item.text.slice(label[0].length):item.text;
   let from=label?label[0].length:0;
   const segment=(s,face)=>{
    const marks=fmt.clip(item.marks,from,from+s.length);
    from+=s.length;return run(s,face,marks);
   };
   const value=item.handLines?rest.split(/(_{4,})/).map((s,i)=>s?segment(s,i%2?song(item.size):f):'').join(''):segment(rest,f);
   const content=label?run(label[0],family(face(item.font,item.size,true)),fmt.clip(item.marks,0,label[0].length))+value:value;
   const border=item.role==='receipt'?'<w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="444444"/></w:pBdr>':
    item.rule?'<w:pBdr><w:bottom w:val="single" w:sz="10" w:space="5" w:color="B02024"/></w:pBdr>':'';
   const style=({title:'Title',heading:'Heading1',subheading:'Heading2'})[item.role];
   const seq=parts.length+1;
   const block=item.noticeKey?'<w:bookmarkStart w:id="'+seq+'" w:name="'+item.noticeKey+'"/>'+content+'<w:bookmarkEnd w:id="'+seq+'"/>':content;
   parts.push(p(block,{...item,style,f,border,indent:Math.round(item.size*20*item.indent),hanging:item.list?Math.round(item.size*30):item.indent<0?Math.round(-item.indent*item.size*20):0}));
  }
 }
 return parts;
}
if(typeof module!=='undefined')module.exports=writeProject;

// OOXML and ZIP. Keep source images in their original formats.
const encoder=new TextEncoder();
function from64(url){
 const base64=url.slice(url.indexOf(',')+1);
 if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(base64);
 const raw=atob(base64),data=new Uint8Array(raw.length);
 for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
 return data;
}
// The table is decoded only when a FangSong run is actually written. The
// layout and collaboration runtimes never need to materialize 22,480 strings.
function documentCoverage(extra){
 if(!extra||!extra.length&&!extra.pages)return ()=>false;
 if(typeof extra==='string'||Array.isArray(extra)){
  const legacy=new Set(extra);
  return cp=>legacy.has(String.fromCodePoint(cp));
 }
 const {pages,masks}=extra;
 let bytes;
 return cp=>{
  const page=cp>>>8;
  if(page>=pages)return false;
  if(!bytes)bytes=from64(masks);
  const group=bytes[page];
  return !!(group&&(bytes[pages+((group-1)<<5)+((cp>>>3)&31)]&(1<<(cp&7))));
 };
}
// One lazy slicing-by-eight CRC for both new DOCX output and imported ZIP members.
// Retain the internal (uncomplemented) state until the ZIP header is written.
let documentCrcTable;
function documentCRC(data,c=-1){
 let t=documentCrcTable;
 if(!t){
  documentCrcTable=t=new Int32Array(2048);
  for(let i=0;i<256;i++){
   let c=i;
   for(let j=0;j<64;j++){
    c=c&1?0xedb88320^(c>>>1):c>>>1;
    if((j&7)===7)t[(j>>>3)*256+i]=c;
   }
  }
 }
 let j=0;
 for(;j+8<=data.length;j+=8){
  c=t[1792+((c^data[j])&255)]^t[1536+(((c>>>8)^data[j+1])&255)]^t[1280+(((c>>>16)^data[j+2])&255)]^
   t[1024+((c>>>24)^data[j+3])]^t[768+data[j+4]]^t[512+data[j+5]]^t[256+data[j+6]]^t[data[j+7]];
 }
 for(;j<data.length;j++)c=t[(c^data[j])&255]^(c>>>8);
 return c;
}
// ZIP method 8 requires the raw stream. Probe once per runtime. Older
// implementations can only emit a zlib wrapper. If unavailable use STORE.
let documentCompression;
async function documentDeflate(data){
 if(documentCompression===false||typeof CompressionStream==='undefined')return;
 try{
  let codec;
  if(!documentCompression){
   try{codec=new CompressionStream('deflate-raw');documentCompression='deflate-raw'}
   catch(_){
    try{codec=new CompressionStream('deflate');documentCompression='deflate'}
    catch(_){documentCompression=false;return}
   }
  }else codec=new CompressionStream(documentCompression);
  const stream=new Blob([data]).stream().pipeThrough(codec);
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  const result=documentCompression==='deflate'?bytes.subarray(2,bytes.length-4):bytes;
  if(result.length>0&&result.length<data.length)return result;
 }catch(_){/* Preserve the uncompressed part. */}
}
// Select only the stationery this document can reference. A desktop worker
// keeps its received set until shutdown. No user images enter this cache.
function documentArtwork(m,read,known){
 const data={};
 function load(...names){
  for(const name of names)if(!known?.has(name)){
   data[name]=read(name);known?.add(name);
  }
 }
 if(!m.project)load('logo','color');
 else if(m.liftPaper)load('backdrop','paper');
 else if(m.header?.notice){
  for(const {source} of m.header.marks){
   if(source==='north')load('record','gold');
   if(source==='key')load('key','seal');
  }
 }
 else if(m.formCode||m.request||m.assessment||m.interview){if(m.header.branding)load('request','color')}
 else if(m.contract){
  if(m.header.branding)load(m.contract==='service'?'service':'job','color');
  if(m.header.watermark)load('watermark');
 }else if(m.record&&m.header.branding)load('record','key','gold','seal');
 return data;
}
function makeDocx({esc,col,isHeading,picDimensions,levels},{art={},extra,footerXml,readFont,readExtraFont,hasOriginalFang,projectWriter,packageWriter,packedFont,inspect,readSubsetProgram}){
async function zipPayload(data,compress){
 // A worker receives the immutable preview Blob. Keep the image in its
 // original backing store and bound CRC scratch space to one MiB.
 if(typeof Blob!=='undefined'&&data instanceof Blob){
  let c=-1;
  const step=1<<20;
  for(let i=0;i<data.size;i+=step){
   const chunk=await data.slice(i,i+step).arrayBuffer();
   c=documentCRC(new Uint8Array(chunk),c);
  }
  return {c,method:0,size:data.size,packed:data};
 }
 const size=data.length,c=documentCRC(data);
 const packed=compress&&await documentDeflate(data);
 return packed?{c,method:8,size,packed}:{c,method:0,size,packed:data};
}
async function zip(files){
 // Generate one contiguous central directory and one header per member.
 // Fixed assets, user photos and cached font Blobs keep their own storage.
 const keys=files.map(([path])=>encoder.encode(path));
 const count=keys.length,dirSize=keys.reduce((n,key)=>n+46+key.length,0);
 if(count>65535||dirSize>0xffffffff)throw Error('文档部件过多，请分批导出。');
 const directory=new Uint8Array(dirSize+22),dv=new DataView(directory.buffer);
 const parts=[],now=new Date();
 const dt=((Math.min(2107,Math.max(1980,now.getFullYear()))-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
 const tm=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
 let offset=0,pos=0;
 for(let i=0;i<count;i++){
  const [path,src]=files[i],key=keys[i],data=typeof src==='string'?encoder.encode(src):src;
  const {c,method,packed,size}=path.endsWith('.odttf')?src:await zipPayload(data,typeof src==='string'&&data.length>=32768);
  const stored=packed.size??packed.length;
  const end=offset+30+key.length+stored;
  if(key.length>65535||size>0xffffffff||end>0xffffffff)throw Error('文档过大，请分批导出。');
  const local=new Uint8Array(30+key.length),v=new DataView(local.buffer);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,2048,true);
  v.setUint16(8,method,true);v.setUint16(10,tm,true);v.setUint16(12,dt,true);
  v.setUint32(14,~c,true);v.setUint32(18,stored,true);v.setUint32(22,size,true);
  v.setUint16(26,key.length,true);local.set(key,30);
  dv.setUint32(pos,0x02014b50,true);dv.setUint16(pos+4,20,true);
  directory.set(local.subarray(4,30),pos+6);dv.setUint32(pos+42,offset,true);directory.set(key,pos+46);
  parts.push(local,packed);pos+=46+key.length;offset=end;
 }
 dv.setUint32(pos,0x06054b50,true);dv.setUint16(pos+8,count,true);dv.setUint16(pos+10,count,true);
 dv.setUint32(pos+12,dirSize,true);dv.setUint32(pos+16,offset,true);
 parts.push(directory);
 return new Blob(parts,{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const wns='http://schemas.openxmlformats.org/wordprocessingml/2006/main',rns='http://schemas.openxmlformats.org/officeDocument/2006/relationships',dns='http://schemas.openxmlformats.org/drawingml/2006/';
const rels=rs=>xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rs.map(([id,t,path])=>`<Relationship Id="rId${id}" Type="${rns}/${t}" Target="${path}"/>`).join('')+'</Relationships>';
function font(name,size,extra=''){
 return `<w:rPr><w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:eastAsia="${name}" w:cs="${name}" w:hint="eastAsia"/>${extra.includes('b')?'<w:b/>':''}<w:color w:val="000000"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${extra.includes('u')?'<w:u w:val="single"/>':''}<w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr>`;
}
const printRules=(typeof module!=='undefined'?require('./layout.js'):northLayout).rules;
const {letter,section}=printRules;
const toggle=name=>printRules.paragraph[name]?'<w:'+name+'/>':'<w:'+name+' w:val="0"/>';
const widow=toggle('widowControl');
const wrapRules=['kinsoku','wordWrap','overflowPunct','topLinePunct','autoSpaceDE','autoSpaceDN','snapToGrid'].map(toggle).join('');
const fbody=font(letter.body.font,letter.body.halfPoints),ftable=font('宋体',21),fissue=font('仿宋_GB2312',24);
const supplement=documentCoverage(extra);
const baseRun=(s,f=fbody)=>'<w:r>'+f+'<w:t xml:space="preserve">'+esc(s).replace(/\n/g,'</w:t><w:br/><w:t xml:space="preserve">')+'</w:t></w:r>';
const fmt=typeof module!=='undefined'?require('./marks.js'):textMarks;
function run(s,f=fbody,ranges){
 if(ranges?.length)return fmt.format(s,ranges,v=>run(v,f),(v,flags,color,id)=>run(v,fmt.styledFont(f,flags,color,id)));
 if(!f.includes('仿宋_GB2312'))return baseRun(s,f);
 let first=0,alternate=false,song,out='';
 // The cursor and marks use UTF-16 offsets. Never split a pair or construct
 // an intermediate array of characters. Slice only at actual face changes.
 for(let i=0;i<s.length;){
  const cp=s.codePointAt(i),fallback=supplement(cp);
  if(fallback!==alternate){
   if(first<i)out+=baseRun(s.slice(first,i),alternate?song:f);
   if(!song)song=f.replace(/仿宋_GB2312/g,'宋体');
   alternate=fallback;first=i;
  }
  i+=cp>65535?2:1;
 }
 if(!song)return baseRun(s,f);
 return out+baseRun(s.slice(first),alternate?song:f);
}
function p(inner,{line=letter.body.line,indent=0,left=0,align='left',before=0,after=0,keep=false,together=false,pageBefore=false,auto=false,tabs='',border='',style='',list=null,hanging=0,f=fbody}={}){
 return `<w:p><w:pPr>${style?'<w:pStyle w:val="'+style+'"/>':''}${keep?'<w:keepNext/>':''}${together?'<w:keepLines/>':''}${pageBefore?'<w:pageBreakBefore/>':''}${widow}${list?'<w:numPr><w:ilvl w:val="0"/><w:numId w:val="'+list.id+'"/></w:numPr>':''}${border}${tabs}${wrapRules}<w:spacing w:before="${before}" w:after="${after}" w:line="${line}" w:lineRule="${auto?'atLeast':'exact'}"/><w:ind w:left="${left}" ${hanging?'w:hanging="'+hanging+'"':'w:firstLine="'+indent+'"'}/><w:jc w:val="${align}"/>${f}</w:pPr>${inner}</w:p>`;
}
const textP=(s,opts={})=>p(run(s,opts.f,opts.marks),opts);
// Both a standalone DOCX and the Word add-in use real paragraphs with
// identical first-line, line-spacing, heading and keep-with-next rules.
function letterParagraph(s,keep=false,marks,bodyFont=fbody){
 const heading=isHeading(s);
 return textP(s,{f:bodyFont,marks,indent:heading?letter.heading.firstLine:letter.body.firstLine,align:'both',keep:keep||(heading&&letter.heading.keepNext),together:heading&&letter.heading.keepLines});
}
function table(widths,rows,height=0,margin=60,borderless=false){
 const W=widths.reduce((n,v)=>n+v,0);
 const border=['top','left','bottom','right','insideH','insideV'].map(k=>`<w:${k} w:val="${borderless?'nil':'single'}" w:sz="4" w:space="0" w:color="000000"/>`).join('');
 const props=`<w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="30" w:type="dxa"/><w:left w:w="${margin}" w:type="dxa"/><w:bottom w:w="30" w:type="dxa"/><w:right w:w="${margin}" w:type="dxa"/></w:tblCellMar></w:tblPr>`;
 const grid='<w:tblGrid>'+widths.map(x=>`<w:gridCol w:w="${x}"/>`).join('')+'</w:tblGrid>';
 return '<w:tbl>'+props+grid+rows.map(row=>{
  let i=0;
  return `<w:tr><w:trPr>${row.split?'':'<w:cantSplit/>'}<w:trHeight w:val="${row.height||height}" w:hRule="atLeast"/>${row.repeat?'<w:tblHeader/>':''}</w:trPr>`+row.map(([contents,span=1,top=false,merge,fill])=>{
   const cw=widths.slice(i,i+span).reduce((v,n)=>v+n,0);i+=span;
   return `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/>${span>1?'<w:gridSpan w:val="'+span+'"/>':''}${merge?'<w:vMerge w:val="'+merge+'"/>':''}${fill?'<w:shd w:val="clear" w:fill="'+fill+'"/>':''}<w:vAlign w:val="${top?'top':'center'}"/></w:tcPr>${contents}</w:tc>`;
  }).join('')+'</w:tr>';
 }).join('')+'</w:tbl>';
}
// Only the final ZIP entry needs to survive an export. Share in-flight work per face
// and discard failed reads so a later export can retry.
const fontCache=[];
function embeddedFace(i,guid,source,cache,personal=false){
 const entry=cache&&fontCache[i];
 if(entry&&entry.source===source&&entry.personal===personal)return entry.ready;
 const ready=(async()=>{
  const raw=personal?await readExtraFont(fmt.faces.get('fang')):source;
  if(personal&&!raw)throw Error('个人仿宋文件不可用，请重新导入并核对。');
  if(!raw&&packedFont)return packedFont(i,guid);
  const bytes=raw||await readFont(i);
  const data=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  const key=guid.replace(/-/g,'').match(/../g).reverse().map(h=>parseInt(h,16));
  // A signed desktop package can supply the final ZIP member directly.
  // Check packaged members in place. Raw preview faces are shared and must stay unmodified.
  if(!packageWriter&&data.length>32&&data[0]===70&&data[1]===68&&data[2]===70&&data[3]===49){
   const header=new DataView(data.buffer,data.byteOffset,32),size=header.getUint32(4,true);
   const packed=data.subarray(32);
   if(!size||size>20000000||key.some((b,j)=>b!==data[16+j])||
      (~documentCRC(packed)>>>0)!==header.getUint32(12,true))throw Error('内置字体校验失败，请检查软件安装。');
   return {c:~header.getUint32(8,true),method:8,size,packed};
  }
  // Only the raw case needs a private, writable copy. A packaged member
  // is already obfuscated. Never alter user-selected or shared preview data.
  const writable=raw?new Uint8Array(data):data;
  for(let j=0;j<32;j++)writable[j]^=key[j%16];
  return packageWriter?writable:zipPayload(writable,true);
 })().then(member=>{
  // Reuse immutable compressed bytes across a batch. Repeated ZIP assembly
  // can then reference this Blob rather than snapshotting megabytes per file.
  if(cache&&!packageWriter&&member.packed.length>=65536)member.packed=new Blob([member.packed]);
  return member;
 });
 if(!cache)return ready;
 fontCache[i]={source,personal,ready};
 ready.catch(()=>{if(fontCache[i]?.ready===ready)fontCache[i]=null});
 return ready;
}
async function addFonts(files,links,nativeSong,m){
 const table=[],rs=[];
 // Private faces are already verified against the bundled catalog. Never
 // embed a preview-only or restricted font in an editable document.
 const picked=(m.faceIDs||fmt.faces.used(m)).map(fmt.faces.get).filter(fmt.faces.editable);
 const selected=readExtraFont&&picked.find(r=>r.cn==='宋体');
 const choose=m.subsetFonts===true;
 const ownSong=selected&&await readExtraFont(selected,choose);
 if(ownSong)nativeSong=ownSong;
 const fonts=[['仿宋_GB2312','FangSong_GB2312','1E66E4F0-2C57-43A5-BFEC-6071388A3391'],['Letter Song','宋体','AC0D6E30-42BC-4016-BCBA-39401825992E']];
 const ownFang=!!hasOriginalFang?.();
 if(!ownFang){
  // Preserve the template's requested family. Bind the OFL font by its
  // real family name, with an alternate name entry for other computers.
  fonts[0]=['Letter Fang','仿宋_GB2312',fonts[0][2]];
  table.push('<w:font w:name="仿宋_GB2312"><w:altName w:val="Letter Fang"/><w:family w:val="roman"/></w:font>');
 }
 if(nativeSong)fonts[1]=['宋体','SimSun',fonts[1][2]];
 else table.push('<w:font w:name="宋体"><w:altName w:val="Letter Song"/><w:family w:val="roman"/></w:font>');
 if(readExtraFont)for(const row of picked){
  if(row.id==='fang'||row.cn==='宋体'||fonts.some(f=>f[0]===row.cn))continue;
  const guid=row.sha.slice(0,32).toUpperCase().replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');
  fonts.push([row.cn,row.en,guid,row]);
 }
 // Prepare the two base faces concurrently. Extra personal selections are
 // streamed one at a time and never cached beyond the lifetime of this export.
 const primary=choose?null:await Promise.all(fonts.slice(0,2).map(([, ,guid],i)=>
  embeddedFace(i,guid,i?nativeSong:null,i===0||!ownSong,i===0&&ownFang)));
 let reducer,usedSubset=false;
 if(choose){
  if(!readSubsetProgram||packageWriter)throw Error('此版本暂不支持精简嵌字。');
  const lib=typeof module!=='undefined'&&module.exports?require('./font-subset.js'):letterFontSubset;
  reducer=await lib.forDocument(files,readSubsetProgram);
 }
 for(const [i,[name,alt,guid,row]] of fonts.entries()){
  const source=row?await readExtraFont(row,choose):i===1?nativeSong:null;
  if(row&&!source)continue;
  const id=i+1,path='fonts/font'+id+'.odttf';
  let member,subset=false;
  if(choose){
   const raw=source||(i===0&&ownFang?await readExtraFont(fmt.faces.get('fang'),true):await readFont(i,true));
   if(!raw)throw Error('精简嵌字需要相应字库，请重新导入。');
   const original=raw instanceof Uint8Array?raw:new Uint8Array(raw);
   const reduced=reducer(original);
   // A no-subsetting font may still permit full editable embedding.
   subset=!!reduced;usedSubset=usedSubset||subset;
   member=await embeddedFace(i,guid,reduced||original,false);
  }else member=row?await embeddedFace(i,guid,source,false):primary[i];
  files.push(['word/'+path,member]);rs.push([id,'font',path]);
  table.push('<w:font w:name="'+name+'"><w:altName w:val="'+alt+'"/><w:family w:val="roman"/><w:embedRegular r:id="rId'+id+'" w:fontKey="{'+guid+'}" w:subsetted="'+(subset?1:0)+'"/></w:font>');
 }
 links.push([links.length+1,'fontTable','fontTable.xml']);
 files.push(['word/fontTable.xml',xml+'<w:fonts xmlns:w="'+wns+'" xmlns:r="'+rns+'">'+table.join('')+'</w:fonts>'],['word/_rels/fontTable.xml.rels',rels(rs)]);
 return usedSubset;
}
async function docx(m,nativeSong=null){
 const files=[],links=[[1,'styles','styles.xml'],[2,'footer','footer1.xml'],[3,'settings','settings.xml']];
 const titleFont=fmt.faces.name(m.typography?.title,'宋体');
 const bodyFont=fmt.faces.props(fbody,m.typography?.body),issueFont=fmt.faces.props(fissue,m.typography?.body);
 const g=m.geo,parts=[],hasFooter=!m.project||m.pageStyle!=='none';
 if(!hasFooter){links.splice(1,1);links[1][0]=2}
 const ns=`xmlns:w="${wns}" xmlns:r="${rns}" xmlns:wp="${dns}wordprocessingDrawing" xmlns:a="${dns}main" xmlns:pic="${dns}picture"`;
 // Relationship IDs are per part. Drawing IDs are per placement.
 const photoIDs=new Map();
 let drawing=0;
 function imageRun(url,w,h,owner=links,description=''){
  const photo=owner===links&&(m.project||owner.length>3);
  let ref=photo&&photoIDs.get(url);
  if(!ref){
   ref=owner.length+1;
   const binary=typeof url!=='string';
   const png=binary?url.type==='image/png':url.startsWith('data:image/png;');
   const path='media/image'+ref+(png?'.png':'.jpeg');
   files.push(['word/'+path,binary?(url.bytes instanceof Uint8Array?url.bytes:url):from64(url)]);owner.push([ref,'image',path]);
   if(photo)photoIDs.set(url,ref);
  }
  const id=drawing=Math.max(drawing+1,ref);
  const x=Math.round(w*12700),y=Math.round(h*12700);
  // Every supported Office reader keeps its baseline PNG/JPEG. Newer
  // renderers can select the vector through the standard SVG extension.
  const variant=description==='维保通知底图'?'paper':description==='金钥匙标识'?'seal':
   description==='北方物业'?(m.record||m.header?.notice?'gold':'color'):!photo&&!description&&url===art.logo&&ref===4?'color':'';
  let blip='<a:blip r:embed="rId'+ref+'"/>';
  if(variant&&art[variant]){
   const svg='media/'+variant+'.svg';
   let sid=owner.find(r=>r[2]===svg)?.[0];
   if(!sid){sid=owner.length+1;files.push(['word/'+svg,art[variant]]);owner.push([sid,'image',svg])}
   blip='<a:blip r:embed="rId'+ref+'"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}">'+
    '<asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rId'+sid+'"/>'+
    '</a:ext></a:extLst></a:blip>';
  }
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${x}" cy="${y}"/><wp:docPr id="${id}" name="图片 ${id}" descr="${description||(photo?'函件插图':'北方物业')}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="${dns}picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Image ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${x}" cy="${y}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
 }
 if(m.project){
  for(const part of projectWriter(m,{fmt,p,textP,run,font,table,imageRun,art,rels,files,links,xml,ns}))parts.push(part);
 }else{
 const fsmall=font('宋体',10);
 parts.push(p(imageRun(art.logo,1027430/12700,295910/12700),{line:680,auto:true,keep:true,f:fsmall,border:'<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="6" w:color="000000"/></w:pBdr>'}));
 parts.push(textP('工作联系函',{f:font(titleFont,44),align:'center',line:700,before:160,keep:true}));
 const tabs='<w:tabs><w:tab w:val="center" w:pos="'+Math.round(g.width/2)+'"/><w:tab w:val="right" w:pos="'+g.width+'"/></w:tabs>';
 const tab='<w:r><w:tab/></w:r>';
 const meta=run('文件编号:',ftable)+run(m.no,font('宋体',20))+tab+run('紧急程度：',ftable)+levels.map(l=>run(l===m.level?'☑':'□',font('Segoe UI Symbol',21))+run(l+' ',ftable)).join('')+tab+run('发文时间'+m.stamp,ftable);
 parts.push(p(meta,{line:460,keep:true,f:ftable,tabs}));
 parts.push(table(col,m.rows.map((row,i)=>row.map((s,j)=>[s.split('\n').map((t,k)=>textP(t,{marks:m.rich?.rows[i][j][k],f:ftable,align:'center',line:340})).join('')])),813));
 parts.push(p(m.subjectLines.map((s,i)=>run(s,font(titleFont,28,'bu'),m.rich?.title[i])).join('<w:r><w:br/></w:r>'),{f:font(titleFont,28,'bu'),keep:true,together:true,before:100,after:60}),textP(m.greeting,{f:bodyFont,marks:m.rich?.greeting,keep:true,together:true}));
 const body=(s,keep=false,marks)=>letterParagraph(s,keep,marks,bodyFont);
 m.body.forEach((s,i)=>parts.push(body(s,i===m.body.length-1&&!m.blocks.length,m.rich?.body[i])));
 for(const [index,b] of m.blocks.entries()){
  const marks=m.rich?.blocks[index];
  const pictures=b.pics.map(pic=>imageRun(pic.url,...picDimensions(b,pic,g))).join(run('  ',fsmall));
  const photo=p(pictures,{f:fsmall,align:'center',line:110,auto:true,before:50,after:40,keep:!!b.caption});
  if(b.kind==='photo'){
   parts.push(photo);
   if(b.caption)parts.push(textP(b.caption,{marks:marks?.caption,f:issueFont,align:'center',line:400}));
  }else{
   const cell=(s,n=1,left=false,keep=false,ranges)=>[textP(s,{marks:ranges,f:issueFont,align:left?'left':'center',line:380,keep}),n];
   const rows=[[cell('专业：',1,false,true),cell(b.trade,3,false,true,marks?.trade)],[cell('图纸名称：',1,false,true),cell(b.drawing,1,false,true,marks?.drawing),cell('图纸点位',1,false,true),cell(b.place,1,false,true,marks?.place)]];
   if(pictures)rows.push([[photo,4]]);
   for(const [label,value] of [['问题：',b.problem],['建议：',b.advice]]){
    const row=[cell(label+value,4,true,false,fmt.clip(marks?.[label==='问题：'?'problem':'advice'],0,value.length,label.length))];
    row.split=true;rows.push(row);
   }
   parts.push(p('',{line:175,keep:true,f:fsmall}),table([1750,2870,1750,g.width-6370],rows,500,90));
  }
 }
 if(m.closing)parts.push(body(m.closing,true,m.rich?.closing));
 m.attachments.forEach((s,i)=>parts.push(body(s,true,m.rich?.attachments[i])));
 // One centered paragraph keeps company, branch and date on the same axis and page.
 parts.push(textP(m.sign.join('\n'),{f:bodyFont,marks:fmt.join(m.sign,m.rich?.sign),line:letter.sign.line,align:'center',left:Math.max(0,g.width-Math.round(280*m.signWidth)),together:letter.sign.keepLines,before:m.proofCompact===true?letter.sign.trialBefore:letter.sign.before}));
 }
 const id=links.find(r=>r[1]==='header')?.[0];
 const hdr=id?'<w:headerReference w:type="default" r:id="rId'+id+'"/>':'';
 const ftr=hasFooter?'<w:footerReference w:type="default" r:id="rId2"/>':'';
 const sect=`<w:sectPr>${hdr}${ftr}<w:pgSz w:w="${g.w}" w:h="${g.h}"${g.landscape?' w:orient="landscape"':''}/><w:pgMar w:top="${g.t}" w:right="${g.r}" w:bottom="${g.b}" w:left="${g.l}" w:header="${g.header}" w:footer="${g.footer}" w:gutter="0"/><w:docGrid w:type="${section.docGrid}"/></w:sectPr>`;
 files.push(['word/document.xml',xml+`<w:document ${ns}><w:body>${parts.join('')}${sect}</w:body></w:document>`]);
 const classic=m.footerMode==='classic';
 const western=classic?'Helvetica Neue':'Calibri',eastern=classic?'Arial Unicode MS':'宋体',fs=classic?16:18;
 const ffoot=`<w:rPr><w:rFonts w:ascii="${western}" w:hAnsi="${western}" w:eastAsia="${eastern}" w:cs="Times New Roman"/>${classic?'<w:b/><w:bCs/>':''}<w:color w:val="${classic?'606060':'000000'}"/><w:sz w:val="${fs}"/><w:szCs w:val="${fs}"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr>`;
 const fieldRun=inner=>'<w:r>'+ffoot+inner+'</w:r>';
 const field=name=>fieldRun('<w:fldChar w:fldCharType="begin"/>')+
  fieldRun('<w:instrText xml:space="preserve"> '+name+'  \\* MERGEFORMAT </w:instrText>')+
  fieldRun('<w:fldChar w:fldCharType="separate"/>')+run('1',ffoot)+fieldRun('<w:fldChar w:fldCharType="end"/>');
 const footer=m.project&&m.pageStyle==='single'?field('PAGE'):m.project&&m.pageStyle==='dash'?run('— ',ffoot)+field('PAGE')+run(' —',ffoot):run('第 ',ffoot)+field('PAGE')+run(' 页 共 ',ffoot)+field('NUMPAGES')+run(' 页',ffoot);
 // Keep both the original DrawingML page-number box and its VML fallback.
 if(hasFooter)files.push(['word/footer1.xml',xml+(m.project?'<w:ftr '+ns+'>'+p(footer,{align:'center',line:300,f:ffoot})+'</w:ftr>':footerXml.split('%%FIELDS%%').join(footer))]);
 const styles=m.project?['Title','Heading1','Heading2'].map((id,i)=>`<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${i?'heading '+i:'Title'}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/>${i?'<w:outlineLvl w:val="'+(i-1)+'"/>':''}</w:pPr></w:style>`).join(''):'';
 const base=m.project?font(fmt.faces.name(m.typography?.body,m.family),m.size*2):bodyFont;
 files.push(['word/styles.xml',xml+`<w:styles xmlns:w="${wns}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${base}</w:style>${styles}<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:snapToGrid w:val="0"/><w:jc w:val="left"/></w:pPr>${ffoot}</w:style></w:styles>`]);
 const subsetted=m.embed&&await addFonts(files,links,nativeSong,m);
 files.push(['word/settings.xml',xml+`<w:settings xmlns:w="${wns}">${m.embed?'<w:embedTrueTypeFonts/>':''}${subsetted?'<w:saveSubsetFonts/>':''}<w:characterSpacingControl w:val="${section.characterSpacingControl}"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="${section.compatibilityMode}"/></w:compat></w:settings>`]);
 files.push(['_rels/.rels',rels([[1,'officeDocument','word/document.xml']])],['word/_rels/document.xml.rels',rels(links)]);
 const types=[['document','document.main'],['styles','styles'],['footer1','footer'],['settings','settings']];
 if(!hasFooter)types.splice(2,1);
 if(id)types.push(['header1','header']);
 if(m.listCount)types.push(['numbering','numbering']);
 if(m.embed)types.push(['fontTable','fontTable']);
 files.unshift(['[Content_Types].xml',xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="svg" ContentType="image/svg+xml"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>'+types.map(([name,type])=>`<Override PartName="/word/${name}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`).join('')+'</Types>']);
 if(inspect)inspect(files);
 return packageWriter?packageWriter(files):zip(files);
}
// Use the same ZIP encoder for the explicit font-free Office import copy.
// Only the requested paragraphs go into a live Word field. No page
// settings, logos, headers or ancillary parts should be copied into it.
function projectParagraphs(model,items){
 if(!items.length||items.some(item=>item.type!=='p'||item.list||item.noticeKey))throw Error('正文含特殊对象，不能直接替换。');
 return projectWriter({items,geo:model.geo,typography:model.typography},{fmt,p,textP,run,font});
}
return Object.assign(docx,{packParts:zip,letterParagraph,projectParagraphs});
}
if(typeof module!=='undefined'){module.exports=makeDocx;module.exports.crc=documentCRC;module.exports.coverage=documentCoverage;module.exports.artwork=documentArtwork}

var LetterInflate=(()=>{var R=Object.defineProperty;var yr=Object.getOwnPropertyDescriptor;var wr=Object.getOwnPropertyNames;var mr=Object.prototype.hasOwnProperty;var xr=(r,t)=>{for(var n in t)R(r,n,{get:t[n],enumerable:!0})},zr=(r,t,n,a)=>{if(t&&typeof t=="object"||typeof t=="function")for(let e of wr(t))!mr.call(r,e)&&e!==n&&R(r,e,{get:()=>t[e],enumerable:!(a=yr(t,e))||a.enumerable});return r};var Ar=r=>zr(R({},"__esModule",{value:!0}),r);var qr={};xr(qr,{inflateSync:()=>ur});var h=Uint8Array,D=Uint16Array,Mr=Int32Array,er=new h([0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0,0,0,0]),ir=new h([0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13,0,0]),Sr=new h([16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15]),ar=function(r,t){for(var n=new D(31),a=0;a<31;++a)n[a]=t+=1<<r[a-1];for(var e=new Mr(n[30]),a=1;a<30;++a)for(var c=n[a];c<n[a+1];++c)e[c]=c-n[a]<<5|a;return{b:n,r:e}},or=ar(er,2),fr=or.b,Dr=or.r;fr[28]=258,Dr[258]=28;var sr=ar(ir,0),Ur=sr.b,jr=sr.r,Y=new D(32768);for(o=0;o<32768;++o)g=(o&43690)>>1|(o&21845)<<1,g=(g&52428)>>2|(g&13107)<<2,g=(g&61680)>>4|(g&3855)<<4,Y[o]=((g&65280)>>8|(g&255)<<8)>>1;var g,o,I=(function(r,t,n){for(var a=r.length,e=0,c=new D(t);e<a;++e)r[e]&&++c[r[e]-1];var w=new D(t);for(e=1;e<t;++e)w[e]=w[e-1]+c[e-1]<<1;var v;if(n){v=new D(1<<t);var z=15-t;for(e=0;e<a;++e)if(r[e])for(var A=e<<4|r[e],p=t-r[e],i=w[r[e]-1]++<<p,f=i|(1<<p)-1;i<=f;++i)v[Y[i]>>z]=A}else for(v=new D(a),e=0;e<a;++e)r[e]&&(v[e]=Y[w[r[e]-1]++]>>15-r[e]);return v}),B=new h(288);for(o=0;o<144;++o)B[o]=8;var o;for(o=144;o<256;++o)B[o]=9;var o;for(o=256;o<280;++o)B[o]=7;var o;for(o=280;o<288;++o)B[o]=8;var o,hr=new h(32);for(o=0;o<32;++o)hr[o]=5;var o;var Cr=I(B,9,1);var Fr=I(hr,5,1),V=function(r){for(var t=r[0],n=1;n<r.length;++n)r[n]>t&&(t=r[n]);return t},l=function(r,t,n){var a=t/8|0;return(r[a]|r[a+1]<<8)>>(t&7)&n},W=function(r,t){var n=t/8|0;return(r[n]|r[n+1]<<8|r[n+2]<<16)>>(t&7)},Tr=function(r){return(r+7)/8|0},Ir=function(r,t,n){return(t==null||t<0)&&(t=0),(n==null||n>r.length)&&(n=r.length),new h(r.subarray(t,n))};var Br=["unexpected EOF","invalid block type","invalid length/literal","invalid distance","stream finished","no stream handler",,"no callback","invalid UTF-8 data","invalid extra field","date not in range 1980-2099","filename too long","stream finishing","invalid zip data","comment too long"],y=function(r,t,n){var a=new Error(t||Br[r]);if(a.code=r,Error.captureStackTrace&&Error.captureStackTrace(a,y),!n)throw a;return a},Or=function(r,t,n,a){var e=r.length,c=a?a.length:0,w=e*8,v=!n,z=t.i,A=v||z!=2,p=t.f||0,i=t.p||0,f=t.b||0,m=t.l,O=t.d,U=t.m,C=t.n;if(!e||p&&!m)return v?new h(0):n.subarray(0,t.b||0);v&&(n=new h(e*3));var E=function(rr){var tr=n.length;if(rr>tr){var nr=new h(Math.max(tr*2,rr));nr.set(n),n=nr}};do{if(!m){p=l(r,i,1);var G=l(r,i+1,3);if(i+=3,G)if(G==1)m=Cr,O=Fr,U=9,C=5;else if(G==2){var j=l(r,i,31)+257,J=l(r,i+10,15)+4,K=j+l(r,i+5,31)+1;i+=14;for(var F=new h(K),L=new h(19),s=0;s<J;++s)L[Sr[s]]=l(r,i+s*3,7);i+=J*3;for(var Q=V(L),lr=(1<<Q)-1,vr=I(L,Q,1),s=0;s<K;){var X=vr[l(r,i,lr)];i+=X&15;var u=X>>4;if(u<16)F[s++]=u;else{var M=0,Z=0;for(u==16?(Z=3+l(r,i,3),i+=2,M=F[s-1]):u==17?(Z=3+l(r,i,7),i+=3):u==18&&(Z=11+l(r,i,127),i+=7);Z--;)F[s++]=M}}var d=F.subarray(0,j),x=F.subarray(j);U=V(d),C=V(x),m=I(d,U,1),O=I(x,C,1)}else y(1);else{var u=Tr(i)+4,q=r[u-4]|r[u-3]<<8,$=u+q;if($>e){z&&y(0);break}A&&E(f+q),n.set(r.subarray(u,Math.min($,u+n.length-f)),f),t.b=f+=q,t.p=i=$*8,t.f=p;continue}if(i>w){z&&y(0);break}}A&&E(f+131072);for(var cr=(1<<U)-1,pr=(1<<C)-1,P=i;;P=i){var M=m[W(r,i)&cr],S=M>>4;if(i+=M&15,i>w){z&&y(0);break}if(M||y(2),S<256)n[f++]=S;else if(S==256){P=i,m=null;break}else{var k=S-254;if(S>264){var s=S-257,T=er[s];k=l(r,i,(1<<T)-1)+fr[s],i+=T}var H=O[W(r,i)&pr],N=H>>4;H||y(3),i+=H&15;var x=Ur[N];if(N>3){var T=ir[N];x+=W(r,i)&(1<<T)-1,i+=T}if(i>w){z&&y(0);break}A&&E(f+131072);var b=f+k;if(f<x){var _=c-x,gr=Math.min(x,b);for(_+f<0&&y(3);f<gr;++f)n[f]=a[_+f]}for(;f<b;++f)n[f]=n[f-x]}}t.l=m,t.p=P,t.b=f,t.f=p,m&&(p=1,t.m=U,t.d=O,t.n=C)}while(!p&&(A||f<n.length));return f!=n.length&&v?Ir(n,0,f):n.subarray(0,f)};var Zr=new h(0);function ur(r,t){return Or(r,{i:2},t&&t.out,t&&t.dictionary)}var Er=typeof TextDecoder!="undefined"&&new TextDecoder,Gr=0;try{Er.decode(Zr,{stream:!0}),Gr=1}catch{}return Ar(qr);})();

// DOCX and DOTX only. Keep untouched members compressed, including fonts and original photos.
const wordArchive=(()=>{
 const MB=1024*1024,part='word/document.xml',type='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const dot='application/vnd.openxmlformats-officedocument.wordprocessingml.template';
 const bad='文件损坏或不是标准 Word 文档，请用 Word 或 WPS 另存为 .docx。';
 const unsupported='不支持加密、多卷或 ZIP64 文档，请使用普通 .docx 副本。';
 const ensure=(ok,reason=bad)=>{if(!ok)throw new Error(reason)};
 const decode=new TextDecoder('utf-8',{fatal:true});
 const crc=bytes=>~documentCRC(bytes)>>>0;
 function parseXML(text){
  ensure(!/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text),'此文档包含不支持的 XML 声明。');
  const doc=new DOMParser().parseFromString(text,'application/xml');
  ensure(doc.documentElement&&!doc.getElementsByTagNameNS('*','parsererror').length);
  return doc;
 }
 // Most large documents only need adjacent reads of headers and XML parts.
 // A library import instead needs a single immutable buffer from validation
 // through confirmation and storage. Never reopen the path for that copy.
 async function index(file,snapshot){
  const length=file.size;
  ensure(length>=22);
  const disk=!snapshot&&length>MB&&typeof file.slice==='function';
  const resident=disk?null:new Uint8Array(await file.arrayBuffer());
  const stats={size:length,bytes:disk?0:length,reads:disk?0:1,partial:disk};
  const changed='原文件已变动或无法继续读取。请保留当前内容，从未改动的原件重新打开。';
  if(resident)ensure(resident.length===length,changed);
  // A normal Word file ends at the EOCD. Fetch just one 4 KiB window
  // first. A comment can extend the search to 65535+22 bytes.
  const earliest=Math.max(0,length-65557);
  let tail,near=disk?length-4096:earliest;
  async function get(first,last,again=false){
   ensure(first>=0&&last>=first&&last<=length);
   if(resident)return resident.subarray(first,last);
   if(!again&&tail&&first>=near)return tail.subarray(first-near,last-near);
   let data;
   try{data=new Uint8Array(await file.slice(first,last).arrayBuffer())}catch(_){throw Error(changed)}
   ensure(data.length===last-first,changed);
   stats.bytes+=data.length;stats.reads++;
   return data;
  }
  const range=(first,last,visit)=>({first,last,visit});
  async function batch(parts){
   const groups=[];
   for(const piece of parts.sort((a,b)=>a.first-b.first)){
    let prev=groups[groups.length-1];
    if(!prev||piece.first-prev.last>192||piece.last-prev.first>256*1024){
     prev={first:piece.first,last:piece.last,pieces:[]};groups.push(prev);
    }
    prev.last=Math.max(prev.last,piece.last);prev.pieces.push(piece);
   }
   let i=0;
   async function load(){
    while(i<groups.length){
     const g=groups[i++],bytes=await get(g.first,g.last);
     for(const p of g.pieces)p.visit(bytes.subarray(p.first-g.first,p.last-g.first));
    }
   }
   await Promise.all(Array.from({length:Math.min(resident?1:3,groups.length)},load));
  }
  const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  function findEnd(bytes){
   const v=view(bytes);
   for(let i=bytes.length-22;i>=0;i--){
    if(v.getUint32(i,true)===0x06054b50&&i+22+v.getUint16(i+20,true)===bytes.length)return i;
   }
   return -1;
  }
  tail=await get(near,length);
  let offset=findEnd(tail);
  if(offset<0&&near>earliest){
   const expanded=new Uint8Array(length-earliest);
   expanded.set(await get(earliest,near));expanded.set(tail,near-earliest);
   tail=expanded;near=earliest;offset=findEnd(tail);
  }
  const t=view(tail);
  const rejectLegacy=async()=>ensure(view(await get(0,4)).getUint32(0,true)!==0xe011cfd0,
   '文件已加密或采用旧版格式，请先用 Word 或 WPS 打开并另存为未加密的 .docx。');
  if(offset<0){await rejectLegacy();throw Error(bad)}
  const end=near+offset,footer=tail.subarray(offset);
  const size=t.getUint16(offset+10,true),start=t.getUint32(offset+16,true),members=new Map(),seen=new Set();
  ensure(!t.getUint32(offset+4,true)&&size===t.getUint16(offset+8,true)&&size>0&&size<=3000,unsupported);
  ensure(start+t.getUint32(offset+12,true)===end);
  const dir=await get(start,end),v=view(dir),u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true);
  let pos=0,total=0;
  for(let i=0;i<size;i++){
   ensure(pos+46<=dir.length&&u32(pos)===0x02014b50);
   const offset=u32(pos+42),flags=u16(pos+8),method=u16(pos+10),len=u32(pos+24),packed=u32(pos+20);
   const nameLen=u16(pos+28),next=pos+46+nameLen+u16(pos+30)+u16(pos+32);
   ensure(next<=dir.length&&nameLen>0&&nameLen<=2048&&offset+30+nameLen+packed<=start);
   const name=decode.decode(dir.subarray(pos+46,pos+46+nameLen)),key=name.toLowerCase();
   ensure(!seen.has(key)&&!/(^\/|[\\:\0]|(?:^|\/)\.\.?(?:\/|$))/.test(name));
   seen.add(key);
   ensure(!(flags&0x41)&&(method===8||method===0)&&!u16(pos+34),unsupported);
   ensure((total+=len)<=200*MB&&len<=120*MB,'解压后的文档过大，请拆分后再导入。');
   ensure(method===8||len===packed);
   ensure(!/(^|\/)(vbaproject(?:signature)?\.bin|activex\/|embeddings\/|_xmlsignatures\/)/.test(key),
    '为保留签名和嵌入对象的完整性，请用 Word 或 WPS 处理含宏、数字签名或嵌入对象的文档。');
   members.set(name,{name,offset,pos,flags,nameLen,packed,method,len,crc:u32(pos+16)});
   pos=next;
  }
  ensure(pos===dir.length&&members.has(part)&&members.has('[Content_Types].xml')&&members.has('_rels/.rels'));
  const entries=[...members.values()].sort((a,b)=>a.offset-b.offset),regions=[];
  if(entries[0].offset)await rejectLegacy();
  await batch(entries.map((f,i)=>{
   const a=f.offset,b=a+30+f.nameLen,limit=entries[i+1]?.offset??start;
   ensure(b+f.packed<=limit);
   // Protected positions are also inspected synchronously by wordTemplate.
   const required=!resident&&(f.name==='[Content_Types].xml'||f.name.endsWith('.rels')||
    /^word\/(?:document|numbering|settings|styles|fontTable|(?:header|footer|comments|footnotes|endnotes)[^/]*)\.xml$/i.test(f.name));
   if(required)ensure(f.len<=(f.name.endsWith('.rels')||f.name==='[Content_Types].xml'?MB:12*MB),
      '单个文档部件过大，请拆分或压缩后重试。');
   // Small XML normally follows its header directly. Include it in this
   // read. If the header carries extras, resolve the true payload below.
   // Never speculate through media, embedded fonts or large member data.
   const inline=required&&f.packed<=65536;
   return range(a,inline?b+f.packed:b,bytes=>{
    const head=bytes.subarray(0,b-a);
    const h=view(head),word=k=>h.getUint16(k,true),long=k=>h.getUint32(k,true);
    ensure(long(0)===0x04034b50&&word(6)===f.flags&&word(8)===f.method&&word(26)===f.nameLen);
    ensure(decode.decode(head.subarray(30))===f.name);
    f.data=b+word(28);f.after=f.data+f.packed;
    ensure(f.after<=limit);
    if(f.flags&8){
     const from=f.after;
     ensure(from+12<=limit);
     regions.push(range(from,Math.min(from+16,limit),bytes=>{
      const v=view(bytes),u=i=>v.getUint32(i,true);
      const matches=i=>u(i)===f.crc&&u(i+4)===f.packed&&u(i+8)===f.len;
      // CRC itself may equal the optional marker.
      if(bytes.length>=16&&u(0)===0x08074b50&&matches(4))f.after=from+16;
      else{ensure(matches(0));f.after=from+12}
     }));
    }else ensure(long(14)===f.crc&&long(18)===f.packed&&long(22)===f.len);
    if(f.name===part||f.name==='[Content_Types].xml'){
     if(b===f.data)f.head=head;
     else regions.push(range(a,f.data,data=>{f.head=data}));
    }
    // XML needed by recognition and numbering is available synchronously
    // once open resolves. Media is read separately on first use.
    if(inline&&b===f.data)f.raw=bytes.subarray(b-a);
    else if(required)regions.push(range(f.data,f.data+f.packed,data=>{f.raw=data}));
   });
  }));
  await batch(regions);
  async function verifySource(){
   if(!disk)return;
   const again=await get(start,length,true);
   ensure(dir.every((v,i)=>again[i]===v)&&footer.every((v,i)=>again[i+dir.length]===v),changed);
  }
  const slice=(first,last)=>resident?resident.subarray(first,last):file.slice(first,last);
  function unpack(f,raw){
   const out=f.method===0?raw:LetterInflate.inflateSync(raw,{out:new Uint8Array(f.len+1)});
   ensure(out.length===f.len&&crc(out)===f.crc);
   return out;
  }
  function entry(path,limit){
   const f=members.get(path);ensure(f);
   ensure(f.len<=limit,'单个文档部件过大，请拆分或压缩后重试。');return f;
  }
  function read(path,limit=12*MB){
   const f=entry(path,limit),bytes=f.raw||resident?.subarray(f.data,f.data+f.packed);
   ensure(bytes);return unpack(f,bytes);
  }
  async function resource(path,limit=12*MB){
   const f=entry(path,limit);
   return unpack(f,f.raw||await get(f.data,f.data+f.packed));
  }
  return {members,entries,total,read,resource,slice,stats,verifySource,dir,footer,start,original:resident?.buffer};
 }
 async function open(file,{snapshot=false}={}){
  const template=/\.dotx$/i.test(file.name);
  ensure(/\.do[ct]x$/i.test(file.name),'请在 Word 或 WPS 中将 .doc、.wps 或含宏文档另存为普通 .docx 后再导入。');
  ensure(file.size<=120*MB,'Word 文件超过 120 MB，请先压缩图片或拆分。');
  const {members,entries,total,read,resource,slice,stats,verifySource,dir,footer,start,original}=await index(file,snapshot);
  function xmlText(path,limit){
   const bin=read(path,limit);
   if(bin[0]===255&&bin[1]===254||bin[0]===254&&bin[1]===255)
    return new TextDecoder(bin[0]===255?'utf-16le':'utf-16be',{fatal:true}).decode(bin);
   return decode.decode(bin);
  }
  const xml=(path,limit)=>members.has(path)?parseXML(xmlText(path,limit)):null;
  const typeSource=xmlText('[Content_Types].xml',MB),types=parseXML(typeSource);
  const overrides=Array.from(types.getElementsByTagNameNS('*','Override'));
  const primary=overrides.filter(n=>n.getAttribute('PartName')==='/'+part);
  ensure(primary.length===1&&primary[0].getAttribute('ContentType')===(template?dot:type)+'.main+xml','Word 内部文档类型与扩展名不符，请用 Word 另存为 DOCX 或 DOTX，不能直接改后缀。');
  ensure(!/macroenabled|vbaproject|oleobject|activex|digital-signature/i.test(typeSource),
   '请选择没有宏、数字签名和嵌入对象的普通 .docx。');
  let main=false;
  const rels=new Map(),headers=new Map(),footers=new Map();
  for(const path of members.keys()){
   if(!path.endsWith('.rels'))continue;
   for(const rel of xml(path,MB).getElementsByTagNameNS('*','Relationship')){
    const kind=rel.getAttribute('Type')||'',target=rel.getAttribute('Target')||'';
    if((rel.getAttribute('TargetMode')||'').toLowerCase()==='external'||/^(?:[a-z]+:|[\\/]{2})/i.test(target)){
     ensure(kind.endsWith('/hyperlink'),'含外链图片、外部模板或链接对象，请先在 Word 中将其转为本地内容。');
     continue;
    }
    if(path==='_rels/.rels'&&kind.endsWith('/officeDocument')){
     ensure(!main&&target.replace(/^\//,'')===part);main=true;
    }
    if(path==='word/_rels/document.xml.rels'&&(kind.endsWith('/image')||kind.endsWith('/header')||kind.endsWith('/footer'))){
     const resolved=target.startsWith('/')?target.slice(1):'word/'+target.replace(/^\.\//,'');
     if(!members.has(resolved))continue;
     if(kind.endsWith('/header')){
      if(/^word\/header\d*\.xml$/.test(resolved))headers.set(rel.getAttribute('Id'),resolved);
     }else if(kind.endsWith('/footer')){
      if(/^word\/footer\d*\.xml$/.test(resolved))footers.set(rel.getAttribute('Id'),resolved);
     }else if(resolved.startsWith('word/media/'))rels.set(rel.getAttribute('Id'),resolved);
    }
   }
  }
  ensure(main);
  const settings=xml('word/settings.xml');
  if(settings)for(const node of settings.getElementsByTagNameNS('*','documentProtection')){
   const policy=node.getAttributeNS(node.namespaceURI,'enforcement');
   ensure(!policy||/^(0|false|off)$/i.test(policy),'文档已限制编辑，请联系文档所有者获取可编辑副本。');
  }
  const source=xmlText(part);
  const doc=parseXML(source);
  // Use original offsets to copy untouched members verbatim, including data
  // descriptors. Template conversion also changes the main content type.
  async function write(text,verify,asTemplate=false){
   if(text===source&&template===asTemplate){await verifySource();return file}
   const updates=new Map();
   if(text!==source){verify(parseXML(text));updates.set(part,text)}
   const output=asTemplate?dot:type;
   if(template!==asTemplate){
    const copy=types.cloneNode(true);
    const target=Array.from(copy.getElementsByTagNameNS('*','Override')).find(n=>n.getAttribute('PartName')==='/'+part);
    target.setAttribute('ContentType',output+'.main+xml');
    updates.set('[Content_Types].xml',new XMLSerializer().serializeToString(copy));
   }
   const directory=dir.slice(),tail=footer.slice(),b=new DataView(directory.buffer),chunks=[];
   let cursor=0,delta=0,expanded=total;
   for(const f of entries){
    // f.pos is relative to the central directory. Member offsets are absolute.
    if(delta)b.setUint32(f.pos+42,f.offset+delta,true);
    if(!updates.has(f.name))continue;
    const edited=encoder.encode(updates.get(f.name).replace(/^(<\?xml[^>]*encoding\s*=\s*["'])utf-16(?:le|be)?/i,'$1UTF-8'));
    expanded+=edited.length-f.len;
    ensure(edited.length<=(f.name===part?12*MB:MB),'修改后的文档过大，请缩短填写内容。');
    const compressed=edited.length>32768&&await documentDeflate(edited);
    const head=f.head.slice(),body=compressed||edited,a=new DataView(head.buffer);
    for(const [at,n] of [[6,f.flags&~14],[8,compressed?8:0],[14,crc(edited)],[18,body.length],[22,edited.length]]){
     const set=at<14?'setUint16':'setUint32';
     a[set](at,n,true);b[set](f.pos+at+2,n,true);
    }
    if(compressed&&a.getUint16(4,true)<20){
     a.setUint16(4,20,true);b.setUint16(f.pos+6,20,true);
    }
    chunks.push(slice(cursor,f.offset),head,body);
    cursor=f.after;delta+=f.data+body.length-f.after;
   }
   ensure(expanded<=200*MB,'修改后的文档过大，请缩短填写内容。');
   await verifySource();
   new DataView(tail.buffer).setUint32(16,start+delta,true);
   const blob=new Blob([...chunks,slice(cursor,start),directory,tail],{type:output});
   ensure(blob.size<=120*MB,'生成的文件超过 120 MB，请先压缩图片或拆分。');
   return blob;
  }
  return {doc,source,write,xml,read,resource,rels,headers,footers,template,original,stats,paths:[...members.keys()]};
 }
 return {open,ensure};
})();

// Read Word's own paragraph properties, style chain and list definitions.
// Only numeric properties and font family names reach preview styles.
const wordStyle=(()=>{
 const kids=(el,key)=>el?Array.from(el.children).filter(n=>n.namespaceURI===el.namespaceURI&&n.localName===key):[];
 const child=(el,key)=>kids(el,key)[0];
 const attr=(el,key='val')=>el?.getAttributeNS(el.namespaceURI,key)??'';
 const all=(el,key)=>el?Array.from(el.getElementsByTagNameNS(el.documentElement?.namespaceURI||el.namespaceURI,key)):[];
 const enabled=el=>el&&!/^(0|false|off|none)$/i.test(attr(el));
 const chinese=n=>{
  const s='〇一二三四五六七八九';
  return n<10?s[n]:n<100?(n<20?'':s[Math.floor(n/10)])+'十'+(n%10?s[n%10]:''):String(n);
 };
 function counters(xml){
  const doc=xml('word/numbering.xml'),definitions=new Map(),series=new Map();
  for(const n of all(doc,'abstractNum'))definitions.set(attr(n,'abstractNumId'),kids(n,'lvl'));
  for(const n of all(doc,'num'))series.set(attr(n,'numId'),{
   levels:definitions.get(attr(child(n,'abstractNumId')))||[],overrides:kids(n,'lvlOverride'),counts:[]
  });
  return num=>{
   const id=attr(child(num,'numId')),index=+attr(child(num,'ilvl'));
   const seq=series.get(id);
   if(!id||id==='0')return '';
   if(!seq||index<0||index>8||!Number.isInteger(index))return '• ';
   const lookup=(items,i)=>items.find(n=>+attr(n,'ilvl')===i);
   const level=i=>child(lookup(seq.overrides,i),'lvl')||lookup(seq.levels,i);
   const initial=i=>Number(attr(child(lookup(seq.overrides,i),'startOverride'))||attr(child(level(i),'start'))||1);
   const format=i=>attr(child(level(i),'numFmt'));
   seq.counts.length=index+1;
   seq.counts[index]=seq.counts[index]==null?initial(index):seq.counts[index]+1;
   const label=attr(child(level(index),'lvlText')).slice(0,48);
   if(format(index)==='bullet')return '• ';
   if(format(index)==='none')return '';
   return label.replace(/%([1-9])/g,(_,v)=>{
    const i=v-1,n=seq.counts[i]??initial(i);
    if(/^(?:chineseCounting|japaneseCounting|ideographTraditional)/.test(format(i)))return chinese(n);
    if(/^(?:lower|upper)Letter$/.test(format(i))&&n>=1&&n<=26)return String.fromCharCode((format(i)==='lowerLetter'?96:64)+n);
    return String(n);
   })+' ';
  };
 }
 function styles(xml){
  const doc=xml('word/styles.xml'),byId=new Map(),defaults=all(doc,'docDefaults')[0];
  let normal;
  for(const n of all(doc,'style')){
   byId.set(attr(n,'styleId'),n);
   if(attr(n,'type')==='paragraph'&&attr(n,'default')==='1')normal=n;
  }
  const chain=id=>{
   const result=[];let el=byId.get(id)||normal;
   while(el&&result.length<12&&!result.includes(el)){
    result.push(el);el=byId.get(attr(child(el,'basedOn')));
   }
   return result;
  };
  const number=counters(xml);
  return (p,cell)=>{
   const pp=child(p,'pPr'),id=attr(child(pp,'pStyle')),parents=chain(id);
   const paragraphs=[pp,...parents.map(n=>child(n,'pPr')),child(child(defaults,'pPrDefault'),'pPr')].filter(Boolean);
   const runs=[...parents.map(n=>child(n,'rPr')),child(child(defaults,'rPrDefault'),'rPr')].filter(Boolean);
   const first=(list,key)=>list.map(n=>child(n,key)).find(Boolean);
   const property=key=>first(paragraphs,key);
   const num=property('numPr'),prefix=number(num);
   const styleName=attr(child(parents[0],'name'));
   const spacing=property('spacing'),ind=property('ind');
   const direct=all(p,'r').filter(n=>child(n,'t')?.textContent.trim());
   const main=direct.reduce((a,n)=>!a||n.textContent.length>a.textContent.length?n:a,null);
   const face=r=>{
    const set=[child(r,'rPr'),...runs,child(pp,'rPr')].filter(Boolean);
    const prop=key=>first(set,key);
    const fonts=set.map(n=>child(n,'rFonts')).filter(Boolean);
    const font=fonts.map(n=>attr(n,'eastAsia')).find(Boolean)||attr(fonts[0],'ascii');
    const color=attr(prop('color'));
    return {font:font.slice(0,64),color:/^[a-f0-9]{6}$/i.test(color)?color:'',size:+attr(prop('sz'))/2||0,bold:!!enabled(prop('b')),underline:!!enabled(prop('u')),italic:!!enabled(prop('i'))};
   };
   const base=face(main);
   return {...base,face,cell,prefix,styleName,heading:/^(?:heading\s*\d|title|标题|副标题)/i.test(styleName)||!!property('outlineLvl'),
    align:attr(property('jc')),left:+attr(ind,'left')||0,indent:+attr(ind,'firstLine')||0,
    chars:attr(ind,'firstLineChars'),line:+attr(spacing,'line')||0,rule:attr(spacing,'lineRule')||'auto',
    before:+attr(spacing,'before')||0,after:+attr(spacing,'after')||0,
    border:!!enabled(child(property('pBdr'),'bottom'))};
  };
 }
 function geometry(doc){
  const sections=all(doc,'sectPr'),section=sections[sections.length-1],size=child(section,'pgSz'),m=child(section,'pgMar');
  const value=(source,key,fallback)=>{const val=attr(source,key);return val&&Number.isFinite(+val)?+val:fallback};
  const box={w:value(size,'w',11906),h:value(size,'h',16838),footer:value(m,'footer',0),l:value(m,'left',1247),r:value(m,'right',1247),t:value(m,'top',851),b:value(m,'bottom',709)};
  const name=Object.keys(layout.profiles).find(k=>{
   const g=layout.page({...layout.profiles[k],template:k});
   return ['l','r','footer'].every(x=>Math.abs(g[x]-box[x])<=10);
  });
  return {...box,template:name||'legacy',sections:sections.length};
 }
 // Sample only normal body paragraphs. Exclude headings, rows, lists and signatures.
 function sample(paras){
  const groups=new Map();
  for(const p of paras){
   if(!p.prose)continue;
   const {font,size,line,rule,indent,chars}=p.style;
   if(!font||!size)continue;
   const style={font,size,line,rule,indent,chars},key=JSON.stringify(style);
   if(!groups.has(key))groups.set(key,{style,count:0,weight:0});
   const group=groups.get(key);
   group.count++;group.weight+=Math.min(p.text().length,120);
  }
  return [...groups.values()].sort((a,b)=>b.weight-a.weight)[0];
 }
 const fontName=s=>s.font||'继承字体';
 function description(s){
  const leading=s.line?(s.rule==='auto'?Number((s.line/240).toFixed(2))+' 倍行距':(s.rule==='atLeast'?'最小':'固定')+s.line/20+' 磅'):'继承行距';
  const ind=s.chars!==''?s.chars/100+' 字符':s.indent/20+' 磅';
  return [fontName(s),s.size?s.size+' 磅':'继承字号',leading,'首行 '+ind].join(' · ');
 }
 // For user-selected formatting only. Insert properties in WordprocessingML order.
 function helpers(p){
  const ns=p.namespaceURI;
  function ensure(parent,key,later){
   const found=child(parent,key);if(found)return found;
   const el=p.ownerDocument.createElementNS(ns,(p.prefix?p.prefix+':':'')+key);
   const before=Array.from(parent.children).find(n=>later==='*'||later.split(' ').includes(n.localName));
   parent.insertBefore(el,before||null);return el;
  }
  const set=(el,key,value)=>el.setAttributeNS(ns,(p.prefix||'w')+':'+key,String(value));
  return {ensure,set};
 }
 function inline(run,flags,color,id){
  const {ensure,set}=helpers(run),rp=ensure(run,'rPr','*');
  const tail='effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange';
  const afterColor='spacing w kern position sz szCs highlight u '+tail;
  if(officeFaces.valid(id)){
   const fonts=ensure(rp,'rFonts','b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color '+afterColor);
   for(const k of ['asciiTheme','hAnsiTheme','eastAsiaTheme','cstheme','csTheme'])fonts.removeAttributeNS(fonts.namespaceURI,k);
   for(const k of ['ascii','hAnsi','eastAsia','cs'])set(fonts,k,officeFaces.name(id));
  }
  if(flags&5){
   const b=ensure(rp,'b','bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color '+afterColor);
   set(b,'val',flags&1?'1':'0');
   const cs=child(rp,'bCs');if(cs)set(cs,'val',flags&1?'1':'0');
  }
  if(color){
   const c=ensure(rp,'color',afterColor);
   for(const k of ['themeColor','themeTint','themeShade'])c.removeAttributeNS(c.namespaceURI,k);
   set(c,'val',color);
  }
  if(flags&10)set(ensure(rp,'u',tail),'val',flags&2?'single':'none');
 }
 function apply(p,style){
  const ns=p.namespaceURI,{ensure,set}=helpers(p);
  const pp=ensure(p,'pPr','*');
  const tail='contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange';
  if(style.line){
   const spacing=ensure(pp,'spacing','ind '+tail);
   set(spacing,'line',style.line);set(spacing,'lineRule',style.rule);
  }
  const ind=ensure(pp,'ind',tail);
  for(const k of ['firstLineChars','hanging','hangingChars'])ind.removeAttributeNS(ns,k);
  set(ind,'firstLine',style.indent);
  if(style.chars!=='')set(ind,'firstLineChars',style.chars);
  for(const r of kids(p,'r')){
   if(!child(r,'t'))continue;
   const rp=ensure(r,'rPr','*');
   const fonts=ensure(rp,'rFonts','b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange');
   fonts.removeAttributeNS(ns,'eastAsiaTheme');set(fonts,'eastAsia',style.font);
   set(ensure(rp,'sz','szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange'),'val',style.size*2);
  }
 }
 return {kids,child,attr,all,styles,geometry,sample,description,apply,inline};
})();

// Inspect the original package only. "full" and "subset" are declarations
// linked to ZIP entries. Neither is evidence of glyph coverage or installation.
const wordFontReport=(()=>{
 const rels=['http://schemas.openxmlformats.org/officeDocument/2006/relationships','http://purl.oclc.org/ooxml/officeDocument/relationships'];
 const relID=n=>n.getAttributeNS(rels[0],'id')||n.getAttributeNS(rels[1],'id');
 const key=name=>name.trim().toLowerCase();
 const faces=['regular','bold','italic','boldItalic'];
 const east=/[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\u{20000}-\u{323af}]/gu;
 const complex=/[\u0590-\u0dff\ufb1d-\ufdff\ufe70-\ufefc]/g;
 function scripts(text,hint){
  let rest=text.replace(/\s+/g,''),result=[];
  if(!rest)return result;
  if(hint==='cs')return ['cs'];
  if(/[!-~]/.test(rest)){result.push('ascii');rest=rest.replace(/[!-~]/g,'')}
  const other=rest.replace(east,'');
  if(other!==rest)result.push('eastAsia');
  rest=other.replace(complex,'');
  if(rest!==other)result.push('cs');
  if(rest)result.push(hint==='eastAsia'&&/^[\u2010-\u203b]+$/.test(rest)?'eastAsia':'hAnsi');
  return result;
 }
 async function scan(model,{signal}={}){
  const {all,child,kids,attr}=wordStyle,pkg=model.pkg||model;
  const check=()=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError')};
  check();
  const paths=new Set(pkg.paths),used=new Map(),paragraphs=new Map((model.paras||[]).map(p=>[p.node,p]));
  let incomplete=false;
  // Reuse the importer's bounded XML reader, including its CRC and DTD checks.
  // Large files may omit optional parts from the synchronous XML working set.
  function xml(path){
   if(!path||!paths.has(path))return null;
   if(!/\.(?:xml|rels)$/i.test(path)){incomplete=true;return null}
   try{return pkg.xml(path,path.endsWith('.rels')||path==='[Content_Types].xml'?1024*1024:undefined)}
   catch(_){incomplete=true;return null}
  }
  function links(part){
   const base=part.slice(0,part.lastIndexOf('/')+1),out=new Map();
   const doc=xml(base+'_rels/'+part.slice(base.length)+'.rels');
   if(!doc)return out;
   const root=doc.documentElement;
   if(root.localName!=='Relationships'||!['http://schemas.openxmlformats.org/package/2006/relationships','http://purl.oclc.org/ooxml/package/relationships'].includes(root.namespaceURI)){
    incomplete=true;return out;
   }
   for(const rel of kids(root,'Relationship')){
    const id=rel.getAttribute('Id'),type=rel.getAttribute('Type')||'',target=rel.getAttribute('Target')||'';
    if(!id)continue;
    if(out.has(id)){out.set(id,null);incomplete=true;continue}
    const path=target.startsWith('/')?target.slice(1):base+target.replace(/^\.\//,'');
    const kind=type.slice(type.lastIndexOf('/')+1);
    const valid=rels.some(r=>type===r+'/'+kind)&&(!rel.hasAttribute('TargetMode')||rel.getAttribute('TargetMode')==='Internal')&&
     !/[\\:?#%\x00-\x1f]/.test(path)&&path.split('/').every(s=>s&&s!=='.'&&s!=='..')&&paths.has(path);
    if(!valid&&kind==='fontTable')incomplete=true;
    out.set(id,valid?{kind,path}:null);
   }
   return out;
  }
  const documentLinks=links('word/document.xml');
  function linked(kind){
   const entries=[...documentLinks.values()].filter(r=>r?.kind===kind);
   if(entries.length>1)incomplete=true;
   return entries.length===1?entries[0].path:null;
  }
  const styles=xml('word/styles.xml'),byID=new Map(),chains=new Map();
  const defaults=child(child(all(styles,'docDefaults')[0],'rPrDefault'),'rPr');
  let normal='';
  for(const style of all(styles,'style')){
   const id=attr(style,'styleId');
   if(id)byID.set(id,byID.has(id)?null:style);
   if(attr(style,'type')==='paragraph'&&/^(1|on|true)$/i.test(attr(style,'default')))normal=id;
  }
  function chain(id){
   if(chains.has(id))return chains.get(id);
   const result=[],start=id;
   while(id){
    const s=byID.get(id);
    if(!s||result.includes(s)||result.length>=12){incomplete=true;break}
    result.push(s);id=attr(child(s,'basedOn'));
   }
   chains.set(start,result);return result;
  }
  let theme,language;
  function themeName(value,lang){
   if(theme===undefined){
    const doc=xml(linked('theme'));
    theme=child(child(doc?.documentElement,'themeElements'),'fontScheme')||null;
    language=attr(all(xml('word/settings.xml'),'themeFontLang')[0],'eastAsia');
   }
   const match=/^(major|minor)(Ascii|HAnsi|EastAsia|Bidi)$/.exec(value);
   if(!match||!theme)return '';
   const family=child(theme,match[1]+'Font');
   const area=match[2]==='EastAsia'?'ea':match[2]==='Bidi'?'cs':'latin';
   const name=child(family,area)?.getAttribute('typeface');
   if(name||area!=='ea')return name||'';
   const locale=(lang||language).toLowerCase();
   const script=/^ja/.test(locale)?'Jpan':/^ko/.test(locale)?'Hang':/^zh/.test(locale)?(/tw|hk|mo|hant/.test(locale)?'Hant':'Hans'):'';
   return kids(family,'font').find(n=>script&&n.getAttribute('script')===script)?.getAttribute('typeface')||'';
  }
  function note(name,role,script,face){
   name=name.trim();
   if(!name||name.length>128||/[\x00-\x1f\u007f\u2028-\u202e\u2066-\u2069]|^\+(?:mj|mn)-/.test(name)){incomplete=true;return}
   const id=key(name);
   if(!used.has(id))used.set(id,{name,roles:new Set(),scripts:new Set(),faces:new Set()});
   const row=used.get(id);
   row.roles.add(role);if(script)row.scripts.add(script);row.faces.add(face);
  }
  const inherited=new WeakMap();
  function paragraph(p,section){
   if(inherited.has(p))return inherited.get(p);
   const info=paragraphs.get(p),pp=child(p,'pPr'),id=attr(child(pp,'pStyle'))||normal;
   const styles=chain(id),title=styles.some(s=>/^(heading|title|标题|副标题)/i.test(attr(child(s,'name'))));
   const role=section||(info?.cell||p.parentNode?.localName==='tc'?'table':
    title||info?.style?.heading||['title','subject','heading'].includes(info?.role)?'title':'body');
   const table=p.parentNode?.localName==='tc'?p.parentNode.parentNode?.parentNode:null;
   const tableStyles=chain(attr(child(child(table,'tblPr'),'tblStyle')));
   const result={role,props:[...styles.concat(tableStyles).map(s=>child(s,'rPr')),defaults,child(pp,'rPr')].filter(Boolean)};
   inherited.set(p,result);return result;
  }
  function visit(run,section){
   let p=run.parentNode;
   while(p&&p.localName!=='p'){
    if(['del','moveFrom','rPrChange'].includes(p.localName))return;
    p=p.parentNode;
   }
   if(!p)return;
   const {role,props}=paragraph(p,section),direct=child(run,'rPr');
   const layers=[direct,...chain(attr(child(direct,'rStyle'))).map(s=>child(s,'rPr')),...props].filter(Boolean);
   const on=name=>{
    for(const layer of layers){
     const el=child(layer,name);
     if(el)return !/^(0|off|false|none)$/i.test(attr(el));
    }
    return false;
   };
   if(on('vanish'))return;
   for(const sym of kids(run,'sym'))note(attr(sym,'font'),'symbol','','regular');
   const fonts=layers.map(s=>child(s,'rFonts')).filter(Boolean);
   const hint=on('cs')||on('rtl')?'cs':fonts.map(f=>attr(f,'hint')).find(Boolean);
   const text=kids(run,'t').map(t=>t.textContent).join('');
   for(const script of scripts(text,hint)){
    let name='';
    for(const f of fonts){
     const ref=attr(f,script+'Theme')||(script==='cs'?attr(f,'cstheme'):'');
     if(ref){
      name=themeName(ref,layers.map(s=>attr(child(s,'lang'),'eastAsia')).find(Boolean));
      if(!name)incomplete=true;
     }
     name=name||attr(f,script);
     if(name||ref)break;
    }
    const bold=on(script==='cs'?'bCs':'b'),italic=on(script==='cs'?'iCs':'i');
    note(name,role,script,bold?(italic?'boldItalic':'bold'):italic?'italic':'regular');
   }
  }
  const sections=new Map();
  for(const kind of ['header','footer'])for(const ref of all(pkg.doc,kind+'Reference')){
   const rel=documentLinks.get(relID(ref));
   if(rel?.kind===kind&&pkg[kind+'s']?.get(relID(ref))===rel.path)sections.set(rel.path,kind);
   else incomplete=true;
  }
  let work=0;
  async function inspect(doc,section){
   if(!doc||doc.documentElement.namespaceURI!==pkg.doc.documentElement.namespaceURI){incomplete=true;return}
   for(const run of all(doc,'r')){
    if(++work>260000){incomplete=true;break}
    if(work%1024===0){await new Promise(resolve=>setTimeout(resolve,0));check()}
    visit(run,section);
   }
  }
  await inspect(pkg.doc,'');
  for(const [path,kind] of sections){
   check();
   if(work>=260000){incomplete=true;break}
   await inspect(xml(path),kind);
  }
  check();
  const tablePath=linked('fontTable'),table=xml(tablePath),entries=new Map(),declared=new Map();
  if(!table&&paths.has('word/fontTable.xml'))incomplete=true;
  if(table&&(table.documentElement.localName!=='fonts'||table.documentElement.namespaceURI!==pkg.doc.documentElement.namespaceURI))incomplete=true;
  else for(const font of kids(table?.documentElement,'font')){
   const id=key(attr(font,'name'));entries.set(id,entries.has(id)?null:font);
  }
  const references=tablePath?links(tablePath):new Map();
  const types=new Map(),root=table&&xml('[Content_Types].xml')?.documentElement;
  if(table&&(root?.localName!=='Types'||root.namespaceURI!=='http://schemas.openxmlformats.org/package/2006/content-types'))incomplete=true;
  else if(root)for(const el of root.children){
   if(el.namespaceURI!==root.namespaceURI||!['Override','Default'].includes(el.localName))continue;
   const id=el.localName==='Override'?el.getAttribute('PartName'):el.getAttribute('Extension')?.toLowerCase();
   if(id)types.set(id,types.has(id)?'':(el.getAttribute('ContentType')||'').toLowerCase());
  }
  function validFile(file,guid){
   if(file?.kind!=='font')return false;
   const ext=file.path.split('.').pop().toLowerCase(),type=types.get('/'+file.path)??types.get(ext);
   if(ext==='odttf')return type==='application/vnd.openxmlformats-officedocument.obfuscatedfont'&&
    /^\{[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\}$/i.test(guid);
   return ['otf','ttf'].includes(ext)&&['application/vnd.ms-opentype','font/otf','font/ttf','application/font-sfnt'].includes(type);
  }
  function declaration(name){
   const id=key(name),item=entries.get(id);
   if(declared.has(id))return declared.get(id);
   if(item===null)incomplete=true;
   const embeddedFaces={};
   for(const face of faces){
    const records=kids(item,'embed'+face[0].toUpperCase()+face.slice(1));
    if(!records.length)continue;
    const r=records[0],file=references.get(relID(r)),subset=attr(r,'subsetted');
    const guid=attr(r,'fontKey');
    if(records.length!==1||!validFile(file,guid)||
       !/^(?:0|1|true|false|on|off)?$/i.test(subset)){incomplete=true;continue}
    embeddedFaces[face]=/^(1|true|on)$/i.test(subset)?'subset':'full';
   }
   let alternate=attr(child(item,'altName')).trim();
   if(alternate.length>128||/[\x00-\x1f\u007f\u2028-\u202e\u2066-\u2069]/.test(alternate)){alternate='';incomplete=true}
   const result={alternate,embeddedFaces};
   declared.set(id,result);return result;
  }
  const result=[];
  for(const row of used.values()){
   const {alternate,embeddedFaces}=declaration(row.name),applied=[...row.faces];
   const embedded=applied.some(f=>!embeddedFaces[f])?'none':applied.some(f=>embeddedFaces[f]==='subset')?'subset':'full';
   const alternateEmbedded=alternate&&declaration(alternate).embeddedFaces.regular||'none';
   result.push({name:row.name,roles:[...row.roles],scripts:[...row.scripts],faces:applied,embedded,embeddedFaces,alternate,alternateEmbedded});
  }
  return {used:result,incomplete};
 }
 return {scan};
})();

// Read only a recognized printed form. If a value cannot be assigned uniquely,
// preserve the original in Word editing mode instead of dropping unmatched cells.
const wordForms=(()=>{
 const {ensure}=wordArchive,api=workForms;
 const dense=s=>s.replace(/[\s\u200b]/g,'');
 const simple=s=>dense(s).replace(/[：:]$/,'');
 const keep='表内存在无法对应的内容，请使用“另存 Word”保留原稿。';
 function paragraphKey(p){
  return wordStyle.all(p.node,'bookmarkStart').map(n=>wordStyle.attr(n,'name')).find(s=>/^LA_[a-zA-Z]+_[a-zA-Z0-9]+$/.test(s))||'';
 }
 function detect(m){
  const top=m.body.slice(0,4).map(p=>dense(p.text()));
  m.contractType=projectContract.variants.find(key=>top.includes(dense(projectContract.types[key].title)));
  if(m.contractType)return;
  if(!m.tables.length){
   if(top[0]===api.ticket)m.sheetKind=api.ticket;
   const marker=m.body.length&&paragraphKey(m.body[0]);
   if(marker){
    const index=api.resident.codes.indexOf(marker.split('_')[1]);
    if(index>=0)m.sheetKind=api.resident.kinds[index];
   }
   return;
  }
  const first=m.tables[0].rows[0]?.map(c=>simple(c.text()));
  if(first?.[0]==='部门'&&first[2]==='员工姓名'&&api.assessment.kinds.includes(top[0])){
   m.sheetKind=top[0];return;
  }
  if(first?.[0]==='会议时间'&&first[2]==='会议地点'&&
     m.tables[0].rows[3]?.[0]?.ps.some(p=>paragraphKey(p).startsWith('LA_talk_'))){
   m.sheetKind=api.interview.kind;return;
  }
  if(first?.[0]==='发生时间'&&first[2]==='发生地点'){m.sheetKind=api.incident;return}
  if(first?.[0]&&!first[0].startsWith('项目'))return;
  for(const path of m.pkg.headers.values()){
   let header;
   try{header=dense(wordStyle.all(m.pkg.xml(path,1024*1024),'t').map(n=>n.textContent).join(''))}catch(_){continue}
   const def=api.engineering.find(x=>header.includes(x.code)&&header.includes(x.kind));
   if(def){m.sheetKind=def.kind;return}
  }
 }
 const blank=s=>/^_+$/.test(s.trim())?'':s.trim();
 function ticket(m,d){
  ensure(!m.media.length&&!m.tables.length,keep);
  const lines=m.body.map(p=>p.text().trim()).filter(Boolean),q=d.sheet;
  // Derive the delimiters from the same wording used to generate a ticket.
  const sample=Object.fromEntries(Object.keys(q).map(k=>[k,'{'+k+'}']));
  const skeleton=api.ticketText(sample);ensure(lines.length===skeleton.length,keep);
  skeleton.forEach(([,s],i)=>{
   const parts=s.split(/\{([a-z]+)\}/),line=lines[i];
   ensure(line.startsWith(parts[0]),keep);let at=parts[0].length;
   for(let j=1;j<parts.length;j+=2){
    const key=parts[j],end=parts[j+1];
    const stop=j+2===parts.length?line.length-end.length:line.indexOf(end,at);
    ensure(stop>=at&&line.startsWith(end,stop),keep);
    const value=blank(line.slice(at,stop));
    q[key]=key==='action'&&value==='维修、改造或增设'?'':value;
    at=stop+end.length;
   }
   ensure(at===line.length,keep);
  });
  ensure(api.ticketText(q).every(([,s],i)=>s===lines[i]),keep);
 }
 function parseTime(raw){
  const s=dense(raw),match=/^(\d{4})?年(\d{1,2})?月(\d{1,2})?日(\d{1,2})?时(\d{1,2})?分$/.exec(s);
  ensure(match,keep);
  const [,y,mo,day,h,min]=match,pad=x=>x.padStart(2,'0');
  ensure(!!y===!!mo&&!!mo===!!day&&!!h===!!min,keep);
  return [y?y+'-'+pad(mo)+'-'+pad(day):'',h?pad(h)+':'+pad(min):''];
 }
 function readAssessment(m,d,def){
  const forms=api.assessment,all=wordStyle.all;
  const mismatch='存根与回执内容不一致，请先在 Word 原稿中核对两联。';
  const signed='签名或签批栏已有内容，请使用“另存 Word”保留原稿。';
  ensure(!m.media.length&&m.tables.length===2&&m.pkg.headers.size===1,keep);
  // Some older DOC converters attach a styled, completely empty footer.
  // Only tolerate that inert structure. Preserve fields, stamps and text.
  const refs=all(m.pkg.doc,'footerReference');
  ensure(refs.length<=1,keep);
  for(const ref of refs){
   const id=Array.from(ref.attributes).find(a=>a.localName==='id')?.value;
   const part=m.pkg.footers.get(id);
   const foot=part&&m.pkg.xml(part,1024*1024)?.documentElement;
   ensure(foot?.localName==='ftr'&&!foot.textContent.trim()&&Array.from(foot.getElementsByTagName('*')).every(
    n=>n.namespaceURI===foot.namespaceURI&&['p','pPr','pStyle','r','rPr','t'].includes(n.localName)),keep);
  }
  const header=m.pkg.xml([...m.pkg.headers.values()][0],1024*1024);
  const fields=all(header,'p').map(p=>all(p,'t').map(n=>n.textContent).join('').trim());
  const logos=all(header,'drawing').length;
  ensure(fields.length===2&&logos<=1&&!all(header,'fldChar').length&&!all(header,'fldSimple').length&&
    fields[0].startsWith('生效时间：')&&fields[1].startsWith('文件编号：'),keep);
  d.branding=!!logos;
  if(def.warning)ensure(fields[0]==='生效时间：25-07-01'&&fields[1]==='文件编号：'+def.code,keep);
  else{
   d.sheet.effectiveOn=blank(fields[0].slice(5));
   d.sheet.formNumber=blank(fields[1].slice(5));
  }
  const blocks=m.content.filter(b=>b.kind==='table'||b.text().trim());
  const take=()=>{const b=blocks.shift();ensure(b?.kind==='p',keep);return b.text().trim()};
  function readCopy(i){
   ensure(dense(take())===def.kind,keep);
   const stamp=dense(take()),prefix='（'+forms.copies[i]+'）日期：';
   ensure(stamp.startsWith(prefix),keep);
   const time=stamp.slice(prefix.length),day=/^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(time);
   ensure(day||time==='年月日',keep);
   const result={day:day?[day[1],day[2].padStart(2,'0'),day[3].padStart(2,'0')].join('-'):''};
   const table=blocks.shift();ensure(table===m.tables[i],keep);
   const rows=table.rows.map(row=>row.map(c=>c.text()));
   // The earlier paper template has merged handwriting lines and a separate
   // signature row. Never discard values someone has placed in those cells.
   if(rows.length===10){
    ensure([2,6,8].every(n=>rows[n].every(v=>!v))&&!rows[5][0]&&rows[5].length===2&&
      rows[7].length===1&&!(rows[4][1]&&rows[5][1]),keep);
    ensure(dense(rows[9].join(''))==='员工签名：',signed);
    rows[4][1]=rows[4][1]||rows[5][1];
    rows.splice(5,5,[rows[7][0]+'\n员工签名：']);rows.splice(2,1);
   }
   ensure(rows.map(r=>r.length).join(',')==='8,2,2,2,1',keep);
   forms.identity.forEach((key,j)=>{
    ensure(simple(rows[0][2*j])===def.labels[key],keep);
    result[key]=rows[0][2*j+1];
   });
   for(const [n,k]of [[1,'detail'],[2,'basis']]){
    ensure(simple(rows[n][0])===def.labels[k],keep);result[k]=rows[n][1];
   }
   const response=rows[4][0];
   ensure(/\n员工签名：\s*$/.test(response),signed);
   const note=response.replace(/\n员工签名：\s*$/,'');
   if(def.warning){
    ensure(simple(rows[3][0])==='处罚结果'&&dense(note)===forms.statement,keep);
    const found=/^首次（(√?)）严重（(√?)）最后（(√?)）警告(_*|[1-9]\d{0,2})次$/.exec(dense(rows[3][1]));
    ensure(found&&found.slice(1,4).filter(Boolean).length<=1,keep);
    result.level=Object.keys(forms.levels)[found.indexOf('√')]||'';
    result.times=blank(found[4]);
   }else{
    ensure(simple(rows[3][0])==='考核结果'&&note.startsWith('员工意见：'),keep);
    result.result=rows[3][1];result.comment=note.slice(5);
   }
   const maker=/^制表：\s*(.*?)\s*考核：\s*审批：$/.exec(take());
   ensure(maker,signed);result.maker=maker[1];
   return result;
  }
  const first=readCopy(0);
  if(blocks[0]?.kind==='p'&&/^…{30,44}$/.test(blocks[0].text().trim()))take();
  const second=readCopy(1);
  ensure(!blocks.length,keep);
  ensure(Object.keys(first).every(k=>first[k]===second[k]),mismatch);
  Object.assign(d.sheet,first);
 }
 function readInterview(m,d,def){
  const {all}=wordStyle,q=d.sheet;
  // Read visible Word values. Never restore an invisible saved copy over a
  // subsequent edit, handwritten signature, stamp, or additional comment.
  ensure(!m.media.length&&m.body.every(p=>!p.text().trim())&&m.pkg.headers.size===1&&!all(m.pkg.doc,'footerReference').length,keep);
  const xml=m.pkg.xml([...m.pkg.headers.values()][0],1024*1024);
  const header=all(xml,'p'),value=p=>all(p,'t').map(t=>t.textContent).join('').trim();
  ensure(header.length===2&&!all(xml,'fldChar').length&&!all(xml,'fldSimple').length&&all(xml,'drawing').length<=1,keep);
  d.branding=!!all(xml,'drawing').length;
  const stamp=value(header[0]),name=paragraphKey({node:header[1]});
  if(stamp){
   ensure(/^生效时间：\d{4}-\d\d-\d\d$/.test(stamp),keep);
   q.effectiveOn=stamp.slice(5);
  }
  ensure(name==='LA_talk_name'||name==='LA_talk_auto',keep);
  const seen=new Set(),index=new Map();
  const date=s=>{
   const a=/^(\d{4})年(\d\d?)月(\d\d?)日$/.exec(s);
   ensure(a,keep);
   return [a[1],a[2].padStart(2,'0'),a[3].padStart(2,'0')].join('-');
  };
  let previous='',top;
  for(const [page,t] of m.tables.entries()){
   const last=page===m.tables.length-1;
   ensure(t.rows.length===(last?5:4),keep);
   const rows=t.rows.slice(0,3).map(row=>row.map(c=>c.text()));
   ensure(rows.every(r=>r.length===4)&&rows[0][0]==='会议时间'&&rows[0][2]==='会议地点'&&
    rows[1][0]==='会议名称'&&rows[1][2]==='会议形式'&&rows[2][0]==='主持人'&&rows[2][2]==='记录人',keep);
   if(!top){
    top=JSON.stringify(rows);
    const when=/^(.*?年.*?月.*?日)(\d\d:\d\d)?$/.exec(dense(rows[0][1]));
    ensure(when,keep);
    Object.assign(q,{day:when[1]==='年月日'?'':date(when[1]),time:when[2]||'',venue:rows[0][3],subject:rows[1][1],
     mode:rows[1][3],host:rows[2][1],recorder:rows[2][3]});
   }else ensure(top===JSON.stringify(rows),'续页表头与首页不一致。'+keep);
   const cells=t.rows[3],ps=cells[0]?.ps;
   ensure(cells.length===1&&ps?.[0]?.text()===(page?'会议内容（续）：':'会议内容：'),keep);
   for(const p of ps.slice(1)){
    const mark=/^LA_talk_n\d+([FC])([a-z][a-zA-Z0-9]*)$/.exec(paragraphKey(p));
    ensure(mark,keep);
    const [,type,key]=mark,more=type==='C',row=/^r(\d{1,3})([a-z]+)$/.exec(key);
    ensure(more?previous===key:!seen.has(key),keep);
    let dst=q,field=key,prefix='';
    if(row){
     const id=Number(row[1]);field=row[2];
     ensure(id<200&&Object.hasOwnProperty.call(def.columns,field),keep);
     if(!index.has(id)){index.set(id,q.entries.length);q.entries.push(api.entry(def))}
     dst=q.entries[index.get(id)];
     prefix=(field==='issue'?(index.get(id)+1)+'．':'')+def.columns[field];
    }else{
     ensure(['project','organizer','target','attendees','background','disposition','feedback','feedbackBy','reviewer','notes','attachment'].includes(field),keep);
     prefix=def.labels[field];
    }
    prefix+=(more?'（续）':'')+'：';
    ensure(p.text().startsWith(prefix),keep);
    const s=p.text().slice(prefix.length);
    dst[field]+=(field==='feedbackBy'&&s?date(s):s);
    seen.add(key);previous=key;
   }
   if(last){
    const sign=t.rows[4].map(c=>dense(c.text()));
    ensure(sign.length===2&&sign[0]==='被约谈方（签字或盖章）日期：年月日'&&sign[1]==='约谈方（签字或盖章）日期：年月日',
     '签署区已有内容或格式变化，请使用“另存 Word”保留原稿。');
   }
  }
  ensure(['organizer','target','attendees','background','disposition','feedback','feedbackBy','reviewer','notes'].every(k=>seen.has(k))&&index.size,keep);
  for(const id of index.keys())ensure(Object.keys(def.columns).every(k=>seen.has('r'+id+k)),keep);
  if(name==='LA_talk_name'||value(header[1])!==api.interview.title(q))q.headline=value(header[1]);
  ensure(value(header[1]),keep);
  if(q.entries.length===1&&!api.interview.filled(q.entries[0]))q.entries=[];
 }
 function readRows(m,d,def){
  const q=d.sheet,seen=new Set(),labels=Object.entries(def.labels);
  const keyOf=s=>labels.find(([,label])=>simple(label)===simple(s))?.[0];
  function put(k,s,continuation=false){
   ensure(k&&Object.hasOwnProperty.call(q,k)&&typeof q[k]==='string',keep);
   if(continuation){ensure(seen.has(k),keep);q[k]+=s;return}
   ensure(!seen.has(k)||q[k]===s,'重复表头或字段内容不一致。'+keep);
   seen.add(k);q[k]=s;
  }
  const cleanCell=c=>c.ps.map(p=>p.text()).join('\n');
  let complete=false,previous='';
  for(const t of m.tables)for(const cells of t.rows){
   const row=cells.map(c=>c.text()),names=row.map(simple);
   if(row.every(s=>!s)&&!cells.some(c=>c.ps.some(p=>p.pictures().length)))continue;
   const first=names[0];
   if(def.id===12){
    if(first==='发生时间'&&names[2]==='发生地点'&&row.length===4){
     const [date,time]=parseTime(row[1]);put('day',date);put('time',time);put('place',row[3]);continue;
    }
    if(row.length===1){
     const source=cleanCell(cells[0]);
     const start=source.match(/^\s*(事件综述|采取措施|处理结果|结论)(（续）)?\s*[：:]/);
     ensure(start,keep);
     const key=keyOf(start[1]),value=source.slice(start[0].length);
     const signed=/((?:综述人|签名)\s*[/／]\s*日期\s*[：:])([^\n]*)\s*$/.exec(value);
     if(start[2])ensure(previous===key,keep);
     put(key,signed?value.slice(0,signed.index):value,!!start[2]);
     if(signed)put(key+'Sign',signed[2].trim());
     previous=key;continue;
    }
   }
   if(def.id===45&&first.startsWith('项目名称')){
    const match=row.join(' ').match(/^项目名称\s*[：:]([\s\S]*?)工程项目名\s*[：:]([\s\S]*)$/);
    ensure(match,keep);put('project',blank(match[1]));put('job',blank(match[2]));continue;
   }
   if(def.columns){
    const log=def.id===45,values=log?row.slice(1):row;
    if(dense(values.join(''))===dense(Object.values(def.columns).join(''))&&(!log||first==='序号')){
     complete=true;continue;
    }
    const footer=['contractor','engineer','quality'].includes(keyOf(first));
    if(complete&&!footer&&first!=='项目名称'){
     ensure(values.length===Object.keys(def.columns).length,keep);
     if(log&&first)ensure(first===String(q.entries.length+1),'进度序号不连续，请核对原表后再提取。');
     if(values.some(Boolean))q.entries.push(Object.fromEntries(Object.keys(def.columns).map((k,i)=>[k,values[i]])));
     continue;
    }
   }
   if(def.id===46&&row.length===2&&first.startsWith(def.labels.leader)){
    for(const [j,k] of ['leader','contractor'].entries()){
     const s=row[j],prefix=def.labels[k],match=/(\d{4})?\s*年\s*(\d{1,2})?\s*月\s*(\d{1,2})?\s*日$/.exec(s);
     ensure(s.startsWith(prefix)&&match,keep);
     put(k,s.slice(prefix.length,match.index).replace(/^\s*[:：]/,'').trim());
     put(k+'Date',parseTime(match[0]+'时分')[0]);
    }
    continue;
   }
   if(def.id===50&&row.length===3){
    const k=keyOf(first),number=row[2].replace(/^[￥¥]\s*/,'');
    const amount=api.refund(number),upper=dense(row[1]).replace(/^人民币/,'');
    ensure(['due','paid'].includes(k)&&amount&&
      (number?upper===amount.upper:upper==='万千百拾元整'),'质保金大小写无法相互核对，请保留原稿并确认金额。');
    put(k,number);continue;
   }
   ensure(row.length%2===0,keep);
   for(let j=0;j<row.length;j+=2){
    const name=names[j],continued=name.endsWith('（续）');
    const k=keyOf(name.replace(/（续）$/,''));
    const multiline=def.multi?.includes(k);
    ensure(!continued||multiline,keep);
    put(k,multiline?cleanCell(cells[j+1]):row[j+1],continued);
   }
  }
  ensure(Object.keys(def.labels).every(k=>seen.has(k))&&(!def.columns||complete),keep);
  for(const k of def.multi||[])q[k]=q[k].trim();
 }
 async function convert(m,{image,mediaData}){
  const d=projectDocs.blank(m.sheetKind),def=api.records.get(d.kind);
  if(def.resident){
   ensure(!m.tables.length&&(!m.media.length||def.photo&&m.media.length<=api.photoCount),keep);
   const rows=[];
   for(const p of m.body){
    const key=paragraphKey(p),s=p.text().trim();
    if(!key&&!s)continue;
    ensure(key.startsWith('LA_'+api.resident.codes[api.resident.kinds.indexOf(d.kind)]+'_'),keep);
    rows.push([key.split('_')[2],s]);
   }
   const photos=await readImages(m,def,image,mediaData);
   d.sheet=api.resident.read(d.kind,rows,photos);
  }else if(def.assessment)readAssessment(m,d,def);
  else if(def.interview)readInterview(m,d,def);
  else if(!def.id)ticket(m,d);
  else{
   for(const p of m.body){
    const s=dense(p.text());
    const oldRefundNote=def.id===50&&s===dense(def.note.replace('委托','委'));
    ensure(!s||s===def.kind||s===dense(def.note||'')||oldRefundNote,keep);
   }
   readRows(m,d,def);
   const photos=await readImages(m,def,image,mediaData);
   if(def.photo)d.sheet.photos=photos;
  }
  return projectDocs.normalize(d,true);
 }
 async function readImages(m,def,image,mediaData){
  ensure(!m.media.length||def.photo&&m.media.length<=api.photoCount,keep);
  const photos=[],urls=new Map();
  for(const pic of m.media){
   const item=await image(m,pic);ensure(item,'图片无法完整提取，请使用原稿编辑。');
   const {blob,w,h}=item;
   if(!urls.has(blob))urls.set(blob,await mediaData(blob));
   photos.push(api.picture({url:urls.get(blob),w,h}));
  }
  return photos;
 }
 return {detect,convert};
})();

// The source document and editable text are separate. No source XML is inserted into HTML.
const wordSource=(()=>{
 const {ensure}=wordArchive,{attr,child,kids,all}=wordStyle;
 const normal='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const strict='http://purl.oclc.org/ooxml/wordprocessingml/main';
 const isWord=n=>n.namespaceURI===normal||n.namespaceURI===strict;
 const descendants=n=>Array.from(n.getElementsByTagName('*'));
 const literal=n=>n.localName==='sym'?
  ({'00A3':'□','F0A3':'□','F0FE':'☑','F0FC':'☑'}[attr(n,'char').toUpperCase()]||'◇'):n.textContent;
 const widget=/^(?:txbxContent|fldChar|instrText|fldSimple|ins|del|moveFrom|moveTo|hyperlink|sdt|object|contentPart|commentRangeStart|footnoteReference|endnoteReference|ruby|oMath|AlternateContent|pPrChange|rPrChange)$/;
 const titleLevel=text=>/^[一二三四五六七八九十百]+、/.test(text)?1:/^（[一二三四五六七八九十百]+）/.test(text)?2:
  /^\d{1,3}[．、.](?!\d)/.test(text)?3:/^[（(]\d{1,3}[）)]/.test(text)?4:0;
 const signDate=/^\s*\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日\s*$/;
 const closing=/^(?:特此|此致|敬礼|专此|以上妥否|敬请批复|顺祝|请予函复)/;
 // Match each source paragraph to its exact span, skipping comments, CDATA and processing instructions.
 // This lets an edit preserve all bytes outside the changed paragraphs (including namespace declarations).
 function ranges(doc,source){
  const paragraphs=doc.getElementsByTagNameNS('*','p'),spans=new WeakMap(),stack=[];
  let i=0,k=0;
  while((i=source.indexOf('<',i))>=0){
   const skip=source.startsWith('<!--',i)?'-->':source.startsWith('<![CDATA[',i)?']]>':source.startsWith('<?',i)?'?>':'';
   if(skip){const end=source.indexOf(skip,i+2);ensure(end>=0);i=end+skip.length;continue}
   let j=i+1;
   for(;j<source.length&&source[j]!=='>';j++){
    const q=source[j];
    if(q==='"'||q==="'"){j=source.indexOf(q,j+1);ensure(j>=0)}
   }
   ensure(j<source.length);
   const tag=source.slice(i+1,j);
   if(/^\/?(?:[^\s/:]+:)?p(?:[\s/]|$)/.test(tag)){
    if(!tag.startsWith('/'))stack.push({node:paragraphs[k++],start:i});
    if(tag.startsWith('/')||tag.endsWith('/')){
     const entry=stack.pop();ensure(entry?.node);spans.set(entry.node,[entry.start,j+1]);
    }
   }
   i=j+1;
  }
  ensure(!stack.length&&k===paragraphs.length);
  return spans;
 }
 function picture(node,pkg){
  const el=node.getElementsByTagNameNS('*','blip')[0]||node.getElementsByTagNameNS('*','imagedata')[0];
  const key=el&&Array.from(el.attributes).find(a=>a.localName==='embed'||a.localName==='id')?.value;
  const ext=node.getElementsByTagNameNS('*','extent')[0];
  const path=pkg.rels.get(key);
  return {kind:'image',key,path,width:Number(ext?.getAttribute('cx'))/12700,height:Number(ext?.getAttribute('cy'))/12700};
 }
 // Text alone cannot distinguish "date [photo]" from "[photo] date".
 // Measure offsets in the edited text so a longer replacement before a
 // picture is valid, but moving or relinking that picture is not.
 function picturePositions(p){
  let offset=0;
  const positions=[];
  for(const t of p.parts){
   if(t.kind==='image')positions.push([offset,t.key,t.path,t.width,t.height]);
   else offset+=t.value.length;
  }
  return JSON.stringify(positions);
 }
 // Some WPS sign-offs contain a transparent text box with an empty paragraph.
 // Keep its XML on source edits. Text, media and other objects must stay protected.
 function emptyBox(box){
  const shape=box.parentNode?.parentNode,pict=shape?.parentNode;
  if(pict?.localName!=='pict'||pict.children.length!==1||shape.getAttribute('type')!=='#_x0000_t202'||pict.textContent.trim())return false;
  if(shape.getAttribute('filled')!=='f'||shape.getAttribute('stroked')!=='f'||
   ['fill','stroke'].some(k=>child(shape,k)?.getAttribute('on')!=='f'))return false;
  const allowed=/^(?:shape|path|fill|stroke|imagedata|lock|textbox|txbxContent|p|pPr|rPr|rFonts|spacing|ind|sz|szCs)$/;
  return descendants(pict).every(n=>allowed.test(n.localName)&&!Array.from(n.attributes).some(a=>['id','href','src','relid'].includes(a.localName)&&n!==shape));
 }
 function parseParagraph(node,cell,style,pkg){
  const list=descendants(node),parts=[];
  const editable=!list.some(n=>widget.test(n.localName)&&!(n.localName==='txbxContent'&&emptyBox(n)));
  const p={node,parts,style,cell,editable,label:'',role:'',prose:false,
   text:()=>parts.map(t=>t.kind==='image'?'':t.value).join(''),
   pictures:()=>parts.filter(t=>t.kind==='image')};
  let current;
  const separator=t=>{parts.push(t);current=null};
  for(let i=0;i<list.length;i++){
   const n=list[i];
   if(!isWord(n)||n.parentNode.localName!=='r')continue;
   if(n.localName==='t'||n.localName==='sym'){
    const value=literal(n);
    if(!current){
     current={p,kind:'text',base:'',value:'',units:[],editable};
     parts.push(current);
    }
    current.units.push({at:i,original:value,style:style.face(n.parentNode)});
    current.base+=value;current.value=current.base;
   }else if(n.localName==='drawing'||n.localName==='pict'){
    if(!(n.localName==='pict'&&editable&&all(n,'txbxContent').length))separator(picture(n,pkg));
    i+=n.getElementsByTagName('*').length;
   }else if(['br','cr','tab','noBreakHyphen','softHyphen'].includes(n.localName)){
    separator({kind:'control',value:({tab:'\t',noBreakHyphen:'‑',softHyphen:'\u00ad'})[n.localName]||'\n'});
   }
  }
  if(!parts.length&&cell&&editable&&!child(child(node,'pPr'),'sectPr')){
   // Word may leave just an empty formatted run in a blank cell. Use it
   // both for the preview and the first insertion, never an object or field.
   const runs=kids(node,'r'),run=runs[0];
   const plain=runs.length===1&&Array.from(run.children).every(n=>n.namespaceURI===node.namespaceURI&&n.localName==='rPr')&&
    !list.some(n=>['vanish','webHidden','specVanish'].includes(n.localName));
   const units=plain?[{runAt:list.indexOf(run),original:'',style:style.face(run)}]:[];
   parts.push({p,kind:'text',base:'',value:'',units,editable});
  }
  return p;
 }
 function requestHead(pkg){
  const refs=all(pkg.doc,'headerReference');
  if(!refs.length)return {code:'',branding:false};
  if(refs.length!==1)return null;
  const id=Array.from(refs[0].attributes).find(a=>a.localName==='id')?.value;
  const part=pkg.headers.get(id);
  if(!part)return null;
  let head;
  try{head=pkg.xml(part,1024*1024)}catch(_){return null}
  if(!head||all(head,'fldChar').length||all(head,'fldSimple').length)return null;
  const lines=all(head,'p').map(p=>all(p,'t').map(t=>t.textContent).join('').trim()).filter(Boolean);
  if(lines.length!==1||lines[0].length>68)return null;
  return {code:lines[0],branding:!!all(head,'drawing').length};
 }
 // Prefer a recognised form and table shape over a generic title suffix.
 // This is a display hint. It never authorises converting or overwriting a draft.
 function identify(m){
  if(m.recognized)return '工作联系函';
  if(m.contractType)return projectContract.kind;
  if(m.sheetKind)return m.sheetKind;
  if(m.meeting)return '会议纪要';
  const top=m.body.filter(p=>p.text().trim()).slice(0,4).map(p=>p.text().replace(/\s/g,''));
  if(top.includes('工作联系函')&&m.label&&m.salute)return '工作联系函';
  // A red letterhead / a reference number is sometimes the first line.
  let i=0;
  while(i<2&&top[i+1]&&/(?:文件$|〔\d{4}〕.+号$|^(?:文件编号|编号|文号)[：:])/.test(top[i]))i++;
  const a=(top[i]||'').replace(/[：:]+$/,'');
  if(!a||a.length>120||/[。！？；]/.test(a))return m.publicKind||'Word 原稿';
  if(a==='工作联系函'&&(m.label||m.meta))return '工作联系函';
  if(rectification.isTitle(a))return a.includes('整改告知书')?rectification.advisory:rectification.kind;
  if(dailyReport.isTitle(a)||a.endsWith('户内整改进度汇报'))return dailyReport.kind;
  if(maintenance.isTitle(a))return maintenance.kind;
  if(/(?:会议通知|召开.{1,60}会(?:议)?的通知)$/.test(a))return '会议通知';
  if(/(?:人员分工|工作分工)$/.test(a))return '人员分工';
  if(/(?:工作日报|工作日报表)$/.test(a))return '工作日报';
  if(/约谈(?:记录表?|纪要)$/.test(a))return '约谈记录表';
  if(/会议(?:纪要|记录表)$/.test(a))return '会议纪要';
  if(typeof documentCatalog!=='undefined'){
   const label=Array.from(documentCatalog.items.keys()).filter(k=>a===k||k.length>=2&&a.endsWith(k)).sort((u,v)=>v.length-u.length)[0];
   if(label&&label.length>2)return label;
   if(m.publicKind)return m.publicKind;
   if(label)return label;
  }
  return m.publicKind||'Word 原稿';
 }
 function labelDocument(model){
  const {content,paras,fields}=model,body=content.filter(b=>b.kind==='p'),tables=content.filter(b=>b.kind==='table');
  const table=tables[0];
  const first=body.find(p=>p.text().trim());
  const label=body.find(p=>/^主题\s*[:：]/.test(p.text().trim()));
  const meta=body.find(p=>/文件编号/.test(p.text())&&/发文时间/.test(p.text()));
  const recognized=!!(label&&meta&&table&&/^发文部门/.test(table.rows[0]?.[0]?.text().trim()));
  const cell=(r,c)=>table?.rows[r]?.[c]?.text().replace(/\s/g,'');
  const meeting=!!(table&&cell(0,0)==='会议名称'&&cell(0,2)==='会议地点'&&cell(1,0)==='会议时间'&&cell(2,0)==='主持人'&&cell(2,2)==='记录人');
  const title=first?.text().trim()||'';
  const request=projectRequest.isTitle(title)&&body.slice(-6).some(p=>
   /(?:服务中心|项目部|管理处|办公室)\s*$/m.test(p.text())||p.text().split('\n').filter(s=>s.trim()).length>=4&&signDate.test(p.text().trim().split('\n').pop()));
  if(request)model.requestHead=requestHead(model.pkg);
  const dailyTable=tables.length===1&&dailyReport.isTitle(title)&&dailyReport.isWorkGrid(table);
  const publicKind=!recognized&&!meeting&&(!tables.length||dailyTable)&&!model.unsupported&&title.length<96&&
   (dailyReport.isTitle(title)?dailyReport.kind:request?projectRequest.kind:rectification.isTitle(title)?rectification.kind:maintenance.isTitle(title)?maintenance.kind:
     ['温馨提示','公告','通告','公示','通知'].find(k=>title.endsWith(k))||'');
  const header=recognized?table:null;
  const nonempty=body.filter(p=>p.text().trim());
  const salute=label?nonempty[nonempty.indexOf(label)+1]:null;
  let i=0;
  for(const p of body){
   const text=p.text().trim(),full=(p.style.prefix+text).trim(),level=titleLevel(full);
   if(!text)continue;
   if(p===meta){p.label='文件编号、紧急程度与发文时间';p.role='meta'}
   else if(p===label){p.label='函件主题';p.role='subject'}
   else if(p===salute){p.label='主送称谓';p.role='greeting'}
   else if(p===first&&(recognized||p.style.heading||p.style.align==='center'||text.length<50&&!/[。！？；]$/.test(text))){p.label='标题';p.role='title'}
   else if(/^附件\s*[:：]/.test(text)){p.label='附件说明';p.role='attachment'}
   else if(closing.test(text)&&text.length<100){p.label='结语';p.role='closing'}
   else if(signDate.test(text)||text.split('\n').some(x=>signDate.test(x))){p.label='落款日期';p.role='signature'}
   else if(text.length<=60&&(p.style.align==='right'||/(?:公司|委员会|办公室|管理处|项目部|服务中心)$/.test(text))){p.label='落款';p.role='signature'}
   else if((level||p.style.heading)&&text.length<=55&&!/[。；！？]$/.test(text)){p.label=level?'一二三四'[level-1]+'级标题':'小标题';p.role='heading'}
   else if(p.style.prefix){p.label='列表 '+p.style.prefix.trim();p.role='list'}
   else{p.label='正文 '+ ++i;p.role='body'}
   p.prose=p.role==='body'&&!(p===first&&p.style.size>=16)&&text.length>=8&&!p.style.heading&&!p.style.prefix&&!p.style.left&&
    !['right','center'].includes(p.style.align)&&!p.pictures().length&&p.editable&&!/^(?:致[:：]|抄送|主送|联系人|联系电话|签发|签收|附件|附表|地址|电话|网址|邮编|邮箱|发文|收文)/.test(text)&&
    !/[:：]$/.test(text)&&!level&&!/^\s*(?:[（(]?\d+[、)）]|[•·◆])/.test(text);
  }
  tables.forEach((t,k)=>t.rows.forEach((row,ri)=>row.forEach((cell,ci)=>{
   const h=['部门栏','单位','经办人栏','经办人',ri?'签收栏':'签发栏',ri?'签收':'签发'];
   for(const p of cell.ps){
    if(cell.merge==='continue'){
     ensure(!wordTemplate.has(p.node.textContent),'纵向合并单元格的续行有填写标记，请先在 Word 中把标记移到合并首格。');
     p.editable=false;
     for(const t of p.parts)if(t.kind==='text')t.editable=false;
     if(!cell.text()&&!p.pictures().length)p.omitted=true;
     else model.unsupported++;
    }
    p.header=t===header||meeting&&t===table;
    const name=ci===1&&cell.ps.length===2?(p===cell.ps[0]?'单位':'部门'):h[ci]||'表格';
    p.label=t===header?(ri?'收文':'发文')+' · '+name:'表 '+(k+1)+' · 第 '+(ri+1)+' 行 '+(ci+1)+' 列';
    if(meeting&&t===table)p.label=ci%2?row[ci-1].text()||p.label:p.label;
    p.role='cell';
   }
  })));
  for(const p of paras){
   if(p.omitted)continue;
   p.group=!recognized&&!meeting?'all':p.cell&&!p.header?'table':p.header||!meeting&&['meta','title','signature'].includes(p.role)?'header':'text';
   const groups=p.parts.filter(x=>x.kind==='text'&&x.editable&&(x.base.trim()||p.cell&&!p.text().trim()&&!p.pictures().length));
   groups.forEach((x,index)=>{
    x.label=p.role==='meta'&&groups.length===3?['文件编号','紧急程度','发文时间'][index]:
     p.role==='signature'&&groups.length>1?(index===groups.length-1?'落款日期':'署名 '+(index+1)):
     (p.label||'文字')+(groups.length>1?' · '+(index+1):'');
    x.index=fields.length;fields.push(x);
   });
  }
  Object.assign(model,{tables,body,header,meta,label,salute,recognized,meeting,publicKind,sample:wordStyle.sample(paras)});
  wordForms.detect(model);
  model.purpose=identify(model);
 }
 async function open(file,options){
  return describe(await wordArchive.open(file,options),file);
 }
 // Both a DOCX reader and the Word pane supply an XML part provider. Only
 // actual ZIP archives have the write method used by the desktop editor.
 function describe(pkg,file=null){
  const doc=pkg.doc;
  const root=doc.documentElement,body=child(root,'body');
  ensure(isWord(root)&&root.localName==='document'&&body,'未找到 Word 文档正文。');
  const size=body.getElementsByTagName('*').length;
  ensure(size<=260000&&all(body,'p').length<=6000,'文档段落或对象较多，请拆分为不超过 6000 段的文件。');
  const model={file,pkg,box:wordStyle.geometry(doc),fields:[],paras:[],content:[],unsupported:0};
  const style=wordStyle.styles(pkg.xml);
  function add(node,cell=false){
   const p=parseParagraph(node,cell,style(node,cell),pkg);p.kind='p';
   p.index=model.paras.length;model.paras.push(p);
   if(!p.editable)model.unsupported++;
   return p;
  }
  for(const node of body.children){
   if(!isWord(node)){model.unsupported++;continue}
   if(node.localName==='p')model.content.push(add(node));
   else if(node.localName==='tbl'){
    const widths=kids(child(node,'tblGrid'),'gridCol').map(n=>+attr(n,'w')||0);
    const rows=kids(node,'tr').map(tr=>kids(tr,'tc').map(tc=>{
     const prop=child(tc,'tcPr'),span=+attr(child(prop,'gridSpan'))||1,v=child(prop,'vMerge');
     const ps=kids(tc,'p').map(n=>add(n,true));
     return {ps,span,merge:v?(attr(v)==='restart'?'restart':'continue'):'',text:()=>ps.map(p=>p.text()).join('\n').trim()};
    }));
    const count=rows.reduce((n,row)=>n+row.reduce((s,c)=>s+c.ps.length,0),0);
    if(count!==all(node,'p').length)model.unsupported++;
    model.content.push({kind:'table',widths,rows,pictures:()=>rows.flatMap(r=>r.flatMap(c=>c.ps.flatMap(p=>p.pictures())))});
   }else if(!['sectPr','bookmarkStart','bookmarkEnd','proofErr'].includes(node.localName))model.unsupported++;
  }
  labelDocument(model);
  model.media=model.paras.flatMap(p=>p.pictures());
  model.spans=()=>model._ranges||(model._ranges=ranges(doc,pkg.source));
  return model;
 }
 // Keep common prefix and suffix on their original styled runs. For same-length edits
 // (including batch punctuation), each character stays on its own original run.
 function distribute(t){
  if(!t.units.length)return [t.value];
  if(t.base===t.value)return t.units.map(u=>u.original);
  if(t.allocation?.value===t.value)return t.allocation.pieces;
  return partition(t.base,t.value,t.units.map(u=>u.original));
 }
 // A known selection is unambiguous even if the adjacent run contains the
 // same words. Preserve its exact boundaries across successive edits.
 function editText(t,value,range){
  if(t.value===value)return;
  if(value===t.base||t.units.length<2||!range&&!t.allocation)delete t.allocation;
  else t.allocation={value,pieces:partition(t.value,value,distribute(t),range)};
  t.value=value;
 }
 function partition(a,b,pieces,range){
  let start=0,tail=0;
  const len=Math.min(a.length,b.length);
  if(range&&b.startsWith(a.slice(0,range[0]))&&b.endsWith(a.slice(range[1]))&&b.length>=a.length-(range[1]-range[0])){
   start=range[0];tail=a.length-range[1];
  }else{
   while(start<len&&a[start]===b[start])start++;
   while(tail<len-start&&a[a.length-tail-1]===b[b.length-tail-1])tail++;
  }
  if(start&&/[\ud800-\udbff]/.test(a[start-1]))start--;
  if(tail&&/[\udc00-\udfff]/.test(a[a.length-tail]))tail--;
  let index=0,last=0;
  return pieces.map((piece,i)=>{
   index+=piece.length;
   let end=index;
   if(i===pieces.length-1)end=b.length;
   else if(index<=start)end=index;
   else if(index>=a.length-tail)end=index+b.length-a.length;
   else end=Math.min(index,b.length-tail);
   if(end>0&&/[\ud800-\udbff]/.test(b[end-1]))end++;
   end=Math.max(end,last);
   const s=b.slice(last,end);last=end;return s;
  });
 }
 // A run may contain several text nodes, a drawing, tabs and breaks. Split
 // only where formatting changes, and move every original control exactly once.
 function splitRun(run,styles){
  const props=child(run,'rPr'),fragment=run.ownerDocument.createDocumentFragment();
  let part,last='';
  for(const n of [...run.childNodes]){
   if(n===props)continue;
   const [flags,color,id]=styles.get(n)||[0,''],key=flags+'/'+color+'/'+(id||'');
   if(!part||last!==key){
    part=run.cloneNode(false);last=key;
    if(props)part.appendChild(props.cloneNode(true));
    if(flags||color||id)wordStyle.inline(part,flags,color,id);
    fragment.appendChild(part);
   }
   part.appendChild(n);
  }
  run.parentNode.replaceChild(fragment,run);
 }
 function writeParagraph(p){
  const node=p.node.cloneNode(true),elements=descendants(node),doc=node.ownerDocument;
  const make=tag=>doc.createElementNS(node.namespaceURI,(node.prefix?node.prefix+':':'')+tag);
  const styled=new WeakMap(),runs=new Set();
  for(const t of p.parts){
   if(t.kind!=='text'||t.base===t.value&&!t.marks?.length)continue;
   let offset=0;
   const values=distribute(t);
   ensure(values.join('')===t.value,'文字校验失败，已停止另存。');
   for(let i=0;i<values.length;i++){
    const old=t.units[i],value=values[i];
    const ranges=textMarks.clip(t.marks,offset,offset+value.length);offset+=value.length;
    if(old&&old.original===value&&!ranges.length)continue;
    const target=old?.at!=null?elements[old.at]:null;
    ensure(!target||literal(target)===old.original,'原段落已变化，请重新打开后编辑。');
    const frag=doc.createDocumentFragment();
    const run=target?target.parentNode:old?.runAt!=null?elements[old.runAt]:make('r');
    const add=(piece,flags=0,color='',id)=>{
     for(const s of piece.split(/([\n\t])/)){
      if(s==='\n'||s==='\t'){frag.appendChild(make(s==='\n'?'br':'tab'));continue}
      if(!s&&piece)continue;
      const text=target&&old.original===s?target.cloneNode(true):target?.localName==='t'?target.cloneNode(false):make('t');
      if(text.localName==='t'){
       text.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
       text.textContent=s;
      }
      if(flags||color||id){styled.set(text,[flags,color,id]);runs.add(run)}
      frag.appendChild(text);
     }
     return '';
    };
    textMarks.format(value,ranges,add,add);
    if(target)run.replaceChild(frag,target);
    else{run.appendChild(frag);if(!run.parentNode)node.appendChild(run)}
   }
  }
  if(p.override)wordStyle.apply(node,p.override);
  for(const run of runs)splitRun(run,styled);
  return new XMLSerializer().serializeToString(node);
 }
 function save(model,{template=false}={}){
  const changed=model.paras.filter(p=>p.override||p.parts.some(x=>x.kind==='text'&&(x.value!==x.base||x.marks?.length)));
  if(!changed.length)return model.pkg.write(model.pkg.source,null,template);
  const spans=model.spans(),source=model.pkg.source,chunks=[];
  let last=0;
  for(const p of changed){
   const [a,b]=spans.get(p.node)||[];
   ensure(p.editable&&last<=a&&a<b,'无法定位修改的段落，未生成副本。');
   chunks.push(source.slice(last,a),writeParagraph(p));last=b;
  }
  chunks.push(source.slice(last));
  // Match text in the serialized document to the requested values, including tabs and line breaks.
  return model.pkg.write(chunks.join(''),result=>{
   const original=all(model.pkg.doc,'p'),after=all(result,'p');
   const positions=new Map(original.map((p,i)=>[p,i]));
   ensure(original.length===after.length,'段落数量不一致，已停止另存。');
   for(const p of changed){
    const copy=parseParagraph(after[positions.get(p.node)],p.cell,p.style,model.pkg);
    ensure(p.text()===copy.text()&&picturePositions(p)===picturePositions(copy),
     '第 '+(p.index+1)+' 段文字或图片不一致，已停止另存。');
   }
  },template);
 }
 return {open,describe,identify,save,distribute,editText,titleLevel,signDate,closing};
})();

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
 const rules={"labels":["考核事项详述","现场联系人","项目名称","工程名称","单位名称","施工单位","责任单位","承办单位","业务部门","所属部门","主送单位","收文单位","发文单位","公司名称","问题描述","整改期限","处理情况","整改要求","维保单位","会议地点","会议时间","会议日期","会议主题","会议主持","参会人员","填表日期","发文日期","检查日期","考核日期","发生日期","印发日期","员工姓名","表单编号","文件编号","联系电话","联系方式","报事事项","报事地点","考核依据","考核结果","员工意见","问题内容","会议名称","责任主体","工作事项","完成时限","报事原因","整改事项","问题详情","整改措施","处理意见","办理情况","处理事项","维修地点","工作内容","缓急程度","资金来源","安装部位","规格型号","服务项目","报价单位","主持人","记录人","门牌号","联系人","项目","甲方","乙方","日期","时间","地点","单位","姓名","部门","岗位","职位","工号","编号","房号","楼栋","栋号","单元","电话","户数","条数","内容","数量"],"protected":["签名","签字","签章","签收","审批","盖章","签发","手签","审核","复核人","签批","签署","印章","批准","经办人签","签认","签到"],"blankPattern":"[_＿ 　\\u00a0]{1,40}年[_＿ 　\\u00a0]{1,40}月[_＿ 　\\u00a0]{1,40}日|[_＿]{2,}","numbered":["序号","序","编号","项次"],"byPrefix":{"区域现有":"现有情况","目前存在":"存在问题","现存在":"存在问题","存在":"存在问题","影响":"影响范围","为":"申请目的","现申请对":"申请对象","拟对":"实施对象","设备及施工要求":"材料设备及施工要求","确认":"确认内容","请于":"截止时间","预计于":"预计时间","联系人为":"联系人","联系方式为":"联系方式","每月":"月度安排"},"bySuffix":{"区域现有":"所在区域","栋":"楼栋","单元":"单元","层":"楼层","室":"房号","户":"户数","条":"条数","年":"年份","月":"月份","日":"日期","时":"小时","元":"金额","台":"台数"}};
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

// Reconstruct a fresh typed draft. Never use the current filled document as
// a template with a few private keys deleted. Unknown future fields stay out.
const templatePreset=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const docs=node?require('./project.js'):projectDocs;
 const letter=node?require('./letter.js'):letterTools;
 const forms=node?require('./forms.js'):workForms;
 const contracts=node?require('./contract.js'):projectContract;
 const daily=node?require('./daily.js'):dailyReport;
 const fix=node?require('./rectification.js'):rectification;
 const jobs=node?require('./maintenance.js'):maintenance;
 const format='project-template/v1',contact='工作联系函';
 const ensure=(ok,s)=>{if(!ok)throw Error(s||'模板格式不正确，请重新导出。')};
 const pick=(to,from,keys)=>{for(const k of keys)if(Object.hasOwnProperty.call(from,k))to[k]=from[k]};
 const flags=['organization','rows','wording'];
 const allKinds=()=>[...docs.catalog.items.keys()];
 const kind=d=>d.version===1?contact:d.kind;
 function fresh(name){
  if(name===contact)return {version:1,...letter.defaults(),to:'',sync:true,embed:true,blocks:[],level:'普通'};
  const d=docs.blank(name);
  if(d.daily)d.daily.project='';
  if(d.sheet&&forms.records.get(name).resident){
   const issued=d.sheet.issued;
   d.sheet=forms.blank(name,true);
   if(issued)d.sheet.issued=issued;
  }
  return d;
 }
 // Legacy letter validation fills in missing defaults in place.
 const normalize=d=>d.version===1?letter.validateDraft({...d}):docs.normalize(d);
 function settings(src,opt){
  const family=kind(src);
  const d=fresh(family),{organization:org,rows,wording}=opt;
  if(family===contact){
   pick(d,src,['template','mode','salute','footerMode','embed','typography']);
   if(org)pick(d,src,['org','branch','stem','to']);
   else d.org=d.branch=d.stem=''; // Do not reintroduce a company via letter.defaults().
   if(wording)pick(d,src,['subject','body','closing']);
   if(rows)d.blocks=src.blocks.map(b=>({kind:b.kind,trade:'',place:'',drawing:'',problem:'',advice:'',caption:'',pics:[]}));
  }else{
   pick(d,src,[...Object.keys(docs.choices),...Object.keys(docs.ranges),
    'weekday','embed','branding','showDate','typography','headers','recordCode','effective','tableTitle']);
   if(org)pick(d,src,['issuer','dept','to','venue','masthead','noticeLogos']);
   else if(d.noticeLogos&&src.noticeLogos){
    for(const side of ['left','right']){
     const mark=src.noticeLogos[side];
     d.noticeLogos[side]=typeof mark==='string'?mark:'none';
    }
   }
   if(rows)d.rows=src.rows.map(()=>['','','']);
   if(d.daily){
    const q=d.daily,from=src.daily;
    if(org)q.project=from.project;
    q.omitCoordination=from.omitCoordination;
    q.firms=q.omitCoordination?[]:q.firms;
    if(rows){
     // A previous "no coordination today" is not a statement about the next day.
     if(from.firms.length)q.firms=from.firms.map(f=>({...daily.firm(),name:org?f.name:'',issues:f.issues.map(()=>daily.issue())}));
     if(from.workRates?.length)q.workRates=from.workRates.map(r=>({...daily.workRate(),company:org?r.company:'',trade:r.trade}));
     if(from.trades?.length)q.trades=from.trades.map(r=>daily.trade(r.trade));
     if(from.urgentUnits?.length)q.urgentUnits=from.urgentUnits.map(()=>daily.urgentUnit());
    }
   }else if(d.job){
    if(org)d.job.project=src.job.project;
    d.job.precision=src.job.precision;
    if(rows)d.job.areas=src.job.areas.map(r=>jobs.area(r.name));
   }else if(d.sheet){
    const def=forms.records.get(family);
    // RC-GW-57/58 use sheet.center for a confirmation, not an organization.
    if(org)pick(d.sheet,src.sheet,['issuer','project','organizer','department','company','venue']);
    if(def.assessment)pick(d.sheet,src.sheet,['effectiveOn','formNumber']);
    if(rows&&def.columns)d.sheet.entries=src.sheet.entries.map(()=>forms.entry(def));
    if(wording&&def.resident){
     for(const key of Object.keys(d.sheet))if(/^item\d+$/.test(key))delete d.sheet[key];
     pick(d.sheet,src.sheet,['intro','thanks','headline','salutation','blessing','cooperate','cleanup','itemOrder']);
     for(const key of Object.keys(src.sheet).filter(k=>/^item\d+$/.test(k))){
      const show='show'+key.slice(4);
      // Hidden household-specific text must not become visible on reuse.
      if(src.sheet[show]==='no')d.sheet[show]='no';
      else d.sheet[key]=src.sheet[key];
     }
    }
   }else if(d.contract){
    d.contract=contracts.blank(src.contract.type);
    d.contract.watermark=src.contract.watermark;
    if(org)pick(d.contract,src.contract,['project']);
    if(rows&&d.contract.quotes){
     const initial=d.contract.quotes;
     d.contract.quotes=src.contract.quotes.map((q,i)=>q.label===initial[i]?.label?initial[i]:contracts.quote());
     d.contract.points=src.contract.points.map(()=>contracts.point());
    }
   }else if(d.rect){
    if(fix.titles.includes(src.title)){
     d.title=src.title;
     const defaults=fix.defaults(d.title);
     if(!org)d.to=defaults.to;
     d.closing=defaults.closing;
    }
    pick(d.rect,src.rect,['receipt','log','seal','tone']);
    if(wording)pick(d.rect,src.rect,['basis','actions','reply','late']);
   }else if(d.request){
    pick(d.request,src.request,['category','paper']);
    if(org)pick(d.request,src.request,['project','center']);
   }else if(docs.team.is(family)){
    const v=docs.team.read(family,src.body);
    if(rows&&v)d.body=docs.team.compose(family,docs.team.initial(family,v.rows.length));
   }else if(wording)pick(d,src,['title','body','closing']);
   else if(org&&family===docs.meetingNotice.kind){
    // The structured notice stores its venue inside the full body.
    const m=docs.meetingNotice,parts=m.read(src.body);
    if(parts&&m.compose(parts)===src.body)d.body=m.compose({...m.defaults(),venue:parts.venue});
   }
  }
  // A caller can edit several drafts made from the same in-memory template.
  if(d.headers)d.headers=d.headers.slice();
  if(d.noticeLogos)d.noticeLogos=Object.fromEntries(Object.entries(d.noticeLogos).map(([side,value])=>
   [side,typeof value==='string'?value:{...value}]));
  if(d.typography)d.typography={...d.typography};
  if(src.marks){
   const get=(d,k)=>k.split('.').reduce((a,b)=>a&&Object.hasOwnProperty.call(a,b)?a[b]:undefined,d);
   const keep=Object.entries(src.marks).filter(([k])=>typeof get(d,k)==='string'&&get(d,k)===get(src,k));
   if(keep.length)d.marks=Object.fromEntries(keep.map(([key,ranges])=>[key,ranges.map(r=>r.slice())]));
  }
  return normalize(d);
 }
 function allowsText(d){
  return !d.daily&&!d.request&&!d.contract&&!d.job&&(!d.sheet||forms.records.get(d.kind).resident)&&!docs.team.is(d.kind);
 }
 function validateName(name){
  ensure(typeof name==='string'&&name.length<=52&&name&&name===name.trim()&&!/^[.]|[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name),'请填写不超过 52 个字符的模板名称，不含特殊符号。');
  return name;
 }
 function create(raw,name,options={}){
  validateName(name);
  ensure(options&&typeof options==='object'&&!Array.isArray(options)&&Object.keys(options).every(k=>flags.includes(k)&&typeof options[k]==='boolean'));
  const src=normalize(raw),opt={organization:false,rows:true,wording:false,...options};
  if(!allowsText(src))opt.wording=false;
  const draft=settings(src,opt);
  return {format,name,options:opt,draft};
 }
 function start(file){
  ensure(file?.format===format&&file.draft&&file.options,'请选择本软件导出的通用模板文件。');
  // Reapply the allowlist on every open. Issuance dates follow today's
  // defaults, while event dates and real decisions always start unconfirmed.
  return create(file.draft,file.name,file.options).draft;
 }
 return {format,kind,fresh,allowsText,allKinds,validateName,create,start};
})();
if(typeof module!=='undefined')module.exports=templatePreset;

// Conservative rules for property letters. Diagnostics are read-only; any fix is explicit.
const wordReview=(()=>{
 const standard={font:'仿宋_GB2312',size:14,line:520,rule:'exact',indent:560,chars:''};
 function compatible(s){
  return !!(s&&typeof s.font==='string'&&typeof s.chars==='string'&&Number.isFinite(s.size)&&/^[\u3400-\u9fffA-Za-z0-9_ .()（）-]{1,64}$/.test(s.font)&&
   s.size>=5&&s.size<=48&&Number.isInteger(s.size*2)&&
   ['atLeast','exact','auto'].includes(s.rule)&&Number.isInteger(s.line)&&
   (s.line===0||s.line>=(s.rule==='auto'?120:s.size*20)&&s.line<=2000)&&
   Number.isInteger(s.indent)&&s.indent>=0&&s.indent<=2880&&
   (s.chars===''||/^\d{1,4}$/.test(s.chars)&&+s.chars<=600));
 }
 // Portable styles are data only. Never import markup, file paths, document
 // content, script or arbitrary keys from a Word inspector export.
 function styleSample(value){
  if(!compatible(value))return null;
  const {font,size,line,rule,indent,chars}=value;
  return {format:'letter-body-style/1',style:{font,size,line,rule,indent,chars}};
 }
 function mismatch(a,b){
  const indent=s=>s.chars!==''?+s.chars:s.size?Math.round(s.indent*5/s.size):s.indent;
  return a.font!==b.font||a.size!==b.size||b.line&&(a.line!==b.line||a.rule!==b.rule)||indent(a)!==indent(b);
 }
 function punctuation(s){
  // Neither change Latin text nor reinterpret dots, ranges, URLs, number/time punctuation or identifiers.
  const marks={',':'，',';':'；',':':'：','!':'！','?':'？'};
  return s.replace(/(?:https?:\/\/|www\.|[a-zA-Z]:[\\/]|@)[^\s，。；！？、]+|[,;:!?]/gi,(ch,i)=>{
   if(ch.length!==1)return ch;
   const left=s[i-1]||'',right=s[i+1]||'';
   const zh=/[\u3400-\u9fff）】》”]/;
   return zh.test(left)&&(!right||/[\s\u3400-\u9fff（【《“]/.test(right))?marks[ch]:ch;
  });
 }
 function canFix(t){
  return t.p.editable&&!t.p.cell&&!t.p.pictures().length&&
   ['body','heading','list','closing'].includes(t.p.role)&&!/^(\d{4}[.年-]|附[件表录]|【|第\s*\d+\s*页)/.test(t.value.trim());
 }
 function inspect(m,style){
  const punct=[],format=[],notes=[];
  const body=m.paras.filter(p=>p.prose);
  for(const t of m.fields)if(canFix(t)){
   const value=punctuation(t.value);
   if(value!==t.value)punct.push({t,value});
  }
  if(style)for(const p of body)if(mismatch(p.override||p.style,style))format.push(p);
  if(m.unsupported)notes.push('含 '+m.unsupported+' 处特殊结构，仅原样保留，预览可能省略。');
  if(m.box.sections>1)notes.push('文档含多节，各节页眉、页脚和页面设置保留在副本中。');
  if(m.hiddenImages)notes.push(m.hiddenImages+' 张图片无法预览，原图随副本保留。');
  if(m.contractType){
   notes.push('合同在原稿上修改，另存为副本。请核对签订主体、原有修订、报价明细与附件。');
   if(m.contractType==='service')notes.push('请对照报价单核对集水井是否纳入年度服务、费用归属及分期尾差。');
   if(m.contractType==='pump')notes.push('请核对验收生效条件、首款和累计付款比例，避免重复支付。');
  }
  if(m.sheetKind&&m.media.length)notes.push('转入表单会重排照片。保留原有位置请用“另存 Word”。');
  if(m.meeting)notes.push(...wordLetter.dateNotes(m));
  if(m.publicKind===projectRequest.kind){
   try{
    const d=wordLetter.requestDraft(m);
    notes.push(...projectRequest.notes(d,m.file.name));
   }catch(e){notes.push(e.message)}
  }
  if(m.publicKind===rectification.kind)notes.push(...rectification.notes(m.body.map(p=>p.text()).join('\n')));
  if(m.publicKind===maintenance.kind)notes.push(...maintenance.notes(m.body.map(p=>p.text()).join('\n'),m.file.name));
  if(m.recognized){
   const meta=m.meta.text().split('发文时间').pop();
   const stamp=meta.match(/(\d{4})[.年/-](\d{1,2})[.月/-](\d{1,2})/);
   const dateLine=m.body.slice(-8).flatMap(p=>lines(p.text())).pop()||'';
   const sign=dateLine.replace(/\s/g,'').match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
   if(!stamp||!sign)notes.push('请核对发文和落款日期。');
   else if(stamp.slice(1).map(Number).join()!==sign.slice(1).map(Number).join())notes.push('发文与落款日期不同，已分别保留，请确认。');
   if(m.header.rows[1]&&stripTo(m.header.rows[1][1]?.text())!==stripTo(m.salute?.text()))notes.push('收文部门与主送称谓不同，请核对。');
   if(!m.label.text().replace(/^主题\s*[:：]/,'').trim())notes.push('尚未填写主题。');
  }
  return {punct,format,notes,body:body.length};
 }
 return {standard,compatible,styleSample,inspect,punctuation};
})();

const createWord=makeDocx(letterTools,{projectWriter:writeProject,...{"art":{"gold":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 836 194\" preserveAspectRatio=\"none\"><path fill-rule=\"evenodd\" d=\"M0 0H31V122H0Z M36 0H91V33H36Z M36 38H68V194H36Z M73 162H128V194H73Z M96 0H128V156H96Z M133 38H165V194H133Z\" fill=\"#946F5B\"/><path fill-rule=\"evenodd\" d=\"M 440.805 5.750 L 440.500 10.500 412.713 10.766 L 384.925 11.032 385.213 20.266 L 385.500 29.500 392.250 29.796 L 399 30.091 399 73.091 L 399 116.091 396.545 118.545 C 395.195 119.895, 392.945 121, 391.545 121 L 389 121 389 129.500 L 389 138 398.184 138 L 407.369 138 411.711 135.898 C 414.100 134.741, 417.160 132.345, 418.512 130.573 L 420.970 127.350 421.235 96.925 L 421.500 66.500 456 66.500 L 490.500 66.500 490.767 91.784 C 490.939 108.080, 490.660 117.766, 489.982 119.034 L 488.930 121 477.465 121 L 466 121 466 129.579 L 466 138.159 484.250 137.829 L 502.500 137.500 506.038 135.299 C 507.984 134.089, 510.588 131.298, 511.825 129.097 L 514.074 125.096 513.787 90.066 L 513.500 55.036 510.412 51.949 C 508.714 50.252, 505.564 48.454, 503.412 47.955 C 501.260 47.456, 482.063 47.037, 460.750 47.024 L 422 47 422 38.500 L 422 30 462.250 29.994 C 484.387 29.991, 506.212 29.699, 510.750 29.346 L 519 28.704 519 19.868 L 519 11.032 491.750 10.766 L 464.500 10.500 464.195 5.750 L 463.890 1 452.500 1 L 441.110 1 440.805 5.750  M 564 17 L 564 33 561.027 33 L 558.053 33 557.777 18.250 L 557.500 3.500 551.250 3.202 L 545 2.905 545 23.952 L 545 45 547 47 L 549 49 556.525 49 L 564.051 49 563.775 64.565 L 563.500 80.131 553.250 84.143 L 543 88.156 543 98.063 L 543 107.971 552.750 104.486 C 558.112 102.569, 562.837 101, 563.250 101 C 563.663 101, 564 109.325, 564 119.500 L 564 138 574.500 138 L 585 138 585 115.051 L 585 92.102 590.500 90.368 L 596 88.635 596 78.817 C 596 72.735, 595.607 69, 594.968 69 C 594.400 69, 592.320 69.675, 590.346 70.500 C 588.371 71.325, 586.361 72, 585.878 72 C 585.395 72, 585 67.050, 585 61 L 585 50 590 50 L 595 50 595 41.500 L 595 33 590 33 L 585 33 585 17 L 585 1 574.500 1 L 564 1 564 17  M 603.761 5.750 L 601.635 10.500 601.195 19.250 L 600.755 28 624.128 28.100 C 636.982 28.155, 648.594 28.505, 649.932 28.879 L 652.364 29.558 626.682 46.410 L 601 63.261 601 75.190 L 601 87.118 602.250 86.379 C 602.938 85.973, 615.046 77.846, 629.157 68.320 C 643.269 58.794, 655.081 51, 655.407 51 C 655.733 51, 656 54.525, 656 58.832 L 656 66.665 628.519 87.582 L 601.038 108.500 601.019 119.812 L 601 131.124 605.250 128.053 C 607.587 126.363, 619.625 117.173, 632 107.630 L 654.500 90.278 654.777 105.883 L 655.053 121.488 653.303 122.768 C 652.340 123.472, 649.853 124.320, 647.776 124.652 L 644 125.256 644 131.762 L 644 138.267 653.750 137.764 C 664.618 137.204, 670.931 135.174, 674.019 131.249 L 676 128.730 676 75.751 L 676 22.772 673.882 19.004 C 672.717 16.931, 670.069 14.283, 667.996 13.118 L 664.228 11 644.162 11 L 624.096 11 625.537 6.250 C 626.330 3.638, 626.983 1.387, 626.989 1.250 C 626.995 1.113, 622.250 1, 616.444 1 L 605.888 1 603.761 5.750  M 259 18.500 L 259 35 243.500 35 L 228 35 228 44.500 L 228 54 243.653 54 L 259.307 54 258.591 85.223 C 258.145 104.678, 257.475 116.927, 256.815 117.723 L 255.755 119 244.128 119.015 C 237.732 119.024, 231.918 119.400, 231.207 119.851 L 229.914 120.671 230.207 129.086 L 230.500 137.500 251 137.500 L 271.500 137.500 274.559 136.208 C 276.242 135.497, 278.492 133.472, 279.559 131.708 L 281.500 128.500 281.779 65.250 L 282.057 2 270.529 2 L 259 2 259 18.500  M 309 66.277 L 309 130.555 310.631 132.883 C 311.528 134.164, 313.763 135.839, 315.599 136.606 L 318.936 138 340.968 138 L 363 138 363 129 L 363 120 348.700 120 L 334.400 120 333.200 118.800 L 332 117.600 332 85.300 L 332 53 347 53 L 362 53 362 44 C 362 39.050, 362.113 34.663, 362.250 34.250 C 362.387 33.837, 355.750 33.275, 347.500 33 L 332.500 32.500 332.224 17.250 L 331.948 2 320.474 2 L 309 2 309 66.277  M 734.761 43.613 L 734.500 85.226 732.193 83.358 L 729.886 81.489 726.008 53.995 C 723.874 38.873, 721.987 25.176, 721.814 23.558 L 721.500 20.616 718 19.703 C 714.417 18.768, 701.421 19.246, 700.313 20.353 C 699.521 21.146, 708.511 82.500, 710.635 90.797 L 712.247 97.094 715.129 99.976 L 718.011 102.858 723.256 103.375 C 726.140 103.659, 729.850 103.803, 731.500 103.696 L 734.500 103.500 734.796 110.250 L 735.091 117 717.046 117 L 699 117 699 126.500 L 699 136 762.550 136 L 826.099 136 828.989 134.506 C 833.486 132.180, 835 129.236, 835 122.817 L 835 117.080 817.398 117.184 L 799.796 117.288 798.913 115.894 C 797.636 113.877, 797.799 105.242, 799.129 104.420 C 799.751 104.036, 803.177 103.593, 806.743 103.435 C 814.402 103.096, 818.333 101.666, 820.438 98.454 C 822.929 94.653, 835.989 21.656, 834.454 20.120 C 833.662 19.329, 816.364 19.302, 815.575 20.092 C 815.250 20.417, 814.522 24.467, 813.957 29.092 C 812.617 40.073, 805.198 76.575, 803.457 80.750 C 802.712 82.537, 801.404 84, 800.551 84 L 799 84 799 43 L 799 2 788 2 L 777 2 777 59.500 L 777 117 766.500 117 L 756 117 756 59.500 L 756 2 745.511 2 L 735.022 2 734.761 43.613  M 288.132 154.220 C 283.311 155.847, 278.405 160.877, 277.118 165.512 C 275.465 171.467, 275.806 178.976, 277.943 183.684 C 282.868 194.531, 300.771 197.408, 310.452 188.908 C 314.627 185.242, 316.345 180.448, 316.362 172.413 L 316.375 166.327 314.390 162.927 C 313.298 161.058, 310.567 158.236, 308.321 156.658 L 304.239 153.789 297.869 153.436 C 294.366 153.242, 289.984 153.595, 288.132 154.220  M 585.256 154.117 C 580.489 155.494, 575.493 160.986, 574.147 166.329 C 569.986 182.855, 578.055 194, 594.181 194 C 596.867 194, 600.512 193.380, 602.282 192.623 C 606.174 190.958, 610.489 186.516, 611.936 182.685 C 613.507 178.527, 613.260 166.403, 611.536 163.069 C 607.317 154.910, 595.935 151.033, 585.256 154.117  M 229 173.450 L 229 193 234.465 193 L 239.930 193 240.215 182.750 L 240.500 172.500 246.251 181 C 249.415 185.675, 252.614 190.287, 253.362 191.250 L 254.720 193 260.360 193 L 266 193 266 173.500 L 266 154 260.500 154 L 255 154 255 162.941 C 255 167.859, 254.579 172.142, 254.065 172.460 C 253.551 172.777, 250.289 168.866, 246.815 163.769 L 240.500 154.500 234.750 154.200 L 229 153.900 229 173.450  M 327 173.426 L 327 193 333 193 L 339 193 339 185.500 L 339 178 340.449 178 C 342.153 178, 345.898 182.762, 348.906 188.750 L 351.041 193 358.116 193 L 365.191 193 361.985 187.250 C 360.222 184.088, 357.625 180.267, 356.213 178.760 C 353.426 175.786, 353.419 175.834, 356.835 174.055 C 359.414 172.712, 362 167.451, 362 163.548 C 362 162.164, 360.688 159.562, 359.085 157.766 L 356.169 154.500 341.585 154.176 L 327 153.852 327 173.426  M 369 159 L 369 164 375 164 L 381 164 381 178.500 L 381 193 387 193 L 393 193 393 178.548 L 393 164.095 399.250 163.798 L 405.500 163.500 405.805 158.750 L 406.110 154 387.555 154 L 369 154 369 159  M 415 173.500 L 415 193 421 193 L 427 193 427 185.500 L 427 178 432.893 178 L 438.786 178 439.393 179.582 C 439.727 180.452, 440 183.827, 440 187.082 L 440 193 446 193 L 452 193 452 173.500 L 452 154 446 154 L 440 154 439.986 158.750 C 439.979 161.363, 439.701 164.512, 439.370 165.750 L 438.767 168 432.883 168 L 427 168 427 161 L 427 154 421 154 L 415 154 415 173.500  M 487 173.500 L 487 193 493 193 L 499 193 499 186 L 499 179 503.250 178.994 C 513.327 178.981, 518.896 175.196, 519.703 167.812 C 520.323 162.133, 518.786 158.450, 514.775 156.004 L 511.500 154.007 499.250 154.004 L 487 154 487 173.500  M 530 173.500 L 530 193 535.960 193 L 541.919 193 542.210 184.807 L 542.500 176.613 546.042 179.728 C 547.990 181.441, 550.655 185.128, 551.963 187.921 L 554.342 193 561.120 193 L 567.898 193 566.485 189.618 C 564.145 184.019, 560.886 179.009, 558.886 177.939 C 556.296 176.553, 556.516 175.703, 559.847 174.228 C 566.980 171.071, 566.730 158.998, 559.460 155.548 L 556.198 154 543.099 154 L 530 154 530 173.500  M 623 173.500 L 623 193 629 193 L 635 193 635 186.134 L 635 179.269 641.811 178.781 C 652.334 178.028, 656 174.568, 656 165.387 C 656 159.587, 654.656 157.172, 650.452 155.415 L 647.064 154 635.032 154 L 623 154 623 173.500  M 666 173.500 L 666 193 682.500 193 L 699 193 699 188.500 L 699 184 689 184 L 679 184 679 180.500 L 679 177 688 177 L 697 177 697 173.038 L 697 169.075 687.750 168.788 L 678.500 168.500 678.197 165.889 L 677.894 163.279 681.697 162.650 C 683.789 162.305, 688.313 162.017, 691.750 162.011 L 698 162 698 158 L 698 154 682 154 L 666 154 666 173.500  M 709 173.426 L 709 193 715 193 L 721 193 721 185.559 C 721 181.466, 721.397 177.873, 721.882 177.573 C 723.587 176.519, 727.551 180.830, 730.445 186.885 L 733.368 193 740.184 193 C 743.933 193, 747 192.760, 747 192.467 C 747 190.930, 741.429 181.112, 739.143 178.618 L 736.500 175.737 737.943 175.221 C 738.737 174.937, 740.447 173.644, 741.743 172.348 L 744.100 169.991 743.800 164.348 L 743.500 158.704 740.681 156.602 L 737.861 154.500 723.431 154.176 L 709 153.852 709 173.426  M 751.589 156.500 C 751.244 157.875, 751.244 160.125, 751.589 161.500 L 752.217 164 758.108 164 L 764 164 764 178.500 L 764 193 770 193 L 776 193 776 178.500 L 776 164 782 164 L 788 164 788 159 L 788 154 770.108 154 L 752.217 154 751.589 156.500  M 794 154.475 C 794 154.735, 797.150 159.728, 801 165.570 L 808 176.191 808 184.595 L 808 193 814.500 193 L 821 193 821 184.583 L 821 176.166 828 165.859 C 831.850 160.190, 835 155.202, 835 154.776 C 835 154.349, 832.095 154, 828.545 154 L 822.089 154 818.774 159.674 C 816.950 162.794, 815.018 165.488, 814.479 165.661 C 813.941 165.833, 812.020 163.280, 810.211 159.987 L 806.922 154 800.461 154 C 796.907 154, 794 154.214, 794 154.475  M 339 166 L 339 170 341.435 170 C 342.774 170, 345.024 169.561, 346.435 169.025 L 349 168.050 349 165.632 C 349 162.899, 347.370 162, 342.418 162 L 339 162 339 166  M 499 166.500 L 499 171 501.277 171 C 504.386 171, 508 168.300, 508 165.978 C 508 163.739, 505.187 162, 501.566 162 L 499 162 499 166.500  M 542 166.130 L 542 170.260 546.624 169.739 C 550.720 169.277, 552.938 167.911, 552.985 165.821 C 553.027 163.935, 549.453 162, 545.929 162 L 542 162 542 166.130  M 635.667 162.667 C 635.300 163.033, 635 165.058, 635 167.167 L 635 171 636.935 171 C 637.999 171, 640.024 170.561, 641.435 170.025 L 644 169.050 644 166.725 C 644 165.446, 643.460 163.860, 642.800 163.200 C 641.517 161.917, 636.772 161.562, 635.667 162.667  M 721.667 162.667 C 721.300 163.033, 721 164.622, 721 166.198 C 721 169.695, 722.960 170.611, 727.850 169.399 C 734.302 167.800, 732.886 162, 726.044 162 C 724.003 162, 722.033 162.300, 721.667 162.667  M 290.371 165.557 C 288.169 168.917, 287.550 176.808, 289.237 180 C 289.964 181.375, 291.816 183.103, 293.354 183.840 L 296.149 185.181 299.159 183.934 C 302.725 182.457, 304 179.595, 304 173.070 L 304 168.270 301.927 165.635 L 299.855 163 295.950 163 L 292.046 163 290.371 165.557  M 588.881 164.007 C 584.255 166.710, 584.042 178.133, 588.535 182.626 C 591.692 185.783, 594.534 185.620, 598.077 182.077 L 601 179.154 601 173.531 L 601 167.909 598.545 165.455 C 596.001 162.910, 591.828 162.285, 588.881 164.007\" fill=\"#946F5B\"/></svg>","seal":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 414 414\" preserveAspectRatio=\"none\"><path fill-rule=\"evenodd\" d=\"M 189.250 1.737 L 184 2.105 184 3.552 C 184 4.349, 184.612 5, 185.361 5 L 186.721 5 187.352 10.250 C 188.376 18.773, 188.104 29.496, 186.833 30.767 L 185.666 31.934 187.083 32.459 C 187.862 32.747, 192.100 32.650, 196.500 32.242 L 204.500 31.500 204.813 28.250 C 205.128 24.983, 203.438 23.696, 202.396 26.410 C 201.751 28.092, 197.795 29.242, 195.579 28.392 L 194 27.786 194 22.893 L 194 18 196.917 18 C 198.521 18, 200.010 18.530, 200.226 19.177 C 200.937 21.311, 203 18.940, 203 15.988 L 203 13.094 198 13.686 L 193 14.279 193 9.639 L 193 5 195.950 5 C 197.645 5, 199.291 5.698, 199.819 6.640 C 201.131 8.986, 203 7.400, 203 3.941 L 203 1 198.750 1.185 C 196.412 1.287, 192.137 1.535, 189.250 1.737 M 217.694 14.245 L 216.050 27.490 214.425 28.679 C 211.799 30.599, 213.753 32, 219.059 32 C 224.287 32, 225.013 31.461, 222.380 29.536 L 220.761 28.352 221.484 20.176 C 221.882 15.679, 222.499 12.019, 222.854 12.043 C 223.209 12.067, 225.632 15.111, 228.238 18.807 C 235.280 28.796, 241.651 35.682, 242.757 34.500 C 243.272 33.950, 244.236 29, 244.899 23.500 C 246.700 8.564, 247.060 7, 248.695 7 C 249.504 7, 249.981 6.437, 249.753 5.750 C 249.270 4.288, 240.128 2.983, 239.337 4.264 C 239.042 4.742, 239.539 5.674, 240.443 6.334 L 242.086 7.536 241.399 15.768 C 241.021 20.296, 240.424 24, 240.071 24 C 239.719 24, 235.621 18.840, 230.965 12.534 C 226.309 6.227, 221.789 1.052, 220.919 1.034 L 219.339 1 217.694 14.245 M 148.076 9.311 C 140.925 11.419, 137.535 14, 141.917 14 C 143.063 14, 144 14.165, 144 14.366 C 144 14.567, 145.336 19.825, 146.970 26.050 L 149.939 37.368 148.827 38.708 C 146.784 41.170, 148.864 41.280, 157.512 39.167 C 170.870 35.903, 175 31.829, 175 21.918 L 175 16.736 172.984 13.474 C 168.865 6.809, 161.013 5.497, 148.076 9.311 M 152.250 11.706 C 151.012 11.944, 150 12.789, 150 13.583 C 150 17.112, 155.452 34.236, 156.732 34.727 C 158.842 35.537, 165.423 33.295, 167.422 31.086 C 168.383 30.024, 169.383 27.433, 169.643 25.328 L 170.117 21.500 168.224 18 C 165.246 12.495, 159.633 10.284, 152.250 11.706 M 116.250 21.973 C 112.093 23.860, 110.385 26.914, 113.641 26.639 L 115.282 26.500 120.149 37.387 L 125.017 48.274 123.960 49.548 L 122.903 50.822 124.017 51.511 C 125.421 52.378, 142.005 45.070, 141.986 43.592 C 141.979 42.991, 141.701 41.487, 141.370 40.250 C 140.627 37.477, 138 37.263, 138 39.974 C 138 41.766, 133.618 45, 131.190 45 C 130.689 45, 128.113 40.264, 125.465 34.475 L 120.650 23.950 121.825 22.775 C 124.993 19.607, 122.312 19.222, 116.250 21.973 M 306 21.800 C 306 22.240, 306.509 23.109, 307.132 23.732 L 308.264 24.864 301.936 35.182 C 293.141 49.521, 292.767 49.996, 290.750 49.390 C 289.647 49.059, 289 49.401, 289 50.314 C 289 52.276, 298.201 58.199, 299.395 57.005 C 299.955 56.445, 299.833 55.504, 299.082 54.599 L 297.849 53.113 300.520 48.557 C 301.988 46.051, 303.506 44, 303.891 44 C 304.277 44, 305.136 47.169, 305.800 51.042 C 307.445 60.632, 309.281 64.591, 313.190 66.974 C 315.010 68.084, 316.837 68.994, 317.250 68.996 C 318.555 69.003, 318.066 67.012, 316.076 64.210 C 314.037 61.338, 309.303 42.364, 310.361 41.305 C 311.557 40.110, 326.844 37.247, 329.413 37.739 C 333.302 38.482, 332.569 36.384, 327.911 33.444 L 323.821 30.862 322.661 32.369 C 321.585 33.765, 309.231 37.564, 308.416 36.749 C 307.469 35.802, 313.280 29, 315.036 29 C 318.381 29, 317.210 26.612, 312.459 23.743 C 307.808 20.933, 306 20.389, 306 21.800 M 87.186 38.980 C 84.923 40.619, 82.332 43.392, 81.427 45.141 L 79.783 48.321 80.190 53.956 C 80.441 57.414, 81.352 60.630, 82.549 62.281 C 84.915 65.543, 91.579 69, 95.500 69 C 100.110 69, 106.883 65.134, 109.681 60.905 L 112.231 57.053 112.231 52.200 C 112.231 46.495, 110.268 42.245, 105.959 38.619 L 102.847 36 97.073 36 L 91.300 36 87.186 38.980 M 90.315 41.464 C 88.563 42.226, 86.376 44.306, 85.455 46.087 L 83.781 49.325 84.903 53.070 C 86.147 57.222, 91.630 62.618, 95.624 63.620 C 98.910 64.445, 104.351 61.921, 106.563 58.544 L 108.224 56.009 107.572 52.534 C 106.812 48.480, 102.962 43.549, 98.931 41.464 C 95.490 39.685, 94.405 39.685, 90.315 41.464 M 338.513 51.040 L 339.160 53.080 330.903 61.540 C 326.361 66.193, 321.825 70, 320.823 70 C 319.820 70, 319 70.352, 319 70.781 C 319 71.211, 321.691 74.226, 324.981 77.481 L 330.962 83.400 333.721 82.429 C 335.239 81.895, 336.642 80.621, 336.839 79.596 L 337.198 77.733 334.755 78.347 L 332.311 78.960 329.953 76.450 L 327.594 73.939 331.256 70.277 L 334.918 66.616 336.850 68.365 C 338.008 69.412, 338.579 70.893, 338.275 72.057 C 337.661 74.404, 338.798 74.530, 341.777 72.443 C 344.764 70.351, 344.573 68.886, 341 66.500 C 339.353 65.400, 338.004 64.075, 338.003 63.555 C 338.001 63.035, 339.206 61.351, 340.680 59.812 L 343.359 57.015 345.180 58.663 C 346.181 59.569, 347 61.365, 347 62.655 C 347 65.544, 349.071 65.685, 351.533 62.963 L 353.376 60.927 346.938 55.011 C 343.397 51.757, 339.907 49.073, 339.183 49.047 L 337.865 49 338.513 51.040 M 52.292 62.907 C 45.688 69.207, 43.630 73.184, 43.598 79.715 L 43.571 84.929 46.577 89.206 C 48.231 91.558, 51.364 94.518, 53.542 95.783 L 57.500 98.083 63.169 97.733 L 68.838 97.384 72.911 94.561 C 77.309 91.514, 83 83.778, 83 80.849 C 83 79.855, 80.975 77.175, 78.500 74.893 C 76.025 72.612, 74 69.903, 74 68.873 C 74 65.904, 71.771 66.710, 68.250 70.951 C 64.271 75.744, 64.148 77.099, 67.750 76.471 L 70.500 75.991 74.283 79.380 L 78.066 82.769 75.414 85.920 C 68.518 94.116, 58.588 93.990, 51.234 85.614 L 48 81.930 48 78.115 L 48 74.300 50.883 70.320 C 52.469 68.130, 55.128 65.775, 56.793 65.086 L 59.819 63.833 61.849 64.919 L 63.879 66.005 64.549 64.921 C 65.282 63.735, 60.295 58, 58.532 58 C 57.930 58, 55.122 60.208, 52.292 62.907 M 199 62.977 C 197.075 63.460, 191.618 64.279, 186.873 64.797 C 176.097 65.975, 168.772 69.211, 161.667 75.930 C 158.737 78.701, 155.027 83.563, 153.423 86.734 L 150.507 92.500 150.503 103.016 L 150.500 113.531 153.750 120.138 C 157.704 128.177, 163.898 134.121, 172.527 138.159 L 178.912 141.148 188.054 142.005 C 193.082 142.477, 197.354 143.021, 197.547 143.214 C 197.740 143.407, 197.440 145.369, 196.880 147.575 C 196.236 150.113, 195.061 151.937, 193.681 152.543 C 192.481 153.069, 191.356 154.512, 191.181 155.748 L 190.861 157.997 193.638 159.053 L 196.415 160.108 193.958 161.329 C 192.606 162.001, 191.357 163.547, 191.182 164.765 L 190.863 166.981 193.432 168.151 L 196 169.321 196 186.161 C 196 197.019, 195.635 203, 194.973 203 C 192.971 203, 173.021 190.775, 173.571 189.886 C 173.878 189.389, 173.845 188.086, 173.497 186.991 C 172.782 184.738, 168.600 184.236, 167.330 186.250 L 166.542 187.500 166.021 184.607 C 165.735 183.016, 164.742 181.237, 163.815 180.653 L 162.130 179.592 159.684 180.902 C 157.257 182.200, 151.540 181.682, 150.546 180.074 C 150.283 179.649, 151.617 176.069, 153.510 172.119 C 155.404 168.168, 157.460 162.020, 158.081 158.456 L 159.209 151.976 158.117 145.773 C 155.118 128.747, 143.416 116.872, 126.783 113.976 L 120.290 112.845 114.395 113.931 C 103.129 116.008, 92.836 122.752, 87.187 131.760 C 85.551 134.367, 81.983 139.100, 79.257 142.279 C 76.531 145.457, 73.702 149.957, 72.970 152.279 C 72.238 154.600, 69.808 160.550, 67.569 165.500 L 63.500 174.500 63.500 185 L 63.500 195.500 66.180 201.218 C 71.556 212.687, 82.010 220.783, 94.395 223.067 L 100.290 224.155 106.761 223.028 C 110.320 222.408, 115.242 220.956, 117.698 219.802 C 123.440 217.103, 132.139 209.146, 135.364 203.641 C 136.751 201.276, 138.575 198.767, 139.420 198.067 L 140.955 196.793 143.727 200.099 C 145.252 201.918, 146.372 203.811, 146.215 204.306 C 146.059 204.802, 146.202 206.061, 146.533 207.104 C 147.175 209.127, 151.410 209.764, 152.500 208 C 153.619 206.190, 154.580 206.955, 154.539 209.623 C 154.518 211.066, 155.286 212.750, 156.247 213.366 L 157.993 214.485 160.048 213.202 L 162.102 211.919 173.013 218.142 L 183.924 224.365 182.212 225.532 C 178.422 228.117, 127.766 257.095, 127.539 256.808 C 127.404 256.639, 125.408 253.238, 123.103 249.250 C 120.798 245.263, 118.763 242, 118.582 242 C 117.859 242, 109 247.201, 109 247.625 C 109 247.875, 109.874 249.793, 110.943 251.888 L 112.886 255.696 109.019 257.869 L 105.152 260.043 102.936 256.100 L 100.720 252.157 95.874 254.828 C 93.209 256.298, 91.022 257.905, 91.014 258.400 C 91.006 258.895, 92.800 262.422, 95 266.238 C 97.200 270.054, 98.985 273.474, 98.967 273.838 C 98.858 275.992, 94.851 279, 92.090 279 C 88.082 279, 85 282.103, 85 286.139 C 85 289.137, 89.989 298.664, 92.381 300.235 C 94.498 301.625, 99.681 301.010, 101.345 299.171 C 102.255 298.165, 103 296.875, 103 296.304 C 103 295.732, 105.138 294.836, 107.750 294.311 L 112.500 293.357 153.383 269.679 C 175.868 256.655, 194.656 246, 195.133 246 C 195.610 246, 196 265.958, 196 290.351 L 196 334.702 197.124 337.927 L 198.248 341.152 197.124 342.276 C 195.288 344.112, 195.800 349.800, 198 352 L 200 354 207.326 354 L 214.651 354 216.826 351.686 C 219.311 349.040, 219.636 345.252, 217.614 342.486 L 216.228 340.591 217.799 337.295 L 219.370 334 228.185 334 L 237 334 237 328 L 237 322 232.500 322 L 228 322 228 317.500 L 228 313 232.500 313 L 237 313 237 307 L 237 301 228 301 L 219 301 219 272.965 L 219 244.930 221.250 246.124 C 222.487 246.781, 241.609 257.782, 263.742 270.570 C 289.660 285.545, 305.411 294.063, 307.992 294.499 C 310.196 294.871, 312 295.586, 312 296.088 C 312 296.590, 312.900 297.900, 314 299 C 316.517 301.517, 322.134 301.655, 324.176 299.250 C 326.967 295.963, 331 288.147, 331 286.026 C 331 282.896, 326.627 279, 323.114 279 L 320.136 279 318.112 276.157 C 316.998 274.593, 316.457 272.905, 316.910 272.407 C 317.362 271.908, 319.380 268.509, 321.395 264.853 L 325.057 258.206 320.083 255.146 L 315.110 252.086 312.881 255.793 C 311.656 257.832, 310.563 259.631, 310.452 259.791 C 310.116 260.279, 303 255.847, 303.004 255.151 C 303.006 254.793, 303.930 252.987, 305.058 251.137 C 306.185 249.288, 306.971 247.666, 306.804 247.534 C 305.240 246.294, 296.839 241.843, 296.602 242.129 C 296.433 242.333, 294.406 245.766, 292.098 249.759 L 287.901 257.018 285.818 255.903 C 280.222 252.908, 233.393 225.698, 232.675 225.024 C 232.221 224.598, 236.700 221.467, 242.629 218.065 L 253.408 211.880 255.636 213.073 C 258.940 214.841, 261 213.596, 261 209.831 L 261 206.600 262.200 207.800 C 265.150 210.750, 270.348 208.045, 269.315 204.097 C 268.797 202.115, 274.780 196.078, 275.797 197.556 C 283.350 208.528, 285.535 211.298, 288.722 213.940 C 294.020 218.332, 301.483 221.795, 308.395 223.069 L 314.290 224.155 320.783 223.024 C 337.416 220.128, 349.118 208.253, 352.117 191.227 L 353.209 185.024 352.052 178.380 C 351.416 174.726, 349.624 169.208, 348.069 166.118 C 346.515 163.028, 344.437 157.932, 343.453 154.794 C 342.468 151.655, 339.939 146.930, 337.832 144.294 C 335.725 141.657, 332.539 137.491, 330.751 135.035 C 321.366 122.145, 312.724 116.055, 300.890 113.994 L 294.290 112.845 288.460 113.923 C 276.224 116.185, 266.233 123.718, 260.781 134.794 L 257.500 141.458 257.500 151.979 L 257.500 162.500 261.250 170.626 C 263.313 175.095, 265 179.218, 265 179.788 C 265 181.448, 257.477 182.315, 255.233 180.913 C 252.305 179.085, 250 180.430, 250 183.969 C 250 185.636, 249.550 187, 249 187 C 248.450 187, 248 186.520, 248 185.934 C 248 185.347, 246.765 185.010, 245.255 185.184 L 242.509 185.500 242.005 188.431 L 241.500 191.362 230.617 197.681 C 224.632 201.156, 219.569 204, 219.367 204 C 219.165 204, 219 196.155, 219 186.567 L 219 169.135 220.949 168.516 C 223.081 167.839, 224.519 164.649, 223.462 162.939 C 223.095 162.345, 221.829 161.464, 220.648 160.981 L 218.500 160.102 220.717 159.443 C 221.936 159.081, 223.211 157.911, 223.549 156.844 C 224.215 154.747, 222.507 152, 220.536 152 C 219.333 152, 216.437 144.230, 217.313 143.354 C 217.561 143.106, 221.973 142.468, 227.118 141.935 L 236.472 140.967 242.727 138.041 C 250.527 134.390, 257.745 127.280, 261.569 119.478 L 264.500 113.500 264.500 103.479 L 264.500 93.458 261.259 86.874 C 257.410 79.056, 250.178 71.886, 242.675 68.452 C 234.403 64.665, 206.311 61.143, 199 62.977 M 358.325 70.134 C 358.632 71.308, 357.772 75.785, 356.414 80.084 L 353.945 87.900 350.222 90.988 C 348.113 92.738, 345.742 93.884, 344.751 93.632 C 341.545 92.817, 341.837 94.965, 345.550 99.495 C 349.135 103.871, 351.658 104.648, 350.507 101.022 L 349.933 99.213 354.036 95.701 L 358.139 92.189 365.001 91.500 C 368.775 91.121, 373.243 91.114, 374.931 91.485 L 378 92.159 378 90.767 C 378 90.001, 376.695 88.124, 375.101 86.596 L 372.201 83.818 371.351 85.312 C 370.841 86.207, 368.182 87.093, 364.718 87.522 L 358.935 88.239 361.024 82.938 C 362.174 80.023, 363.786 77.146, 364.608 76.545 L 366.102 75.452 363.301 71.763 C 361.760 69.733, 359.885 68.056, 359.133 68.036 L 357.767 68 358.325 70.134 M 185.202 81.988 C 180.466 84.014, 176.017 88.324, 173.549 93.278 L 171 98.393 171.022 103.446 C 171.050 109.953, 173.648 115.563, 178.773 120.183 C 185.180 125.960, 191.955 127.232, 201.517 124.452 L 206.841 122.904 212.815 124.452 C 219.941 126.299, 222.999 126.380, 228.078 124.859 C 236.279 122.401, 243.975 112.310, 243.985 104 C 243.995 95.237, 238.783 86.971, 230.622 82.807 L 226.608 80.759 219.554 81.501 C 211.048 82.395, 204.954 82.424, 195 81.614 C 190.796 81.272, 186.490 81.436, 185.202 81.988 M 12.665 140.370 C 11.166 144.842, 9.953 149.063, 9.970 149.750 C 10.007 151.299, 11.239 151.361, 12.712 149.888 L 13.824 148.776 24.984 152.495 L 36.143 156.213 36.876 158.194 L 37.609 160.176 38.665 158.838 C 39.975 157.177, 44 145.203, 44 142.966 C 44 142.061, 42.891 140.816, 41.536 140.198 L 39.071 139.075 38.450 140.082 C 38.108 140.635, 38.336 141.700, 38.957 142.448 C 40.148 143.884, 39.427 148.618, 37.870 149.581 C 36.891 150.185, 30.045 148.257, 28.657 146.987 C 27.487 145.915, 29.747 142, 31.535 142 C 33.930 142, 33.200 139.412, 30.453 138.161 C 26.905 136.544, 26 136.702, 26 138.935 C 26 139.999, 25.568 142.007, 25.039 143.397 L 24.079 145.923 20.789 144.825 C 18.980 144.221, 17.146 143.412, 16.713 143.026 C 15.495 141.942, 17.761 137, 19.475 137 C 22.080 137, 21.149 134.247, 18.196 133.218 L 15.392 132.241 12.665 140.370 M 109 135.590 C 107.075 136.422, 103.801 138.757, 101.724 140.779 L 97.949 144.456 95.861 151.467 L 93.773 158.478 88.595 164.070 C 80.699 172.599, 79.095 180.428, 83.383 189.500 C 84.683 192.250, 87.041 195.714, 88.624 197.197 C 97.650 205.660, 113.167 204.670, 121.056 195.126 C 122.705 193.132, 124.981 188.394, 126.114 184.597 L 128.176 177.695 133.032 172.560 C 138.845 166.413, 140 163.692, 140 156.141 L 140 150.412 136.750 144.999 L 133.500 139.587 128.136 136.793 L 122.772 134 117.636 134.039 C 114.811 134.061, 110.925 134.759, 109 135.590 M 289 135.594 C 283.991 137.764, 280.102 141.750, 277.383 147.500 C 273.120 156.518, 274.665 164.131, 282.551 172.969 L 287.739 178.784 289.823 185.643 L 291.907 192.503 295.703 196.203 C 300.467 200.845, 305.562 203, 311.772 203 L 316.607 203 321.722 200.451 C 329.783 196.434, 334 189.588, 334 180.518 C 334 173.241, 332.860 170.696, 326.543 163.873 L 321.152 158.050 320.020 152.598 C 319.398 149.600, 317.537 145.280, 315.885 143 C 310.275 135.255, 297.748 131.805, 289 135.594 M 404 138.917 C 404 140.063, 403.847 141, 403.660 141 C 403.472 141, 397.344 143.036, 390.040 145.523 L 376.762 150.047 375.425 148.937 C 374.689 148.327, 373.650 148.098, 373.115 148.429 C 371.761 149.266, 375.892 161.208, 377.358 160.694 C 377.986 160.473, 378.382 159.612, 378.237 158.780 C 377.840 156.497, 379.401 155.679, 393.276 150.900 L 406.052 146.500 406.984 147.992 L 407.917 149.483 409 148.400 L 410.083 147.317 408.291 142.492 C 406.390 137.372, 404 135.381, 404 138.917 M 5.556 166.221 C 3.394 171.411, 2.724 178.262, 3.938 182.768 L 5.049 186.895 8.748 189.944 C 15.561 195.560, 23.984 195.253, 30.066 189.167 L 33.730 185.500 34.865 180.201 C 35.489 177.286, 36 173.585, 36 171.976 L 36 169.051 32.910 167.453 C 31.210 166.574, 29.098 166.132, 28.216 166.471 L 26.613 167.086 29.414 169.684 L 32.216 172.281 31.634 175.867 C 30.894 180.431, 28.271 183.989, 23.872 186.399 L 20.405 188.299 16.552 187.576 C 14.374 187.167, 11.461 185.614, 9.850 184.003 L 7 181.154 7.004 177.327 C 7.008 172.577, 10.239 167, 12.985 167 C 14.093 167, 15 166.536, 15 165.969 C 15 164.887, 14.279 164.558, 9.711 163.555 L 6.922 162.942 5.556 166.221 M 394.500 169.070 L 382.500 170.914 381.390 169.457 C 379.789 167.356, 379 167.659, 379 170.375 C 379 177.250, 381.980 182.009, 383.248 177.159 L 383.730 175.318 391.446 174.073 C 395.690 173.389, 399.322 172.989, 399.518 173.185 C 399.714 173.381, 396.500 177.807, 392.377 183.020 C 384.729 192.690, 381.461 197.794, 382.350 198.683 C 382.623 198.957, 388.759 198.374, 395.985 197.388 L 409.124 195.596 411.015 196.778 C 413.483 198.319, 413.879 197.438, 413.123 192.081 C 412.536 187.916, 410 184.966, 410 188.448 C 410 189.336, 409.438 190.278, 408.750 190.541 C 406.854 191.266, 392 193.763, 392 193.356 C 392 193.161, 396.050 187.874, 401 181.608 C 405.950 175.342, 410 169.492, 410 168.607 C 410 166.698, 409.911 166.701, 394.500 169.070 M 1.198 208.171 C 1.500 213.348, 3.311 215.744, 4.238 212.196 L 4.732 210.310 10.116 209.664 C 13.077 209.308, 17.010 209.013, 18.856 209.009 L 22.212 209 14.856 217.120 C 3.599 229.546, 1.659 232.062, 2.620 232.985 C 3.104 233.450, 9.538 233.384, 16.917 232.838 L 30.334 231.846 31.229 233.444 C 31.720 234.323, 32.545 234.781, 33.061 234.462 C 34.529 233.555, 34.162 226.596, 32.532 224.441 L 31.064 222.500 31.032 224.275 C 30.991 226.573, 28.079 227.598, 19.751 228.245 L 13.001 228.770 14.751 226.513 C 15.713 225.272, 19.987 220.319, 24.250 215.508 C 28.513 210.696, 32 206.096, 32 205.286 L 32 203.814 18.134 204.528 L 4.268 205.243 3.575 204.121 C 1.962 201.511, 0.913 203.297, 1.198 208.171 M 407 208.941 C 407 209.459, 407.450 210.160, 408 210.500 C 408.550 210.840, 409 212.910, 409 215.101 L 409 219.083 401.250 218.499 C 387.745 217.480, 385.211 216.992, 384.556 215.285 C 383.569 212.714, 382.310 215.011, 381.600 220.676 C 380.904 226.229, 382.146 228.464, 384.002 224.996 L 385.105 222.936 394.302 223.529 C 399.361 223.856, 404.512 224.328, 405.750 224.580 L 408 225.038 408 228.050 C 408 229.806, 407.374 231.303, 406.500 231.638 C 405.675 231.955, 405 232.841, 405 233.607 L 405 235 408.500 235 L 412 235 412.051 229.750 C 412.080 226.863, 412.474 221.350, 412.929 217.500 L 413.755 210.500 412.186 209.250 C 410.346 207.784, 407 207.584, 407 208.941 M 32 239.363 L 32 241.727 19.948 250.958 C 13.320 256.035, 8.069 260.709, 8.281 261.344 C 8.515 262.046, 14.501 263.140, 23.507 264.128 L 38.349 265.757 39.608 267.479 C 40.300 268.425, 41.269 268.952, 41.761 268.648 C 43.070 267.839, 40.790 259, 39.273 259 C 38.573 259, 38 259.450, 38 260 C 38 261.152, 32.070 261.332, 30.342 260.232 C 29.705 259.827, 28.878 257.867, 28.505 255.878 L 27.826 252.260 31.163 249.882 C 32.998 248.573, 34.950 247.493, 35.500 247.480 C 37.528 247.434, 35.064 237, 33.025 237 C 32.461 237, 32 238.064, 32 239.363 M 379.439 240.094 C 378.855 240.867, 377.610 244.820, 376.671 248.877 L 374.966 256.254 376.016 257.519 C 377.436 259.230, 380.857 260.040, 381.599 258.840 C 381.930 258.305, 381.508 257.334, 380.662 256.683 L 379.124 255.500 379.694 252.668 C 380.399 249.169, 381.908 248.535, 386.738 249.712 L 390.500 250.629 390.222 253.041 C 390.069 254.367, 389.281 255.823, 388.472 256.276 C 386.338 257.470, 386.655 258.522, 389.547 259.839 C 393.474 261.629, 394 261.300, 394 257.059 C 394 254.891, 394.442 252.845, 394.983 252.511 C 395.524 252.176, 397.549 252.200, 399.483 252.563 L 403 253.223 403 255.030 C 403 257.906, 401.901 260, 400.393 260 C 399.627 260, 399 260.434, 399 260.965 C 399 262.088, 402.271 264.002, 404.184 263.997 L 405.500 263.993 407.274 254.854 C 409.079 245.562, 408.868 243.092, 406.543 246.272 L 405.250 248.040 396.375 245.992 C 383.895 243.113, 381.169 242.114, 380.812 240.287 L 380.500 238.689 379.439 240.094 M 21.245 257.003 C 18.265 259.416, 18.412 260, 22 260 L 25 260 25 258.059 C 25 255.261, 23.809 254.926, 21.245 257.003 M 370.199 270.527 C 368.990 273.016, 368 275.491, 368 276.027 C 368 277.357, 370.745 277.264, 371.194 275.919 L 371.554 274.838 375.777 276.527 C 378.100 277.457, 379.993 278.506, 379.985 278.859 C 379.941 280.701, 377.979 281.973, 373.487 283.072 C 366.300 284.830, 363.250 286.617, 361.432 290.132 L 359.830 293.230 360.815 294.215 L 361.800 295.200 363.845 293.155 C 365.670 291.330, 374.505 288, 377.521 288 C 378.158 288, 379.193 289.128, 379.822 290.508 C 380.450 291.887, 382.577 293.785, 384.549 294.725 L 388.135 296.435 390.817 294.967 C 392.521 294.036, 394.854 290.765, 397.209 286.009 L 400.919 278.519 399.918 277.518 L 398.917 276.517 398.083 277.865 L 397.250 279.214 394.889 278.465 C 388.010 276.281, 374 268.966, 374 267.558 C 374 264.714, 372.426 265.943, 370.199 270.527 M 42.457 273.864 L 43.048 275.728 31.820 280.817 L 20.592 285.907 19.272 284.811 C 16.986 282.914, 16.649 284.791, 18.434 289.467 C 20.438 294.714, 21.919 296.025, 22.657 293.205 L 23.179 291.209 33.644 286.599 L 44.110 281.989 46.555 282.603 C 49.593 283.366, 49.634 282.359, 46.801 276.527 C 44.650 272.100, 41.232 270.004, 42.457 273.864 M 382.218 282.420 L 381.092 284.892 382.796 286.903 C 383.733 288.010, 385.699 289.198, 387.163 289.544 L 389.827 290.173 391.913 288.087 C 393.061 286.939, 394 285.611, 394 285.136 C 394 284.661, 391.865 283.423, 389.255 282.386 C 386.645 281.349, 384.247 280.376, 383.927 280.224 C 383.607 280.072, 382.838 281.061, 382.218 282.420 M 47.750 290.080 C 45.428 291.433, 45.523 293, 47.927 293 C 49.959 293, 54 297.366, 54 299.562 C 54 300.272, 49.634 303.585, 44.297 306.924 L 34.594 312.994 33.597 311.997 C 33.049 311.449, 32.240 311, 31.800 311 C 30.319 311, 30.983 313.264, 33.750 317.643 C 36.553 322.080, 38.488 322.825, 38.496 319.469 L 38.500 317.602 48.355 311.422 C 54.593 307.510, 58.905 305.424, 60.105 305.738 C 61.147 306.010, 62 305.788, 62 305.243 C 62 304.699, 59.937 300.821, 57.416 296.627 C 52.817 288.974, 51.352 287.982, 47.750 290.080 M 356.089 299.193 C 352.319 304.320, 352.221 305.412, 355.609 304.562 L 358.218 303.907 364.609 308.071 C 368.124 310.361, 371 312.580, 371 313.001 C 371 313.422, 368.188 314.078, 364.750 314.458 C 354.575 315.584, 341.498 318.424, 341.530 319.500 C 341.547 320.050, 346.590 324.100, 352.737 328.500 C 358.883 332.900, 363.820 337.128, 363.706 337.896 C 363.262 340.903, 365.826 339.861, 368.383 335.997 C 371.253 331.661, 371.130 329.277, 368.134 331.148 L 366.361 332.256 359.023 327.378 L 351.684 322.500 353.592 322.127 C 354.641 321.921, 361.345 320.796, 368.489 319.627 L 381.477 317.500 381.734 316 C 381.890 315.083, 377.817 311.564, 371.245 306.942 L 360.500 299.384 360.777 297.767 C 361.345 294.441, 359.076 295.132, 356.089 299.193 M 62.538 313.348 C 60.447 314.878, 61.267 317.219, 63.583 316.330 C 65.264 315.685, 70 319.593, 70 321.624 C 70 322.326, 66.191 326.108, 61.535 330.028 L 53.069 337.157 51.035 336.511 L 49 335.865 49.015 337.183 C 49.023 337.907, 50.520 340.262, 52.342 342.416 C 55.598 346.263, 58.194 346.690, 57.418 343.249 L 57.023 341.500 65.517 334.500 C 70.189 330.650, 75.134 327.358, 76.506 327.184 C 77.878 327.010, 79 326.648, 79 326.380 C 79 326.112, 76.474 322.767, 73.387 318.947 C 67.686 311.890, 65.837 310.936, 62.538 313.348 M 332.967 328.534 L 329.542 332.068 331.649 332.619 C 333.681 333.150, 336 336.743, 336 339.359 C 336 340.055, 334.631 341.636, 332.957 342.874 L 329.914 345.123 325.453 342.630 L 320.992 340.136 317.996 342.657 C 316.348 344.043, 315 345.821, 315 346.608 L 315 348.038 317.433 347.427 L 319.866 346.817 332.601 352.408 C 339.605 355.484, 345.936 358, 346.668 358 C 348.859 358, 348.251 355.564, 342.859 342.734 C 337.431 329.818, 337.345 329.504, 338.488 326.750 L 339.214 325 337.803 325 C 337.027 325, 334.851 326.590, 332.967 328.534 M 80 330.941 C 80 331.459, 80.450 332.160, 81 332.500 C 82.771 333.595, 82.103 336.475, 76.500 351.911 C 73.475 360.244, 71 367.498, 71 368.031 C 71 370.127, 74.560 368.686, 88.624 360.898 L 103.255 352.795 105.628 353.876 L 108 354.957 108 353.675 C 108 352.073, 101.830 346, 100.202 346 C 99.541 346, 99 346.837, 99 347.861 C 99 349.044, 97.375 350.584, 94.541 352.088 L 90.082 354.453 87.124 351.618 L 84.165 348.784 85.589 344.642 C 86.373 342.364, 87.566 339.432, 88.242 338.127 L 89.469 335.755 86.022 332.877 C 82.574 329.999, 80 329.171, 80 330.941 M 336.052 345.438 L 334.858 346.875 337.929 348.463 C 341.369 350.242, 341.475 350.136, 339.839 346.547 C 338.512 343.634, 337.737 343.407, 336.052 345.438 M 303.500 352.519 C 299.180 355.172, 298.174 357.682, 301.621 357.209 L 303.741 356.918 309.871 366.380 C 313.242 371.584, 316 376.091, 316 376.395 C 316 376.700, 314.749 377.596, 313.219 378.387 L 310.438 379.825 308.719 378.863 L 307 377.901 307 379.759 C 307 382.480, 309.472 385.437, 311.105 384.670 C 311.872 384.310, 316.165 381.649, 320.645 378.757 C 325.125 375.866, 329.553 373.047, 330.484 372.493 L 332.178 371.485 330.929 368.743 C 329.574 365.770, 327 365.015, 327 367.590 C 327 369.060, 323.334 372.891, 321.853 372.967 C 321.497 372.985, 318.431 368.718, 315.041 363.483 L 308.876 353.967 309.505 351.983 L 310.135 350 308.817 350.031 C 308.093 350.048, 305.700 351.168, 303.500 352.519 M 81.093 356.164 C 79.457 360.857, 79.687 361.117, 83.499 358.868 C 87.110 356.738, 87.222 355.724, 84.037 354.020 L 82.186 353.029 81.093 356.164 M 280.750 365.068 C 276.633 367.241, 275.865 369, 279.031 369 L 281.062 369 286.075 379.250 C 289.228 385.694, 290.894 390.280, 290.563 391.602 C 289.756 394.824, 290.817 395.063, 295.603 392.737 C 299.931 390.635, 301.503 388, 298.430 388 C 296.309 388, 286.667 367.626, 287.518 364.943 L 288.135 363 286.317 363.044 C 285.318 363.069, 282.813 363.979, 280.750 365.068 M 142.604 372.155 C 141.053 374.370, 140.461 377, 141.514 377 C 141.796 377, 142.853 376.484, 143.863 375.854 C 145.651 374.737, 149.251 375.164, 151.729 376.787 L 152.958 377.592 149.257 388.796 L 145.555 400 143.694 400 C 138.380 400, 146.359 404.751, 151.964 404.924 L 154.429 405 152.818 403.389 L 151.207 401.778 154.495 392.139 C 158.900 379.229, 159.006 379, 160.607 379 C 161.373 379, 162 378.385, 162 377.634 C 162 376.472, 158.682 375.005, 145.354 370.273 C 144.723 370.049, 143.486 370.896, 142.604 372.155 M 256.365 373.922 C 247.024 376.241, 241.739 385.106, 244.102 394.492 L 245.238 399.002 248.598 401.951 C 256.056 408.500, 267.819 406.571, 274.372 397.725 L 276.429 394.949 276.424 389.725 C 276.419 383.613, 273.972 378.768, 269.500 376.015 C 265.797 373.735, 260.510 372.893, 256.365 373.922 M 166 378.965 C 166 379.495, 166.840 380.379, 167.868 380.929 L 169.735 381.929 172.417 392.714 C 176.795 410.320, 177.019 411, 178.438 411 C 179.186 411, 183.039 405.150, 187 398 L 194.202 385 196.101 385 C 197.145 385, 198 384.381, 198 383.625 C 198 382.309, 193.916 381, 189.808 381 L 187.865 381 188.484 382.950 C 188.825 384.023, 188.371 386.316, 187.476 388.047 L 185.848 391.194 182.182 390.506 C 180.165 390.128, 178.187 389.616, 177.787 389.368 C 177.386 389.120, 176.767 386.725, 176.412 384.045 L 175.765 379.172 173.633 378.600 C 170.279 377.700, 166 377.904, 166 378.965 M 251.923 380.923 L 249 383.846 249.022 387.173 C 249.072 394.785, 254.901 402, 261 402 C 266.254 402, 271.032 397.070, 270.978 391.703 C 270.944 388.310, 267.482 381.451, 264.886 379.633 C 263.604 378.735, 260.820 378, 258.701 378 L 254.846 378 251.923 380.923 M 224.750 380.689 C 222.459 381.288, 222.514 382.640, 224.854 383.252 L 226.708 383.736 227.777 392.112 C 228.365 396.718, 228.685 400.648, 228.488 400.845 C 228.292 401.042, 225.964 399.210, 223.315 396.776 C 216.081 390.125, 206.013 382, 205.007 382 C 203.375 382, 203.320 383.422, 204.437 396.827 L 205.547 410.154 204.133 410.945 C 201.444 412.450, 203.893 413.604, 208.607 413.053 C 213.196 412.517, 216.179 410, 212.226 410 L 210.286 410 209.376 401.085 L 208.466 392.170 209.483 392.758 C 210.042 393.081, 213.875 396.322, 218 399.961 C 229.672 410.256, 232.226 412.174, 233.096 411.304 C 233.541 410.859, 233.399 404.447, 232.780 397.055 L 231.656 383.615 232.828 383.224 C 233.473 383.009, 234 382.196, 234 381.417 L 234 380 230.250 380.116 C 228.188 380.180, 225.713 380.438, 224.750 380.689 M 179.014 395.250 C 179.021 395.938, 179.313 397.568, 179.663 398.873 L 180.298 401.246 181.613 398.873 C 183.488 395.492, 183.300 394, 181 394 C 179.900 394, 179.006 394.563, 179.014 395.250\" fill=\"#946F5B\"/></svg>","color":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 836 194\" preserveAspectRatio=\"none\"><path fill-rule=\"evenodd\" d=\"M0 0H31V122H0Z M73 162H128V194H73Z M96 0H128V156H96Z\" fill=\"#9C2233\"/><path fill-rule=\"evenodd\" d=\"M36 0H91V33H36Z M36 38H68V194H36Z M133 38H165V194H133Z\" fill=\"#B4B4B5\"/><path fill-rule=\"evenodd\" d=\"M 440.805 5.750 L 440.500 10.500 412.713 10.766 L 384.925 11.032 385.213 20.266 L 385.500 29.500 392.250 29.796 L 399 30.091 399 73.091 L 399 116.091 396.545 118.545 C 395.195 119.895, 392.945 121, 391.545 121 L 389 121 389 129.500 L 389 138 398.184 138 L 407.369 138 411.711 135.898 C 414.100 134.741, 417.160 132.345, 418.512 130.573 L 420.970 127.350 421.235 96.925 L 421.500 66.500 456 66.500 L 490.500 66.500 490.767 91.784 C 490.939 108.080, 490.660 117.766, 489.982 119.034 L 488.930 121 477.465 121 L 466 121 466 129.579 L 466 138.159 484.250 137.829 L 502.500 137.500 506.038 135.299 C 507.984 134.089, 510.588 131.298, 511.825 129.097 L 514.074 125.096 513.787 90.066 L 513.500 55.036 510.412 51.949 C 508.714 50.252, 505.564 48.454, 503.412 47.955 C 501.260 47.456, 482.063 47.037, 460.750 47.024 L 422 47 422 38.500 L 422 30 462.250 29.994 C 484.387 29.991, 506.212 29.699, 510.750 29.346 L 519 28.704 519 19.868 L 519 11.032 491.750 10.766 L 464.500 10.500 464.195 5.750 L 463.890 1 452.500 1 L 441.110 1 440.805 5.750  M 564 17 L 564 33 561.027 33 L 558.053 33 557.777 18.250 L 557.500 3.500 551.250 3.202 L 545 2.905 545 23.952 L 545 45 547 47 L 549 49 556.525 49 L 564.051 49 563.775 64.565 L 563.500 80.131 553.250 84.143 L 543 88.156 543 98.063 L 543 107.971 552.750 104.486 C 558.112 102.569, 562.837 101, 563.250 101 C 563.663 101, 564 109.325, 564 119.500 L 564 138 574.500 138 L 585 138 585 115.051 L 585 92.102 590.500 90.368 L 596 88.635 596 78.817 C 596 72.735, 595.607 69, 594.968 69 C 594.400 69, 592.320 69.675, 590.346 70.500 C 588.371 71.325, 586.361 72, 585.878 72 C 585.395 72, 585 67.050, 585 61 L 585 50 590 50 L 595 50 595 41.500 L 595 33 590 33 L 585 33 585 17 L 585 1 574.500 1 L 564 1 564 17  M 603.761 5.750 L 601.635 10.500 601.195 19.250 L 600.755 28 624.128 28.100 C 636.982 28.155, 648.594 28.505, 649.932 28.879 L 652.364 29.558 626.682 46.410 L 601 63.261 601 75.190 L 601 87.118 602.250 86.379 C 602.938 85.973, 615.046 77.846, 629.157 68.320 C 643.269 58.794, 655.081 51, 655.407 51 C 655.733 51, 656 54.525, 656 58.832 L 656 66.665 628.519 87.582 L 601.038 108.500 601.019 119.812 L 601 131.124 605.250 128.053 C 607.587 126.363, 619.625 117.173, 632 107.630 L 654.500 90.278 654.777 105.883 L 655.053 121.488 653.303 122.768 C 652.340 123.472, 649.853 124.320, 647.776 124.652 L 644 125.256 644 131.762 L 644 138.267 653.750 137.764 C 664.618 137.204, 670.931 135.174, 674.019 131.249 L 676 128.730 676 75.751 L 676 22.772 673.882 19.004 C 672.717 16.931, 670.069 14.283, 667.996 13.118 L 664.228 11 644.162 11 L 624.096 11 625.537 6.250 C 626.330 3.638, 626.983 1.387, 626.989 1.250 C 626.995 1.113, 622.250 1, 616.444 1 L 605.888 1 603.761 5.750  M 259 18.500 L 259 35 243.500 35 L 228 35 228 44.500 L 228 54 243.653 54 L 259.307 54 258.591 85.223 C 258.145 104.678, 257.475 116.927, 256.815 117.723 L 255.755 119 244.128 119.015 C 237.732 119.024, 231.918 119.400, 231.207 119.851 L 229.914 120.671 230.207 129.086 L 230.500 137.500 251 137.500 L 271.500 137.500 274.559 136.208 C 276.242 135.497, 278.492 133.472, 279.559 131.708 L 281.500 128.500 281.779 65.250 L 282.057 2 270.529 2 L 259 2 259 18.500  M 309 66.277 L 309 130.555 310.631 132.883 C 311.528 134.164, 313.763 135.839, 315.599 136.606 L 318.936 138 340.968 138 L 363 138 363 129 L 363 120 348.700 120 L 334.400 120 333.200 118.800 L 332 117.600 332 85.300 L 332 53 347 53 L 362 53 362 44 C 362 39.050, 362.113 34.663, 362.250 34.250 C 362.387 33.837, 355.750 33.275, 347.500 33 L 332.500 32.500 332.224 17.250 L 331.948 2 320.474 2 L 309 2 309 66.277  M 734.761 43.613 L 734.500 85.226 732.193 83.358 L 729.886 81.489 726.008 53.995 C 723.874 38.873, 721.987 25.176, 721.814 23.558 L 721.500 20.616 718 19.703 C 714.417 18.768, 701.421 19.246, 700.313 20.353 C 699.521 21.146, 708.511 82.500, 710.635 90.797 L 712.247 97.094 715.129 99.976 L 718.011 102.858 723.256 103.375 C 726.140 103.659, 729.850 103.803, 731.500 103.696 L 734.500 103.500 734.796 110.250 L 735.091 117 717.046 117 L 699 117 699 126.500 L 699 136 762.550 136 L 826.099 136 828.989 134.506 C 833.486 132.180, 835 129.236, 835 122.817 L 835 117.080 817.398 117.184 L 799.796 117.288 798.913 115.894 C 797.636 113.877, 797.799 105.242, 799.129 104.420 C 799.751 104.036, 803.177 103.593, 806.743 103.435 C 814.402 103.096, 818.333 101.666, 820.438 98.454 C 822.929 94.653, 835.989 21.656, 834.454 20.120 C 833.662 19.329, 816.364 19.302, 815.575 20.092 C 815.250 20.417, 814.522 24.467, 813.957 29.092 C 812.617 40.073, 805.198 76.575, 803.457 80.750 C 802.712 82.537, 801.404 84, 800.551 84 L 799 84 799 43 L 799 2 788 2 L 777 2 777 59.500 L 777 117 766.500 117 L 756 117 756 59.500 L 756 2 745.511 2 L 735.022 2 734.761 43.613  M 288.132 154.220 C 283.311 155.847, 278.405 160.877, 277.118 165.512 C 275.465 171.467, 275.806 178.976, 277.943 183.684 C 282.868 194.531, 300.771 197.408, 310.452 188.908 C 314.627 185.242, 316.345 180.448, 316.362 172.413 L 316.375 166.327 314.390 162.927 C 313.298 161.058, 310.567 158.236, 308.321 156.658 L 304.239 153.789 297.869 153.436 C 294.366 153.242, 289.984 153.595, 288.132 154.220  M 585.256 154.117 C 580.489 155.494, 575.493 160.986, 574.147 166.329 C 569.986 182.855, 578.055 194, 594.181 194 C 596.867 194, 600.512 193.380, 602.282 192.623 C 606.174 190.958, 610.489 186.516, 611.936 182.685 C 613.507 178.527, 613.260 166.403, 611.536 163.069 C 607.317 154.910, 595.935 151.033, 585.256 154.117  M 229 173.450 L 229 193 234.465 193 L 239.930 193 240.215 182.750 L 240.500 172.500 246.251 181 C 249.415 185.675, 252.614 190.287, 253.362 191.250 L 254.720 193 260.360 193 L 266 193 266 173.500 L 266 154 260.500 154 L 255 154 255 162.941 C 255 167.859, 254.579 172.142, 254.065 172.460 C 253.551 172.777, 250.289 168.866, 246.815 163.769 L 240.500 154.500 234.750 154.200 L 229 153.900 229 173.450  M 327 173.426 L 327 193 333 193 L 339 193 339 185.500 L 339 178 340.449 178 C 342.153 178, 345.898 182.762, 348.906 188.750 L 351.041 193 358.116 193 L 365.191 193 361.985 187.250 C 360.222 184.088, 357.625 180.267, 356.213 178.760 C 353.426 175.786, 353.419 175.834, 356.835 174.055 C 359.414 172.712, 362 167.451, 362 163.548 C 362 162.164, 360.688 159.562, 359.085 157.766 L 356.169 154.500 341.585 154.176 L 327 153.852 327 173.426  M 369 159 L 369 164 375 164 L 381 164 381 178.500 L 381 193 387 193 L 393 193 393 178.548 L 393 164.095 399.250 163.798 L 405.500 163.500 405.805 158.750 L 406.110 154 387.555 154 L 369 154 369 159  M 415 173.500 L 415 193 421 193 L 427 193 427 185.500 L 427 178 432.893 178 L 438.786 178 439.393 179.582 C 439.727 180.452, 440 183.827, 440 187.082 L 440 193 446 193 L 452 193 452 173.500 L 452 154 446 154 L 440 154 439.986 158.750 C 439.979 161.363, 439.701 164.512, 439.370 165.750 L 438.767 168 432.883 168 L 427 168 427 161 L 427 154 421 154 L 415 154 415 173.500  M 487 173.500 L 487 193 493 193 L 499 193 499 186 L 499 179 503.250 178.994 C 513.327 178.981, 518.896 175.196, 519.703 167.812 C 520.323 162.133, 518.786 158.450, 514.775 156.004 L 511.500 154.007 499.250 154.004 L 487 154 487 173.500  M 530 173.500 L 530 193 535.960 193 L 541.919 193 542.210 184.807 L 542.500 176.613 546.042 179.728 C 547.990 181.441, 550.655 185.128, 551.963 187.921 L 554.342 193 561.120 193 L 567.898 193 566.485 189.618 C 564.145 184.019, 560.886 179.009, 558.886 177.939 C 556.296 176.553, 556.516 175.703, 559.847 174.228 C 566.980 171.071, 566.730 158.998, 559.460 155.548 L 556.198 154 543.099 154 L 530 154 530 173.500  M 623 173.500 L 623 193 629 193 L 635 193 635 186.134 L 635 179.269 641.811 178.781 C 652.334 178.028, 656 174.568, 656 165.387 C 656 159.587, 654.656 157.172, 650.452 155.415 L 647.064 154 635.032 154 L 623 154 623 173.500  M 666 173.500 L 666 193 682.500 193 L 699 193 699 188.500 L 699 184 689 184 L 679 184 679 180.500 L 679 177 688 177 L 697 177 697 173.038 L 697 169.075 687.750 168.788 L 678.500 168.500 678.197 165.889 L 677.894 163.279 681.697 162.650 C 683.789 162.305, 688.313 162.017, 691.750 162.011 L 698 162 698 158 L 698 154 682 154 L 666 154 666 173.500  M 709 173.426 L 709 193 715 193 L 721 193 721 185.559 C 721 181.466, 721.397 177.873, 721.882 177.573 C 723.587 176.519, 727.551 180.830, 730.445 186.885 L 733.368 193 740.184 193 C 743.933 193, 747 192.760, 747 192.467 C 747 190.930, 741.429 181.112, 739.143 178.618 L 736.500 175.737 737.943 175.221 C 738.737 174.937, 740.447 173.644, 741.743 172.348 L 744.100 169.991 743.800 164.348 L 743.500 158.704 740.681 156.602 L 737.861 154.500 723.431 154.176 L 709 153.852 709 173.426  M 751.589 156.500 C 751.244 157.875, 751.244 160.125, 751.589 161.500 L 752.217 164 758.108 164 L 764 164 764 178.500 L 764 193 770 193 L 776 193 776 178.500 L 776 164 782 164 L 788 164 788 159 L 788 154 770.108 154 L 752.217 154 751.589 156.500  M 794 154.475 C 794 154.735, 797.150 159.728, 801 165.570 L 808 176.191 808 184.595 L 808 193 814.500 193 L 821 193 821 184.583 L 821 176.166 828 165.859 C 831.850 160.190, 835 155.202, 835 154.776 C 835 154.349, 832.095 154, 828.545 154 L 822.089 154 818.774 159.674 C 816.950 162.794, 815.018 165.488, 814.479 165.661 C 813.941 165.833, 812.020 163.280, 810.211 159.987 L 806.922 154 800.461 154 C 796.907 154, 794 154.214, 794 154.475  M 339 166 L 339 170 341.435 170 C 342.774 170, 345.024 169.561, 346.435 169.025 L 349 168.050 349 165.632 C 349 162.899, 347.370 162, 342.418 162 L 339 162 339 166  M 499 166.500 L 499 171 501.277 171 C 504.386 171, 508 168.300, 508 165.978 C 508 163.739, 505.187 162, 501.566 162 L 499 162 499 166.500  M 542 166.130 L 542 170.260 546.624 169.739 C 550.720 169.277, 552.938 167.911, 552.985 165.821 C 553.027 163.935, 549.453 162, 545.929 162 L 542 162 542 166.130  M 635.667 162.667 C 635.300 163.033, 635 165.058, 635 167.167 L 635 171 636.935 171 C 637.999 171, 640.024 170.561, 641.435 170.025 L 644 169.050 644 166.725 C 644 165.446, 643.460 163.860, 642.800 163.200 C 641.517 161.917, 636.772 161.562, 635.667 162.667  M 721.667 162.667 C 721.300 163.033, 721 164.622, 721 166.198 C 721 169.695, 722.960 170.611, 727.850 169.399 C 734.302 167.800, 732.886 162, 726.044 162 C 724.003 162, 722.033 162.300, 721.667 162.667  M 290.371 165.557 C 288.169 168.917, 287.550 176.808, 289.237 180 C 289.964 181.375, 291.816 183.103, 293.354 183.840 L 296.149 185.181 299.159 183.934 C 302.725 182.457, 304 179.595, 304 173.070 L 304 168.270 301.927 165.635 L 299.855 163 295.950 163 L 292.046 163 290.371 165.557  M 588.881 164.007 C 584.255 166.710, 584.042 178.133, 588.535 182.626 C 591.692 185.783, 594.534 185.620, 598.077 182.077 L 601 179.154 601 173.531 L 601 167.909 598.545 165.455 C 596.001 162.910, 591.828 162.285, 588.881 164.007\" fill=\"#221F1F\"/></svg>","paper":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1269 1772\" preserveAspectRatio=\"none\"><g transform=\"translate(59 44) scale(0.245)\"><path fill-rule=\"evenodd\" d=\"M0 0H31V122H0Z M36 0H91V33H36Z M36 38H68V194H36Z M73 162H128V194H73Z M96 0H128V156H96Z M133 38H165V194H133Z\" fill=\"#946F5B\"/><path fill-rule=\"evenodd\" d=\"M 440.805 5.750 L 440.500 10.500 412.713 10.766 L 384.925 11.032 385.213 20.266 L 385.500 29.500 392.250 29.796 L 399 30.091 399 73.091 L 399 116.091 396.545 118.545 C 395.195 119.895, 392.945 121, 391.545 121 L 389 121 389 129.500 L 389 138 398.184 138 L 407.369 138 411.711 135.898 C 414.100 134.741, 417.160 132.345, 418.512 130.573 L 420.970 127.350 421.235 96.925 L 421.500 66.500 456 66.500 L 490.500 66.500 490.767 91.784 C 490.939 108.080, 490.660 117.766, 489.982 119.034 L 488.930 121 477.465 121 L 466 121 466 129.579 L 466 138.159 484.250 137.829 L 502.500 137.500 506.038 135.299 C 507.984 134.089, 510.588 131.298, 511.825 129.097 L 514.074 125.096 513.787 90.066 L 513.500 55.036 510.412 51.949 C 508.714 50.252, 505.564 48.454, 503.412 47.955 C 501.260 47.456, 482.063 47.037, 460.750 47.024 L 422 47 422 38.500 L 422 30 462.250 29.994 C 484.387 29.991, 506.212 29.699, 510.750 29.346 L 519 28.704 519 19.868 L 519 11.032 491.750 10.766 L 464.500 10.500 464.195 5.750 L 463.890 1 452.500 1 L 441.110 1 440.805 5.750  M 564 17 L 564 33 561.027 33 L 558.053 33 557.777 18.250 L 557.500 3.500 551.250 3.202 L 545 2.905 545 23.952 L 545 45 547 47 L 549 49 556.525 49 L 564.051 49 563.775 64.565 L 563.500 80.131 553.250 84.143 L 543 88.156 543 98.063 L 543 107.971 552.750 104.486 C 558.112 102.569, 562.837 101, 563.250 101 C 563.663 101, 564 109.325, 564 119.500 L 564 138 574.500 138 L 585 138 585 115.051 L 585 92.102 590.500 90.368 L 596 88.635 596 78.817 C 596 72.735, 595.607 69, 594.968 69 C 594.400 69, 592.320 69.675, 590.346 70.500 C 588.371 71.325, 586.361 72, 585.878 72 C 585.395 72, 585 67.050, 585 61 L 585 50 590 50 L 595 50 595 41.500 L 595 33 590 33 L 585 33 585 17 L 585 1 574.500 1 L 564 1 564 17  M 603.761 5.750 L 601.635 10.500 601.195 19.250 L 600.755 28 624.128 28.100 C 636.982 28.155, 648.594 28.505, 649.932 28.879 L 652.364 29.558 626.682 46.410 L 601 63.261 601 75.190 L 601 87.118 602.250 86.379 C 602.938 85.973, 615.046 77.846, 629.157 68.320 C 643.269 58.794, 655.081 51, 655.407 51 C 655.733 51, 656 54.525, 656 58.832 L 656 66.665 628.519 87.582 L 601.038 108.500 601.019 119.812 L 601 131.124 605.250 128.053 C 607.587 126.363, 619.625 117.173, 632 107.630 L 654.500 90.278 654.777 105.883 L 655.053 121.488 653.303 122.768 C 652.340 123.472, 649.853 124.320, 647.776 124.652 L 644 125.256 644 131.762 L 644 138.267 653.750 137.764 C 664.618 137.204, 670.931 135.174, 674.019 131.249 L 676 128.730 676 75.751 L 676 22.772 673.882 19.004 C 672.717 16.931, 670.069 14.283, 667.996 13.118 L 664.228 11 644.162 11 L 624.096 11 625.537 6.250 C 626.330 3.638, 626.983 1.387, 626.989 1.250 C 626.995 1.113, 622.250 1, 616.444 1 L 605.888 1 603.761 5.750  M 259 18.500 L 259 35 243.500 35 L 228 35 228 44.500 L 228 54 243.653 54 L 259.307 54 258.591 85.223 C 258.145 104.678, 257.475 116.927, 256.815 117.723 L 255.755 119 244.128 119.015 C 237.732 119.024, 231.918 119.400, 231.207 119.851 L 229.914 120.671 230.207 129.086 L 230.500 137.500 251 137.500 L 271.500 137.500 274.559 136.208 C 276.242 135.497, 278.492 133.472, 279.559 131.708 L 281.500 128.500 281.779 65.250 L 282.057 2 270.529 2 L 259 2 259 18.500  M 309 66.277 L 309 130.555 310.631 132.883 C 311.528 134.164, 313.763 135.839, 315.599 136.606 L 318.936 138 340.968 138 L 363 138 363 129 L 363 120 348.700 120 L 334.400 120 333.200 118.800 L 332 117.600 332 85.300 L 332 53 347 53 L 362 53 362 44 C 362 39.050, 362.113 34.663, 362.250 34.250 C 362.387 33.837, 355.750 33.275, 347.500 33 L 332.500 32.500 332.224 17.250 L 331.948 2 320.474 2 L 309 2 309 66.277  M 734.761 43.613 L 734.500 85.226 732.193 83.358 L 729.886 81.489 726.008 53.995 C 723.874 38.873, 721.987 25.176, 721.814 23.558 L 721.500 20.616 718 19.703 C 714.417 18.768, 701.421 19.246, 700.313 20.353 C 699.521 21.146, 708.511 82.500, 710.635 90.797 L 712.247 97.094 715.129 99.976 L 718.011 102.858 723.256 103.375 C 726.140 103.659, 729.850 103.803, 731.500 103.696 L 734.500 103.500 734.796 110.250 L 735.091 117 717.046 117 L 699 117 699 126.500 L 699 136 762.550 136 L 826.099 136 828.989 134.506 C 833.486 132.180, 835 129.236, 835 122.817 L 835 117.080 817.398 117.184 L 799.796 117.288 798.913 115.894 C 797.636 113.877, 797.799 105.242, 799.129 104.420 C 799.751 104.036, 803.177 103.593, 806.743 103.435 C 814.402 103.096, 818.333 101.666, 820.438 98.454 C 822.929 94.653, 835.989 21.656, 834.454 20.120 C 833.662 19.329, 816.364 19.302, 815.575 20.092 C 815.250 20.417, 814.522 24.467, 813.957 29.092 C 812.617 40.073, 805.198 76.575, 803.457 80.750 C 802.712 82.537, 801.404 84, 800.551 84 L 799 84 799 43 L 799 2 788 2 L 777 2 777 59.500 L 777 117 766.500 117 L 756 117 756 59.500 L 756 2 745.511 2 L 735.022 2 734.761 43.613  M 288.132 154.220 C 283.311 155.847, 278.405 160.877, 277.118 165.512 C 275.465 171.467, 275.806 178.976, 277.943 183.684 C 282.868 194.531, 300.771 197.408, 310.452 188.908 C 314.627 185.242, 316.345 180.448, 316.362 172.413 L 316.375 166.327 314.390 162.927 C 313.298 161.058, 310.567 158.236, 308.321 156.658 L 304.239 153.789 297.869 153.436 C 294.366 153.242, 289.984 153.595, 288.132 154.220  M 585.256 154.117 C 580.489 155.494, 575.493 160.986, 574.147 166.329 C 569.986 182.855, 578.055 194, 594.181 194 C 596.867 194, 600.512 193.380, 602.282 192.623 C 606.174 190.958, 610.489 186.516, 611.936 182.685 C 613.507 178.527, 613.260 166.403, 611.536 163.069 C 607.317 154.910, 595.935 151.033, 585.256 154.117  M 229 173.450 L 229 193 234.465 193 L 239.930 193 240.215 182.750 L 240.500 172.500 246.251 181 C 249.415 185.675, 252.614 190.287, 253.362 191.250 L 254.720 193 260.360 193 L 266 193 266 173.500 L 266 154 260.500 154 L 255 154 255 162.941 C 255 167.859, 254.579 172.142, 254.065 172.460 C 253.551 172.777, 250.289 168.866, 246.815 163.769 L 240.500 154.500 234.750 154.200 L 229 153.900 229 173.450  M 327 173.426 L 327 193 333 193 L 339 193 339 185.500 L 339 178 340.449 178 C 342.153 178, 345.898 182.762, 348.906 188.750 L 351.041 193 358.116 193 L 365.191 193 361.985 187.250 C 360.222 184.088, 357.625 180.267, 356.213 178.760 C 353.426 175.786, 353.419 175.834, 356.835 174.055 C 359.414 172.712, 362 167.451, 362 163.548 C 362 162.164, 360.688 159.562, 359.085 157.766 L 356.169 154.500 341.585 154.176 L 327 153.852 327 173.426  M 369 159 L 369 164 375 164 L 381 164 381 178.500 L 381 193 387 193 L 393 193 393 178.548 L 393 164.095 399.250 163.798 L 405.500 163.500 405.805 158.750 L 406.110 154 387.555 154 L 369 154 369 159  M 415 173.500 L 415 193 421 193 L 427 193 427 185.500 L 427 178 432.893 178 L 438.786 178 439.393 179.582 C 439.727 180.452, 440 183.827, 440 187.082 L 440 193 446 193 L 452 193 452 173.500 L 452 154 446 154 L 440 154 439.986 158.750 C 439.979 161.363, 439.701 164.512, 439.370 165.750 L 438.767 168 432.883 168 L 427 168 427 161 L 427 154 421 154 L 415 154 415 173.500  M 487 173.500 L 487 193 493 193 L 499 193 499 186 L 499 179 503.250 178.994 C 513.327 178.981, 518.896 175.196, 519.703 167.812 C 520.323 162.133, 518.786 158.450, 514.775 156.004 L 511.500 154.007 499.250 154.004 L 487 154 487 173.500  M 530 173.500 L 530 193 535.960 193 L 541.919 193 542.210 184.807 L 542.500 176.613 546.042 179.728 C 547.990 181.441, 550.655 185.128, 551.963 187.921 L 554.342 193 561.120 193 L 567.898 193 566.485 189.618 C 564.145 184.019, 560.886 179.009, 558.886 177.939 C 556.296 176.553, 556.516 175.703, 559.847 174.228 C 566.980 171.071, 566.730 158.998, 559.460 155.548 L 556.198 154 543.099 154 L 530 154 530 173.500  M 623 173.500 L 623 193 629 193 L 635 193 635 186.134 L 635 179.269 641.811 178.781 C 652.334 178.028, 656 174.568, 656 165.387 C 656 159.587, 654.656 157.172, 650.452 155.415 L 647.064 154 635.032 154 L 623 154 623 173.500  M 666 173.500 L 666 193 682.500 193 L 699 193 699 188.500 L 699 184 689 184 L 679 184 679 180.500 L 679 177 688 177 L 697 177 697 173.038 L 697 169.075 687.750 168.788 L 678.500 168.500 678.197 165.889 L 677.894 163.279 681.697 162.650 C 683.789 162.305, 688.313 162.017, 691.750 162.011 L 698 162 698 158 L 698 154 682 154 L 666 154 666 173.500  M 709 173.426 L 709 193 715 193 L 721 193 721 185.559 C 721 181.466, 721.397 177.873, 721.882 177.573 C 723.587 176.519, 727.551 180.830, 730.445 186.885 L 733.368 193 740.184 193 C 743.933 193, 747 192.760, 747 192.467 C 747 190.930, 741.429 181.112, 739.143 178.618 L 736.500 175.737 737.943 175.221 C 738.737 174.937, 740.447 173.644, 741.743 172.348 L 744.100 169.991 743.800 164.348 L 743.500 158.704 740.681 156.602 L 737.861 154.500 723.431 154.176 L 709 153.852 709 173.426  M 751.589 156.500 C 751.244 157.875, 751.244 160.125, 751.589 161.500 L 752.217 164 758.108 164 L 764 164 764 178.500 L 764 193 770 193 L 776 193 776 178.500 L 776 164 782 164 L 788 164 788 159 L 788 154 770.108 154 L 752.217 154 751.589 156.500  M 794 154.475 C 794 154.735, 797.150 159.728, 801 165.570 L 808 176.191 808 184.595 L 808 193 814.500 193 L 821 193 821 184.583 L 821 176.166 828 165.859 C 831.850 160.190, 835 155.202, 835 154.776 C 835 154.349, 832.095 154, 828.545 154 L 822.089 154 818.774 159.674 C 816.950 162.794, 815.018 165.488, 814.479 165.661 C 813.941 165.833, 812.020 163.280, 810.211 159.987 L 806.922 154 800.461 154 C 796.907 154, 794 154.214, 794 154.475  M 339 166 L 339 170 341.435 170 C 342.774 170, 345.024 169.561, 346.435 169.025 L 349 168.050 349 165.632 C 349 162.899, 347.370 162, 342.418 162 L 339 162 339 166  M 499 166.500 L 499 171 501.277 171 C 504.386 171, 508 168.300, 508 165.978 C 508 163.739, 505.187 162, 501.566 162 L 499 162 499 166.500  M 542 166.130 L 542 170.260 546.624 169.739 C 550.720 169.277, 552.938 167.911, 552.985 165.821 C 553.027 163.935, 549.453 162, 545.929 162 L 542 162 542 166.130  M 635.667 162.667 C 635.300 163.033, 635 165.058, 635 167.167 L 635 171 636.935 171 C 637.999 171, 640.024 170.561, 641.435 170.025 L 644 169.050 644 166.725 C 644 165.446, 643.460 163.860, 642.800 163.200 C 641.517 161.917, 636.772 161.562, 635.667 162.667  M 721.667 162.667 C 721.300 163.033, 721 164.622, 721 166.198 C 721 169.695, 722.960 170.611, 727.850 169.399 C 734.302 167.800, 732.886 162, 726.044 162 C 724.003 162, 722.033 162.300, 721.667 162.667  M 290.371 165.557 C 288.169 168.917, 287.550 176.808, 289.237 180 C 289.964 181.375, 291.816 183.103, 293.354 183.840 L 296.149 185.181 299.159 183.934 C 302.725 182.457, 304 179.595, 304 173.070 L 304 168.270 301.927 165.635 L 299.855 163 295.950 163 L 292.046 163 290.371 165.557  M 588.881 164.007 C 584.255 166.710, 584.042 178.133, 588.535 182.626 C 591.692 185.783, 594.534 185.620, 598.077 182.077 L 601 179.154 601 173.531 L 601 167.909 598.545 165.455 C 596.001 162.910, 591.828 162.285, 588.881 164.007\" fill=\"#946F5B\"/></g><g transform=\"translate(1127 44) scale(0.198)\"><path fill-rule=\"evenodd\" d=\"M 189.250 1.737 L 184 2.105 184 3.552 C 184 4.349, 184.612 5, 185.361 5 L 186.721 5 187.352 10.250 C 188.376 18.773, 188.104 29.496, 186.833 30.767 L 185.666 31.934 187.083 32.459 C 187.862 32.747, 192.100 32.650, 196.500 32.242 L 204.500 31.500 204.813 28.250 C 205.128 24.983, 203.438 23.696, 202.396 26.410 C 201.751 28.092, 197.795 29.242, 195.579 28.392 L 194 27.786 194 22.893 L 194 18 196.917 18 C 198.521 18, 200.010 18.530, 200.226 19.177 C 200.937 21.311, 203 18.940, 203 15.988 L 203 13.094 198 13.686 L 193 14.279 193 9.639 L 193 5 195.950 5 C 197.645 5, 199.291 5.698, 199.819 6.640 C 201.131 8.986, 203 7.400, 203 3.941 L 203 1 198.750 1.185 C 196.412 1.287, 192.137 1.535, 189.250 1.737 M 217.694 14.245 L 216.050 27.490 214.425 28.679 C 211.799 30.599, 213.753 32, 219.059 32 C 224.287 32, 225.013 31.461, 222.380 29.536 L 220.761 28.352 221.484 20.176 C 221.882 15.679, 222.499 12.019, 222.854 12.043 C 223.209 12.067, 225.632 15.111, 228.238 18.807 C 235.280 28.796, 241.651 35.682, 242.757 34.500 C 243.272 33.950, 244.236 29, 244.899 23.500 C 246.700 8.564, 247.060 7, 248.695 7 C 249.504 7, 249.981 6.437, 249.753 5.750 C 249.270 4.288, 240.128 2.983, 239.337 4.264 C 239.042 4.742, 239.539 5.674, 240.443 6.334 L 242.086 7.536 241.399 15.768 C 241.021 20.296, 240.424 24, 240.071 24 C 239.719 24, 235.621 18.840, 230.965 12.534 C 226.309 6.227, 221.789 1.052, 220.919 1.034 L 219.339 1 217.694 14.245 M 148.076 9.311 C 140.925 11.419, 137.535 14, 141.917 14 C 143.063 14, 144 14.165, 144 14.366 C 144 14.567, 145.336 19.825, 146.970 26.050 L 149.939 37.368 148.827 38.708 C 146.784 41.170, 148.864 41.280, 157.512 39.167 C 170.870 35.903, 175 31.829, 175 21.918 L 175 16.736 172.984 13.474 C 168.865 6.809, 161.013 5.497, 148.076 9.311 M 152.250 11.706 C 151.012 11.944, 150 12.789, 150 13.583 C 150 17.112, 155.452 34.236, 156.732 34.727 C 158.842 35.537, 165.423 33.295, 167.422 31.086 C 168.383 30.024, 169.383 27.433, 169.643 25.328 L 170.117 21.500 168.224 18 C 165.246 12.495, 159.633 10.284, 152.250 11.706 M 116.250 21.973 C 112.093 23.860, 110.385 26.914, 113.641 26.639 L 115.282 26.500 120.149 37.387 L 125.017 48.274 123.960 49.548 L 122.903 50.822 124.017 51.511 C 125.421 52.378, 142.005 45.070, 141.986 43.592 C 141.979 42.991, 141.701 41.487, 141.370 40.250 C 140.627 37.477, 138 37.263, 138 39.974 C 138 41.766, 133.618 45, 131.190 45 C 130.689 45, 128.113 40.264, 125.465 34.475 L 120.650 23.950 121.825 22.775 C 124.993 19.607, 122.312 19.222, 116.250 21.973 M 306 21.800 C 306 22.240, 306.509 23.109, 307.132 23.732 L 308.264 24.864 301.936 35.182 C 293.141 49.521, 292.767 49.996, 290.750 49.390 C 289.647 49.059, 289 49.401, 289 50.314 C 289 52.276, 298.201 58.199, 299.395 57.005 C 299.955 56.445, 299.833 55.504, 299.082 54.599 L 297.849 53.113 300.520 48.557 C 301.988 46.051, 303.506 44, 303.891 44 C 304.277 44, 305.136 47.169, 305.800 51.042 C 307.445 60.632, 309.281 64.591, 313.190 66.974 C 315.010 68.084, 316.837 68.994, 317.250 68.996 C 318.555 69.003, 318.066 67.012, 316.076 64.210 C 314.037 61.338, 309.303 42.364, 310.361 41.305 C 311.557 40.110, 326.844 37.247, 329.413 37.739 C 333.302 38.482, 332.569 36.384, 327.911 33.444 L 323.821 30.862 322.661 32.369 C 321.585 33.765, 309.231 37.564, 308.416 36.749 C 307.469 35.802, 313.280 29, 315.036 29 C 318.381 29, 317.210 26.612, 312.459 23.743 C 307.808 20.933, 306 20.389, 306 21.800 M 87.186 38.980 C 84.923 40.619, 82.332 43.392, 81.427 45.141 L 79.783 48.321 80.190 53.956 C 80.441 57.414, 81.352 60.630, 82.549 62.281 C 84.915 65.543, 91.579 69, 95.500 69 C 100.110 69, 106.883 65.134, 109.681 60.905 L 112.231 57.053 112.231 52.200 C 112.231 46.495, 110.268 42.245, 105.959 38.619 L 102.847 36 97.073 36 L 91.300 36 87.186 38.980 M 90.315 41.464 C 88.563 42.226, 86.376 44.306, 85.455 46.087 L 83.781 49.325 84.903 53.070 C 86.147 57.222, 91.630 62.618, 95.624 63.620 C 98.910 64.445, 104.351 61.921, 106.563 58.544 L 108.224 56.009 107.572 52.534 C 106.812 48.480, 102.962 43.549, 98.931 41.464 C 95.490 39.685, 94.405 39.685, 90.315 41.464 M 338.513 51.040 L 339.160 53.080 330.903 61.540 C 326.361 66.193, 321.825 70, 320.823 70 C 319.820 70, 319 70.352, 319 70.781 C 319 71.211, 321.691 74.226, 324.981 77.481 L 330.962 83.400 333.721 82.429 C 335.239 81.895, 336.642 80.621, 336.839 79.596 L 337.198 77.733 334.755 78.347 L 332.311 78.960 329.953 76.450 L 327.594 73.939 331.256 70.277 L 334.918 66.616 336.850 68.365 C 338.008 69.412, 338.579 70.893, 338.275 72.057 C 337.661 74.404, 338.798 74.530, 341.777 72.443 C 344.764 70.351, 344.573 68.886, 341 66.500 C 339.353 65.400, 338.004 64.075, 338.003 63.555 C 338.001 63.035, 339.206 61.351, 340.680 59.812 L 343.359 57.015 345.180 58.663 C 346.181 59.569, 347 61.365, 347 62.655 C 347 65.544, 349.071 65.685, 351.533 62.963 L 353.376 60.927 346.938 55.011 C 343.397 51.757, 339.907 49.073, 339.183 49.047 L 337.865 49 338.513 51.040 M 52.292 62.907 C 45.688 69.207, 43.630 73.184, 43.598 79.715 L 43.571 84.929 46.577 89.206 C 48.231 91.558, 51.364 94.518, 53.542 95.783 L 57.500 98.083 63.169 97.733 L 68.838 97.384 72.911 94.561 C 77.309 91.514, 83 83.778, 83 80.849 C 83 79.855, 80.975 77.175, 78.500 74.893 C 76.025 72.612, 74 69.903, 74 68.873 C 74 65.904, 71.771 66.710, 68.250 70.951 C 64.271 75.744, 64.148 77.099, 67.750 76.471 L 70.500 75.991 74.283 79.380 L 78.066 82.769 75.414 85.920 C 68.518 94.116, 58.588 93.990, 51.234 85.614 L 48 81.930 48 78.115 L 48 74.300 50.883 70.320 C 52.469 68.130, 55.128 65.775, 56.793 65.086 L 59.819 63.833 61.849 64.919 L 63.879 66.005 64.549 64.921 C 65.282 63.735, 60.295 58, 58.532 58 C 57.930 58, 55.122 60.208, 52.292 62.907 M 199 62.977 C 197.075 63.460, 191.618 64.279, 186.873 64.797 C 176.097 65.975, 168.772 69.211, 161.667 75.930 C 158.737 78.701, 155.027 83.563, 153.423 86.734 L 150.507 92.500 150.503 103.016 L 150.500 113.531 153.750 120.138 C 157.704 128.177, 163.898 134.121, 172.527 138.159 L 178.912 141.148 188.054 142.005 C 193.082 142.477, 197.354 143.021, 197.547 143.214 C 197.740 143.407, 197.440 145.369, 196.880 147.575 C 196.236 150.113, 195.061 151.937, 193.681 152.543 C 192.481 153.069, 191.356 154.512, 191.181 155.748 L 190.861 157.997 193.638 159.053 L 196.415 160.108 193.958 161.329 C 192.606 162.001, 191.357 163.547, 191.182 164.765 L 190.863 166.981 193.432 168.151 L 196 169.321 196 186.161 C 196 197.019, 195.635 203, 194.973 203 C 192.971 203, 173.021 190.775, 173.571 189.886 C 173.878 189.389, 173.845 188.086, 173.497 186.991 C 172.782 184.738, 168.600 184.236, 167.330 186.250 L 166.542 187.500 166.021 184.607 C 165.735 183.016, 164.742 181.237, 163.815 180.653 L 162.130 179.592 159.684 180.902 C 157.257 182.200, 151.540 181.682, 150.546 180.074 C 150.283 179.649, 151.617 176.069, 153.510 172.119 C 155.404 168.168, 157.460 162.020, 158.081 158.456 L 159.209 151.976 158.117 145.773 C 155.118 128.747, 143.416 116.872, 126.783 113.976 L 120.290 112.845 114.395 113.931 C 103.129 116.008, 92.836 122.752, 87.187 131.760 C 85.551 134.367, 81.983 139.100, 79.257 142.279 C 76.531 145.457, 73.702 149.957, 72.970 152.279 C 72.238 154.600, 69.808 160.550, 67.569 165.500 L 63.500 174.500 63.500 185 L 63.500 195.500 66.180 201.218 C 71.556 212.687, 82.010 220.783, 94.395 223.067 L 100.290 224.155 106.761 223.028 C 110.320 222.408, 115.242 220.956, 117.698 219.802 C 123.440 217.103, 132.139 209.146, 135.364 203.641 C 136.751 201.276, 138.575 198.767, 139.420 198.067 L 140.955 196.793 143.727 200.099 C 145.252 201.918, 146.372 203.811, 146.215 204.306 C 146.059 204.802, 146.202 206.061, 146.533 207.104 C 147.175 209.127, 151.410 209.764, 152.500 208 C 153.619 206.190, 154.580 206.955, 154.539 209.623 C 154.518 211.066, 155.286 212.750, 156.247 213.366 L 157.993 214.485 160.048 213.202 L 162.102 211.919 173.013 218.142 L 183.924 224.365 182.212 225.532 C 178.422 228.117, 127.766 257.095, 127.539 256.808 C 127.404 256.639, 125.408 253.238, 123.103 249.250 C 120.798 245.263, 118.763 242, 118.582 242 C 117.859 242, 109 247.201, 109 247.625 C 109 247.875, 109.874 249.793, 110.943 251.888 L 112.886 255.696 109.019 257.869 L 105.152 260.043 102.936 256.100 L 100.720 252.157 95.874 254.828 C 93.209 256.298, 91.022 257.905, 91.014 258.400 C 91.006 258.895, 92.800 262.422, 95 266.238 C 97.200 270.054, 98.985 273.474, 98.967 273.838 C 98.858 275.992, 94.851 279, 92.090 279 C 88.082 279, 85 282.103, 85 286.139 C 85 289.137, 89.989 298.664, 92.381 300.235 C 94.498 301.625, 99.681 301.010, 101.345 299.171 C 102.255 298.165, 103 296.875, 103 296.304 C 103 295.732, 105.138 294.836, 107.750 294.311 L 112.500 293.357 153.383 269.679 C 175.868 256.655, 194.656 246, 195.133 246 C 195.610 246, 196 265.958, 196 290.351 L 196 334.702 197.124 337.927 L 198.248 341.152 197.124 342.276 C 195.288 344.112, 195.800 349.800, 198 352 L 200 354 207.326 354 L 214.651 354 216.826 351.686 C 219.311 349.040, 219.636 345.252, 217.614 342.486 L 216.228 340.591 217.799 337.295 L 219.370 334 228.185 334 L 237 334 237 328 L 237 322 232.500 322 L 228 322 228 317.500 L 228 313 232.500 313 L 237 313 237 307 L 237 301 228 301 L 219 301 219 272.965 L 219 244.930 221.250 246.124 C 222.487 246.781, 241.609 257.782, 263.742 270.570 C 289.660 285.545, 305.411 294.063, 307.992 294.499 C 310.196 294.871, 312 295.586, 312 296.088 C 312 296.590, 312.900 297.900, 314 299 C 316.517 301.517, 322.134 301.655, 324.176 299.250 C 326.967 295.963, 331 288.147, 331 286.026 C 331 282.896, 326.627 279, 323.114 279 L 320.136 279 318.112 276.157 C 316.998 274.593, 316.457 272.905, 316.910 272.407 C 317.362 271.908, 319.380 268.509, 321.395 264.853 L 325.057 258.206 320.083 255.146 L 315.110 252.086 312.881 255.793 C 311.656 257.832, 310.563 259.631, 310.452 259.791 C 310.116 260.279, 303 255.847, 303.004 255.151 C 303.006 254.793, 303.930 252.987, 305.058 251.137 C 306.185 249.288, 306.971 247.666, 306.804 247.534 C 305.240 246.294, 296.839 241.843, 296.602 242.129 C 296.433 242.333, 294.406 245.766, 292.098 249.759 L 287.901 257.018 285.818 255.903 C 280.222 252.908, 233.393 225.698, 232.675 225.024 C 232.221 224.598, 236.700 221.467, 242.629 218.065 L 253.408 211.880 255.636 213.073 C 258.940 214.841, 261 213.596, 261 209.831 L 261 206.600 262.200 207.800 C 265.150 210.750, 270.348 208.045, 269.315 204.097 C 268.797 202.115, 274.780 196.078, 275.797 197.556 C 283.350 208.528, 285.535 211.298, 288.722 213.940 C 294.020 218.332, 301.483 221.795, 308.395 223.069 L 314.290 224.155 320.783 223.024 C 337.416 220.128, 349.118 208.253, 352.117 191.227 L 353.209 185.024 352.052 178.380 C 351.416 174.726, 349.624 169.208, 348.069 166.118 C 346.515 163.028, 344.437 157.932, 343.453 154.794 C 342.468 151.655, 339.939 146.930, 337.832 144.294 C 335.725 141.657, 332.539 137.491, 330.751 135.035 C 321.366 122.145, 312.724 116.055, 300.890 113.994 L 294.290 112.845 288.460 113.923 C 276.224 116.185, 266.233 123.718, 260.781 134.794 L 257.500 141.458 257.500 151.979 L 257.500 162.500 261.250 170.626 C 263.313 175.095, 265 179.218, 265 179.788 C 265 181.448, 257.477 182.315, 255.233 180.913 C 252.305 179.085, 250 180.430, 250 183.969 C 250 185.636, 249.550 187, 249 187 C 248.450 187, 248 186.520, 248 185.934 C 248 185.347, 246.765 185.010, 245.255 185.184 L 242.509 185.500 242.005 188.431 L 241.500 191.362 230.617 197.681 C 224.632 201.156, 219.569 204, 219.367 204 C 219.165 204, 219 196.155, 219 186.567 L 219 169.135 220.949 168.516 C 223.081 167.839, 224.519 164.649, 223.462 162.939 C 223.095 162.345, 221.829 161.464, 220.648 160.981 L 218.500 160.102 220.717 159.443 C 221.936 159.081, 223.211 157.911, 223.549 156.844 C 224.215 154.747, 222.507 152, 220.536 152 C 219.333 152, 216.437 144.230, 217.313 143.354 C 217.561 143.106, 221.973 142.468, 227.118 141.935 L 236.472 140.967 242.727 138.041 C 250.527 134.390, 257.745 127.280, 261.569 119.478 L 264.500 113.500 264.500 103.479 L 264.500 93.458 261.259 86.874 C 257.410 79.056, 250.178 71.886, 242.675 68.452 C 234.403 64.665, 206.311 61.143, 199 62.977 M 358.325 70.134 C 358.632 71.308, 357.772 75.785, 356.414 80.084 L 353.945 87.900 350.222 90.988 C 348.113 92.738, 345.742 93.884, 344.751 93.632 C 341.545 92.817, 341.837 94.965, 345.550 99.495 C 349.135 103.871, 351.658 104.648, 350.507 101.022 L 349.933 99.213 354.036 95.701 L 358.139 92.189 365.001 91.500 C 368.775 91.121, 373.243 91.114, 374.931 91.485 L 378 92.159 378 90.767 C 378 90.001, 376.695 88.124, 375.101 86.596 L 372.201 83.818 371.351 85.312 C 370.841 86.207, 368.182 87.093, 364.718 87.522 L 358.935 88.239 361.024 82.938 C 362.174 80.023, 363.786 77.146, 364.608 76.545 L 366.102 75.452 363.301 71.763 C 361.760 69.733, 359.885 68.056, 359.133 68.036 L 357.767 68 358.325 70.134 M 185.202 81.988 C 180.466 84.014, 176.017 88.324, 173.549 93.278 L 171 98.393 171.022 103.446 C 171.050 109.953, 173.648 115.563, 178.773 120.183 C 185.180 125.960, 191.955 127.232, 201.517 124.452 L 206.841 122.904 212.815 124.452 C 219.941 126.299, 222.999 126.380, 228.078 124.859 C 236.279 122.401, 243.975 112.310, 243.985 104 C 243.995 95.237, 238.783 86.971, 230.622 82.807 L 226.608 80.759 219.554 81.501 C 211.048 82.395, 204.954 82.424, 195 81.614 C 190.796 81.272, 186.490 81.436, 185.202 81.988 M 12.665 140.370 C 11.166 144.842, 9.953 149.063, 9.970 149.750 C 10.007 151.299, 11.239 151.361, 12.712 149.888 L 13.824 148.776 24.984 152.495 L 36.143 156.213 36.876 158.194 L 37.609 160.176 38.665 158.838 C 39.975 157.177, 44 145.203, 44 142.966 C 44 142.061, 42.891 140.816, 41.536 140.198 L 39.071 139.075 38.450 140.082 C 38.108 140.635, 38.336 141.700, 38.957 142.448 C 40.148 143.884, 39.427 148.618, 37.870 149.581 C 36.891 150.185, 30.045 148.257, 28.657 146.987 C 27.487 145.915, 29.747 142, 31.535 142 C 33.930 142, 33.200 139.412, 30.453 138.161 C 26.905 136.544, 26 136.702, 26 138.935 C 26 139.999, 25.568 142.007, 25.039 143.397 L 24.079 145.923 20.789 144.825 C 18.980 144.221, 17.146 143.412, 16.713 143.026 C 15.495 141.942, 17.761 137, 19.475 137 C 22.080 137, 21.149 134.247, 18.196 133.218 L 15.392 132.241 12.665 140.370 M 109 135.590 C 107.075 136.422, 103.801 138.757, 101.724 140.779 L 97.949 144.456 95.861 151.467 L 93.773 158.478 88.595 164.070 C 80.699 172.599, 79.095 180.428, 83.383 189.500 C 84.683 192.250, 87.041 195.714, 88.624 197.197 C 97.650 205.660, 113.167 204.670, 121.056 195.126 C 122.705 193.132, 124.981 188.394, 126.114 184.597 L 128.176 177.695 133.032 172.560 C 138.845 166.413, 140 163.692, 140 156.141 L 140 150.412 136.750 144.999 L 133.500 139.587 128.136 136.793 L 122.772 134 117.636 134.039 C 114.811 134.061, 110.925 134.759, 109 135.590 M 289 135.594 C 283.991 137.764, 280.102 141.750, 277.383 147.500 C 273.120 156.518, 274.665 164.131, 282.551 172.969 L 287.739 178.784 289.823 185.643 L 291.907 192.503 295.703 196.203 C 300.467 200.845, 305.562 203, 311.772 203 L 316.607 203 321.722 200.451 C 329.783 196.434, 334 189.588, 334 180.518 C 334 173.241, 332.860 170.696, 326.543 163.873 L 321.152 158.050 320.020 152.598 C 319.398 149.600, 317.537 145.280, 315.885 143 C 310.275 135.255, 297.748 131.805, 289 135.594 M 404 138.917 C 404 140.063, 403.847 141, 403.660 141 C 403.472 141, 397.344 143.036, 390.040 145.523 L 376.762 150.047 375.425 148.937 C 374.689 148.327, 373.650 148.098, 373.115 148.429 C 371.761 149.266, 375.892 161.208, 377.358 160.694 C 377.986 160.473, 378.382 159.612, 378.237 158.780 C 377.840 156.497, 379.401 155.679, 393.276 150.900 L 406.052 146.500 406.984 147.992 L 407.917 149.483 409 148.400 L 410.083 147.317 408.291 142.492 C 406.390 137.372, 404 135.381, 404 138.917 M 5.556 166.221 C 3.394 171.411, 2.724 178.262, 3.938 182.768 L 5.049 186.895 8.748 189.944 C 15.561 195.560, 23.984 195.253, 30.066 189.167 L 33.730 185.500 34.865 180.201 C 35.489 177.286, 36 173.585, 36 171.976 L 36 169.051 32.910 167.453 C 31.210 166.574, 29.098 166.132, 28.216 166.471 L 26.613 167.086 29.414 169.684 L 32.216 172.281 31.634 175.867 C 30.894 180.431, 28.271 183.989, 23.872 186.399 L 20.405 188.299 16.552 187.576 C 14.374 187.167, 11.461 185.614, 9.850 184.003 L 7 181.154 7.004 177.327 C 7.008 172.577, 10.239 167, 12.985 167 C 14.093 167, 15 166.536, 15 165.969 C 15 164.887, 14.279 164.558, 9.711 163.555 L 6.922 162.942 5.556 166.221 M 394.500 169.070 L 382.500 170.914 381.390 169.457 C 379.789 167.356, 379 167.659, 379 170.375 C 379 177.250, 381.980 182.009, 383.248 177.159 L 383.730 175.318 391.446 174.073 C 395.690 173.389, 399.322 172.989, 399.518 173.185 C 399.714 173.381, 396.500 177.807, 392.377 183.020 C 384.729 192.690, 381.461 197.794, 382.350 198.683 C 382.623 198.957, 388.759 198.374, 395.985 197.388 L 409.124 195.596 411.015 196.778 C 413.483 198.319, 413.879 197.438, 413.123 192.081 C 412.536 187.916, 410 184.966, 410 188.448 C 410 189.336, 409.438 190.278, 408.750 190.541 C 406.854 191.266, 392 193.763, 392 193.356 C 392 193.161, 396.050 187.874, 401 181.608 C 405.950 175.342, 410 169.492, 410 168.607 C 410 166.698, 409.911 166.701, 394.500 169.070 M 1.198 208.171 C 1.500 213.348, 3.311 215.744, 4.238 212.196 L 4.732 210.310 10.116 209.664 C 13.077 209.308, 17.010 209.013, 18.856 209.009 L 22.212 209 14.856 217.120 C 3.599 229.546, 1.659 232.062, 2.620 232.985 C 3.104 233.450, 9.538 233.384, 16.917 232.838 L 30.334 231.846 31.229 233.444 C 31.720 234.323, 32.545 234.781, 33.061 234.462 C 34.529 233.555, 34.162 226.596, 32.532 224.441 L 31.064 222.500 31.032 224.275 C 30.991 226.573, 28.079 227.598, 19.751 228.245 L 13.001 228.770 14.751 226.513 C 15.713 225.272, 19.987 220.319, 24.250 215.508 C 28.513 210.696, 32 206.096, 32 205.286 L 32 203.814 18.134 204.528 L 4.268 205.243 3.575 204.121 C 1.962 201.511, 0.913 203.297, 1.198 208.171 M 407 208.941 C 407 209.459, 407.450 210.160, 408 210.500 C 408.550 210.840, 409 212.910, 409 215.101 L 409 219.083 401.250 218.499 C 387.745 217.480, 385.211 216.992, 384.556 215.285 C 383.569 212.714, 382.310 215.011, 381.600 220.676 C 380.904 226.229, 382.146 228.464, 384.002 224.996 L 385.105 222.936 394.302 223.529 C 399.361 223.856, 404.512 224.328, 405.750 224.580 L 408 225.038 408 228.050 C 408 229.806, 407.374 231.303, 406.500 231.638 C 405.675 231.955, 405 232.841, 405 233.607 L 405 235 408.500 235 L 412 235 412.051 229.750 C 412.080 226.863, 412.474 221.350, 412.929 217.500 L 413.755 210.500 412.186 209.250 C 410.346 207.784, 407 207.584, 407 208.941 M 32 239.363 L 32 241.727 19.948 250.958 C 13.320 256.035, 8.069 260.709, 8.281 261.344 C 8.515 262.046, 14.501 263.140, 23.507 264.128 L 38.349 265.757 39.608 267.479 C 40.300 268.425, 41.269 268.952, 41.761 268.648 C 43.070 267.839, 40.790 259, 39.273 259 C 38.573 259, 38 259.450, 38 260 C 38 261.152, 32.070 261.332, 30.342 260.232 C 29.705 259.827, 28.878 257.867, 28.505 255.878 L 27.826 252.260 31.163 249.882 C 32.998 248.573, 34.950 247.493, 35.500 247.480 C 37.528 247.434, 35.064 237, 33.025 237 C 32.461 237, 32 238.064, 32 239.363 M 379.439 240.094 C 378.855 240.867, 377.610 244.820, 376.671 248.877 L 374.966 256.254 376.016 257.519 C 377.436 259.230, 380.857 260.040, 381.599 258.840 C 381.930 258.305, 381.508 257.334, 380.662 256.683 L 379.124 255.500 379.694 252.668 C 380.399 249.169, 381.908 248.535, 386.738 249.712 L 390.500 250.629 390.222 253.041 C 390.069 254.367, 389.281 255.823, 388.472 256.276 C 386.338 257.470, 386.655 258.522, 389.547 259.839 C 393.474 261.629, 394 261.300, 394 257.059 C 394 254.891, 394.442 252.845, 394.983 252.511 C 395.524 252.176, 397.549 252.200, 399.483 252.563 L 403 253.223 403 255.030 C 403 257.906, 401.901 260, 400.393 260 C 399.627 260, 399 260.434, 399 260.965 C 399 262.088, 402.271 264.002, 404.184 263.997 L 405.500 263.993 407.274 254.854 C 409.079 245.562, 408.868 243.092, 406.543 246.272 L 405.250 248.040 396.375 245.992 C 383.895 243.113, 381.169 242.114, 380.812 240.287 L 380.500 238.689 379.439 240.094 M 21.245 257.003 C 18.265 259.416, 18.412 260, 22 260 L 25 260 25 258.059 C 25 255.261, 23.809 254.926, 21.245 257.003 M 370.199 270.527 C 368.990 273.016, 368 275.491, 368 276.027 C 368 277.357, 370.745 277.264, 371.194 275.919 L 371.554 274.838 375.777 276.527 C 378.100 277.457, 379.993 278.506, 379.985 278.859 C 379.941 280.701, 377.979 281.973, 373.487 283.072 C 366.300 284.830, 363.250 286.617, 361.432 290.132 L 359.830 293.230 360.815 294.215 L 361.800 295.200 363.845 293.155 C 365.670 291.330, 374.505 288, 377.521 288 C 378.158 288, 379.193 289.128, 379.822 290.508 C 380.450 291.887, 382.577 293.785, 384.549 294.725 L 388.135 296.435 390.817 294.967 C 392.521 294.036, 394.854 290.765, 397.209 286.009 L 400.919 278.519 399.918 277.518 L 398.917 276.517 398.083 277.865 L 397.250 279.214 394.889 278.465 C 388.010 276.281, 374 268.966, 374 267.558 C 374 264.714, 372.426 265.943, 370.199 270.527 M 42.457 273.864 L 43.048 275.728 31.820 280.817 L 20.592 285.907 19.272 284.811 C 16.986 282.914, 16.649 284.791, 18.434 289.467 C 20.438 294.714, 21.919 296.025, 22.657 293.205 L 23.179 291.209 33.644 286.599 L 44.110 281.989 46.555 282.603 C 49.593 283.366, 49.634 282.359, 46.801 276.527 C 44.650 272.100, 41.232 270.004, 42.457 273.864 M 382.218 282.420 L 381.092 284.892 382.796 286.903 C 383.733 288.010, 385.699 289.198, 387.163 289.544 L 389.827 290.173 391.913 288.087 C 393.061 286.939, 394 285.611, 394 285.136 C 394 284.661, 391.865 283.423, 389.255 282.386 C 386.645 281.349, 384.247 280.376, 383.927 280.224 C 383.607 280.072, 382.838 281.061, 382.218 282.420 M 47.750 290.080 C 45.428 291.433, 45.523 293, 47.927 293 C 49.959 293, 54 297.366, 54 299.562 C 54 300.272, 49.634 303.585, 44.297 306.924 L 34.594 312.994 33.597 311.997 C 33.049 311.449, 32.240 311, 31.800 311 C 30.319 311, 30.983 313.264, 33.750 317.643 C 36.553 322.080, 38.488 322.825, 38.496 319.469 L 38.500 317.602 48.355 311.422 C 54.593 307.510, 58.905 305.424, 60.105 305.738 C 61.147 306.010, 62 305.788, 62 305.243 C 62 304.699, 59.937 300.821, 57.416 296.627 C 52.817 288.974, 51.352 287.982, 47.750 290.080 M 356.089 299.193 C 352.319 304.320, 352.221 305.412, 355.609 304.562 L 358.218 303.907 364.609 308.071 C 368.124 310.361, 371 312.580, 371 313.001 C 371 313.422, 368.188 314.078, 364.750 314.458 C 354.575 315.584, 341.498 318.424, 341.530 319.500 C 341.547 320.050, 346.590 324.100, 352.737 328.500 C 358.883 332.900, 363.820 337.128, 363.706 337.896 C 363.262 340.903, 365.826 339.861, 368.383 335.997 C 371.253 331.661, 371.130 329.277, 368.134 331.148 L 366.361 332.256 359.023 327.378 L 351.684 322.500 353.592 322.127 C 354.641 321.921, 361.345 320.796, 368.489 319.627 L 381.477 317.500 381.734 316 C 381.890 315.083, 377.817 311.564, 371.245 306.942 L 360.500 299.384 360.777 297.767 C 361.345 294.441, 359.076 295.132, 356.089 299.193 M 62.538 313.348 C 60.447 314.878, 61.267 317.219, 63.583 316.330 C 65.264 315.685, 70 319.593, 70 321.624 C 70 322.326, 66.191 326.108, 61.535 330.028 L 53.069 337.157 51.035 336.511 L 49 335.865 49.015 337.183 C 49.023 337.907, 50.520 340.262, 52.342 342.416 C 55.598 346.263, 58.194 346.690, 57.418 343.249 L 57.023 341.500 65.517 334.500 C 70.189 330.650, 75.134 327.358, 76.506 327.184 C 77.878 327.010, 79 326.648, 79 326.380 C 79 326.112, 76.474 322.767, 73.387 318.947 C 67.686 311.890, 65.837 310.936, 62.538 313.348 M 332.967 328.534 L 329.542 332.068 331.649 332.619 C 333.681 333.150, 336 336.743, 336 339.359 C 336 340.055, 334.631 341.636, 332.957 342.874 L 329.914 345.123 325.453 342.630 L 320.992 340.136 317.996 342.657 C 316.348 344.043, 315 345.821, 315 346.608 L 315 348.038 317.433 347.427 L 319.866 346.817 332.601 352.408 C 339.605 355.484, 345.936 358, 346.668 358 C 348.859 358, 348.251 355.564, 342.859 342.734 C 337.431 329.818, 337.345 329.504, 338.488 326.750 L 339.214 325 337.803 325 C 337.027 325, 334.851 326.590, 332.967 328.534 M 80 330.941 C 80 331.459, 80.450 332.160, 81 332.500 C 82.771 333.595, 82.103 336.475, 76.500 351.911 C 73.475 360.244, 71 367.498, 71 368.031 C 71 370.127, 74.560 368.686, 88.624 360.898 L 103.255 352.795 105.628 353.876 L 108 354.957 108 353.675 C 108 352.073, 101.830 346, 100.202 346 C 99.541 346, 99 346.837, 99 347.861 C 99 349.044, 97.375 350.584, 94.541 352.088 L 90.082 354.453 87.124 351.618 L 84.165 348.784 85.589 344.642 C 86.373 342.364, 87.566 339.432, 88.242 338.127 L 89.469 335.755 86.022 332.877 C 82.574 329.999, 80 329.171, 80 330.941 M 336.052 345.438 L 334.858 346.875 337.929 348.463 C 341.369 350.242, 341.475 350.136, 339.839 346.547 C 338.512 343.634, 337.737 343.407, 336.052 345.438 M 303.500 352.519 C 299.180 355.172, 298.174 357.682, 301.621 357.209 L 303.741 356.918 309.871 366.380 C 313.242 371.584, 316 376.091, 316 376.395 C 316 376.700, 314.749 377.596, 313.219 378.387 L 310.438 379.825 308.719 378.863 L 307 377.901 307 379.759 C 307 382.480, 309.472 385.437, 311.105 384.670 C 311.872 384.310, 316.165 381.649, 320.645 378.757 C 325.125 375.866, 329.553 373.047, 330.484 372.493 L 332.178 371.485 330.929 368.743 C 329.574 365.770, 327 365.015, 327 367.590 C 327 369.060, 323.334 372.891, 321.853 372.967 C 321.497 372.985, 318.431 368.718, 315.041 363.483 L 308.876 353.967 309.505 351.983 L 310.135 350 308.817 350.031 C 308.093 350.048, 305.700 351.168, 303.500 352.519 M 81.093 356.164 C 79.457 360.857, 79.687 361.117, 83.499 358.868 C 87.110 356.738, 87.222 355.724, 84.037 354.020 L 82.186 353.029 81.093 356.164 M 280.750 365.068 C 276.633 367.241, 275.865 369, 279.031 369 L 281.062 369 286.075 379.250 C 289.228 385.694, 290.894 390.280, 290.563 391.602 C 289.756 394.824, 290.817 395.063, 295.603 392.737 C 299.931 390.635, 301.503 388, 298.430 388 C 296.309 388, 286.667 367.626, 287.518 364.943 L 288.135 363 286.317 363.044 C 285.318 363.069, 282.813 363.979, 280.750 365.068 M 142.604 372.155 C 141.053 374.370, 140.461 377, 141.514 377 C 141.796 377, 142.853 376.484, 143.863 375.854 C 145.651 374.737, 149.251 375.164, 151.729 376.787 L 152.958 377.592 149.257 388.796 L 145.555 400 143.694 400 C 138.380 400, 146.359 404.751, 151.964 404.924 L 154.429 405 152.818 403.389 L 151.207 401.778 154.495 392.139 C 158.900 379.229, 159.006 379, 160.607 379 C 161.373 379, 162 378.385, 162 377.634 C 162 376.472, 158.682 375.005, 145.354 370.273 C 144.723 370.049, 143.486 370.896, 142.604 372.155 M 256.365 373.922 C 247.024 376.241, 241.739 385.106, 244.102 394.492 L 245.238 399.002 248.598 401.951 C 256.056 408.500, 267.819 406.571, 274.372 397.725 L 276.429 394.949 276.424 389.725 C 276.419 383.613, 273.972 378.768, 269.500 376.015 C 265.797 373.735, 260.510 372.893, 256.365 373.922 M 166 378.965 C 166 379.495, 166.840 380.379, 167.868 380.929 L 169.735 381.929 172.417 392.714 C 176.795 410.320, 177.019 411, 178.438 411 C 179.186 411, 183.039 405.150, 187 398 L 194.202 385 196.101 385 C 197.145 385, 198 384.381, 198 383.625 C 198 382.309, 193.916 381, 189.808 381 L 187.865 381 188.484 382.950 C 188.825 384.023, 188.371 386.316, 187.476 388.047 L 185.848 391.194 182.182 390.506 C 180.165 390.128, 178.187 389.616, 177.787 389.368 C 177.386 389.120, 176.767 386.725, 176.412 384.045 L 175.765 379.172 173.633 378.600 C 170.279 377.700, 166 377.904, 166 378.965 M 251.923 380.923 L 249 383.846 249.022 387.173 C 249.072 394.785, 254.901 402, 261 402 C 266.254 402, 271.032 397.070, 270.978 391.703 C 270.944 388.310, 267.482 381.451, 264.886 379.633 C 263.604 378.735, 260.820 378, 258.701 378 L 254.846 378 251.923 380.923 M 224.750 380.689 C 222.459 381.288, 222.514 382.640, 224.854 383.252 L 226.708 383.736 227.777 392.112 C 228.365 396.718, 228.685 400.648, 228.488 400.845 C 228.292 401.042, 225.964 399.210, 223.315 396.776 C 216.081 390.125, 206.013 382, 205.007 382 C 203.375 382, 203.320 383.422, 204.437 396.827 L 205.547 410.154 204.133 410.945 C 201.444 412.450, 203.893 413.604, 208.607 413.053 C 213.196 412.517, 216.179 410, 212.226 410 L 210.286 410 209.376 401.085 L 208.466 392.170 209.483 392.758 C 210.042 393.081, 213.875 396.322, 218 399.961 C 229.672 410.256, 232.226 412.174, 233.096 411.304 C 233.541 410.859, 233.399 404.447, 232.780 397.055 L 231.656 383.615 232.828 383.224 C 233.473 383.009, 234 382.196, 234 381.417 L 234 380 230.250 380.116 C 228.188 380.180, 225.713 380.438, 224.750 380.689 M 179.014 395.250 C 179.021 395.938, 179.313 397.568, 179.663 398.873 L 180.298 401.246 181.613 398.873 C 183.488 395.492, 183.300 394, 181 394 C 179.900 394, 179.006 394.563, 179.014 395.250\" fill=\"#946F5B\"/></g><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M0 216H386M862 216H1269M0 221H386M862 221H1269M0 257H386M862 257H1269M311 102H936L862 151M311 102L386 151M314 106H930M326 112H918M354 130H889M386 327V137H862V327M458 137V327M790 137V327M458 203H790M458 209H790M458 244H540M709 244H790M539 327V203M709 327V203M551 327V231H697V327M580 327V231M668 327V231M558 327V239H690V327M0 288H386M862 288H1269\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M386 137V327M410 137V327M434 137V327M458 137V327\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M790 137V327M814 137V327M838 137V327M862 137V327\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M386 154H458M386 170H458M386 186H458M386 202H458M386 218H458M386 234H458M386 250H458M386 266H458M386 282H458M386 298H458M386 314H458\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M790 154H862M790 170H862M790 186H862M790 202H862M790 218H862M790 234H862M790 250H862M790 266H862M790 282H862M790 298H862M790 314H862\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M464 137V203M469.5 137V203M475 137V203M480.5 137V203M486 137V203M491.5 137V203M497 137V203M502.5 137V203M508 137V203M513.5 137V203M519 137V203M524.5 137V203M530 137V203M535.5 137V203M541 137V203M546.5 137V203M552 137V203M557.5 137V203M563 137V203M568.5 137V203M574 137V203M579.5 137V203M585 137V203M590.5 137V203M596 137V203M601.5 137V203M607 137V203M612.5 137V203M618 137V203M623.5 137V203M629 137V203M634.5 137V203M640 137V203M645.5 137V203M651 137V203M656.5 137V203M662 137V203M667.5 137V203M673 137V203M678.5 137V203M684 137V203M689.5 137V203M695 137V203M700.5 137V203M706 137V203M711.5 137V203M717 137V203M722.5 137V203M728 137V203M733.5 137V203M739 137V203M744.5 137V203M750 137V203M755.5 137V203M761 137V203M766.5 137V203M772 137V203M777.5 137V203M783 137V203M788.5 137V203\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M469 209V327M486.5 209V327M504 209V327M521.5 209V327M539 209V327\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M719 209V327M736.5 209V327M754 209V327M771.5 209V327M789 209V327\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M586 232V327M592 232V327M598 232V327M604 232V327M610 232V327M616 232V327M622 232V327M628 232V327M634 232V327M640 232V327M646 232V327M652 232V327M658 232V327M664 232V327\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M575 209V230M589 209V230M603 209V230M617 209V230M631 209V230M645 209V230M659 209V230M673 209V230\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M14 221V327M37.75 221V327M61.5 221V327M85.25 221V327M109 221V327M132.75 221V327M156.5 221V327M180.25 221V327M204 221V327M227.75 221V327M251.5 221V327M275.25 221V327M299 221V327M322.75 221V327M346.5 221V327M370.25 221V327\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M874 221V327M897.75 221V327M921.5 221V327M945.25 221V327M969 221V327M992.75 221V327M1016.5 221V327M1040.25 221V327M1064 221V327M1087.75 221V327M1111.5 221V327M1135.25 221V327M1159 221V327M1182.75 221V327M1206.5 221V327M1230.25 221V327M1254 221V327\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M323 102V106M344 102V106M365 102V106M386 102V106M407 102V106M428 102V106M449 102V106M470 102V106M491 102V106M512 102V106M533 102V106M554 102V106M575 102V106M596 102V106M617 102V106M638 102V106M659 102V106M680 102V106M701 102V106M722 102V106M743 102V106M764 102V106M785 102V106M806 102V106M827 102V106M848 102V106M869 102V106M890 102V106M911 102V106M932 102V106\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M101 253V266M103.6 253V266M106.19999999999999 253V266M108.79999999999998 253V266M111.39999999999998 253V266M113.99999999999997 253V266M116.59999999999997 253V266M119.19999999999996 253V266M121.79999999999995 253V266M124.39999999999995 253V266M126.99999999999994 253V266M129.59999999999994 253V266M132.19999999999993 253V266M134.79999999999993 253V266M137.39999999999992 253V266M139.99999999999991 253V266M142.5999999999999 253V266M145.1999999999999 253V266M147.7999999999999 253V266M150.3999999999999 253V266M152.9999999999999 253V266M155.59999999999988 253V266M158.19999999999987 253V266M160.79999999999987 253V266M163.39999999999986 253V266M165.99999999999986 253V266M168.59999999999985 253V266M171.19999999999985 253V266M173.79999999999984 253V266M176.39999999999984 253V266M178.99999999999983 253V266M181.59999999999982 253V266M184.19999999999982 253V266M186.7999999999998 253V266M189.3999999999998 253V266M191.9999999999998 253V266M194.5999999999998 253V266M197.1999999999998 253V266M199.79999999999978 253V266M202.39999999999978 253V266M204.99999999999977 253V266M207.59999999999977 253V266M210.19999999999976 253V266M212.79999999999976 253V266M215.39999999999975 253V266M217.99999999999974 253V266M220.59999999999974 253V266M223.19999999999973 253V266M225.79999999999973 253V266M228.39999999999972 253V266M230.99999999999972 253V266M233.5999999999997 253V266M236.1999999999997 253V266M238.7999999999997 253V266M241.3999999999997 253V266M243.9999999999997 253V266M246.59999999999968 253V266M249.19999999999968 253V266M251.79999999999967 253V266M254.39999999999966 253V266M256.99999999999966 253V266M259.5999999999997 253V266M262.1999999999997 253V266M264.7999999999997 253V266M267.39999999999975 253V266M269.9999999999998 253V266M272.5999999999998 253V266M275.1999999999998 253V266\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M977 253V266M979.6 253V266M982.2 253V266M984.8000000000001 253V266M987.4000000000001 253V266M990.0000000000001 253V266M992.6000000000001 253V266M995.2000000000002 253V266M997.8000000000002 253V266M1000.4000000000002 253V266M1003.0000000000002 253V266M1005.6000000000003 253V266M1008.2000000000003 253V266M1010.8000000000003 253V266M1013.4000000000003 253V266M1016.0000000000003 253V266M1018.6000000000004 253V266M1021.2000000000004 253V266M1023.8000000000004 253V266M1026.4000000000003 253V266M1029.0000000000002 253V266M1031.6000000000001 253V266M1034.2 253V266M1036.8 253V266M1039.3999999999999 253V266M1041.9999999999998 253V266M1044.5999999999997 253V266M1047.1999999999996 253V266M1049.7999999999995 253V266M1052.3999999999994 253V266M1054.9999999999993 253V266M1057.5999999999992 253V266M1060.1999999999991 253V266M1062.799999999999 253V266M1065.399999999999 253V266M1067.9999999999989 253V266M1070.5999999999988 253V266M1073.1999999999987 253V266M1075.7999999999986 253V266M1078.3999999999985 253V266M1080.9999999999984 253V266M1083.5999999999983 253V266M1086.1999999999982 253V266M1088.7999999999981 253V266M1091.399999999998 253V266M1093.999999999998 253V266M1096.5999999999979 253V266M1099.1999999999978 253V266M1101.7999999999977 253V266M1104.3999999999976 253V266M1106.9999999999975 253V266M1109.5999999999974 253V266M1112.1999999999973 253V266M1114.7999999999972 253V266M1117.3999999999971 253V266M1119.999999999997 253V266M1122.599999999997 253V266M1125.1999999999969 253V266M1127.7999999999968 253V266M1130.3999999999967 253V266M1132.9999999999966 253V266M1135.5999999999965 253V266M1138.1999999999964 253V266M1140.7999999999963 253V266M1143.3999999999962 253V266M1145.9999999999961 253V266M1148.599999999996 253V266M1151.199999999996 253V266M1153.7999999999959 253V266M1156.3999999999958 253V266\"/><path stroke=\"#E3DEDB\" stroke-width=\"1.05\" fill=\"none\" d=\"M33 221V327M78 221V327M101 253H276V266H101ZM977 253H1158V266H977ZM300 221V327M347 221V327M916 221V327M1180 221V327M1228 221V327\"/><path fill-rule=\"evenodd\" d=\"M109 381L134 360L145 369V361H152V375L159 381L156 384L134 366L112 384ZM117 383L134 369L152 383V398Q152 401 149 401H120Q117 401 117 398ZM126 387L133 394L145 382L142 379L133 388L129 384Z\" fill=\"#BEBABA\"/><path stroke=\"#B7A59C\" stroke-width=\"1.25\" fill=\"none\" d=\"M68 414H1200\"/><path stroke=\"#E3DEDB\" stroke-width=\"0.9\" fill=\"none\" d=\"M0 1685H189C214 1685 219 1673 232 1673S251 1690 264 1690C283 1690 312 1654 343 1654S409 1684 489 1684H720M490 1693H635M635 1669H945V1664H952V1668H964V1652H970V1667H990V1641Q995 1635 1000 1641V1668H1013V1638H1018V1668H1023V1655H1030V1668H1038V1662H1057V1668H1070V1648H1091L1085 1640H1147L1141 1648L1129 1652H1102V1668H1148V1658H1165V1668H1174V1661H1191V1668H1269M1210 1666H1269\"/></svg>","logo":"data:image/jpeg;base64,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","request":"data:image/jpeg;base64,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","record":"data:image/png;base64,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","key":"data:image/png;base64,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","service":"data:image/jpeg;base64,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","job":"data:image/jpeg;base64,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","watermark":"data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEA3ADcAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAbjBPUDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAoqKe5gtozJNKkaDqWbFcdq/wAUvDWlkol19qkH8MAz+tAHbUZrwnWvjPql3uTSrVLWP+/IdzVe+Ffi6+vvENxb6neSTyXAypc9SP5UDse0UUUUCCiiigAooozigAopAQRkHNLQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRVK91fT9OjL3l5DCo673ArhdX+MmgWXy2KTXr99i7QB9T39qAPR6K828C/EqfxTr81hdWsduvlbotrZyQef0r0mgAqK5R5LaVI2KuVIUjsalooA+V/E95qzazdWmo3tzN5TlQrucYHTisMAV6J8X9I+x+KPtiLhLhATx3rzukUgrV8Oak2k+IbK8U4CSjd9CayqD0oA+v7aZbi2jmQgq6ggipa4/4a6uNV8H2m590sS7G/CuwpkhWZqfiHSdHjL399DCB2Zxn8q0ZF3xsoOMgivlLxPbT23iW/guXd3SZgN7E4GelA0evat8adJtiyadbS3TDI3H5Vrgta+KfiPVt6QzLZxN2iHP51xNFIdj6N+Fl/Lf+DommleV1kYFnbca7evJfgles1jfWhbKqwZR6V61TJCiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigArw/4k+NPEum+Ip9KhuBbW20MhjXlgfevcK8e+Nmi7kstYjBymYn+h5FA0eQ3N1cXj77qeWZsYzI5aoqKKRRseFtWOieJbG/yQqSAPj+6eDX1TDKk8KSxsGR1DAjuDXx6RkEV9N/DrV11jwXYy7syRJ5Mg9CvFMlnVUUUUCPPfi5o/wBv8MfakTMtu2Qe+K+fB0r651WyTUNLubRxkSIVr5R1Kzew1O5tZBho5Cv60hoq0UUUFHq3wX1cw6jc6Y7fLIu9PrXt1fK3hHUzpHimwut21fNCv9DX1NFIs0SSKchhkGmSx9fOvxbsja+OJZgMJcRK34jivoqvFfjhaKl3pl2ucsGRh29qAR5LRRQMZOaRR6X8Fr4w+JLq0zxNDnH0r3mvmr4YXn2Lx3ZMSu2UNG2fevpWmSwooooEFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUxpY0IDOoJOACetAD65/wAbaT/bPhO+tQAX8ssnHcc10FNdQ6Mp6EYoA+PcFSVYYIODRW54w0g6H4t1Cyx8nmGSP/dbmsOkUFeufBLVhHPf6VI+N+JY1/Q15HW54P1U6L4r0+8yQglCvj+6eKAZ9UUUiMHRWU5BGQaWmSFfPHxZ0cab4qaeMHy7ld/TvX0PXm/xg0Y3vh5L6NMvbnn1xQCPA6KQdKWkWHIOR1HIr6d8A6t/a/hKzmJy6oEb6ivmKvX/AIK6uRLd6ZI/GN6A0Es9lrzH41WXneHba5DcxS8j2r06uN+KFkt34IvGyQ8WHX39qYj5to70g6DilpFGjoFy1n4i025Bx5dwpJPpnn9K+sY3DxI69GAIr5AhkaK4jdT8ysGH519X6BdfbdBsrgjDPEpYehxQhM0qKKKYgooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooqBby2afyFnjMuN2wNzigCeiiigAooooAKKhnuoLVC88yRqO7NiuW1b4leHNLDA3gnkH8MXOaAOvorzKH41aG8wSS2uETON+3P6V2OjeL9D10KLDUIpHYcRk4b8jQBuUUUUAFFFFAFe7vrWwiMt1cRwoP4nYCuJ1b4u+GtOZo4JZLyUdoV4/Osj4z6FcXemRapEzmO3GJEB4x6kV4eMAD37+tIaR6VrPxl1i93x6bbpaRngM3zNXFT+JNZub2K7uNRuJJI5A4y5wMHPSsuigdj6s8Ma7B4h0SG9hYEkAOB2bHNbFeHfBvxItle3OjXDfJcMHiJPQ9CK9xpkni3xr0Upc2erxp8rDypCP0rySvpv4haOdZ8HX0CD96ieYnHcc18xjpzwe9IpC0H260UUDPqDwHqx1jwbp9y775BGI3PuvFdJXjvwS1j5b7SJG6ESxj+dexUyArP1ywTU9Fu7N+kkZH41oUUAfIN5btaXk1uwIMbleahrtPihpH9l+Lp2VcRz/vF/GuLpFIK6DwVqx0bxZY3GSEZxG/0Nc/SqxR1dThlIIoA+wY3EkauOjDIrH8W24uvCmpQsm/dA2B744qDwTqv9r+FbO5LZbZtb6itjUU8zTblMZDRsCPXimSfIYBxtPXvS1LcxiK9njGcLIwGfrUVIoDnBIr6Z+HN6b7wVYucblXaSO+K+Zq9/wDg3deb4OMJH+plIH0oEz0WiiimIKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACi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ooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigDj/AIgeKL7wtpMd3Z26y7n2sT/DXhur+OvEGskie+eOM/wRnAr6B8a6Uur+Fr23K7nCFk+or5edSjsjDDKSCKQ0bvgrVf7J8aadfSuxUy7JGYk8NxX0rrNhHq+iXVm4BWaIgZ+nFfJeSCCDgjkGvqXwVqw1nwnYXZYF/LCvz/EODTBnzBd272l5NbyDDxOUI+hqGu0+KWjrpPjOdo1xFdDzh6ZPWuLpDDvXonwe1f7B4olsXfEd2nA/2hXndXdI1B9K1i0vk6wyBvwoBn1vRVewukvrCC6jOUlQOD9RVimSeZfGbR/tfh+DUUTL2r/MQP4TXg+a+uNX02LV9JubCb7k6FCfTPeuB0X4O6TZbXv5HuXH8PQUDTPDLe0ubpwkELyMeyrmut0b4Za/qxVmgMERx80nFfQFhoWmaZGEtLKGLHcKM1ogADAFAXPLtI+DOm2+yTUZ3mcclF4H0rutL8MaRo8araWUSkfxFcmteigQAADAGBVe9vYNPs5bq5cJFGpZmNTO6xoXcgKBkk9q8B+J3jh9b1A6XYyulnAxWQqeJTnr9KAMDxr4tuPFesvMWIs4ziGPtj1rmqKKRQdKKO2cUUDCtzwfq50TxTY3m4hPMCPj0PFYdHPUHBHINAj7CjcSRq6nIYZFOrmfAOtDXfB1jdEjzFTy3x/eXg101MkKKKKAKWrafFquk3VjMu6OaMoR9RXyxrekzaJq01jOhUxn5c9xX1pXj/xl8NPKYtcgXIRPLlx6djQNHjdFHTtjtRSKNHQtZl0HWINRh6xH5h6r3r6o0y+i1PTLa9hbMc0YcfiK+RvWvZfg14m3pLoVxLzGu+EMe3cUIlmP8Z9JFrrttqKLhblNrHH8QrzKvov4r6T/AGl4KuZETdLbYlUgZIx1/SvnMHIBoGhadHI0MqSr95GDD6g5ptFAz6u8NaquteHbG/X/AJaxAsPQ961q8r+C2t/aNIudJkfL27b0B/un/wCvXqlMgKxfFmmjVvDF9abQzNESufUVtUjAMpBGQeDQB8fzRNBO8TjDKSCKZXT/ABA0oaT4uu4kXEbsXUfWuYpFBWv4e8R33hnUGvLArvZNhDcgisig/nQBc1TU7rWdRlvr2TzJ5TyT2qnx2o6GigAq5pEqwa1ZSP8AdEy5+map1seFtLl1rxNYWUQ3ZlDPjsBz/SgGfVFu4kt43XoVBFSUyJBHEiDooAp9MkKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooqOW4hgXdLKiD1Y4oAkorlNW+Ivh3SQwkvVkcfwx81wOs/GqaTcmlWmwdnkoA9pyKK+bdP+IGuS+I7O5vL6QwiQB0BwNpNfR0EqzwRyoQVdQwI96AJKKKKAGyIJI2Q9GGDXy9440ttI8XX1uVwjN5ifQ19R14z8atGCyWerRqcnMbmgaPIa9j+COrkrqGkSSfdxNGvt0P9K8crpfAGqtpHjXT5s4jkfyXyezcfzpDZ6X8atH8/SbTVETL277HI/un/AOvXh9fV/iPS49Z8PXllIOJIjt4zg9q+U5ozDM8TD5kYqR6EUCQykIyuPWlHSigo+h/hRri6h4JhSaUeZasYW3Hnjp+lbuq+NdB0iMtcX8bMP4UO418x2+oXdpG8VvcSRxucsFOAT61C8jyEl2LE+pzQTY+ttL1O31fT4r21cNFIMg1cry34L6uLjRJ9NkfLwNlQf7pr1KmIKKKKACiiuF+IvjiHw3prWls+7UJ1wgX+AepoA574p+PVgjk0HTJf3zDE8i/wgjoD614t3zznrzT5ppbiUyzuXkc5Zj3NMwe35UikFBo710Pg7wrceK9ZW1QFbdOZpNvAHpQBq+Dfh9c+JbG5v5wY7RI2ETZ5ZxXGTRNBPJC4wyMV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GFdP8PtXOj+MrGQvtilfyn+hrmKNzIyupIZSGGPUUCPsMHIBFLWR4X1SPWPDdjexsG8yJc/XHNa9MkKKKKACq1/YwalYzWdygeKVSrD2qzRQB8x+NPBt34U1N1YNJZud0c2OACeAfcVy/wBTX11f6bZ6patbXtvHPCwwVcZFefah8GNEuZt9rPNagtkqpyMfQ0rDueDZ96lgtbi6fZbwvI3oq5r3fTvg5olrLuuZHuADwDxmuz07w5pOlqBaWUSY77eaAufMGpaJqOkJC9/avCs3KFh1rPr3z4yaQL3wml4i5kspA4wP4Twa8DoGgqexunstQt7pDhoZFcH6GoKKBn1zpd9HqWl215E25JYwwP4VbryP4b+O9O07we1tqVyEktXKqp6lTyMUurfGm3jLJp1mXPZnNMg9aJCjJOBXD/Ee40i88LXVtPewCZBvjXdkk15Dq/xG8QauSGumhQ/wxnFcrLNLcNumkeQ+rHNA7DO/tRSY59scUtIYfp70dh3oooAKKKKACip7azubyQJbW8krHgBVzXW6R8L/ABHqhVpIBaxH+KT/AAoC5xf869s+D/hSayil1i9hKSyfLEGGCFq94e+D+labKlxqMhvZF52MMJn6V6RHGkUaoihVUYAHamJsdRRRQIKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKx9S8UaNpKMbu/hQjPyhsn8qANigkDqa8q1r40WNuWj0y2adx0duBXn+rfErxHqoZPtXkRn+GPjigdj3jWPGOhaECL2/jVxz5anc35CuE1f42WUSsml2TzP2eThc/wCFeLTSyXErSzO0kjclmOSaZSHY63WPiR4k1csDeG3iP8EPH61y0081zIZJ5XlcnJLtmo6KACiiigYUUhIAyTirlhpWoapKI7CymuGJx8inH50AVKQkDqa9F0j4O67fBXvZY7NDzg8tXfaL8IdA04rJdq95KP8Anofl/KgVzwO1s7u+kEdpazTuTgCNCea7TRvhN4j1Ta9yqWMJ7yHLY+lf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KKBFHWLFNR0m5tXXIkQgfWvmm5ga2upoHGGjcqRX1JXgvxH0r+zfFUrqMR3A8wY9e9A0ctbTta3UNwhw0bBga+ldHvl1LSLW7U58yME/WvmWvZ/hTqv2rQWsXbMluxAB9KAZ6DRRRQIyvEunDVPDt7aEEl4jtx6jkV82spRmU9QSK+pyMjFeKa38PdZu/FN4LK2QWryF1lY4XBoGjiLS5eyvbe6jOHhkVwfoa+m7K4S7sobiNgySIGBHTkV5zpHwjtY8Pqt00+RzHH8or0WxsodPs4rW3XbFGNqj0FAixXEa58N7LXddbUJrmSNWA3RoMZP1rt6KAMDSvBuhaQq/ZrGMsP43G4/rW8qhQAoAA7ClooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAK85+Meli88Lx3agb7aXP3eSD716NVLV9Pi1TSbqymXck0ZXHfpxik9hxdmfJFFT31q9lfz2silXicoQevBqCgpq2gUUUUAGSMEdR0r6X8H3Vv4q8BW6XQEqyQ+TMrYJyOO/fvXzRXr/wR1gh7/SHPy8TR5P4Gl1uPdNHF6pZjT9WvLINuFvM8W71wSP6VUrtfifpYsfFP2kTGT7bGJSrHlCPlx06cDH41xVUQFFFFABU1peXNhdJc2k7wzp92RDgioaKAPpnTLn7ZpVndfN++gST5hg8qDz71brh/hbqT3vhdraR3drSUoMrgKpGQAe/f867igQUUUUAcl8SNH/tfwbeIq5khHmofp1r5or7AuIEubeSCVdySKVYHuDXyp4l0xtH8R31iVIEcp259O1T1NFrEyqKKKYgooooA98+DusC98MNYO2ZLVyOf7privH2kppPiy5SGFo7ebEqZHByOce2c1W+EmrnT/FgtWP7u6Xb+PavQ/izpLXWi22powH2NyrrgZZXIAOfYjp70o9hz6PuePUUUVRAUUUUAFfRHhDUk1TwtYTrOJXWIRynABDgYIIHT/DFfO9etfCG+L2GoWDPny5FlVNvTIwTnv0H5UAelUUUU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lQB3dFFFAgooooAKKKKACiiigAooooA8W+K2lC112G9jXC3CfMfcVwB5Fe7fErSv7Q8LyTIuZLY7x64714SOlA0ez/De6h1nwrJp12qyCElSrD+E1znjH4cSacHv9JVpLYcvF1K+49qpfC/VBZeJTbO2EuE2/j2r3BlDKVYAg9QaBHyx+HTrRXs3i74b2+pg3elKkFwB/q1GFavIrvTb2xu3trm2lSZSRt25zQMbZXL2V9BcocNE4YH6GvpfTrtb7Tre6Q5WWMMPxFeA6b4J17U9pisXjQ/xSfKK9r8I6VeaNoMNjeyrI8ZO0r2HpQBu1WvLC11CAw3UEcqHsy5qzRQI4y7+GXh65fckDQkn+BuPyqa0+HPh+1kDC3Z8dmbNdbRQBXt7C1tFC29vHGB/dXFWKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigApCAQQRkGlooA+Y/iDpD6P4vu4jGESVvMQL0wfSuXr2b416Ohgs9VjU7wfKkPbHavGaldjR66hRRRTEFdh8MtY/sjxnbBn2xXI8l8+/T9a4+nwzPbzxzRkq8bBgR2IpPYadme8/FrSxNplpqnnkGB/K8o9CG5yPfgfhXkde/iSLxP4BZwscpuLMkB2wA+3jJ7c968A6cVS1Ias7BRRRQAUUUUAeg/CzXfserNpBhQpeEsZWkwVKqcADvn+vtXsdfNOjak2j6zaagqBzBIHKH+Idx+Wa+k4nEsSSDoyg9c9aBD6KKKACvnz4vaQbDxX9sVMRXS7s+pHWvoOvOvjBpH27wut4ikyWr54HY9amXcuG9jwCikzVyw0rUNUcJY2U05JxlEJH50w3KlGQOteg6V8H/EF9hrxorNPRjub9K9A0X4Q6FppSS733kq85k6Z+lK/Ydu7PF/CzX8HiKxubG2lldJVzsUngn+VfQ/i/QV8R+GZIiNlzEvnQkno4HQ8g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AooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooARlV1KsAykYII4Ir5w8RaLPoGt3FhOxfYdySYxvU9Gr6Qryn4uaUiT2Oqq7b5MwOp6YHII9OpoA8xooooGFFFFADo5XhlSWJykiMGVgeQR0NfQVs0finwRH5rpKbq1CykDA34+bjtzmvnuvVPhDeS7NRsnMpj+WWMEfIvUNj3PH5UPUE7O54lfWr2N/cWkgw0MhQj6GoPpXt3iX4Tza34nn1GC6jhgnYF0I5z3Ire0X4W6BpTrJJEbpwBkS8rnHJxUJs0fLe9zwCw0fUNTnWGztZJXboFWu20b4Q63qMay3TJaIT0f72PXFe72unWdiqrbW0UQVdo2qBxVqnZ9SeZdEcBovwl0HTZBJch7xtv3ZPu5xzxXZWWkafpyqLS0hhwoXKqAcD3q7RTSSE5NhRRRTJCiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACuU+I2nvf8Ag268oSs8DLMEjP3gDg59QASfwrq6ZNH50EkW4rvUrkdRkUAfL1FegSfCnU/7bNrFcr9g2hvtbqM9sjaDnIz3wDiu4074c+HbGOLzLT7TKoIZ5ju3Z9unHbjNAzxaw0XU9VSR7CxnuFjGWMa5/L169BXc6T8Jr2SeJ9Vuo4oMZeOI7nyG+7npgjPPb0r1a1tLext0t7WFIokAAVBgcDH9KmoEcP8A8Kr0AWTQBrrzSCPP3gt97I4xj24A4rqNG0az0LT1srFWWEMWwzEnJ61oUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAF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H4GvrTRbhbvRbKdBhXhU4znHFfJJ79uK+mPhpefbfAmnOT86oUYZzjBoRLOtooopiCiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooqjf6xp2mIXvb2CBR/fcCgC9RXnms/F/w/YApZs97KOMRjAz9a8+1j4va/qBZbMR2cR/ujLUDsfQlFef/CzxXJr2hG2v5/MvoGIJPVl7V6BQI8M+NejtBrNlqyL+6mTynP8AtDpXl1fSXxO0b+1/BtyFXMsH71Pw61820ikFKrMjq6khlOQRSUUDPqfwbqw1rwpYXu4MzRhX/wB4cGt2vI/gjq7SWd9pMjA+Uwlj55wev4V65TICsjxNpq6r4evLQruLRkqPcVr0EZGDQB8f3ELW91LCwIZGKkGo6674k6QdJ8YXIAwk37xce9cjSKCup+H+rtpHi20fdiOVhG/41y1PjlaGVJUOGQhh+FAM+wAcgEdDUdxEJraSInAdSuayfCWqrrPhmyvFbcWjGfrW2elMk+Stbt2tNdvoHxujmYZHQ89aoV0fj63Fp441ONc7BJuGe+ea5znvSKDp6Yr3n4MXyzeGp7XGHhlz9Qe9eDV658Eb0far+zbIOA6/1oBntFFFFMkKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAopCwUZJAHvWJq3i7RNGQm7vogw/gVsn8qANyjIHWvIta+NUSlo9Jsy57SS9PfiuKuPiF4k1vUbdHvPKjaVRsj4BGeAaB2PpKiorUlrWIk5JQZ/KpaBBRVW71GzsYy91cxxKO7NiuJ1n4taDppZLdmupB2TpQB6BVe4vbW0QtcXEcSjqXYCvCdY+MOs32UsY1tU9Rya4e+1jUdSctd3ksmexY0DsfRlx8RfDFtMYpNSj3ZxxzWvpviDStWTdZX0E3srjP5V8m4HepIZ5bWQSW8jRuP4lOKVwsfYNFeO/D74oPJJFpOtvz92K49fY17CCCAR0NMQtFFFAGN4qjv5PDl4NMmaG62Eo69RXy3ez3d1cyfb55ZpVYhjIxPPpX14QCMHpXzr8UPDTaN4mnvI4ytreNvBHTd3pMaOGAA6UUUUFHSeBNdOgeLbK4diLd32S/Q8Zr6dilSaJZYzlGGQa+PuhBHBFfRHwp8QjWfCiW80qtdWjGN177exP4UEs7i4iWe3kiYZV1KkV8o+IdPfSvEV/YyLtMUxx9DyK+sq8G+NGk/ZfEdrqSKQlzHsc9twpgjzSiiikUdZ8ONYOj+NLNy2Ipz5Mn49P1r6YByM18exyNDKkqEhkYMCPUV9U+FNXTXPDNjfr1kjG7/eHBpks2aKKKBHk3xo0cSWVtqiLyh2OfbtXilfU/jDSv7Y8MXlqFBYpuXPqK+WpY2hmkiYYZGKmkNDaKKKCj234Lax5unXGlu3MLblHsa9Xr5q+G+sf2R4utyz7Y5z5behzX0oDkAjoaZDPnb4uW4i8cSSD/lpGpI9DXCnrXqHxsgRNfspQgDPCRn15ry+kUgr0H4O3Qh8ZNG2f30RA+orz6uo+Hd01n4505xyrNsYexoBn05RRRTJCiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiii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fPFdr4y+Idx4ssLewWDyII8M/PLGuKx3/KgEFB4xRQeccUAfUfge5a68HabI0nmERBd30roa4n4VSrJ4FtArZ2lgR6c121MkKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAZNEs0LxsMqykGvlnxbpf9j+Jr20xhVkJX6GvqmvEfjVpHk31rqaLxJ8jnFA0eU17b8E9XM2lXmlO2TA/mIP9k9f1rxKut+G+sto/jSzO7EVw3kyZPGD0/WkNnf8Axs0fzdOs9XTrC3lP7g9K8Tr6m8ZaUNZ8J39pjLNEWT6jkV8tMpRyrcEHBoBCUh6UtFAz6S+GetLq/g+2y2Zbf90+fauyrwz4J6x5Gs3ulO3yzoJUHuOte4vLHGu53VR6k4pkMUjIIPQ141rPwjvdS8WXk8EscNjK3mA+meor1qz1Wx1CSRLS5jmaPhthzirlAHn2j/CTQtPCvdBrqQddxwK7Ox0bTtOQLaWkUWMcqozV6igAooooAK5Px34wg8K6O7K6/bpVIgQjOT71sa/rtn4f0qW+vJFVVB2gnlmxwBXzL4k8QXfiXV5b66c7ST5cZPCL6UDSKN9fXOpXst5dyeZPKdzNVejtRSKAc0datadp91qt9HZ2cTSTSEDCjOBnrV3xJ4fuPDWrtp9w25goYN6g0CMiiiigZ7P8EtZD2l7o8jfPE3mxj/ZPWvXa+ZPh1qw0fxtZys22ObML/j0/WvpoEEAjoaZLFooooEFcf8SPD513wncLDGGuYsSIcc8dRXYUjKGUqwyDwRQB8eujI7IwIYHBBpK7X4meG20LxPNPGuLS6PmRjH3T3FcSKRQvWu2+GXiVtA8RiB5MWl4wRwegboDXE0ZIZWBwykEEUAfXOo2kWo6bPayANHNGVP4ivk6/tGsNTu7NxhoJWTH0NfR3w78RjxF4aR2OZoCI5M9enWvJvi1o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0Aesat8RdB0ssguPtEo/hhGf1rnD8YYAxxpshXt83Irybp6UZyOtAz2zT/iro10VW4WS3LH+IcCu0sdQtdRtlntZkljboVOa+YPrnI64rW0DxFfeHb5Li0ctGD88RPDCgD6SrnvG2lf2t4WvIVXMiL5iY9RzV/Q9atdd0yK9tXBVx8y91PcGtFlDIVIyCMEUCPljGMg9RWjoGp/2Rr1ne4+WOQbvcHg1J4lsDpniW/tSpULKSvGODyKycdqBn1GtzCbdZjIojK7gxPGK83+I3i7S7jSn0q3YXEznqvRSPevNZdd1WeBYJL+YxKu3buwMVnnJOTknPegBM/8A669H+FOhST6lJq0qkRRDbGSOGJHWvPIXjjmR3TeinJTsa9z8HeKfD9zYw2FmVtZFGBC3GT7UAdlRRRQIK80+Lek+bYW+pIvzRNsc+x6V6XWR4n00ar4dvLX+JoyV47jmgD5uruPhbqv2LxG9o74juE4HuK4l0McjxtwVJFWNMvGsNVtrpTgxSA0DPp6iq9jcpeWMNwhysiBhVigQV5T8WdGkku7LULa3eR3HlPsUn6Zr1amsivjcoOOmRQB4FpPw98Qanh2t/s0XrNwfyr1bwd4PHhSGZBePOZiC2RgA+wrqcYooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAoIBBB6GiigD5r+JeiJovjC4WIfuZwJUGOmeo/OuPr2/41aOZ9MtNUU5MLeWw9jXiFSuxo+4UUUUxBXUfDzWP7F8Z2UrEiKZvJf6N0/WuXpySNDKkqEhkYMMeooY07M+gvirpMl5ocGoxCPFox8wkfMVbAGD6Z7V43Xvduy+Mfh7tURu93a4UOSFEgHGSPRgD+FeDyxPBM8UqFJI2KsrDBBHBBoTuiGrOwyiiimAUUUUAd98KtXe016XTWdBDdpu+Y4O9emPcgn8q9mr5r0LU5dG1u0v4UR3hkztfABB4IyenBPPavpJGDorqQQwyCDkGgQ6iiigArwP4x6L9h8SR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y3GeQRXS14D4G8V/8I3qZWcsbObiQDnafWvZbXxVol3biePUYNvfLgEfUUCNO7VXs5lfG0oQc/SvmO7RUvJ1Q7lWRgD6816741+INlb2Etjpc6z3EqlTIhyqgj1rxzvn15+tAyxYKz6jbLHyxlXGfXNfTluCLaMHrtFeDfD7RG1jxNDKyMbe2PmMccZHQV74BgAelAhs0azQvGwBVlIINfNOtWL6brd7ZsCDHKwGfTNfTNcN4j+HVv4g177e1y8MbqBIiDliKAPDmOAORX0T4K1NtU8LWc7hxIq7G3DByOKraZ8PfDumMrpZLLIP4pTurp4oo4UCRoqKOgUYFAD6xJPCWiS6g99Jp8LzSfeLDIP4Vt0UAQwWsFsgSGFI1HZRipqKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAK8i+Nejb7az1ZDyh8pl9uoNeu1z3jbSf7Z8J31qGAYJvXPqvNJ7FRep8uUUrAqxU9QcUlAwooooAktp3tbqG4jOHicOMHHQ19NTj/hLvATLbeWXvLYFfMyVDcHt6EV8w17t8GNZF34fn0x2JktHyMn+E0uo90eVOjRuyOpVlJBB7GkroPG2kw6N4ru7W2ikjtzh4wwOMEAnaT1GcjPsfSufqiAooooAK2fCeoLpfinT7qSXyollCyPgHCng9eg55PYVjUUAfUYIYAg5B6GlrmPAGrx6t4TtcM5mth5E28kncO+e+Rg+2cdq6egQUUUUAed/GDRm1Dwut5GMvZvuI/2T1r5/r611qwXU9Gu7JgCJomXn1xXyjeWz2d7PbSAhonKkH2NT1NN4kFFFFMQUe9FFAH0l8NNUXV/BVsJCHeIGJw3PSvH/ABDZLp3iLULRVVUinYKqnIC5yB+WK6P4K6wYdSu9KdvlmXzFHuK1fizotvbXNpqsK7JLgmOUAcMQMg/XrSjtYJ737nmtFFFUSFFFFAFrTr6TTNTtr6IAyW8iyKCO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2Kn8KjzzivbtV+D41XxHdXzah5VtM28Iicg9xXRaP8L/AA3pDK/2T7RKBjfMd1Smy3a+58/6doWq6syix0+eYN0ZUOPzruNG+Des3uH1GaO0T+6PmavcGfT9Lg+ZoLaJRnnCgCuS1j4q+HNL3JHO11KONsIyPzpN92NeSDR/hV4c0sK0sBupABlpjnn1xXY21vbWUS29vHHEg6IoA/SvEtY+NOpXQaPTLNLZT0dzubFc3pHjbWB4os7++vpZUEgDIWwuPpRe2qQWvo2d58W9Ljg1Kz1JN++5UpJx8vy4xz24PT2rzivevHsA1DwLeOmz5EWcFhnABzx744/GvBaszCiiigAooooA9w+GWrQ3/haO0EkjXFkdkgck4BJK4OOmOMdsV2lePfCbU47fWbnT5ZmX7THmJM/KzLyfxx/I17DQIKKKKACiiigAooooAKKKKACuT8b+Em8U21skMqxSxPnewzxXWUUAef6T8KdJtAGvne6k9zhfyrtrDTbTTLcQWcCRR+ijrVqigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAK8S+NOiiG/ttUihwso2SOOhYdK9trkviRpA1bwbdqGw8A85ffHakyo72PmiijGCQetFAwooooAtaZfS6ZqltewnDwyBx+fNfR3iTTU8YeCUaF8SbFuYeeCwU8H8CR9cV8znpX0J8JdUXVPBgtJTue2YxMD/d7fpS6hvE8bPBIorZ8V6YmkeJ76ziiaKFZCYlb+6eRj29KxqokKKKKACtjwvrb+HvEFtfqpZAdkqAZLIeoHv3HuBWPRQB9RI/mRq4BAYA4I5FOrF8JXgvfCWmT5BP2dVOG3cr8pyfXjmuV8SfFnTNFuZrO3gkuLqJtrDGFB96TdhqLex6JVa71GzsYzJdXMUKjnLsBXgWrfFzxDqAdLby7SJv7oy2Pr/WuLvdTv9SlMl7dzTse7uTSux8qW7PfdZ+LPh7TQyW8pu5QcYiHH5155rXxf1vUN8diiWcZ4BHLV51gClotfcalbZF2/wBZ1PVJC97fTzEnOGc4/KqIAHSlop2sJtvcKMkEEdRRRQB9LeDL8eJfAUSSykSPA1vIy/eXgjP1xXjGs6VcaJqs9hcqQ8TYBxww7Ee1dd8FNZVJrvSJG5f95GD+tWvi7ZlNWsLwA7ZITG2I8DKnPLdyQenbFKO1gnvfuecUUUVRIUUUUAWLC6NjqNrdhd3kSrJj1wc4r6VsruO/sLe8h3eVPEsqbhg4YZGfzr5ir3b4capHqHhG3hVnMtoTFJvJPfIwfTBH06UCOuooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKZNEk8LxOoZHUqQe4NPooA+UPEmmnSfEV9ZYAEcpC4ORjPFZVeofGfRvs2s2+pxxbY502uw6Fh/8AWry+pRo97hRUkEE11IEt4XlY9kUmut0r4YeJtU2sbVbaMjO6Y4P0xRdAk2cdXpHwa1g2niWfTmY+XdR5A7BhXTaN8FNPgKSapeSXLAconyrmu/0jwvo2hgf2fYQwsM/OF55680asLpHmnxY0l7fW4NUSECG5jCPICTmReOew+Xbj6GvPa9/8ceHm8ReHZIIQTdQnzYBnhmHb8RkfWvAKogKKKKACiiigD1v4RXzSadqFi24iKRZFJfIAYdAvbkZz71538VtI/szxpNMqYju1Eo9M96l8J6/N4d12G6RXkiY7Jok6up9Bnk+ld38ZdHF54ci1NAfMtXGeOqmpl3Kh1R4RRRRTAKKKKACiiigAooooA3vBerHRfFdjd5+TzAr89jxXvHxFtft3gm5kUr+6KzAsueAe3oeev1r5pDFWDDqDkV9OeGZ08S+AoI5ZHH2i2MMjLwwyMEj3pbMb1j6HgdFd7B8J9be4dJri1ijVlw4YtvBPOBjOR74rrLP4U6HAo+0yXFwxQAkvtAYdWAHTPoc1RB43bWs95cJBbRPLK5AVEGSSTiuhsfAHiS+VWGnmFWDEGc7OQcYI6g+mQK9ystJ0/Tggs7OGEopRWRBkKTkjPXGecVcoEecaL8KLOO2D6vNJLO2DsibAT29/Q13thptlpdsLexto4Ih2Qdfqep/GrVFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAcx458LN4s0RbOOURypIHVj0965bSPgtpVsUfUbqW6cclR8qmvUKKVilJpWMrS/Dmk6PEEsbGGIeoXmtUADpRRQlYTbe4UUUUxBXzbr+n3ema7d2t7IJLhZCzyD+Mnnd+Oc19JV4z8VdHktdej1NIQLe6QKzrk5kX17DIxj6GgDgaKKKBhRRRQAV7vp8kHi34diJUID23kMrjo6jB+ozXhFezfCrVWvNAmsHWMGzfClSASrZPIHvnnvSauCdnc+fZ4HtriW3kGHjcow9wajrsPiZo39keM7oqpEV0fOX0yetcfSTui5KzCigZJwBk1p6b4e1XV5lisrKWRm6YWncSTexmUdelel6P8G9WvEWW/njtVJGU6tj1r0DTPhT4csMNJC9wwwcyNxkdfwNK7HZLdngWn6LqOqziGytJZnPZVrudF+D+sX8aTXsiWsbHlW5YD1xXuttYWlkoW2t4ogAF+RQOB0qxRZ9RcyWyPPNH+EWh2KK15vupQc8nC/TFd7a2kFlbpBbRLFEgwFUYAqainZEuTYUUUUxBRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAVzPj7SpNW8JXUcTKHg/fjcBztBJGT047101RzxLPbyQuqssilSrDIIIxyKAPl+ip723a0v7m2ZgzQytGSowCQSOBUFAwopQCzBQCSeAB3rV0zwzrOsI8ljYSyxocM+MAHPv1I9BzQBk10vgTVptK8VWgSUJDcOIZQ2cMCeOB3z0rprP4Q3LoDeanHGxTpHHu2vnpyRkY+lb3hr4b2+i6rJe3U0d0FJEMTRghRkFWyejDB6UAVfin4QvPEdrZzabEJLqFyCOm5TXJaJ8Gr+6iWbUrhbYEjMeMtjv+Ne5UVPKVz6bHG6b8MfDengH7IZnG35pGzyP8a6yC1t7ZFSCFI1UbQFUDj0qaimkkS5N7hRRRTEFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQB5D8SPCuotrT6vbQJJbzlI8RZLhtuMsPw6/SjQvhTdXlsZtWuGtCy/JFGAWB4wW/Xj6c169RQBy+jeAdC0a4NxHbmeXgqZzuCfQdPfnJ966cKBnAAzycUtFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQB//2Q==","backdrop":"data:image/png;base64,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//X//v9IBnwHF9jwPVxgAwAAAAAAAAAAAAAAwFVxgQ0v4AIbvud/+f/9Pz8xAAAAAAAAAAAAAAAA4Er++//+L77kjxDFHi6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAAAAAAAAAAAAYAgusAEAAAAAAAAAAAAAAAAAhuACGwAAAAAAAAAAAAAAAABgCC6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAAAAAAAAAAAAYAgusAEAAAAAAAAAAAAAAAAAhuACGwAAAAAAAAAAAAAAAABgCC6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAAAAAAAAAAAAYAgusAEAAAAAAAAAAAAAAAAAhuACGwAAAAAAAAAAAAAAAABgCC6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAAAAAAAAAAAAYAgusAEAAAAAAAAAAAAAAAAAhuACGwAAAAAAAAAAAAAAAABgCC6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAAAAAAAAAAAAYAgusAEAAAAAAAAAAAAAAAAAhuACGwAAAAAAAAAAAAAAAABgCC6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAAAAAAAAAAAAYAgusAEAAAAAAAAAAAAAAAAAhuACGwAAAAAAAAAAAAAAAABgCC6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAAAAAAAAAAAAYAgusAEAAAAAAAAAAAAAAAAAhuACGwAAAAAAAAAAAAAAAABgCC6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAAAAAAAAAAAAYAgusAEAAAAAAAAAAAAAAAAAhuACGwAAAAAAAAAAAAAAAABgCC6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAAAAAAAAAAAAYAgusAEAAAAAAAAAAAAAAAAAhuACGwAAAAAAAAAAAAAAAABgCC6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAAAAAAAAAAAAYAgusAEAAAAAAAAAAAAAAAAAhuACGwAAAAAAAAAAAAAAAABgCC6wAQAAAAAAAAAAAAAAAACG4AIbAAAAAAAAAAAAAAAAAGAILrABAAAAAAAAAAAAAAAAAIbgAhsAAAAAAACA/4NdOxYAAAAAGORvPYw9xREAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAABC7diwAAAAAMMjfehh7iiMAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAuBDQAAAAAAAAAAgIXABgAAAAAAAAAAwEJgAwAAAAAAAAAAYCGwAQAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAAC4ENAAAAAAAAAACAhcAGAAAAAAAAAADAQmADAAAAAAAAAABgIbABAAAAAAAAAACwENgAAAAAAAAAAABYCGwAAAAAAAAAAAAsBDYAAAAAAAAAAAAWAhsAAAAAAAAAAAALgQ0AAAAAAAAAAICFwAYAAAAAAAAAAMBCYAMAAAAAAAAAAGAhsAEAAAAAAAAAALAQ2AAAAAAAAAAAAFgIbAAAAAAAAAAAACwENgAAACD27ii5jWrR9/BajvMEVYRH6iQQgdmv+I6AMALCCBJGAHcEO3cEwAgwI7hhBCgzMK8QUMA5xeMOdTj3BcfrLjtxw2GHqC3b+svW91Wt3e3OFrV6SZZl+VctAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQIWADAAAAAAAAAAAgQsAGAAAAAAAAAABAhIANAAAAAAAAAACACAEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgRsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBCwAQAAAAAAAAAAECFgAwAAAAAAAAAAIELABgAAAAAAAAAAQISADQAAAAAAAAAAgAgBGwAAAAAAAAAAABECNgAAAAAAAAAAACIEbAAAAAAAAAAAAEQI2AAAAAAAAAAAAIgQsAEAAAAAAAAAABAhYAMAAAAAAAAAACBCwAYAAAAAAAAAAECEgA0AAAAAAAAAAIAIARsAAAAAAAAAAAARAjYAAAAAAAAAAAAiBGwAAAAAAAAAAABECNgAAAAAAAAAAACIELABAAAAAAAAAAAQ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ADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANCHABgAAAAAAAAAAQBMCbAAAAAAAAAAAADQhwAYAAAAAAAAAAEATAmwAAAAAAAAAAAA0IcAGAAAAAAAAAABAEwJsAAAAAAAAAAAANPH/2yXLX7YEclYAAAAASUVORK5CYII="},"extra":{"pages":762,"masks":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQIDBAUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyAhIiMkJSYnKCkqKywtLi8wMTIzNDU2Nzg5Ojs8PT4/QEFCQ0RFRkdISUpLTE1OT1BRUlNUVQVWVwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWFlaAABbXAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABdXgAAAAAAAAAAAAAAAABfYAAAAABhAAAAAABiAAAAAAAAY2RlAAAAAAAAAAAAAAAAAAAAAAAAAGYAAAAAAAAAAAAAAGcAAAAAAABoAGkAAGprAAAAAABsbW4AAAAAAAAAAAAAbwAAAAAAAAAAZQAAAHAAcQBycwB0AHVwAAAAAAAAAAAAAAB2AAAAAAB3eAAAAAB5AHp7AAAAfH0AfgAAAAAAAAB/AIAAAAAAAACBAAAAAAAAAIKDhIUAAAAAhgCHAIiJiouMjQCOj5CRkgCTlJWWl5iZmpucnZ6foKEAAAAAAACiAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAKOk8AAM//////8AAAAAAAAAAAAAcP4BAAAAAAAAAAAAgP/g///////+///////v/////3///////w//////DwD//////3/////////////////////////////////////////////v/////////////////////////////////////////////////////////////////////////////////////////////////////////////wAAAAAAAAAAdICEgEvCqhBXBKIMvP30v78EwXIIhNNzAJEFHMXiElf9GXwwCnOqyrcfVABGbaYn51Rt1xYo33/HO3wKtRj1uv9P62idiP+rdy7f69/vPzfe3v//V+z78/9/v/s/j9f3P/f7//3//3+E1I3r24YExNjMG+XKZxDHLmX91+xXlkAwmjnQ7pQ2UPDLrK9deftf+f72F/DA8T939bp+7//+OZ5eHtm0u/8xVTgRKyA1RHqLxd9ak7y/d/nALXSGABDEpQgQFzQEyaS28gLkq/4RxqonitEnQOVWKAxACR+Y80s9fez3Yit0L6X5nu8Nix+mYHDtTH//VZXPzaFPhWJTn/ws/zZnz6l1/49v7OvgveefP/f/939/7//7bxPo18wZp/j/b/cI9rF6C3wDrFA354Pn8/cglev+8zfLWO5f79g619297Pve/+/P7b7f5/+/1P3zOf/8/+/d/93/76e2/Wtfj2lPEW3oaTQN+tr/p9wh2jO9xzD7tb/zYMrX7v91Bez1btb9qe+++d/7e/sPe///+/P/+9O++e2r7rT1/f///T////9r//7/RECD6dTbRGRXgIDzhhwL7/Ifzb7+YK15jcpL7+0A2DDcvZQ//Xn5zizg88VVXu33+/2N2v73M7+vty+d759/4//W/2Xv//v//93//3//39//lxk0YZ+RbozAP599xsvvz7f5/6NCLnMEKR7fF7z/+bH3//ovO+ByVXYeWf3p/v8S3qnJdOVI4Frs/Zpfz4dNONxsk90WgBuLxRxw32fx19rZY0C2QOfNq1O2Runmn/PdSj4Epvm8HN97Jvf/f/+q3d97/l7//7fv33/sf7/78un/v//ff78CGHLJq2cfdITh9jcBti3u+RFyyObdRQuIImATDCUPeby9E8By+9mTBd4/cZ0983oouv5SiGaqrx26v/TZq17YZ+anvMvvWw36675/3f/4S/+Zve+NXuran3q+q/////79+/7fN48032ydlbPnav9/53RlTVX+zYUnO/8aDDz7sivHXV5eja/1ZwN7rT4uu2vvPd9/vu+9////xb/9Yi3+0E5Xv0LN27IstC/cWFIvbfVeilNSFv7lf+CI2m3kX14gNd/9+XOMgKjE/wD0L/+Vf3f/O17W//rV2/r2v9zp3Zf6f+7f7l37/2+btrd97Crcz+Z/1m33/avud/7f+1//+39+/Xrdn2///vTd//3t7r98//7l//////////////////9g/3u5N+3//QP7/+Uh0bPz/ftHf9lXA/X9c9fdH1+EcCk4yt44+U4H7PiqnZFs5nUFkfEEz+kGt9AyFIJtp3uxX7PRhRUS4am2OW/u26zFFyQw234O572crKd15d+LLNvEVev655+ndv+3/z+Xff5uW3sp03l3RTuI/O/9u33H/+5Rtb8/1/+uu5/r6u+M/+99/7f9+v35v/w///////3z9//f/f9v/7//R54u3rmLzf8HdcTw+v90L0R/3f/5lvi/f7z/36v/ry++89rve+98/u7X/fe/z/9ev//9v///3//qHFR/zrtVOT3bOexT+3//Ty784Z56vfwMYOL1uxeH2aFtPP/fev/+T/+/b7W9d/s1cvP6WPy9Xt37/5d5/vObqobv/f9fIf/fPr90t/6vf/z/+///+6+iPy9/71/1aN9EULLeJu/hn/vrfLd3KVnEJ8CMQ9iLtiPy7G3U6150itHGLvbPr6/3d/+WK7a1/e+/6X+bGih23z/prG3U/3m6XB/qdP/885Hm/x3Oj/l/WunWV//ff+dThbce+M0pShfNbqBerxrf/4N/73+NdWJV/+C93fHO/f/ua/vd//e/7//vo7z8NwNaXn/6zHv/+3//95G01dl+J1X+1rKXb7v2/3dFv/99////Lnik3hlOns73f//3vz2WX/9Zp3LNtY6i9apfZajS+r9Ztd7fTs85wO3+Pe/12Z27fa9/Z79/P/v/fvzf/////+fH//1ZDsu78Y1dyh9t/n7/9v/7//96d/////////+/f///////v7////////////////////////d9//////////v//3cAQBAYAABAABAQAAIABAFAAACA+sv/THr5uOm9/avvG21/+kzdq89+nL3054THCuwa+BVWs8Pr+v/5/X8m5bdCyBFpC6CPP4FNQKDKuxmguv9vub6/4sT5Xp3sAfp6/ca3+vfzsOv//3fL56eIz+on8UIEtG91/3r/PuIZ6xJ5TI0AZJxtAkEmhHdt9QEsTeN/RoXoNn3oIwQAf8afvfOm/vAgyFxrr07c+fjcpQf9zg/+/c6//33h9cWV+nukf+39f+tY7dm0X5bv/m//73V7/ed/wPf4v73v/uuxT3//5+86fv39fdbv7/3/d9//vf9//f/u/x/su/un/QH4w9fPZ2iM+y4x7DTvneC8cthTqtG9bTd/rHf9xr+uh9PWd3//RtfbvvPx9967/733+5f3+f/77c7Pb/3BpHofyda77+vXfe+Zvct8w/7krPv78vHd867/7f//P7///3e1/////////wkguKuXd/f/fv///////7///v///////f/59/////////////////9/////v/////////+/7////////wAQAgiAAAEAAAQAAAACAEAAAAD/Pe3f+/nz9/jb6e/+////////////////////HwEAAAAAAIaAINcG/83z7X/3/8Uqpyc9E+diV9Dfae8f8ynd2Wjw+f2/TapvXX/ur/9n+/v/v////////////////////////z8EAAABEAQg9/S8nUm+xASLkHbcgFEoE7gfn6ZpX3D2057PX/L2VdWxK4SwTTt0xzlW757r//+983/9/bcBepvBKQgcX8X48/Mbz/t/Cf3v////////////////////////7///v////7/////+/////////////////7////////v///9///////////u/////////////////v///////9///HwBCAQAAAACAgBgEQAAACAAAABCBAAggCAkgBAFAsH//////////////////EACAgAAISfm7gUcKxM53aegL/59Wbux//7aNDA3b//54N70sHLev/9v6vP//s7XY/afv39fp/vZX6///////P8GX////////////////////HwAASCQCCP////+/0Th//v///9/+//+//////8//VwAISwxSAPzf/v//////////////////////////////DwQACGIwAkD+POrY5/V+vVf/9fd+93/3f/vnQVzt////////////////////////////////////////////////bxmWyCMAlADCBwMGDPv///////9/kEARGAEgXaInwPQ/e/bzX7//75bvHe1GWnn/pf+Xdv36b3+V7//8/////38G4P9x/v//////////////bhzg5wCwvgaIRQxA/EFczjFcKtkgQKBtYQAB958CMqzk9RqBm4O4BYAKAHAAAAAAAAAAAAAAAAAAAAAAAAAAAB8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/AwAA//////f/fw8AAAAAAAAAAAAAAAAAAAAAAAAQCP9z/v//R////5f///////////7//3/8/PwcX38AAP8f//////////////8f/////////x8AAAAAAAAAAAAABwD//////w//AQMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAIAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAACAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAQAAAAAAAQAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAICAEgAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAIEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQQAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAACAAYABAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAQAAAAAAAAAAAAAACIAEIAAAAAAAAAAAAAAAAAAAAAAQAAkAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAgIBAAgBgAAAAAEAAAAAAAAAAAAAAAAAAAMAIAAAAAACAABAAAAAAMMAVAAAAAAAAAAAAAAAAYAAAIAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAgAAAAQAAAEkAEABAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAIAEAAAQCAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAIAAAAAAAAAAAAAAAAAAgAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABgAAAAAAAAAAAAAAAAAAAAIAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAgAAAAIAAAAAAAAAAAAAAAAAAAAQAAEAABAAAAAAAAAAAAAAAAAAgAAAAAAAAAAACBIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAECugAABAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQAAAAAAAAAAAAAAAAAIAAAAAAAgAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABCAgAIAIAEACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABEAAAAAAAAAAAAAAAAAAIAAAAAAAAgAAAAAAAAAAAAAAAAAAAGICiwJEAAwQkkgRAAAAAAAAAoABQAAAAAAAAAAAAAAAAAAAAABAgAAAAAAAAAAAAAAAAAAAAAAAAGCgDAQAAAAAAAAAAAAAAAAAAACoAYABYQAAAAAgAAAAAAAAAAAFSAQAAAAAAAAAAAAQAAEIAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAARAAAAAAAEAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=="},"footerXml":"<w:ftr xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\" xmlns:o=\"urn:schemas-microsoft-com:office:office\" xmlns:v=\"urn:schemas-microsoft-com:vml\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:wps=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\"><w:p><w:pPr><w:pStyle w:val=\"Footer\"/><w:jc w:val=\"center\"/></w:pPr><w:r><mc:AlternateContent><mc:Choice Requires=\"wps\"><w:drawing><wp:anchor distT=\"0\" distB=\"0\" distL=\"114300\" distR=\"114300\" simplePos=\"0\" relativeHeight=\"251659264\" behindDoc=\"0\" locked=\"0\" layoutInCell=\"1\" allowOverlap=\"1\"><wp:simplePos x=\"0\" y=\"0\"/><wp:positionH relativeFrom=\"margin\"><wp:align>center</wp:align></wp:positionH><wp:positionV relativeFrom=\"paragraph\"><wp:posOffset>89535</wp:posOffset></wp:positionV><wp:extent cx=\"1901190\" cy=\"1828800\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:wrapNone/><wp:docPr id=\"1\" name=\"文本框 1\"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:graphicData uri=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\"><wps:wsp><wps:cNvSpPr txBox=\"1\"/><wps:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"1901190\" cy=\"1828800\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom><a:noFill/><a:ln w=\"6350\"><a:noFill/></a:ln></wps:spPr><wps:style><a:lnRef idx=\"0\"><a:schemeClr val=\"accent1\"/></a:lnRef><a:fillRef idx=\"0\"><a:schemeClr val=\"accent1\"/></a:fillRef><a:effectRef idx=\"0\"><a:schemeClr val=\"accent1\"/></a:effectRef><a:fontRef idx=\"minor\"><a:schemeClr val=\"dk1\"/></a:fontRef></wps:style><wps:txbx><w:txbxContent><w:p><w:pPr><w:pStyle w:val=\"Footer\"/><w:jc w:val=\"left\"/></w:pPr>%%FIELDS%%</w:p></w:txbxContent></wps:txbx><wps:bodyPr rot=\"0\" spcFirstLastPara=\"0\" vertOverflow=\"overflow\" horzOverflow=\"overflow\" vert=\"horz\" wrap=\"none\" lIns=\"0\" tIns=\"0\" rIns=\"0\" bIns=\"0\" numCol=\"1\" spcCol=\"0\" rtlCol=\"0\" fromWordArt=\"0\" anchor=\"t\" anchorCtr=\"0\" forceAA=\"0\" compatLnSpc=\"1\"><a:spAutoFit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape id=\"_x0000_s1026\" o:spid=\"_x0000_s1026\" o:spt=\"202\" type=\"#_x0000_t202\" style=\"position:absolute;left:0pt;margin-top:7.05pt;height:144pt;width:149.7pt;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-wrap-style:none;z-index:251659264;mso-width-relative:page;mso-height-relative:page;\" filled=\"f\" stroked=\"f\" coordsize=\"21600,21600\"><v:fill on=\"f\" focussize=\"0,0\"/><v:stroke on=\"f\" weight=\"0.5pt\"/><v:imagedata o:title=\"\"/><o:lock v:ext=\"edit\" aspectratio=\"f\"/><v:textbox inset=\"0mm,0mm,0mm,0mm\" style=\"mso-fit-shape-to-text:t;\"><w:txbxContent><w:p><w:pPr><w:pStyle w:val=\"Footer\"/><w:jc w:val=\"left\"/></w:pPr>%%FIELDS%%</w:p></w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p><w:p><w:pPr/></w:p></w:ftr>"}});
// Word supplies Flat OPC, the desktop supplies a ZIP. Both use wordSource's
// paragraph classifier, exclusions, table analysis and signature detection.
// Return only strings and offsets so the pane can release the full XML.
function originalFields(source,host){
 const {body,styles,settings}=wordSampler.parseParts(source);
 const doc=body.ownerDocument.implementation.createDocument(body.namespaceURI,'w:document',null);
 doc.documentElement.appendChild(doc.importNode(body,true));
 const m=wordSource.describe({doc,xml:name=>({'word/styles.xml':styles,'word/settings.xml':settings})[name],
  rels:new Map(),headers:new Map()});
 const fields=[],out=[],byText=new Map(),seen=new Map();
 const plain=s=>String(s).replace(/\r\n?|\v/g,'\n').replace(/[\u0007\n]+$/,'');
 const hostText=host.map(plain);
 const originals=m.paras.map(p=>plain(p.text()));
 const aligned=originals.length===hostText.length&&originals.every((v,i)=>v===hostText[i]);
 hostText.forEach((s,i)=>byText.set(s,byText.has(s)?null:i));
 for(const s of originals)seen.set(s,1+(seen.get(s)||0));
 const kind=m.purpose;
 const isLetter=kind==='工作联系函';
 const intro=m.body.filter(p=>p.text().trim()).slice(0,6);
 const formHeader=m.meeting?m.tables[0]:m.header;
 const isSalute=p=>!isLetter&&intro.includes(p)&&!p.cell&&p.role!=='title'&&
   /^(?:尊敬的|亲爱的|各位|致[：:]|主送[：:]|各[\u3400-\u9fff]{1,20}[：:])[^。；]{0,65}[：:]$/.test(p.text().trim());
 const columns=new Map();
 if(m.sheetKind||m.contractType||m.meeting){
  // Reuse the desktop template engine's table label and signature guards.
  wordTemplate.suggest(m);
  for(const t of m.fields)if(t.p.cell&&t.columnName&&!/签|章|审批|批准|审核|复核人/.test(t.columnName))
   columns.set(t.p,t.columnName);
 }
 const metadata=formHeader?.rows;
 let skipped=0;
 const holder=(p,label,match)=>{
  const text=plain(p.text()),i=aligned?p.index:seen.get(text)===1?byText.get(text):null;
  if(!match?.trim()||i==null||!text||text.length>30000||fields.length>=200){skipped++;return}
  const start=text.indexOf(match);
  const full=match===text;
  // Word's Find syntax interprets ^ codes. Only use literal, unique short
  // fragments in composite paragraphs. Full paragraphs have their own range.
  if(start<0||(!full&&(match.length>240||match.includes('^')||text.indexOf(match,start+1)>=0))){skipped++;return}
  fields.push({label,role:p.role,index:i,text,value:match,full});
 };
 for(const p of m.paras){
  const v=plain(p.text()),s=v.trim();
  if(!s||p.omitted)continue;
  if(!p.editable||p.pictures().length||wordStyle.all(p.node,'bookmarkStart').some(n=>wordStyle.attr(n,'name')!=='_GoBack')){
   skipped++;continue;
  }
  if(p.cell){
   if(!p.header){
    if(columns.has(p)&&p.parts.length===1)holder(p,columns.get(p),v);
    continue;
   }
   let found=false;
   for(const [r,row] of (metadata||[]).entries()){
    for(let c=1;c<row.length;c+=2){
     if(!row[c].ps.includes(p)||isLetter&&c>=5)continue;
     const who=r?'收文':'发文';
     const title=isLetter?who+(c===3?'经办人':row[c].ps.indexOf(p)>0?'部门':'单位'):p.label;
     if(/签发|签收|签名|签字|盖章/.test(title))continue;
     for(const [n,t] of p.parts.filter(t=>t.kind==='text').entries())
      holder(p,isLetter&&c===1&&n?who+'部门':title,t.value.trim());
     found=true;
    }
   }
   if(!found)skipped++;
   continue;
  }
  if(p.role==='meta'){
   const code=/文件编号\s*[:：]?\s*([^\s]+?-\d{4}-\d{1,2}-(?:\d+|_+))(?=\s|紧急程度|$)/.exec(v);
   const day=/发文时间\s*[:：]?\s*(\d{4}\s*[.年/-]\s*\d{1,2}\s*[.月/-]\s*\d{1,2}日?)/.exec(v);
   if(code)holder(p,'文件编号',code[1]);
   if(day)holder(p,'发文时间',day[1]);
   continue;
  }
  if(p.role==='title'&&isLetter)continue;
  if(isSalute(p)){holder(p,'称谓',s.replace(/[：:]$/,''));continue}
  const labelled=/^(会议地点|会议时间|参会人员|会议主题|主持人|记录人|报事事项|报事地点|缓急程度|资金来源|现场联系人|联系方式|整改时限|整改要求|涉及范围|时间安排|发文单位|发文日期|落款日期)\s*[：:]\s*([^\n]+)$/.exec(s);
  if(labelled){holder(p,labelled[1],labelled[2]);continue}
  if(p.role==='title'&&!isLetter&&p.parts.length===1){holder(p,kind==='Word 原稿'?'标题':kind+'标题',v);continue}
  // Legacy letters pasted with Shift+Enter can hold a whole body in
  // one paragraph. Only group ordinary soft breaks, never page boundaries.
  if(isLetter&&p.role==='body'&&v.includes('\n')&&!v.includes('\t')&&p.parts.every(t=>t.kind==='text'||t.value==='\n')&&
    !wordStyle.all(p.node,'br').some(b=>['page','column'].includes(wordStyle.attr(b,'type')))){
   holder(p,p.label,v);continue;
  }
  if(/^(?:签发|签收|签名|签字|审批|盖章)[：:]/.test(s))continue;
  if(p.role==='subject'&&!s.includes('\n'))holder(p,'主题',s.replace(/^主题\s*[:：]\s*/,''));
  else if(p.role==='greeting')holder(p,'主送称谓',s.replace(/^致\s*[:：]\s*/,'').replace(/[：:]$/,''));
  else if(p.parts.length===1)holder(p,p.label||'文字',v);
  else for(const t of p.parts)if(t.kind==='text'&&t.editable&&t.value.trim())holder(p,t.label||p.label,t.value.trim());
 }
 const recipient=fields.find(f=>f.label==='收文单位');
 const greeting=fields.find(f=>f.label==='主送称谓');
 for(const f of fields){
  if(f===greeting&&recipient&&recipient.value===f.value)continue;
  const pair=f===recipient&&greeting?.value===f.value?[f,greeting]:[f];
  out.push({label:f.label,value:f.value,targets:pair});
 }
 const style=m.sample?.style;
 return {kind,fields:out,skipped,paragraphs:host.length,style:style?wordStyle.description(style):''};
}

// These adapters bind desktop form models to named controls. The forms and
// the mathematics still come from the desktop sources. No recognition on
// an uploaded document implies permission to install or update controls.
const letterFormBindings=(()=>{
 const daily=dailyReport,project=projectDocs,token=wordTemplate.token;
 const names={project:'项目名称',month:'汇报月份',day:'汇报日期',...Object.assign({},...daily.sections.map(s=>s[1])),
  urgentClosed:'加急累计正式销项',urgentOpen:'加急尚未销项'};
 const rowCount=3;
 for(const [i,key] of daily.sales.entries()){
  for(const [k,label] of Object.entries({Total:'累计问题',Closed:'正式销项',Open:'未销项',Rate:'销项率'}))
   names[key+k]=daily.salesNames[i].slice(0,2)+label;
 }
 const outputs=new Map(),numbers=new Map(),pairs=new Map();
 function pair(total,done,open,rate,key='count'){
  const spec={total,done,open,rate};
  numbers.set(total,key);numbers.set(done,key);
  pairs.set(total,spec);pairs.set(done,spec);
  for(const k of [open,rate])if(k)outputs.set(k,spec);
 }
 for(const [key,total,done] of daily.balances){
  const rate=daily.ratios.find(([,a,b])=>a===total&&b===done);
  pair(names[total],names[done],names[key],rate?names[rate[0]]:'');
 }
 for(const key of Object.keys(names))if(key!=='project'&&!outputs.has(names[key]))numbers.set(names[key],key);
 const work=Array.from({length:rowCount},(_,i)=>{
  const row=['施工单位','工种','累计','销项','未销项','销项率'].map(s=>'明细'+(i+1)+s);
  pair(...row.slice(2));return row;
 });
 const keys=s=>Array.from(s.matchAll(/\{(\w+)\}/g),m=>names[m[1]]);
 const slots={dailyTitle:[names.project,names.month,names.day],dailyUrgentRates:keys(daily.urgentProgress),
  dailyFirm0:['需协调施工单位','涉及范围'],dailyFirm0Issues:['问题一','问题一条数','问题二','问题二条数','协调涉及户数','协调问题合计'],
  dailyFirm0Reason:['需协调原因'],dailyFirm0Request:['请地产协调事项','反馈月份','反馈日期','反馈时限']};
 for(const [i,section] of daily.sections.entries())if(section[2])slots['daily'+i]=keys(section[2]);
 for(const [i,key] of daily.sales.entries())slots['dailySales'+i]=['Total','Closed','Open','Rate'].map(k=>names[key+k]);
 for(const [i,k] of slots.dailyFirm0Request.slice(1).entries())numbers.set(k,['dueMonth','dueDay','dueHour'][i]);
 for(const k of slots.dailyFirm0Issues.slice(1).filter(k=>k!=='问题二'))numbers.set(k,'count');
 function dailyModel(d){
  d.daily.project='';d.daily.workRates=work.map(()=>daily.workRate());
  const {m}=project.emptyForm(d),cursor={};
  for(const item of m.items){
   if(item.rateGrid){
    work.forEach((row,i)=>item.rows[i+1]=[String(i+1),...row.map(token)]);
    continue;
   }
   if(!slots[item.field]||item.role==='heading')continue;
   item.text=item.text.replace(/_{2,}%?/g,()=>{
    const i=cursor[item.field]||0;cursor[item.field]=i+1;
    return token(slots[item.field][i]);
   });
  }
  for(const [key,labels] of Object.entries(slots))
   wordArchive.ensure(cursor[key]===labels.length,'日报字段与当前排版不匹配，请更新文书助手。');
  return m;
 }
 function numeric(title,raw){
  const key=numbers.get(title),value=daily.digits(raw.trim());
  if(!key||!value)return value;
  if(!daily.valid(key,value))return null;
  if(['month','dueMonth'].includes(key)&&(+value<1||+value>12)||
     ['day','dueDay'].includes(key)&&(+value<1||+value>31)||key==='dueHour'&&+value>23)return null;
  return value;
 }
 function calculations(title,source){
  const spec=pairs.get(title);
  if(!spec)return;
  const a=numeric(spec.total,source(spec.total)),b=numeric(spec.done,source(spec.done));
  if(a===null||b===null)return {invalid:'请检查这组数值，仅填写非负整数。'};
  const value=daily.tally(a,b),updates=new Map([[spec.open,value.open]]);
  if(spec.rate)updates.set(spec.rate,value.rate);
  return {updates,note:a&&b&&+b>+a?'销项数超过累计数。请核对原始数据。':''};
 }
 // Review a disposable copy only. Desktop reconciliation may calculate
 // derived fields, but must never fill missing Word values on a read.
 function reviewDaily(read){
  const data=daily.blank(),notes=[],firm=data.firms[0];
  const count=title=>{
   const value=numeric(title,read(title));
   if(value!==null)return value;
   notes.push('请核对「'+title+'」的数值。');
   return '';
  };
  for(const [key,title] of Object.entries(names))
   if(numbers.has(title))data[key]=count(title);
  ['dueMonth','dueDay','dueHour'].forEach((key,i)=>firm[key]=count(slots.dailyFirm0Request[i+1]));
  firm.issues.forEach((row,i)=>row.count=count(slots.dailyFirm0Issues[i*2+1]));
  firm.total=count(slots.dailyFirm0Issues[5]);
  const positions=[];
  data.workRates=[];
  for(const [i,[company,trade,total,closed]] of work.entries()){
   const row={company:read(company).trim(),trade:read(trade).trim(),total:count(total),closed:count(closed)};
   if(!Object.values(row).some(Boolean))continue;
   positions.push(i+1);data.workRates.push(row);
  }
  for(const msg of daily.reconcile(data).notes)
   notes.push(msg.replace(/单位工种第 (\d+) 行/,(_,i)=>'单位工种第 '+positions[i-1]+' 行'));
  return notes;
 }
 function teamModel(d){
  const isPlan=d.kind===project.team.plan;
  const q=project.team.initial(d.kind,isPlan?7:2);
  q.rows.forEach((row,i)=>{
   row.name=token('姓名 '+(i+1));
   for(const k of project.team.keys)row[k]=token(project.team.labels[k]+' '+(i+1));
  });
  d.title=token('工作日期')+'｜'+token('项目及班组')+d.kind;
  q.summary||=token('汇总情况');
  d.body=project.team.compose(d.kind,q);
  return project.model(d);
 }
 function residentModel(d,initial){
  const {m,d:paper}=project.emptyForm(d);
  const q=paper.sheet,labels=residentNotices.defs.get(d.kind).labels;
  const source=residentNotices.lines(d.kind,q);
  const fields=new Map(),used=new Set();
  for(const item of m.items){
   const row=source.find(r=>'wf'+r.id===item.field);
   if(!row)continue;
   item.text=row.pattern.replace(/\{(\w+)\}/g,(_,key)=>{
    if(!fields.has(key)){
     const name=(labels[key]||key).replace(/[^\u3400-\u9fff0-9a-zA-Z（）()· ._-]/g,'').trim().slice(0,35);
     let title=name,index=1;
     while(used.has(title))title=name+' '+(++index);
     used.add(title);fields.set(key,title);
     if(q[key]?.trim())initial.set(title,q[key].trim());
    }
    return token(fields.get(key));
   });
  }
  return m;
 }
 function requestModel(d){
  d.title='关于'+token('请示事项')+'的请示';
  d.body=token('请示缘由');d.request.terms=token('主要内容及费用');
  d.request.decision=token('提请审议事项');
  d.request.center=token('项目服务中心');
  d.issuer||=token('发文单位');
  return project.model(d);
 }
 function builtIn(d,initial){
  if(d.daily)return dailyModel(d);
  if(d.request)return requestModel(d);
  if(project.team.is(d.kind))return teamModel(d);
  if(residentNotices.defs.has(d.kind))return residentModel(d,initial);
  return project.emptyForm(d).m;
 }
 const sections=[[names.project,'项目与日期'],[names.homes,'总体整改进度'],[names.soldTotal,'已售与未售房源'],
  [work[0][0],'单位及工种'],[names.added,'今日整改及复查'],[names.unassigned,'未销项分布'],[names.urgentHomes,'加急整改'],
  [slots.dailyFirm0[0],'需地产协调'],[names.plan,'下一步安排']];
 return {builtIn,dailyKind:daily.kind,calculations,reviewDaily,numeric,outputs,numbers,pairs,sections};
})();

// Compiled with the same source readers, form models, vectors and DOCX
// writer as the desktop editor. No file picker data leaves the task pane.
globalThis.letterWordTemplates=(()=>{
 const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const xml=new XMLSerializer(),p=projectDocs,fix=rectification,contact='工作联系函';
 const limit=4*1024*1024;
 const assert=wordArchive.ensure;
 const kinds=[...new Set([contact,'对外通知','公告','温馨提示',fix.advisory,'会议通知','会议纪要','工作报事单','户内整改日报',...p.catalog.pins,...p.catalog.items.keys()])];
 const catalog=kinds.map(name=>({name,group:p.catalog.items.get(name)?.group||'常用文书'}));
 function draft(kind){
  assert(kinds.includes(kind),'没有找到这个模板，请重新选择。');
  const d=templatePreset.fresh(kind===fix.advisory?fix.kind:kind);
  if(kind===fix.advisory)fix.chooseTitle(d,kind);
  return d;
 }
 function render(source,original,initial){
  const d=JSON.parse(JSON.stringify(source));d.embed=false;
  if(d.version===1){
   if(!original)d.template='november';
   d.subject||='{{主题}}';d.to||='{{收文单位}}';d.body||='{{正文}}';
   d.closing||='{{结语}}';d.org||='{{发文单位}}';
   const m=letterTools.letterModel(d);
   if(!d.seq)m.no=m.no.replace(/___$/,'{{流水号}}');
   return m;
  }
  if(d.rect){
   const r=d.rect;
   d.issuer||='{{发文单位}}';
   d.number||='【'+d.issuer+'】整字〔'+d.date.slice(0,4)+'〕第{{流水号}}号';
   if(!r.room)r.room='{{房号}}';
   if(d.title===fix.advisory&&!d.body&&!fix.extra.some(k=>r[k])){
    r.mode='whole';d.body='## 一、现场情况\n{{现场时间地点及核实情况}}\n## 二、现场处置要求\n{{核实依据和现场处置要求}}\n## 三、专业核查、整改及验收\n{{整改要求及时限和复查安排}}\n## 四、跟进及报告\n{{后续跟进与反馈方式}}';
   }else{
    d.body||='{{现场情况}}';
    if(r.mode==='fields'){r.actions||='{{整改要求}}';r.due||='{{整改时限}}';r.review||='{{复查安排}}'}
   }
  }else if(d.sheet||d.daily||d.contract||d.request||d.job||p.team.is(d.kind)){
   // The specialised print models already know the actual paper form,
   // merged cells, number of lines and where signatures must remain blank.
   if(!original&&p.catalog.pins.includes(d.kind))return letterFormBindings.builtIn(d,initial);
   if(p.team.is(d.kind)&&!d.body)d.body=p.team.compose(d.kind,p.team.initial(d.kind,2));
  }else if(p.isMeeting(d)){
   d.title||='{{会议名称}}';d.venue='{{会议地点}}';d.clock||='{{会议时间}}';
   d.host||='{{主持人}}';d.recorder||='{{记录人}}';d.attendees||='{{参会人员}}';d.body||='{{会议内容}}';
  }else{
   const ending=p.noticeEnding(d.kind);
   d.title||=ending?'关于{{事项}}'+ending:d.kind==='温馨提示'?'关于{{事项}}的温馨提示':'{{标题}}';
   if(!d.to&&!['公告','通告','公示'].includes(d.kind))d.to='{{称谓或主送}}';
   d.body||='{{正文}}';d.issuer||='{{发文单位}}';
  }
  return p.model(d);
 }
 const asFile=(data,name='模板.docx')=>new File([data],name,{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
 function material(kind,src,initial=new Map()){
  const m=render(src||draft(kind),!!src,initial);
  return createWord({...m,embed:false});
 }
 // The Word host has a strict 4 MiB file insertion budget. Remove embedded
 // font payloads only in an explicitly requested copy, keeping font names.
 async function lightweight(pkg){
  const font=/^word\/fonts\/[^/]+\.(?:odttf|ttf|otf)$/i, rel='word/_rels/fontTable.xml.rels';
  assert(pkg.paths.some(n=>font.test(n)),'没有可精简的嵌入字体。请先在桌面助手中缩小图片或拆分文件。');
  const parts=[];
  for(const path of pkg.paths){
   if(font.test(path))continue;
   if(['[Content_Types].xml','word/fontTable.xml',rel,'word/settings.xml'].includes(path)){
    const dom=pkg.xml(path);
    for(const v of Array.from(dom.getElementsByTagName('*'))){
     const key=v.localName;
     if((path==='word/fontTable.xml'||path==='word/settings.xml')&&v.namespaceURI===ns&&
        /^(?:embedRegular|embedBold|embedItalic|embedBoldItalic|embedTrueTypeFonts|embedSystemFonts|saveSubsetFonts)$/.test(key))v.remove();
     if(path===rel&&key==='Relationship'&&/\/font$/.test(v.getAttribute('Type')))v.remove();
     if(path==='[Content_Types].xml'&&key==='Override'&&font.test((v.getAttribute('PartName')||'').replace(/^\//,'')))v.remove();
    }
    parts.push([path,xml.serializeToString(dom)]);
   }else{
    const bytes=await pkg.resource(path,24*1024*1024);
    parts.push([path,/\.xml$/.test(path)&&bytes[0]===60?new TextDecoder('utf-8',{fatal:true}).decode(bytes):bytes]);
   }
  }
  return createWord.packParts(parts);
 }
 const text=(doc,local,value)=>{
  const el=doc.createElementNS(ns,'w:'+local);
  if(value!==undefined)el.setAttributeNS(ns,'w:val',String(value));
  return el;
 };
 // Put real Word controls around the marked ranges only. Preserve the
 // surrounding run properties, breaks, drawings and table structure.
 const styledKinds=new Set([contact,'通知','对外通知','公告','公示','通告','温馨提示','会议通知','会议纪要']);
 function controls(doc,names,salt,expected,letter,kind,initial){
  const marker=new RegExp('LATPL'+salt+'X([0-9]+)Z','g');
  const ids=new Set([...doc.getElementsByTagNameNS(ns,'id')].map(n=>n.getAttributeNS(ns,'val')));
  let id=1000000,count=0;
  for(const run of [...doc.getElementsByTagNameNS(ns,'r')]){
   if(!run.textContent.includes('LATPL'+salt))continue;
   assert(run.parentNode.namespaceURI===ns&&run.parentNode.localName==='p','填写项位于受保护的内容中，请改用普通段落或表格。');
   const fragment=doc.createDocumentFragment();
   const style=Array.from(run.children).find(n=>n.localName==='rPr');
   const copy=node=>{
    const r=run.cloneNode(false);if(style)r.appendChild(style.cloneNode(true));
    if(typeof node==='string'){
     const t=text(doc,'t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=node;r.appendChild(t);
    }else r.appendChild(node.cloneNode(true));
    return r;
   };
   for(const child of run.children){
    if(child===style)continue;
    if(child.namespaceURI!==ns||child.localName!=='t'){fragment.appendChild(copy(child));continue}
    const content=child.textContent;
    let offset=0;
    for(const hit of content.matchAll(marker)){
     const name=names[+hit[1]];assert(name,'模板字段无法识别。');
     if(hit.index>offset)fragment.appendChild(copy(content.slice(offset,hit.index)));
     const ctrl=text(doc,'sdt'),props=text(doc,'sdtPr'),area=text(doc,'sdtContent'),mode=text(doc,'richText');
     while(ids.has(String(id)))id++;
     props.append(text(doc,'alias',name),text(doc,'tag','la1-'+salt+'-'+hit[1]+(kind?'~'+kind.slice(0,32):'')),text(doc,'id',id++),mode);
     const value=initial?.get(name)||(kind===letterFormBindings.dailyKind?'____':'〔'+name+'〕');
     area.appendChild(copy(value));ctrl.append(props,area);fragment.appendChild(ctrl);
     count++;offset=hit.index+hit[0].length;
    }
    if(offset<content.length)fragment.appendChild(copy(content.slice(offset)));
   }
   const paragraph=run.parentNode;
   run.replaceWith(fragment);
   // A whole-paragraph content control keeps several Word paragraphs in one
   // field. Inline fields (addresses, table cells and dates) stay inline.
   if((letter||styledKinds.has(kind))&&paragraph.parentNode?.localName==='body'&&/^〔(?:正文|会议内容)〕$/.test(paragraph.textContent)){
    const control=Array.from(paragraph.children).find(n=>n.localName==='sdt');
    if(!control||paragraph.querySelector('drawing, pict, fldChar, bookmarkStart'))continue;
    const contents=control.getElementsByTagNameNS(ns,'sdtContent')[0];
    const clone=paragraph.cloneNode(false);
    for(const child of [...paragraph.children]){
     if(child===control)clone.append(...contents.childNodes);
     else clone.append(child);
    }
    contents.append(clone);paragraph.replaceWith(control);
   }
  }
  assert(count===expected,'有填写项跨越了不能同步的文字块。请在助手中检查原模板。');
 }
 async function decorate(file,reduce=false,kind='',initial){
  const model=await wordSource.open(file,{snapshot:true});
  let plan=wordTemplate.inspect(model);
  if(!plan.count&&initial){
   // Only auto-mark blanks in our own generated stationery. Imported files
   // and drafts require explicit markers. Never bind filled-in values.
   const fields=wordTemplate.paperFields(model);
   // The form and its return slip are for the same employee, unlike
   // repeated rows in ordinary tables. Only link matching copies.
   if(staffAssessment.kinds.includes(kind)){
    const n=fields.length/2;
    if(Number.isInteger(n)&&fields.slice(0,n).every((f,i)=>fields[n+i].name===f.name+' 2'))
     for(let i=0;i<n;i++)fields[n+i].name=fields[i].name;
   }
   if(fields.length){wordTemplate.mark(model,fields);plan=wordTemplate.inspect(model)}
  }
  const names=[...plan.names.keys()];
  const salt=crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0');
  if(names.length)wordTemplate.fill(plan,new Map(names.map((n,i)=>[n,'LATPL'+salt+'X'+i+'Z'])));
  const raw=await wordSource.save(model,{template:false});
  let pkg=await wordArchive.open(asFile(raw),{snapshot:true});
  let docx=raw;
  if(names.length){
   controls(pkg.doc,names,salt,plan.count,model.recognized,kind||model.purpose,initial);
   docx=await pkg.write(xml.serializeToString(pkg.doc),doc=>{
    assert(!doc.documentElement.textContent.includes('LATPL'+salt),'仍有未处理的模板标记。');
   });
  }
  if(reduce){
   pkg=await wordArchive.open(asFile(docx),{snapshot:true});
   docx=await lightweight(pkg);
  }
  const verify=await wordArchive.open(asFile(docx),{snapshot:true});
  assert(!verify.template&&verify.paths.includes('word/document.xml'),'转换后的文档未通过复核。');
  const font=verify.paths.some(n=>/^word\/fonts\/.+\.(odttf|ttf|otf)$/i.test(n));
  return {file:docx,names,count:plan.count,font,canInsert:docx.size<=limit};
 }
 async function prepare(value,reduce=false){
  if(typeof value==='string'){
   const initial=new Map();
   return decorate(asFile(await material(value,null,initial)),false,value,initial);
  }
  assert(value instanceof File&&value.size>0&&value.size<=32*1024*1024,'请选择 32 MB 以内的模板或 Word 文件。');
  if(/\.json$/i.test(value.name)){
   assert(value.size<=2*1024*1024,'软件模板文件不能超过 2 MB。');
   const d=templatePreset.start(JSON.parse(await value.text()));
   return decorate(asFile(await material(d.kind||contact,d)),false,d.kind||contact);
  }
  assert(/\.do[ct]x$/i.test(value.name),'支持 DOCX、DOTX 和助手导出的 .模板.json。');
  return decorate(value,reduce);
 }
 function paragraphPackage(rows,paragraphs){
  const pack='http://schemas.microsoft.com/office/2006/xmlPackage';
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const xml='<pkg:package xmlns:pkg="'+pack+'"><pkg:part pkg:name="/_rels/.rels" pkg:contentType="application/vnd.openxmlformats-package.relationships+xml"><pkg:xmlData>'+
   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="word/document.xml"/></Relationships>'+
   '</pkg:xmlData></pkg:part><pkg:part pkg:name="/word/document.xml" pkg:contentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"><pkg:xmlData>'+
   '<w:document xmlns:w="'+ns+'"><w:body>'+paragraphs.join('')+'</w:body></w:document></pkg:xmlData></pkg:part></pkg:package>';
  return {rows,xml};
 }
 function letterBody(value){
  const rows=letterTools.lines(value);
  if(!rows.length)rows.push('〔正文〕');
  return {...paragraphPackage(rows,rows.map((s,i)=>createWord.letterParagraph(s,i===rows.length-1))),heading:rows.map(s=>letterTools.isHeading(s))};
 }
 function bodyLayout(kind,value){
  if(!styledKinds.has(kind))return null;
  if(kind===contact)return letterBody(value);
  const d=draft(kind);
  d.body=value.trim()||'〔正文〕';
  const m=p.model(d);
  const rows=m.items.filter(o=>o.field==='body'&&o.type==='p'&&Number.isInteger(o.offset));
  if(!rows.length)return null;
  return paragraphPackage(rows.map(r=>r.text),createWord.projectParagraphs(m,rows));
 }
 function kindFor(tags,headline){
  const known=new Set(tags.map(t=>t.split('~')[1]).filter(t=>kinds.includes(t)));
  if(known.size===1)return [...known][0];
  const title=(headline||'').trim();
  if(/^工作联系函$/.test(title))return contact;
  return kinds.filter(k=>title.endsWith(k)).sort((a,b)=>b.length-a.length)[0]||'文稿填写';
 }
 function selectionStyles(xml,count,parts){
  const {body,styles}=parts||wordSampler.parseParts(xml);
  const resolve=wordStyle.styles(path=>path==='word/styles.xml'?styles:null);
  const paragraphs=wordStyle.all(body,'p');
  // Selecting through the paragraph mark can put an extra empty paragraph
  // in Flat OPC. Only remove it when Word reports fewer paragraphs. Don't
  // discard an actual blank paragraph or a second formatted text fragment.
  const tail=paragraphs.at(-1);
  if(count>0&&paragraphs.length===count+1&&tail&&!tail.textContent.trim()&&
   ![...tail.getElementsByTagName('*')].some(n=>/^(?:drawing|br|pict|tab|fldChar|sdt|sym|object|oMath|del|ins)$/.test(n.localName)))paragraphs.pop();
  const attrs=paragraphs.slice(0,100).map(n=>{
   const s=resolve(n,false);
   const values=wordStyle.all(n,'r').filter(r=>wordStyle.child(r,'t')?.textContent.trim()).map(r=>s.face(r));
   const mixed=values.some(f=>f.font!==s.font||f.size!==s.size);
   const pPr=wordStyle.child(n,'pPr');
   const hanging=wordStyle.attr(wordStyle.child(pPr,'ind'),'hanging');
   return {font:s.font,size:s.size,rule:s.rule,chars:s.chars,indent:s.indent,line:s.line,styleName:s.styleName,
    mixed,unsafe:!!s.prefix||!!hanging||!!wordStyle.all(n,'drawing').length};
  });
  return {attrs,styleSample:wordReview.styleSample};
 }
 return {catalog,prepare,material,limit,letterBody,bodyLayout,originalFields,kindFor,selectionStyles,forms:letterFormBindings};
})();

})(undefined);