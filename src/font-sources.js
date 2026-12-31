// Bind the actual FontFace supplied to this document to a digest. An OS name
// lookup (including a successful local() load) cannot create this evidence.
const fontSources=(()=>{
 const pinned={
  'Letter Fang':'f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e',
  'Letter Song':'bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef'
 };
 const sources=new WeakMap(),bundled=new Map();
 const bundledName=name=>Object.prototype.hasOwnProperty.call(pinned,name);
 let serial=0,preferred='',manual=0,activeSong='';
 const baseIDs=['fang','sun','sunTtf'];
 function changed(){
  serial++;
  document.dispatchEvent(new Event('la-font-change'));
 }
 function songChanged(face){
  if(activeSong)document.documentElement.style.removeProperty('--face-'+activeSong);
  activeSong=sources.get(face)?.id||'';
  if(activeSong)document.documentElement.style.setProperty('--face-'+activeSong,'OriginalSong');
  document.documentElement.style.setProperty('--proof-song','OriginalSong');
  if(!sources.has(face))changed();
 }
 // The reader can select a catalog option before importing the file. The
 // selection is a request, never a reason to label the status bar "SimSun".
 const fallback=id=>id==='fang'?'Letter Fang':'Letter Song';
 function binding(face){
  return face?.status==='loaded'&&document.fonts.has(face)?sources.get(face):undefined;
 }
 function label(id,base,loaded){
  const row=officeFaces.get(id),name=row?.cn||base;
  if(row){
   const src=binding(loaded.get(id));
   if(src?.known||id===activeSong&&binding(originalFace)?.known)return row.title+' · 已核验';
   if(loaded.has(id))return row.title+' · 字库待核';
   return '备用 '+fallback(id);
  }
  if(name==='仿宋_GB2312')return binding(loaded.get('fang'))?.known?name+' · 已核验':'备用 Letter Fang';
  if(name==='宋体'){
   if(binding(originalFace)?.known)return '宋体 · 已核验';
   if(window.linuxFonts&&binding(originalFace)?.origin==='native')return '系统宋体 · 已载入，版本待核';
   return originalFace?'宋体字名 · 待核':'备用 Letter Song';
  }
  return '实际字款待核';
 }
 function status(m,loaded){
  const {title:t,body:b}=m.typography||{};
  const template=m.family||'仿宋_GB2312';
  const requested=officeFaces.name(b,template);
  const current=label(b,template,loaded);
  const mixed=Object.values(m.marks||{}).some(rows=>rows.some(row=>row[4]));
  const bodyLabel=mixed?'混合字款 · 请核对':current;
  const titleLabel=label(t,'宋体',loaded);
  $('bodyFontMenu').title='正文要求 '+requested+' · 预览 '+bodyLabel+' · 点击管理字体';
  $('bodyFontMenu').setAttribute('aria-label',$('bodyFontMenu').title);
  $('proofMini').textContent='标题预览 '+titleLabel+'　正文预览 '+bodyLabel+'。具体用字和嵌入情况请查看「字体核对」。';
  $('songInfo').textContent='标题 '+titleLabel;
  return bodyLabel+' '+(m.size||14)+' 磅';
 }
 function selected(ids){
  const version=['sunTtf','sun'].find(id=>ids.has(officeFaces.get(id).sha));
  if(version){preferred=version;manual++}
 }
 async function base(has,data,reject){
  const token=manual;
  const id=[preferred,'sunTtf','sun'].find(key=>key&&has(officeFaces.get(key)));
  if(!id||binding(originalFace)?.id===id||manual&&!preferred)return;
  const row=officeFaces.get(id);
  try{
   const raw=await data(row);
   if(raw&&token===manual)await useSong(raw,false,row,token);
  }catch(_){
   if(token===manual)reject(row);
  }
 }
 function begin(){preferred='';return ++manual}
 function confirmed(row,face){
  const source=binding(face);
  return !!source?.known&&source.id===row.id;
 }
 function revoke(id){
  if(!originalFace||sources.get(originalFace)?.id!==id)return false;
  document.fonts.delete(originalFace);
  originalFace=null;nativeSong=null;activeSong='';
  document.documentElement.style.removeProperty('--face-'+id);
  document.documentElement.style.removeProperty('--proof-song');
  return true;
 }
 async function register(face,bytes,row,verifiedSource,origin='import'){
  if(row&&!baseIDs.includes(row.id))return;
  const hash=await letterSfnt.fingerprint(bytes);
  if(!row)row=officeFaces.list.find(r=>r.id==='sunTtf'&&r.sha===hash);
  const meta=letterSfnt.parse(bytes,true),name=row?.cn||'宋体';
  if(!meta.match(name))throw Error('所选字库家族或 PostScript 名不匹配');
  if(!meta.editable)throw Error('字库不允许在可编辑文档中完整嵌入');
  // A TTC digest belongs to the container. data(row) verifies its bytes
  // before extraction. Compare only the extracted sfnt to the DOCX.
  const known=!!row&&baseIDs.includes(row.id)&&row.bits===meta.fsType&&
    (row.id==='sun'?verifiedSource===row.sha:hash===row.sha);
  if(row&&!known)throw Error('字库与清单不一致');
  sources.set(face,{name,hash,meta,id:row?.id,known,origin});
 }
 async function importedSong(bytes,data,face,row,token,automatic){
  if(!row){
   const hash=await letterSfnt.fingerprint(bytes);
   row=officeFaces.list.find(r=>['sunTtf','sun'].includes(r.id)&&r.sha===hash);
  }
  await register(face,data,row,row?.sha,automatic?'native':'import');
  return token===manual;
 }
 function publicFace(name){
  if(!bundled.has(name))bundled.set(name,(async()=>{
   const bytes=await readFont(name==='Letter Song'?1:0,true);
   const hash=await letterSfnt.fingerprint(bytes),meta=letterSfnt.parse(bytes,true);
   if(!bundledName(name)||pinned[name]!==hash||!meta.match(name))throw Error('内置字体校验失败');
   return {name,hash,meta,known:false,origin:'open'};
  })().catch(error=>{bundled.delete(name);throw error}));
  return bundled.get(name);
 }
 // The shipped compressed member and the preview must derive from the same
 // bytes. Bind them once on load, never on the basis of ZIP CRC or name alone.
 function decodeMember(i,container,prime=false){
  const name=i?'Letter Song':'Letter Fang';
  const header=new DataView(container.buffer,container.byteOffset,32);
  const count=header.getUint32(4,true),crc=header.getUint32(8,true),packed=container.subarray(32);
  const key=wordFaceKeys[i].match(/../g).reverse().map(h=>parseInt(h,16));
  if(header.getUint32(0)!==0x46444631||!count||count>20000000||key.some((b,j)=>b!==container[16+j])||
    (~documentCRC(packed)>>>0)!==header.getUint32(12,true))throw Error('随包字体数据不完整。');
  const bytes=LetterInflate.inflateSync(packed,{out:new Uint8Array(count+1)});
  if(bytes.length!==count||(~documentCRC(bytes)>>>0)!==crc)throw Error('随包字体解压校验失败。');
  for(let k=0;k<32;k++)bytes[k]^=key[k%16];
  if(prime&&!bundled.has(name)&&globalThis.crypto?.subtle){
   const pending=Promise.all([letterSfnt.fingerprint(bytes),letterSfnt.fingerprint(packed)]).then(([hash,digest])=>{
    if(hash!==pinned[name])throw Error('随包字体与已核验版本不一致。');
    const meta=letterSfnt.parse(bytes,true);
    if(!meta.match(name))throw Error('随包字体字名错误。');
    return {name,hash,meta,known:false,origin:'open',binding:JSON.stringify([8,count,crc,digest])};
   });
   bundled.set(name,pending);
   pending.catch(()=>bundled.delete(name));
  }
  return bytes;
 }
 async function matchedMember(name,key,identity){
  const i=name==='Letter Song'?1:0;
  if(!bundledName(name)||!bundled.has(name)||!/^\{[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\}$/i.test(key)||
    key.replace(/[{}-]/g,'').toUpperCase()!==wordFaceKeys[i])return;
  const item=await bundled.get(name);
  if(item.binding&&item.binding===JSON.stringify(identity))return item;
 }
 const strip=value=>value.trim().replace(/^["']|["']$/g,'');
 async function bound(css){
  if(!css||!document.fonts?.load||!/^(?:OriginalSong|Letter (?:Song|Fang)|LA_\w+)$/.test(css))return;
  try{
   const found=await document.fonts.load('14px "'+css+'"','中文');
   if(found.length!==1||found[0].status!=='loaded'||!document.fonts.has(found[0])||strip(found[0].family)!==css)return;
   if(sources.has(found[0]))return sources.get(found[0]);
   if(bundledName(css))return await publicFace(css);
  }catch(_){}
 }
 return {register,confirmed,revoke,selected,base,begin,importedSong,songChanged,changed,bound,strip,status,fallback,
  decodeMember,matchedMember,isBundled:(name,hash)=>bundledName(name)&&pinned[name]===hash,
  get serial(){return serial},get token(){return manual},get current(){return binding(originalFace)}};
})();
