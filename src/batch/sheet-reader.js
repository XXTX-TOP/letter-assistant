// Read a bounded local XLSX snapshot. No workbook code, links or formula caches.
;(()=>{
 'use strict';
 const MB=1024*1024,limit=16*MB,columns=256;
 const invalid='工作簿结构异常，请用 Excel 或 WPS 另存为普通 .xlsx。';
 const unsupported='不支持加密、多卷、ZIP64 或特殊压缩格式。';
 const check=(ok,why=invalid)=>{if(!ok)throw Error(why)};
 const utf8=new TextDecoder('utf-8',{fatal:true});
 const safe=name=>name&&!/(?:^\/|[\\:%?#\x00-\x1f\x7f]|\/\/|(?:^|\/)\.{1,2}(?:\/|$))/.test(name);

 // Validate central and local names, boundaries and descriptors before inflation.
 // Validate every CRC, including skipped sheets. Only selected XML is parsed.
 async function unpack(bytes){
  const view=new DataView(bytes.buffer),u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
  let end=bytes.length-22;
  if(u32(0)===0xe011cfd0)throw Error('旧版或加密工作簿，请另存为未加密的 .xlsx。');
  for(;end>=Math.max(0,bytes.length-65557);end--)
   if(u32(end)===0x06054b50&&end+22+u16(end+20)===bytes.length)break;
  check(end>=Math.max(0,bytes.length-65557));
  const count=u16(end+10),start=u32(end+16);
  check(!u32(end+4)&&count===u16(end+8)&&count>0&&count<=2048,unsupported);
  check(start+u32(end+12)===end);
  const files=[],seen=new Set(),parts=new Map();
  let pos=start,total=0;
  for(let i=0;i<count;i++){
   check(pos+46<=end&&u32(pos)===0x02014b50);
   const flags=u16(pos+8),method=u16(pos+10),crc=u32(pos+16),packed=u32(pos+20),len=u32(pos+24);
   const size=u16(pos+28),offset=u32(pos+42),next=pos+46+size+u16(pos+30)+u16(pos+32);
   check(next<=end&&size>0&&size<=1024);
   check(!(flags&~0x80e)&&!u16(pos+34)&&(method===8||method===0&&len===packed),unsupported);
   check(len<=limit&&(total+=len)<=48*MB,'解压内容过大，请拆分工作簿。');
   const name=utf8.decode(bytes.subarray(pos+46,pos+46+size)),key=name.toLowerCase();
   check(safe(name)&&!seen.has(key),'工作簿路径不安全或部件重名。');
   check(!/(?:^|\/)(?:vbaproject[^/]*\.bin|activex\/|embeddings\/|macrosheets\/)/i.test(name),'不支持含宏或嵌入对象的工作簿。');
   seen.add(key);
   files.push({name,size,offset,flags,method,crc,packed,len});
   pos=next;
  }
  files.sort((a,b)=>a.offset-b.offset);
  check(pos===end&&files[0].offset===0);
  if(typeof letterDocumentCore!=='undefined'&&files.some(f=>f.len>=65536))await letterDocumentCore.prepare();
  for(const [i,f] of files.entries()){
   const p=f.offset,stop=files[i+1]?.offset??start;
   check(p+30+f.size<=stop&&u32(p)===0x04034b50&&u16(p+6)===f.flags&&u16(p+8)===f.method);
   check(u16(p+26)===f.size&&utf8.decode(bytes.subarray(p+30,p+30+f.size))===f.name);
   const data=p+30+f.size+u16(p+28),after=data+f.packed;
   check(after<=stop);
   const matches=k=>u32(k)===f.crc&&u32(k+4)===f.packed&&u32(k+8)===f.len;
   if(f.flags&8){
    check((!u32(p+14)||u32(p+14)===f.crc)&&(!u32(p+18)||u32(p+18)===f.packed)&&(!u32(p+22)||u32(p+22)===f.len));
    check(stop-after===12||stop-after===16&&u32(after)===0x08074b50);
    check(matches(stop-12));
   }else check(after===stop&&matches(p+14));
   const raw=bytes.subarray(data,after);
   let out;
   try{out=f.method===0?raw:LetterInflate.inflateSync(raw,{out:new Uint8Array(f.len+1)})}
   catch{throw Error('工作簿解压失败。')}
   check(out.length===f.len&&(~documentCRC(out)>>>0)===f.crc,'工作簿 CRC 或长度校验失败。');
   if(/\.(?:xml|rels)$/i.test(f.name))parts.set(f.name,out);
  }
  return parts;
 }

 const main=['http://schemas.openxmlformats.org/spreadsheetml/2006/main','http://purl.oclc.org/ooxml/spreadsheetml/main'];
 const rels=['http://schemas.openxmlformats.org/officeDocument/2006/relationships','http://purl.oclc.org/ooxml/officeDocument/relationships'];
 const opc='http://schemas.openxmlformats.org/package/2006/';
 function xml(parts,path,tag,namespaces=main){
  const bytes=parts.get(path);
  check(bytes&&bytes.length,'工作簿缺少必要的 XML 部件。');
  const text=utf8.decode(bytes);
  check(!/<!\s*(?:DOCTYPE|ENTITY)\b|<\?xml-stylesheet\b/i.test(text),'工作簿包含不支持的 XML 声明。');
  // Bound DOM amplification from dense XML before constructing nodes.
  for(let i=0,count=0;(i=text.indexOf('<',i))!==-1;i++)check(++count<=900000,'XML 节点过多，请拆分工作簿。');
  const doc=new DOMParser().parseFromString(text,'application/xml'),root=doc.documentElement;
  check(root&&root.localName===tag&&namespaces.includes(root.namespaceURI)&&!doc.getElementsByTagNameNS('*','parsererror').length);
  return root;
 }
 function kids(node,tag){
  return node?Array.from(node.children).filter(n=>n.localName===tag&&n.namespaceURI===node.namespaceURI):[];
 }
 function one(node,tag){
  const matches=kids(node,tag);
  check(matches.length<=1);
  return matches[0];
 }
 function relations(parts,path,base,warn){
  const ids=new Set(),map=new Map();
  for(const r of kids(xml(parts,path,'Relationships',[opc+'relationships']),'Relationship')){
   const id=r.getAttribute('Id'),target=r.getAttribute('Target'),type=r.getAttribute('Type')||'';
   check(id&&!ids.has(id)&&target);
   ids.add(id);
   if(r.getAttribute('TargetMode')==='External'||type.endsWith('/externalLink')){
    warn.add('已忽略工作簿外部关系，不获取外部数据。');continue;
   }
   if(!rels.some(ns=>type.startsWith(ns+'/')))continue;
   const kind=type.slice(type.lastIndexOf('/')+1);
   if(!['worksheet','officeDocument','styles','sharedStrings'].includes(kind))continue;
   const name=target.startsWith('/')?target.slice(1):base+target.replace(/^\.\//,'');
   check(safe(name)&&!target.startsWith('//')&&['Internal',null].includes(r.getAttribute('TargetMode')));
   map.set(id,{kind,name});
  }
  return map;
 }
 function part(map,kind){
  const list=Array.from(map.values()).filter(x=>x.kind===kind);
  check(list.length<=1);
  return list[0]?.name;
 }
 const yes=value=>value==='1'||value==='true';
 function choose(parts,warnings){
  const types=xml(parts,'[Content_Types].xml','Types',[opc+'content-types']);
  const overrides=kids(types,'Override');
  check(!Array.from(types.children).some(n=>/macroEnabled|vbaProject|macrosheet/i.test(n.getAttribute('ContentType'))),'不支持宏工作簿。');
  const path=part(relations(parts,'_rels/.rels','',warnings),'officeDocument');
  check(path==='xl/workbook.xml'&&overrides.some(n=>n.getAttribute('PartName')==='/'+path&&
   n.getAttribute('ContentType')==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'));
  const book=xml(parts,path,'workbook'),links=relations(parts,'xl/_rels/workbook.xml.rels','xl/',warnings);
  const sheets=kids(one(book,'sheets'),'sheet').map(s=>{
   const link=links.get(rels.map(ns=>s.getAttributeNS(ns,'id')).find(Boolean));
   const name=s.getAttribute('name');
   check(name&&name.trim());
   return {name,link,visible:!s.hasAttribute('state')||s.getAttribute('state')==='visible'};
  });
  const named=sheets.filter(s=>s.name.trim()==='数据');
  check(named.length<=1,'存在多个同名数据表，请先确认。');
  const selected=named[0]||sheets.find(s=>s.visible&&s.link?.kind==='worksheet'&&!/说明|示例|样例|范例|示范|指南|示意|样表|样本|模板|指引|example|instructions?|sample|readme|template/i.test(s.name));
  check(selected?.visible&&selected.link?.kind==='worksheet','未找到可见的数据表，请将用户数据表命名为“数据”。');
  if(!named.length)warnings.add('未找到“数据”表，已读取首张可见业务表，请确认表名。');
  if(sheets.length>1)warnings.add('仅导入选定的一张表，其余工作表已忽略。');
  const epoch=one(book,'workbookPr')?.getAttribute('date1904')??'0';
  check(['0','1','true','false'].includes(epoch));
  const meta=sheets.find(s=>s.name==='填写说明'&&s.link?.kind==='worksheet');
  return {name:selected.name,path:selected.link.name,links,date1904:yes(epoch),meta:meta?.link.name};
 }
 function natural(s){
  check(typeof s==='string'&&/^\d{1,10}$/.test(s));
  return Number(s);
 }
 function formats(parts,path){
  if(!path)return [{}];
  const styles=xml(parts,path,'styleSheet'),custom=new Map();
  for(const n of kids(one(styles,'numFmts'),'numFmt')){
   const id=natural(n.getAttribute('numFmtId')),code=n.getAttribute('formatCode');
   check(code!==null&&code.length<=1024&&!custom.has(id));
   custom.set(id,code);
  }
  return kids(one(styles,'cellXfs'),'xf').map(n=>{
   const id=natural(n.getAttribute('numFmtId')??'0');
   const code=custom.get(id);
   if(code===undefined)return {date:id>=14&&id<=22||id>=27&&id<=36||id>=45&&id<=47||id>=50&&id<=58,
    time:id>=18&&id<=21||id>=45&&id<=47,elapsed:id===46,percent:id===9||id===10,
    scientific:id===11||id===48,unknown:id>=164};
   // A semicolon inside a literal is not a section break. Do not guess conditional formats.
   const cleaned=code.replace(/"[^"]*"|\\.|_.|\*./g,'');
   if(/\[[<>=]/.test(cleaned))return {unknown:true};
   if(!cleaned.includes(';'))return section(cleaned,/^0{2,64}$/.test(code)?code.length:0);
   const sections=cleaned.split(';',5);
   return sections.length>4?{unknown:true}:{sections:sections.slice(0,3).map(s=>section(s))};
  });
 }
 function section(fmt,zeros=0){
  const tokens=fmt.replace(/\[[^\]]*\]/g,'');
  return {zeros,date:/[ymdhs]/i.test(tokens),time:/[hs]/i.test(tokens)&&!/[yd]/i.test(tokens),
   elapsed:/\[[hms]+\]/i.test(fmt),percent:tokens.includes('%'),scientific:/[0#?]e[+-]?[0#?]/i.test(tokens)};
 }
 function dateValue(raw,serial,style,date1904,issue){
  const day=Math.floor(serial);
  if(serial<0||serial>=3000000||!date1904&&day===60||style.elapsed||style.time&&day>0){
   issue('日期或累计时间需核对，保留原值');return raw;
  }
  const millis=Math.round((serial-day)*86400000);
  const date=new Date(Date.UTC(date1904?1904:1899,date1904?0:11,date1904?1:31)+
   (day-(!date1904&&day>60?1:0))*86400000+millis);
  if(millis===86400000||date.getUTCFullYear()>9999){issue('日期精度或范围异常，保留原值');return raw}
  if(!style.time&&serial!==day)issue('日期含非零时间，请核对时分秒');
  const iso=date.toISOString(),time=iso.slice(11,23).replace(/\.000$/,'');
  return style.time?time:iso.slice(0,10)+(millis?' '+time:'');
 }
 function rich(node){
  if(!node)return '';
  let text='';
  for(const n of node.children){
   if(n.namespaceURI!==node.namespaceURI)continue;
   if(n.localName==='t')text+=n.textContent;
   if(n.localName==='r')text+=one(n,'t')?.textContent??'';
  }
  return text.replace(/_x([a-f\d]{4})_/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
 }
 // Count digits in the stored decimal, never a rounded JS representation.
 // Keep the original integer-width check too: long ID suffixes may already be zeroed.
 function precisionRisk(raw,scientific,number){
  if(/^[+-]?\d{16}/.test(raw)||scientific&&Math.abs(number)>=1e15)return true;
  if(!scientific&&raw.length<=15)return false;
  const end=scientific?raw.search(/e/i):raw.length;
  let digits=0,started=false;
  for(let i=0;i<end;i++){
   const c=raw[i];
   if(c==='.'||c==='-'||c==='+')continue;
   if(c!=='0')started=true;
   if(started&&++digits>15)return true;
  }
  return false;
 }
 // Parallel string tags share one array per row. Metadata reads discard the tag.
 function cellValue(c,ctx,issue,kinds=[]){
  const at=kinds.length;
  kinds.push('empty');
  if(one(c,'f')){kinds[at]='formula';issue('公式未导入，缓存值未使用');return ''}
  const type=c.getAttribute('t')||'n',value=one(c,'v')?.textContent??'';
  if(type==='e'){kinds[at]='error';issue('Excel 错误值未导入');return ''}
  if(type==='inlineStr'||type==='str'){
   kinds[at]='text';
   return type==='str'?value:rich(one(c,'is'));
  }
  if(value==='')return '';
  if(type==='s'){
   kinds[at]='text';
   const text=ctx.strings[natural(value)];
   check(text!==undefined,'共享字符串索引无效。');return text;
  }
  if(type==='b'){
   kinds[at]='boolean';
   if(['1','0','true','false'].includes(value))return yes(value)?'TRUE':'FALSE';
   kinds[at]='error';issue('布尔值无效');return '';
  }
  if(type==='d'){
   kinds[at]='date';
   const day=value.slice(0,10),stamp=Date.parse(day);
   if(!/^\d{4}-\d\d-\d\d(?:T.*)?$/.test(value)||!Number.isFinite(Date.parse(value))||
      !Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==day)issue('日期格式需核对');
   else if(value.length>10&&!/^T00:00(?::00(?:\.0+)?)?Z?$/.test(value.slice(10)))issue('日期含时间或时区，请核对原值');
   return value;
  }
  kinds[at]='error';
  if(type!=='n'){issue('不支持的单元格类型');return ''}
  const number=Number(value);
  if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)||!Number.isFinite(number)){
   issue('数值无效');return '';
  }
  const format=ctx.styles[natural(c.getAttribute('s')??'0')];
  const sections=format?.sections;
  const style=sections?sections[number<0?1:number===0?2:0]||sections[0]:format;
  const exponent=/e/i.test(value),scientific=exponent||style?.scientific;
  kinds[at]=scientific?'scientific':'number';
  if(scientific)issue('科学计数法，编号请按原始文本核对');
  if(precisionRisk(value,exponent,number))issue('长数字可能已损失精度（超过 15 位），请核对原表');
  if(!style||style.unknown){issue('数字格式未知，保留原值');return value}
  if(style.percent){
   kinds[at]='percent';
   ctx.warnings.add('百分比使用原数值，例如 25% 导入为 0.25。');
   issue('百分比保留原数值，请核对比例与单位');
   return value;
  }
  if(style.date||style.elapsed){
   kinds[at]=style.time||style.elapsed?'time':'date';
   return dateValue(value,number,style,ctx.date1904,issue);
  }
  if(style.zeros){
   if(!/^-?\d+(?:\.0+)?$/.test(value)){issue('补零格式无法确认，保留原值');return value}
   kinds[at]='padded';
   return (value[0]==='-'?'-':'')+value.split('.')[0].replace(/^-/,'').padStart(style.zeros,'0');
  }
  return value; // Never round money through a JS number.
 }
 function address(s){
  const m=/^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(s);
  check(m&&+m[2]<=1048576);
  let column=0;
  for(const ch of m[1])column=column*26+ch.charCodeAt(0)-64;
  check(column<=columns,'数据超出 256 列，请移除多余列。');
  return {line:+m[2],column};
 }
 function range(ref){
  const [a,b=a,...rest]=(ref||'').split(':');
  const first=address(a),last=address(b);
  check(!rest.length&&first.line<=last.line&&first.column<=last.column);
  return [first,last];
 }
 function rowsOf(sheet,ctx,maxRows){
  const data=one(sheet,'sheetData'),rows=[],merged=new Set(),formula=new Map();
  check(data,'数据表缺少行。');
  let width=0,previous=0,chars=0,cellsRead=0,coverage=0;
  // Bound even repeated overlapping ranges; do not materialise empty rows.
  function cover(ref,set){
   const [first,last]=range(ref);
   check(first.line>1,'表头含合并或公式范围，请先改为独立的列名。');
   coverage+=(last.line-first.line+1)*(set===merged?1:last.column-first.column+1);
   check(coverage<=300000,'合并或公式区域过大。');
   for(let i=first.line;i<=last.line;i++){
    if(set===merged)merged.add(i);
    else{
     if(!formula.has(i))formula.set(i,[]);
     formula.get(i).push([first.column-1,last.column]);
    }
   }
  }
  for(const m of kids(one(sheet,'mergeCells'),'mergeCell'))cover(m.getAttribute('ref'),merged);
  if(merged.size)ctx.warnings.add('存在合并单元格，未向相邻位置填充。');
  const xmlRows=kids(data,'row');
  check(xmlRows.length<=25001,'工作表行数过多，请拆分。');
  for(const row of xmlRows){
   const line=row.hasAttribute('r')?natural(row.getAttribute('r')):previous+1;
   check(line>previous&&line<=1048576,'工作表行号重复或无效。');
   previous=line;
   const cells=[],kinds=[],issues=[];
   let position;
   const issue=msg=>issues.push((position||'第'+(cells.length+1)+'列')+'：'+msg);
   if(yes(row.getAttribute('hidden')))issues.push('隐藏行，请确认是否导入');
   for(const c of kids(row,'c')){
    const ref=c.getAttribute('r'),at=ref?address(ref):{line,column:cells.length+1};
    check(at.line===line&&at.column>cells.length&&at.column<=columns,'单元格位置重复、错行或越界。');
    check(++cellsRead<=300000,'单元格数量过多。');
    while(cells.length<at.column-1){cells.push('');kinds.push('empty')}
    const f=one(c,'f');
    if(f?.hasAttribute('ref'))cover(f.getAttribute('ref'),formula);
    position=ref;
    const value=cellValue(c,ctx,issue,kinds);
    check(value.length<=65536&&(chars+=value.length)<=8000000,'单元格文本总量过大。');
    cells.push(value);
   }
   if(merged.has(line))issues.push('合并单元格，请拆分并核对本行');
   if(line!==1&&!issues.length&&!cells.some(v=>v!==''))continue;
   width=Math.max(width,cells.length);
   check(rows.length<=maxRows&&width*(rows.length+1)<=500000,'数据行数或展开后的表格过大，请拆分。');
   rows.push({line,cells,issues,kinds});
  }
  const first=rows.shift();
  check(first?.line===1&&!first.issues.length&&first.cells.some(s=>s.trim()),'第一行须为可见的普通文本表头，不能含公式或错误。');
  const headers=first.cells,originalWidth=headers.length;
  while(headers.length<width)headers.push('');
  const names=headers.map(s=>s.trim());
  if(names.includes(''))ctx.warnings.add('有空列名，请核对列对应关系。');
  if(new Set(names).size<width)ctx.warnings.add('有重复列名，请先区分。');
  for(const row of rows){
   if(row.cells.length>originalWidth)row.issues.push('数据超出原表头宽度');
   while(row.cells.length<width){row.cells.push('');row.kinds.push('empty')}
   // Only the anchor of an array/shared formula may carry <f>. Discard
   // every cached result in its declared range, even on earlier rows.
   if(formula.has(row.line)){
    for(const [start,end] of formula.get(row.line)){
     row.cells.fill('',start,end);
     row.kinds.fill('formula',start,end);
    }
    row.issues.push('公式范围内的值已留空，请核对本行');
   }
  }
  return {name:ctx.name,headers,rows};
 }
 async function read(file,options={}){
  check(file&&/\.xlsx$/i.test(file.name)&&typeof file.arrayBuffer==='function','请选择普通 .xlsx 工作簿。');
  check(Number.isSafeInteger(file.size)&&file.size>=22&&file.size<=limit,'工作簿为空或超过 16 MiB。');
  const maxRows=options.maxRows??20000;
  check(Number.isInteger(maxRows)&&maxRows>0&&maxRows<=20000,'maxRows 必须在 1 到 20000 之间。');
  const bytes=new Uint8Array(await file.arrayBuffer());
  check(bytes.length===file.size);
  const parts=await unpack(bytes),warnings=new Set(),ctx=choose(parts,warnings);
  ctx.warnings=warnings;
  ctx.styles=formats(parts,part(ctx.links,'styles'));
  const strings=part(ctx.links,'sharedStrings');
  ctx.strings=strings?kids(xml(parts,strings,'sst'),'si').map(rich):[];
  const sheet=xml(parts,ctx.path,'worksheet');
  if(one(sheet,'hyperlinks'))warnings.add('仅读取单元格文字，未打开超链接。');
  const result=rowsOf(sheet,ctx,maxRows);
  let template=null;
  // Identify an exported form even if users have re-ordered the data columns.
  // Only read our first metadata line, never treat the other sheets as data.
  if(ctx.meta){
   const instructions=xml(parts,ctx.meta,'worksheet');
   const row=kids(one(instructions,'sheetData'),'row')[0],fields=[];
   if(row)for(const c of kids(row,'c')){
    const pos=c.getAttribute('r');
    if(!/^[A-E]1$/.test(pos))continue;
    if(one(c,'f'))continue;
    fields[pos.charCodeAt(0)-65]=cellValue(c,ctx,()=>{});
   }
   if(fields[0]==='文书模板'&&fields[2]==='模板标识'){
    check(fields[3]&&/^版本 .+/.test(fields[4]),'填写说明中的模板标识或版本已缺失。');
    template={title:fields[1],id:fields[3],version:fields[4].slice(3)};
   }
  }
  return {sheets:[result],warnings:[...warnings],template};
 }
 globalThis.letterBatchReader=Object.freeze({read});
})();
