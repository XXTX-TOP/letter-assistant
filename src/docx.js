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
  // XML and obfuscated fonts already have private bytes. Feed bounded views
  // on demand, without a second full Blob or transferring the backing store.
  let offset=0;
  const input=typeof ReadableStream==='function'&&data instanceof Uint8Array?new ReadableStream({
   pull(controller){
    const chunk=data.subarray(offset,offset+65536);
    if(chunk.length)controller.enqueue(chunk);
    offset+=chunk.length;
    if(offset>=data.length)controller.close();
   }
  }):new Blob([data]).stream();
  const stream=input.pipeThrough(codec);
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
   let chunk;
   try{
    chunk=await (data.size<=step?data:data.slice(i,i+step)).arrayBuffer();
    if(chunk.byteLength!==Math.min(step,data.size-i))throw Error('图片读取不完整。');
   }catch(reason){
    // WebKit may clone a Blob successfully but reject reads inside a worker.
    // Only this path can request the original image strings for the same job.
    if(data.type!=='image/jpeg'&&data.type!=='image/png')throw reason;
    throw Object.assign(Error('无法读取图片数据。'),{name:'PhotoBlobReadError'});
   }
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
const layoutRules=typeof module!=='undefined'?require('./layout.js'):northLayout;
const printRules=layoutRules.rules;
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
function p(inner,{line=letter.body.line,indent=0,left=0,align='left',before=0,after=0,keep=false,together=false,pageBefore=false,auto=false,multiple=0,tabs='',border='',style='',list=null,hanging=0,f=fbody,gov=false,right=0,issue=null}={}){
 return `<w:p><w:pPr>${style?'<w:pStyle w:val="'+style+'"/>':''}${keep?'<w:keepNext/>':''}${together?'<w:keepLines/>':''}${pageBefore?'<w:pageBreakBefore/>':''}${widow}${list?'<w:numPr><w:ilvl w:val="0"/><w:numId w:val="'+list.id+'"/></w:numPr>':''}${border}${tabs}${gov?wrapRules.replace(/<w:kinsoku[^>]*\/>/,'<w:kinsoku/>'):wrapRules}<w:spacing w:before="${before}" w:after="${after}" w:line="${multiple||line}" w:lineRule="${multiple?'auto':auto?'atLeast':'exact'}"/><w:ind w:left="${left}" ${right?'w:right="'+right+'" ':''}${gov&&issue?'w:firstLineChars="100" ':gov&&indent>0?'w:firstLineChars="200" ':''}${hanging?'w:hanging="'+hanging+'"':'w:firstLine="'+indent+'"'}/><w:jc w:val="${align}"/>${f}</w:pPr>${inner}</w:p>`;
}
const textP=(s,opts={})=>p(run(s,opts.f,opts.marks),opts);
// Inline government captions share a paragraph with their body. Only
// plain body fields carry this descriptor, never a control or bookmark.
// Resolve the user's marks after separating the default run styles.
function projectP(inner,options={}){
 const {gov,lead,text,marks,f}=options;
 if(gov&&lead&&(options.field==='body'||options.field==='afterTable')&&
   !options.handLines&&!options.noticeKey&&!options.issue&&!/<w:(?:sdt|bookmarkStart|drawing|fldChar)\b/.test(inner)){
  const prefix=lead.level>2?fmt.styledFont(f,1,''):
   f.replace(/w:(eastAsia|cs)="[^"]+"/g,(_,slot)=>'w:'+slot+'="'+esc(lead.font)+'"');
  inner=run(text.slice(0,lead.end),prefix,fmt.clip(marks,0,lead.end))+
   run(text.slice(lead.end),f,fmt.clip(marks,lead.end,text.length));
 }
 return p(inner,options);
}
// Both a standalone DOCX and the Word add-in use real paragraphs with
// identical first-line, line-spacing, heading and keep-with-next rules.
// keepNext chains across the salutation, body, closing and signature in some
// readers. Only anchor a short final body paragraph. Never split its text, add
// a hard page break, or drop widow/orphan control to force a page count.
function fitsTail(s,width){
 const rule=letter.body;
 let room=rule.maxFollowLines*width-rule.firstLine;
 const em=rule.halfPoints*10;
 for(const c of s){
  room-=c.codePointAt(0)<128?em/2:em;
  if(room<0)return false;
 }
 return true;
}
const defaultBodyWidth=layoutRules.page({template:'november',mode:'both'}).width;
function letterParagraph(s,keep=false,marks,bodyFont=fbody,width=defaultBodyWidth){
 return paragraph(s,keep&&fitsTail(s,width),marks,bodyFont);
}
function paragraph(s,keep,marks,bodyFont){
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
  for(const part of projectWriter(m,{fmt,p:m.gov?projectP:p,textP,run,font,table,imageRun,art,rels,files,links,xml,ns}))parts.push(part);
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
 m.body.forEach((s,i)=>parts.push(letterParagraph(s,i===m.body.length-1&&!m.blocks.length,m.rich?.body[i],bodyFont,g.width)));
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
 if(m.closing)parts.push(paragraph(m.closing,true,m.rich?.closing,bodyFont));
 m.attachments.forEach((s,i)=>parts.push(paragraph(s,true,m.rich?.attachments[i],bodyFont)));
 // One centered paragraph keeps company, branch and date on the same axis and page.
 parts.push(textP(m.sign.join('\n'),{f:bodyFont,marks:fmt.join(m.sign,m.rich?.sign),line:letter.sign.line,align:'center',left:Math.max(0,g.width-Math.round(280*m.signWidth)),together:letter.sign.keepLines,before:m.proofCompact===true?letter.sign.trialBefore:letter.sign.before}));
 }
 const id=links.find(r=>r[1]==='header')?.[0];
 const hdr=id?'<w:headerReference w:type="default" r:id="rId'+id+'"/>':'';
 const even=m.gov&&hasFooter?links.push([links.length+1,'footer','footer2.xml']):0;
 const ftr=hasFooter?'<w:footerReference w:type="default" r:id="rId2"/>'+(even?'<w:footerReference w:type="even" r:id="rId'+even+'"/>':''):'';
 const sect=`<w:sectPr>${hdr}${ftr}<w:pgSz w:w="${g.w}" w:h="${g.h}"${g.landscape?' w:orient="landscape"':''}/><w:pgMar w:top="${g.t}" w:right="${g.r}" w:bottom="${g.b}" w:left="${g.l}" w:header="${g.header}" w:footer="${g.footer}" w:gutter="0"/><w:docGrid w:type="${m.gov?'lines':section.docGrid}"${m.gov?' w:linePitch="'+m.line+'"':''}/></w:sectPr>`;
 files.push(['word/document.xml',xml+`<w:document ${ns}><w:body>${parts.join('')}${sect}</w:body></w:document>`]);
 const classic=m.footerMode==='classic';
 const western=m.gov?'宋体':classic?'Helvetica Neue':'Calibri',eastern=classic?'Arial Unicode MS':'宋体',fs=m.gov?28:classic?16:18;
 const ffoot=m.groupReport?font(m.family,18).replace('000000','647786'):`<w:rPr><w:rFonts w:ascii="${western}" w:hAnsi="${western}" w:eastAsia="${eastern}" w:cs="Times New Roman"/>${classic?'<w:b/><w:bCs/>':''}<w:color w:val="${classic?'606060':'000000'}"/><w:sz w:val="${fs}"/><w:szCs w:val="${fs}"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr>`;
 const fieldRun=inner=>'<w:r>'+ffoot+inner+'</w:r>';
 const field=name=>fieldRun('<w:fldChar w:fldCharType="begin"/>')+
  fieldRun('<w:instrText xml:space="preserve"> '+name+'  \\* MERGEFORMAT </w:instrText>')+
  fieldRun('<w:fldChar w:fldCharType="separate"/>')+run('1',ffoot)+fieldRun('<w:fldChar w:fldCharType="end"/>');
 const footer=m.project&&m.pageStyle==='single'?field('PAGE'):m.project&&m.pageStyle==='dash'?run('— ',ffoot)+field('PAGE')+run(' —',ffoot):run('第 ',ffoot)+field('PAGE')+run(' 页 共 ',ffoot)+field('NUMPAGES')+run(' 页',ffoot);
 // Keep both the original DrawingML page-number box and its VML fallback.
 if(even){
  for(const i of [1,2]){
   const side=i===1?'right':'left';
   files.push(['word/footer'+i+'.xml',xml+'<w:ftr '+ns+'>'+p(footer,{align:side,[side]:g.pageInset,line:300,f:ffoot})+'</w:ftr>']);
  }
 }else if(hasFooter)files.push(['word/footer1.xml',xml+(m.project?'<w:ftr '+ns+'>'+p((m.groupReport?.department?run(m.groupReport.department+'  |  ',ffoot):'')+footer,{align:m.groupReport?'right':'center',line:m.groupReport?240:300,f:ffoot})+'</w:ftr>':footerXml.split('%%FIELDS%%').join(footer))]);
 const styles=m.project?['Title','Heading1','Heading2',...(m.gov?['Heading3','Heading4']:[])].map((id,i)=>`<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${i?'heading '+i:'Title'}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/>${i?'<w:outlineLvl w:val="'+(i-1)+'"/>':''}</w:pPr></w:style>`).join(''):'';
 const base=m.project?font(fmt.faces.name(m.typography?.body,m.family),m.size*2):bodyFont;
 files.push(['word/styles.xml',xml+`<w:styles xmlns:w="${wns}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${base}</w:style>${styles}<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:snapToGrid w:val="0"/><w:jc w:val="left"/></w:pPr>${ffoot}</w:style></w:styles>`]);
 const subsetted=m.embed&&await addFonts(files,links,nativeSong,m);
 files.push(['word/settings.xml',xml+`<w:settings xmlns:w="${wns}">${m.embed?'<w:embedTrueTypeFonts/>':''}${subsetted?'<w:saveSubsetFonts/>':''}${even?'<w:evenAndOddHeaders/>':''}<w:characterSpacingControl w:val="${m.gov?'doNotCompress':section.characterSpacingControl}"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="${section.compatibilityMode}"/></w:compat></w:settings>`]);
 const packageRels=[[1,'officeDocument','word/document.xml']];
 let customType='';
 if(m.gov){
  const uri='http://schemas.openxmlformats.org/officeDocument/2006/';
  packageRels.push([2,'custom-properties','docProps/custom.xml']);
  customType='<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>';
  const properties=Object.entries(m.gov.fields).map(([key,value],index)=>
   '<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="'+(index+2)+'" name="'+esc(m.gov.names[key])+'"><vt:lpwstr>'+esc(value)+'</vt:lpwstr></property>');
  files.push(['docProps/custom.xml',xml+'<Properties xmlns="'+uri+'custom-properties" xmlns:vt="'+uri+'docPropsVTypes">'+properties.join('')+'</Properties>']);
 }
 files.push(['_rels/.rels',rels(packageRels)],['word/_rels/document.xml.rels',rels(links)]);
 const types=[['document','document.main'],['styles','styles'],['footer1','footer'],['settings','settings']];
 if(!hasFooter)types.splice(2,1);
 if(even)types.push(['footer2','footer']);
 if(id)types.push(['header1','header']);
 if(m.listCount)types.push(['numbering','numbering']);
 if(m.embed)types.push(['fontTable','fontTable']);
 files.unshift(['[Content_Types].xml',xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="svg" ContentType="image/svg+xml"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>'+customType+types.map(([name,type])=>`<Override PartName="/word/${name}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`).join('')+'</Types>']);
 if(inspect)inspect(files);
 return packageWriter?packageWriter(files):zip(files);
}
// Use the same ZIP encoder for the explicit font-free Office import copy.
// Only the requested paragraphs go into a live Word field. No page
// settings, logos, headers or ancillary parts should be copied into it.
function projectParagraphs(model,items){
 if(!items.length||items.some(item=>item.type!=='p'||item.list||item.noticeKey))throw Error('正文含特殊对象，不能直接替换。');
 return projectWriter({items,geo:model.geo,typography:model.typography,gov:model.gov},
  {fmt,p:model.gov?projectP:p,textP,run,font});
}
return Object.assign(docx,{packParts:zip,letterParagraph,projectParagraphs});
}
if(typeof module!=='undefined'){module.exports=makeDocx;module.exports.crc=documentCRC;module.exports.coverage=documentCoverage;module.exports.artwork=documentArtwork}
