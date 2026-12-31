// DOCX and DOTX only. Keep untouched members compressed, including fonts and original photos.
const wordArchive=(()=>{
 const MB=1024*1024,part='word/document.xml',type='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const dot='application/vnd.openxmlformats-officedocument.wordprocessingml.template';
 const bad='文件损坏或不是标准 Word 文档，请用 Word 或 WPS 另存为 .docx。';
 const unsupported='不支持加密、多卷或 ZIP64 文档，请使用普通 .docx 副本。';
 const ensure=(ok,reason=bad)=>{if(!ok)throw new Error(reason)};
 const decode=new TextDecoder('utf-8',{fatal:true});
 const crc=bytes=>~documentCRC(bytes)>>>0;
 function literalPart(base,target){
  // OPC relative targets may contain dot segments. Resolve only literal,
  // unambiguous paths within the package; never decode escapes or use URL I/O.
  if(!target||/[\\:%?#\u0000-\u0020\u007f]/.test(target)||target.startsWith('//'))return '';
  const result=target.startsWith('/')?[]:base.split('/').slice(0,-1);
  for(const segment of target.replace(/^\//,'').split('/')){
   if(!segment)return '';
   if(segment==='.')continue;
   if(segment==='..'){if(!result.length)return '';result.pop();continue}
   result.push(segment);
  }
  return result.join('/');
 }
 function parseXML(text){
  ensure(!/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text),'此文档包含不支持的 XML 声明。');
  const doc=new DOMParser().parseFromString(text,'application/xml');
  ensure(doc.documentElement&&!doc.getElementsByTagNameNS('*','parsererror').length);
  return doc;
 }
 // Most large documents only need adjacent reads of headers and XML parts.
 // A library import instead needs a single immutable buffer from validation
 // through confirmation and storage. Never reopen the path for that copy.
 async function index(file,{snapshot=false,inventoryOnly=false,exportProof=false}){
  const length=file.size;
  ensure(length>=22);
  // A generated DOCX under the small-digest limit already requires a full
  // read for SHA-256. Give ZIP validation the very same bytes. Keep the XML
  // limits from the range reader, and leave imports and larger files alone.
  const ranged=!snapshot&&length>MB&&typeof file.slice==='function';
  const disk=ranged&&!(exportProof&&length<=16*MB);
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
   ensure(inventoryOnly||!/(^|\/)(vbaproject(?:signature)?\.bin|activex\/|embeddings\/|_xmlsignatures\/)/.test(key),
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
   const required=ranged&&(f.name==='[Content_Types].xml'||f.name.endsWith('.rels')||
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
  // Read a font member once. A trusted binding can only be reused for
  // identical compressed bytes AND decoding parameters. CRC alone is not an ID.
  async function packedFont(path,limit){
   const f=entry(path,limit);
   ensure(/^word\/fonts\/[^/]+\.odttf$/i.test(path)&&f.packed<=50000000);
   const raw=f.raw||await get(f.data,f.data+f.packed);
   return {length:f.len,identity:[f.method,f.len,f.crc,await letterSfnt.fingerprint(raw)],
    unpack:()=>unpack(f,raw)};
  }
  return {members,entries,total,read,resource,packedFont,slice,stats,verifySource,dir,footer,start,original:resident?.buffer};
 }
 function xmlString(bin){
  if(bin[0]===255&&bin[1]===254||bin[0]===254&&bin[1]===255)
   return new TextDecoder(bin[0]===255?'utf-16le':'utf-16be',{fatal:true}).decode(bin);
  return decode.decode(bin);
 }
 // A read-only inventory is the only path that can even list opaque objects.
 // No write capability or binary accessor escapes it. Parse XML on demand,
 // from the same immutable copy, with both per-part and aggregate budgets.
 async function inventory(file){
  ensure(/\.docx$/i.test(file.name)&&file.size>0&&file.size<=64*MB,'请选择不超过 64 MiB 的 DOCX 文件。');
  const {entries,members,read}=await index(file,{snapshot:true,inventoryOnly:true});
  let budget=32*MB;
  const seen=new Set();
  function xml(path){
   const item=members.get(path);
   ensure(item&&/\.(xml|rels)$/i.test(path)&&!/(?:^|\/)(?:embeddings|activeX)\//i.test(path));
   const limit=path.endsWith('.rels')||path==='[Content_Types].xml'?MB:12*MB;
   ensure(item.len<=limit&&item.len<=budget&&!seen.has(path));
   budget-=item.len;seen.add(path);
   return parseXML(xmlString(read(path,limit)));
  }
  // Binary data is never returned. Only hash local raster assets on explicit
  // version comparison. Keep independent byte limits for XML and media.
  const hashed=new Map();
  let remaining=48*MB;
  async function raster(path){
   if(hashed.has(path))return hashed.get(path);
   const entry=members.get(path);
   ensure(/^word\/media\/[^/]+\.(?:jpe?g|png)$/i.test(path)&&entry&&entry.len>8&&entry.len<=remaining&&
    entry.len<=16*MB&&hashed.size<200&&globalThis.crypto?.subtle);
   remaining-=entry.len;
   const result=(async()=>{
    const data=read(path,16*MB);
    ensure(/\.png$/i.test(path)?[137,80,78,71,13,10,26,10].every((v,i)=>data[i]===v):
     data[0]===255&&data[1]===216&&data[2]===255);
    const sum=await crypto.subtle.digest('SHA-256',data);
    return Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('');
   })();
   hashed.set(path,result);
   return result;
  }
  return {entries:entries.map(({name,len,packed})=>({name,len,packed})),size:file.size,xml,raster};
 }
 async function open(file,{snapshot=false,exportProof=false}={}){
  const template=/\.dotx$/i.test(file.name);
  ensure(/\.do[ct]x$/i.test(file.name),'请在 Word 或 WPS 中将 .doc、.wps 或含宏文档另存为普通 .docx 后再导入。');
  ensure(file.size<=120*MB,'Word 文件超过 120 MB，请先压缩图片或拆分。');
  const {members,entries,total,read,resource,packedFont,slice,stats,verifySource,dir,footer,start,original}=await index(file,{snapshot,exportProof});
  function xmlText(path,limit){
   return xmlString(read(path,limit));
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
  // Count across the whole package, including headers, comments and drawings.
  // Even an unrelated target with the same basename rules out an in-place swap.
  const references=new Map(),ids=new Set();
  let ambiguous=false;
  const basename=path=>path.split('/').pop().toLowerCase();
  function countReference(target){
   try{
    const decoded=decodeURIComponent(target.split(/[?#]/)[0]);
    if(/[\\%?#]/.test(decoded))ambiguous=true;
    const name=basename(decoded);
    references.set(name,(references.get(name)||0)+1);
   }catch(_){ambiguous=true}
  }
  for(const path of members.keys()){
   if(!path.endsWith('.rels')){
    if(/\.rels$/i.test(path))ambiguous=true;
    continue;
   }
   for(const rel of xml(path,MB).getElementsByTagNameNS('*','Relationship')){
    const kind=rel.getAttribute('Type')||'',target=rel.getAttribute('Target')||'';
    if(path==='word/_rels/document.xml.rels'){
     const id=rel.getAttribute('Id');
     if(!id||ids.has(id))ambiguous=true;
     ids.add(id);
    }
    if((rel.getAttribute('TargetMode')||'').toLowerCase()==='external'||/^(?:[a-z]+:|[\\/]{2})/i.test(target)){
     ensure(kind.endsWith('/hyperlink'),'含外链图片、外部模板或链接对象，请先在 Word 中将其转为本地内容。');
     continue;
    }
    countReference(target);
    if(path==='_rels/.rels'&&kind.endsWith('/officeDocument')){
     ensure(!main&&(target.replace(/^\//,'')===part||literalPart('',target)===part));main=true;
    }
    if(path==='word/_rels/document.xml.rels'&&(kind.endsWith('/image')||kind.endsWith('/header')||kind.endsWith('/footer'))){
     let resolved=target.startsWith('/')?target.slice(1):'word/'+target.replace(/^\.\//,'');
     if(!members.has(resolved))resolved=literalPart(part,target);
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
  function photoType(path){
   if(template||ambiguous||!/^word\/media\/[\w.-]+\.(?:jpe?g|png)$/i.test(path)||
    !members.has(path)||references.get(basename(path))!==1)return;
   const ext=path.split('.').pop().toLowerCase(),mime=ext==='png'?'image/png':'image/jpeg';
   const match=overrides.filter(n=>n.getAttribute('PartName')?.toLowerCase()==='/'+path.toLowerCase());
   const declarations=match.length?match:Array.from(types.getElementsByTagNameNS('*','Default')).filter(n=>n.getAttribute('Extension')?.toLowerCase()===ext);
   if(declarations.length===1&&declarations[0].getAttribute('ContentType')===mime)return mime;
  }
  // Use original offsets to copy untouched members verbatim, including data
  // descriptors. Template conversion also changes the main content type.
  async function write(text,verify,asTemplate=false,photos){
   if(!photos?.size&&text===source&&template===asTemplate){await verifySource();return file}
   const updates=new Map();
   for(const [path,image] of photos||[]){
    ensure(!asTemplate&&image.type&&photoType(path)===image.type&&image.bytes instanceof Uint8Array&&image.bytes.length<=20*MB,
     '附图类型或引用已变化，未生成副本。');
    updates.set(path,image.bytes);
   }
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
    const value=updates.get(f.name),binary=value instanceof Uint8Array;
    const edited=binary?value:encoder.encode(value.replace(/^(<\?xml[^>]*encoding\s*=\s*["'])utf-16(?:le|be)?/i,'$1UTF-8'));
    expanded+=edited.length-f.len;
    ensure(binary||edited.length<=(f.name===part?12*MB:MB),'修改后的文档过大，请缩短填写内容。');
    const compressed=!binary&&edited.length>32768&&await documentDeflate(edited);
    // Load media headers only for confirmed replacements. Preserve ZIP extras,
    // remove any prior descriptor and recalculate both copies of CRC and size.
    const head=f.head?f.head.slice():new Uint8Array(await new Blob([slice(f.offset,f.data)]).arrayBuffer());
    const body=compressed||edited,a=new DataView(head.buffer);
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
  return {doc,source,write,xml,read,resource,packedFont,rels,headers,footers,photoType,template,original,stats,paths:[...members.keys()]};
 }
 return {open,inventory,ensure};
})();
