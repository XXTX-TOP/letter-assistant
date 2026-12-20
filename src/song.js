// Use an installed SimSun when available. A TTC face must become an sfnt before DOCX embedding.
let nativeSong=null;
let originalFace=null;
function installSong(face){
 if(originalFace)document.fonts.delete(originalFace);
 document.fonts.add(face);originalFace=face;resetMetrics();
}
async function useSong(bytes,automatic=false){
 const data=songFace(bytes);
 const face=await new FontFace('OriginalSong',data).load();
 if(automatic&&originalFace)return;
 installSong(face);nativeSong=data;
 $('songInfo').textContent='宋体 SimSun · 可嵌入';
 render();
}
async function fontBytes(name){
 const response=await fetch('letterfont://local/'+name);
 if(!response.ok)throw Error('字体不可用');
 return new Uint8Array(await response.arrayBuffer());
}
async function loadSong(){
 if(window.webkit?.messageHandlers?.saveFile){
  fontBytes('calibri').then(data=>new FontFace('Letter Calibri',data).load())
   .then(face=>{document.fonts.add(face);resetMetrics();render()}).catch(()=>{});
  try{await useSong(await fontBytes('simsun'),true);return}catch(_){}
 }
 try{
  const face=await new FontFace('OriginalSong','local("SimSun"), local("宋体")').load();
  if(originalFace)return;installSong(face);$('songInfo').textContent='本机宋体 SimSun';render()
 }catch(_){$('songInfo').textContent='宋体缺失 · 内置宋体替代'}
}
$('songFile').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;e.target.value='';
 try{if(f.size>50000000)throw Error();await useSong(new Uint8Array(await f.arrayBuffer()));notify('本次已加载宋体 SimSun，可嵌入 Word。')}
 catch(_){notify('请选用允许嵌入的宋体 SimSun 字体文件。')}
};
$('songPick').onclick=()=>$('songFile').click();

const wordFaceKeys=['1E66E4F02C5743A5BFEC6071388A3391','AC0D6E3042BC4016BCBA39401825992E'];
function fontResource(i,raw=false){
 const asset=$(i?'officeFontSong':'officeFontFang');
 if(asset)return asset.textContent;
 // Native builds keep the original local protocol and obfuscated Word resource.
 const source=$('officeBaseFonts').textContent;
 const at=source.indexOf(i?'"Letter Song"':'"Letter Fang"');
 if(at<0)throw Error('缺少字体配置');
 const url=source.indexOf('url("',at)+5,end=source.indexOf('"',url);
 if(url<5||end<=url)throw Error('无法读取内置字体');
 if(raw&&source.startsWith('letterfont:',url))return fontBytes(i?'Song':'LetterFang');
 if(source.startsWith('letterfont:',url))return fontBytes('word-'+wordFaceKeys[i]+'-'+(i?'Song':'LetterFang')).catch(()=>fontBytes(i?'Song':'LetterFang'));
 if(!source.startsWith('data:',url)||!source.startsWith('font/ttf;base64,',url+5))throw Error('内置字体格式无效');
 return source.slice(url,end);
}
const readSubsetProgram=()=>from64($('wordSubsetProgram').textContent);
async function readFont(i,unpacked=false){
 const raw=await fontResource(i,unpacked);
 return typeof raw==='string'?from64(raw):raw;
}
const editorArt={
 logo,get request(){return requestLogo},get record(){return recordLogos[0]},get key(){return recordLogos[1]},
 get service(){return contractImages.service},get job(){return contractImages.job},get watermark(){return contractImages.watermark},
 get backdrop(){return liftPaper()},get color(){return brandVectors.color},get gold(){return brandVectors.gold},
 get seal(){return brandVectors.seal},get paper(){return brandVectors.paper}
};
const writeLetter=makeDocx(letterTools,{art:editorArt,projectWriter:writeProject,extra:%%EXTRA%%,footerXml:%%FOOTER%%,readFont,readSubsetProgram,readExtraFont:personalFonts.forWord,hasOriginalFang:personalFonts.hasOriginalFang});

// Offline builds keep the original data in an inert block. Native builds use
// a CSS stylesheet and their existing resource handler without a JS copy.
if ($('officeFontFang')) {
 ['Letter Fang','Letter Song'].forEach((family,i)=>{
  const bytes=from64(fontResource(i));
  document.fonts.add(new FontFace(family,bytes));
 });
}
