// Freeze a second pagination of the same model. Font policy is explicit, including
// in physically isolated networks. Never install a font or read system directories.
const fixedLayout=(()=>{
 const latin='Times New Roman',song='宋体',fang='仿宋_GB2312';
 const profiles={
  [song]:['SimSun'],[fang]:['FangSong_GB2312','FangSong-GB2312'],
  '方正小标宋简体':['FZXiaoBiaoSong-B05S'],'黑体':['SimHei'],
  '楷体_GB2312':['KaiTi_GB2312','KaiTi-GB2312'],[latin]:['TimesNewRomanPSMT']
 };
 const useLatin=c=>/^[0-9A-Za-z]$/.test(c);
 const required=(name,proof)=>!proof?name:[song,'黑体','方正小标宋简体'].includes(name)?'Letter Song':'Letter Fang';
 const valid=(ok,error)=>{if(!ok)throw Error(error)};
 function preflight(m,proof){
  valid(m?.gov&&!m.header,'请选择「党政公文 · 信创」排版后再导出 OFD。');
  const needs=new Set([required(song,proof)]);
  for(const b of m.items){
   valid((b.type==='p'||b.type==='grid')&&!b.list,'本稿含尚未支持的图表、签字栏或自动编号，未忽略内容。请先导出 Word。');
   if(b.type==='grid')needs.add(required(song,proof));
   if(b.issue)needs.add(required(b.issue.font,proof));
   const text=b.type==='p'?b.text:b.rows.flat().join('');
   valid(!/[\u0000-\u0009\u000b-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(text),
    'OFD 含制表符或方向控制字符，请先核对。');
   needs.add(required(b.font||fang,proof));
   if(!proof&&/[0-9A-Za-z]/.test(text))needs.add(latin);
  }
  return needs;
 }
 async function bytesFor(needs,proof,files){
  const sources=new Map();
  if(proof){
   for(const key of needs){
    const bytes=await readFont(key==='Letter Song'?1:0,true);
    valid(fontSources.isBundled(key,await letterSfnt.fingerprint(bytes)),key+' 与随包字库不符。');
    sources.set(key,bytes);
   }
  }else{
   valid(files.length&&files.length<=8&&files.every(f=>f.size>0&&f.size<=50000000)&&
    files.reduce((sum,f)=>sum+f.size,0)<=100000000,'请选择 1 至 8 份授权的单字面 TTF，总大小不超过 100 MB。');
   for(const file of files){
    const bytes=new Uint8Array(await file.arrayBuffer()),meta=letterSfnt.parse(bytes,true);
    const key=Array.from(needs).find(k=>{
     if(k===song||k===fang)return meta.match(k);
     const aliases=profiles[k];
     return aliases&&meta.family.every(f=>f===k||aliases.includes(f))&&
      (aliases.includes(meta.postscript)||meta.postscript===k||k==='楷体_GB2312'&&meta.postscript==='KaiTiGB2312');
    });
    valid(key,'所选字库 '+meta.postscript+' 与本稿要求的常规字款不符。');
    valid(meta.subset,key+' 的许可位不允许生成字形子集，已停止。');
    valid(!sources.has(key),'选择了两份 '+key+'，请只选一个版本。');
    sources.set(key,bytes);
   }
   const missing=Array.from(needs).filter(k=>!sources.has(k));
   valid(!missing.length,'还缺少 '+missing.join('、')+'。请一次选齐，或明确选择开放字库校样。');
  }
  return sources;
 }
 const rgb=s=>{
  const m=/^rgb\((\d+), (\d+), (\d+)\)$/.exec(s);
  valid(m,'无法读取不透明文字颜色。');return m.slice(1).map(Number);
 };
 const mm=25.4/96;
 function freeze(root,m,faces,proof){
  const outputs=[],range=document.createRange(),metrics=new Map();
  const pen=document.createElement('canvas').getContext('2d');
  const expected=m.items.filter(b=>b.type==='p').map(b=>b.text).join('');
  valid(Array.from(root.querySelectorAll('.docP'),e=>e.textContent).join('')===expected,'OFD 正文与原稿有差异。');
  for(const paper of root.children){
   const box=paper.getBoundingClientRect(),sx=210/box.width,sy=297/box.height;
   const x=v=>(v-box.left)*sx,y=v=>(v-box.top)*sy;
   const page={runs:[],rules:[]};
   const rule=(a,b,c,d,width,color)=>page.rules.push({x:a,y:b,endX:c,endY:d,width,color});
   valid(paper.scrollHeight<=paper.clientHeight+1&&paper.scrollWidth<=paper.clientWidth+1,'OFD 内容超出纸面。');
   for(const el of paper.querySelectorAll('.docP,td,.pagenum')){
    const footer=el.classList.contains('pagenum'),cell=el.tagName==='TD',rect=el.getBoundingClientRect();
    const b=footer||cell?null:m.items[Number(el.dataset.block)];
    const baseFace=required(footer||cell?song:b.font||fang,proof);
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    if(!footer)valid(y(rect.bottom)<=262.2,'OFD 内容超出版心，请调整段落或表格。');
    if(el.classList.contains('docRule')){
     const w=parseFloat(getComputedStyle(el).borderBottomWidth)*sy;
     rule(x(rect.left),y(rect.bottom)-w/2,x(rect.right),y(rect.bottom)-w/2,w,[255,0,0]);
    }
    if(cell){
     const l=x(rect.left),t=y(rect.top),r=x(rect.right),u=y(rect.bottom);
     for(const [a,b,c,d] of [[l,t,r,t],[l,t,l,u],[r,t,r,u],[l,u,r,u]])rule(a,b,c,d,0.22,[0,0,0]);
    }
    if(b?.role==='signature'&&m.gov.reserve){
     const mid=x((rect.left+rect.right)/2);
     page.seal=[Math.min(144,Math.max(28,mid-20)),Math.min(262,y(rect.bottom))-40,40,40];
     valid(page.seal[1]>=y(rect.top)-0.2,'签章预留区会遮挡正文，已停止。');
    }
    let node;
    while((node=walker.nextNode())){
     const face=b?.issue&&node.parentElement.closest('[data-signer]')?required(b.issue.font,proof):baseFace;
     const style=getComputedStyle(node.parentElement);
     valid(style.fontFamily.includes(faces.get(face).css),'本稿含另选字体，请先核对局部字体或使用 Word 导出。');
     const size=parseFloat(style.fontSize),bold=Number(style.fontWeight)>=600;
     const underline=style.textDecorationLine.includes('underline')||getComputedStyle(el).textDecorationLine.includes('underline');
     const color=rgb(style.color);
     let pos=0,run=null,bar;
     for(const c of node.data){
      const at=pos;pos+=c.length;
      if(c==='\n'){run=null;continue}
      const key=!proof&&!footer&&useLatin(c)?latin:face;
      range.setStart(node,at);range.setEnd(node,pos);
      const t=range.getBoundingClientRect();
      valid(t.height>0&&x(t.left)>=0&&x(t.right)<=210.01,'无法固定文字位置。');
      const font=(bold?'700 ':'400 ')+size+'px '+faces.get(key).css;
      if(!metrics.has(font)){
       pen.font=font;
       const measure=pen.measureText('文A');
       metrics.set(font,measure.fontBoundingBoxAscent||size*.86);
      }
      const base=y(t.top+metrics.get(font));
      if(!run||run.face!==key||Math.abs(base-run.y)>.05){
       run={face:key,text:'',x:[],y:base,size:size*mm,bold,color};
       page.runs.push(run);
       if(underline){
        rule(x(t.left),base+size*mm*.14,x(t.right),base+size*mm*.14,.25,color);
        bar=page.rules.at(-1);
       }
      }
      run.text+=c;run.x.push(x(t.left));
      if(underline)bar.endX=x(t.right);
     }
    }
   }
   outputs.push(page);
  }
  return outputs;
 }
 function collect(m,faces,proof){
  const family=key=>(faces.has(latin)?faces.get(latin).css+',':'')+faces.get(required(key,proof)).css;
  const model={...m,items:m.items.map(b=>({...b,fixedFamily:family(b.type==='grid'?song:b.font||fang),
   fixedSigner:b.issue&&family(b.issue.font)}))};
  const root=document.createElement('div');
  root.style.cssText='position:fixed;top:0;left:-4000px;visibility:hidden;pointer-events:none';
  root.setAttribute('aria-hidden','true');
  document.body.append(root);
  try{
   return projectPreview.render(model,null,(pp,issues)=>{
    valid(!issues.length,issues[0]);
    for(let i=0;i<pp.length;i++){
     const el=document.createElement('article'),g=m.geo;
     el.className='paper';
     el.style.cssText='position:relative;transform:none;width:'+g.w/20+'pt;height:'+g.h/20+
      'pt;padding:'+g.printTop/20+'pt '+g.r/20+'pt '+g.b/20+'pt '+g.l/20+'pt';
     // All content is generated by the same escaping routines as the preview.
     el.innerHTML=pp[i].join('')+projectPreview.footer(model,i+1,pp.length);
     el.querySelector('.pagenum').style.fontFamily=faces.get(required(song,proof)).css;
     root.append(el);
    }
    return freeze(root,model,faces,proof);
   });
  }finally{root.remove()}
 }
 async function exportFile(m,{proof=false,rights=false,files=[],current=()=>true}={}){
  valid(proof===true||rights===true,'请确认拥有嵌入及分发字体子集的权限。');
  const needs=preflight(m,proof),faces=new Map();
  const token=crypto.getRandomValues(new Uint32Array(1))[0].toString(16);
  try{
   const sources=await bytesFor(needs,proof,files);
   for(const [key,bytes] of sources){
    const css='LAOFD'+token+'f'+faces.size;
    const face=await new FontFace(css,bytes,key===latin?{unicodeRange:'U+0030-0039,U+0041-005A,U+0061-007A'}:{}).load();
    document.fonts.add(face);faces.set(key,{bytes,css,label:key,face});
   }
   await document.fonts.ready;
   valid(current(),'稿件或导出选项已变动，请重新导出。');
   const pages=collect(m,faces,proof);
   const file=await letterOfd.make({pages,faces,fields:m.gov.fields,reserve:m.gov.reserve,proof},
    {pack:writeLetter.packParts,program:readSubsetProgram});
   valid(current(),'稿件或导出选项已变动，请重新导出。');
   return {file,count:pages.length,fonts:Array.from(needs)};
  }finally{for(const {face} of faces.values())document.fonts.delete(face)}
 }
 return {exportFile,preflight};
})();
