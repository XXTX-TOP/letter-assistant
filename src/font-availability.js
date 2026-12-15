// Probe only font names from this document. Never request the user's full
// font list, and never consider a CSS fallback evidence that a face exists.
const fontAvailability=(()=>{
 const normalize=n=>String(n||'').trim().toLowerCase().replace(/[\s_-]+/g,'');
 function aliases(name){
  const key=normalize(name);
  const group=officeFaces.list.find(r=>[r.cn,r.en].some(n=>normalize(n)===key));
  if(!group)return [name];
  return [...new Set([name,group.cn,group.en,...(group.id==='fang'?['FangSong_GB2312','仿宋_GB2312']:[])])];
 }
 async function local(name){
  if(!window.FontFace||!/^[^"\\\u0000-\u001f\u007f]{1,128}$/.test(name))return false;
  try{
   const face=new FontFace('LetterLocalProbe','local('+JSON.stringify(name)+')');
   await face.load();
   return face.status==='loaded';
  }catch(_){return false}
 }
 async function check(names){
  const result=new Map(),native=window.webkit?.messageHandlers?.fontStatus;
  await personalFonts.catalog();
  const targets=[...new Set(names)].slice(0,64);
  const probes=[...new Set(targets.flatMap(aliases))].filter(s=>s.length<=128);
  const found=new Set();
  if(native)try{
   const answer=await native.postMessage(probes);
   if(Array.isArray(answer))for(const s of answer)if(probes.includes(s))found.add(s);
  }catch(_){}
  for(const name of targets){
   const possible=aliases(name);
   let installed=possible.some(n=>found.has(n));
   if(!installed)for(const n of possible){
    if(await local(n)){installed=true;break}
   }
   const library=officeFaces.list.some(row=>possible.includes(row.cn)&&personalFonts.has(row));
   result.set(name,installed?'system':library?'library':'unconfirmed');
  }
  return result;
 }
 return {check};
})();
