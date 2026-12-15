// Read-only. The Office object is injected so the contracts can also be
// exercised with a synthetic host, without installing Word on a CI runner.
(function(root,make){
 if(typeof module!=='undefined')module.exports=make;
 else root.wordSampler=make(root.letterPrintRules,root.letterFontCheck);
})(globalThis,function makeSampler(rules,fontCheck){
 'use strict';
 const roles=new Map(Object.entries(rules?.roles||{}).map(([role,regex])=>[role,new RegExp(regex)]));
 const compact=s=>s.replace(/[\s\u0007\u200b\ufeff]+/g,'');
 function dateLine(text){
  if(/[〇零一二三四五六七八九十廿]/.test(text))return !!roles.get('date')?.test(text);
  const values=/^(\d{4})(?:年(\d{1,2})月(\d{1,2})日|([./-])(\d{1,2})\4(\d{1,2}))$/.exec(text);
  if(!values)return false;
  const y=+values[1],m=+(values[2]||values[5]),d=+(values[3]||values[6]);
  return y>=1900&&m>=1&&m<=12&&d>=1&&d<=new Date(Date.UTC(y,m,0)).getUTCDate();
 }
 // A generated letter stores all signature lines in ONE paragraph. Word can
 // expose the line breaks as VT, CR or LF. Do not count a date in prose,
 // an addressee or an issue-number row as evidence of a signed block.
 function identify(text){
  const t=text.trim().replace(/\u0007+$/,'').trimEnd();
  if(!t)return 'empty';
  if(t.length>120)return 'body';
  const lines=t.split(/[\r\n\v\u2028]+/).map(compact).filter(Boolean);
  const end=lines.at(-1);
  const unit=s=>s.length<=60&&!/[。，：:；;！!？?、]/.test(s)&&roles.get('signature')?.test(s);
  if(end&&dateLine(end)){
   if(lines.length===1)return 'date';
   if(lines.slice(0,-1).every(unit))return 'signed';
  }
  if(lines.length&&lines.every(unit))return 'signature';
  for(const [key,regex] of roles)if(key!=='signature'&&key!=='date'&&regex.test(t))return key;
  return 'body';
 }
 const classify=text=>{const role=identify(text);return role==='signed'?'signature':role};
 // Match the selected paragraph ranges against page text in memory. Report
 // only positions, even when the user did not opt in to sharing content.
 function signatureReader(pageTexts){
  const signatures=[],cache=new Map();
  const content=n=>{
   if(!cache.has(n))cache.set(n,compact(pageTexts[n-1]));
   return cache.get(n);
  };
  let block=[];
  function add(tag,record,text){
   if(tag==='empty')return;
   if(!['signature','date','signed'].includes(tag)){block=[];return}
   if(tag==='date'&&!block.length)return;
   block.push({record,text:compact(text)});
   if(tag==='signature')return;
   const pages=[...new Set(block.flatMap(x=>x.record.pages))];
   const first=block[0].record.index+1,last=record.index+1;
   const label=block.map(x=>x.text).join('');
   let state='unverified';
   if(pages.length&&pages.every((n,i)=>!i||n===pages[i-1]+1)){
    const parts=pages.map(content);
    if(parts.length===1&&parts[0].includes(label))
     state=pages[0]>1&&parts[0]===label?'isolated':'together';
    else if(parts.length>1&&parts.join('').includes(label)&&!parts.some(s=>s.includes(label)))state='split';
   }
   signatures.push({first,last,pages,state});
   block=[];
  }
  return {add,signatures};
 }
 const supported=(office,set,version)=>{
  try{return !!office.context.requirements.isSetSupported(set,version)}catch(_){return false}
 };
 const desktop=office=>[office?.PlatformType?.Mac,office?.PlatformType?.PC].filter(Boolean).includes(office?.context?.platform);
 function capabilities(office){
  const read=desktop(office)&&supported(office,'WordApi','1.3');
  return {read,pages:read&&supported(office,'WordApiDesktop','1.2'),
   pdf:!!(read&&supported(office,'File','1.1')&&supported(office,'PdfFile','1.1')&&
    office?.FileType?.Pdf&&typeof office?.context?.document?.getFileAsync==='function')};
 }
 const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const PKG='http://schemas.microsoft.com/office/2006/xmlPackage';
 const children=(el,tag)=>Array.from(el?.children||[]).filter(x=>x.namespaceURI===W&&x.localName===tag);
 const one=(el,tag)=>children(el,tag)[0];
 // Body.getOoxml can return Flat OPC. Only read the main story and its
 // associated settings. A drawing, header or custom XML part may also contain
 // Word elements with the same names.
 function parts(root){
  if(root.namespaceURI===W){
   const body=root.localName==='body'?root:root.localName==='document'?one(root,'body'):null;
   return {body};
  }
  if(root.namespaceURI!==PKG||root.localName!=='package')return {};
  const selected=new Map();
  for(const part of root.children){
   if(part.namespaceURI!==PKG||part.localName!=='part')continue;
   const name=part.getAttributeNS(PKG,'name');
   if(!['/word/document.xml','/word/styles.xml','/word/settings.xml','/word/fontTable.xml'].includes(name))continue;
   if(selected.has(name))throw Error('文档中存在重复的 XML 部件，无法确认排版来源。');
   const data=Array.from(part.children).find(child=>child.namespaceURI===PKG&&child.localName==='xmlData');
   selected.set(name,data);
  }
  return {body:one(one(selected.get('/word/document.xml'),'document'),'body'),
   fonts:one(selected.get('/word/fontTable.xml'),'fonts'),
   styles:one(selected.get('/word/styles.xml'),'styles'),settings:one(selected.get('/word/settings.xml'),'settings')};
 }
 const toggles=new Set(['keepNext','keepLines','pageBreakBefore','widowControl','kinsoku','wordWrap','overflowPunct',
  'topLinePunct','autoSpaceDE','autoSpaceDN','snapToGrid','contextualSpacing','b','i']);
 const attributes={
  rFonts:['ascii','hAnsi','eastAsia','cs','asciiTheme','hAnsiTheme','eastAsiaTheme','cstheme','hint'],
  color:['val','themeColor','themeShade','themeTint'],lang:['val','eastAsia','bidi'],
  spacing:['val','before','beforeLines','beforeAutospacing','after','afterLines','afterAutospacing','line','lineRule'],
  ind:['left','right','firstLine','hanging','leftChars','rightChars','firstLineChars','hangingChars','start','end'],
  pgSz:['w','h','orient','code'],pgMar:['left','right','top','bottom','gutter','header','footer'],
  docGrid:['type','linePitch','charSpace'],pgNumType:['fmt','start','chapStyle','chapSep'],
  cols:['num','space','equalWidth','sep']
 };
 function props(el,tags){
  const out={};
  for(const tag of tags){
   const x=one(el,tag);
   if(!x)continue;
   const a={};
   for(const name of attributes[tag]||['val'])if(x.hasAttributeNS(W,name))a[name]=x.getAttributeNS(W,name);
   if(toggles.has(tag)&&a.val===undefined)a.val='1';
   out[tag]=a;
  }
  return out;
 }
 const pKeys=['pStyle','keepNext','keepLines','pageBreakBefore','widowControl','kinsoku','wordWrap','overflowPunct',
  'topLinePunct','autoSpaceDE','autoSpaceDN','snapToGrid','contextualSpacing','spacing','ind','jc','outlineLvl'];
 const rKeys=['rStyle','rFonts','b','i','sz','szCs','color','u','spacing','w','kern','position','lang'];
 const skipped=new Set(['drawing','pict','object','txbxContent','del','moveFrom','pPrChange','sectPrChange','rPrChange']);
 function descendants(root,tag){
  return Array.from(root.getElementsByTagNameNS(W,tag)).filter(node=>{
   for(let el=node.parentElement;el&&el!==root;el=el.parentElement){
    if(el.namespaceURI===W&&skipped.has(el.localName))return false;
   }
   return true;
  });
 }
 function parseParts(xml){
  if(typeof xml!=='string'||!xml)throw Error('Word 未提供文档 XML。');
  const limit=48*1024*1024;
  if(xml.length>limit||(xml.length>limit/3&&new Blob([xml]).size>limit))throw Error('文档 XML 超出单次 48 MiB 分析范围，请使用小样。');
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('不解析带外部声明的内容。');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw Error('Word 未提供可解析的 XML。');
  const result=parts(doc.documentElement);
  if(!result.body)throw Error('未取得 Word 正文。');
  return result;
 }
 function analyze(xml){
  const {body,styles:stylePart,settings}=parseParts(xml);
  // Preserve direct properties and inheritance separately. A missing property is
  // not a false value. Do not export media, links, revision authors or text here.
  const styles=children(stylePart,'style').map(s=>({id:s.getAttributeNS(W,'styleId'),type:s.getAttributeNS(W,'type'),
   default:s.getAttributeNS(W,'default'),
   basedOn:one(s,'basedOn')?.getAttributeNS(W,'val')||null,p:props(one(s,'pPr'),pKeys),r:props(one(s,'rPr'),rKeys)}));
  const defaults=one(stylePart,'docDefaults');
  const sections=descendants(body,'sectPr').map(s=>props(s,['pgSz','pgMar','docGrid','pgNumType','cols']));
  const compat=one(settings,'compat');
  const compatibility=children(compat,'compatSetting').find(v=>v.getAttributeNS(W,'name')==='compatibilityMode');
  const paragraphs=descendants(body,'p').map(p=>{
   const pPr=one(p,'pPr');
   const runs=descendants(p,'r').map(run=>({length:children(run,'t').reduce((a,t)=>a+t.textContent.length,0),r:props(one(run,'rPr'),rKeys)}));
   return {p:props(pPr,pKeys),mark:props(one(pPr,'rPr'),rKeys),runs};
  });
  return {unit:'twip',sizeUnit:'half-point',lengthUnit:'utf16',sections,styles,paragraphs,
   compatibilityMode:compatibility?.getAttributeNS(W,'val')??null,spacing:props(settings,['characterSpacingControl']),
   defaults:{p:props(one(one(defaults,'pPrDefault'),'pPr'),pKeys),r:props(one(one(defaults,'rPrDefault'),'rPr'),rKeys)}};
 }
 // Custom identifiers can contain people or project names, including in
 // unused styles. Give references the same alias as their definition. The
 // maps are local to one report and never touch the host XML or font lookup.
 const publicStyles=/^(?:Normal|DefaultParagraphFont|TableNormal|NoList|Header|Footer|Title|Subtitle|BodyText|ListParagraph|Caption|Hyperlink|FollowedHyperlink|Heading[1-9]|TOC[1-9])(?:Char)?$/;
 const publicFaces=new Set(['仿宋_GB2312','仿宋','宋体','新宋体','黑体','楷体','楷体_GB2312','微软雅黑','等线','华文仿宋',
  'SimSun','SimHei','NSimSun','FangSong','FangSong_GB2312','KaiTi','KaiTi_GB2312','Microsoft YaHei','DengXian',
  'Arial','Arial Unicode MS','Times New Roman','Calibri','Cambria','Aptos','Helvetica Neue','Courier New']);
 const tokens=new Set(('true false on off default auto exact atLeast portrait landscape lines linesAndChars snapToChars '+
  'left right start end center both distribute thaiDistribute lowKashida mediumKashida highKashida '+
  'doNotCompress compressPunctuation compressPunctuationAndJapaneseKana eastAsia cs none single double words thick '+
  'dotted dash dotDash dotDotDash wave dashLong dottedHeavy dashedHeavy dashLongHeavy dashDotHeavy dashDotDotHeavy wavyHeavy wavyDouble '+
  'decimal decimalZero upperRoman lowerRoman upperLetter lowerLetter chineseCounting chineseLegalSimplified ideographDigital '+
  'hyphen period colon emDash enDash dark1 dark2 light1 light2 text1 text2 background1 background2 hyperlink followedHyperlink').split(' '));
 function redact(metadata){
  const styles=new Map(),fonts=new Map();
  function alias(map,prefix,v){
   if(!map.has(v))map.set(v,prefix+(map.size+1));
   return map.get(v);
  }
  const styleId=v=>!v||publicStyles.test(v)?v:alias(styles,'Style-',v);
  function clean(group){
   for(const [tag,attrs] of Object.entries(group))for(const [name,v] of Object.entries(attrs)){
    if(tag==='pStyle'||tag==='rStyle')attrs[name]=styleId(v);
    else if(tag==='rFonts'&&['eastAsia','ascii','hAnsi','cs'].includes(name)){
     if(v&&!publicFaces.has(v))attrs[name]=alias(fonts,'Font-',v);
    }else if(tag==='lang'){
     if(!/^(?:[a-z]{2,3}(?:-[a-z]{4})?(?:-[a-z]{2}|-\d{3})?|none)$/i.test(v))attrs[name]=null;
    }else if(!tokens.has(v)&&!/^[-+]?\d{1,10}(?:\.\d{1,6})?(?:mm|cm|in|pt|pi|pc)?$/.test(v)&&
      !(tag==='color'&&/^(?:[a-f0-9]{2}|[a-f0-9]{6}|accent[1-6])$/i.test(v))&&
      !(tag==='rFonts'&&/^(major|minor)(HAnsi|Ascii|EastAsia|Bidi)$/.test(v)))attrs[name]=null;
   }
  }
  for(const style of metadata.styles){
   style.id=styleId(style.id);style.basedOn=styleId(style.basedOn);
   if(!['paragraph','character','numbering','table'].includes(style.type))style.type=null;
   if(!/^(0|1|true|false|on|off)$/.test(style.default))style.default=null;
   clean(style.p);clean(style.r);
  }
  clean(metadata.defaults.p);clean(metadata.defaults.r);clean(metadata.spacing);
  if(!/^\d{1,4}$/.test(metadata.compatibilityMode))metadata.compatibilityMode=null;
  for(const section of metadata.sections)clean(section);
  for(const p of metadata.paragraphs){
   clean(p.p);clean(p.mark);
   for(const run of p.runs)clean(run.r);
  }
 }
 // Only look at styles used by live text. Theme-dependent slots are
 // ambiguous, so do not report their fallback name as a missing font.
 function fontReferences(xml){
  const {body,styles,fonts}=parseParts(xml),refs=fontCheck.references();
  const byId=new Map(),embedded=[];
  let normal;
  for(const style of children(styles,'style')){
   const id=style.getAttributeNS(W,'styleId');
   if(!id)continue;
   byId.set(id,style);
   if(style.getAttributeNS(W,'type')==='paragraph'&&/^(1|true|on)$/.test(style.getAttributeNS(W,'default')))normal=id;
  }
  const defaults=one(one(one(styles,'docDefaults'),'rPrDefault'),'rPr');
  const val=node=>node?.getAttributeNS(W,'val');
  function chain(id){
   const faces=[],seen=new Set();
   while(id){
    const style=byId.get(id);
    if(!style||seen.has(id)||seen.size>=24){faces.push(null);break}
    seen.add(id);
    faces.push(one(one(style,'rPr'),'rFonts'));
    id=val(one(style,'basedOn'));
   }
   return faces;
  }
  let runs=0;
  outer:for(const p of descendants(body,'p')){
   const inherited=chain(val(one(one(p,'pPr'),'pStyle'))||normal);
   for(const run of descendants(p,'r')){
    if(++runs>20000){refs.limit();break outer}
    const content=children(run,'t').map(t=>t.textContent).join('');
    if(!content.trim())continue;
    const pr=one(run,'rPr');
    const faces=[one(pr,'rFonts'),...chain(val(one(pr,'rStyle'))),...inherited,one(defaults,'rFonts')];
    refs.use(content,slot=>{
     for(const face of faces){
      if(face===null||face?.hasAttributeNS(W,slot==='cs'?'cstheme':slot+'Theme'))return null;
      if(face?.hasAttributeNS(W,slot))return face.getAttributeNS(W,slot);
     }
    });
   }
  }
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  for(const font of children(fonts,'font')){
   if(['embedRegular','embedBold','embedItalic','embedBoldItalic'].some(tag=>one(font,tag)?.getAttributeNS(rel,'id')))
    embedded.push(font.getAttributeNS(W,'name'));
  }
  return {refs,embedded};
 }
 async function inspectFonts(office,word,cancelled=()=>false){
  if(!fontCheck||!capabilities(office).read)throw Error('无法读取 Word 字体。');
  return word.run(async context=>{
   check(cancelled);
   const xml=context.document.body.getOoxml();
   await context.sync();
   check(cancelled);
   const {refs,embedded}=fontReferences(xml.value);
   const unknown=()=>fontCheck.compare(refs,null,embedded);
   if(!refs.found.size||!supported(office,'WordApiDesktop','1.4'))return unknown();
   try{
    const catalog=context.application.fontNames,count=catalog.getCount();
    await context.sync();
    if(!Number.isInteger(count.value)||count.value<1||count.value>4096)return unknown();
    const names=[];
    for(let start=0;start<count.value;start+=128){
     check(cancelled);
     const pending=[];
     for(let i=start;i<Math.min(start+128,count.value);i++)pending.push(catalog.getItemAt(i));
     await context.sync();
     for(const item of pending)names.push(item.value);
    }
    check(cancelled);
    return fontCheck.compare(refs,names,embedded);
   }catch(_){
    check(cancelled);
    return unknown();
   }
  });
 }
 const fileOp=(office,call,label)=>new Promise((resolve,reject)=>{
  const failed=()=>reject(Error('Word 无法完成 '+label+' 操作，请检查客户端、文档状态或加载项权限。'));
  try{call(res=>{
   if(res&&res.status===office.AsyncResultStatus.Succeeded)resolve(res.value);
   else failed();
  })}catch(_){failed()}
 });
 const check=cancelled=>{if(cancelled())throw Error('已取消本次采集。')};
 function canReadDocx(office){
  return !!(desktop(office)&&supported(office,'File','1.1')&&supported(office,'CompressedFile','1.1')&&
   office?.FileType?.Compressed&&typeof office?.context?.document?.getFileAsync==='function');
 }
 const pdf=(office,cancelled)=>snapshot(office,false,cancelled);
 const docx=(office,cancelled)=>snapshot(office,true,cancelled);
 async function snapshot(office,compressed,cancelled=()=>false){
  check(cancelled);
  const label=compressed?'DOCX':'PDF',limit=compressed?64:128;
  const read=call=>fileOp(office,call,label);
  if(compressed?!canReadDocx(office):!capabilities(office).pdf)throw Error('本机未提供 Word '+label+' 读取接口。');
  const type=compressed?office.FileType.Compressed:office.FileType.Pdf;
  const sliceSize=256*1024;
  const file=await read(f=>office.context.document.getFileAsync(type,{sliceSize},f));
  if(!file||typeof file.closeAsync!=='function')throw Error('Word 未提供可关闭的 '+label+' 文件，请重新打开加载项。');
  let complete=false;
  try{
   if(!Number.isSafeInteger(file.size)||file.size<=4||file.size>limit*1024*1024||
    !Number.isInteger(file.sliceCount)||file.sliceCount<1||file.sliceCount>2048)throw Error(label+' 为空或超过 '+limit+' MiB。');
   const parts=[];
   let size=0;
   for(let i=0;i<file.sliceCount;i++){
    check(cancelled);
    const slice=await read(f=>file.getSliceAsync(i,f));
    const data=slice?.data;
    if(!slice||slice.index!==i||!Number.isInteger(slice.size)||slice.size<1||slice.size>sliceSize||
       size+slice.size>file.size||!(data instanceof Uint8Array||data instanceof ArrayBuffer||Array.isArray(data))||
       (data instanceof ArrayBuffer?data.byteLength:data.length)!==slice.size)
     throw Error(label+' 分片不完整或顺序异常，未保存。');
    if(Array.isArray(data))for(const b of data)if(!Number.isInteger(b)||b<0||b>255)throw Error(label+' 分片包含无效的字节。');
    size+=slice.size;
    parts.push(new Uint8Array(data));
   }
   check(cancelled);
   const blob=compressed?new File(parts,'current.docx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}):
    new Blob(parts,{type:'application/pdf'});
   const magic=compressed?'PK\x03\x04':'%PDF-';
   if(size!==file.size||await blob.slice(0,magic.length).text()!==magic)throw Error('Word 返回的 '+label+' 无效。');
   check(cancelled);
   complete=true;
   return blob;
  }finally{
   // File.closeAsync is required even for malformed or cancelled slices.
   // Never offer a download when the host did not confirm release.
   try{await read(f=>file.closeAsync(f))}
   catch(_){throw Error((complete?'Word 未确认关闭 '+label+'。':label+' 读取未完成，Word 也未确认关闭文件。')+'请关闭加载项再试。')}
  }
 }
 function checkIndex(list){
  if(!list.length||list.some((n,i)=>!Number.isSafeInteger(n)||n<1||i&&list[i-1]+1!==n))
   throw Error('分页索引不连续，请切换到打印布局并重试。');
 }
 async function read(office,word,{text=false,withPDF=false,withXML=false,progress=()=>{},cancelled=()=>false}={}){
  check(cancelled);
  if(!roles.size)throw Error('未加载共享排版规则，请打开完整的 Word 加载项。');
  if(!desktop(office))throw Error('此加载项仅支持 Mac 和 Windows 桌面版 Word。');
  const available=capabilities(office);
  if(!available.read)throw Error('当前环境未提供 WordApi 1.3，无法读取。');
  if(withPDF===true&&!available.pdf)throw Error('本机未提供 Word PDF 读取接口，请取消 PDF 选项。');
  text=text===true;
  const host=office.context.diagnostics||{};
  return word.run(async context=>{
   const body=context.document.body,ps=body.paragraphs;
   // One body snapshot, not a full OOXML package for every paragraph.
   const xml=body.getOoxml();
   ps.load('items/text');
   const pages=available.pages?body.getRange('Whole').pages:null;
   if(available.pages&&!pages)throw Error('未取得 Word 分页集合，请切换到打印布局后重试。');
   if(pages)pages.load('items/index');
   await context.sync();
   check(cancelled);
   const documentXML=xml.value;
   const count=ps.items.length;
   if(count>12000)throw Error('单次采集限 12,000 段。请拆分样稿，避免遗漏。');
   const metadata=analyze(documentXML);
   if(!text)redact(metadata);
   const records=[],pageRecords=[],pageTexts=[],warnings=[];
   const signs=signatureReader(pageTexts);
   const batch=64;
   async function pageBatch(collection,start){
    const group=collection.items.slice(start,start+batch).map(page=>{
     const range=page.getRange('Whole');
     range.load('text');
     return range;
    });
    await context.sync();
    check(cancelled);
    return group.map(range=>{
     if(typeof range.text!=='string')throw Error('Word 未返回完整的页面范围。');
     return range.text;
    });
   }
   if(pages){
    const numbers=pages.items.map(v=>v.index);
    checkIndex(numbers);
    if(numbers[0]!==1||numbers.length>1500)throw Error('无法确认正文从物理第一页开始，或页数超过 1,500 页。');
    for(let start=0;start<numbers.length;start+=batch){
     for(const value of await pageBatch(pages,start)){
      pageTexts.push(value);
      pageRecords.push({number:pageTexts.length,length:value.length,...(text?{text:value}:{})});
     }
    }
   }else warnings.push('当前 Word 不提供 WordApiDesktop 1.2，只有结构数据，未采集实际分页。');
   for(let start=0;start<count;start+=batch){
    const group=ps.items.slice(start,start+batch).map(p=>{
     const range=pages?p.getRange('Content').pages:null;
     if(range)range.load('items/index');
     return {text:p.text,range};
    });
    if(pages)await context.sync();
    check(cancelled);
    for(const row of group){
     if(typeof row.text!=='string')throw Error('Word 未返回完整的段落。');
     const list=row.range?.items.map(x=>x.index)||[];
     if(pages&&(list.length||row.text.trim())){
      checkIndex(list);
      if(list[list.length-1]>pageRecords.length)throw Error('文档页数在采集中发生了变化。');
     }
     const tag=identify(row.text);
     const record={index:records.length,role:tag==='signed'?'signature':tag,length:row.text.length,pages:list,...(text?{text:row.text}:{})};
     signs.add(tag,record,row.text);
     records.push(record);
    }
    progress(records.length,count);
    check(cancelled);
   }
   if(metadata.paragraphs.length!==count)warnings.push('XML 与正文集合的段落数不同，保留各自索引，不按序号拼接。');
   const file=withPDF===true?await pdf(office,cancelled):null;
   check(cancelled);
   // Font loading or pagination can shift text between two pages without
   // changing the page count or the OOXML. Re-read fresh page ranges.
   const changed=()=>Error('采集期间正文、格式或分页有变化，已舍弃这次结果，请停止编辑后重试。');
   if(pages){
    const finalPages=body.getRange('Whole').pages;
    if(!finalPages)throw changed();
    finalPages.load('items/index');
    await context.sync();
    check(cancelled);
    if(finalPages.items.length!==pageRecords.length||finalPages.items.some((p,i)=>p.index!==i+1))throw changed();
    for(let start=0;start<pageTexts.length;start+=batch){
     const current=await pageBatch(finalPages,start);
     if(current.some((value,i)=>value!==pageTexts[start+i]))throw changed();
    }
   }
   const end=body.getOoxml();
   await context.sync();
   check(cancelled);
   if(end.value!==documentXML)throw changed();
   const report={format:'letter-layout/v1',engine:'Microsoft Word',source:'Office.js',version:host.version||null,
    platform:office.context.platform||null,rules:rules.schema,scope:'body',includesText:text,
    capturedAt:new Date().toISOString(),available,warnings,pagination:pages?'physical-pages':'paragraphs-only',
    paragraphs:records,signatures:signs.signatures,pages:pageRecords,pageCount:pages?pageRecords.length:null,metadata};
   return {report,file,xml:withXML===true?documentXML:null};
  });
 }
 return {read,analyze,pdf,docx,canReadDocx,capabilities,classify,desktop,inspectFonts,parseParts};
});
