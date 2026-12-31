'use strict';
(()=>{
const $=id=>document.getElementById(id),MB=1024*1024;
const strict=new TextDecoder('utf-8',{fatal:true});
const limits={maxPackageBytes:32*MB,maxEntries:1000,maxEntryBytes:16*MB,maxTotalUncompressedBytes:96*MB,maxCompressionRatio:100,maxXmlBytes:2*MB,maxFontBytes:16*MB,maxImagePixels:12_000_000,maxCanvasPixels:10_000_000,maxRecursionDepth:12,maxActionsPerNode:1,maxMediaBytes:1,maxMediaResourceCount:1,maxAttachmentBytes:1};
const fail=(ok,what)=>{if(!ok)throw Error(what)};
const invalid='文件不是可支持的普通 OFD 压缩包，或文件已损坏。';
function crc(bytes){let val=0xffffffff;for(const b of bytes){val^=b;for(let i=0;i<8;i++)val=(val>>>1)^(0xedb88320&-(val&1))}return (~val)>>>0}
function imageDimensions(bytes,name){
 const pixelBudget=limits.maxImagePixels;
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const size=(w,h)=>fail(Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=pixelBudget&&h<=Math.floor(pixelBudget/w),'图片像素超限。');
 if(/\.png$/i.test(name)){
  fail(bytes.length>=33&&[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b)&&d.getUint32(8)===13&&d.getUint32(12)===0x49484452,'图片不是支持的 PNG。');
  size(d.getUint32(16),d.getUint32(20));return;
 }
 const malformed='图片不是支持的普通 JPEG。';
 fail(bytes.length>=4&&bytes[0]===0xff&&bytes[1]===0xd8,malformed);
 let p=2,frame=false,segments=0;
 while(p<bytes.length){
  fail(++segments<=4096&&p<=4*MB,malformed);
  fail(bytes[p++]===0xff,malformed);
  while(p<bytes.length&&bytes[p]===0xff){fail(p<4*MB,malformed);p++}
  fail(p<bytes.length&&p<=4*MB,malformed);
  const marker=bytes[p++];
  fail(marker!==0x00&&marker!==0x01&&!(marker>=0xd0&&marker<=0xd9)&&p+2<=bytes.length,malformed);
  const length=d.getUint16(p);
  fail(length>=2&&p+length<=bytes.length&&p+length<=4*MB,malformed);
  if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)){
   // Baseline, extended sequential and progressive DCT frames only.
   fail(!frame&&[0xc0,0xc1,0xc2].includes(marker)&&length>=8,malformed);
   const components=bytes[p+7];
   fail([1,3,4].includes(components)&&length===8+3*components&&bytes[p+2]===8,malformed);
   size(d.getUint16(p+5),d.getUint16(p+3));frame=true;
  }
  if(marker===0xda){
   fail(frame&&length>=6,malformed);
   const components=bytes[p+2];
   fail(components>0&&components<=4&&length===6+2*components,malformed);
   // Header bounds, not entropy decoding or file authentication.
   return;
  }
  p+=length;
 }
 fail(false,malformed);
}
function xmlSafety(bytes,name){
 const s=strict.decode(bytes);
 fail(!/<\s*[!?](?!\?xml\s)|<!\s*(?:doctype|entity)|\b(?:https?|ftp|file|javascript|data):/i.test(s.replace(/https?:\/\/www\.ofdstandard\.org(?:\/[^\s"'<>]*)?/ig,'')),'不支持外部资源、DTD、处理指令或活动内容。');
 const parsed=new DOMParser().parseFromString(s,'application/xml');
 fail(!parsed.getElementsByTagNameNS('*','parsererror').length,'OFD XML 无法解析。');
 const all=parsed.getElementsByTagName('*');fail(all.length<=20000,'XML 对象过多，拒绝打开。');
 for(const el of all){
  fail(!/^(?:Signatures?|SignatureList|SignedValue|Seal|Encryptions?|EncryptInfo|Attachments?|Actions?|Action|URI|Link|Script|JavaScript|Movie|Sound)$/i.test(el.localName),'暂不支持签章、加密、附件或活动内容。');
  for(const a of el.attributes){
   if(a.namespaceURI==='http://www.w3.org/2000/xmlns/')continue;
   fail(!/(?:^|[\s"'=])(?:[a-z][a-z0-9+.-]*:|\/\/)|(^|[\/\\])\.\.(?:[\/\\]|$)/i.test(a.value),'拒绝外部链接或越界路径。');
  }
  if(/^(?:DocRoot|BaseLoc|FileLoc|FontFile|ImageFile|MediaFile|PublicRes|DocumentRes|PageRes)$/i.test(el.localName)){
   const p=el.textContent.trim();
   fail(!/[\\:\0]|(^|\/)\.\.?(\/|$)|^\/\//.test(p),'拒绝越界资源路径。');
  }
 }
}
function preflight(bytes){
 fail(bytes.length>=22&&bytes.length<=limits.maxPackageBytes,'OFD 压缩文件超过 32 MiB 或无效。');
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=p=>d.getUint16(p,true),u32=p=>d.getUint32(p,true);
 let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);--i)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){e=i;break}
 fail(e>=0&&u32(e+4)===0,invalid);
 const count=u16(e+10),start=u32(e+16);fail(count&&count===u16(e+8)&&count<=limits.maxEntries&&start+u32(e+12)===e,invalid);
 let pos=start,total=0;const names=new Set(),regions=[];
 for(let i=0;i<count;i++){
  fail(pos+46<=e&&u32(pos)===0x02014b50,invalid);
  const flags=u16(pos+8),method=u16(pos+10),checksum=u32(pos+16),packed=u32(pos+20),len=u32(pos+24),n=u16(pos+28),next=pos+46+n+u16(pos+30)+u16(pos+32),offset=u32(pos+42);
  fail(n>0&&n<=1024&&next<=e&&u16(pos+34)===0&&!(flags&~0x0806)&&(method===0||method===8),'不支持加密、流式或 ZIP64 OFD。');
  const name=strict.decode(bytes.subarray(pos+46,pos+46+n));const key=name.toLowerCase();
  fail(!names.has(key)&&!/[\\:\0]|^\/|(^|\/)\.\.?(\/|$)|\/\//.test(name),'ZIP 路径重复或越界。'); names.add(key);
  fail(!/(^|\/)(signs?|signatures?|encryptions?|decryptions?|attachments?)(\/|\.|$)/i.test(name),'暂不支持签章、加密或附件。');
  fail((total+=len)<=limits.maxTotalUncompressedBytes&&len<=limits.maxEntryBytes&&len<=Math.max(1,packed)*limits.maxCompressionRatio&&(method!==0||len===packed),'OFD 解压预算超限。');
  fail(offset+30<=start&&u32(offset)===0x04034b50&&u16(offset+6)===flags&&u16(offset+8)===method&&u32(offset+14)===checksum&&u32(offset+18)===packed&&u32(offset+22)===len&&u16(offset+26)===n,invalid);
  const body=offset+30+n+u16(offset+28);fail(body+packed<=start&&strict.decode(bytes.subarray(offset+30,offset+30+n))===name,invalid);regions.push([offset,body+packed]);
  const dir=name.endsWith('/');
  fail(dir?len===0:/\.(xml|ttf|otf|png|jpe?g)$/i.test(name),'OFD 含未支持的文件类型。');
  if(!dir){
   const raw=bytes.subarray(body,body+packed),out=method===0?raw:LetterInflate.inflateSync(raw,{out:new Uint8Array(len+1)});
   fail(out.length===len&&crc(out)===checksum,'OFD 部件校验失败。');
   if(/\.xml$/i.test(name)){fail(len<=limits.maxXmlBytes,'OFD XML 过大。');xmlSafety(out,name)}
   else if(/\.(ttf|otf)$/i.test(name)){
    fail(out.length>=12&&((out[0]===0&&out[1]===1&&out[2]===0&&out[3]===0)||String.fromCharCode(...out.subarray(0,4))==='OTTO'),'仅支持普通 TTF/OTF 内嵌字体。');
   }else imageDimensions(out,name);
  }
  pos=next;
 }
 fail(pos===e&&names.has('ofd.xml'),invalid);
 regions.sort((a,b)=>a[0]-b[0]);for(let i=0,after=0;i<regions.length;i++){fail(regions[i][0]===after,invalid);after=regions[i][1];if(i===regions.length-1)fail(after===start,invalid)}
}
let doc=null,index=0,busy=false;
function status(text,error=false){$('status').textContent=text;$('status').className=error?'error':''}
function controls(){
 $('file').disabled=busy;
 $('prev').disabled=busy||!doc||index===0;$('next').disabled=busy||!doc||index+1>=doc.pageCount;
 for(const id of ['zoom','query','search','close'])$(id).disabled=busy||!doc;
 $('page').textContent=doc?String(index+1)+' / '+doc.pageCount:'— / —';
}
async function discard(){const old=doc;doc=null;index=0;$('paper').hidden=true;$('paper').width=$('paper').height=1;$('results').textContent='';if(old)await old.close()}
const warnings=new Set();
async function render(){
 const page=await doc.getPage(index),viewport=page.getViewport({dpi:96*Number($('zoom').value)});
 const canvas=$('paper');const w=Math.ceil(viewport.width),h=Math.ceil(viewport.height);
 fail(w>0&&h>0&&w<=5000&&h<=5000&&w*h<=limits.maxCanvasPixels,'页面或放大倍率超过显示预算。');
 canvas.hidden=true;canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
 await page.render({canvasContext:ctx,viewport}).promise;canvas.hidden=false;$('results').textContent='';
 status('已显示第 '+(index+1)+' 页'+(warnings.size?'；存在渲染警告，结果可能不完整，不能作为正式版式核对。':'；本地只读预览。'));
}
async function run(work){if(busy)return;busy=true;controls();try{await work()}catch(e){await discard().catch(()=>{});status('无法阅读：'+String(e?.message||e).slice(0,200),true)}finally{busy=false;controls()}}
// No native script handler. The Mac host observes this single fixed
// result, never a status string, file name, document object or exception.
$('file').addEventListener('click',()=>{delete $('file').dataset.readResult});
$('file').addEventListener('change',()=>{
 const file=$('file').files[0];$('file').value='';
 if(!file)return;
 run(async()=>{
  let result='read';
  try{
   await discard();warnings.clear();status('正在检查并打开本地文档…');
   result='invalid';
   fail(/\.ofd$/i.test(file.name)&&file.size<=limits.maxPackageBytes,'请选择不超过 32 MiB 的 OFD 文件。');
   result='read';
   const bytes=new Uint8Array(await file.arrayBuffer());
   result='invalid';preflight(bytes);
   result='decode';
   const font=Uint8Array.from(atob('FONT_BASE64'),c=>c.charCodeAt(0));
   doc=await OFDRWViewer.OFDDocument.open({source:{kind:'arraybuffer',data:bytes},limits,defaultFonts:[{data:font,family:'Letter Fang'}],onWarning(w){warnings.add(w.code)}});
   fail(doc.pageCount>0&&doc.pageCount<=100,'暂只支持 1–100 页 OFD。');
   result='render';await render();
   result=warnings.size?'review':'ok';
  }finally{$('file').dataset.readResult=result}
 });
});
$('prev').onclick=()=>run(async()=>{if(index>0)index--;await render()});
$('next').onclick=()=>run(async()=>{if(index+1<doc.pageCount)index++;await render()});
$('zoom').onchange=()=>run(render);
$('close').onclick=()=>run(async()=>{await discard();status('请选择一个本地 OFD 文件。')});
$('search').onclick=()=>run(async()=>{
 const q=$('query').value.trim();if(!q){$('results').textContent='请输入查找文字。';return}
 const page=await doc.getPage(index),t=await page.getTextContent({includeChars:false,maxTextItems:20000,maxTextChars:100000});
 const val=t.items.map(x=>x.text||'').join('');let count=0,at=0;while((at=val.indexOf(q,at))>=0){count++;at+=q.length}
 $('results').textContent='本页文字匹配 '+count+' 次'+(t.truncated.items||t.truncated.chars?'（提取达到上限）':'')+'；只支持可提取文字，不含 OCR。';
});
})();
