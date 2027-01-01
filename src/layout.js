// Measured page boxes in twips. Keeping these separate preserves pre-1.1.2 drafts.
const northLayout=(()=>{
 const rules=typeof module!=='undefined'?require('./print-rules.json'):'%%PRINT_RULES%%';
 const profiles=Object.freeze(Object.fromEntries(Object.entries(rules.page).map(([key,value])=>[key,Object.freeze(value)])));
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
  if(typeof letterDocumentCore!=='undefined'){
   const result=letterDocumentCore.title(text,limit);
   if(result)return result;
  }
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
 let segmenter;
 function cursor(text){
  // Only construct grapheme boundaries for text that can need them.
  // Keep offsets in UTF-16, as used by the style ranges and editor.
  if(/[\p{M}\u200d\u{1f3fb}-\u{1f3ff}\u{1f1e6}-\u{1f1ff}\u{e0020}-\u{e007f}]/u.test(text)){
   const offsets=new (text.length>65535?Uint32Array:Uint16Array)(text.length+1);
   let count=0;
   if(typeof Intl!=='undefined'&&typeof Intl.Segmenter==='function'){
    segmenter??=new Intl.Segmenter(undefined,{granularity:'grapheme'});
    for(const part of segmenter.segment(text))offsets[count++]=part.index;
   }else{
    // Older embedded engines: protect the common combinations above,
    // without claiming the complete Unicode segmentation algorithm.
    let at=0,join=false,flag=false;
    for(const ch of text){
     const regional=/[\u{1f1e6}-\u{1f1ff}]/u.test(ch);
     const attached=/[\p{M}\u200d\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]/u.test(ch);
     if(!at||(!attached&&!join&&!(regional&&flag)))offsets[count++]=at;
     join=ch==='\u200d';flag=regional&&!flag;at+=ch.length;
    }
   }
   offsets[count]=text.length;
   return {count,at:i=>offsets[i]};
  }
  if(!/[\ud800-\udbff][\udc00-\udfff]/.test(text))return {count:text.length,at:identity};
  if(text.length>=1024&&typeof letterDocumentCore!=='undefined'){
   const compact=letterDocumentCore.cursor(text);
   if(compact)return compact;
  }
  const index=positions(text);
  return {count:index.length-1,at:i=>index[i]};
 }
 function identity(i){return i}
 // Only strip ink from an existing generated run; keeping the element
 // boundary matters for shaping. Never normalize a literal in the text.
 function metricKey(markup){
  return markup.includes('<span class="textMark')?
   markup.replace(/(<span class="textMark(?: markedBold| markedPlain)?" style="[^"]*?)color:#[A-Fa-f0-9]{6};">/g,'$1">'):markup;
 }
 // A local edit can reuse the suffix only after a measured line break.
 // rowAt(i) identifies the visual row of a UTF-16 unit in the previous
 // paragraph. The adapter can use the host's geometry, never a glyph estimate.
 function lineWindow(before,after,rowAt,hint){
  if(before.length<96||Math.max(before.length,after.length)>2000||before===after)return null;
  const delta=after.length-before.length,han=/^[\u3400-\u4dbf\u4e00-\u9fff]+$/;
  const span=typeof letterDocumentCore==='undefined'?undefined:letterDocumentCore.edit(before,after);
  let first,last;
  if(span!==undefined){
   if(span<0)return null;
   first=span>>>16;last=span&65535;
  }else{
   if(/[^\u3400-\u4dbf\u4e00-\u9fff，。；：！？、（）《》“”]/.test(before+after))return null;
   let from=0,to=before.length;
   while(from<Math.min(before.length,after.length)&&before[from]===after[from])from++;
   while(to>from&&to+delta>from&&before[to-1]===after[to+delta-1])to--;
   if(Math.max(to,to+delta)-from>24||!han.test(before.slice(from,to)+after.slice(from,to+delta)))return null;
   first=Math.max(0,from-1);last=Math.min(before.length-1,to);
   if(!han.test(before.slice(first,last+1)))return null;
  }
  // Repeated edits on the same line skip the two searches. The host
  // must still prove both live edges and the new break on every hit.
  if(hint&&hint.left<=first&&hint.end>last&&hint.end<=before.length&&
     hint.left>=0&&hint.end-hint.left<=216&&hint.end-hint.left<before.length&&
     cleanEdges(hint.left,hint.end))return {left:hint.left,end:hint.end,delta};
  const startRow=rowAt(first),endRow=rowAt(last);
  if(!Number.isFinite(startRow)||!Number.isFinite(endRow)||endRow<startRow)return null;
  let lo=Math.max(0,first-96),hi=first;
  if(lo&&rowAt(lo)===startRow)return null;
  while(lo<hi){
   const mid=(lo+hi)>>1;
   if(rowAt(mid)===startRow)hi=mid;else lo=mid+1;
  }
  const left=lo;
  lo=last+1;hi=Math.min(before.length,lo+96);
  if(hi<before.length&&rowAt(hi)===endRow)return null;
  while(lo<hi){
   const mid=(lo+hi)>>1;
   if(rowAt(mid)===endRow)lo=mid+1;else hi=mid;
  }
  const end=lo;
  return end-left<before.length&&cleanEdges(left,end)?{left,end,delta}:null;
  function cleanEdges(a,b){
   return b+delta>a&&(!a||han.test(before.slice(a-1,a+1)))&&
    (b===before.length||(han.test(before.slice(b-1,b+1))&&han.test(after.slice(b+delta-1,b+delta+1))));
  }
 }
 // One probe per page fragment. Reuse both formatted markup and measured
 // height during the fit, widow and punctuation passes. Never share across
 // offsets, font changes, pages, documents or preview/print switches.
 function prefixProbe(format,measure){
  const seen=new Map();
  function at(n){
   let row=seen.get(n);
   if(!row){
    const html=format(n);
    row={html,height:measure(html)};
    seen.set(n,row);
   }
   return row;
  }
  function fit(max,room){
   let lo=0,hi=max;
   while(lo<hi){
    const mid=Math.ceil((lo+hi)/2);
    if(at(mid).height<=room)lo=mid;else hi=mid-1;
   }
   return lo;
  }
  return {at,fit,seed:(n,html,height)=>seen.set(n,{html,height})};
 }
 // Cut only at scalar boundaries. Heights are CSS pixels, offsets UTF-16.
 // Measure the continuation without the first-line indent or end spacing.
 // Bound the extra work for very long paragraphs. A long suffix is left
 // intact rather than building the rest of the document on every page.
 function pageCut(text,pos,index,n,probe,line,tailHeight,withSignature=false,fullHeight=0,canMove=false){
  const remaining=pos.count-index;
  if(!n||!(line>0))return n;
  const shorter=limit=>probe.fit(limit,probe.at(limit).height-line/2);
  if(n===remaining&&withSignature){
   const cut=shorter(n);
   if(cut)n=cut;
  }
  // A known whole box with several lines left needs no suffix read.
  if(n<remaining&&remaining-n<=256&&fullHeight-probe.at(n).height<2.5*line){
   const start=pos.at(index+n);
   if(tailHeight(start,start-pos.at(index))<=line+0.5){
    const cut=shorter(n);
    // Prefer a single continuation line to leaving only one line here.
    if(cut&&probe.at(cut).height>=line*1.5)n=cut;
    else if(canMove)return 0; // A 2+1 split fits intact on a fresh page.
   }
  }
  while(n>1&&n<remaining&&(/[，。！？、）】；：”’》」』]/.test(text[pos.at(index+n)])||
    /[（【“‘《「『]/.test(text[pos.at(index+n-1)])))n--;
  return n;
 }
 // Count Unicode characters without allocating an array for every glyph.
 // The editor measures ranges in UTF-16, but displays one unit per scalar.
 function characters(s){
  // Dense whitespace and pairs make the global replacement expensive.
  // Sample a bounded prefix only. Ordinary Chinese prose stays on the JS path.
  if(s.length>=2048&&typeof letterDocumentCore!=='undefined'&&
     s.slice(0,128).replace(/[\ud800-\udbff\s]/g,'').length<=124){
   const result=letterDocumentCore.characters(s);
   if(result!==undefined)return result;
  }
  return s.replace(/\s|[\ud800-\udbff](?=[\udc00-\udfff])/g,'').length;
 }
 return Object.freeze({units,profiles,apply,page,title,positions,cursor,metricKey,lineWindow,prefixProbe,pageCut,characters,rules});
})();
if(typeof module!=='undefined')module.exports=northLayout;
