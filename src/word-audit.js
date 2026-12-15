// A local snapshot for a human review. No previews, network loads, field
// evaluation or macro execution. Only numeric evidence leaves this view.
const wordAudit=(()=>{
 const W=['http://schemas.openxmlformats.org/wordprocessingml/2006/main','http://purl.oclc.org/ooxml/wordprocessingml/main'];
 const R=['http://schemas.openxmlformats.org/officeDocument/2006/relationships','http://purl.oclc.org/ooxml/officeDocument/relationships'];
 const A=['http://schemas.openxmlformats.org/drawingml/2006/main','http://purl.oclc.org/ooxml/drawingml/main'];
 const vml='urn:schemas-microsoft-com:vml',office='urn:schemas-microsoft-com:office:office';
 const w14='http://schemas.microsoft.com/office/word/2010/wordml';
 const mc='http://schemas.openxmlformats.org/markup-compatibility/2006';
 const hiddenStyle=/(?:^|;)\s*(?:visibility\s*:\s*hidden|display\s*:\s*none|(?:width|height)\s*:\s*[+-]?(?:0+(?:\.0*)?|\.0+)(?:px|pt|cm|mm|in|pc|em|ex|%)?)\s*(?:!important\s*)?(?:;|$)/i;
 const relNS='http://schemas.openxmlformats.org/package/2006/relationships';
 const typeNS='http://schemas.openxmlformats.org/package/2006/content-types';
 const main='word/document.xml',root='_rels/.rels',types='[Content_Types].xml';
 const label={comments:'批注记录',references:'批注引用',revisions:'修订标记',hidden:'隐藏声明',
   objects:'对象引用',embeddings:'嵌入对象文件',external:'外部关系',active:'宏或控件部件',broken:'缺失或异常的内部关系',
   obscured:'隐藏或零尺寸图形',signed:'签名部件'};
 const kinds={fonts:'字体文件',media:'图片与媒体',xml:'文档结构',other:'其他部件'};
 const names={spring:'4、6 月原稿',august:'8 月原稿',november:'11 月原稿'};
 const titles={w:'纸宽',h:'纸高',l:'左边距',r:'右边距',t:'上边距',b:'下边距',header:'页眉距边界',footer:'页脚距边界'};
 const namespaced=(n,field)=>n.getAttributeNS(n.namespaceURI,field);
 const enabled=n=>!/^0$|^(?:false|off|no)$/i.test(namespaced(n,'val')??'');
 const external=t=>/^(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i.test(t.trim());
 function partName(base,target){
  if(!target||external(target))return '';
  const path=target.split(/[?#]/,1)[0];if(!path)return base;
  const parts=path[0]==='/'?[]:base.split('/').slice(0,-1);
  for(const item of path.replace(/^\//,'').split('/')){
   if(!item)return '';
   if(item==='.')continue;
   if(item==='..'){if(!parts.length)return '';parts.pop();continue}
   let piece;
   try{piece=decodeURIComponent(item)}catch(_){return ''}
   if(/[\/\\%:?#\u0000-\u001f]/.test(piece)||piece==='..'||piece==='.')return '';
   parts.push(piece);
  }
  return parts.join('/');
 }
 function compare(box,profile){
  if(!Object.hasOwnProperty.call(northLayout.profiles,profile))return [];
  const expected=northLayout.page({template:profile,...northLayout.profiles[profile]});
  return Object.keys(titles).filter(k=>box[k]!==expected[k]).map(k=>({key:k,expected:expected[k],found:box[k]}));
 }
 function classify(entry,type){
  const path=entry.name;
  if(/\.(?:xml|rels)$/i.test(path))return 'xml';
  if(/^word\/fonts\/|\.(?:odttf|fntdata|ttf|ttc|otf|woff2?)$/i.test(path)||/^(?:font\/|application\/(?:.*font|vnd.openxmlformats-officedocument.obfuscatedFont))/i.test(type))return 'fonts';
  if(/^word\/media\//i.test(path)||/^(?:image|video|audio)\//i.test(type))return 'media';
  return 'other';
 }
 function summarize(pkg,mime){
  const groups=Object.keys(kinds).map(key=>({key,count:0,bytes:0,raw:0}));
  let overhead=pkg.size;
  for(const f of pkg.entries){
   if(f.name.endsWith('/'))continue;
   const g=groups.find(g=>g.key===classify(f,mime(f.name)));
   g.count++;g.raw+=f.len;g.bytes+=f.packed;overhead-=f.packed;
  }
  return {total:pkg.size,overhead,groups:groups.sort((a,b)=>b.bytes-a.bytes)};
 }
 function relationFile(p){return p.slice(0,p.lastIndexOf('/')+1)+'_rels/'+p.split('/').pop()+'.rels'}
 function sourceOf(p){return p===root?'':p.replace(/(^|\/)_rels\//,'$1').slice(0,-5)}
 const toggle=done=>{if(done())throw new DOMException('已取消','AbortError')};
 const snapshots=new WeakMap();
 async function compareOriginal(result,file,cancelled=()=>false){
  const after=snapshots.get(result);
  if(!after)throw Error('未读取当前文档');
  const prior=await inspect(file,cancelled);
  const before=snapshots.get(prior);
  if(!before)throw Error('未读取原稿');
  return wordDifference(before,after,cancelled);
 }
 async function inspect(file,cancelled=()=>false){
  toggle(cancelled);
  const pkg=await wordArchive.inventory(file);
  const entries=new Map(pkg.entries.map(e=>[e.name,e]));
  const counts=Object.fromEntries(Object.keys(label).map(k=>[k,0]));
  const notes=new Set(),missing=s=>notes.add(s);
  const info={tables:0,pictures:0,configured:0,theme:0,declared:0,embedRefs:0,linked:0,unresolved:0};
  const overrides=new Map(),defaults=new Map(),rels=new Map(),seen=new Set(),keep=new Map(),linked=new Set();
  let budget=430000,checked=0,stopped=false,configUnknown=false,at=Date.now();
  const read=path=>{
   if(seen.has(path)||stopped)return;
   seen.add(path);
   try{
    const doc=pkg.xml(path),nodes=doc.getElementsByTagName('*');
    if((budget-=nodes.length)<0){missing('文件结构过于复杂，未核对所有部件。');stopped=true;return}
    checked++;return doc;
   }catch(_){missing('部分 XML 不可读、超出限额或未通过完整性检查。')}
  };
  const pause=async()=>{
   if(Date.now()-at>18){await new Promise(done=>setTimeout(done,0));at=Date.now()}
   toggle(cancelled);
  };
  const typesDoc=read(types);
  if(typesDoc?.documentElement.localName!=='Types'||typesDoc.documentElement.namespaceURI!==typeNS)
   missing('无法确认文件内的类型声明。');
  else for(const n of typesDoc.documentElement.children){
   const type=n.getAttribute('ContentType')||'';
   const full=n.localName==='Override',map=full?overrides:defaults;
   const key=full?partName('',n.getAttribute('PartName')):(n.getAttribute('Extension')||'').toLowerCase();
   if(!type||!key||map.has(key)||n.namespaceURI!==typeNS||!full&&n.localName!=='Default')missing('文件含缺失或重复的部件声明。');
   else map.set(key,type);
  }
  const mime=p=>overrides.get(p)||defaults.get(p.slice(p.lastIndexOf('.')+1).toLowerCase())||'';
  if(!/^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document\.main\+xml$/i.test(mime(main)))
   missing('未能确认普通 Word 文件类型。');
  const size=summarize(pkg,mime);
  for(const {name:p} of pkg.entries){
   if(p.endsWith('/'))continue;
   if(/^word\/embeddings\//i.test(p))counts.embeddings++;
   if(/(?:^|\/)(?:activex\/|vbaproject(?:signature)?\.bin$)/i.test(p)||/vbaProject|activeX/i.test(mime(p)))counts.active++;
   if(/^_xmlsignatures\//i.test(p))counts.signed++;
   if(p!==types&&!mime(p))missing('存在未声明类型的部件。');
  }
  // All relationship targets stay inside this in-memory index. Repeated
  // relationship IDs never resolve to a "first" or "last" target.
  const mainDoc=read(main);
  const body=mainDoc?.documentElement;
  if(!body||!W.includes(body.namespaceURI)||body.localName!=='document'||
     Array.from(body.children).filter(n=>n.namespaceURI===body.namespaceURI&&n.localName==='body').length!==1)
   missing('正文结构无法确认，不能判断排版。');
  for(const {name:path} of pkg.entries){
   if(!/\.rels$/i.test(path)||stopped)continue;
   await pause();
   const d=read(path),base=sourceOf(path),items=new Map();
   if(!d||d.documentElement.localName!=='Relationships'||d.documentElement.namespaceURI!==relNS||
      base&&!entries.has(base)||relationFile(base)!==path)missing('存在无法确认来源的关系表。');
   if(!d){if(base===main)configUnknown=true;continue}
   rels.set(path,items);
   for(const n of d.documentElement.children){
    if(n.namespaceURI!==relNS||n.localName!=='Relationship'){missing('存在不规范的关系记录。');continue}
    const raw=n.getAttribute('Target')||'',id=n.getAttribute('Id'),kind=n.getAttribute('Type')||'';
    const mode=(n.getAttribute('TargetMode')||'Internal').toLowerCase();
    const out=mode==='external'||external(raw);
    if(out)counts.external++;
    const target=out?'':partName(base,raw);
    const broken=!out&&(!target||!entries.get(target)?.len);
    if(!id||items.has(id)||!kind||!raw||broken||!['internal','external'].includes(mode)||out&&mode!=='external'){
     if(base===main&&(kind.endsWith('/settings')||items.get(id)?.kind?.endsWith('/settings')))configUnknown=true;
     counts.broken++;items.set(id,null);missing('存在断链或不明确的关系，请核对原文件。');
    }else items.set(id,{kind,target,out});
   }
  }
  const typed=(r,k)=>r&&R.some(ns=>r.kind===ns+'/'+k);
  const one=(base,kind)=>{
   const choices=[...(rels.get(relationFile(base))?.values()||[])].filter(r=>typed(r,kind));
   if(choices.length>1||choices.length===1&&!choices[0].target){if(kind==='settings')configUnknown=true;missing('关键部件关联不唯一或不可读取。');return ''}
   return choices[0]?.target||'';
  };
  if(one('','officeDocument')!==main)missing('不能确认主文档关系。');
  const target=(base,id,kind)=>{
   const r=rels.get(relationFile(base))?.get(id);
   return typed(r,kind)?r.target:'';
  };
  const settings=one(main,'settings'),styles=one(main,'styles'),fontTable=one(main,'fontTable');
  const wanted=new Set([settings,styles,fontTable].filter(Boolean));
  for(const rel of rels.get(relationFile(main))?.values()||[])
   if(rel?.target&&(typed(rel,'header')||typed(rel,'footer')))wanted.add(rel.target);
  for(const path of wanted)if(!path.endsWith('.xml'))missing('部分页眉、页脚、字体或样式无法读取。');
  const fontNames=new Set(),themeNames=new Set();
  const showFont=value=>{
   if(value&&/^[\p{L}\p{N}_. -]{1,64}$/u.test(value)&&!value.includes('..'))return value;
  };
  const track=/^(?:ins|del|delInstrText|moveFrom|moveTo|move(?:From|To)Range(?:Start|End)|(?:rPr|pPr|tblPr|tblGrid|tblPrEx|trPr|tcPr|sectPr|numbering)Change|cellIns|cellDel|cellMerge|customXml(?:Ins|Del|MoveFrom|MoveTo)Range(?:Start|End))$/;
  const theme=one(main,'theme');
  const scan=async(d,path)=>{
   // Inspect every compatibility branch, but count alternate renditions
   // of a drawing only once. Keep the largest count among the alternatives.
   const alternatives=new WeakMap(),obscured=new WeakSet();
   function count(node,bucket,key){
    let depth=0;
    for(let branch=node.parentElement;branch;branch=branch.parentElement){
     if(++depth>80){missing('图形或修订嵌套过深，数量待核。');break}
     if(branch.namespaceURI!==mc||!['Choice','Fallback'].includes(branch.localName))continue;
     const group=branch.parentElement;
     if(group?.namespaceURI!==mc||group.localName!=='AlternateContent')continue;
     if(!alternatives.has(group))alternatives.set(group,new Map());
     const byKind=alternatives.get(group);
     if(!byKind.has(key))byKind.set(key,{max:0,branches:new WeakMap()});
     const totals=byKind.get(key),next=(totals.branches.get(branch)||0)+1;
     totals.branches.set(branch,next);
     if(next<=totals.max)return;
     totals.max=next;
    }
    bucket[key]++;
   }
   function legacyImage(n){
    const ids=[];
    for(const ns of R)if(n.hasAttributeNS(ns,'id'))ids.push(n.getAttributeNS(ns,'id'));
    if(n.hasAttributeNS(office,'relid'))ids.push(n.getAttributeNS(office,'relid'));
    // Word also puts an empty imagedata placeholder on VML text boxes.
    const other=n.hasAttribute('src')||n.hasAttributeNS(office,'href')||
     R.some(ns=>n.hasAttributeNS(ns,'href')||n.hasAttributeNS(ns,'pict'));
    if(!ids.length&&!other)return;
    count(n,info,'pictures');
    if(other||new Set(ids).size!==1)missing('旧版图形含无法确认的图片来源，请在 Word 中核对。');
    for(const id of new Set(ids)){
     const item=rels.get(relationFile(path))?.get(id);
     if(!typed(item,'image')||!item.out&&!/^image\//i.test(mime(item.target))){
      counts.broken++;missing('旧版图片引用不完整。');
     }else if(item.target)linked.add(item.target);
    }
   }
   const nodes=d.getElementsByTagName('*');
   for(let i=0;i<nodes.length;i++){
    if(i%4096===0)await pause();
    const n=nodes[i],key=n.localName,ns=n.namespaceURI;
    if(W.includes(ns)){
     if(key==='comment')counts.comments++;
     if(key==='commentReference')counts.references++;
     if(track.test(key))count(n,counts,'revisions');
     if(['vanish','webHidden','specVanish'].includes(key)&&enabled(n))counts.hidden++;
     if(key==='tbl')info.tables++;
     if(key==='rFonts'){
      const value=namespaced(n,'eastAsia');
      if(value){
       info.configured++;
       if(showFont(value)&&fontNames.size<32)fontNames.add(value);
      }
      if(namespaced(n,'eastAsiaTheme'))info.theme++;
     }
     if(path===fontTable){
      if(key==='font')info.declared++;
      if(/^embed(?:Regular|Bold|Italic|BoldItalic)$/.test(key)){
       info.embedRefs++;
       const id=n.getAttributeNS(R[0],'id')||n.getAttributeNS(R[1],'id');
       const asset=target(path,id,'font');
       if(asset&&entries.get(asset)?.len&&classify(entries.get(asset),mime(asset))==='fonts')info.linked++;
       else info.unresolved++;
      }
     }
    }else if(ns===w14&&(key==='conflictIns'||key==='conflictDel'))count(n,counts,'revisions');
    else if(ns===vml){
     if(/^(?:shape|rect|roundrect|oval|group|image)$/.test(key)&&hiddenStyle.test(n.getAttribute('style')||''))
      count(n,counts,'obscured');
     if(key==='imagedata'||key==='image')legacyImage(n);
    }else if(ns===office&&key==='OLEObject')counts.objects++;
    else if(A.includes(ns)){
     if(key==='blip'){
      count(n,info,'pictures');
      let references=0;
      for(const key of ['embed','link'])for(const ns of R){
       if(!n.hasAttributeNS(ns,key))continue;
       references++;
       const id=n.getAttributeNS(ns,key),item=rels.get(relationFile(path))?.get(id);
       const ok=typed(item,'image')&&(key==='link'&&item.out||item.target&&classify(entries.get(item.target),mime(item.target))==='media');
       if(!ok){counts.broken++;missing('图片引用不完整。')}
       else if(item.target)linked.add(item.target);
      }
      if(!references){counts.broken++;missing('图片引用不完整。')}
     }
     if(path===theme&&(key==='ea'||key==='font'&&/^(Hans|Hant|Jpan|Hang)$/.test(n.getAttribute('script')))){
      const face=showFont(n.getAttribute('typeface'));
      if(face&&themeNames.size<12)themeNames.add(face);
     }
    }else if(/(?:^|\/)wordprocessingDrawing$/.test(ns||'')){
     if(key==='docPr'&&/^(1|true|on)$/i.test(n.getAttribute('hidden'))||
        key==='extent'&&['cx','cy'].some(k=>n.hasAttribute(k)&&Number(n.getAttribute(k))<=0)){
      const shape=['anchor','inline'].includes(n.parentElement?.localName)?n.parentElement:n;
      if(!obscured.has(shape)){obscured.add(shape);count(n,counts,'obscured')}
     }
    }
   }
  };
  if(mainDoc)await scan(mainDoc,main);
  const ordered=[...new Set([...wanted,...entries.keys()])];
  for(const path of ordered){
   if(stopped)break;
   if(!/\.xml$/i.test(path)||seen.has(path)||/^(?:word\/)?(?:embeddings|activeX)\//i.test(path))continue;
   await pause();
   const d=read(path);
   if(d){
    if(wanted.has(path))keep.set(path,d);
    await scan(d,path);
   }
  }
  if(counts.references&&!counts.comments)missing('发现批注引用，未能确认对应记录。');
  if(info.unresolved)missing('存在无法确认的字体嵌入引用。');
  if(entries.has('word/settings.xml')&&!settings||entries.has('word/styles.xml')&&!styles||
     entries.has('word/fontTable.xml')&&!fontTable)missing('存在未关联的设置、样式或字体表。');
  const get=key=>keep.get(key)||null;
  for(const [part,expected] of [[styles,'styles'],[settings,'settings'],[fontTable,'fonts']]){
   if(!part)continue;
   const root=get(part)?.documentElement;
   if(!root||root.namespaceURI!==body?.namespaceURI||root.localName!==expected){
    missing('设置、样式或字体表结构异常。');keep.delete(part);
   }
  }
  let sections=[];
  try{
   const config=get(settings)||(configUnknown||settings||entries.has('word/settings.xml')?{}:null);
   const data=wordSections.inspect(mainDoc,config,(id,kind)=>get(target(main,id,kind)));
   sections=data.sections;
   if(data.truncated)missing('仅列出前 100 节。');
   if(sections.some(s=>s.warnings.length))missing('部分分节设置或页码域需要复核。');
  }catch(_){missing('无法完成分节解析。')}
  const styleDoc=get(styles);
  const source=(start=0)=>wordProvenance.inspect(mainDoc,styleDoc,16,start);
  let first;
  try{first=source()}catch(_){missing('段落声明来源无法核对。')}
  const state=notes.size?'partial':Object.values(counts).some(Boolean)?'review':'no_listed_markers';
  const evidence={schema:'letter-audit/1',state,counts,checked,issues:notes.size,
   size,structure:{...info,linkedPictures:linked.size,sections:sections.length,paragraphs:first?.total??null}};
  toggle(cancelled);
  // Keep the snapshot private and only while the active view references it.
  // Lazy comparison never adds any text or hashes to the downloadable evidence.
  const result={evidence,sections,notes:[...notes],fonts:[...fontNames],themes:[...themeNames],first,source};
  if(body&&W.includes(body.namespaceURI)&&body.localName==='document'&&!stopped)
   snapshots.set(result,{doc:mainDoc,w:body.namespaceURI,A,R,state,sections,raster:pkg.raster,resolve:id=>{
    const path=target(main,id,'image');
    return path&&/^image\/(?:png|jpe?g)$/i.test(mime(path))?path:'';
   }});
  return result;
 }
 return {inspect,compare,compareOriginal,label,titles,names,kinds};
})();
