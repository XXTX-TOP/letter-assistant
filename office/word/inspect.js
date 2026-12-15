'use strict';
// Read only the active selection. Coalesce fast cursor moves and discard
// late results. Never write to the document from a selection change.
globalThis.letterInspector=(()=>{
 const id=k=>document.getElementById(k);
 const missing='未取得',mixed='混合';
 const number=n=>Number.isFinite(n)&&Math.abs(n)<100000;
 const pts=n=>number(n)?Number(n.toFixed(2))+' 磅':missing;
 const unify=values=>values.length?values.every(v=>Object.is(v,values[0]))?values[0]:mixed:undefined;
 const paragraphKeys=['alignment','firstLineIndent','leftIndent','rightIndent','lineSpacing','spaceBefore','spaceAfter','style'];
 let enabled=false,hooked=false,attaching=false,epoch=0,timer=0,url='',running=false,again=false,engine;
 function clear(){
  if(url)URL.revokeObjectURL(url);
  url='';id('inspectSave').removeAttribute('href');id('inspectSave').hidden=true;
  id('inspectXML').textContent='';id('inspectData').hidden=true;
  id('inspectPages').textContent=id('styleStatus').textContent='';
  id('inspectFont').replaceChildren();id('inspectPara').replaceChildren();
 }
 function rows(container,pairs){
  id(container).replaceChildren(...pairs.flatMap(([key,value])=>{
   const k=document.createElement('dt'),v=document.createElement('dd');
   k.textContent=key;v.textContent=value||missing;return [k,v];
  }));
 }
 function ranges(pages){
  const numbers=pages.map(p=>p.index);
  if(!numbers.length||numbers.some((n,i)=>!Number.isSafeInteger(n)||n<1||i&&n!==numbers[i-1]+1))return '未取得连续的物理页码';
  const first=pages[0],same=pages.every(p=>p.width===first.width&&p.height===first.height);
  const mm=n=>Number((n*25.4/72).toFixed(1));
  const size=same&&first.width>0&&first.height>0?' · '+mm(first.width)+' × '+mm(first.height)+' 毫米':'';
  return '第 '+numbers[0]+(numbers.length>1?'–'+numbers.at(-1):'')+' 页'+size;
 }
 async function inspect(word,withPages){
  return word.run(async ctx=>{
   const sel=ctx.document.getSelection();
   const font=sel.font,ps=sel.paragraphs;
   sel.load('text');font.load('name,size,bold,italic,underline,color');
   ps.load(paragraphKeys.map(k=>'items/'+k).join(','));
   await ctx.sync();
   const length=sel.text.length;
   if(length>50000||ps.items.length>100)throw Error('选区较长。请缩小到 100 段和 5 万字以内。');
   const paras=ps.items.map(p=>Object.fromEntries(paragraphKeys.map(k=>[k,p[k]])));
   const props={name:font.name,size:font.size,bold:font.bold,italic:font.italic,underline:font.underline,color:font.color};
   const xml=sel.getOoxml();
   const pages=withPages?sel.pages:null;
   if(pages)pages.load('items/index,items/width,items/height');
   const current=ctx.document.getSelection();current.load('text');
   await ctx.sync();
   if(current.text!==sel.text)throw Error('选区已变化，请重新读取。');
   return {length,paras,props,xml:xml.value,pages:pages?ranges(pages.items):''};
  });
 }
 // Keep XML local, excluding embedded media, headers and unrelated parts.
 // Render untrusted content as text, never as HTML or live SVG.
 function render(raw,reader){
  const {length,paras,props:font,xml,pages}=raw;
  let attrs=[],styleSample,parts;
  try{
   parts=wordSampler.parseParts(xml);
   ({attrs,styleSample}=reader.selectionStyles(xml,paras.length,parts));
  }catch(_){/* The host can still provide measurements without XML. */}
  const direct=key=>unify(attrs.map(s=>s[key]));
  const prop=key=>unify(paras.map(p=>p[key]));
  const point=key=>prop(key)===mixed?mixed:pts(prop(key));
  const east=direct('font');
  const runsMixed=attrs.some(a=>a.mixed);
  const wordFont=typeof font.name==='string'&&font.name.trim()?font.name:'';
  const fontName=runsMixed||east===mixed?mixed:east||wordFont;
  const fontsize=number(font.size)&&font.size>0?font.size:0;
  const line=direct('line'),rule=direct('rule');
  const measured=prop('lineSpacing');
  const lineOK=number(line)&&line>0&&['auto','atLeast','exact'].includes(rule);
  const spacing=line===mixed||rule===mixed||measured===mixed?mixed:!lineOK?point('lineSpacing'):
   rule==='auto'?Number((line/240).toFixed(2))+' 倍':(rule==='exact'?'固定 ':'最小 ')+pts(line/20);
  const align={Left:'左对齐',Centered:'居中',Right:'右对齐',Justified:'两端对齐',Distributed:'分散对齐'};
  const flags=[font.bold===true?'加粗':'',font.italic===true?'斜体':'',font.underline&&font.underline!=='None'?'下划线':''].filter(Boolean);
  const indent=prop('firstLineIndent'),chars=direct('chars');
  const firstLine=point('firstLineIndent')+(chars&&chars!==mixed&&Number.isFinite(+chars)?'（'+(+chars/100)+' 字符）':'');
  id('inspectStatus').textContent=(length?'已选 '+length+' 个字符':'光标所在位置')+' · '+paras.length+' 段'+(hooked?' · 随选区更新':'');
  id('inspectPages').textContent=pages||'本次未取得实际页码';
  rows('inspectFont',[
   ['Word 字体',wordFont||'混合或未取得'],['中文字体',fontName||missing],
   ['字号',fontsize?pts(fontsize):'混合或未取得'],['字形',flags.join('、')||([font.bold,font.italic,font.underline].some(s=>s==null)?'混合或未取得':'常规')],
   ['文字颜色',font.color||'混合或未取得']
  ]);
  const toggle=key=>direct(key)===mixed?mixed:direct(key)===true?'开启':direct(key)===false?'关闭':missing;
  rows('inspectPara',[
   ['段落样式',prop('style')],['对齐',align[prop('alignment')]||prop('alignment')],['行距',spacing],
   ['首行缩进',firstLine],['左缩进',point('leftIndent')],['右缩进',point('rightIndent')],
   ['段前',point('spaceBefore')],['段后',point('spaceAfter')],
   ['与下段同页',toggle('keepNext')],['段中不分页',toggle('keepLines')],['孤行控制',toggle('widow')]
  ]);
  id('inspectData').hidden=false;
  if(parts){
   const text=new XMLSerializer().serializeToString(parts.body);
   id('inspectXML').textContent=text.length>120000?'选区 XML 较长，仅显示前 12 万字符。\n'+text.slice(0,120000):text;
  }else id('inspectXML').textContent='未取得可显示的选区 XML。';
  // Reject mixed values. Word may report a sentinel value for mixed size.
  // Use the desktop schema so re-import never requires a visual guess.
  const safe=length&&paras.length>0&&attrs.length===paras.length&&lineOK&&fontName&&fontName!==mixed&&fontsize&&
   !attrs.some(a=>a.unsafe||a.mixed||a.size&&a.size!==fontsize)&&number(indent)&&
   chars!==mixed&&measured!==mixed&&direct('indent')!==mixed&&spacing!==mixed&&
   ['before','after','keepNext','keepLines','widow'].every(key=>direct(key)!==mixed);
  const alignment=({Left:'left',Centered:'center',Right:'right',Justified:'both',Distributed:'distribute'})[prop('alignment')];
  const before=prop('spaceBefore'),after=prop('spaceAfter');
  const sample=safe&&alignment&&number(before)&&number(after)&&styleSample({
   font:fontName,size:fontsize,indent:Math.round(indent*20),chars:chars||'',line,rule,
   align:alignment,before:Math.round(before*20),after:Math.round(after*20),
   keepNext:direct('keepNext'),keepLines:direct('keepLines'),widow:direct('widow')
  });
  const link=id('inspectSave');
  if(sample){
   url=URL.createObjectURL(new Blob([JSON.stringify(sample)],{type:'application/json'}));
   link.href=url;link.hidden=false;
   id('styleStatus').textContent='仅保存字体、字号、行距、首行缩进、对齐、段前后间距及分页控制。桌面版可从「从样稿或参数文件提取」载入。';
  }else id('styleStatus').textContent=attrs.some(a=>a.variableSpacing)?
   '段前或段后使用自动、按行或无法确认的间距。仅供查看，不能导出为固定磅值。':
   '要导出样式，请选取字体、字号、行距、缩进、对齐、段距和分页设置一致的普通正文。';
 }
 async function update(){
  if(!enabled)return;
  if(running){again=true;return}
  const ticket=epoch;
  running=true;
  try{
   const reader=await engine();
   if(!enabled||ticket!==epoch)return;
   const caps=wordSampler.capabilities(Office);
   let info;
   try{info=await inspect(Word,caps.pages)}
   catch(e){
    if(!caps.pages||!e?.code)throw e;
    info=await inspect(Word,false);
   }
   if(enabled&&ticket===epoch)render(info,reader);
  }catch(e){
   if(enabled&&ticket===epoch){
    clear();id('inspectStatus').textContent=e?.code?'Word 暂时无法读取这个选区，请尝试普通正文。':e?.message||'请重新选取文字。';
   }
  }finally{
   running=false;if(again){again=false;if(enabled)schedule(0)}
  }
 }
 function schedule(delay=145){
  if(!enabled)return;
  ++epoch;clearTimeout(timer);clear();
  id('inspectStatus').textContent='正在读取选区…';
  timer=setTimeout(update,delay);
 }
 const moved=()=>schedule();
 function listen(){
  const doc=Office.context.document,type=Office.EventType?.DocumentSelectionChanged;
  if(!type||!doc?.addHandlerAsync||!doc.removeHandlerAsync||attaching)return;
  if(enabled===hooked)return;
  const add=enabled;
  attaching=true;
  const done=r=>{
   attaching=false;
   if(r?.status!==Office.AsyncResultStatus?.Succeeded)return;
   hooked=add;if(enabled!==add)listen();
  };
  try{
   if(add)doc.addHandlerAsync(type,moved,done);
   else doc.removeHandlerAsync(type,{handler:moved},done);
  }catch(_){attaching=false}
 }
 function setVisible(next,loader){
  enabled=next;
  if(loader)engine=loader;
  listen();
  if(enabled){id('inspectReload').onclick=()=>schedule(0);schedule(0)}
  else{++epoch;clearTimeout(timer);again=false;clear()}
 }
 return {setVisible};
})();
