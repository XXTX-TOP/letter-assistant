// OFD 1.0 writer for horizontal A4 text. No external converter, signature stub,
// font URLs, file paths supplied by a document or opaque XML passthrough.
const letterOfd=(()=>{
 const ns='http://www.ofdspec.org/2016',pageBox='0 0 210 297';
 const node=typeof module==='object'&&module.exports;
 const sfnt=()=>node?require('./font-sfnt.js'):letterSfnt;
 const subset=()=>node?require('./font-subset.js'):letterFontSubset;
 const ensure=(ok,why)=>{if(!ok)throw Error(why)};
 function esc(s){
  ensure(typeof s==='string'&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/u.test(s),'OFD 含无法显示的字符。');
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
 }
 function doc(tag,body,attrs=''){
  return '<?xml version="1.0" encoding="UTF-8"?>\n<ofd:'+tag+' xmlns:ofd="'+ns+'"'+attrs+'>'+body+'</ofd:'+tag+'>';
 }
 function n(value){
  ensure(Number.isFinite(value)&&Math.abs(value)<1000,'OFD 位置超限。');
  return String(Math.round(value*10000)/10000);
 }
 function color(values){
  ensure(Array.isArray(values)&&values.length===3&&values.every(v=>Number.isInteger(v)&&v>=0&&v<=255),'颜色不完整。');
  return values.join(' ');
 }
 function guid(){
  const a=crypto.getRandomValues(new Uint8Array(16));
  a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;
  return Array.from(a,b=>b.toString(16).padStart(2,'0')).join('');
 }
 function coverage(meta,chars,name){
  const missing=meta.missing(chars);
  ensure(!missing.count,name+' 缺少 '+missing.count+' 个字符（'+missing.examples.join('、')+'），已停止导出。');
 }
 async function make({pages,faces,fields,reserve,proof},{pack,program}){
  ensure(pages.length&&pages.length<=500,'请将公文拆分至 500 页以内。');
  ensure(!reserve||pages.filter(p=>p.seal).length===1,'无法唯一定位落款，未生成签章预留区域。');
  const used=new Map();
  for(const page of pages){
   ensure(page.runs.length,'空白页无法导出，请核对分页。');
   for(const r of page.runs){
    ensure(faces.has(r.face),'OFD 字体未绑定。');
    if(!used.has(r.face))used.set(r.face,new Set());
    const set=used.get(r.face);
    for(const c of r.text)set.add(c);
   }
  }
  let max=0;
  const id=()=>++max;
  const reduce=await subset().forText(program);
  const assets=[],fonts=[],ids=new Map(),refs=[],meta=[];
  for(const [key,set] of used){
   const {bytes,label}=faces.get(key);
   const original=sfnt().parse(bytes,true),chars=Array.from(set).join('');
   ensure(original.subset,label+' 的字库许可不允许按字嵌入。');
   coverage(original,chars,label);
   const data=reduce(bytes,new Set(Array.from(set,c=>c.codePointAt(0))));
   ensure(data&&data.length<bytes.length,label+' 未能生成有效字形子集。');
   const check=sfnt().parse(data,true);
   ensure(check.subset&&check.postscript===original.postscript&&check.family.every(f=>original.family.includes(f)),
    label+' 子集字名或许可不符。');
   coverage(check,chars,label);
   const fid=id(),file='font-'+fid+'.ttf';
   ids.set(key,fid);assets.push(['Doc_0/Res/'+file,data]);
   fonts.push('<ofd:Font ID="'+fid+'" FontName="'+esc(check.postscript)+'" FamilyName="'+esc(check.family[0])+
    '"><ofd:FontFile>'+file+'</ofd:FontFile></ofd:Font>');
  }
  function field(name,value){
   if(value)meta.push('<ofd:CustomData Name="'+esc(name)+'">'+esc(value)+'</ofd:CustomData>');
  }
  for(const [key,value] of Object.entries(fields))field('LA.gov.'+key,value);
  field('LA.fontMode',proof?'OpenProof':'SelectedTTF');
  field('LA.signatureStatus','Unsigned');
  for(let i=0;i<pages.length;i++){
   const page=pages[i],pid=id(),layer=id(),path='Pages/Page_'+i+'/Content.xml';
   const content=[];
   refs.push('<ofd:Page ID="'+pid+'" BaseLoc="'+path+'"/>');
   if(reserve&&page.seal){
    const [x,y,w,h]=page.seal;
    ensure(x>=28&&y>=37&&x+w<=184.05&&y+h<=262.05&&w>0&&h>0,'预留签章位置超出版心。');
    field('LA.seal.pageID',String(pid));
    field('LA.seal.boundaryMM',page.seal.map(n).join(' '));
   }
   for(const r of page.runs){
    ensure(r.y>0&&r.y<297&&r.size>0&&r.size<40&&r.x.length===Array.from(r.text).length&&
     r.x.length&&r.x.every(x=>x>=0&&x<210),'文字坐标或间距不完整。');
    // Coordinate system is page-relative. DeltaX stores advances, not glyph widths.
    const dx=r.x.slice(1).map((x,k)=>n(x-r.x[k])).join(' ');
    content.push('<ofd:TextObject ID="'+id()+'" Boundary="'+pageBox+'" Font="'+ids.get(r.face)+'" Size="'+n(r.size)+
     '"'+(r.bold?' Weight="700"':'')+'><ofd:FillColor Value="'+color(r.color)+'"/><ofd:TextCode X="'+n(r.x[0])+
     '" Y="'+n(r.y)+'"'+(dx?' DeltaX="'+dx+'"':'')+'>'+esc(r.text).replace(/ /g,'&#x20;')+'</ofd:TextCode></ofd:TextObject>');
   }
   for(const l of page.rules){
    const data='M '+n(l.x)+' '+n(l.y)+' L '+n(l.endX)+' '+n(l.endY);
    content.push('<ofd:PathObject ID="'+id()+'" Boundary="'+pageBox+'" Stroke="true" Fill="false" LineWidth="'+n(l.width)+
     '"><ofd:StrokeColor Value="'+color(l.color)+'"/><ofd:AbbreviatedData>'+data+'</ofd:AbbreviatedData></ofd:PathObject>');
   }
   assets.push(['Doc_0/'+path,doc('Page','<ofd:Content><ofd:Layer ID="'+layer+'">'+content.join('')+'</ofd:Layer></ofd:Content>')]);
  }
  // A proposed rectangle is ordinary application metadata. Only a real signing
  // service may create Signatures.xml, SignedValue.dat or a StampAnnot.
  const info='<ofd:DocID>'+guid()+'</ofd:DocID><ofd:Title>'+esc(fields.title)+'</ofd:Title>'+
   '<ofd:Creator>工作联系函助手</ofd:Creator><ofd:CustomDatas>'+meta.join('')+'</ofd:CustomDatas>';
  const idx=doc('OFD','<ofd:DocBody><ofd:DocInfo>'+info+'</ofd:DocInfo><ofd:DocRoot>Doc_0/Document.xml</ofd:DocRoot></ofd:DocBody>',
   ' Version="1.0" DocType="OFD"');
  const body=doc('Document','<ofd:CommonData><ofd:MaxUnitID>'+max+'</ofd:MaxUnitID><ofd:PageArea>'+
   '<ofd:PhysicalBox>'+pageBox+'</ofd:PhysicalBox><ofd:ContentBox>28 37 156 225</ofd:ContentBox>'+
   '</ofd:PageArea><ofd:PublicRes>PublicRes.xml</ofd:PublicRes></ofd:CommonData><ofd:Pages>'+refs.join('')+'</ofd:Pages>');
  const res=doc('Res','<ofd:Fonts>'+fonts.join('')+'</ofd:Fonts>',' BaseLoc="Res"');
  const blob=await pack([['OFD.xml',idx],['Doc_0/Document.xml',body],['Doc_0/PublicRes.xml',res],...assets]);
  return blob.slice(0,blob.size,'application/ofd');
 }
 return {make};
})();
if(typeof module==='object'&&module.exports)module.exports=letterOfd;
