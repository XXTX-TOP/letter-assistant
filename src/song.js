// Use an installed SimSun when available. A TTC face must become an sfnt before DOCX embedding.
let nativeSong=null;
function songFace(bytes){
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const U=o=>d.getUint32(o),S=o=>d.getUint16(o);
 const at=U(0)===0x74746366?U(12):0;
 if(U(at)!==0x10000||S(at+4)>256)throw Error('Only TrueType is supported');
 const n=S(at+4),header=12+16*n,tags={};let len=header;
 for(let i=0;i<n;i++){
  const pos=at+12+16*i,off=U(pos+8),size=U(pos+12);
  if(off+size>bytes.length||len+size>50000000)throw Error('Invalid font');
  tags[U(pos)]=off;len+=Math.ceil(size/4)*4;
 }
 const names=tags[0x6e616d65],os2=tags[0x4f532f32];
 if(!names||!os2||(S(os2+8)&0x0206))throw Error('Unsupported embedding');
 let simsun=false;
 for(let i=0;i<S(names+2);i++){
  const r=names+6+12*i;if(S(r+6)!==1||S(r)!==3)continue;
  const start=names+S(names+4)+S(r+10);
  const family=new TextDecoder('utf-16be').decode(bytes.slice(start,start+S(r+8)));
  if(family==='宋体'||family==='SimSun')simsun=true;
 }
 if(!simsun)throw Error('Expected SimSun');
 if(!at)return bytes;
 const out=new Uint8Array(len),v=new DataView(out.buffer);
 out.set(bytes.slice(at,at+header));let next=header,head=0;
 for(let i=0;i<n;i++){
  const r=12+16*i,off=U(at+r+8),size=U(at+r+12);
  if(U(at+r)===0x68656164)head=next;
  out.set(bytes.subarray(off,off+size),next);
  v.setUint32(r+8,next);next+=Math.ceil(size/4)*4;
 }
 if(!head)throw Error('No head');
 v.setUint32(head+8,0);let sum=0;
 for(let off=0;off<out.length;off+=4)sum=(sum+v.getUint32(off))>>>0;
 v.setUint32(head+8,(0xb1b0afba-sum)>>>0);
 return out;
}
async function useSong(bytes){
 const data=songFace(bytes);
 const face=await new FontFace('OriginalSong',data).load();
 document.fonts.add(face);nativeSong=data;fontCache[1]=null;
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
