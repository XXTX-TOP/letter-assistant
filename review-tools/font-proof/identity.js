// One read-only binding check for both original Word files and new downloads.
// Never pass a font extracted from a document to the browser's font loader.
const pageFontIdentity=(()=>{
 function reader(zip){
  // A small per-document budget, independent of how many names point at the
  // same font. Cache parsed bindings for this inspection only.
  const memo=new Map();
  let remaining=64000000;
  async function load({path,key}){
   if(remaining<=0)throw Error('超过核对范围');
   const bytes=await zip.resource(path,Math.min(remaining,50000000));
   remaining-=bytes.length;
   const raw=/\.odttf$/i.test(path)?letterSfnt.deobfuscate(bytes,key):bytes;
   const hash=await letterSfnt.fingerprint(raw),meta=letterSfnt.parse(raw);
   return {hash,meta};
  }
  return async function inspect(entry,text){
   const {name,path,key,subset}=entry;
   const id=JSON.stringify([path,key]);
   let source;
   try{
    if(!memo.has(id)){
     if(memo.size>=8)throw Error();
     memo.set(id,load(entry));
    }
    source=await memo.get(id);
   }catch(_){
    return {state:'unknown',note:(subset?'声明子集 · ':'')+'嵌入数据无法核验'};
   }
   const {hash,meta}=source,canonical=letterSfnt.canonical(name);
   const actual=meta.family.slice(0,3).join(' / ')+' · '+meta.postscript;
   const info={hash,postscript:meta.postscript,actual,fsType:meta.fsType,editable:meta.editable};
   if(!canonical)return {...info,state:'unknown',note:'字库身份待核 · 内部名称 '+actual};
   if(!meta.match(canonical)){
    return {...info,state:'mismatch',note:'字库身份不符 · 声明 '+name+' · 内部名称 '+actual};
   }
   if(subset?!meta.subset:!meta.editable)return {...info,state:'unknown',note:'嵌入权限未核实 · '+actual};
   if(text!==undefined)info.missing=meta.missing(text).count;
   return {...info,state:'matched',note:'内部名称相符 · '+actual};
  };
 }
 // Keep declared embedded faces apart from those whose family and PostScript
 // names agree. A matched name is not a statement about provenance or glyphs.
 function original(declaration,read,check){
  const verified=new Map();
  async function family(name){
   const row=declaration(name),faces={},checks=[];
   if(verified.has(row))return verified.get(row);
   for(const [face,entry] of Object.entries(row.refs)){
    check();
    const info=await read({name,...entry});
    check();
    checks.push({face,...info});
    if(info.state==='matched')faces[face]=row.embeddedFaces[face];
   }
   const value={faces,checks};
   verified.set(row,value);
   return value;
  }
  return family;
 }
 return {reader,original};
})();
