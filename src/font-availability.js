// Probe only font names from this document. Never request the user's full
// font list, and never consider a CSS fallback evidence that a face exists.
const fontAvailability=(()=>{
 const normalize=n=>String(n||'').trim().toLowerCase().replace(/^fangsong-gb2312$/,'fangsong_gb2312');
 function aliases(name){
  const key=normalize(name);
  const group=officeFaces.list.find(r=>[r.cn,r.en].some(n=>normalize(n)===key));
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
  // currently bound, verified FontFace, not just the storage key.
  for(const [name,possible] of libraries){
   if(officeFaces.list.some(row=>possible.includes(row.cn)&&personalFonts.has(row)))result.set(name,'library');
  }
  return result;
 }
 function reminder(pending){
  if(!pending.length)return {mark:'',text:''};
  const failed=pending.filter(personalFonts.cacheRejected);
  const names=pending.join('、');
  // Keep ordinary dismissals. A newly failed cache is a different finding,
  // even when the list of families has not changed.
  const mark=failed.length?JSON.stringify([pending,failed]):names;
  // Freeze the finding and its dismissal key, but render in the current UI
  // language. Font family identifiers must stay exactly as reported.
  const families=pending.slice(),linux=!!window.linuxFonts,native=!!window.webkit?.messageHandlers?.saveFile;
  return {mark,get text(){
   const locale=window.letterAppLocale,tag=locale?.get?.()?.ui;
   // Chinese defaults are already embedded, so leave the large translation
   // table unopened on the most common cold path.
   const ui=tag&&tag!=='zh-Hans-CN'?locale:null,spaced=/^(?:en|pt)-/.test(tag);
   const t=(key,fallback,items)=>ui?.text?.('surface.'+key,fallback,
    items?{names:items.join(spaced?', ':'、')}:undefined)??fallback;
   const cache=failed.length?t('fontCacheRejected','本地缓存中的'+failed.join('、')+'未通过核验，请重新导入。',failed):'';
   const hint=linux?t('fontLinux','系统字名、预览用字和嵌入权限需分别核对。'):
    native?t('fontNative','系统可用的字体也可能未用于本稿。'):t('fontBrowser','浏览器可能无法访问已安装的字体。');
   return [t('fontVersions','尚未确认'+names+'的字库版本。',families),cache,hint,
    t('fontFallback','可继续使用备用字体，或导入有权使用的原字库。')].filter(Boolean).join(spaced?' ':'');
  }};
 }
 return {check,reminder};
})();
