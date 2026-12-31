// Inspect the original package only. "full" and "subset" are declarations
// linked to ZIP entries. Neither is evidence of glyph coverage or installation.
const wordFontReport=(()=>{
 const rels=['http://schemas.openxmlformats.org/officeDocument/2006/relationships','http://purl.oclc.org/ooxml/officeDocument/relationships'];
 const relID=n=>n.getAttributeNS(rels[0],'id')||n.getAttributeNS(rels[1],'id');
 const key=name=>name.trim().toLowerCase();
 const faces=['regular','bold','italic','boldItalic'];
 const east=/[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\u{20000}-\u{323af}]/gu;
 const complex=/[\u0590-\u0dff\ufb1d-\ufdff\ufe70-\ufefc]/g;
 function scripts(text,hint){
  let rest=text.replace(/\s+/g,''),result=[];
  if(!rest)return result;
  if(hint==='cs')return ['cs'];
  if(/[!-~]/.test(rest)){result.push('ascii');rest=rest.replace(/[!-~]/g,'')}
  const other=rest.replace(east,'');
  if(other!==rest)result.push('eastAsia');
  rest=other.replace(complex,'');
  if(rest!==other)result.push('cs');
  if(rest)result.push(hint==='eastAsia'&&/^[\u2010-\u203b]+$/.test(rest)?'eastAsia':'hAnsi');
  return result;
 }
 async function scan(model,{signal}={}){
  const {all,child,kids,attr}=wordStyle,pkg=model.pkg||model;
  const check=()=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError')};
  check();
  const paths=new Set(pkg.paths),used=new Map(),paragraphs=new Map((model.paras||[]).map(p=>[p.node,p]));
  let incomplete=false;
  // Reuse the importer's bounded XML reader, including its CRC and DTD checks.
  // Large files may omit optional parts from the synchronous XML working set.
  function xml(path){
   if(!path||!paths.has(path))return null;
   if(!/\.(?:xml|rels)$/i.test(path)){incomplete=true;return null}
   try{return pkg.xml(path,path.endsWith('.rels')||path==='[Content_Types].xml'?1024*1024:undefined)}
   catch(_){incomplete=true;return null}
  }
  function links(part){
   const base=part.slice(0,part.lastIndexOf('/')+1),out=new Map();
   const doc=xml(base+'_rels/'+part.slice(base.length)+'.rels');
   if(!doc)return out;
   const root=doc.documentElement;
   if(root.localName!=='Relationships'||!['http://schemas.openxmlformats.org/package/2006/relationships','http://purl.oclc.org/ooxml/package/relationships'].includes(root.namespaceURI)){
    incomplete=true;return out;
   }
   for(const rel of kids(root,'Relationship')){
    const id=rel.getAttribute('Id'),type=rel.getAttribute('Type')||'',target=rel.getAttribute('Target')||'';
    if(!id)continue;
    if(out.has(id)){out.set(id,null);incomplete=true;continue}
    const path=target.startsWith('/')?target.slice(1):base+target.replace(/^\.\//,'');
    const kind=type.slice(type.lastIndexOf('/')+1);
    const valid=rels.some(r=>type===r+'/'+kind)&&(!rel.hasAttribute('TargetMode')||rel.getAttribute('TargetMode')==='Internal')&&
     !/[\\:?#%\x00-\x1f]/.test(path)&&path.split('/').every(s=>s&&s!=='.'&&s!=='..')&&paths.has(path);
    if(!valid&&kind==='fontTable')incomplete=true;
    out.set(id,valid?{kind,path}:null);
   }
   return out;
  }
  const documentLinks=links('word/document.xml');
  function linked(kind){
   const entries=[...documentLinks.values()].filter(r=>r?.kind===kind);
   if(entries.length>1)incomplete=true;
   return entries.length===1?entries[0].path:null;
  }
  const styles=xml('word/styles.xml'),byID=new Map(),chains=new Map();
  const defaults=child(child(all(styles,'docDefaults')[0],'rPrDefault'),'rPr');
  let normal='';
  for(const style of all(styles,'style')){
   const id=attr(style,'styleId');
   if(id)byID.set(id,byID.has(id)?null:style);
   if(attr(style,'type')==='paragraph'&&/^(1|on|true)$/i.test(attr(style,'default')))normal=id;
  }
  function chain(id){
   if(chains.has(id))return chains.get(id);
   const result=[],start=id;
   while(id){
    const s=byID.get(id);
    if(!s||result.includes(s)||result.length>=12){incomplete=true;break}
    result.push(s);id=attr(child(s,'basedOn'));
   }
   chains.set(start,result);return result;
  }
  let theme,language;
  function themeName(value,lang){
   if(theme===undefined){
    const doc=xml(linked('theme'));
    theme=child(child(doc?.documentElement,'themeElements'),'fontScheme')||null;
    language=attr(all(xml('word/settings.xml'),'themeFontLang')[0],'eastAsia');
   }
   const match=/^(major|minor)(Ascii|HAnsi|EastAsia|Bidi)$/.exec(value);
   if(!match||!theme)return '';
   const family=child(theme,match[1]+'Font');
   const area=match[2]==='EastAsia'?'ea':match[2]==='Bidi'?'cs':'latin';
   const name=child(family,area)?.getAttribute('typeface');
   if(name||area!=='ea')return name||'';
   const locale=(lang||language).toLowerCase();
   const script=/^ja/.test(locale)?'Jpan':/^ko/.test(locale)?'Hang':/^zh/.test(locale)?(/tw|hk|mo|hant/.test(locale)?'Hant':'Hans'):'';
   return kids(family,'font').find(n=>script&&n.getAttribute('script')===script)?.getAttribute('typeface')||'';
  }
  function note(name,role,script,face){
   name=name.trim();
   if(!name||name.length>128||/[\x00-\x1f\u007f\u2028-\u202e\u2066-\u2069]|^\+(?:mj|mn)-/.test(name)){incomplete=true;return}
   const id=key(name);
   if(!used.has(id))used.set(id,{name,roles:new Set(),scripts:new Set(),faces:new Set()});
   const row=used.get(id);
   row.roles.add(role);if(script)row.scripts.add(script);row.faces.add(face);
  }
  const inherited=new WeakMap();
  function paragraph(p,section){
   if(inherited.has(p))return inherited.get(p);
   const info=paragraphs.get(p),pp=child(p,'pPr'),id=attr(child(pp,'pStyle'))||normal;
   const styles=chain(id),title=styles.some(s=>/^(heading|title|标题|副标题)/i.test(attr(child(s,'name'))));
   const role=section||(info?.cell||p.parentNode?.localName==='tc'?'table':
    title||info?.style?.heading||['title','subject','heading'].includes(info?.role)?'title':'body');
   const table=p.parentNode?.localName==='tc'?p.parentNode.parentNode?.parentNode:null;
   const tableStyles=chain(attr(child(child(table,'tblPr'),'tblStyle')));
   const result={role,props:[...styles.concat(tableStyles).map(s=>child(s,'rPr')),defaults,child(pp,'rPr')].filter(Boolean)};
   inherited.set(p,result);return result;
  }
  function visit(run,section){
   let p=run.parentNode;
   while(p&&p.localName!=='p'){
    if(['del','moveFrom','rPrChange'].includes(p.localName))return;
    p=p.parentNode;
   }
   if(!p)return;
   const {role,props}=paragraph(p,section),direct=child(run,'rPr');
   const layers=[direct,...chain(attr(child(direct,'rStyle'))).map(s=>child(s,'rPr')),...props].filter(Boolean);
   const on=name=>{
    for(const layer of layers){
     const el=child(layer,name);
     if(el)return !/^(0|off|false|none)$/i.test(attr(el));
    }
    return false;
   };
   if(on('vanish'))return;
   for(const sym of kids(run,'sym'))note(attr(sym,'font'),'symbol','','regular');
   const fonts=layers.map(s=>child(s,'rFonts')).filter(Boolean);
   const hint=on('cs')||on('rtl')?'cs':fonts.map(f=>attr(f,'hint')).find(Boolean);
   const text=kids(run,'t').map(t=>t.textContent).join('');
   for(const script of scripts(text,hint)){
    let name='';
    for(const f of fonts){
     const ref=attr(f,script+'Theme')||(script==='cs'?attr(f,'cstheme'):'');
     if(ref){
      name=themeName(ref,layers.map(s=>attr(child(s,'lang'),'eastAsia')).find(Boolean));
      if(!name)incomplete=true;
     }
     name=name||attr(f,script);
     if(name||ref)break;
    }
    const bold=on(script==='cs'?'bCs':'b'),italic=on(script==='cs'?'iCs':'i');
    note(name,role,script,bold?(italic?'boldItalic':'bold'):italic?'italic':'regular');
   }
  }
  const sections=new Map();
  for(const kind of ['header','footer'])for(const ref of all(pkg.doc,kind+'Reference')){
   const rel=documentLinks.get(relID(ref));
   if(rel?.kind===kind&&pkg[kind+'s']?.get(relID(ref))===rel.path)sections.set(rel.path,kind);
   else incomplete=true;
  }
  let work=0;
  async function inspect(doc,section){
   if(!doc||doc.documentElement.namespaceURI!==pkg.doc.documentElement.namespaceURI){incomplete=true;return}
   for(const run of all(doc,'r')){
    if(++work>260000){incomplete=true;break}
    if(work%1024===0){await new Promise(resolve=>setTimeout(resolve,0));check()}
    visit(run,section);
   }
  }
  await inspect(pkg.doc,'');
  for(const [path,kind] of sections){
   check();
   if(work>=260000){incomplete=true;break}
   await inspect(xml(path),kind);
  }
  check();
  const tablePath=linked('fontTable'),table=xml(tablePath),entries=new Map(),declared=new Map();
  if(!table&&paths.has('word/fontTable.xml'))incomplete=true;
  if(table&&(table.documentElement.localName!=='fonts'||table.documentElement.namespaceURI!==pkg.doc.documentElement.namespaceURI))incomplete=true;
  else for(const font of kids(table?.documentElement,'font')){
   const id=key(attr(font,'name'));entries.set(id,entries.has(id)?null:font);
  }
  const references=tablePath?links(tablePath):new Map();
  const types=new Map(),root=table&&xml('[Content_Types].xml')?.documentElement;
  if(table&&(root?.localName!=='Types'||root.namespaceURI!=='http://schemas.openxmlformats.org/package/2006/content-types'))incomplete=true;
  else if(root)for(const el of root.children){
   if(el.namespaceURI!==root.namespaceURI||!['Override','Default'].includes(el.localName))continue;
   const id=el.localName==='Override'?el.getAttribute('PartName'):el.getAttribute('Extension')?.toLowerCase();
   if(id)types.set(id,types.has(id)?'':(el.getAttribute('ContentType')||'').toLowerCase());
  }
  function validFile(file,guid){
   if(file?.kind!=='font')return false;
   const ext=file.path.split('.').pop().toLowerCase(),type=types.get('/'+file.path)??types.get(ext);
   if(ext==='odttf')return type==='application/vnd.openxmlformats-officedocument.obfuscatedfont'&&
    /^\{[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\}$/i.test(guid);
   return ['otf','ttf'].includes(ext)&&['application/vnd.ms-opentype','font/otf','font/ttf','application/font-sfnt'].includes(type);
  }
  function declaration(name){
   const id=key(name),item=entries.get(id);
   if(declared.has(id))return declared.get(id);
   if(item===null)incomplete=true;
   const embeddedFaces={},refs={};
   for(const face of faces){
    const records=kids(item,'embed'+face[0].toUpperCase()+face.slice(1));
    if(!records.length)continue;
    const r=records[0],file=references.get(relID(r)),subset=attr(r,'subsetted');
    const guid=attr(r,'fontKey');
    if(records.length!==1||!validFile(file,guid)||
       !/^(?:0|1|true|false|on|off)?$/i.test(subset)){incomplete=true;continue}
    embeddedFaces[face]=/^(1|true|on)$/i.test(subset)?'subset':'full';
    refs[face]={path:file.path,key:guid,subset:embeddedFaces[face]==='subset'};
   }
   let alternate=attr(child(item,'altName')).trim();
   if(alternate.length>128||/[\x00-\x1f\u007f\u2028-\u202e\u2066-\u2069]/.test(alternate)){alternate='';incomplete=true}
   const result={alternate,embeddedFaces,refs};
   declared.set(id,result);return result;
  }
  // The small standalone declaration scanner is also imported by the Word
  // add-in. Only editors that include the bounded byte reader can verify faces.
  const result=[],proof=typeof fontIdentity==='undefined'?null:
   fontIdentity.original(declaration,fontIdentity.reader(pkg),check);
  for(const row of used.values()){
   const {alternate,embeddedFaces:declaredFaces}=declaration(row.name),applied=[...row.faces];
   const {faces:embeddedFaces,checks}=proof?await proof(row.name):{faces:declaredFaces,checks:[]};
   const backup=!alternate?{faces:{},checks:[]}:proof?await proof(alternate):
    {faces:declaration(alternate).embeddedFaces,checks:[]};
   const identity=checks.concat(backup.checks.map(item=>({...item,alternate:true})));
   if(identity.some(item=>item.state!=='matched'))incomplete=true;
   const embedded=applied.some(f=>!embeddedFaces[f])?'none':applied.some(f=>embeddedFaces[f]==='subset')?'subset':'full';
   const alternateEmbedded=backup.faces.regular||'none';
   result.push({name:row.name,roles:[...row.roles],scripts:[...row.scripts],faces:applied,embedded,embeddedFaces,declaredFaces,identity,alternate,alternateEmbedded});
  }
  return {used:result,incomplete};
 }
 return {scan};
})();
