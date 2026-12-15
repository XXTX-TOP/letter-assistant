// Compare the two saved body streams in memory. The report never includes
// document text, file paths, relationship IDs, media bytes or fingerprints.
async function wordDifference(before,after,cancelled){
 const warnings=new Set(),rows=[];
 let changes=0;
 const note=text=>warnings.add(text);
 const changed=(place,why)=>{changes++;if(rows.length<24)rows.push([place,why])};
 const check=()=>{if(cancelled())throw new DOMException('已取消','AbortError')};
 const drawingNS=['http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  'http://purl.oclc.org/ooxml/drawingml/wordprocessingDrawing'];
 const by=(n,ns,key)=>Array.from(n.getElementsByTagNameNS(ns,key));
 const inside=(n,ns,key)=>ns.flatMap(x=>by(n,x,key));
 const vector='http://schemas.microsoft.com/office/drawing/2016/SVG/main';
 const direct=(p,key)=>Array.from(p.children).find(n=>n.namespaceURI===p.namespaceURI&&n.localName===key);
 function text(p,w){
  let t='';
  // Concatenate runs, but keep literal spaces, tabs and manual breaks.
  for(const n of p.getElementsByTagNameNS(w,'*')){
   if(n.localName==='t')t+=n.textContent;
   if(n.localName==='sym'&&n.parentElement?.localName==='r'){
    // Older Word checkboxes can be font-bound symbols, not text. Compare
    // their declaration at the exact position, without guessing the glyph.
    // NUL cannot occur in XML text. These tokens never leave the comparison.
    const font=n.getAttributeNS(w,'font'),code=n.getAttributeNS(w,'char');
    const valid=font?.trim()&&/^[0-9a-f]{4}$/i.test(code);
    if(!valid)note('有符号的字体或字符编码不完整，请在 Word 中核对。');
    t+='\u0000'+JSON.stringify([font,valid?code.toUpperCase():code])+'\u0000';
   }
   if(n.localName==='tab'&&n.parentElement?.localName==='r')t+='\t';
   if(n.localName==='noBreakHyphen')t+='\u2011';
   if(n.localName==='softHyphen')t+='\u00ad';
   if(n.localName==='br'){
    const type=n.getAttributeNS(w,'type');
    t+=!type||type==='textWrapping'?'\n':'\u0000break:'+type+'\u0000';
   }
   if(n.localName==='cr')t+='\n';
  }
  return t;
 }
 // Direct declarations only. Do not treat a run split, an rsid or the order
 // of XML attributes as a formatting change. Style definitions and fonts in
 // the actual renderer still need an independent check.
 const paragraphKeys=new Set(['pStyle','spacing','jc','ind','keepNext','keepLines','pageBreakBefore','widowControl','snapToGrid','textAlignment']);
 const runKeys=new Set(['rStyle','rFonts','sz','szCs','b','bCs','i','iCs','u','strike','color','highlight','spacing','vertAlign','vanish']);
 function properties(node,w,keys){
  if(!node)return '';
  const list=[];
  for(const item of node.children){
   if(item.namespaceURI!==w||!keys.has(item.localName))continue;
   const values=Array.from(item.attributes).filter(a=>a.namespaceURI===w)
    .map(a=>[a.localName,a.value]).sort();
   list.push([item.localName,values]);
  }
  return list.length?JSON.stringify(list.sort()):'';
 }
 function marks(p,w){
  const spans=[];
  let offset=0;
  for(const r of p.getElementsByTagNameNS(w,'r')){
   let length=0;
   for(const node of r.children){
    if(node.namespaceURI!==w)continue;
    if(node.localName==='t')length+=node.textContent.length;
    else if(['sym','cr','br','tab','softHyphen','noBreakHyphen'].includes(node.localName))length++;
   }
   if(!length)continue;
   const props=properties(direct(r,'rPr'),w,runKeys);
   if(props!==(spans[spans.length-1]?.[1]||''))spans.push([offset,props]);
   offset+=length;
  }
  return spans.length?JSON.stringify(spans):'';
 }
 function caption(next,w){
  if(!next||next.localName!=='p'||next.namespaceURI!==w||by(next,w,'drawing').length)return null;
  const v=text(next,w);
  if(!v.trim())return null;
  const fmt=direct(next,'pPr'),value=(n,k)=>n&&direct(n,k)?.getAttributeNS(w,'val');
  const isLabel=/^(?:caption|题注|图注)$/i.test(value(fmt,'pStyle'))||/^\s*(?:附?图|照片)\s*[0-9一二三四五六七八九十]/.test(v);
  const centered=value(fmt,'jc')==='center'&&by(next,w,'sz').some(s=>s.getAttributeNS(w,'val')==='24');
  return isLabel||centered?v:null;
 }
 async function scan(snapshot){
  const {doc,w,raster,resolve,A,R,state}=snapshot;
  const body=direct(doc.documentElement,'body');
  if(!body)throw Error('缺少正文');
  if(state!=='no_listed_markers')note('至少一份文件有需复核或未能检查的内容。');
  const paragraphs=by(body,w,'p'),lines=[],groups=[],logos=[];
  if(paragraphs.length>12000)throw Error('段落过多');
  if(by(body,w,'pict').length||by(body,w,'txbxContent').length||by(body,w,'object').length||
     by(body,w,'altChunk').length||by(body,'http://schemas.openxmlformats.org/markup-compatibility/2006','AlternateContent').length)
   note('有旧版图形、替代内容或嵌入部件，请核对未展开的内容。');
  if(by(body,w,'fldChar').length||by(body,w,'fldSimple').length)
   note('域仅对比已保存的显示文字，更新后请复查。');
  let number=0;
  for(const [index,p] of paragraphs.entries()){
   if(index%160===0){
    check();if(index)await new Promise(done=>setTimeout(done,0));
   }
   // Nested text boxes have different reading orders across rendering engines.
   if(by(p,w,'p').length){lines.push(null);note('有嵌套段落，请复核文字位置。');continue}
   lines.push(text(p,w));
   const images=[];
   for(const drawing of by(p,w,'drawing')){
    check();
    if(++number>300)throw Error('图形过多');
    const inline=inside(drawing,drawingNS,'inline');
    const blips=inside(drawing,A,'blip');
    if(inline.length!==1||blips.length!==1){note('浮动图或组合图形需人工核对。');continue}
    const blip=blips[0],prop=inside(inline[0],drawingNS,'docPr')[0];
    const ids=R.filter(ns=>blip.hasAttributeNS(ns,'embed')).map(ns=>blip.getAttributeNS(ns,'embed'));
    const file=ids.length===1?resolve(ids[0]):'';
    if(!file||R.some(ns=>blip.hasAttributeNS(ns,'link'))){note('外链图或无效的图片引用没有参与比对。');continue}
    const ext=inside(inline[0],drawingNS,'extent')[0];
    const box=ext&&['cx','cy'].map(k=>ext.getAttribute(k));
    const size=box&&box.every(v=>/^\d+$/.test(v)&&Number(v)>0)?box.join('x'):'';
    if(!size)note('有图片缺少明确的显示尺寸。');
    if(inside(drawing,A,'srcRect').some(n=>Array.from(n.attributes).some(a=>Number(a.value)!==0)))
     note('有裁剪图片，请复查实际显示区域。');
    if(by(blip,vector,'svgBlip').length)note('含矢量替代图，只比对内嵌位图。');
    let hash;
    try{hash=await raster(file)}catch{note('有图片无法校验，请核对图片格式、大小及运行环境。');continue}
    const photo={hash,size};
    if(/^(北方物业|金钥匙标识|维保通知底图)$/.test(prop?.getAttribute('descr')))logos.push(photo);
    else images.push(photo);
   }
   if(images.length){
    const label=caption(p.nextElementSibling,w);
    if(label===null)note('有图片组的相邻图注无法确定，请逐组核对。');
    groups.push({index,images,label});
   }
  }
  return {lines,groups,logos,paragraphs,w};
 }
 const left=await scan(before),right=await scan(after);
 check();
 // Trim the common prefix and suffix before comparing by position so that
 // one new line does not make every later paragraph look edited.
 const a=left.lines,b=right.lines;
 let start=0,end=0;
 while(start<a.length&&start<b.length&&a[start]===b[start])start++;
 while(start+end<a.length&&start+end<b.length&&a[a.length-1-end]===b[b.length-1-end])end++;
 // An identified caption is also a text paragraph. Count it just once.
 const captions=new Map();
 for(const [i,group] of left.groups.entries()){
  const q=right.groups[i];
  if(group.label!==null&&q?.label!=null&&group.index===q.index&&group.label!==q.label)
   captions.set(group.index+1,i+1);
 }
 if(a.length!==b.length){
  const range=n=>n===start?'无对应段':n===start+1?'第 '+n+' 段':'第 '+(start+1)+'–'+n+' 段';
  changed('文字范围',range(a.length-end)+' → '+range(b.length-end));
 }else for(let i=start;i<a.length-end;i++)if(a[i]!==b[i]&&!captions.has(i))changed('第 '+(i+1)+' 段','文字、符号或换行不同');
 // Compare formatting only where the paragraph has the same content. A run
 // inserted before a date must not make all subsequent text look restyled.
 const joined=a.length===b.length;
 for(let j=0;j<(joined?a.length:start+end);j++){
  if(j%160===0){check();if(j)await new Promise(done=>setTimeout(done,0))}
  const i=joined||j<start?j:a.length-end+j-start,k=joined||j<start?j:b.length-end+j-start;
  if(a[i]===null||a[i]!==b[k])continue;
  const p=left.paragraphs[i],q=right.paragraphs[k],at='第 '+(k+1)+' 段';
  if(properties(direct(p,'pPr'),left.w,paragraphKeys)!==properties(direct(q,'pPr'),right.w,paragraphKeys))
   changed(at,'段落样式、缩进、间距或分页设置变化');
  if(marks(p,left.w)!==marks(q,right.w))changed(at,'文字格式或字体声明变化');
 }
 if(before.sections&&after.sections){
  const one=before.sections,two=after.sections;
  for(let i=0;i<Math.max(one.length,two.length);i++){
   const p=one[i],q=two[i],at='第 '+(i+1)+' 节';
   if(!p||!q)changed(at,p?'当前稿缺少对应节':'原稿缺少对应节');
   else{
    const labels={w:'纸宽',h:'纸高',l:'左边距',r:'右边距',t:'上边距',b:'下边距',header:'页眉距边界',footer:'页脚距边界'};
    const diffs=Object.keys(labels).filter(key=>p.box[key]!==q.box[key]).map(key=>labels[key]);
    const old=new Map(p.rows.map(row=>[row.label,row.value]));
    for(const row of q.rows)if(old.get(row.label)!==row.value)diffs.push(row.label);
    if(diffs.length)changed(at,diffs.join('、')+'变化');
   }
  }
  if(!one.length||!two.length)note('分节设置未完整读取，请核对纸张和页边距。');
 }
 function pictures(x,y,label){
  for(let i=0;i<Math.max(x.length,y.length);i++){
   const item=label+'第 '+(i+1)+' 张',p=x[i],q=y[i];
   if(!p||!q)changed(item,p?'当前稿缺少对应图片':'原稿缺少对应图片');
   else{
    if(p.hash!==q.hash){
     const origin=x.findIndex(v=>v.hash===q.hash);
     const unique=origin!==-1&&x.filter(v=>v.hash===q.hash).length===1&&y.filter(v=>v.hash===q.hash).length===1;
     changed(item,unique?'原稿中为第 '+(origin+1)+' 张':'图片内容或顺序变化');
    }
    if(p.size!==q.size)changed(item,'显示尺寸变化');
   }
  }
 }
 pictures(left.logos,right.logos,'正文标识 · ');
 for(let i=0;i<Math.max(left.groups.length,right.groups.length);i++){
  const p=left.groups[i],q=right.groups[i],name='第 '+(i+1)+' 组';
  if(!p||!q){changed(name,p?'当前稿缺少对应图组':'原稿缺少对应图组');continue}
  if(p.index!==q.index)changed(name,'图片所在段落由第 '+(p.index+1)+' 段变为第 '+(q.index+1)+' 段');
  if(p.label!==q.label)changed(name,q.label!==null&&p.label!==null?'第 '+(q.index+2)+' 段图注文字变化':'图注可识别状态变化');
  pictures(p.images,q.images,name+' · ');
 }
 const stats=d=>({paragraphs:d.lines.length,logos:d.logos.length,groups:d.groups.length,
  pictures:d.groups.reduce((n,g)=>n+g.images.length,0),captions:d.groups.filter(g=>g.label!==null).length});
 return {before:stats(left),after:stats(right),changes,rows,warnings:[...warnings]};
}
