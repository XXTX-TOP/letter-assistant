// Only roles with a deterministic paragraph mapping are eligible. Keep
// table labels, headers, page numbers and symbol glyphs outside this scope.
const fontRoles=(()=>{
 const title='宋体',body='仿宋_GB2312';
 const clean=s=>String(s||'').replace(/[\r\n]/g,'');
 const distinct=values=>[...new Set(values)].filter(Boolean);
 function plan(m){
  const lines=[],roles={},unsupported=[];
  function add(key,text,template){
   if(!clean(text).trim())return;
   const chosen=officeFaces.name(m.typography?.[key],template);
   lines.push({key,text:clean(text),template,chosen});
  }
  if(!m.project){
   add('title','工作联系函',title);
   lines.push({key:'meta',text:null});
   add('title',m.subjectLines.join(''),title);
   add('body',m.greeting,body);
   for(const line of m.body)add('body',line,body);
   for(const b of m.blocks){
    if(b.kind==='photo')add('body',b.caption,body);
    else unsupported.push('问题清单表格');
   }
   add('body',m.closing,body);
   for(const line of m.attachments)add('body',line,body);
   add('body',m.sign.join(''),body);
  }else{
   for(const item of m.items){
    if(item.type==='p'){
     const heading=item.role==='title';
     add(heading?'title':'body',item.text,item.font||(heading?title:m.family));
    }else unsupported.push('专用表单或非段落结构');
   }
  }
  for(const key of ['title','body']){
   const rows=lines.filter(r=>r.key===key),fallback=key==='title'?title:(m.family||body);
   const defaults=distinct(rows.map(r=>r.template)),names=distinct(rows.map(r=>r.chosen));
   const selected=m.typography?.[key];
   const expected=names.length?names:[officeFaces.name(selected,fallback)];
   roles[key]={key,label:key==='title'?'标题':'正文',defaults:defaults.length?defaults:[fallback],
    expected,target:expected.length===1?expected[0]:'',text:rows.map(r=>r.text).join(''),selected,
    selector:m.project?(key==='title'?'.docP.docMainTitle':'.docP:not(.docMainTitle)'):
      (key==='title'?'.lettername,.subject':'.para:not(.dim),.greeting,.sigline,.caption')};
  }
  return {roles,lines,unsupported:distinct(unsupported),project:!!m.project,size:m.size||14};
 }
 function visible(role){
  // Read text leaves, not just containers. Inline font changes, missing
  // paragraphs and preview splitting must not inherit a false green status.
  const families=new Set(),nodes=$('sheets').querySelectorAll(role.selector);
  let text='',prior=null;
  for(const root of nodes){
   const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
   let n;
   while((n=walker.nextNode())){
    text+=clean(n.data);
    if(!n.data.trim()||n.parentNode===prior)continue;
    prior=n.parentNode;
    families.add(fontSources.strip(getComputedStyle(prior).fontFamily.split(',')[0]));
   }
  }
  return {text,families:[...families]};
 }
 async function inspect(m){
  const p=plan(m),bound=new Map();
  await document.fonts.ready;
  let system;
  if(window.linuxFonts)try{system=await window.linuxFonts.status(['宋体','SimSun','仿宋_GB2312','FangSong_GB2312','FangSong-GB2312','FangSongGB2312'])}catch(_){}
  for(const r of Object.values(p.roles)){
   const {text,families}=visible(r),issues=r.issues=[];
   if(window.linuxFonts&&[title,body].includes(r.target)){
    const aliases=r.target===title?['宋体','SimSun']:['仿宋_GB2312','FangSong_GB2312','FangSong-GB2312','FangSongGB2312'];
    r.system=Array.isArray(system)&&system.some(n=>aliases.includes(n))?'已发现同名字体（不代表实际预览或嵌入）':'系统字名未确认';
   }
   if(!r.text)issues.push('暂无可核对文字');
   if(text!==r.text)issues.push('预览与当前稿件文字不一致');
   if(r.selected&&!letterSfnt.embedding(officeFaces.get(r.selected)?.bits).editable)issues.push('所选字款不支持可编辑嵌入');
   if(![title,body].includes(r.target))issues.push('混合字款或暂不支持的字款');
   if(families.length!==1)issues.push('没有单一预览字款');
   const css=families.length===1?families[0]:'';
   if(!bound.has(css))bound.set(css,await fontSources.bound(css));
   const src=r.src=bound.get(css);
   if(!src){
    const local=css==='OriginalSong'&&originalFace;
    r.preview=local?'可引用宋体字名 · 文件来源未核实':
     families.length>1?'混合字款 · 无法确认每个字的实际字体':'当前字款无法核实 · 可能使用备用字体';
    issues.push('未取得可核验的字库文件');
    continue;
   }
   const absent=r.missing=src.meta.missing(r.text);
   const face=src.meta.family.join(' / ')+' · '+src.meta.postscript;
   const source=src.origin==='open'?'内置备用':src.known?src.origin==='native'?'桌面字库已核验':'已导入':src.origin==='native'&&window.linuxFonts?'系统文件已载入，版本未确认':'字库版本未确认';
   r.preview=source+' '+face;
   if(absent.count){
    r.preview+=' · '+absent.count+' 个字形未覆盖，替代字体无法确认';
    const examples=absent.examples.map(code=>{
     const cp=parseInt(code.slice(2),16);
     return code+(cp>=0x3400&&cp<=0x9fff||cp>=0x20000&&cp<=0x323af?'（'+String.fromCodePoint(cp)+'）':'');
    });
    issues.push('字形未覆盖 '+examples.join('、'));
   }
   if(!src.known)issues.push(src.origin==='open'?'正在使用备用字库':'字库来源未确认');
   if(r.selected&&src.id!==r.selected)issues.push('未加载所选文件版本');
   if(src.origin!=='open'&&!src.meta.match(r.target))issues.push('预览字库与稿件所选字款不一致');
   if(!src.meta.editable)issues.push('未确认可编辑嵌入权限');
  }
  p.pages=$('sheets').querySelectorAll('.paper').length;
  p.ready=p.pages>0&&!p.unsupported.length&&Object.values(p.roles).every(r=>!r.issues.length);
  return p;
 }
 return {plan,inspect};
})();
