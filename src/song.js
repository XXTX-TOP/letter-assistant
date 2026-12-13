// Use an installed SimSun when available. A TTC face must become an sfnt before DOCX embedding.
let nativeSong=null;
async function useSong(bytes){
 const data=songFace(bytes);
 const face=await new FontFace('OriginalSong',data).load();
 document.fonts.add(face);nativeSong=data;
 $('songInfo').textContent='宋体 SimSun · 可嵌入';
 render();
}
async function loadSong(){
 if(typeof window.letterSongData==='string'){
  const text=atob(window.letterSongData);delete window.letterSongData;
  const data=new Uint8Array(text.length);
  for(let i=0;i<data.length;i++)data[i]=text.charCodeAt(i);
  try{await useSong(data);return}catch(_){}
 }
 try{
  const face=await new FontFace('OriginalSong','local("SimSun"), local("宋体")').load();
  document.fonts.add(face);$('songInfo').textContent='本机宋体 SimSun';render()
 }catch(_){$('songInfo').textContent='宋体缺失 · 内置宋体替代'}
}
$('songFile').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;e.target.value='';
 try{if(f.size>50000000)throw Error();await useSong(new Uint8Array(await f.arrayBuffer()));notify('本次已加载宋体 SimSun，可嵌入 Word。')}
 catch(_){notify('请选用允许嵌入的宋体 SimSun 字体文件。')}
};
$('songPick').onclick=()=>$('songFile').click();

function readFont(i){
 const rule=document.styleSheets[0].cssRules[i];
 return from64(rule.style.getPropertyValue('src').match(/base64,([A-Za-z0-9+/=]+)/)[1]);
}
const writeLetter=makeDocx(letterTools,{logo,extra:%%EXTRA%%,footerXml:%%FOOTER%%,readFont});
const docx=m=>writeLetter(m,nativeSong);
