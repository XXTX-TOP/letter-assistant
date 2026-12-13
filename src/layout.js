// Measured page boxes in twips. Keeping these separate preserves pre-1.1.2 drafts.
const northLayout=(()=>{
 const profiles=Object.freeze({
  spring:Object.freeze({mode:'one',footerMode:'classic',l:1247,r:1247,header:720}),
  august:Object.freeze({mode:'both',footerMode:'high',l:1247,r:1247,header:851}),
  november:Object.freeze({mode:'both',footerMode:'standard',l:1417,r:1531,header:851})
 });
 const units=Object.freeze({pt:t=>t/20,px:t=>t/15,mm:t=>t*25.4/1440,emu:t=>t*635});
 function apply(d){
  if(d.template==null)d.template='legacy';
  if(d.template!=='legacy'){
   if(!Object.hasOwnProperty.call(profiles,d.template))throw Error('未知函件模板');
   const {mode,footerMode}=profiles[d.template];
   d.mode=mode;d.footerMode=footerMode;
  }
  return d;
 }
 function page(d){
  const two=d.mode==='both',profile=profiles[d.template];
  const l=profile?.l??1247,r=profile?.r??1247,header=profile?.header??720;
  const w=two?11906:11900,h=two?16838:16840;
  const footer=({standard:510,high:992,classic:799})[d.footerMode]||510;
  const b=d.footerMode==='classic'?816:709;
  return {w,h,l,r,header,footer,t:851,b,width:w-l-r,safeBottom:Math.max(b,footer+535)};
 }
 // Preserve every character. Insert explicit line breaks only in controlled CJK subjects.
 function title(subject,geo){
  const text='主题：'+subject,limit=Math.floor(geo.width/280);
  if(text.length<=limit||!/^[\u3400-\u9fff，。：、（）《》“”]+$/u.test(text))return [text];
  const lines=[],boundary=/(?:关于|进一步|项目|园区|情况|工作|及|完成|开展|协调|加强|做好|落实|整改|检查|管理|交付|有关|方案|要求|申请|建议|，|、)$/;
  for(let pos=0;pos<text.length;){
   const left=text.length-pos;
   if(left<=limit){lines.push(text.slice(pos));break}
   const ideal=left/Math.ceil(left/limit);
   let best=Infinity,cut=limit;
   for(let n=Math.max(4,Math.floor(ideal)-5);n<=Math.min(limit,left-3);n++){
    const a=text.slice(pos,pos+n),b=text.slice(pos+n);
    if(/^[，。、）》”]/.test(b)||/[（《“]$/.test(a))continue;
    const score=Math.abs(n-ideal)-(boundary.test(a)?4:0)-(/^(?:关于|项目|园区|加强|协助|开展|设备|维护|施工|整改|管理|有关)/.test(b)?3:0);
    if(score<best){best=score;cut=n}
   }
   if(!Number.isFinite(best))return [text];
   lines.push(text.slice(pos,pos+cut));pos+=cut;
  }
  return lines;
 }
 // Code point -> UTF-16 position for measured line fragments. A shared
 // contiguous index avoids rebuilding arrays of single-character strings.
 function positions(text){
  const indices=new (text.length>65535?Uint32Array:Uint16Array)(text.length+1);
  let n=0;
  for(let i=0;i<text.length;){
   i+=text.codePointAt(i)>65535?2:1;
   indices[++n]=i;
  }
  return indices.subarray(0,n+1);
 }
 // Most Chinese paragraphs map code points to UTF-16 offsets directly.
 // Reuse one code path for the letter and all other template splitters.
 function cursor(text){
  if(!/[\ud800-\udbff][\udc00-\udfff]/.test(text))return {count:text.length,at:identity};
  const index=positions(text);
  return {count:index.length-1,at:i=>index[i]};
 }
 function identity(i){return i}
 // Count Unicode characters without allocating an array for every glyph.
 // The editor measures ranges in UTF-16, but displays one unit per scalar.
 function characters(s){
  return s.replace(/\s|[\ud800-\udbff](?=[\udc00-\udfff])/g,'').length;
 }
 return Object.freeze({units,profiles,apply,page,title,positions,cursor,characters});
})();
if(typeof module!=='undefined')module.exports=northLayout;
