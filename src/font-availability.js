// Probe only font names from this document. Never request the user's full
// font list, and never consider a CSS fallback evidence that a face exists.
const fontAvailability=(()=>{
 function aliases(name){
  const family=letterSfnt.canonical(name);
  const group=officeFaces.list.find(r=>r.cn===name||r.en===name||r.cn===family);
  if(!group)return [name];
  return [...new Set([name,group.cn,group.en,...(group.id==='fang'?['FangSong-GB2312']:[])])];
 }
 async function local(name){
  if(!/^[^"\\\u0000-\u001f\u007f]{1,128}$/.test(name))return false;
  try{
   if(!window.FontFace)return false;
   const face=new window.FontFace('LetterLocalProbe','local('+JSON.stringify(name)+')');
   await face.load();
   return face.status==='loaded';
  }catch(_){return false}
 }
 async function check(names){
  const result=new Map(),native=window.webkit?.messageHandlers?.fontStatus;
  const libraries=new Map();
  let readable=true;
  try{await personalFonts.catalog()}catch(_){readable=false}
  const targets=[...new Set(names)].slice(0,64);
  // Linux may report just the PostScript name. These aliases are for
  // discovery only, never for CSS, catalog identity or embedding rights.
  const linux=!native&&window.linuxFonts;
  const fang=['仿宋_GB2312','FangSong_GB2312','FangSong-GB2312','FangSongGB2312'];
  const systemNames=name=>linux&&fang.includes(name)?fang:aliases(name);
  const probes=[...new Set(targets.flatMap(systemNames))].filter(s=>s.length<=128);
  const found=new Set();
  if(native||linux)try{
   const answer=await (native?native.postMessage(probes):linux.status(probes));
   if(Array.isArray(answer))for(const s of answer)if(probes.includes(s))found.add(s);
  }catch(_){}
  for(const name of targets){
   const possible=aliases(name);
   const installed=systemNames(name).some(n=>found.has(n));let web=false;
   if(!installed)for(const n of possible){
    if(await local(n)){web=true;break}
   }
   result.set(name,installed?'system':web?'web':'unconfirmed');
   if(!installed&&readable)try{
    if(await personalFonts.available(possible))libraries.set(name,possible);
   }catch(_){} // Keep the independent name hint, never infer installation.
  }
  // A later asynchronous read can revoke an earlier face. has() checks the
  // currently bound, verified FontFace. listed() only checks storage keys.
  for(const [name,possible] of libraries){
   if(officeFaces.list.some(row=>possible.includes(row.cn)&&personalFonts.has(row)))result.set(name,'library');
  }
  return result;
 }
 function reminder(pending){
  if(!pending){
   pending=[];
   if(!fontSources.current?.known)pending.push('宋体');
   if(!personalFonts.hasOriginalFang())pending.push('仿宋_GB2312');
  }
  if(!pending.length)return {mark:'',text:'',count:0};
  const failed=pending.filter(personalFonts.cacheRejected);
  const names=pending.join('、');
  // Keep ordinary dismissals. A newly failed cache is a different finding,
  // even when the list of families has not changed.
  const mark=failed.length?JSON.stringify([pending,failed]):names;
  const cache=failed.length?'本地缓存中的'+failed.join('、')+'未通过核验，请重新导入。':'';
  const hint=window.linuxFonts?'系统字名、预览用字和嵌入权限需分别核对。':
   window.webkit?.messageHandlers?.saveFile?'系统可用的字体也可能未用于本稿。':'浏览器可能无法访问已安装的字体。';
  return {count:pending.length,mark,text:'尚未确认'+names+'的字库版本。'+cache+hint+'展开「字体核对」可查看预览与 Word 用字。'};
 }
 return {check,reminder};
})();
