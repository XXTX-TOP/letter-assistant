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
 async function open(file){
  const template=/\.dotx$/i.test(file.name);
  ensure(/\.do[ct]x$/i.test(file.name),'请在 Word 或 WPS 中将 .doc、.wps 或含宏文档另存为普通 .docx 后再导入。');
  ensure(file.size<=120*MB,'Word 文件超过 120 MB，请先压缩图片或拆分。');
  const bytes=new Uint8Array(await file.arrayBuffer()),v=new DataView(bytes.buffer);
  const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
  ensure(bytes.length>=22);
  ensure(u32(0)!==0xe011cfd0,'文件已加密或采用旧版格式，请先用 Word 或 WPS 打开并另存为未加密的 .docx。');
  let end=bytes.length-22;
  for(;end>=Math.max(0,bytes.length-65557);end--){
   if(u32(end)===0x06054b50&&end+22+u16(end+20)===bytes.length)break;
  }
  ensure(end>=0&&u32(end)===0x06054b50);
  const size=u16(end+10),start=u32(end+16),members=new Map(),seen=new Set();
  ensure(!u32(end+4)&&size===u16(end+8)&&size>0&&size<=3000,unsupported);
  ensure(start+u32(end+12)===end);
  let pos=start,total=0;
  for(let i=0;i<size;i++){
   ensure(pos+46<=end&&u32(pos)===0x02014b50);
   const offset=u32(pos+42),flags=u16(pos+8),method=u16(pos+10),len=u32(pos+24),packed=u32(pos+20);
   const nameLen=u16(pos+28),next=pos+46+nameLen+u16(pos+30)+u16(pos+32);
   ensure(next<=end&&nameLen>0&&nameLen<=2048&&offset+30<=start&&u32(offset)===0x04034b50);
   const name=decode.decode(bytes.subarray(pos+46,pos+46+nameLen)),key=name.toLowerCase();
   ensure(!seen.has(key)&&!/(^\/|[\\:\0]|(?:^|\/)\.\.?(?:\/|$))/.test(name));
   seen.add(key);
   ensure(!(flags&0x41)&&(method===8||method===0)&&!u16(pos+34),unsupported);
   ensure(u16(offset+6)===flags&&u16(offset+8)===method&&u16(offset+26)===nameLen);
   const data=offset+30+nameLen+u16(offset+28);
   ensure(data+packed<=start&&(method||len===packed)&&decode.decode(bytes.subarray(offset+30,offset+30+nameLen))===name);
   ensure((total+=len)<=200*MB&&len<=120*MB,'解压后的文档过大，请拆分后再导入。');
   ensure(!/(^|\/)(vbaproject(?:signature)?\.bin|activex\/|embeddings\/|_xmlsignatures\/)/.test(key),
    '为保留签名和嵌入对象的完整性，请用 Word 或 WPS 处理含宏、数字签名或嵌入对象的文档。');
   members.set(name,{offset,pos,next,data,packed,method,len,crc:u32(pos+16)});
   pos=next;
  }
  ensure(pos===end&&members.has(part)&&members.has('[Content_Types].xml')&&members.has('_rels/.rels'));
  let last=0;
  for(const f of [...members.values()].sort((a,b)=>a.offset-b.offset)){
   ensure(f.offset>=last);
   last=f.data+f.packed;
   // A streaming ZIP may append a descriptor, with or without the optional
   // marker. A real CRC can equal that marker, so verify both forms.
   if(u16(f.pos+8)&8){
    const matches=i=>i+12<=start&&u32(i)===f.crc&&u32(i+4)===f.packed&&u32(i+8)===f.len;
    if(last+16<=start&&u32(last)===0x08074b50&&matches(last+4))last+=16;
    else{ensure(matches(last));last+=12}
   }else ensure(u32(f.offset+14)===f.crc&&u32(f.offset+18)===f.packed&&u32(f.offset+22)===f.len);
   f.after=last;
  }
  function read(path,limit=12*MB){
   const f=members.get(path);
   ensure(f);
   ensure(f.len<=limit,'单个文档部件过大，请拆分或压缩后重试。');
   const raw=bytes.subarray(f.data,f.data+f.packed);
   // One extra byte catches truncated output when the stated size is too small.
   const out=f.method===0?raw:LetterInflate.inflateSync(raw,{out:new Uint8Array(f.len+1)});
   ensure(out.length===f.len&&crc(out)===f.crc);
   return out;
  }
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
   if(text===source&&template===asTemplate)return file;
   const updates=new Map();
   if(text!==source){verify(parseXML(text));updates.set(part,text)}
   const output=asTemplate?dot:type;
   if(template!==asTemplate){
    const copy=types.cloneNode(true);
    const target=Array.from(copy.getElementsByTagNameNS('*','Override')).find(n=>n.getAttribute('PartName')==='/'+part);
    target.setAttribute('ContentType',output+'.main+xml');
    updates.set('[Content_Types].xml',new XMLSerializer().serializeToString(copy));
   }
   const directory=bytes.slice(start,end),tail=bytes.slice(end),b=new DataView(directory.buffer),chunks=[];
   let cursor=0,delta=0;
   for(const [path,f] of [...members].sort((l,r)=>l[1].offset-r[1].offset)){
    if(delta)b.setUint32(f.pos-start+42,f.offset+delta,true);
    if(!updates.has(path))continue;
    const edited=encoder.encode(updates.get(path).replace(/^(<\?xml[^>]*encoding\s*=\s*["'])utf-16(?:le|be)?/i,'$1UTF-8'));
    ensure(edited.length<=12*MB&&total+edited.length-f.len<=200*MB,'修改后的文档过大，请缩短填写内容。');
    let compressed;
    if(edited.length>32768&&typeof CompressionStream!=='undefined'){
     try{
      const stream=new Blob([edited]).stream().pipeThrough(new CompressionStream('deflate'));
      const deflated=new Uint8Array(await new Response(stream).arrayBuffer());
      if(deflated.length<edited.length)compressed=deflated.subarray(2,deflated.length-4);
     }catch(_){/* Older WebKit and Firefox can store the edited part. */}
    }
    const head=bytes.slice(f.offset,f.data),body=compressed||edited,a=new DataView(head.buffer);
    for(const [at,n] of [[6,u16(f.pos+8)&~14],[8,compressed?8:0],[14,crc(edited)],[18,body.length],[22,edited.length]]){
     const set=at<14?'setUint16':'setUint32';
     a[set](at,n,true);b[set](f.pos-start+at+2,n,true);
    }
    chunks.push(bytes.subarray(cursor,f.offset),head,body);
    cursor=f.after;delta+=f.data+body.length-f.after;
   }
   new DataView(tail.buffer).setUint32(16,start+delta,true);
   const blob=new Blob([...chunks,bytes.subarray(cursor,start),directory,tail],{type:output});
   ensure(blob.size<=120*MB,'生成的文件超过 120 MB，请先压缩图片或拆分。');
   return blob;
  }
  // A saved original must be exactly the bytes inspected here, even if
  // the source file changes while the user is confirming library import.
  return {doc,source,write,xml,read,rels,headers,footers,template,original:bytes.buffer,paths:[...members.keys()]};
 }
 return {open,ensure};
})();
